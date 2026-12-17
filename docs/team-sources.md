# 四域观察：起始信源与复验

首批 [10 个入口](../industry/sources.json) 来自 9 家机构。AI 视频和企业 AI 看全球产品与技术实践，停车和充电优先看国内项目与政策。**最需要补的是自己需要关注的城市的停车数据**：重庆、武汉是地方样本，不能代表全国。没有合格消息时，宁可当日留空。

## 各看什么，哪些不能直接当结论

| 方向 | 来源与核对重点 | 容易误读的地方 |
| --- | --- | --- |
| AI 视频创作 | [Runway 开发者日志](https://docs.dev.runwayml.com/changelog/)看模型版本、接口、成本；[Google Labs](https://blog.google/innovation-and-ai/models-and-research/google-labs/)看 Flow 等创作流程 | 开放预览不等于全面可用。演示片不是同条件画质或成本对比。 |
| 停车 | [重庆市城市管理局](https://cgj.cq.gov.cn/zwxx_173/bmdt/csgldt/js/)看项目改造；[武汉市交通运输局](https://jtj.wuhan.gov.cn/jtzx/zwdt/)看[枢纽停车组织](https://jtj.wuhan.gov.cn/jtzx/zwdt/202611/t20261116_2880617.shtml) | 两个综合栏目都含大量非停车内容。区分规划、施工和投运；核验泊位周转率、进出场用时的统计周期。 |
| 充电 | [国家能源局](https://www.nea.gov.cn/xwfb/index.htm)看[充电设施统计](https://www.nea.gov.cn/20261120/b5c5d572988c4171982367855f9a1b26/c.html)；[国家发展改革委](https://www.ndrc.gov.cn/xxgk/zcfb/tz/)看[停车与充电政策](https://www.ndrc.gov.cn/xxgk/zcfb/tz/202610/t20261030_1408459.html) | 站、桩、枪、功率和充电量不能混算。核对适用地区、实施日和原始附件。 |
| 企业 AI | [Microsoft Copilot](https://www.microsoft.com/en-us/copilot/blog/)、[GitHub](https://blog.github.com/ai-and-ml/)、[Google Workspace](https://blog.google/products-and-platforms/products/workspace/)看流程变化、研发评测和权限治理 | 厂商宣称的收益要注明出处。核对上线范围、基线、人工复核与总成本；只签约、融资、发海报不作为落地。 |
| 跨领域 | [Hugging Face](https://huggingface.co/blog)看可复现模型、代码和部署条件 | 核对作者、原仓库和许可证。社区客座文章不等于平台背书，转载不算独立佐证。 |

## 首次切换

1. 新库用种子配置。旧库启动只补缺失 ID，**不会停掉旧源，也不会覆盖同名 ID**。先在后台核对 `rss-github-ai` 和 `rss-hugging-face` 的配置、所属机构与启停状态，再按需暂停旧示范源，保留历史。Google 两个入口共用同一个机构 ID。
2. 逐项按[信源预览](sources.md#先预览再创建)核对标题、日期和原文链接，并抽查详情。预览会访问外部网站，不能替代实际部署网络下的测试。全文展示和全文分发均关闭；这不等于后台分析不读取原文。远程访问请在入口限制站点、API、订阅和 MCP 的访问。
3. 确认重点城市、重点厂商、允许的抓取范围和模型预算，再启用对应任务。每类都留意漏选和误选，汇总 100–200 条真实正反例，按[精选评测](selection.md)校准，不用每类凑固定条数来调门槛。

## 列表验证记录

2026-12-17（北京时间）只读获取公开列表，在内存中交给仓库的 RSS、HTML、JSON 解析器和 `admitListing`。下表是**原始列表 → 列表过滤后**，不代表精选、入库、全文可用或线上采集成功。各次列表会变化。

| 条目 | 数量 | 复验时留意 |
| --- | ---: | --- |
| Runway、Google Labs | 97 → 97；20 → 20 | 同一日志的不同更新靠 URL 锚点区分，不能丢掉。 |
| 重庆、武汉 | 20 → 20；10 → 10 | 关注 HTML 结构变化。一次重庆详情请求超时；武汉该批标题无“停车”字样。 |
| 国家能源局 | 402 → 149 | 只收站内日期路径，排除 253 条外链；先检查列表页引用的 JSON 地址和 `datasource` 字段，再看相对路径改写。 |
| 国家发展改革委 | 25 → 25 | 应指向通知原文，不把同条下的解读链接重复计入。 |
| Microsoft、GitHub、Workspace | 10 → 10；10 → 5；20 → 20 | GitHub 使用总订阅中过滤后的 `AI & ML` 分类，空列表时先核对分类名。 |
| Hugging Face | 941 → 941 | 按发布时间排序，初次回填上限为 8，避免导入全部历史。 |

过滤后 1,297 条均有标题、可解析日期和 HTTPS 链接，各源内链接唯一。10 源配置的初次回填上限相加为 102 条，实际还受可用条目、去重和后续筛选影响。北京、深圳交通部门列表在本次环境无法稳定访问，未列入首批。
