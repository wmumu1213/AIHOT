import { createHash } from "node:crypto";
import { lstatSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";

const names = { xiaohongshu: "小红书", douyin: "抖音", bilibili: "哔哩哔哩" };
const origins = { user_selection: "人工选取", authorized_export: "声明授权的导出（未核验）" };
const scopes = { personalized: "个性化", public_chart: "公开榜单（自报）", unknown: "范围未知" };

class Invalid extends Error {}
function check(ok, reason) {
  if (!ok) throw new Invalid(reason);
}
function fields(value, keys) {
  check(value && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).every(k => keys.includes(k)), "unexpected fields");
}
function time(raw, now) {
  check(typeof raw === "string"
    && /^20\d\d-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00))$/.test(raw)
    && Number.isFinite(Date.parse(raw)) && Date.parse(raw) <= now
    && new Date(raw.slice(0, 10)).toISOString().slice(0, 10) === raw.slice(0, 10),
  "expected a valid, non-future timestamp with a timezone");
  return new Date(raw).toISOString();
}

// Only exact HTTPS routes. Match the raw path before URL parsers can collapse traversal.
// No URL resolution, requests or fallback to an externally supplied host.
function link(platform, raw) {
  check(typeof raw === "string" && raw.length <= 2048 && !/[\s\\\p{C}]/u.test(raw), "invalid URL");
  const clean = raw.split(/[?#]/, 1)[0];
  const parts = /^https:\/\/([A-Za-z0-9.]+)\/(.+?)\/?$/i.exec(clean);
  check(parts, "expected a public HTTPS content link");
  const host = parts[1].toLowerCase();
  const path = parts[2];
  let id, route;
  if (platform === "xiaohongshu" && /^(?:www\.)?xiaohongshu\.com$/.test(host)) {
    id = /^(?:explore|discovery\/item)\/([a-fA-F0-9]{24})$/.exec(path)?.[1].toLowerCase();
    route = "www.xiaohongshu.com/explore/";
  }
  if (platform === "douyin" && /^(?:www\.)?douyin\.com$/.test(host)) {
    const match = /^(video|note)\/([1-9]\d{14,19})$/.exec(path);
    id = match?.[2];
    route = "www.douyin.com/" + match?.[1] + "/";
  }
  if (platform === "bilibili" && /^(?:(?:www|m)\.)?bilibili\.com$/.test(host)) {
    id = /^video\/(BV1[A-Za-z0-9]{9}|av[1-9]\d{0,19})$/.exec(path)?.[1];
    route = "www.bilibili.com/video/";
  }
  if (id) return { key: platform + ":" + id, url: "https://" + route + id, unresolvedShare: false };

  const allowed = { xiaohongshu: "xhslink.com", douyin: "v.douyin.com", bilibili: "b23.tv" };
  check(host === allowed[platform] && (platform === "xiaohongshu"
    ? /^(?:[am]\/)?[a-zA-Z0-9_-]{4,32}$/ : /^[a-zA-Z0-9_-]{4,32}$/).test(path), "unsupported platform link");
  return { key: platform + ":share:" + path, url: "https://" + host + "/" + path + (platform === "douyin" ? "/" : ""), unresolvedShare: true };
}

function snapshot(batch, now) {
  const { platform, status, ref } = batch;
  check(typeof platform === "string" && Object.hasOwn(names, platform), "invalid platform");
  check(typeof ref === "string" && /^ref-[0-9]{1,8}$/.test(ref), "invalid local ref");
  const observedAt = time(batch.observedAt, now);
  const common = ["ref", "platform", "status", "observedAt"];
  if (status === "disabled" || status === "unavailable") {
    fields(batch, common);
    return { platform, status, ref, observedAt, observedCount: null };
  }
  fields(batch, [...common, "origin", "scope", "window", "items"]);
  const { origin, scope, window, items } = batch;
  check(status === "observed" && typeof origin === "string" && Object.hasOwn(origins, origin)
    && typeof scope === "string" && Object.hasOwn(scopes, scope), "invalid observation context");
  check(platform !== "xiaohongshu" || scope !== "public_chart", "do not treat Xiaohongshu as a public chart");
  let period = null;
  if (window !== null) {
    fields(window, ["start", "end"]);
    const start = time(window.start, now), end = time(window.end, now);
    check(start < end && end <= observedAt, "invalid observation window");
    period = { start, end };
  }
  check(Array.isArray(items) && (items.length || (origin === "authorized_export" && period && scope !== "unknown")),
    "empty observation requires an exported, scoped window");
  return { platform, status, ref, observedAt, origin, scope, window: period, observedCount: items.length };
}

function intake(input, now) {
  fields(input, ["batches"]);
  check(Array.isArray(input.batches) && input.batches.length <= 100, "expected up to 100 batches");
  const refs = new Set(), leads = new Map(), snapshots = [];
  let total = 0;
  for (const batch of input.batches) {
    check(batch && typeof batch === "object", "invalid batch");
    const s = snapshot(batch, now);
    check(!refs.has(s.ref), "repeated snapshot reference");
    refs.add(s.ref);
    snapshots.push(s);
    if (s.status !== "observed") continue;
    total += s.observedCount;
    check(total <= 1000, "max 1000 input records");
    const seen = new Map();
    for (const item of batch.items) {
      fields(item, ["title", "url", "rank"]);
      const { title, url, rank = null } = item;
      check(typeof title === "string" && title.length <= 140 && title.trim()
        && !/[\p{C}@<>]|https?:|\b(?:bearer|cookie|session|[a-z_]*token|password|secret|api[_-]?key)\b|(?:\+?86)?1[3-9]\d{9}/iu.test(title),
      "expected a short, redacted topic title");
      const target = link(s.platform, url);
      check(rank === null || (s.scope !== "unknown" && !target.unresolvedShare && Number.isSafeInteger(rank) && rank > 0),
        "rank requires a scoped canonical observation");
      const entry = { ref: s.ref, title: title.trim(), rank, parametersRemoved: /[?#]/.test(url) };
      const previous = seen.get(target.key);
      if (previous) {
        check(previous.rank === rank && previous.title === entry.title, "conflicting duplicate within snapshot");
        previous.parametersRemoved ||= entry.parametersRemoved;
        continue;
      }
      seen.set(target.key, entry);
      if (!leads.has(target.key)) leads.set(target.key, { ...target, platform: s.platform, observations: [] });
      const lead = leads.get(target.key);
      check(lead.url === target.url, "conflicting content routes");
      lead.observations.push(entry);
    }
    s.uniqueCount = seen.size;
  }
  return {
    format: "siyu-social-review-v1", verification: "unverified", publish: false,
    missingPlatforms: Object.keys(names).filter(p => !snapshots.some(s => s.platform === p)),
    snapshots, leads: [...leads.values()],
  };
}

// Explicit, lossy preview for Creative library. Keep the full review as the audit record.
function cards(review) {
  check(review.leads.length > 0 && review.leads.length <= 500, "cards require 1..500 leads");
  const byRef = new Map(review.snapshots.map(s => [s.ref, s]));
  return review.leads.map(({ url, observations, unresolvedShare }) => {
    check(!unresolvedShare, "replace short shares with checked canonical links before exporting cards");
    const latest = observations.reduce((a, b) => byRef.get(a.ref).observedAt > byRef.get(b.ref).observedAt ? a : b);
    const { ref, platform, observedAt, origin, scope, window } = byRef.get(latest.ref);
    const period = window ? window.start + " ~ " + window.end : "未知";
    return {
      id: createHash("sha256").update(JSON.stringify(["topic", url, ""])).digest("hex").slice(0, 32),
      kind: "topic", title: "待核验 · " + latest.title, source: url, updated: observedAt,
      body: "仅供个人核对的线索，非全站热度或发布许可。共 " + observations.length + " 次记录，仅显示最近一次。",
      context: names[platform] + " · " + origins[origin] + " · " + ref + " · 观察时间 " + observedAt
        + " · " + scopes[scope] + " · 窗口 " + period + " · 该次名次 " + (latest.rank ?? "未知"),
    };
  });
}

function localJson(file) {
  check(typeof file === "string" && /\.json$/i.test(file) && !/^[\\/]{2}|[\p{C}]/u.test(file)
    && !file.replace(/^[a-zA-Z]:[\\/]/, "").includes(":"), "expected a local JSON path");
  return file;
}
try {
  const { values, tokens } = parseArgs({ tokens: true, options: {
    input: { type: "string" }, output: { type: "string" }, format: { type: "string", default: "review" },
  } });
  check(new Set(tokens.map(t => t.name)).size === tokens.length, "provide each option only once");
  check(["review", "cards"].includes(values.format), "expected review or cards");
  const file = localJson(values.input);
  const info = lstatSync(file);
  check(info.isFile() && info.size <= 1_048_576, "expected an ordinary JSON file <=1 MiB");
  const result = intake(JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, "")), Date.now());
  const data = JSON.stringify(values.format === "cards" ? cards(result) : result, null, 2) + "\n";
  if (values.output !== undefined) writeFileSync(localJson(values.output), data, { flag: "wx", mode: 0o600 });
  else process.stdout.write(data);
} catch (err) {
  // File paths, rejected URLs, JSON parse errors and arguments can contain secrets.
  const reason = err instanceof Invalid ? err.message : "check arguments, JSON and local files; output must be new";
  process.stderr.write("social-intake: " + reason + "\n");
  process.exitCode = 1;
}
