import "../../../tests/setup.ts";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, test } from "node:test";
import Fastify from "fastify";
import { closeDb, sql } from "@aihot/backend/db";
import { config } from "@aihot/backend/config";
import { registerPersonalOwner } from "../api/owner.ts";
import { registerPersonalSources } from "../api/sources.ts";

after(closeDb);

test("PC owner: no fetch on save, scoped preview, fresh confirmation, audit and pause", async t => {
  const app = Fastify();
  const origin = "http://127.0.0.1:32259";
  const token = randomBytes(32).toString("hex");
  process.env.PERSONAL_OWNER_ORIGIN = origin;
  process.env.PERSONAL_OWNER_TOKEN = token;
  process.env.COLLECT_ENABLED = "false";
  registerPersonalOwner(app);
  let reads = 0;
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let variant: "normal" | "empty" | "failed" | "changed" | "delayed" = "normal";
  registerPersonalSources(app, async (snapshot) => {
    reads++;
    assert.equal(snapshot.kind, "rss");
    assert.equal(snapshot.config.feedUrl, "https://news.example.org/new.xml");
    if (variant === "delayed") { entered.resolve(); await release.promise; }
    if (variant === "failed") throw new Error("fixture failure: diagnostic must remain private");
    if (variant === "empty") return { ms: 1, count: 0, items: [] };
    if (variant === "changed") await sql`UPDATE sources SET updated_at = now() + interval '1 second' WHERE id = ${snapshot.id}`;
    return { ms: 1, count: 1, items: [
      { title: "充电公告", url: "https://news.example.org/article?edition=old", publishedAt: new Date("2026-10-04T08:00:00Z"), excerpt: "not displayed" },
    ] };
  });
  t.after(() => app.close());
  const headers = { origin, host: new URL(origin).host };
  const login = await app.inject({ method: "POST", url: "/api/personal/session", headers, remoteAddress: "127.0.0.1", payload: { token } });
  assert.equal(login.statusCode, 200);
  const cookie = String(login.headers["set-cookie"]).split(";")[0]!;
  const call = (payload: object, authorized = true) => app.inject({
    method: "POST", url: "/api/personal/sources", remoteAddress: "127.0.0.1", payload, headers: authorized ? { ...headers, cookie } : headers,
  });
  const add = { action: "add", name: "充电技术公告", url: "https://news.example.org/new.xml" };
  assert.equal((await call(add, false)).statusCode, 401);
  assert.equal((await call({ action: "list" }, false)).statusCode, 401);
  assert.equal((await call({ ...add, enabled: true })).statusCode, 400);
  assert.equal((await call({ ...add, url: "https://news.example.org/new.xml?token=secret" })).statusCode, 400);
  for (const proxy of ["R.JINA.AI.", "s.jina.ai"]) {
    assert.equal((await call({ ...add, url: `https://${proxy}/https://news.example.org/new.xml` })).statusCode, 400);
  }
  const created = await call(add);
  assert.equal(created.statusCode, 200);
  const { id, version, enabled } = created.json();
  assert.equal(enabled, false);
  assert.equal((await call(add)).statusCode, 409);
  const listing = await call({ action: "list" });
  assert.match(listing.headers["cache-control"] as string, /no-store/);
  assert.equal(listing.json().collectEnabled, false);
  assert.equal(listing.json().rows.find((row: { id: string }) => row.id === id).url, add.url);
  assert.equal((await call({ action: "enable", id, version, ticket: randomUUID() })).statusCode, 409);
  const see = { action: "preview", id, version, confirm: true };
  assert.equal((await call({ ...see, confirm: false })).statusCode, 400);
  assert.equal((await call(see, false)).statusCode, 401);
  const original = config.egressPinDns;
  try {
    config.egressPinDns = false;
    assert.equal((await call(see)).statusCode, 403);
  } finally { config.egressPinDns = original; }
  assert.equal(reads, 0);
  variant = "empty";
  assert.equal((await call(see)).json().ticket, null);
  variant = "failed";
  const failure = await call(see);
  assert.equal(failure.statusCode, 502);
  assert.doesNotMatch(failure.body, /diagnostic/);
  variant = "changed";
  assert.equal((await call(see)).statusCode, 409);
  assert.equal((await call(see)).statusCode, 409);
  variant = "normal";
  const { version: currentVersion } = (await call({ action: "list" })).json().rows.find((row: { id: string }) => row.id === id);
  const sample = await call({ ...see, version: currentVersion });
  assert.equal(sample.statusCode, 200);
  assert.equal(sample.json().items[0].url, "https://news.example.org/article");
  assert.equal(reads, 4);
  const command = { action: "enable", id, version: currentVersion, ticket: sample.json().ticket };
  const active = await call(command);
  assert.equal(active.statusCode, 200);
  assert.equal(active.json().enabled, true);
  assert.equal((await call(command)).statusCode, 409);
  const pause = await call({ action: "pause", id, version: active.json().version });
  assert.equal(pause.statusCode, 200);
  assert.equal(pause.json().enabled, false);
  assert.equal((await call({ ...command, version: pause.json().version })).statusCode, 409);
  assert.equal((await call({ action: "list" })).json().collectEnabled, false);
  assert.equal((await sql`SELECT id FROM articles WHERE source_id = ${id}`).length, 0);
  assert.equal((await sql`SELECT id FROM fetch_runs WHERE source_id = ${id}`).length, 0);
  variant = "delayed";
  const waiting = call({ ...see, version: pause.json().version }).then(res => res);
  await entered.promise;
  const logout = await app.inject({ method: "DELETE", url: "/api/personal/session", headers: { ...headers, cookie }, remoteAddress: "127.0.0.1" });
  release.resolve();
  assert.equal(logout.statusCode, 200);
  const expired = await waiting;
  assert.equal(expired.statusCode, 401);
  assert.doesNotMatch(expired.body, /充电公告|ticket/);
  const log = await sql`SELECT action FROM audit_log WHERE subject = ${"source:" + id} ORDER BY id`;
  assert.deepEqual(log.map(item => item.action), ["source.create", "source.update", "source.update"]);
});
