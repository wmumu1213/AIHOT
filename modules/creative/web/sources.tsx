import { useEffect, useRef, useState } from "react";
import type { Screen } from "@aihot/web/components/shell/screens";
import { buttonClass } from "@aihot/web/components/ui/Controls";
import { fullDateTime } from "@aihot/web/lib/format";
import { L, translator, useT, type Translate } from "@aihot/web/lib/i18n";
import { Link } from "@aihot/web/lib/link";
import { pageMeta } from "@aihot/web/lib/seo";
import type { PersonalSource, PersonalSources, SourcePreview } from "../source-types.ts";
import { OwnerGate } from "./owner";

const label = L("信源设置", "My sources");
export const handle: Screen = { tab: "me", name: label };
export function meta() {
  return pageMeta({ locale: "zh", path: "/sources", title: translator("zh")(label), noindex: true });
}

const input = "mt-1 h-10 w-full rounded-control border border-line-strong bg-surface px-3 text-ui-body-sm font-normal text-ink focus:border-accent";
const actions = "inline-flex items-center gap-2";
async function send<T>(t: Translate, body: object): Promise<T> {
  const response = await fetch("/api/personal/sources", {
    method: "POST", credentials: "same-origin", cache: "no-store", redirect: "error",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) {
    if (response.status === 401) throw new Error(t("本机会话已结束，请刷新后重新解锁。", "Your local session ended. Refresh and unlock again."));
    const fallback = L("操作未完成，请刷新后核对。", "Operation incomplete. Refresh and check the result.");
    const detail = typeof data.error === "string" && /[\u4e00-\u9fff]/.test(data.error) ? data.error : fallback.zh;
    throw new Error(t(detail, fallback.en));
  }
  return data as T;
}

function status(source: PersonalSource, t: Translate) {
  if (!source.enabled) return t("已暂停", "Paused");
  if (source.health === "failing") return t("采集失败", "Collection failed");
  if (source.health === "degraded") return t("最近采集异常", "Recent collection issue");
  return source.lastOk ? t("已启用", "Enabled") : t("已启用 · 待采集", "Enabled · awaiting collection");
}

function Manager() {
  const t = useT();
  const [data, setData] = useState<PersonalSources>();
  const [preview, setPreview] = useState<(SourcePreview & { source: PersonalSource }) | null>(null);
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [focusRow, returnTo] = useState<string>();
  const result = useRef<HTMLHeadingElement>(null);
  const rowButton = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  // Actions disable their triggers while pending, and a changed source can move to another row.
  useEffect(() => {
    if (busy || !focusRow) return;
    const button = rowButton.current;
    (result.current ?? (button && !button.disabled ? button : search.current))?.focus();
    returnTo(undefined);
  }, [busy, focusRow]);
  const load = async (page: number) => setData(await send<PersonalSources>(t, { action: "list", page }));
  const run = async (operation: () => Promise<void>) => {
    setBusy(true);
    setError("");
    setMessage("");
    setPreview(null);
    try { await operation(); }
    catch (e) { setError(e instanceof TypeError || !(e instanceof Error) ? t("无法连接本机服务，请刷新后核对。", "Could not reach the local service. Refresh and check the result.") : e.message); }
    finally { setBusy(false); }
  };
  useEffect(() => { void run(() => load(1)); }, []);

  function show(row: PersonalSource) {
    returnTo(row.id);
    void run(async () => {
      const response = await send<SourcePreview>(t, { action: "preview", confirm: true, id: row.id, version: row.version });
      setPreview({ ...response, source: row });
      setMessage(response.items.length ? t("已返回预览，未写入文章。", "Preview ready. No articles were saved.") : t("没有可用样本，请核对订阅地址与发布时间。", "No usable samples. Check the feed address and publication dates."));
    });
  }

  function change(row: PersonalSource, ticket?: string) {
    returnTo(row.id);
    void run(async () => {
      await send(t, { action: ticket ? "enable" : "pause", id: row.id, version: row.version, ticket });
      setMessage(ticket ? t("已启用此信源，采集总开关没有改变。", "Source enabled. The global collection setting did not change.") : t("已暂停此信源，保留历史文章。", "Source paused. Existing articles were kept."));
      await load(1);
    });
  }

  const needle = query.trim().toLocaleLowerCase();
  const rows = data?.rows.filter(row => [row.name, row.url ?? ""].some(s => s.toLocaleLowerCase().includes(needle))) ?? [];
  return (
    <div className="grid gap-4 pb-10" aria-busy={busy}>
      <div className="card flex items-center justify-between gap-4 p-4">
        <div>
          <h2 className="font-semibold text-ink">{!data ? t("核对采集状态", "Checking collection status") : data.collectEnabled ? t("采集总开关已开", "Global collection is on") : t("自动采集已关闭", "Automatic collection is off")}</h2>
          <p className="mt-1 text-ui-body-sm text-ink-2">
            {data?.collectEnabled ? t("实际采集还需要本机任务进程运行，启用后按计划采集。", "Collection also needs the local worker. Enabled sources run on schedule.") : t("可登记、预览和启停信源，单独启用不会打开总开关。", "Register, preview, enable or pause individual sources. Enabling one does not turn on global collection.")}
          </p>
        </div>
        <button type="button" className={buttonClass()} disabled={busy} onClick={() => void run(() => load(data?.page ?? 1))}>{t("刷新", "Refresh")}</button>
      </div>
      {data && !data.previewAllowed && <p role="alert" className="text-ink">{t("当前实例未开启完整的公共网络保护，不能预览或启用。", "Network safeguards are incomplete on this instance. Preview and activation are unavailable.")}</p>}
      {data && <form className="card grid gap-3 p-4" onSubmit={e => {
        e.preventDefault();
        const form = e.currentTarget;
        const values = new FormData(form);
        void run(async () => {
          const created = await send<{ id: string }>(t, { action: "add", name: values.get("name"), url: values.get("url"), interval: Number(values.get("interval")) });
          returnTo(created.id);
          form.reset();
          setQuery("");
          setMessage(t("已保存为暂停草稿，未访问网站。点击「预览」核对样本。", "Saved as a paused draft. No website was contacted. Open Preview to check samples."));
          await load(1);
        });
      }}>
        <h2 className="font-semibold text-ink">{t("添加 RSS / Atom 订阅", "Add an RSS / Atom subscription")}</h2>
        <div className="grid grid-cols-[2fr_4fr_1fr_auto] items-end gap-3 text-ui-label-lg font-medium text-ink-2">
          <label>{t("名称", "Name")}<input name="name" maxLength={120} className={input} placeholder={t("留空取域名", "Leave blank to use the domain")} /></label>
          <label>{t("RSS 地址", "RSS address")}<input name="url" required type="url" maxLength={2048} className={input} placeholder="https://example.org/feed.xml" /></label>
          <label>{t("间隔（分钟）", "Interval (minutes)")}<input name="interval" className={input} type="number" required min="30" max="1440" defaultValue="120" /></label>
          <button type="submit" className={buttonClass("primary")} disabled={busy}>{t("保存为暂停草稿", "Save as paused draft")}</button>
        </div>
        <p className="text-ui-body-sm text-ink-2">{t("仅公开 HTTPS 订阅地址，不填密码、参数或主页。保存不访问网站；预览会联网读取一次列表。首次采集最多 10 条，默认仅收登记前 14 天起有明确日期的内容。", "Use a public HTTPS feed address without passwords or query parameters, not a home page. Saving makes no website request; a preview reads the feed once. The first collection takes up to 10 dated articles, published no earlier than 14 days before registration.")}</p>
      </form>}
      <p role="status" className="text-ui-body-sm text-ink-2">{busy ? t("处理中…", "Working…") : message}</p>
      {error && <p role="alert" className="rounded-control border border-line-strong p-3 text-ink">{error}</p>}
      {preview && <section className="card grid gap-3 p-4" aria-label={t("预览结果", "Preview results")}>
        <div className="flex items-center justify-between gap-3">
          <h2 ref={result} tabIndex={-1} className="font-semibold text-ink">{preview.source.name} · {t(`可采 ${preview.count} 条 · 展示 ${preview.items.length} 条`, `${preview.count} eligible · showing ${preview.items.length}`)}</h2>
          <div className={actions}>
            {preview.ticket && <button className={buttonClass("primary")} onClick={() => change(preview.source, preview.ticket!)}>{t("确认启用", "Confirm activation")}</button>}
            <button className={buttonClass()} onClick={() => { returnTo(preview.source.id); setPreview(null); }}>{t("关闭预览", "Close preview")}</button>
          </div>
        </div>
        <p className="text-ui-body-sm text-ink-2">{t("未采集入库。网址隐藏查询参数。", "No articles were saved. Query parameters are hidden.")}{preview.ticket && t("核对日期和标题后，请在十分钟内确认启用。", " Check dates and titles, then confirm activation within ten minutes.")}</p>
        <ul className="divide-y divide-line-soft">
          {preview.items.map((item, index) => <li key={index} className="flex items-center gap-4 py-2 text-ui-body-sm text-ink">
            <span className="min-w-0 flex-1 break-all">{item.title}<span className="block text-ink-2">{item.url}</span></span>
            <time className="shrink-0 text-ink-2">{item.publishedAt ? fullDateTime(item.publishedAt) : t("日期待核实", "Date unverified")}</time>
          </li>)}
        </ul>
      </section>}
      {data && <div className="card p-4">
        <div className="mb-3 flex items-center justify-between gap-4">
          <h2 className="font-semibold text-ink">{t(`我的订阅 · 本页 ${rows.length} 条`, `My subscriptions · ${rows.length} on this page`)}</h2>
          <label className="max-w-xs flex-1"><input ref={search} type="search" aria-label={t("搜索本页信源", "Search sources on this page")} className={input} placeholder={t("搜索本页名称或网址", "Search names or addresses on this page")} value={query} onChange={event => setQuery(event.target.value)} /></label>
        </div>
        <table className="w-full table-fixed text-left text-ui-body-sm text-ink">
          <thead className="text-ui-label-lg text-ink-2"><tr>
            <th scope="col" className="w-[34%] py-2">{t("名称 / 网址", "Name / address")}</th><th scope="col">{t("间隔", "Interval")}</th><th scope="col">{t("状态", "Status")}</th><th scope="col">{t("上次成功", "Last success")}</th><th scope="col" className="w-44 text-right">{t("操作", "Actions")}</th>
          </tr></thead>
          <tbody>{rows.map(row => <tr key={row.id} className="border-t border-line-soft">
            <th scope="row" className="break-all py-3 pr-4 font-semibold">{row.name}<span className="block font-normal text-ink-2">{row.url ?? t("自定义配置 · 只读", "Custom configuration · read-only")}</span></th>
            <td>{t(`${row.interval} 分钟`, `${row.interval} min`)}</td><td>{status(row, t)}</td>
            <td>{row.lastOk ? fullDateTime(row.lastOk) : t("尚无记录", "No records yet")}</td>
            <td className="text-right">{row.canManage ? <div className={actions}>
              <button ref={row.id === focusRow ? rowButton : undefined} className={buttonClass("secondary", "sm")} disabled={busy || !data.previewAllowed} onClick={() => show(row)}>{t("预览", "Preview")}</button>
              {row.enabled && <button className={buttonClass("secondary", "sm")} disabled={busy} onClick={() => change(row)}>{t("暂停", "Pause")}</button>}
            </div> : t("未支持", "Not supported")}</td>
          </tr>)}</tbody>
        </table>
        {!rows.length && <p className="py-6 text-center text-ink-2">{needle ? t("本页没有匹配项。", "No matches on this page.") : t("暂无 RSS 订阅，请在上方添加地址。", "No RSS subscriptions yet. Add an address above.")}</p>}
        {(data.more || data.page > 1) && <div className="mt-4 flex items-center justify-end gap-4">
          <button className={buttonClass()} disabled={busy || data.page === 1} onClick={() => void run(() => load(data.page - 1))}>{t("上一页", "Previous page")}</button>
          <span>{t(`第 ${data.page} 页`, `Page ${data.page}`)}</span>
          <button className={buttonClass()} disabled={busy || !data.more} onClick={() => void run(() => load(data.page + 1))}>{t("下一页", "Next page")}</button>
        </div>}
      </div>}
    </div>
  );
}

export default function SourcesPage() {
  const t = useT();
  return <div className="mx-auto max-w-[var(--page-max-reading)]">
    <nav className="mb-2 text-ui-body-sm text-ink-2"><Link className="hover:underline" to="/more">{t("我的", "Me")}</Link> › {t(label)}</nav>
    <h1 data-page-title="" className="mb-4 text-ui-title-5 font-bold text-ink">{t(label)}</h1>
    <OwnerGate><Manager /></OwnerGate>
  </div>;
}
