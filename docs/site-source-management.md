# 网站地址与信源管理

## 个人 PC：在站内管理 RSS / Atom

在各自独立运行的实例上，从左侧「内容」下直接进入「信源设置」（`/sources`），用本机访问码解锁。个人功能需启用本机所有者认证，服务须直接监听回环地址，不支持反向代理、多人共享或在公网开放管理。未解锁前，无法查看订阅清单或操作信源。

1. 填写网站公布的公开 HTTPS 订阅地址，不填首页、账号、口令、查询参数或片段。间隔默认 120 分钟，可设为 30–1440 分钟。**保存为暂停草稿**只登记，不访问网站。重复订阅会被拒绝。
2. 在对应行点击**预览**才会发起网络读取。只使用已有的公共网络保护，不抓文章详情，不写入文章。核对样本标题、网址、日期，非空才可**确认启用**。预览有效期 10 分钟，重启、再次预览或信源变更后需要重新确认。网络保护不完整时不能预览或启用。使用键盘时，预览后焦点移到结果标题，按 Tab 可进入确认或关闭按钮；关闭、启用或暂停后返回对应信源行。
3. **启用不等于开始采集。** 页面同时显示采集总开关和单个信源的状态。实际调度还需运行 worker，并启用 `COLLECT_ENABLED`。新订阅首采最多 10 条，默认只接受登记前 14 天起且有明确发布日期的内容，不开放全文展示或分发。**暂停**保留历史文章及审计记录。要换订阅地址，先暂停旧源，再登记新源。

这里只管理普通直连订阅；部分已有定制订阅仅显示状态。网页列表、复杂规则和授权全文不在本页配置。预览条数是符合时间范围的候选数，不是最终入库量。

## 运维命令：RSS 与网页列表

在运行环境的仓库根目录，用有权操作目标数据库的站点运维账号运行命令。请先确认当前环境（测试或生产），不要在命令参数、提交或截图里贴凭据。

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
