import { createHash } from "node:crypto";
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";

const CATEGORIES = {
  "ai-video": ["同一段素材，变化是否出现在镜头衔接与动作连续性？", "对照同一脚本的可用秒数和人工返工"],
  parking: ["初次入场的司机会在哪里多绕一圈？", "对照同一时段的进场、找位耗时与人工介入"],
  charging: ["节省的是充电时间还是排队时间？", "区分排队、插枪到充电、结束到释放车位的时间"],
  "enterprise-ai": ["自动化省掉了哪一步，又增加了哪一步复核？", "对照相同任务量的总耗时、复核比例和返工"],
};
const STYLES = {
  "short-video": "同一角色在同一场景做两次；用可见动作和差异做开场，不预设结果。",
  "industry-note": "分开写公开证据、适用范围和未知；找一项反例再决定结论。",
  experiment: "固定任务和控制变量，事先写清判定指标；正常与反例各跑一次。",
};
const obj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const text = (v, n) => typeof v === "string" && v.trim() && v.length <= n;
const iso = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}T/.test(v) && /(?:Z|[+-]\d{2}:\d{2})$/.test(v) && Number.isFinite(Date.parse(v));
const id = (v) => typeof v === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(v);
const normalized = (v) => v.normalize("NFKC").toLowerCase();
const compare = (a, b) => a === b ? 0 : a < b ? -1 : 1;

function read(file, maxBytes, name) {
  const info = statSync(file);
  if (!info.isFile() || info.size > maxBytes) throw new Error(`${name}: expected a regular JSON file <= ${maxBytes} bytes`);
  try { return JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, "")); }
  catch { throw new Error(`${name}: invalid JSON`); }
}
function exact(v, names, label) {
  if (!obj(v) || Object.keys(v).length !== names.length || !names.every((n) => Object.hasOwn(v, n))) {
    throw new Error(`invalid ${label} fields`);
  }
}
function list(v, n, check, label) {
  if (!Array.isArray(v) || v.length > n || !v.every(check) || new Set(v).size !== v.length) throw new Error(`invalid ${label}`);
}
function profile(v) {
  exact(v, ["categories", "windowHours", "keywords", "sourceLabels", "sourceIds", "maxItems", "style"], "profile");
  list(v.categories, 4, (c) => typeof c === "string" && Object.hasOwn(CATEGORIES, c), "categories");
  if (v.categories.length === 0) throw new Error("categories: choose at least one");
  if (!Number.isInteger(v.windowHours) || v.windowHours < 1 || v.windowHours > 168) throw new Error("windowHours: expected 1..168");
  if (!Number.isInteger(v.maxItems) || v.maxItems < 1 || v.maxItems > 30) throw new Error("maxItems: expected 1..30");
  if (typeof v.style !== "string" || !Object.hasOwn(STYLES, v.style)) throw new Error("style: choose short-video, industry-note, or experiment");
  exact(v.keywords, ["any", "exclude"], "keywords");
  list(v.keywords.any, 20, (t) => text(t, 80) && t === t.trim(), "keywords.any");
  list(v.keywords.exclude, 20, (t) => text(t, 80) && t === t.trim(), "keywords.exclude");
  if (!obj(v.sourceLabels) || Object.keys(v.sourceLabels).length > 30 || !Object.entries(v.sourceLabels).every(([k, t]) => id(k) && text(t, 200) && t === t.trim())) throw new Error("invalid sourceLabels");
  list(v.sourceIds, 30, (k) => id(k) && Object.hasOwn(v.sourceLabels, k), "sourceIds");
  return v;
}
function link(v) {
  if (typeof v !== "string" || v.length > 2048 || !/^https?:\/\/[^/\\]/i.test(v) || /[\s\\]/.test(v)) return null;
  try {
    const u = new URL(v);
    return !u.username && !u.password && u.href.length <= 2048 ? u.href : null;
  } catch { return null; }
}
function row(v) {
  if (!obj(v) || !id(v.id) || !text(v.title, 10_000) || !obj(v.source) || !text(v.source.name, 500) || !obj(v.links)
    || !(v.publishedAt === null || iso(v.publishedAt)) || !iso(v.discoveredAt) || !(v.summary === null || typeof v.summary === "string")
    || !(v.category === null || typeof v.category === "string")) return null;
  const original = link(v.links.original), site = link(v.links.aihot);
  if (!original || !site) return null;
  const time = v.publishedAt ?? v.discoveredAt;
  return {
    itemId: v.id, title: v.title.trim(), siteSummary: v.summary, category: v.category, sourceName: v.source.name.trim(),
    original, site, time: new Date(time).toISOString(), timeBasis: v.publishedAt ? "published" : "discovered",
  };
}
function collect(input, p, asOf) {
  if (!obj(input) || input.schemaVersion !== 1 || !Array.isArray(input.items) || input.items.length > 100
    || !obj(input.page) || typeof input.page.hasMore !== "boolean") throw new Error("input: expected one /api/v1/items v1 response");
  const at = Date.parse(asOf), low = at - p.windowHours * 3_600_000;
  const labels = new Set(p.sourceIds.map((key) => p.sourceLabels[key]));
  const include = p.keywords.any.map(normalized), exclude = p.keywords.exclude.map(normalized);
  const candidates = input.items.map(row);
  const eligible = candidates.filter((r) => {
    if (!r || !p.categories.includes(r.category) || r.time < new Date(low).toISOString() || r.time > asOf) return false;
    if (labels.size && !labels.has(r.sourceName)) return false;
    const haystack = normalized(`${r.title}\n${r.siteSummary ?? ""}`);
    return (!include.length || include.some((k) => haystack.includes(k))) && !exclude.some((k) => haystack.includes(k));
  }).sort((a, b) => compare(b.time, a.time) || compare(a.itemId, b.itemId));
  const seen = new Set(), seenIds = new Set(), leads = [];
  for (const r of eligible) {
    if (seen.has(r.original) || seenIds.has(r.itemId)) continue;
    seen.add(r.original);
    seenIds.add(r.itemId);
    if (leads.length >= p.maxItems) continue;
    const [angle, check] = CATEGORIES[r.category];
    leads.push({ evidence: r, inspiration: { status: "hypothesis", style: p.style, angle, proposal: STYLES[p.style], check } });
  }
  return {
    evaluatedAt: asOf, inputHasMore: input.page.hasMore, inputCount: candidates.length,
    invalidRows: candidates.filter((r) => !r).length, matched: seen.size, leads,
  };
}
function toCards(result) {
  return result.leads.flatMap(({ evidence: e, inspiration: i }) => {
    const stamp = e.timeBasis === "published" ? "原文发布时间" : "本站发现时间（不是发表时间）";
    const context = `来源：${e.sourceName}。 ${stamp}：${e.time}。原文尚未复核。`;
    const make = (kind, title, body, extra) => ({
      id: createHash("sha256").update(JSON.stringify([kind, e.original, extra])).digest("hex").slice(0, 32),
      kind, title: title.slice(0, 240), source: e.original, body: body.slice(0, 6000), context: context.slice(0, 1000),
      updated: result.evaluatedAt,
    });
    return [
      make("topic", e.title, e.siteSummary ? `站点摘要（未复核）：\n${e.siteSummary}` : "", ""),
      make("idea", `选题假设：${e.title}`, `${i.angle}\n做法：${i.proposal}\n拍前验证：${i.check}`, i.style),
    ];
  });
}
try {
  const { values } = parseArgs({ options: {
    input: { type: "string" }, output: { type: "string" }, profile: { type: "string" }, "as-of": { type: "string" }, format: { type: "string", default: "digest" },
  } });
  if (!values.input) throw new Error("expected --input <local items.json>");
  if (!["digest", "cards"].includes(values.format)) throw new Error("format: choose digest or cards");
  const date = values["as-of"] ?? new Date().toISOString();
  if (!iso(date)) throw new Error("as-of: expected a timestamp with explicit timezone");
  const p = profile(read(values.profile ?? new URL("../profile.example.json", import.meta.url), 32_768, "profile"));
  const input = read(values.input, 8_388_608, "input");
  const result = collect(input, p, new Date(date).toISOString());
  if (values.format === "cards") process.stderr.write(`matched=${result.matched} exported=${result.leads.length} invalidRows=${result.invalidRows} inputHasMore=${result.inputHasMore}\n`);
  const json = JSON.stringify(values.format === "cards" ? toCards(result) : result, null, 2) + "\n";
  if (values.output) writeFileSync(values.output, json, { encoding: "utf8", flag: "wx" });
  else process.stdout.write(json);
} catch (error) {
  process.stderr.write(`siyu-research: ${error.message}\n`);
  process.exitCode = 1;
}
