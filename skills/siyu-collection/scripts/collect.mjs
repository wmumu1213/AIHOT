import { closeSync, fstatSync, lstatSync, openSync, readSync } from "node:fs";
import { get } from "node:http";
import { createRequire } from "node:module";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";

const HELP = `siyu-collection · 四域观察 · Node 24
  plan [--profile my-sources.json]
  read --profile my-sources.json (--input items.json | --local [--port 3000])
  feed --profile my-sources.json --source rss-runway-dev --input saved.xml
可附加 --source 别名、--keyword 关键词。默认只计划，不派发抓取。
read 只读本人公开文章导出或直连本机 API；feed 只解析获准的本地 RSS/Atom。
来源状态来自个人配置，不证明后台启用。退出码 0 样本/计划，2 不完整，4 失败或受阻。`;
const MAX_BYTES = 2 * 1024 * 1024;
const MAX_PAGES = 3;
const MAX_RESULTS = 50;
const text = (v, n) => typeof v === "string" && v.length > 0 && v.length <= n && v === v.trim() && !/[\p{Cc}\p{Cf}]/u.test(v);
const fold = v => v.normalize("NFKC").toLowerCase();
const alias = v => text(v, 80) && /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(v);
const host = v => text(v, 253) && /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(v)
  && !/\.(?:local|internal|localhost)$/.test(v);
class Stop extends Error {}
class ReadFailure extends Error {}
function requireOk(condition, code) {
  if (!condition) throw new Stop(code);
}

// No URL input, named pipes, UNC paths or unbounded reads. Never echo OS/parser errors.
function localFile(file, cap = MAX_BYTES) {
  requireOk(typeof file === "string" && !/^[\\/]{2}/.test(file) && lstatSync(file).isFile(), "invalid_file");
  const fd = openSync(file, "r");
  try {
    const metadata = fstatSync(fd);
    requireOk(metadata.isFile() && metadata.size <= cap, "invalid_file_size");
    const buf = Buffer.alloc(metadata.size + 1);
    let bytes = 0;
    while (bytes < buf.length) {
      const n = readSync(fd, buf, bytes, buf.length - bytes, null);
      if (!n) break;
      bytes += n;
    }
    requireOk(bytes === metadata.size, "file_changed");
    return new TextDecoder("utf-8", { fatal: true }).decode(buf.subarray(0, bytes));
  } finally {
    closeSync(fd);
  }
}

function scope(options) {
  const input = JSON.parse(localFile(options.profile ?? fileURLToPath(new URL("../profile.example.json", import.meta.url)), 64 * 1024));
  const list = input?.sources;
  requireOk(Object.keys(input ?? {}).length === 1 && Array.isArray(list) && list.length > 0 && list.length <= 50, "invalid_profile");
  const ids = new Set(), names = new Set();
  for (const s of list) {
    requireOk(s && Object.keys(s).length === 6 && alias(s.id) && text(s.name, 200) && text(s.topic, 100)
      && ["rss", "web_list", "json_list", "export"].includes(s.kind) && typeof s.approved === "boolean"
      && Array.isArray(s.hosts) && s.hosts.length >= 1 && s.hosts.length <= 10 && s.hosts.every(host)
      && !ids.has(s.id) && !names.has(s.name), "invalid_or_ambiguous_source");
    ids.add(s.id);
    names.add(s.name);
  }
  requireOk(options.source === undefined || ids.has(options.source), "unknown_source");
  return list.filter(s => !options.source || s.id === options.source);
}

// A single fixed read-only path. node:http with agent:false does not use global proxy settings or follow redirects.
function localPage(port, cursor) {
  const params = new URLSearchParams({ mode: "all", window: "7d", by: "published", limit: "100" });
  if (cursor) params.set("cursor", cursor);
  return new Promise((resolve, reject) => {
    const req = get({
      host: "127.0.0.1", port, agent: false, path: "/api/v1/items?" + params,
      headers: { Accept: "application/json", "User-Agent": "SiyuCollection/1" },
      signal: AbortSignal.timeout(5000),
    }, response => {
      const stop = code => { reject(new Stop(code)); response.destroy(); };
      if (response.statusCode !== 200) return stop("http_" + response.statusCode);
      if (!/^application\/json(?:\s*;|$)/i.test(response.headers["content-type"] ?? "")) return stop("invalid_response_type");
      const chunks = [];
      let size = 0;
      response.on("error", reject);
      response.on("data", chunk => {
        size += chunk.length;
        if (size > MAX_BYTES) return stop("response_too_large");
        chunks.push(chunk);
      });
      response.on("end", () => resolve(Buffer.concat(chunks)));
    });
    req.on("error", reject);
  });
}

async function readPages(opts) {
  const rows = [], gaps = [];
  let cursor, pages = 0;
  const seen = new Set();
  do {
    try {
      const raw = opts.local
        ? new TextDecoder("utf-8", { fatal: true }).decode(await localPage(Number(opts.port ?? 3000), cursor))
        : localFile(opts.input);
      const { schemaVersion, items, page } = JSON.parse(raw);
      requireOk(schemaVersion === 1 && Array.isArray(items) && items.length <= 100
        && typeof page?.hasMore === "boolean" && page.count === items.length, "invalid_page");
      pages++;
      rows.push(...items);
      if (!page.hasMore) break;
      if (!opts.local || pages === MAX_PAGES) { gaps.push("more_pages"); break; }
      cursor = page.nextCursor;
      requireOk(text(cursor, 2048) && /^[\w.-]+$/.test(cursor) && !seen.has(cursor) && items.length, "invalid_cursor");
      seen.add(cursor);
    } catch (error) {
      const code = error instanceof Stop ? error.message : "unreadable_page";
      if (!pages) throw new ReadFailure(code);
      gaps.push(code);
      break;
    }
  } while (cursor);
  return { rows, gaps, pages };
}

function timestamp(value) {
  if (!text(value, 40)) return null;
  // Date.parse rolls dates such as Feb 31 and 24:00 forward instead of rejecting them.
  const parts = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(value);
  if (!parts || !Number.isFinite(Date.parse(value)) || new Date(parts[1]).toISOString().slice(0, 10) !== parts[1]) return null;
  return new Date(value).toISOString();
}

const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".toLowerCase().split(" ");
const WEEKDAYS = "Sun Mon Tue Wed Thu Fri Sat".toLowerCase().split(" ");
function feedTimestamp(value) {
  const iso = timestamp(value);
  if (iso || !text(value, 64)) return iso;
  // Strict explicit-zone RFC-style feed dates; don't guess a zone or feed parser's calendar correction.
  const match = /^(?:(Sun|Mon|Tue|Wed|Thu|Fri|Sat), +)?(\d{1,2}) +([a-z]{3}) +(\d{4}) +(\d\d):(\d\d)(?::(\d\d))? +(GMT|UTC|[+-]\d{4})$/i.exec(value);
  if (!match) return null;
  const [, weekday, day, monthName, year, hour, minute, second = "00", zone] = match;
  const month = MONTHS.indexOf(monthName.toLowerCase()) + 1;
  if (!month) return null;
  const ymd = `${year}-${String(month).padStart(2, "0")}-${day.padStart(2, "0")}`;
  const offset = /^[+-]/.test(zone) ? zone.slice(0, 3) + ":" + zone.slice(3) : "Z";
  const date = timestamp(`${ymd}T${hour}:${minute}:${second}${offset}`);
  if (!date || (weekday && WEEKDAYS[new Date(ymd).getUTCDay()] !== weekday.toLowerCase())) return null;
  return date;
}

// This adapter only reads saved files, never invokes a fetching method, evaluates markup or follows links.
function savedFeed(file, name) {
  const xml = localFile(file, 512 * 1024);
  requireOk(!/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(xml), "unsafe_xml");
  const fromBackend = createRequire(new URL("../../../packages/backend/package.json", import.meta.url));
  const { XMLParser } = fromBackend("fast-xml-parser");
  const parsed = new XMLParser({ ignoreAttributes: false, parseTagValue: false, maxNestedTags: 30,
    ignoreDeclaration: true, ignorePiTags: true }).parse(xml, true);
  const feed = parsed.feed ?? parsed.rss?.channel;
  requireOk(feed && typeof feed === "object" && Object.keys(parsed).length === 1, "invalid_feed");
  const many = value => value == null ? [] : [value].flat();
  const list = many(parsed.feed ? feed.entry : feed.item);
  requireOk(list.length <= 500, "feed_too_large");
  const rows = list.map(item => {
    const link = parsed.feed ? many(item?.link).find(l => !l?.["@_rel"] || l["@_rel"] === "alternate")?.["@_href"] : item?.link;
    const printedDate = item?.published ?? item?.pubDate ?? item?.["dc:date"];
    const publishedAt = feedTimestamp(printedDate);
    return {
      title: item?.title?.["#text"] ?? item?.title, source: { name }, links: { original: link }, publishedAt,
      malformedPublicationDate: printedDate != null && !publishedAt,
    };
  });
  return { rows, pages: 1, gaps: [] };
}

function article(raw, source, offline, observedAt) {
  const original = raw?.links?.original;
  if (!text(raw?.title, 1000) || !text(original, 2048) || !/^https?:\/\//i.test(original) || /[\s\\]/.test(original)) return null;
  const url = URL.parse(original);
  if (!url || url.port || url.username || url.password || original.includes("#") || !source.hosts.includes(url.hostname)) return null;
  // Never expose unsafe parameters or fragments, or strip them and silently point to different content.
  for (const key of [...url.searchParams.keys()]) {
    if (!/^utm_[a-z_]+$/i.test(key)) return null;
    url.searchParams.delete(key);
  }
  const parsedPublication = timestamp(raw.publishedAt), parsedDiscovery = timestamp(raw.discoveredAt);
  if (!offline && (!text(raw.id, 80) || !/^[a-zA-Z0-9_-]+$/.test(raw.id) || !parsedDiscovery || (!parsedPublication && raw.publishedAt !== null))) return null;
  const futurePublication = parsedPublication && Date.parse(parsedPublication) > observedAt;
  const futureDiscovery = parsedDiscovery && Date.parse(parsedDiscovery) > observedAt;
  const publishedAt = futurePublication ? null : parsedPublication, discoveredAt = futureDiscovery ? null : parsedDiscovery;
  return {
    sourceId: source.id, sourceName: source.name, itemId: offline ? null : raw.id,
    title: raw.title, original: url.href, publishedAt, discoveredAt,
    timeBasis: publishedAt ? "published" : discoveredAt ? "discovered" : "unknown",
    dateIssue: futurePublication ? "future_publication_date" : offline && raw.malformedPublicationDate ? "invalid_publication_date"
      : futureDiscovery ? "future_discovery_date" : null,
  };
}

function review({ rows, pages, gaps }, sources, keyword, mode) {
  const observedAt = Date.now();
  const coverage = sources.map(({ id, name, approved }) => ({
    id, name, status: approved ? "not_observed" : "not_approved", valid: 0, rejected: 0, matched: 0,
  }));
  const evidence = [], seen = new Set();
  let duplicates = 0, outsideScope = 0;
  for (const raw of rows) {
    const i = sources.findIndex(s => s.approved && s.name === raw?.source?.name);
    if (i < 0) {
      outsideScope++;
      if (!text(raw?.source?.name, 200)) gaps.push("missing_source");
      continue;
    }
    const item = article(raw, sources[i], mode === "feed", observedAt);
    const counts = coverage[i];
    if (!item) { counts.rejected++; gaps.push("rejected_rows"); continue; }
    counts.valid++;
    if (keyword && !fold(item.title).includes(fold(keyword))) continue;
    counts.matched++;
    if (item.dateIssue) gaps.push(item.dateIssue);
    if (item.timeBasis === "unknown") gaps.push("unknown_publication_date");
    if (seen.has(item.original)) { duplicates++; continue; }
    seen.add(item.original);
    if (evidence.length === MAX_RESULTS) { gaps.push("result_limit"); continue; }
    evidence.push(item);
  }
  for (const c of coverage) {
    if (c.matched) c.status = "matched";
    else if (c.valid) c.status = "no_title_match";
    else if (c.rejected) c.status = "invalid_rows";
    else if (c.status === "not_observed") gaps.push("source_not_observed");
  }
  const status = gaps.length ? "partial" : evidence.length ? "sample" : "no_title_match";
  return {
    observedAt: new Date(observedAt).toISOString(), status, mode, keyword: keyword ?? null, pages, inspected: rows.length,
    outsideScope, duplicates, gaps: [...new Set(gaps)], coverage, evidence,
  };
}

async function main([command, ...args]) {
  if (!command || ["help", "--help", "-h"].includes(command)) return console.log(HELP);
  requireOk(["plan", "read", "feed"].includes(command), "unknown_command");
  const value = { type: "string" };
  const { values: opts, tokens } = parseArgs({ args, strict: true, tokens: true, options: {
    profile: value, source: value, keyword: value,
    ...(command !== "plan" && { input: value }),
    ...(command === "read" && { local: { type: "boolean" }, port: value }),
  } });
  requireOk(new Set(tokens.map(t => t.name)).size === tokens.length && (opts.keyword === undefined || text(opts.keyword, 80)), "invalid_options");
  requireOk(command === "plan" || opts.profile, "review_profile_first");
  const sources = scope(opts);
  if (command === "plan") return {
    status: "planned", mode: "offline", keyword: opts.keyword ?? null,
    sources: sources.filter(s => !opts.keyword || fold(s.topic + " " + s.name).includes(fold(opts.keyword))),
  };
  requireOk(sources.some(s => s.approved), "no_approved_source");
  requireOk((opts.local ? opts.input === undefined : !!opts.input) && (opts.port === undefined || (opts.local && /^\d{4,5}$/.test(opts.port)
    && +opts.port >= 1024 && +opts.port <= 65535)), "invalid_input_mode");
  if (command === "feed") {
    requireOk(opts.source && sources[0].kind === "rss", "select_one_approved_feed");
    return review(savedFeed(opts.input, sources[0].name), sources, opts.keyword, "feed");
  }
  return review(await readPages(opts), sources, opts.keyword, opts.local ? "local_public_api" : "export");
}

let result;
try {
  result = await main(process.argv.slice(2));
} catch (error) {
  result = error instanceof ReadFailure ? { status: "failed", reason: error.message }
    : { status: "blocked", reason: error instanceof Stop ? error.message : "invalid_options_file_or_format" };
}
if (result) {
  console.log(JSON.stringify({ observedAt: new Date().toISOString(), upstream: "not_checked", ...result }, null, 2));
  process.exitCode = ["blocked", "failed"].includes(result.status) ? 4 : result.status === "partial" ? 2 : 0;
}
