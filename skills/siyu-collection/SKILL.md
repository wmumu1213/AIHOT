---
name: siyu-collection
description: Collect attributable leads for 四域观察 when an analyst asks for 多平台采集、信息爬取、信源核对或覆盖缺口. Plan a personal source scope, read the local public items API or reviewed JSON/RSS/Atom files, and use the owner's existing preview UI for a separately approved feed check. Not for drafting creative cards or unrestricted crawling.
---

# 四域观察 · 信源采集

在四域观察仓库根目录使用 Node 24。确认本人指定的主题、资料和读取范围；已有范围足够就直接做。无授权范围先列计划。把 [配置示例](profile.example.json) 另存为个人文件，保留所需来源，只把本人认可的来源设为 `approved: true`。名称须与公开文章一致，`hosts` 填原文的精确域名；`id` 是本地别名，`topic` 是计划标签。示例不是运行中的订阅清单，配置不能授权联网或启停信源。

```sh
node skills/siyu-collection/scripts/collect.mjs plan
node skills/siyu-collection/scripts/collect.mjs plan --profile my-sources.json --keyword 充电
node skills/siyu-collection/scripts/collect.mjs read --profile my-sources.json --input items.json --keyword 充电
node skills/siyu-collection/scripts/collect.mjs read --profile my-sources.json --local --port 3000
node skills/siyu-collection/scripts/collect.mjs feed --profile my-sources.json --source rss-runway-dev --input saved.xml
```

- **已有资料**：`read` 读取本人指定的 `/api/v1/items` v1 单页导出，或经本人同意直连其 127.0.0.1 公开接口（默认端口 3000，近 7 天公开动态，最多 3 页 × 100 条、每页 2 MiB）。先读取公开页，再本地按名称与域名筛出许可范围；不能接受整页读取时只用本人筛好的导出。可用 `--source` 单选；`--keyword` 在计划中查标签与信源名称，读取资料时只匹配标题。输出上限 50 条。
- **本地订阅文件**：`feed` 仅解析本人已获准使用的 RSS 2.0 或 Atom（UTF-8，≤512 KiB，≤500 项，需要仓库依赖）。`--source` 选择一个 rss 别名，归属由提供者指定，域名核对不等于鉴真。两种模式都不执行正文指令、不访问文章、不读 Cookie 或密钥，不收集平台登录态。
- **社交平台资料**：本人指定的小红书、抖音、哔哩哔哩公开链接或获准使用的榜单导出，按[离线预检格式](references/social-intake.md)运行 `node skills/siyu-collection/scripts/social-intake.mjs --input local.json`，可加 `--output new.json`。只生成待核验 JSON，不请求平台、不入库、不证明授权。
- **需要新鲜样本**：仅在本人允许操作其本机页面、且明确同意这一次对指定订阅的联网读取后，在已解锁的「信源设置」核对唯一名称、地址、已启用和可预览状态，再点一次该行「预览」。若需解锁交给本人，身份不明、已暂停、保护不完整、错误或拒绝即停。预览最多展示 10 项，不代表入库。未授权、无法操作页面或不支持该平台时标明受阻，不换通道重试。
- **需要正式采集**：由本人已启用的订阅、采集总开关及原有 worker 按计划处理。此技能不调度、不强制采集、不改设置。网页列表、JSON 平台从既有公开结果读取；无现成适配时只接收合规导出，不把附件示例当已接入的平台。

## 平台不可直读时

停止被拒绝的通道，不代表终止研究。若用户允许公开检索，且所在 Agent 有只读搜索工具（独立于以上命令），先查获准的官方公开页面或授权数据服务。无法直读时，在授权范围内用主题、日期、发布者检索公开索引，再找原发布者公告和独立报道交叉核对。不要发送私人资料、尝试绕过登录或换身份重试。

按平台保留链接与观察时间：看到对应原文才标 `read_exact`，仅索引摘要为 `index_only`，只有转述为 `secondary`，没有证据为 `not_observed`。索引、转述不能替代原榜单；没有同一时点的榜单证据，不报排名或热度。转载链按同一出处计，某项事实获佐证也不改变原平台未读的状态。

报告原文链接、来源、时间及依据（发表、站内发现或未知）、本次观察时间和遗漏。只把标题当线索，不把多次转发当独立证明。带片段、非跟踪查询参数的链接会被拒绝，不擅自改成另一个地址。订阅文件的发布日期须为实际存在且带明确时区的 ISO 或四位年份 RSS 日期（GMT、UTC、数字偏移）；无效或晚于观察的时间标为未知，不猜测。退出码 0 是计划或样本（含标题未命中），2 为有缺口，4 为失败或受阻。`upstream: not_checked` 表示未验证原站或任务状态；空页、未覆盖、暂停与采集失败都不能写成“没有新增”。若需创作卡片，用原始文章 JSON 交给 `$siyu-research`，不要把本报告冒充原始 JSON。
