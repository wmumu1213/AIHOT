# PC 个人版 · 合成功能验证

仅在仓库根目录、**空白本地测试库**和刚构建的 PC 网页上运行。先安装项目所需版本的 Chromium。脚本不读取 .env；不要提供生产凭据。源码变化后须重新构建网页。

~~~sh
npm run build -w @aihot/web
# DATABASE_URL 由测试环境提供，只能指向本机、名称以 _test 或 _ci 结尾的专用库
node --test-global-setup=tests/databases.ts --import ./tests/databases.ts --test scripts/pc-functional.ts
~~~

只使用临时浏览器上下文、回环服务、一次性随机访问码和由测试运行器创建的单独数据库副本。测试向本地 Fastify 注册真实的个人会话及信源路由，用合成事件替换热榜、注入两次 RSS 预览结果（关闭后重试），不访问真实订阅，不运行采集或付费模型。通过页面操作试验草稿、试做和确认采用，导出后重复导入、损坏导入均不得破坏本地素材。检查 1440 和 1366 宽度下的信源侧栏入口，点击进入，用原生 Tab 和 Enter 验证预览、关闭、启用、暂停以及保存灵感后的焦点。核对草稿、启用、暂停后的数据库状态，退出后列表应不可见。

- 全量默认输出 `PC_JSON` 诊断，检查命令退出码、`scope=integrated`、`result=PASS` 及检查项；只有十一项都运行才会到达该结果。可设 `PC_FIXTURE_CAPTURE=1` 在独立的 `.data/pc-functional-*` 保存预览页截图和 JSON；为避免混入非测试数据，截图时要求仅有一条合成订阅。
- 只验证旧版对照：`PC_FLOW_SCOPE=baseline node --test scripts/pc-functional.ts`；只验证新版创作：`PC_FLOW_SCOPE=creative node --test scripts/pc-functional.ts`。两者均不需要数据库，成功时仅标 `CONTROL_ONLY`，不覆盖信源。
- 这是合成功能测试，不是完整发布验收。它不证明实际 RSS 抓取、真实事件入榜、服务启动时的路由装配、创作数据库迁移、跨实例隔离或用户实际采用。另须对同一候选版本完成类型检查、后端和网页测试、冒烟、迁移恢复及独立验收。
