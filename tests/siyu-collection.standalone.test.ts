import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type RequestListener } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../skills/siyu-collection/scripts/collect.mjs", import.meta.url));
const source = { id: "operator", name: "城市运营", hosts: ["example.org"], kind: "rss", approved: true, topic: "停车" };
const other = { ...source, id: "policy", name: "政策观察", approved: false };
const row = (id: string, url = "https://example.org/" + id) => ({
  id, title: "停车新政策", source: { name: source.name }, links: { original: url },
  publishedAt: null, discoveredAt: "2026-12-16T03:00:00Z",
});
const page = (items: unknown[], nextCursor: string | null = null) => ({
  schemaVersion: 1, items, page: { count: items.length, hasMore: !!nextCursor, nextCursor },
});

function setup(t: TestContext, sources = [source, other]) {
  const dir = mkdtempSync(join(tmpdir(), "四域 采集-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const profile = join(dir, "profile.json"), file = join(dir, "input");
  writeFileSync(profile, JSON.stringify({ sources }));
  return {
    input(raw: unknown) {
      writeFileSync(file, typeof raw === "string" ? raw : JSON.stringify(raw));
      return file;
    },
    run(command: string, ...args: string[]) {
      return new Promise<{ code: number; data: any }>((resolve, reject) => {
        execFile(process.execPath, [script, command, "--profile", profile, ...args],
          { encoding: "utf8", cwd: dir, timeout: 15_000 }, (err, stdout, stderr) => {
            if (stderr || (err && err.code !== 2 && err.code !== 4)) return reject(err ?? Error(stderr));
            try { resolve({ code: Number(err?.code ?? 0), data: JSON.parse(stdout) }); }
            catch (error) { reject(error); }
          });
      });
    },
  };
}

async function local(t: TestContext, respond: RequestListener) {
  const server = createServer(respond);
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  return String((server.address() as { port: number }).port);
}

test("plan and blocked source reads are offline; no force, arbitrary endpoint or ambiguous source", async t => {
  const { run } = setup(t);
  let hits = 0;
  const port = await local(t, (_, res) => { hits++; res.end(); });
  const result = await run("plan", "--source", "operator");
  assert.deepEqual(result.data.sources, [source]);
  assert.equal(result.data.upstream, "not_checked");
  for (const args of [["--source", "policy"], ["--source", "unknown"], ["--force"], ["--endpoint", "http://example.org"],
    ["--input", "file"], ["--port", "1"], ["--source", "operator", "--source", "policy"]]) {
    assert.equal((await run("read", "--local", "--port", port, ...args)).code, 4);
  }
  assert.equal((await setup(t, [source, { ...other, name: source.name }]).run("plan")).code, 4);
  assert.equal(hits, 0);
});

test("export keeps time basis and deduplicates URLs, refusing unapproved, off-host and credential-bearing links", async t => {
  const { run, input } = setup(t);
  const result = await run("read", "--input", input(page([
    row("one"), row("reprint", "https://example.org/one?utm_source=private-value"),
    row("wrong", "https://example.org.evil.com/secret"), row("bad", "https://user:private-value@example.org/story"),
    row("token", "https://example.org/doc?token=private-value"),
    { ...row("no"), source: { name: other.name }, title: "private-value" },
  ], "next")));
  assert.equal(result.code, 2);
  assert.equal(result.data.evidence.length, 1);
  assert.equal(result.data.evidence[0].timeBasis, "discovered");
  assert.equal(result.data.evidence[0].original, "https://example.org/one");
  assert.equal(result.data.duplicates, 1);
  assert.equal(result.data.coverage[0].rejected, 3);
  assert.equal(result.data.coverage[1].status, "not_approved");
  assert.ok(result.data.gaps.includes("more_pages"));
  assert.doesNotMatch(JSON.stringify(result.data), /private-value/);
});

test("fragment links are rejected without exposing their values or substituting a different URL", async t => {
  const { run, input } = setup(t);
  const { code, data } = await run("read", "--input", input(page([
    row("opaque", "https://example.org/change#abcd-secret-123"),
    row("section", "https://example.org/release#new"),
    row("query", "https://example.org/release#access_token=private"),
  ])));
  assert.equal(code, 2);
  assert.equal(data.coverage[0].rejected, 3);
  assert.deepEqual(data.evidence, []);
  assert.doesNotMatch(JSON.stringify(data), /example\.org|secret|private/);
});

test("differentiate failure, unobserved source, title mismatch and output limits", async t => {
  const { run, input } = setup(t);
  const failed = await run("read", "--input", input({}));
  assert.equal(failed.data.status, "failed");
  assert.equal(failed.data.evidence, undefined);
  const empty = await run("read", "--input", input(page([])));
  assert.equal(empty.data.coverage[0].status, "not_observed");
  const miss = await run("read", "--input", input(page([row("one")])), "--keyword", "视频");
  assert.equal(miss.data.status, "no_title_match");
  const limited = await run("read", "--input", input(page(Array.from({ length: 51 }, (_, i) => row(String(i))))));
  assert.equal(limited.data.evidence.length, 50);
  assert.ok(limited.data.gaps.includes("result_limit"));
});

test("loopback reads forward cursor only, not cookies, private settings, source titles or keywords", async t => {
  const { run } = setup(t);
  const requests: string[] = [];
  const port = await local(t, (req, res) => {
    requests.push(req.url!);
    assert.equal(req.headers.cookie, undefined);
    assert.equal(req.headers.authorization, undefined);
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify(page([row(String(requests.length))], "cursor." + requests.length)));
  });
  const { data, code } = await run("read", "--local", "--port", port, "--keyword", "停车");
  assert.equal(code, 2);
  assert.equal(requests.length, 3);
  assert.deepEqual(requests.map(p => new URL("http://127.0.0.1" + p).searchParams.get("cursor")), [null, "cursor.1", "cursor.2"]);
  assert.ok(requests.every(p => p.startsWith("/api/v1/items?") && !p.includes("%")));
  assert.equal(data.evidence.length, 3);
  assert.ok(data.gaps.includes("more_pages"));
});

test("no redirects or retries; preserve a successful first page on a later rate limit", async t => {
  const { run } = setup(t);
  let requests = 0;
  const port = await local(t, (_req, res) => {
    requests++;
    if (requests === 1) res.writeHead(302, { location: "/private" }).end();
    else if (requests === 2) res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(page([row("1")], "cursor")));
    else res.writeHead(429).end("secret");
  });
  const redirect = await run("read", "--local", "--port", port);
  assert.equal(redirect.code, 4);
  assert.equal(redirect.data.reason, "http_302");
  const partial = await run("read", "--local", "--port", port);
  assert.equal(requests, 3);
  assert.equal(partial.code, 2);
  assert.equal(partial.data.evidence.length, 1);
  assert.deepEqual(partial.data.gaps, ["http_429"]);
});

test("offline RSS and Atom give separate publication/unknown time and never execute XML declarations", async t => {
  const { run, input } = setup(t);
  const feed = (xml: string) => run("feed", "--source", "operator", "--input", input(xml));
  const rss = await feed(`<rss><channel><item><title>停车</title><link>https://example.org/1</link>
    <pubDate>Thu, 17 Dec 2026 02:00:00 GMT</pubDate></item></channel></rss>`);
  assert.equal(rss.code, 0);
  assert.equal(rss.data.evidence[0].publishedAt, "2026-12-17T02:00:00.000Z");
  const atom = await feed(`<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>更新</title>
    <updated>2026-12-15T15:00:00Z</updated><link href="https://example.org/2"/></entry></feed>`);
  assert.equal(atom.code, 2);
  assert.equal(atom.data.evidence[0].timeBasis, "unknown");
  assert.equal(atom.data.evidence[0].discoveredAt, null);
  for (const xml of ['<!DOCTYPE feed><feed/>', "<rss><channel>", "<html>bad</html>", "x".repeat(524289)]) {
    assert.equal((await feed(xml)).code, 4);
  }
});

test("publication chronology preserves valid explicit zones and marks impossible or future dates unknown", async t => {
  const { run, input } = setup(t);
  const dates = [
    ["normal-iso", "2024-02-29T02:00:00+08:00", "2024-02-28T18:00:00.000Z", null],
    ["normal-rfc", "Thu, 29 Feb 2024 02:00:00 +0800", "2024-02-28T18:00:00.000Z", null],
    ["normal-utc", "29 Feb 2024 00:15 UTC", "2024-02-29T00:15:00.000Z", null],
    ["invalid-day", "31 Feb 2026 02:00:00 GMT", null, "invalid_publication_date"],
    ["invalid-leap", "2026-02-29T02:00:00Z", null, "invalid_publication_date"],
    ["invalid-weekday", "Fri, 29 Feb 2024 02:00:00 +0800", null, "invalid_publication_date"],
    ["invalid-clock", "2024-02-29T24:00:00Z", null, "invalid_publication_date"],
    ["invalid-offset", "29 Feb 2024 15:04:00 +0860", null, "invalid_publication_date"],
    ["unknown-zone", "29 Feb 2024 02:00:00", null, "invalid_publication_date"],
    ["future", "2099-02-27T02:00:00Z", null, "future_publication_date"],
  ];
  const entries = dates.map(([id, date]) => `<item><title>${id}</title><link>https://example.org/${id}</link><pubDate>${date}</pubDate></item>`).join("");
  const { code, data } = await run("feed", "--source", "operator", "--input", input(`<rss><channel>${entries}</channel></rss>`));
  assert.equal(code, 2);
  assert.deepEqual(data.evidence.map((e: { title: string; publishedAt: string | null; dateIssue: string | null }) =>
    [e.title, e.publishedAt, e.dateIssue]), dates.map(([id, , date, issue]) => [id, date, issue]));
  for (const item of data.evidence) {
    assert.equal(item.timeBasis, item.publishedAt ? "published" : "unknown");
    assert.equal(item.discoveredAt, null);
  }
  assert.ok(data.gaps.includes("future_publication_date"));
  assert.ok(data.gaps.includes("invalid_publication_date"));
});
