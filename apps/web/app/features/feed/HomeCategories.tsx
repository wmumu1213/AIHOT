import { useState } from "react";
import { CATEGORY_KEYS, feedCategoryLabelIn, type CategoryKey } from "@aihot/contracts/taxonomy";
import { IconChevronDown } from "../../components/icons";
import { createLocalStore } from "../../lib/local-state";
import { useLocale, useT } from "../../lib/i18n";

type HomeCategory = { key: CategoryKey; visible: boolean };
const defaults: readonly HomeCategory[] = CATEGORY_KEYS.map((key) => ({ key, visible: true }));

function validRows(raw: unknown): readonly HomeCategory[] {
  if (!Array.isArray(raw)) return defaults;
  const stored = new Map<CategoryKey, HomeCategory>();
  for (const row of raw) {
    const key = row && CATEGORY_KEYS.find((key) => key === row.key);
    if (key && typeof row.visible === "boolean" && !stored.has(key)) stored.set(key, { key, visible: row.visible });
  }
  // New catalog entries show at the end; unknown/retired keys never reach filters.
  return [...stored.values(), ...defaults.filter(({ key }) => !stored.has(key))];
}

const prefs = createLocalStore("aihot-home-industries-v1", validRows, defaults);
export function useHomeCategories(): CategoryKey[] {
  return prefs.use().filter((row) => row.visible).map((row) => row.key);
}

export function HomeCategorySettings() {
  const t = useT();
  const locale = useLocale();
  const rows = prefs.use();
  const [stored, setStored] = useState(true);
  const save = (next: readonly HomeCategory[]) => setStored(prefs.save(next));
  const reorder = (key: CategoryKey, step: -1 | 1) => {
    const arr = [...prefs.fresh()];
    const from = arr.findIndex((row) => row.key === key);
    const to = from + step;
    if (from < 0 || to < 0 || to >= arr.length) return;
    [arr[from], arr[to]] = [arr[to]!, arr[from]!];
    save(arr);
  };
  return (
    <details className="group mb-2 max-w-full self-end text-right lg:mb-0 lg:max-w-[420px] lg:self-start">
      <summary className="inline-flex min-h-10 cursor-pointer list-none items-center gap-1 rounded-control border border-line bg-surface px-3 text-ui-caption-lg text-ink-2 hover:text-accent touch:min-h-11">
        {t("自定义栏目", "Customize categories")} <IconChevronDown size={13} aria-hidden="true" />
      </summary>
      <div className="mb-2 mt-2 hidden rounded-control border border-line bg-surface p-3 text-left group-open:block">
        <p className="text-ui-caption-lg text-ink-3">{t("只改变本浏览器的首页入口，不改变新闻内容、信源或全部动态。", "These shortcuts affect this browser's home page, not the feed or source settings.")}</p>
        <ul className="mt-2">
          {rows.map(({ key, visible }, i) => {
            const label = feedCategoryLabelIn(key, locale);
            return (
              <li key={key} className="flex items-center gap-1 border-t border-line-soft">
                <label className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2 break-words text-ui-body-sm">
                  <input type="checkbox" checked={visible} className="size-4 shrink-0 accent-accent" onChange={(e) => {
                    const checked = e.currentTarget.checked;
                    save(prefs.fresh().map((row) => row.key === key ? { ...row, visible: checked } : row));
                  }} />
                  {label}
                </label>
                <button type="button" aria-label={t(`上移 ${label}`, `Move ${label} up`)} disabled={i === 0} onClick={() => reorder(key, -1)} className="min-h-11 min-w-11 rounded-control text-ink-2 hover:bg-bg-sunk disabled:opacity-40">↑</button>
                <button type="button" aria-label={t(`下移 ${label}`, `Move ${label} down`)} disabled={i === rows.length - 1} onClick={() => reorder(key, 1)} className="min-h-11 min-w-11 rounded-control text-ink-2 hover:bg-bg-sunk disabled:opacity-40">↓</button>
              </li>
            );
          })}
        </ul>
        <button type="button" onClick={() => save(defaults)} className="min-h-11 px-2 text-ui-label text-accent hover:underline">{t("恢复默认栏目", "Reset categories")}</button>
        {!stored && <p role="status" className="text-ui-caption text-ink-3">{t("浏览器不允许保存；修改只在本次访问生效。", "Storage unavailable. Changes last for this visit.")}</p>}
      </div>
    </details>
  );
}
