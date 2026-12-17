import { useEffect, useRef, useState } from "react";
import type { HotResponse } from "@aihot/contracts/site";
import { PhoneBar } from "@aihot/web/components/shell/PhoneBar";
import type { Screen } from "@aihot/web/components/shell/screens";
import { buttonClass, Select } from "@aihot/web/components/ui/Controls";
import { FilterSearch } from "@aihot/web/components/ui/FilterSearch";
import { Sheet } from "@aihot/web/components/ui/Sheet";
import { PillTabs } from "@aihot/web/components/ui/Tabs";
import { IconCopy, IconDownload, IconSparkles } from "@aihot/web/components/icons";
import { isLocalStorageEvent, readRaw, writeRaw } from "@aihot/web/lib/browser-storage";
import { copyText } from "@aihot/web/lib/clipboard";
import { fullDateTime } from "@aihot/web/lib/format";
import { apiIn, L, translator, useT } from "@aihot/web/lib/i18n";
import { Link } from "@aihot/web/lib/link";
import { useStarred } from "@aihot/web/lib/local-state";
import { pageMeta } from "@aihot/web/lib/seo";
import { blank, decode, duplicate, hotDraft, key, kinds, limit, persist, pitch, validDraft, type Card, type Draft, type Kind } from "../cards.ts";

const label = L("创作素材", "Creative library");
export const handle: Screen = { tab: "creative", name: label };
export function meta() {
  return pageMeta({ locale: "zh", path: "/creative", title: translator("zh")(label), noindex: true });
}

const types = Object.keys(kinds) as Kind[];
const field = "mt-1 min-h-11 w-full rounded-control border border-line-strong bg-surface px-3 py-2 text-ui-body-lg font-normal leading-relaxed text-ink focus:border-accent";
const action = "inline-flex min-h-11 items-center gap-1.5 text-ui-label font-medium text-accent hover:underline disabled:text-ink-4";
const hints = {
  topic: [L("发生了什么（选填）", "What changed (optional)"), L("信源或跟踪点（选填）", "Sources or follow-up (optional)")],
  idea: [L("选题角度、关键镜头和验证方法", "Angle, key shots and checks"), L("受众与待核实事项（选填）", "Audience and open questions (optional)")],
  meme: [L("原来的语境、笑点与改编方式", "Context, punchline and adaptation"), L("不适用场合、授权或风险", "Boundaries, rights or risks")],
  prompt: [L("提示词原文（可用方括号标出变量）", "Prompt text (put variables in brackets)"), L("适用模型、场景和效果依据", "Model, use case and evidence of quality")],
};

function Editor({ initial, onClose, onSave }: { initial: Draft; onClose: () => void; onSave: (d: Draft) => string | null }) {
  const t = useT();
  const [draft, set] = useState(initial);
  const [problem, setProblem] = useState<string | null>(null);
  const { kind } = draft;
  const requiredLink = kind === "topic" || kind === "meme";
  const props = (name: keyof typeof limit) => ({
    className: field, value: draft[name], maxLength: limit[name],
    onChange: (e: { target: { value: string } }) => set({ ...draft, [name]: e.target.value }),
  });
  return (
    <Sheet open centered title={t(kinds[kind])} onClose={onClose}>
      <form autoComplete="off" className="grid gap-3 px-5 py-2 text-ui-label-lg font-medium text-ink-2 sm:w-[520px]"
        onSubmit={(e) => { e.preventDefault(); setProblem(onSave(draft)); }}>
        {kind === "idea" && <p className="font-normal text-ink-3">{t("提炼功能按关键词套用本地提纲，不调用模型。请核对来源并改写。", "Outlines use local keyword rules, not a model. Check the source and rewrite.")}</p>}
        {kind === "meme" && <p className="font-normal text-ink-3">{t("保留出处和原意。避开歧视、隐私和未经授权的画面。", "Keep the source and context. Avoid discrimination, private details and unlicensed images.")}</p>}
        <label>{t("标题", "Title")}<input required {...props("title")} /></label>
        <label>{requiredLink ? t("出处链接", "Source link") : t("出处链接（原创可留空）", "Source link (optional for original work)")}
          <input required={requiredLink} placeholder="https://…" {...props("source")} />
        </label>
        <label>{t(hints[kind][0])}<textarea required={kind !== "topic"} rows={5} {...props("body")} /></label>
        <label>{t(hints[kind][1])}<textarea required={kind === "meme" || kind === "prompt"} rows={2} {...props("context")} /></label>
        {problem && <p role="alert" className="text-hot">{problem}</p>}
        <div className="flex justify-end gap-2">
          <button className={buttonClass()} type="button" onClick={onClose}>{t("取消", "Cancel")}</button>
          <button className={buttonClass("primary")} type="submit">{t("保存到本机", "Save locally")}</button>
        </div>
      </form>
    </Sheet>
  );
}

function Leads({ cards, save, edit }: { cards: Card[]; save: (d: Draft) => void; edit: (d: Draft) => void }) {
  const t = useT();
  const stars = useStarred();
  const [source, choose] = useState("hot");
  const [hot, setHot] = useState<Draft[] | null | undefined>(undefined);
  const [more, expand] = useState(false);
  // This request only reads the site's Chinese public ranking. Local drafts never travel with it.
  useEffect(() => {
    const controller = new AbortController();
    void fetch(apiIn("/hot", "zh"), { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error();
        const data = await res.json() as HotResponse;
        if (!controller.signal.aborted) setHot(data.entries.map(hotDraft).filter((d): d is Draft => !!d));
      }).catch(() => { if (!controller.signal.aborted) setHot(null); });
    return () => controller.abort();
  }, []);
  const leads = source === "hot" ? hot : stars.map((s) => validDraft({
    kind: "topic", title: s.title.slice(0, limit.title), source: "/items/" + s.id,
    body: (s.summary ?? "").slice(0, limit.body), context: s.sourceName.slice(0, limit.context),
  })).filter((d): d is Draft => !!d);
  return (
    <section className="card px-4 py-3 sm:px-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-ui-body-lg font-semibold">{t("选题线索", "Story leads")}</h2>
        <PillTabs size="sm" active={source} layoutId="creative-source" label={t("线索来源", "Source")}
          onSelect={(v) => { choose(v); expand(false); }}
          items={[{ key: "hot", label: t("热点榜", "Trending") }, { key: "stars", label: t("我的收藏", "Saved") }]} />
      </div>
      {!leads?.length ? (
        <p className="my-3 text-ui-body-sm text-ink-3">
          {leads === undefined ? t("读取热点榜中…", "Loading…") : leads === null
            ? t("热点榜暂不可用，可以手动添加素材或查看收藏。", "Trending is unavailable. Add a source manually or check Saved.")
            : source === "hot" ? t("还没有上榜事件。可先从收藏提炼，或添加一条原文链接。", "No ranked stories yet. Start with Saved or add a source link.")
            : t("收藏站内文章后，可在这里把它转成创作素材。", "Save articles on the site to use them here.")}
        </p>
      ) : (
        <ul id="creative-leads" className="mt-2 divide-y divide-line-soft">
          {leads.slice(0, more ? undefined : 3).map((d, i) => {
            const added = duplicate(cards, d);
            return <li key={d.source} className={`flex flex-wrap items-center justify-between gap-x-4 py-1.5 ${!more && i === 2 ? "max-sm:hidden" : ""}`}>
              <div className="min-w-0 flex-[1_1_18rem] py-1">
                <Link to={d.source} className="text-ui-body font-medium wrap-anywhere hover:text-accent">{d.title}</Link>
                {d.context && <p className="mt-1 line-clamp-1 text-ui-label text-ink-4">{d.context}</p>}
              </div>
              <div className="flex gap-4">
                <button className={action} disabled={added} onClick={() => save(d)}>{added ? t("已收集", "Collected") : t("收集话题", "Collect topic")}</button>
                <button className={action} onClick={() => edit(pitch(d))}><IconSparkles size={15} />{t("提炼灵感", "Outline idea")}</button>
              </div>
            </li>;
          })}
        </ul>
      )}
      {leads && leads.length > 2 && <button aria-controls="creative-leads" aria-expanded={more}
        className={`${action} ${leads.length === 3 ? "sm:hidden" : ""}`} onClick={() => expand(!more)}>
        {more ? t("收起", "Less") : t(`查看全部 ${leads.length} 条`, `Show all ${leads.length}`)}
      </button>}
    </section>
  );
}

export default function Creative() {
  const t = useT();
  const [snapshot, setSnapshot] = useState<string | null>(null);
  const [editor, open] = useState<{ draft: Draft; id?: string } | null>(null);
  const [filter, setFilter] = useState("all");
  const [query, search] = useState("");
  const [notice, say] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const read = () => setSnapshot(readRaw(key));
    const sync = (e: StorageEvent) => { if (!editor && isLocalStorageEvent(e) && (!e.key || e.key === key)) read(); };
    // Keep the version the editor was opened from, even if the storage event is still pending.
    if (!editor) read();
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [editor]);
  const rows = decode(snapshot);
  const cards = rows ?? [];
  const visible = cards.filter((c) => (filter === "all" || c.kind === filter)
    && [c.title, c.source, c.body, c.context].some((s) => s.toLowerCase().includes(query.trim().toLowerCase())));
  const write = (next: Card[]) => {
    if (!rows) return t("原有数据无法识别，未覆盖。", "Unreadable data left untouched.");
    const result = persist(next, snapshot, () => readRaw(key), (raw) => writeRaw(key, raw));
    if (result === "changed") return t("其他页面已更新，请复制草稿并重新打开。", "Another tab changed the library. Copy this draft and reopen.");
    if (result === "invalid") return t("素材格式错误或超过 500 条，未保存。", "Invalid data or more than 500 cards; nothing saved.");
    if (result === "failed") return t("存储已满或不可用，未保存。请先复制内容。", "Storage full or unavailable. Copy the unsaved text first.");
    setSnapshot(JSON.stringify(next));
    return null;
  };
  const save = (input: Draft, id?: string) => {
    const draft = validDraft(input);
    if (!draft) return t("请填写必填项。出处应为不含账号密码的 HTTP(S) 链接或站内事件、文章地址。", "Complete the required fields and use an HTTP(S) link without credentials or a site story or article.");
    const rest = cards.filter((c) => c.id !== id);
    if (duplicate(rest, draft)) return t("这条素材已经收集过。", "Already collected.");
    const uid = id ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
    const error = write([{ ...draft, updated: new Date().toISOString(), id: uid }, ...rest]);
    if (!error) {
      open(null); search(""); setFilter(draft.kind);
      say(t("已保存到本浏览器。", "Saved to this browser."));
    }
    return error;
  };
  const copy = async (c: Card) => {
    try {
      await copyText(c.kind === "prompt" ? c.body : [c.title, c.body, c.context, c.source && new URL(c.source, location.origin).href].filter(Boolean).join("\n"));
      say(t("已复制。", "Copied."));
    } catch {
      say(t("复制失败，请选中文字手动复制。", "Select and copy the text manually."));
    }
  };
  const download = () => {
    const a = document.createElement("a");
    a.download = "creative-cards.json";
    a.href = URL.createObjectURL(new Blob([JSON.stringify(cards, null, 2)], { type: "application/json" }));
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const load = async (file: File) => {
    try {
      const incoming = file.size <= 20_000_000 ? decode(await file.text()) : null;
      if (!incoming) return say(t("备份无效或过大，原有素材未改动。", "Invalid or oversized file. Nothing changed."));
      const next = [...cards];
      for (const d of incoming) if (!next.some((c) => c.id === d.id) && !duplicate(next, d)) next.push(d);
      say(write(next) ?? t(`新增 ${next.length - cards.length} 条，重复条目保留本地版。`, `Added ${next.length - cards.length}. Existing copies kept.`));
    } catch {
      say(t("无法读取文件。", "Could not read file."));
    }
  };
  return (
    <div className="pb-12">
      <PhoneBar title={t(label)} back={{ to: "/more", label: L("我的", "Me") }} />
      <header className="mb-5 pt-2">
        <h1 data-page-title="" className="text-ui-heading-lg font-bold text-ink">{t(label)}</h1>
        <p className="my-2 text-ui-label-lg leading-relaxed text-ink-3">{t("从榜单收话题，把观察写成镜头。梗和提示词由你筛选录入，素材只存在这个浏览器，不会自动同步。", "Collect topics and turn observations into shots. Curate memes and prompts yourself. Cards stay in this browser only.")}</p>
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          {types.map((kind) => <button key={kind} type="button" className={buttonClass("secondary", "sm")} onClick={() => open({ draft: blank(kind) })}>
            + {t(kinds[kind])}
          </button>)}
        </div>
      </header>
      <Leads cards={cards} save={(d) => { const error = save(d); if (error) say(error); }} edit={(draft) => open({ draft })} />
      <section className="mt-5">
        <div className="flex flex-wrap items-center justify-between gap-x-4">
          <h2 className="text-ui-subheading-sm font-semibold">{t("我的素材", "My cards")} <span className="text-ink-4">{cards.length}</span></h2>
          <div className="flex gap-4">
            <input type="file" ref={input} hidden accept=".json,application/json" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void load(file); }} />
            <button className={action} onClick={() => input.current?.click()}>{t("导入", "Import")}</button>
            <button className={action} disabled={!cards.length} onClick={download}><IconDownload size={15} />{t("导出全部", "Export all")}</button>
          </div>
        </div>
        <div className="my-3 flex gap-2">
          <Select aria-label={t("素材类型", "Card type")} value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="all">{t("全部", "All")}</option>
            {types.map((k) => <option key={k} value={k}>{t(kinds[k])}</option>)}
          </Select>
          <FilterSearch className="min-w-0 flex-1" aria-label={t("搜索素材", "Search cards")} placeholder={t("搜索素材", "Search cards")} value={query} onChange={search} />
        </div>
        <p role="status" className="mb-2 text-ui-label text-ink-3">{rows ? notice : t("此浏览器的素材数据无法识别，已停止写入。", "Unreadable library. Changes disabled.")}</p>
        {!visible.length && <p className="rounded-card bg-well p-5 text-center text-ui-body-sm text-ink-3">{cards.length
          ? t("暂无匹配的素材。", "No matches.")
          : t("还没有素材。先收集一条热点，再点「提炼灵感」生成可编辑的拍摄提纲。", "Collect a topic, then outline an editable shot plan.")}</p>}
        <ul className="grid gap-3 xl:grid-cols-2">
          {visible.map((c) => (
            <li key={c.id} className="card flex min-w-0 flex-col p-4 wrap-anywhere">
              <div className="flex items-center justify-between gap-2 text-ui-caption-lg"><strong className="text-accent">{t(kinds[c.kind])}</strong><span className="text-ink-4">{fullDateTime(c.updated)}</span></div>
              <h3 className="mt-2 text-ui-body-lg font-semibold">{c.title}</h3>
              {c.body && <p className="mt-2 max-h-56 overflow-auto text-ui-body-sm leading-relaxed whitespace-pre-wrap text-ink-2">{c.body}</p>}
              {c.context && <p className="mt-3 text-ui-label leading-relaxed whitespace-pre-wrap text-ink-3"><strong>{t(hints[c.kind][1])} · </strong>{c.context}</p>}
              {c.source && <a className={action} href={c.source} rel="noopener noreferrer nofollow" target="_blank">{t("查看出处", "Source")} ↗ {c.source.startsWith("/") ? "" : new URL(c.source).hostname}</a>}
              <div className="mt-auto flex flex-wrap items-center gap-x-4 border-t border-line-soft pt-1">
                {c.kind !== "idea" && <button className={action} onClick={() => open({ draft: pitch(c) })}>{t("提炼灵感", "Outline idea")}</button>}
                <button className={action} onClick={() => void copy(c)}><IconCopy size={14} />{c.kind === "prompt" ? t("复制提示词", "Copy prompt") : t("复制", "Copy")}</button>
                <button className={action} onClick={() => open({ draft: c, id: c.id })}>{t("编辑", "Edit")}</button>
                <button className="ml-auto min-h-11 text-ui-label text-ink-4 hover:text-hot" onClick={() => {
                  if (window.confirm(t("删除这条本地素材？", "Delete this local card?"))) say(write(cards.filter((row) => row.id !== c.id)) ?? t("已删除。", "Deleted."));
                }}>{t("删除", "Delete")}</button>
              </div>
            </li>
          ))}
        </ul>
      </section>
      {editor && <Editor initial={editor.draft} onClose={() => open(null)} onSave={(d) => save(d, editor.id)} />}
    </div>
  );
}
