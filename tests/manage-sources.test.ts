import "./setup.ts";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { closeDb, sql } from "@aihot/backend/db";

const exec = promisify(execFile);
const command = fileURLToPath(new URL("../scripts/manage-sources.ts", import.meta.url));
const env = { ...process.env, COLLECT_ENABLED: "false", MODEL_CALLS_ENABLED: "false",
  ALLOW_PRIVATE_NETWORK_FETCH: "false", PRIVATE_FEED_HOSTS: "", EGRESS_PIN_DNS: "true" };
const cli = (args: string[], opts = env) => exec(process.execPath, [command, ...args], { env: opts, timeout: 10_000 });
const read = async (args: string[]) => JSON.parse((await cli(args)).stdout);
after(closeDb);

test("operator CLI closes the draft → inspect → enable → pause lifecycle in a throwaway DB", async () => {
  const id = "site-fixture-news";
  const actor = ["--actor", "test-editor"];
  const key = ["--id", id];
  const add = ["add", ...key, "--name", "技术公告测试", "--kind", "rss",
    "--url", "https://news.example.org/feed.xml?category=ops", ...actor];
  assert.equal((await read(add)).enabled, false);
  const [draft] = await sql<{ enabled: boolean; health: string; next_fetch_at: Date | null; site_fulltext: boolean; syndicate_fulltext: boolean }[]>`
    SELECT enabled, health, next_fetch_at, site_fulltext, syndicate_fulltext FROM sources WHERE id = ${id}`;
  assert.deepEqual(draft, { enabled: false, health: "paused", next_fetch_at: null, site_fulltext: false, syndicate_fulltext: false });
  const listed = await read(["list", "--q", "技术公告测试", "--state", "paused"]);
  assert.deepEqual(listed.rows.map((r: { id: string }) => r.id), [id]);
  const status = await read(["inspect", ...key]);
  assert.equal(status.address, "https://news.example.org/feed.xml");
  assert.equal(status.hasQuery, true);
  await assert.rejects(cli([...add.slice(0, 2), "site-fixture-copy", ...add.slice(3)]), { stderr: /网址已登记/ });
  await assert.rejects(cli(["preview", ...key]), { stderr: /confirm-fetch/ });
  await assert.rejects(cli(["preview", ...key, "--confirm-fetch"], { ...env, EGRESS_PIN_DNS: "false" }), { stderr: /DNS 地址锁定/ });
  assert.equal((await sql`SELECT 1 FROM fetch_runs WHERE source_id = ${id}`).length, 0);
  const enable = ["enable", ...key, ...actor, "--reason", "人工核对", "--version", status.version];
  const active = await read(enable);
  assert.equal(active.enabled, true);
  assert.equal(active.health, "unknown");
  assert.ok((await sql`SELECT 1 FROM sources WHERE id = ${id} AND next_fetch_at <= now()`).length === 1);
  await assert.rejects(cli(enable), { stderr: /重新核对版本/ });
  assert.equal((await read(["pause", ...key, ...actor, "--reason", "停止收集", "--version", active.version])).enabled, false);
  assert.equal((await sql`SELECT 1 FROM articles WHERE source_id = ${id}`).length, 0);
  const audit = await sql<{ action: string; reason: string | null; enabled: boolean }[]>`
    SELECT action, reason, ("after"->>'enabled')::boolean AS enabled
    FROM audit_log WHERE subject = ${"source:" + id} AND actor = 'test-editor' ORDER BY id`;
  assert.deepEqual([...audit], [
    { action: "source.create", reason: null, enabled: false },
    { action: "source.update", reason: "人工核对", enabled: true },
    { action: "source.update", reason: "停止收集", enabled: false },
  ]);
});
