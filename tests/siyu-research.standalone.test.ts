import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { decode } from "../modules/creative/cards.ts";

const script = fileURLToPath(new URL("../skills/siyu-research/scripts/collect.mjs", import.meta.url));
const asOf = "2026-12-17T03:00:00Z";
const title = "新一代停车场道闸在地面站试用";
const config = {
  categories: ["parking"], windowHours: 24, keywords: { any: ["停车"], exclude: ["宣传"] },
  sourceLabels: { operator: "发布方" }, sourceIds: ["operator"], maxItems: 2, style: "experiment",
};
const row = (id: string, fields = {}) => ({
  id, title, originalTitle: null, summary: "站点内容尚待复核", selected: true, reason: "可关注", category: "parking",
  source: { name: "发布方" }, links: { original: `https://example.org/${id}`, aihot: `http://127.0.0.1:3000/items/${id}` },
  publishedAt: "2026-12-17T02:00:00.000Z", discoveredAt: "2026-12-17T02:30:00.000Z", score: 1,
  attribution: { name: "四域观察", url: `http://127.0.0.1:3000/items/${id}` }, ...fields,
});
const actual = row("primary");
const response = (items: unknown[], more = false) => ({
  schemaVersion: 1, query: { mode: "selected", category: null, q: null, window: "7d", by: "published", ordering: "by=published" },
  items, page: { count: items.length, hasMore: more, nextCursor: more ? "opaque" : null },
});
function fixture(t: TestContext, input: unknown, p: unknown = config) {
  const dir = mkdtempSync(join(tmpdir(), "siyu-research-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const data = join(dir, "items.json"), profile = join(dir, "profile.json");
  writeFileSync(data, JSON.stringify(input));
  writeFileSync(profile, JSON.stringify(p));
  return (...extra: string[]) => spawnSync(process.execPath, [script, "--as-of", asOf, "--input", data, "--profile", profile, ...extra], { encoding: "utf8" });
}

test("personal research filters down to evidence-backed leads and reports incomplete input", (t) => {
  const exec = fixture(t, response([
    row("other-category", { category: "charging", score: 100 }),
    row("different-source", { source: { name: "非发布方" } }),
    row("old", { publishedAt: "2026-12-15T11:00:00.000Z" }),
    row("future", { publishedAt: "2026-12-17T04:00:00.000Z" }),
    row("exclusion", { summary: "宣传" }),
    row("keyword-miss", { title: "道闸试用" }),
    row("duplicate", { links: actual.links, publishedAt: "2026-12-17T01:00:00.000Z" }),
    row("unsafe", { links: { ...actual.links, original: "javascript:alert(1)" } }),
    row("discovered", { publishedAt: null }),
    actual,
    row("third", { publishedAt: "2026-12-16T18:00:00.000Z" }),
  ], true));
  const r = exec();
  assert.equal(r.status, 0, r.stderr);
  const d = JSON.parse(r.stdout);
  assert.equal(d.inputHasMore, true);
  assert.equal(d.invalidRows, 1);
  assert.equal(d.matched, 3);
  assert.deepEqual(d.leads.map((x: { evidence: { itemId: string } }) => x.evidence.itemId), ["discovered", "primary"]);
  const first = d.leads[0];
  assert.equal(first.evidence.timeBasis, "discovered");
  assert.equal(first.evidence.original, "https://example.org/discovered");
  assert.equal(first.inspiration.status, "hypothesis");
  assert.equal(first.inspiration.style, "experiment");
  assert.match(first.inspiration.check, /找位耗时/);
});

test("export packs separate stable topic and hypothesis cards readable by the production creative import", (t) => {
  const exec = fixture(t, response([actual]));
  const a = exec("--format", "cards"), b = exec("--format", "cards");
  assert.equal(a.status, 0, a.stderr);
  assert.equal(a.stdout, b.stdout);
  const cards = decode(a.stdout);
  assert.ok(cards);
  assert.deepEqual(cards.map((c) => c.kind), ["topic", "idea"]);
  assert.ok(cards.every((c) => c.source === actual.links.original));
  assert.match(cards[0]!.body, /未复核/);
  assert.match(cards[1]!.title, /^选题假设/);
});

test("bad profiles and versions fail without partial output, not a best-effort guess", (t) => {
  for (const bad of [{ ...config, sourceIds: ["fake"] }, { ...config, maxItems: 99 }, { ...config, extra: true }]) {
    const invalid = fixture(t, response([actual]), bad)();
    assert.equal(invalid.status, 1);
    assert.equal(invalid.stdout, "");
    assert.match(invalid.stderr, /siyu-research/);
  }
  const invalid = fixture(t, { ...response([actual]), schemaVersion: 2 })();
  assert.equal(invalid.status, 1);
  assert.equal(invalid.stdout, "");
});

test("empty page produces no invented cards", (t) => {
  const r = fixture(t, response([]))("--format", "cards");
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(decode(r.stdout), []);
});

test("UTF-8 output works without shell redirection and an existing backup is never overwritten", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "siyu-output-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const target = join(dir, "creative-backup.json");
  const exec = fixture(t, response([actual]));
  const a = exec("--format", "cards", "--output", target);
  assert.equal(a.status, 0, a.stderr);
  assert.equal(a.stdout, "");
  const created = readFileSync(target, "utf8");
  assert.equal(decode(created)?.[0]?.title, title);
  assert.equal(exec("--format", "cards", "--output", target).status, 1);
  assert.equal(readFileSync(target, "utf8"), created);
});
