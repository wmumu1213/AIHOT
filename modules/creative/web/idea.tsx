import { useT, L } from "@aihot/web/lib/i18n";
import { ideaLimit, type Draft, type Progress } from "../cards.ts";

const stages = {
  draft: L("草稿", "Draft"),
  chosen: L("已选中", "Chosen"),
  tried: L("已试做", "Tried"),
  adopted: L("已采用", "Adopted"),
  abandoned: L("已放弃", "Abandoned"),
};

export function IdeaProgress({ value, onChange, field }: {
  value?: Progress; onChange: (progress?: Progress) => void; field: string;
}) {
  const t = useT();
  const status = value?.status ?? "draft";
  const record = t("试做记录或放弃原因", "Trial notes or reason for dropping");
  const artifact = t("作品或决策", "Work or decision");
  const version = t("版本号", "Version");
  return (
    <section className="grid gap-2 rounded-control border border-line-strong bg-well p-3">
      <label className="flex items-center justify-between gap-3">
        <strong>{t("创作进度", "Creative stage")}</strong>
        <select className="rounded-control border border-line-strong bg-surface px-3 py-2 text-ink focus:border-accent"
          aria-label={t("创作进度", "Creative stage")} value={status}
          onChange={(e) => {
            const next = e.target.value as keyof typeof stages;
            onChange(next === "draft" ? undefined : {
              status: next, note: value?.note ?? "", artifact: "", version: "", confirmed: false,
            });
          }}>
          {(Object.keys(stages) as Array<keyof typeof stages>).map((s) => <option key={s} value={s}>{t(stages[s])}</option>)}
        </select>
      </label>
      {value && <>
        <label>{record}{status === "tried" || status === "abandoned" ? " *" : ""}
          <textarea className={field} aria-label={record} rows={2} value={value.note} maxLength={ideaLimit.note}
            required={status === "tried" || status === "abandoned"}
            placeholder={status === "abandoned" ? t("哪一点让你决定不做了？", "Why did you drop this?")
              : t("试了什么？结果如何？", "What did you try and what happened?")}
            onChange={(e) => onChange({ ...value, note: e.target.value })} />
        </label>
        {status === "adopted" && <>
          <div className="grid grid-cols-[2fr_1fr] gap-2">
            <label>{artifact}
              <input className={field} aria-label={artifact} required value={value.artifact} maxLength={ideaLimit.artifact}
                placeholder={t("如：《雨中的车位》分镜", "e.g. storyboard name")}
                onChange={(e) => onChange({ ...value, artifact: e.target.value, confirmed: false })} />
            </label>
            <label>{version}
              <input className={field} aria-label={version} required value={value.version} maxLength={ideaLimit.version}
                placeholder="v1" onChange={(e) => onChange({ ...value, version: e.target.value, confirmed: false })} />
            </label>
          </div>
          <label className="flex min-h-9 items-center gap-2 text-ink">
            <input type="checkbox" className="size-4" checked={value.confirmed} required
              onChange={(e) => onChange({ ...value, confirmed: e.target.checked })} />
            {t("我确认已实际采用", "I confirm this was used")}
          </label>
        </>}
      </>}
      <p className="text-ui-label font-normal leading-relaxed text-ink-2">
        {t("选中、复制和收藏不算采用。采用时请标明作品或决策及版本。", "Choosing, copying and saving do not count as adoption. Confirm the work or decision and its version.")}
      </p>
    </section>
  );
}

export function IdeaRecord({ card }: { card: Draft }) {
  const t = useT();
  const p = card.progress;
  return (
    <div className="mt-2 grid gap-1 text-ui-label-lg leading-relaxed text-ink-2">
      <div className="flex flex-wrap items-baseline gap-2">
        <strong className="rounded-control bg-accent-soft px-2 py-0.5 text-accent">{t(stages[p?.status ?? "draft"])}</strong>
        {p?.status === "adopted" && <span>{p.artifact} · {p.version}</span>}
      </div>
      {p?.note && <p className="whitespace-pre-wrap">{p.note}</p>}
      {card.evidence && (
        <details className="rounded-control bg-well px-3 py-1.5">
          <summary className="cursor-pointer font-medium text-ink">{t("素材依据 · 待核实", "Lead · check source")}</summary>
          <p className="mt-1 whitespace-pre-wrap">{card.evidence}</p>
        </details>
      )}
      <strong className="mt-1">{t("创意假设", "Creative hypothesis")}</strong>
    </div>
  );
}
