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
import { blank, duplicate, hotDraft, ideaLimit, key, kinds, limit, persist, pitch, validDraft, type Card, type Draft, type Kind } from "../cards.ts";
import { OwnerGate } from "./owner.tsx";
import { commitLibrary, openLibrary, planImport, readCards, type ImportPlan, type LibrarySnapshot } from "./transfer.ts";
import { IdeaProgress, IdeaRecord } from "./idea.tsx";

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

function Editor({ initial, onClose, onSave, instance }: { initial: Draft; onClose: () => void; onSave: (d: Draft) => Promise<string | null>; instance: boolean }) {
  const t = useT();
  const [draft, set] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const { kind } = draft;
  const requiredLink = kind === "topic" || kind === "meme" || (kind === "idea" && !!initial.source);
  const change = (fields: Partial<Draft>) => set({
    ...draft, ...fields,
    progress: draft.progress?.confirmed ? { ...draft.progress, confirmed: false } : draft.progress,
  });
  const props = (name: keyof typeof limit) => ({
    className: field, value: draft[name], maxLength: limit[name],
    onChange: (e: { target: { value: string } }) => change({ [name]: e.target.value }),
  });
  return (
    <Sheet open centered title={t(kinds[kind])} onClose={() => { if (!saving) onClose(); }}>
      <form autoComplete="off" className="grid gap-3 px-5 py-2 text-ui-label-lg font-medium text-ink-2 sm:w-[520px]"
        onSubmit={async (e) => {
          e.preventDefault();
          if (saving) return;
          const p = draft.progress;
          if ((p?.status === "tried" || p?.status === "abandoned") && !p.note.trim()) {
            return setProblem(t("请填写试做记录或放弃原因。", "Add a trial note or reason for dropping."));
          }
          if (p?.status === "adopted" && (!p.artifact.trim() || !p.version.trim() || !p.confirmed)) {
            return setProblem(t("请填写作品或决策、版本，并确认实际采用。", "Enter the work and version and confirm use."));
          }
          setSaving(true);
          try { setProblem(await onSave(draft)); }
          finally { setSaving(false); }
        }}>
        {kind === "idea" && <p className="font-normal text-ink-2">{t("本地规则生成提纲，不调用模型。素材是待核实的线索；创意不是新闻事实。", "Local rules, no model. Check leads against sources. Creative ideas are not news claims.")}</p>}
        {kind === "meme" && <p className="font-normal text-ink-3">{t("保留出处和原意。避开歧视、隐私和未经授权的画面。", "Keep the source and context. Avoid discrimination, private details and unlicensed images.")}</p>}
        <label>{t("标题", "Title")}<input required {...props("title")} /></label>
        <label>{requiredLink ? t("出处链接", "Source link") : t("出处链接（原创可留空）", "Source link (optional for original work)")}
          <input required={requiredLink} placeholder="https://…" {...props("source")} />
        </label>
        {kind === "idea" && <label>{t("素材依据（原文摘记或待核实线索）", "Evidence (notes or unverified leads)")}
          <textarea rows={2} className={field} value={draft.evidence ?? ""} maxLength={ideaLimit.evidence}
            onChange={(e) => change({ evidence: e.target.value })} />
        </label>}
        <label>{t(hints[kind][0])}<textarea required={kind !== "topic"} rows={5} {...props("body")} /></label>
        <label>{t(hints[kind][1])}<textarea required={kind === "meme" || kind === "prompt"} rows={2} {...props("context")} /></label>
        {kind === "idea" && <IdeaProgress field={field} value={draft.progress} onChange={(progress) => set({ ...draft, progress })} />}
        {problem && <p role="alert" className="text-hot">{problem}</p>}
        <div className="flex justify-end gap-2">
          <button className={buttonClass()} type="button" disabled={saving} onClick={onClose}>{t("取消", "Cancel")}</button>
          <button className={buttonClass("primary")} type="submit" disabled={saving}>{instance ? t("保存到本机库", "Save to personal library") : t("保存到本机", "Save locally")}</button>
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
  const [instance, select] = useState(false);
  return <div className="pb-12">
    <PhoneBar title={t(label)} back={{ to: "/more", label: L("我的", "Me") }} />
    <header className="mb-4 flex flex-wrap items-center justify-between gap-3 pt-2">
      <h1 data-page-title="" className="text-ui-heading-lg font-bold text-ink">{t(label)}</h1>
      <div className="flex gap-2" role="group" aria-label={t("素材存储位置", "Storage location")}>
        <button type="button" className={buttonClass(!instance ? "primary" : "secondary", "sm")} aria-pressed={!instance} onClick={() => select(false)}>{t("此浏览器", "This browser")}</button>
        <button type="button" className={buttonClass(instance ? "primary" : "secondary", "sm")} aria-pressed={instance} onClick={() => select(true)}>{t("本机库", "Personal library")}</button>
      </div>
    </header>
    {instance ? <OwnerGate><PersonalLibrary /></OwnerGate> : <Library />}
  </div>;
}

function PersonalLibrary() {
  const t = useT();
  const [state, set] = useState<LibrarySnapshot | null>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let active = true;
    openLibrary().then(data => { if (active) set(data); }, () => { if (active) set(null); });
    return () => { active = false; };
  }, [attempt]);
  if (!state) return <section className="card p-4" role="status">
    {state === null ? <>{t("本机库未能读取，未修改任何素材。", "Could not read the personal library. No changes made.")}
      <button type="button" className={action} onClick={() => { set(undefined); retry(n => n + 1); }}>{t("重新读取", "Retry")}</button></>
      : t("正在读取本机库…", "Loading personal library…")}
  </section>;
  return <Library initial={state} />;
}

function Library({ initial }: { initial?: LibrarySnapshot }) {
  const t = useT();
  const [database, setDatabase] = useState(initial);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [preview, setPreview] = useState<(ImportPlan & { local: boolean }) | null>(null);
  const [feedback, report] = useState("");
  const trouble = (error: unknown) => {
    switch (error instanceof Error ? error.message : "") {
      case "conflict": return t("版本或内容冲突，未覆盖。请保留草稿，重新读取本机库再核对。", "Version or content conflict. Keep your draft; reload and compare.");
      case "locked": return t("请保留草稿并重新解锁。", "Keep your draft and unlock again.");
      case "invalid": return t("素材无效、重复或超出容量，请检查后再试。", "Invalid, duplicate or oversized data. Review before retrying.");
      default: return t("未能确认结果。请保留原始素材，重新读取本机库后再试。", "Result unconfirmed. Keep the original and reload before retrying.");
    }
  };
  const begin = () => {
    if (lock.current) return false;
    lock.current = true;
    setBusy(true);
    report("");
    return true;
  };
  const finish = () => { lock.current = false; setBusy(false); };
  const [snapshot, setSnapshot] = useState<string | null>(null);
  const [editor, open] = useState<{ draft: Draft; id?: string } | null>(null);
  const [filter, setFilter] = useState("all");
  const [query, search] = useState("");
  const [notice, say] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const [focus, focusAfter] = useState<"browser" | "backup" | { saved: string }>();
  const trigger = useRef<HTMLButtonElement>(null);
  const result = useRef<HTMLHeadingElement>(null);
  // Wait for the disabled fieldset to reopen and the editor to release its focus trap.
  useEffect(() => {
    if (busy || editor || !focus) return;
    (result.current ?? trigger.current)?.focus();
    focusAfter(undefined);
  }, [busy, editor, focus]);
  useEffect(() => {
    if (database) return;
    const read = () => setSnapshot(readRaw(key));
    const sync = (e: StorageEvent) => { if (!editor && isLocalStorageEvent(e) && (!e.key || e.key === key)) read(); };
    // Keep the version the editor was opened from, even if the storage event is still pending.
    if (!editor) read();
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [editor, database]);
  const rows = database?.cards ?? readCards(snapshot);
  const cards = rows ?? [];
  const visible = cards.filter((c) => (filter === "all" || c.kind === filter)
    && [c.title, c.source, c.body, c.context].some((s) => s.toLowerCase().includes(query.trim().toLowerCase())));
  const write = async (next: Card[]) => {
    if (database) {
      if (!begin()) return t("上个操作尚未完成。", "Another operation is pending.");
      setPreview(null);
      try {
        setDatabase(await commitLibrary(database, next, "save"));
        return null;
      } catch (error) {
        return trouble(error);
      } finally { finish(); }
    }
    if (!rows) return t("原有数据无法识别，未覆盖。", "Unreadable data left untouched.");
    const result = persist(next, snapshot, () => readRaw(key), (raw) => writeRaw(key, raw));
    if (result === "changed") return t("其他页面已更新，请复制草稿并重新打开。", "Another tab changed the library. Copy this draft and reopen.");
    if (result === "invalid") return t("素材格式错误或超过 500 条，未保存。", "Invalid data or more than 500 cards; nothing saved.");
    if (result === "failed") return t("存储已满或不可用，未保存。请先复制内容。", "Storage full or unavailable. Copy the unsaved text first.");
    setSnapshot(JSON.stringify(next));
    return null;
  };
  const save = async (input: Draft, id?: string) => {
    const draft = validDraft(input);
    if (!draft) return t("请填写必填项。出处应为不含账号密码的 HTTP(S) 链接或站内事件、文章地址。", "Complete the required fields and use an HTTP(S) link without credentials or a site story or article.");
    const rest = cards.filter((c) => c.id !== id);
    if (duplicate(rest, draft)) return t("这条素材已经收集过。", "Already collected.");
    const uid = id ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
    const error = await write([{ ...draft, updated: new Date().toISOString(), id: uid }, ...rest]);
    if (!error) {
      focusAfter({ saved: uid });
      open(null); search(""); setFilter(draft.kind);
      say(database ? t("已保存并核对本机库。", "Saved and verified in your personal library.") : t("已保存到本浏览器。", "Saved to this browser."));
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
  const prepare = async (local: boolean, file?: File) => {
    if (!database || !begin()) return;
    focusAfter(local ? "browser" : "backup");
    say("");
    setPreview(null);
    try {
      const raw = local ? readRaw(key) : file && file.size <= 20_000_000 ? await file.text() : null;
      const incoming = raw === null ? null : readCards(raw);
      if (!incoming?.length) return report(local
        ? t("此浏览器没有可迁移的素材，或版本不支持。", "No compatible cards in this browser.")
        : t("备份无效、为空或过大，原有素材未改动。", "Invalid, empty or oversized backup. Nothing changed."));
      setPreview({ ...await planImport(database, incoming), local });
    } catch (error) { report(trouble(error)); }
    finally { finish(); }
  };
  const closePreview = () => {
    if (preview) focusAfter(preview.local ? "browser" : "backup");
    setPreview(null);
  };
  const merge = async () => {
    if (!database || !preview || !begin()) return;
    try {
      if (preview.revision !== database.revision || (preview.local &&
        JSON.stringify(readCards(readRaw(key))) !== JSON.stringify(preview.cards))) throw new Error("conflict");
      const confirmed = await commitLibrary(database, preview.cards, "import");
      setDatabase(confirmed);
      setFilter("all"); search("");
      report(t(`已核对本机库：新增 ${preview.added} 条，共 ${confirmed.cards.length} 条。原始素材不变。`,
        `Verified: added ${preview.added}, now ${confirmed.cards.length} cards. Originals kept.`));
    } catch (error) { report(trouble(error)); }
    finally { closePreview(); finish(); }
  };
  const refresh = async () => {
    if (!begin()) return;
    setPreview(null); say("");
    try { setDatabase(await openLibrary()); }
    catch (error) { report(trouble(error)); }
    finally { finish(); }
  };
  const load = async (file: File) => {
    if (database) return prepare(false, file);
    try {
      const incoming = file.size <= 20_000_000 ? readCards(await file.text()) : null;
      if (!incoming) return say(t("备份无效或过大，原有素材未改动。", "Invalid or oversized file. Nothing changed."));
      const next = [...cards];
      for (const d of incoming) if (!next.some((c) => c.id === d.id) && !duplicate(next, d)) next.push(d);
      say((await write(next)) ?? t(`新增 ${next.length - cards.length} 条，重复条目保留本地版。`, `Added ${next.length - cards.length}. Existing copies kept.`));
    } catch {
      say(t("无法读取文件。", "Could not read file."));
    }
  };
  return (
    <fieldset disabled={busy} className="min-w-0 border-0 p-0" aria-busy={busy}>
      <header className="mb-5 pt-2">
        {database ? <section className="card mb-4 space-y-2 px-4 py-3 text-ui-body-sm text-ink-2" aria-label={t("迁移与恢复", "Transfer and restore")}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-ui-body-lg font-semibold text-ink">{t("本机库", "Personal library")} · {cards.length} · v{database.revision}</h2>
            <div className="flex gap-4">
              <button ref={focus === "browser" ? trigger : undefined} type="button" className={action} onClick={() => void prepare(true)}>{t("预览浏览器迁移", "Preview browser transfer")}</button>
              <button ref={focus === "backup" ? trigger : undefined} type="button" className={action} onClick={() => input.current?.click()}>{t("从备份恢复", "Restore a backup")}</button>
              <button type="button" className={action} onClick={() => void refresh()}>{t("重新读取", "Reload library")}</button>
            </div>
          </div>
          <p>{t("本机库与浏览器分开保存。只合并新增项，不删除原件。恢复前可先「导出全部」备份。", "The library and browser are separate. Merge adds new cards only and keeps originals. Export a backup first.")}</p>
          {preview && <div className="rounded-control bg-well p-3">
            <h3 ref={result} tabIndex={-1}>{t(preview.local ? "浏览器迁移预览" : "备份恢复预览", preview.local ? "Browser preview" : "Backup preview")}
              {" · "}{t(`新增 ${preview.added} 条，重复 ${preview.duplicates} 条，合并后 ${preview.total} 条。`,
                `Add ${preview.added}, skip ${preview.duplicates} duplicates, ${preview.total} total.`)}</h3>
            <div className="mt-2 flex gap-2">
              <button type="button" className={buttonClass("primary", "sm")} disabled={!preview.added} onClick={() => void merge()}>{t("确认合并", "Confirm merge")}</button>
              <button type="button" className={buttonClass("secondary", "sm")} onClick={closePreview}>{t("取消预览", "Cancel preview")}</button>
            </div>
          </div>}
          <p role="status" aria-live="polite">{busy ? t("正在核对…", "Verifying…") : feedback}</p>
        </section> : <p className="my-2 text-ui-label-lg leading-relaxed text-ink-3">{t("从榜单收话题，把观察写成镜头。梗和提示词由你筛选录入，素材只存在这个浏览器，不会自动同步。", "Collect topics and turn observations into shots. Curate memes and prompts yourself. Cards stay in this browser only.")}</p>}
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          {types.map((kind) => <button key={kind} type="button" className={buttonClass("secondary", "sm")} onClick={() => open({ draft: blank(kind) })}>
            + {t(kinds[kind])}
          </button>)}
        </div>
      </header>
      <Leads cards={cards} save={async (d) => { const error = await save(d); if (error) say(error); }} edit={(draft) => open({ draft })} />
      <section className="mt-5">
        <div className="flex flex-wrap items-center justify-between gap-x-4">
          <h2 className="text-ui-subheading-sm font-semibold">{t("我的素材", "My cards")} <span className="text-ink-4">{cards.length}</span></h2>
          <div className="flex gap-4">
            <input type="file" ref={input} hidden accept=".json,application/json" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void load(file); }} />
            {!database && <button className={action} onClick={() => input.current?.click()}>{t("导入", "Import")}</button>}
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
              <h3 ref={typeof focus === "object" && focus.saved === c.id ? result : undefined} tabIndex={-1} className="mt-2 text-ui-body-lg font-semibold">{c.title}</h3>
              {c.kind === "idea" && <IdeaRecord card={c} />}
              {c.body && <p className="mt-2 max-h-56 overflow-auto text-ui-body-sm leading-relaxed whitespace-pre-wrap text-ink-2">{c.body}</p>}
              {c.context && <p className="mt-3 text-ui-label leading-relaxed whitespace-pre-wrap text-ink-3"><strong>{t(hints[c.kind][1])} · </strong>{c.context}</p>}
              {c.source && <a className={action} href={c.source} rel="noopener noreferrer nofollow" target="_blank">{t("查看出处", "Source")} ↗ {c.source.startsWith("/") ? "" : new URL(c.source).hostname}</a>}
              <div className="mt-auto flex flex-wrap items-center gap-x-4 border-t border-line-soft pt-1">
                {c.kind !== "idea" && <button className={action} onClick={() => open({ draft: pitch(c) })}>{t("提炼灵感", "Outline idea")}</button>}
                <button className={action} onClick={() => void copy(c)}><IconCopy size={14} />{c.kind === "prompt" ? t("复制提示词", "Copy prompt") : t("复制", "Copy")}</button>
                <button className={action} onClick={() => open({ draft: c, id: c.id })}>{t("编辑", "Edit")}</button>
                <button className="ml-auto min-h-11 text-ui-label text-ink-4 hover:text-hot" onClick={async () => {
                  if (window.confirm(database ? t("从本机库删除这条素材？", "Delete this personal library card?") : t("删除这条本地素材？", "Delete this local card?"))) say((await write(cards.filter((row) => row.id !== c.id))) ?? t("已删除。", "Deleted."));
                }}>{t("删除", "Delete")}</button>
              </div>
            </li>
          ))}
        </ul>
      </section>
      {editor && <Editor instance={!!database} initial={editor.draft} onClose={() => open(null)} onSave={(d) => save(d, editor.id)} />}
    </fieldset>
  );
}
