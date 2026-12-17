// Uses no external sources. All headlines, heat scores and stats in this screen fixture are fictional.
import { after, before, test } from "node:test";
import { chromium, expect, type Browser } from "@playwright/test";
import type { HotStripEntry, TimelineCard, TimelineFilters } from "@aihot/contracts/site";
import { FIXTURE_AT as at, fakeApi, feedItem, itemDetail, startWebServer, visit, type WebServer } from "./web-server.ts";

const fixtureCards: TimelineCard[] = [
  { key: "video", anchorAt: at, group: null, item: feedItem({
    id: "video-fixture", title: "示例 · 约束首尾帧，减少角色漂移", category: "ai-video",
    source: { name: "虚构创作组" }, originalUrl: "https://example.org/video", score: 92,
    summary: "用同一组参考图比较固定种子生成的片段，角色一致镜头从 19 组增至 31 组。保留原始参数与未通过样片。",
    reason: "提供了可复现的对照方式，不只展示效果最好的镜头。",
  }) },
  { key: "charging", anchorAt: at, group: null, item: feedItem({
    id: "charging-fixture", title: "示例 · 充电高峰改为动态分配功率", category: "charging",
    source: { name: "虚构场站" }, originalUrl: "https://example.org/charging", score: 84,
    summary: "比较四处站点的晚高峰，排队时间中位数由 13 分钟降到 9 分钟。未纳入节假日。",
    reason: "需核对季节、站点容量和车型差异，再判断能否应用到其他站。",
  }) },
  { key: "parking", anchorAt: at, group: null, item: feedItem({
    id: "parking-fixture", title: "示例 · 三处停车场试行错时共享", category: "parking",
    source: { name: "虚构停车组" }, originalUrl: "https://example.org/parking",
    summary: "试点范围为 320 泊位，保留居民通行窗口并按工作日晚间记录利用率。",
    reason: "适合拿来比较预约与现场排队两种办法的实际成本。",
  }) },
];
const hotTitles = [
  "示例 · 视频生成加入镜头轨迹约束",
  "示例 · 停车错时共享试点发布月报",
  "示例 · 快充价格规则征求意见",
  "示例 · 企业知识库上线权限审计",
  "示例 · 视频制作团队公开返工记录",
  "示例 · 第六条热点不在首页榜单",
];
const hot: HotStripEntry[] = hotTitles.map((title, i) => ({
  rank: i + 1, title, heat: 86 - i * 3, trend: i === 0 ? "up" : "flat",
  storyPublicId: `fixture-topic-${i}`, itemId: null, participants: [{ name: "虚构信源", kind: "editorial" }], participantCount: 1,
}));
const api = fakeApi((url) => {
  const category = url.searchParams.get("category") as TimelineFilters["category"];
  if (url.pathname === "/api/site/timeline") return {
    cards: fixtureCards.filter((c) => !category || c.item.category === category),
    nextCursor: null, filters: { channel: "all", category, tag: null },
    hot: category ? null : hot, dayCounts: {},
  };
  if (url.pathname === "/api/site/items/video-fixture") return itemDetail({ ...fixtureCards[0]!.item, x: null });
});
let browser: Browser;
let web: WebServer;
before(async () => {
  web = await startWebServer(api);
  browser = await chromium.launch({ channel: "chromium" });
});
after(async () => { await browser?.close(); await web?.stop(); });

test("industry homepage exposes five grouped hotspots and browsable evidence on desktop and phone", async () => {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: width === 1440 ? 930 : 844 }, colorScheme: "light" });
    try {
      await visit(page, web.origin);
      await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
      const topics = page.getByRole("region", { name: "当前热点" });
      await expect(topics.getByRole("listitem")).toHaveCount(5);
      await expect(topics.getByRole("link", { name: /视频制作团队公开返工记录/ })).toBeVisible();
      await expect(topics.getByRole("link", { name: /视频生成加入镜头轨迹约束/ })).toHaveAttribute("href", "/story/fixture-topic-0");
      await expect(page.getByRole("button", { name: "只看未读" })).toBeVisible();
      const article = page.getByRole("article").filter({ hasText: "约束首尾帧，减少角色漂移" });
      await expect(article.getByRole("link", { name: /打开原文/ })).toHaveAttribute("href", "https://example.org/video");
      await expect(article.getByText("为什么值得关注：")).toBeVisible();
      await article.getByRole("button", { name: "收藏", exact: true }).click();
      await expect(article.getByRole("button", { name: "取消收藏" })).toHaveAttribute("aria-pressed", "true");
      if (process.env.AIHOT_HOME_FIXTURE_SCREEN) {
        await page.screenshot({ path: `${process.env.AIHOT_HOME_FIXTURE_SCREEN}/four-industries-${width}.png`, animations: "disabled" });
      }
      const categories = page.getByRole("navigation", { name: "行业栏目" });
      await page.getByText("自定义栏目", { exact: true }).click();
      await page.getByRole("checkbox", { name: "停车行业" }).uncheck();
      await page.getByRole("button", { name: "上移 充电行业" }).click();
      const links = categories.getByRole("link");
      await expect(links).toHaveText(width < 700 ? ["四域", "AI 视频", "充电", "企业 AI"] : ["全部", "AI 视频创作", "充电行业", "企业 AI 应用"]);
      await page.getByRole("button", { name: "上移 充电行业" }).click();
      await expect(links.nth(1)).toHaveText(width < 700 ? "充电" : "充电行业");
      await page.reload();
      await expect(links.nth(1)).toHaveText(width < 700 ? "充电" : "充电行业");
      await page.getByText("自定义栏目", { exact: true }).click();
      await page.getByRole("button", { name: "恢复默认栏目" }).click();
      await expect(links).toHaveCount(5);
      await page.getByText("自定义栏目", { exact: true }).click();
      const label = width < 700 ? "充电" : "充电行业";
      await categories.getByRole("link", { name: label, exact: true }).click();
      await expect(page).toHaveURL(/category=charging/);
      await expect(page.getByText("示例 · 充电高峰改为动态分配功率", { exact: true })).toBeVisible();
      await expect(page.getByText("示例 · 约束首尾帧，减少角色漂移", { exact: true })).toHaveCount(0);
      await page.evaluate(() => localStorage.setItem("aihot-theme", "light"));
      await page.reload();
      await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    } finally { await page.close(); }
  }
});
