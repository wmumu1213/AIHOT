import type { HotEntryView } from "@aihot/contracts/site";
import { L } from "@aihot/contracts/i18n";

export const kinds = {
  topic: L("热点话题", "Topics"),
  idea: L("创作灵感", "Ideas"),
  meme: L("网络梗", "Memes"),
  prompt: L("优秀提示词", "Prompts"),
};
export type Kind = keyof typeof kinds;
// Old cards, including offline Agent exports, have neither field. Missing progress means draft.
export type Progress = {
  status: "chosen" | "tried" | "adopted" | "abandoned";
  note: string;
  artifact: string;
  version: string;
  confirmed: boolean;
};
export type Draft = {
  kind: Kind; title: string; source: string; body: string; context: string;
  evidence?: string; progress?: Progress;
};
export const ideaLimit = { evidence: 1000, note: 500, artifact: 240, version: 80 };

function validProgress(input: unknown): Progress | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const p = input as Progress;
  if (p.status !== "chosen" && p.status !== "tried" && p.status !== "adopted" && p.status !== "abandoned") return null;
  for (const field of ["note", "artifact", "version"] as const) {
    if (typeof p[field] !== "string" || p[field].length > ideaLimit[field]) return null;
  }
  const { status, confirmed } = p;
  const note = p.note.trim(), artifact = p.artifact.trim(), version = p.version.trim();
  if ((status === "tried" || status === "abandoned") && !note) return null;
  if (status === "adopted" ? (!artifact || !version || confirmed !== true) : (artifact || version || confirmed !== false)) return null;
  return { status, note, artifact, version, confirmed };
}

export type Card = Draft & { id: string; updated: string };
export const key = "creative-cards-v1";
export const limit = { title: 240, source: 2048, body: 6000, context: 1000 };
export const blank = (kind: Kind): Draft => ({ kind, title: "", source: "", body: "", context: "" });

// External links are never fetched. The only relative addresses allowed are published stories or saved articles.
export function sourceUrl(value: string): string | null {
  const src = value.trim();
  if (!src || /^\/(?:story|items)\/[a-zA-Z0-9_-]{1,128}$/.test(src)) return src;
  if (!/^https?:\/\/[^/\\]/i.test(src) || /[\s\\]/.test(src)) return null;
  try {
    const url = new URL(src);
    if (url.username || url.password || url.href.length > limit.source) return null;
    return url.href;
  } catch {
    return null;
  }
}

export function validDraft(input: unknown): Draft | null {
  if (!input || typeof input !== "object") return null;
  const d = input as Draft;
  if (typeof d.kind !== "string" || !Object.hasOwn(kinds, d.kind)) return null;
  for (const field of Object.keys(limit) as Array<keyof typeof limit>) {
    if (typeof d[field] !== "string" || d[field].length > limit[field]) return null;
  }
  const title = d.title.trim(), source = sourceUrl(d.source), body = d.body.trim(), context = d.context.trim();
  if (!title || source === null || (!source && (d.kind === "topic" || d.kind === "meme"))) return null;
  if (d.kind !== "topic" && !body) return null;
  if ((d.kind === "meme" || d.kind === "prompt") && !context) return null;
  const draft: Draft = { kind: d.kind, title, source, body, context };
  if (d.evidence !== undefined) {
    if (d.kind !== "idea" || typeof d.evidence !== "string" || d.evidence.length > ideaLimit.evidence) return null;
    if (d.evidence.trim()) draft.evidence = d.evidence.trim();
  }
  if (d.progress !== undefined) {
    const progress = validProgress(d.progress);
    if (d.kind !== "idea" || !progress) return null;
    draft.progress = progress;
  }
  return draft;
}

export function duplicate(rows: Card[], d: Draft): boolean {
  // A topic is an event, even if the headline changes. Different ideas may spring from the same event.
  return rows.some((row) => row.kind === d.kind && (d.kind === "topic"
    ? row.source === d.source
    : row.body === d.body && row.title === d.title && row.source === d.source));
}

export function decode(raw: string | null): Card[] | null {
  if (raw === null) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length > 500) return null;
    const cards: Card[] = [];
    const seen = new Set<string>();
    for (const row of parsed) {
      const draft = validDraft(row);
      if (!draft || typeof row.id !== "string" || !/^[a-f0-9]{32}$/.test(row.id) || seen.has(row.id)
        // A signed six-digit ISO year can be a valid Date but overflow when formatted in Beijing time.
        || typeof row.updated !== "string" || !/^\d{4}-/.test(row.updated)
        || new Date(row.updated).toISOString() !== row.updated) return null;
      cards.push({ ...draft, id: row.id, updated: row.updated });
      seen.add(row.id);
    }
    return cards;
  } catch {
    return null;
  }
}

// Do not discard the editor or change the displayed list until this exact snapshot is on disk.
export function persist(rows: Card[], before: string | null, read: () => string | null, write: (value: string) => boolean) {
  const encoded = JSON.stringify(rows);
  if (!decode(encoded)) return "invalid";
  if (read() !== before) return "changed";
  return write(encoded) ? "saved" : "failed";
}

export function hotDraft(e: Pick<HotEntryView, "story" | "summary" | "sourceNames">): Draft | null {
  return validDraft({
    kind: "topic", title: e.story.title.slice(0, limit.title), source: "/story/" + e.story.publicId,
    body: (e.summary ?? "").slice(0, limit.body), context: e.sourceNames.join(" / ").slice(0, limit.context),
  });
}

// Local pitch outlines, never news assertions or model output. Keep the source so a team can check the premise.
export function pitch(d: Draft): Draft {
  const text = d.title + " " + d.body;
  const focus = /充电|补能|超充|V2G|充换电/i.test(text)
    ? ["一辆车从进场到离开，真正省下的是充电时间还是等候时间？", "跟拍入场、排队和离场三只时钟。", "核对排队时长、充电区间和车辆条件，不把峰值当平均值。"]
    : /停车|泊车|车位|车场|道闸/.test(text)
      ? ["换成第一次来的人，还能顺利找到车位吗？", "从驾驶位拍一次进场，再从管理员视角重走最容易卡住的路口。", "核对同一时段的入口等待时间、找位时间和人工介入次数。"]
      : /视频|分镜|镜头|运镜|文生图|拍摄|video/i.test(text)
        ? ["把演示片换成同一段真实分镜，哪一帧最先露馅？", "同一脚本并排播放两个版本，在动作交接处定格。", "核对生成次数、可用秒数、返工时间和素材授权。"]
        : ["把新工具拿掉，同一个人完成这件事要多做哪一步？", "并排记录原流程和新流程，保留一次失败后的人工处理。", "核对相同任务量下的总耗时、复核和返工成本。"];
  // Keep the lead apart from the creative text; a digest is a lead, not a checked quote.
  const seed = d.kind === "meme" ? "借用反差，不照搬台词和人物。先核对原梗语境。" : "";
  return {
    kind: "idea", title: d.title, source: d.source,
    evidence: [d.title, d.body].filter(Boolean).join("\n").slice(0, ideaLimit.evidence),
    body: [seed, "开场提问：" + focus[0], "镜头设计：" + focus[1], "拍前验证：" + focus[2]].filter(Boolean).join("\n"),
    context: d.context,
  };
}
