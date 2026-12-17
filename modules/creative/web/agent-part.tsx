import { useState } from "react";
import type { AgentPart } from "@aihot/web/modules";
import { buttonClass } from "@aihot/web/components/ui/Controls";
import { copyText } from "@aihot/web/lib/clipboard";
import { useT } from "@aihot/web/lib/i18n";
import example from "../../../skills/siyu-research/profile.example.json";

const json = JSON.stringify(example, null, 2);
const command = "node skills/siyu-research/scripts/collect.mjs --input items.json --profile my-profile.json --format cards --output creative-backup.json";
const view = "/api/v1/items?mode=selected&window=7d&by=published&limit=100";

function PersonalSkill() {
  const t = useT();
  const [notice, say] = useState("");
  const copy = async (value: string) => {
    try {
      await copyText(value);
      say(t("已复制。", "Copied."));
    } catch {
      say(t("复制失败，请选中文字复制。", "Select the text and copy it manually."));
    }
  };
  return (
    <details className="card mb-5 p-4">
      <summary className="cursor-pointer py-2 font-semibold">{t("个人技能：按我的偏好收集选题", "Personal skill: collect story leads your way")}</summary>
      <div className="space-y-3 py-2 text-ui-body-sm leading-relaxed text-ink-2">
        <p>{t("用自己的站点导出文章，按分类、时间、关键词和信源筛选，生成带出处的选题卡与可编辑的灵感提纲。不启用采集器，不调用付费模型。", "Filter your instance's export by category, time, keywords and source. Make attributed topic cards and editable outlines, without starting a crawler or calling a paid model.")}</p>
        <ol className="list-decimal space-y-2 ps-5">
          <li>{t("把", "Open")} <a href={view} className="text-accent underline" target="_blank" rel="noopener noreferrer">{t("本站精选 JSON", "this instance's selected items JSON")}</a> {t("保存为", "and save as")} <code>items.json</code>{t("。列表最多 100 条，并不代表全部。", ". The page has at most 100 items, not the entire archive.")}</li>
          <li>{t("在本地 AIHOT 仓库里，把示例保存为", "In your local AIHOT checkout, save this example as")} <code>my-profile.json</code>{t("，按需修改。", " and edit it.")}
            <pre className="mt-2 overflow-auto rounded-control bg-well p-2" tabIndex={0}>{json}</pre>
            <button type="button" className={buttonClass("secondary", "sm")} onClick={() => void copy(json)}>{t("复制配置示例", "Copy example profile")}</button>
          </li>
          <li>{t("使用 Node 24，在仓库根目录运行；到「创作素材 → 导入」选择输出文件。", "Run from the checkout with Node 24. Import the resulting file in Creative library → Import.")}
            <pre className="mt-2 overflow-auto rounded-control bg-well p-2" tabIndex={0}>{command}</pre>
            <button type="button" className={buttonClass("secondary", "sm")} onClick={() => void copy(command)}>{t("复制命令", "Copy command")}</button>
          </li>
        </ol>
        <p>{t("完整技能文件在仓库的", "The full skill is in the checkout at")} <code>skills/siyu-research/SKILL.md</code>{t("。灵感是待验证的提纲，不等于新闻事实。", ". Creative outlines are hypotheses, not news facts.")}</p>
        <p role="status">{notice}</p>
      </div>
    </details>
  );
}
export default { Banner: PersonalSkill } satisfies AgentPart;
