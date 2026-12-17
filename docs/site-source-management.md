# 网站地址与信源管理

在运行环境的仓库根目录，用有权操作目标数据库的站点运维账号运行命令。它不是网页功能：这个站点没有上线管理员身份提供者，普通访问者无法添加、预览或启用信源。不需要新账号；使用部署已配置的数据库连接，先确认当前环境（测试或生产），不要在命令参数、提交或截图里贴凭据。

1. **登记为草稿。** 首选网站实际公布的 RSS/Atom 地址，不能只填主页。

   ~~~sh
   node --env-file-if-exists=.env scripts/manage-sources.ts add \
     --id issuer-news --name '机构动态' --kind rss \
     --url https://example.org/feed.xml --actor editorial-owner
   ~~~

   没有订阅源时，登记无需登录的文章列表页并提供匹配标题链接、日期的选择器和文章地址前缀。它不会猜测页面结构、遍历整站、绕过访问限制或调用付费阅读代理。

   ~~~sh
   node --env-file-if-exists=.env scripts/manage-sources.ts add \
     --id operator-news --name '运营技术公告' --kind web_list \
     --url https://example.org/news/ --article-prefix https://example.org/news/ \
     --item-selector '.article-card' --link-selector 'h2 a' --date-selector 'time' \
     --actor editorial-owner
   ~~~

   草稿从创建起就是暂停状态，不进入采集计划。相同采集方式和规范化地址重复登记时会指出已有信源。默认每两小时采集一次，只接收登记时近 14 天内或此后有明确发布时间的内容，首次导入最多 10 条，不开放原文全文展示或全文分发。可用 `--interval`（30–1440 分钟）及 `--published-after`（UTC 时间）调整。

2. **核对。** `list --q 运营 --state paused` 可筛选登记；`inspect --id operator-news` 返回地址（不显示查询参数）、状态、计数和操作所需版本。预览须显式同意发送请求，可能访问列表服务的正常公开跳转，但不会读取文章详情、写入候选或启动计划。预览为空、选出菜单、或者日期不对，就先不要启用。

   ~~~sh
   node --env-file-if-exists=.env scripts/manage-sources.ts preview --id operator-news --confirm-fetch
   ~~~

3. **启用或暂停。** 把刚通过 `inspect` 看到的 `version` 原样复制给 `--version`。系统拒绝基于旧版本的更改。

   ~~~sh
   node --env-file-if-exists=.env scripts/manage-sources.ts enable --id operator-news \
     --version '<inspect 返回的 version>' --actor editorial-owner --reason '已确认来源、日期和内容范围'
   ~~~

   `pause` 用法相同。状态变更留审计记录；启用使采集计划可处理信源，并不会打开站点总开关 `COLLECT_ENABLED`。若启用了采集、模型或其他系统能力，随后正常采集可能产生既有配置所规定的成本。暂停阻止新的计划采集，不撤销已发文章，也不是清除历史或取消已经开始的采集。更换来源地址时，可暂停旧记录并登记新地址，保留原有文章和审计归属。需要改动已有配置、使用复杂采集器或授权全文时，另走受控运维流程。

部署方仍需决定具体在哪个环境启用哪些来源、哪个运维账号负责核对与暂停，以及是否接入企业身份系统以提供网页管理后台。不要把本命令包成无鉴权的 HTTP 服务。
