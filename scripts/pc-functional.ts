// A desktop functional check, not a release decision. Run only against the local web build.
// Uses a fresh browser, a synthetic hot event and (full run) an isolated test DB + injected RSS preview.
// See docs/pc-functional.md for the baseline and the required integration commands.
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import { chromium, expect, type Page } from "@playwright/test";
import type { visit as visitPage } from "../apps/web/tests/web-server.ts";

const scope = process.env.PC_FLOW_SCOPE ?? "integrated";
let capture: string | undefined;
if (process.env.PC_FIXTURE_CAPTURE === "1") {
  mkdirSync(".data", { recursive: true });
  capture = mkdtempSync(".data/pc-functional-");
}
const title = "合成事件：停车场充电排队";
const summary = "仅为测试：甲站的高峰等待记录";
const link = "/story/pc-queue";
const entry = {
  rank: 1, story: { publicId: "pc-queue", title }, summary, sourceNames: ["合成信源"],
  heat: 7, trend: "flat", trendPct: 0, badges: [], participantCount: 1, sourceCount: 1,
  participants: [], spark: [], latest: null, cover: null,
};
const action = (p: Page, name: string) => p.getByRole("button", { name, exact: true });
const controls: string[] = [];
const digest = (path: string) => createHash("sha256").update(readFileSync(path)).digest("hex");
const storyPitch = "从司机与管理员的视角，记录两次排队。";
const feed = "https://example.org/feed.xml";
const source = "合成信源 PC 试采";
const sample = "合成预览：车主等候时间";
const owner = randomBytes(32).toString("hex");
let previews = 0;

async function creative(page: Page, origin: string, visit: typeof visitPage) {
  await visit(page, origin + "/creative");
  await action(page, "收集话题").press("Enter");
  await expect(action(page, "已收集")).toBeDisabled();
  const card = page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: title }) });
  await expect(card).toHaveCount(1);
  await expect(card.getByRole("link", { name: /查看出处/ })).toHaveAttribute("href", link);
  controls.push("topic-keyboard-dedup");
  await card.getByRole("button", { name: "提炼灵感" }).press("Enter");
  const dialog = page.getByRole("dialog");
  const body = dialog.getByLabel("选题角度、关键镜头和验证方法");
  const stage = dialog.getByLabel("创作进度");
  const save = action(page, "保存到本机");
  await expect(dialog.getByLabel("出处链接")).toHaveValue(link);
  if (scope === "baseline") {
    assert.ok((await body.inputValue()).includes(summary));
  } else {
    assert.ok((await dialog.getByRole("textbox", { name: /素材依据/ }).inputValue()).includes(summary));
    await expect(stage).toHaveValue("draft");
  }
  await body.fill(storyPitch);
  // Reach Save from the edited field without letting a locator move focus on our behalf.
  for (let n = 0; n < 10 && !(await save.evaluate(node => node.matches(":focus"))); n++) {
    await page.keyboard.press("Tab");
  }
  await expect(save).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(dialog).toHaveCount(0);
  await expect(card).toContainText(storyPitch);
  await expect(card.getByRole("link", { name: /查看出处/ })).toHaveAttribute("href", link);
  controls.push("editable-idea-with-origin");
  if (scope !== "baseline") {
    await expect(card.getByRole("heading", { name: title })).toBeFocused();
    await expect(card).toContainText("草稿");
    const edit = card.getByRole("button", { name: "编辑" });
    await edit.press("Enter");
    await stage.selectOption("chosen");
    await save.press("Enter");
    await expect(card).toContainText("已选中");
    await edit.press("Enter");
    await stage.selectOption("tried");
    await dialog.getByLabel("试做记录或放弃原因").fill("已做两视角分镜");
    await save.press("Enter");
    await expect(card).toContainText("已试做");
    controls.push("chosen-then-tried");
    await edit.press("Enter");
    await stage.selectOption("adopted");
    await dialog.getByLabel("作品或决策").fill("合成短片");
    await dialog.getByLabel("版本号").fill("v2");
    const confirm = dialog.getByLabel("我确认已实际采用");
    await expect(confirm).not.toBeChecked();
    if (await save.isEnabled()) await save.press("Enter");
    await expect(confirm).toBeVisible();
    await confirm.check();
    await save.press("Enter");
    await expect(card).toContainText("已采用");
    controls.push("adoption-needs-confirmation");
  }
  await visit(page, origin + "/creative");
  const idea = card.filter({ hasText: storyPitch });
  await expect(idea).toHaveCount(1);
  await expect(idea.getByRole("link", { name: /查看出处/ })).toHaveAttribute("href", link);
  if (scope !== "baseline") await expect(idea).toContainText("已采用");
  controls.push("browser-reload-with-origin");
  const download = page.waitForEvent("download");
  await action(page, "导出全部").press("Enter");
  const snapshot = readFileSync(await (await download).path());
  const saved: unknown = JSON.parse(snapshot.toString("utf8"));
  assert.ok(Array.isArray(saved) && saved.length === 2);
  assert.equal(saved.filter(c => c.kind === "idea" && c.body === storyPitch && c.source === link).length, 1);
  assert.equal(saved.filter(c => c.kind === "topic" && c.source === link).length, 1);
  const input = page.locator('input[type="file"][accept*="json"]').first();
  await input.setInputFiles({ name: "same.json", mimeType: "application/json", buffer: snapshot });
  await expect(page.getByText(/新增 0 条/)).toBeVisible();
  await input.setInputFiles({ name: "broken.json", mimeType: "application/json", buffer: Buffer.from("{") });
  await expect(page.getByText(/备份无效/)).toBeVisible();
  await expect(card).toHaveCount(2);
  await expect(idea).toHaveCount(1);
  controls.push("export-import-dedup-malformed-preserves-data");
}

async function sources(page: Page, origin: string) {
  const { sql } = await import("@aihot/backend/db");
  const states = async () => (await sql<{ enabled: boolean }[]>`SELECT enabled FROM sources WHERE name = ${source}`).map(r => r.enabled);
  assert.deepEqual(await states(), []);
  const sidebar = page.getByRole("navigation", { name: "主导航" }).getByRole("link", { name: "信源设置" });
  await expect(sidebar).toBeInViewport();
  await page.setViewportSize({ width: 1366, height: 768 });
  await expect(sidebar).toBeInViewport();
  await sidebar.click();
  await expect(page).toHaveURL(origin + "/sources");
  await expect(sidebar).toHaveAttribute("aria-current", "page");
  controls.push("desktop-source-sidebar");
  const access = page.getByLabel("本机访问码");
  await access.fill(owner);
  await action(page, "解锁个人设置").press("Enter");
  await expect(action(page, "退出解锁")).toBeVisible();
  await page.getByLabel("名称", { exact: true }).fill(source);
  await page.getByLabel("RSS 地址").fill(feed);
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("间隔（分钟）")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(action(page, "保存为暂停草稿")).toBeFocused();
  await page.keyboard.press("Enter");
  const row = page.getByRole("row").filter({ hasText: source });
  const preview = row.getByRole("button", { name: "预览", exact: true });
  await expect(preview).toBeVisible();
  assert.deepEqual(await states(), [false]);
  assert.equal(previews, 0);
  controls.push("owner-create-paused-no-preview");
  const heading = page.getByRole("region", { name: "预览结果" }).getByRole("heading", { name: new RegExp(source) });
  await expect(preview).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(heading).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(action(page, "确认启用")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(action(page, "关闭预览")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(preview).toBeFocused();
  assert.equal(previews, 1);
  assert.deepEqual(await states(), [false]);
  controls.push("single-injected-preview-no-enable");
  await page.keyboard.press("Enter");
  await expect(heading).toBeFocused();
  await expect(page.getByRole("region", { name: "预览结果" }).getByText(sample)).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(action(page, "确认启用")).toBeFocused();
  if (capture) {
    // Only a generated fixture in the throwaway test database; never photograph the unlock page.
    await expect(page.locator("input[type=password]")).toHaveCount(0);
    assert.equal(await page.getByRole("row").count(), 2, "capture requires only the header and synthetic draft");
    await page.screenshot({ path: capture + "/sources.png", fullPage: true });
  }
  await page.keyboard.press("Enter");
  const pause = row.getByRole("button", { name: "暂停", exact: true });
  await expect(pause).toBeVisible();
  assert.deepEqual(await states(), [true]);
  await expect(page.getByRole("heading", { name: "自动采集已关闭" })).toBeVisible();
  await expect(preview).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(pause).toBeFocused();
  await page.keyboard.press("Enter");
  await expect.poll(states).toEqual([false]);
  await expect(pause).toHaveCount(0);
  await expect(preview).toBeFocused();
  assert.equal(previews, 2);
  controls.push("enable-pause-db-readback");
  await action(page, "退出解锁").press("Enter");
  await expect(access).toBeVisible();
  await expect(row).toHaveCount(0);
  controls.push("owner-logout-clears-source-list");
}

test("personal desktop PC workflow (synthetic)", { timeout: 75_000 }, async t => {
  const evidence = {
    schema: "siyu-pc-fixture-v1", scope, result: "FAIL", controls, browser: "", webEntrySha256: "",
    blockedOffOrigin: 0, pageErrors: 0, previewCalls: 0, synthetic: true, releaseApproved: false,
  };
  t.after(() => {
    evidence.previewCalls = previews;
    t.diagnostic("PC_JSON " + JSON.stringify(evidence));
    if (capture) {
      writeFileSync(capture + "/evidence.json", JSON.stringify(evidence, null, 2) + "\n");
      t.diagnostic("PC fixture captured in " + capture);
    }
  });
  assert.ok(["baseline", "creative", "integrated"].includes(scope), "unknown PC_FLOW_SCOPE");
  for (const flag of ["COLLECT_ENABLED", "MODEL_CALLS_ENABLED", "FEISHU_CONTENT_PUSH_ENABLED", "DINGTALK_CONTENT_PUSH_ENABLED", "INDEXNOW_SUBMIT_ENABLED", "BAIDU_PUSH_ENABLED"]) process.env[flag] = "false";
  process.env.PERSONAL_OWNER_TOKEN = owner;
  process.env.PERSONAL_OWNER_ORIGIN = process.env.SITE_URL = "http://127.0.0.1:0";
  evidence.webEntrySha256 = digest("apps/web/build/server/index.js");
  // Load the server only after the local origin and all provider switches are set.
  const { createMergedTestApp, FIXTURE_AT, visit } = await import("../apps/web/tests/web-server.ts");
  const hot = { computedAt: FIXTURE_AT, windowHours: 48, entries: [entry] };
  const { app } = await createMergedTestApp({ web: { apiTransport: async () => Response.json({ changelogVersion: "fixture" }) } });
  t.after(async () => { await app.close(); });
  app.get("/api/site/hot", async () => hot);
  app.get("/api/site/meta", async () => ({ changelogVersion: "fixture" }));
  app.post("/api/site/track", async (_req, reply) => reply.code(204).send());
  if (scope === "integrated") {
    const db = new URL(process.env.DATABASE_URL ?? "postgres://unset/unset");
    assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(db.hostname) && !db.search && new RegExp("_f" + process.pid + "_(test|ci)$").test(db.pathname),
      "Run using tests/databases.ts to give this test its own local database copy.");
    const { closeDb } = await import("@aihot/backend/db");
    t.after(closeDb);
    const { registerPersonalOwner } = await import("../modules/creative/api/owner.ts");
    const { registerPersonalSources } = await import("../modules/creative/api/sources.ts");
    registerPersonalOwner(app, { ephemeralTestPort: true });
    registerPersonalSources(app, async draft => {
      previews++;
      assert.equal(draft.kind, "rss");
      assert.equal(draft.config.feedUrl, feed);
      return { count: 1, items: [{ title: sample, url: "https://example.org/post", publishedAt: FIXTURE_AT, excerpt: "" }], ms: 1 };
    });
  }
  const origin = await app.listen({ host: "127.0.0.1", port: 0 });
  process.env.SITE_URL = origin;
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); });
  evidence.browser = browser.version();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "zh-CN", serviceWorkers: "block" });
  await context.route("**/*", route => {
    if (new URL(route.request().url()).origin === origin) return route.continue();
    evidence.blockedOffOrigin++;
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(6500);
  page.on("pageerror", () => { evidence.pageErrors++; });
  await creative(page, origin, visit);
  if (scope === "integrated") await sources(page, origin);
  assert.equal(evidence.pageErrors, 0);
  assert.equal(evidence.blockedOffOrigin, 0);
  evidence.result = scope === "integrated" ? "PASS" : "CONTROL_ONLY";
});
