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
function CollectionSkill() {
  const t = useT();
  return (
    <details className="card mb-5 p-4">
      <summary className="cursor-pointer py-2 font-semibold">{t("Agent 技能：按授权范围采集与核对信源", "Agent skill: collect and verify within approved sources")}</summary>
      <div className="space-y-3 py-2 text-ui-body-sm leading-relaxed text-ink-2">
        <p>{t("用已获准的信源查找行业变化。输出原文、观测时间与覆盖缺口，不把搜索摘要或创作推测当新闻事实。", "Track industry changes with approved sources. Keep original links, observation times and coverage gaps; search snippets and creative ideas are not verified news.")}</p>
        <p>{t("先在", "Set the scope in")} <a href="/sources" className="text-accent underline">{t("信源设置", "Source settings")}</a>{t("登记、预览并确认信源。配置技能不会自动打开采集总开关，也不会接入平台账号。", ". Configuring the skill never switches on global collection or connects platform accounts.")}</p>
        <pre className="overflow-auto rounded-control bg-well p-2" tabIndex={0}>node skills/siyu-collection/scripts/collect.mjs plan</pre>
        <p>{t("这条命令只检查采集计划，不联网。可另行从本机公开结果或授权导出的文件读取；实际定时采集仍由已启用的本机任务进程运行。", "This command checks the plan without network access. The skill can read the local public output or an approved export; scheduled collection still runs in an explicitly enabled local worker.")}</p>
        <pre className="overflow-auto rounded-control bg-well p-2" tabIndex={0}>node skills/siyu-collection/scripts/social-intake.mjs --input social-observations.json</pre>
        <p>{t("小红书、抖音和 B 站：整理本人提供的链接或获授权导出，生成待核验线索。这个入口不等于自动接通平台榜单。", "Xiaohongshu, Douyin and Bilibili: review supplied links or authorized exports as unverified leads. This does not connect live platform rankings.")}</p>
        <p>{t("在仓库内的 Agent 中使用", "In an agent with this checkout, use")} <code>skills/siyu-collection/SKILL.md</code>{t("。采集失败、从未采集和确实没有新增要分开报告。", ". Report failed, unobserved and successful-but-empty runs separately.")}</p>
      </div>
    </details>
  );
}

function AgentSkills() {
  return <><CollectionSkill /><PersonalSkill /></>;
}
export default { Banner: AgentSkills } satisfies AgentPart;
