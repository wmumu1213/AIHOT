import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const dir = mkdtempSync(join(tmpdir(), "siyu-social-"));
after(() => rmSync(dir, { recursive: true, force: true }));
const script = fileURLToPath(new URL("../scripts/social-intake.mjs", import.meta.url));
const input = join(dir, "manual.json");
function run(document, ...args) {
  writeFileSync(input, typeof document === "string" ? document : JSON.stringify(document));
  return spawnSync(process.execPath, [
    "--permission", "--allow-fs-read=" + script, "--allow-fs-read=" + dir, "--allow-fs-write=" + dir,
    script, "--input", input, ...args,
  ], { encoding: "utf8", maxBuffer: 4 * 1024 * 1024 });
}
function accept(batches, ...args) {
  const result = run({ batches }, ...args);
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}
function reject(batches, ...args) {
  const result = run({ batches }, ...args);
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.doesNotMatch(result.stderr, /SYNTHETIC_PRIVATE/);
  assert.match(result.stderr, /social-intake:/);
}

const observedAt = "2024-02-29T18:00:00+08:00";
const window = { start: "2024-02-29T09:00:00Z", end: "2024-02-29T10:00:00Z" };
const base = { observedAt, status: "observed", origin: "user_selection", scope: "unknown", window: null };
const xhs = { ...base, ref: "ref-1", platform: "xiaohongshu", scope: "personalized",
  items: [{ title: "模拟：泊车", url: "https://www.xiaohongshu.com/explore/abcdef0123456789abcdef01", rank: 8 }] };
const dy = { ...base, ref: "ref-2", platform: "douyin", scope: "public_chart", window, origin: "authorized_export",
  items: [{ title: "模拟：充电", url: "https://www.douyin.com/video/1234567890123456789", rank: 1 }] };
const bili = { ...base, ref: "ref-3", platform: "bilibili",
  items: [{ title: "模拟：视频", url: "https://m.bilibili.com/video/BV1000000000/" }] };
const change = (batch, item) => ({ ...batch, items: [{ ...batch.items[0], ...item }] });

test("three platform records accepted and attributed without leaking share parameters", () => {
  const alias = { ...xhs.items[0], url: "https://xiaohongshu.com/discovery/item/ABCDEF0123456789ABCDEF01?xsec_token=SYNTHETIC_PRIVATE#frag" };
  const review = accept([{ ...xhs, items: [xhs.items[0], alias] }, dy, bili]);
  assert.deepEqual(review.missingPlatforms, []);
  assert.equal(review.verification, "unverified");
  assert.equal(review.publish, false);
  assert.equal(review.leads.length, 3);
  assert.equal(review.snapshots[0].observedCount, 2);
  assert.equal(review.snapshots[0].uniqueCount, 1);
  assert.equal(review.snapshots[0].observedAt, "2024-02-29T10:00:00.000Z");
  assert.equal(review.snapshots[0].scope, "personalized");
  assert.equal(review.snapshots[1].origin, "authorized_export");
  assert.equal(review.snapshots[1].window.end, review.snapshots[1].observedAt);
  assert.equal(review.leads[0].observations[0].parametersRemoved, true);
  assert.equal(review.leads[0].url, xhs.items[0].url);
  assert.equal(review.leads[1].observations[0].rank, 1);
  assert.equal(review.leads[2].observations[0].rank, null);
  assert.equal(review.leads[2].url, "https://www.bilibili.com/video/BV1000000000");
  assert.doesNotMatch(JSON.stringify(review), /SYNTHETIC_PRIVATE|frag/);
});

test("missing, disabled, inaccessible, and zero observed rows remain distinct", () => {
  const disabled = { ref: "ref-1", platform: "xiaohongshu", observedAt, status: "disabled" };
  const result = accept([disabled, { ...disabled, ref: "ref-4", status: "unavailable" }, { ...dy, items: [] }]);
  assert.deepEqual(result.missingPlatforms, ["bilibili"]);
  assert.deepEqual(result.snapshots.map(s => [s.status, s.observedCount]), [["disabled", null], ["unavailable", null], ["observed", 0]]);
  reject([{ ...disabled, items: [] }]);
  reject([{ ...xhs, items: [] }]);
  reject([{ ...dy, window: null, items: [] }]);
  reject([], "--format", "cards");
});

test("different snapshots preserve observations, latest cards are deterministic, attributed and explicitly unverified", () => {
  const next = { ...change(dy, { rank: 3 }), ref: "ref-4", observedAt: "2024-02-29T10:15:00Z" };
  const result = accept([next, dy]);
  assert.equal(result.leads.length, 1);
  assert.deepEqual(result.leads[0].observations.map(o => [o.ref, o.rank]), [["ref-4", 3], ["ref-2", 1]]);
  const [card] = accept([next, dy], "--format", "cards");
  assert.deepEqual(accept([dy, next], "--format", "cards"), [card]);
  assert.equal(card.source, dy.items[0].url);
  assert.match(card.id, /^[a-f0-9]{32}$/);
  assert.match(card.title, /^待核验/);
  assert.match(card.context, /抖音.*未核验.*ref-4.*2024-02-29T10:15:00.000Z.*公开榜单.*名次 3/);
});

test("unresolved shares are review-only, unranked and never expanded by the CLI", () => {
  const shares = [change(xhs, { url: "https://xhslink.com/a/synthetic", rank: null }),
    change(dy, { url: "https://v.douyin.com/synthetic/?share=123", rank: null }),
    change(bili, { url: "https://b23.tv/synthetic" })];
  const review = accept(shares);
  assert.equal(review.leads.length, 3);
  assert.ok(review.leads.every(l => l.unresolvedShare));
  reject(shares, "--format", "cards");
  reject([change(shares[0], { rank: 1 })]);
});

test("reject unsupported platforms, homepages, aliases, cross-platform and non-content paths", () => {
  for (const url of ["http://www.douyin.com/video/1234567890123456789", "https://www.douyin.com/",
    "https://www.douyin.com/user/SYNTHETIC_PRIVATE", "https://www.douyin.com@localhost/video/1234567890123456789",
    "https://www.douyin.com:443/video/1234567890123456789", "https://www.douyin.com.invalid/video/1234567890123456789",
    "https://www.douyin.com/a/../video/1234567890123456789", "https://v.douyin.com/%2e%2e/SYNTHETIC_PRIVATE",
    "https://v.douyin.com/public\\user", "https://v.douyin.com/public\nuser", bili.items[0].url]) {
    reject([change(dy, { url })]);
  }
  reject([{ ...dy, platform: "constructor" }]);
  reject([{ ...xhs, scope: "public_chart" }]);
});

test("reject ambiguous or impossible dates, chronology, duplicate evidence and fabricated ordinal context", () => {
  for (const value of ["2023-02-29T10:00:00Z", "2024-01-01T10:00:00", "2024-01-01T24:00:00Z", "2099-01-01T00:00:00Z"]) {
    reject([{ ...xhs, observedAt: value }]);
  }
  reject([{ ...dy, window: { ...window, end: "2024-02-29T10:01:00Z" } }]);
  reject([{ ...dy, window: { ...window, start: window.end } }]);
  reject([dy, dy]);
  reject([{ ...dy, items: [...dy.items, { ...dy.items[0], rank: 2 }] }]);
  reject([change(bili, { rank: 1 })]);
  for (const rank of [0, -1, 1.5, "2"]) reject([change(dy, { rank })]);
});

test("unknown fields, unsafe text and invalid JSON are never reflected in errors", () => {
  for (const key of ["account", "comments", "cookie", "rawText", "token", "endpoint"]) {
    reject([change(dy, { [key]: "SYNTHETIC_PRIVATE" })]);
  }
  for (const title of [" @SYNTHETIC_PRIVATE", "cookie=SYNTHETIC_PRIVATE", "xsec_token=SYNTHETIC_PRIVATE", "13800000000", "1".repeat(141)]) {
    reject([change(dy, { title })]);
  }
  const result = run('{"SYNTHETIC_PRIVATE":');
  assert.equal(result.status, 1);
  assert.doesNotMatch(result.stderr, /SYNTHETIC_PRIVATE/);
});

test("exclusive local outputs, no overwrites, no malformed partial results or undisclosed truncation", () => {
  const out = join(dir, "draft.json");
  const result = run({ batches: [dy] }, "--output", out);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, "");
  const raw = readFileSync(out, "utf8");
  reject([xhs], "--output", out);
  assert.equal(readFileSync(out, "utf8"), raw);
  reject([dy], "--output", "//host/share/SYNTHETIC_PRIVATE.json");
  reject([dy], "--output", "out.json:hidden.json");
  reject([{ ...dy, items: Array(1001).fill(dy.items[0]) }]);
  reject([{ ...bili, items: Array.from({ length: 501 }, (_, i) => ({ title: "模拟", url: "https://www.bilibili.com/video/av" + (i + 1) })) }], "--format", "cards");
});

test("repeated options fail before reading another input or creating an output", () => {
  const first = join(dir, "first.json"), second = join(dir, "second.json");
  for (const args of [["--input=" + input], ["--output", first, "--output=" + second], ["--format=review", "--format", "cards"]]) {
    const result = run({ batches: [dy] }, ...args);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /provide each option only once/);
  }
  for (const output of [first, second]) assert.throws(() => readFileSync(output), { code: "ENOENT" });
});
