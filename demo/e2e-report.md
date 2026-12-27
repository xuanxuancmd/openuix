# E2E 验证报告 —— OpenUI 数据绑定与动态 REST 刷新闭环（t7）

- 执行脚本：`node demo/e2e.mjs`（仓库根目录；零第三方依赖）
- 执行时间：2026/12/27 12:51:32 · Node v22.20.0 · win32
- 验证对象：`demo/backend`（t3）+ `packages/lang-core` 契约模块（t4/t8）+ `demo/frontend`（t6）
- 结果：**72/72 断言通过**

## 执行的命令

```bash
pnpm --filter @openuidev/lang-core run build        # A/冒烟：构建源码版契约模块
node demo/backend/server.mjs                       # B/冒烟：外部工单 REST（主链路 TICK_MS=800 加速）
pnpm --dir demo/frontend dev                       # C/冒烟：前台（主链路 MOCK_LLM=1 TICKET_BACKEND=http://127.0.0.1:3999）
curl -X POST http://localhost:3000/api/chat -H 'Content-Type: application/json' \
  -d '{"messages":[{"role":"user","content":"做一个工单看板：按时间范围和状态筛选，展示工单总数、未处理数量、金额明细"}]}'
curl -X POST http://localhost:3000/api/publish ...  # D：固化（dsl + contractVersion=3 + projectionHash）
curl http://localhost:3000/api/published            # D：收藏列表
# E：契约适配器（compileContract + 注入 fetch）经计数代理（127.0.0.1:3998）命中 demo/backend
curl 'http://127.0.0.1:3999/api/v1/tickets?days=7&status=open'   # 后端直查对照
```

## 断言结果（72/72）

### A. 构建准备（pnpm --filter @openuidev/lang-core run build）
- [PASS] 3000/3999/3998 端口空闲（无残留进程）
- [PASS] demo/frontend 依赖已安装（node_modules/@openuidev/lang-core link 可用） — D:\MyCode\OpenSource\openui\demo\frontend\node_modules\@openuidev\lang-core\dist\index.mjs
- [PASS] pnpm --filter @openuidev/lang-core run build 退出码 0 — ℹ [ESM] 21 files, total: 1.01 MB | ✔ Build complete in 1370ms
### B. demo/backend（TICK_MS=800 加速演化）
- [PASS] demo/backend 启动监听 3999
- [PASS] GET / 服务自描述 200 — {"service":"ticket-system-demo","version":1,"description":"外部工单系统 REST demo（数据随时演化，用于演示 OpenUI 收藏页动态刷新）","endpoints":[{"
- [PASS] GET /api/v1/tickets: 顶层键严格 {list,meta}
- [PASS] GET /api/v1/tickets: meta.total === list.length — total=24 len=24
- [PASS] GET /api/v1/tickets: 工单键严格 {id,subject,created_at,amount,status} 且类型合法
- [PASS] GET /api/v1/tickets: list 按 created_at 倒序
- [PASS] GET /api/v1/tickets?days=7&status=open: 顶层键严格 {list,meta}
- [PASS] GET /api/v1/tickets?days=7&status=open: meta.total === list.length — total=4 len=4
- [PASS] GET /api/v1/tickets?days=7&status=open: 工单键严格 {id,subject,created_at,amount,status} 且类型合法
- [PASS] GET /api/v1/tickets?days=7&status=open: list 按 created_at 倒序
- [PASS] status 过滤真实生效：open 与 closed 不相交且并集 = 全量 — open=9 closed=15 all=24
- [PASS] open 视图全部 status=open
- [PASS] days 窗口嵌套：days=1 ⊆ days=7 ⊆ 全量 — d1=1 d7=5 all=24
- [PASS] 组合过滤 = days ∩ status 交集 — combo=4
- [PASS] days=0 → 400 invalid_parameter
- [PASS] status=OPEN（大小写敏感）→ 400 invalid_parameter
- [PASS] 时变性：两次调用 total 增长 — 4 → 8
- [PASS] 时变性：出现新工单 id（最新在前） — new=TCK-0028
- [PASS] 时变性：响应内容不同
### C. demo/frontend 启动（pnpm --dir demo/frontend dev，MOCK_LLM=1）
- [PASS] 前端 dev 就绪（/api/published 200，冷启动 .data 为空） — http://127.0.0.1:3000
- [PASS] GET / 200
- [PASS] 首页 SSR 包含 demo-shell 布局根
- [PASS] POST /api/chat 200（text/event-stream）
- [PASS] SSE 含 RUN_FINISHED 且无 RUN_ERROR
- [PASS] autoFixed 修复演示生效（summary：subject -> title） — ✅ 契约管线：剥离 2 条越权数据层 · autoFixed 修复 1 处（subject -> title） · 校验通过（1 轮）
- [PASS] summary 报告越权数据层剥离 2 条 — ✅ 契约管线：剥离 2 条越权数据层 · autoFixed 修复 1 处（subject -> title） · 校验通过（1 轮）
- [PASS] summary 校验通过（1 轮）
- [PASS] 契约管线报告：autoFixed 确定性修复 1 处
- [PASS] 契约管线报告：剥离 $days、data 两条越权语句
- [PASS] 契约管线报告：validateLang 通过（0 错误）
- [PASS] 契约管线报告：contractVersion 3 + refreshInterval 30s
- [PASS] 报告 projectionHash 与脚本独立计算一致 — report=4ec8387b script=4ec8387b
- [PASS] fullDsl 已产出且 root 为首行 — root = Stack([header, filters, kpiRow, tableCard], "column", "l")
- [PASS] fullDsl 注入契约数据层模板（$声明 + Query + 30s 轮询）
- [PASS] 错误字段已修复：fullDsl 不含 data.rows.subject（后端字段名）
- [PASS] fullDsl 含白名单字段引用 data.rows.title
- [PASS] lang-core validateLang(fullDsl) 通过（仅白名单字段，0 违规）
### D. 固化闸门（POST /api/publish）与收藏列表
- [PASS] POST /api/publish（正确指纹）→ 201 — status=201
- [PASS] 持久化 DSL 文本与提交值逐字一致
- [PASS] 保存 contractVersion=3 + projectionHash
- [PASS] 错误 contractVersion → 409（S12 版本闸门） — {"error":"契约版本不一致：收到 2，当前 3，请重新生成后再固化"}
- [PASS] 错误 projectionHash → 409（S12 指纹闸门） — {"error":"接口契约已变更（projectionHash deadbeef ≠ 4ec8387b），请重新生成后再固化"}
- [PASS] 非法字段路径 DSL → 422（S8 复检闸门） — {"error":"固化前复检未通过","errs":["非法字段路径: data.rows.hacker"]}
- [PASS] GET /api/published 收藏列表可获取且仅含本次固化记录 — items=1
### E. 收藏页数据路径（契约适配器 → 计数代理 → demo/backend）
- [PASS] 适配器返回投影形状 {rows,total} — rows,total
- [PASS] rows 非空 — rows=18
- [PASS] rows[].title/day/amount/status（x 侧字段，且 status=open 过滤生效） — {"title":"办公软件许可证过期","day":"2026-12-27T04:51:46.992Z","amount":3240.36,"status":"open"}
- [PASS] 投影结果零 y 侧字段（无 subject/created_at）
- [PASS] total === rows.length（投影一致性） — total=18 rows=18
- [PASS] 适配器真实命中 demo/backend（代理观测到请求） — /api/v1/tickets?days=7&status=open
- [PASS] 周期取数：两次取数数据变化（响应不同）
- [PASS] 周期取数：行数增长（后端时变） — 18 → 22
- [PASS] 周期取数：最新工单出现（max(day) 更晚）
- [PASS] 适配器两次取数均命中后端（代理计数 ≥2） — count=2
- [PASS] GET /published/[id] 200
- [PASS] 收藏页 SSR 含标题 + 「最后刷新」角标 + 「轮询 30s」 — htmlLen=27316 命中title=true/最后刷新=true/轮询30s=true
- [PASS] 收藏页 SSR 含 REST 基址徽标（TICKET_BACKEND 注入）
- [PASS] GET /published/不存在 → 404
### F. 全新启动冒烟（冷启动 + 健康检查 + 干净关闭）
- [PASS] 主链路进程已全部退出（3000/3999/3998 释放）
- [PASS] [README 步骤1] lang-core build 退出码 0
- [PASS] [README 步骤2] node demo/backend/server.mjs 冷启动监听 3999
- [PASS] [README 步骤3a] pnpm --dir demo/frontend install 退出码 0 — [WARN] The "pnpm" field in package.json is no longer read by pnpm. The following keys were ignored: "pnpm.onlyBuiltDependencies". See https://pnpm.io/settings for the new home of each setting.
- [PASS] [README 步骤3b] pnpm --dir demo/frontend dev 冷启动就绪（全量重编译） — http://127.0.0.1:3000
- [PASS] 冷启动零状态：收藏库为空（无残留状态依赖） — items=0
- [PASS] 前端健康检查：GET / 200
- [PASS] 后端健康检查：GET /api/v1/tickets 200 且形状合法
- [PASS] 后端健康检查：GET / 服务自描述 200
- [PASS] 冒烟后干净关闭（3000/3999 端口释放，无残留进程）
- [PASS] 无残留状态：.data 不存在（e2e 临时数据已清理）

## 关键输出片段

### /api/chat 契约管线报告（TOOL_CALL_RESULT，节选）

```text
🔧 契约管线报告 · MOCK_LLM 确定性生成
- 越权数据层剥离：2 条（$days、data） —— 数据层由契约模板注入
- autoFixed 确定性修复：1 处（subject -> title）
- 无法识别字段：无
- validateLang：通过（0 错误，共 1 轮生成）
- 固化指纹：contractVersion 3 · projectionHash 4ec8387b · refreshInterval 30s
```

### fullDsl（修复后 + 注入数据层，节选）

```text
root = Stack([header, filters, kpiRow, tableCard], "column", "l")
$days = "7"
$status = "open"
data = Query("list_tickets", {days: $days, status: $status}, {"rows":[],"total":0}, 30)
header = InlineHeader("工单看板", "tool list_tickets · 契约字段驱动")
dayOptions = [SelectItem("7", "近7天"), SelectItem("30", "近30天")]
statusOptions = [SelectItem("open", "未处理"), SelectItem("closed", "已关闭")]
filters = Stack([daysSelect, statusSelect], "row", "m")
daysSelect = Select("days", dayOptions, "时间范围", null, $days)
statusSelect = Select("status", statusOptions, "状态", null, $status)
kpiRow = Stack([totalCard, openCard, sumCard], "row", "m")
totalCard = Card([TextContent("工单总数", "small"), TextContent("" + data.total, "large-heavy")])
openCard = Card([TextContent("未处理数量", "small"), TextContent("" + @Count(@Filter(data.rows, "status", "==", "open")), "large-heavy")])
sumCard = Card([TextContent("金额合计", "small"), TextContent("" + @Sum(data.rows.amount), "large-heavy")])
```

### /api/publish 固化记录

```json
{"id":"961a880f-1249-4ebf-9020-9f33aa73bb70","title":"e2e 验证看板","dsl":"root = Stack([header, filters, kpiRow, tableCard], \"column\", \"l\")\n$days = \"7\"\n$status = \"open\"\ndata = Query(\"list_tickets\", {days: $days, status: $status}, {\"rows\":[],\"total\":0}, 30)\nheader = InlineHeader(\"工单看板\", \"tool list_tickets · 契约字段驱动\")\ndayOptions = [SelectItem(\"7\", \"近7天\"), SelectItem(\"30\", \"近30天\")]\nstatusOptions = [SelectItem(\"open\", \"未处理\"), SelectItem(\"closed\", \"已关闭\")]\nfilters = Stack([daysSelect, statusSelect], \"row\", \"m\")\ndaysSelect = Select(\"days\", dayOptions, \"时间范围\", null, $days)\nstatusSelect = Select(\"status\", statusOptions, \"状态\", null, $status)\nkpiRow = Stack([totalCard, openCard, sumCard], \"row\", \"m\")\ntotalCard = Card([TextContent(\"工单总数\", \"small\"), TextContent(\"\" + data.total, \"large-heavy\")])\nopenCard = Card([TextContent(\"未处理数量\", \"small\"), TextContent(\"\" + @Count(@Filter(data.rows, \"status\", \"==\", \"open\")), \"large-heavy\")])\nsumCard = Card([TextContent(\"金额合计\", \"small\"), TextContent(\"\" + @Sum(data.rows.amount), \"large-heavy\")])\ntableCard = Card([CardHeader(\"工单明细\", \"按契约字段投影渲染\"), ticketTable])\nticketTable = Table([titleCol, dayCol, amountCol, statusCol])\ntitleCol = Col(\"主题\", data.rows.title)\ndayCol = Col(\"创建时间\", data.rows.day)\namountCol = Col(\"金额\", data.rows.amount, \"number\")\nstatusCol = Col(\"状态\", statusTags)\nstatusTags = @Each(data.rows, \"t\", Tag(t.status, null, \"sm\", t.status == \"open\" ? \"success\" : \"danger\"))","contractVersion":3,"projectionHash":"4ec8387b","publishedAt":1798347106500}
```

### 适配器两次取数（经计数代理，投影后 x 侧形状）

```text
# 第一次: {"rows":[{"title":"办公软件许可证过期","day":"2026-12-27T04:51:46.992Z","amount":3240.36,"status":"open"},{"title":"工牌补办","day":"2026-12-27T04:51:46.190Z","amount":3463.37,"status":"open"},{"title":"工牌补办","day":"2026-12-27T04:51:45.379Z","amount":4783.2,"status":"open"},{"title":"显示器闪烁","day":"2026-12-27T04:
# 3.5s 后: {"rows":[{"title":"邮箱收不到外部邮件","day":"2026-12-27T04:51:51.035Z","amount":2831.73,"status":"open"},{"title":"VPN 连接频繁掉线","day":"2026-12-27T04:51:50.233Z","amount":411.33,"status":"open"},{"title":"显示器闪烁","day":"2026-12-27T04:51:49.425Z","amount":4245.99,"status":"open"},{"title":"工牌补办","day":"2026-12-
# 代理观测请求: /api/v1/tickets?days=7&status=open , /api/v1/tickets?days=7&status=open
# 后端时变: total 4 → 8；新工单 TCK-0028（subject=VPN 连接频繁掉线）
```

### 指纹一致性

- 脚本独立计算 projectionHash（FNV-1a over canonical projection）= `4ec8387b`
- /api/chat 契约管线报告内 projectionHash = `4ec8387b`
- /api/publish 接受并持久化的 projectionHash = `4ec8387b`

## 用户人工验证清单（队长据此启动服务并移交）

### 启动（两个终端，仓库根目录）

```bash
# 终端 1（后台工单 REST，数据每 5 秒演化）
pnpm --filter @openuidev/lang-core run build   # 已构建过可跳过
node demo/backend/server.mjs                   # → http://127.0.0.1:3999

# 终端 2（前台，默认 MOCK 生成，无需 API Key）
pnpm --dir demo/frontend install                # 首次
pnpm --dir demo/frontend dev                     # → http://localhost:3000
```

### 入口与后台接口示例

- 前台首页（对话 + 画布）：<http://localhost:3000>
- 后台接口（浏览器或 curl 直接访问，感受时变性）：

```bash
curl -s "http://127.0.0.1:3999/api/v1/tickets?days=7&status=open"
# 记下 meta.total；等待 6 秒再执行一次 → total 必然变大、出现新 TCK-xxxx 工单
```

### 逐项验收（按顺序操作）

| # | 验收点 | 操作步骤 | 预期现象 |
| --- | --- | --- | --- |
| 1 | 左约 1/3 对话 + 右画布布局 | 打开 <http://localhost:3000> | 左侧为对话区（AgentInterface，约 1/3 宽度），右侧为「画布 · 草稿静态预览」区（约 2/3）；初始画布显示「画布待生成」 |
| 2 | MOCK 生成对话 | 点击左侧快捷指令「工单看板」 | 助手流式回复：先出现「契约管线」时间线条目（✅ 契约管线：剥离 2 条越权数据层 · autoFixed 修复 1 处…），随后对话内直接渲染出看板组件（表格/KPI 为静态默认值） |
| 3 | autoFixed 修复提示 | 点击时间线条目上的「Behind the scenes」展开 | 完整报告可见：越权数据层剥离 2 条（$days、data）；autoFixed 确定性修复 1 处（subject -> title）；validateLang 通过（0 错误）；契约指纹 contractVersion 3 · projectionHash |
| 4 | 草稿画布（方案 B） | 回到右侧画布 | 画布以契约 fixture 样本数据静态渲染同一份看板（与对话内草稿一致；无网络请求） |
| 5 | 收藏固化 | 点击画布头部「★ 收藏固化」按钮 | 按钮短暂显示「固化中…」，画布下方「收藏（1）」列表出现新条目（标题为你的指令文本） |
| 6 | 收藏页动态数据 | 点击收藏条目进入 /published/[id] 大屏 | 页头徽标显示「● 最后刷新 hh:mm:ss」「轮询 30s」「REST http://localhost:3999」「契约 v3 · 4ec8387b」；表格数据为真实后端数据（行数与 curl 结果一致，含 TCK 编号工单主题） |
| 7 | 30s 周期刷新 | 停留在大屏约 35~65 秒，不要操作 | 「最后刷新」角标每 30 秒自动更新；表格行数随时间增长（后端每 5 秒新增工单），金额等字段也会变化（新工单估价核定、老工单关闭翻转状态） |
| 8 | 关闭验证 | Ctrl+C 关闭两个终端 | 两个服务退出，端口 3000/3999 释放，无残留进程 |

> 备注：若配置 OPENAI_API_KEY 并设 MOCK_LLM=0，则第 2 步走真实 LLM；其余验收点不变（README「环境变量」一节）。

## 浏览器自验补充（QA 真实浏览器复核，2026-12-27）

脚本全过（72/72，退出码 0）后，QA 按 README 标准命令重启两端服务，用真实浏览器逐项复核 UI 层验收点。
截图证据：`demo/e2e-artifacts/`（01 初始布局 / 02 生成+autoFixed+画布 / 03 收藏页首次取数 / 04 轮询后）。

| # | 验收点 | 观测结果（实测值） | 结论 |
| --- | --- | --- | --- |
| 1 | 左约 1/3 对话 + 右画布布局（1280×800 视口） | 左侧 `openui-agent-thread-chat-panel` 实测宽 **420px**（=32.8%≈1/3，AgentInterface 固定分栏），右侧画布 `demo-canvas-pane` 实测宽 **788px**（x 起点 492px） | ✅ |
| 2 | MOCK 生成对话 | 点击「工单看板」快捷指令 → 对话流出现时间线「✅ 契约管线：剥离 2 条越权数据层 · autoFixed 修复 1 处（subject -> title） · 校验通过（1 轮）」+ 「Used contract pipeline / Behind the scenes」可展开卡片；随后对话内渲染看板（KPI 显示 Query defaults 0/0/0，方案 A） | ✅ |
| 3 | autoFixed 修复提示 | 时间线常驻摘要含 `subject -> title`；画布头部显示「fixture provider（§10.2 方案 B）· 契约 v3 · 4ec8387b」 | ✅ |
| 4 | 草稿画布（方案 B） | 右侧画布以契约 fixture 静态渲染同一看板：工单总数 2 / 未处理 1 / 金额合计 3，表格两行样本 `title 1 / title 2`（status open/closed），无网络请求 | ✅ |
| 5 | 收藏固化 | 「★ 收藏固化」→「固化中…」→ 画布下方出现「收藏（1）」列表条目（标题=指令文本，含发布时间），按钮恢复可再点 | ✅ |
| 6 | 收藏页动态数据 | `/published/[id]` 大屏：徽标「● 最后刷新 12:54:58」「轮询 30s」「REST http://127.0.0.1:3999」「契约 v3 · 4ec8387b」「固化于 2026/12/27 12:54:37」；表格为**真实后端数据**（工单总数 26、未处理 26、金额合计 67588.43，首行 `报销单审批流程卡住 · 2026-12-27T04:54:56Z`，分页 1/3）——与 fixture（2）明显不同，证明走的是 live REST | ✅ |
| 7 | 30s 周期刷新 | 等待一个轮询周期后：角标 `12:54:58 → 12:55:58`（恰 30s）；工单总数 `26 → 35`；金额合计 `67588.43 → 87834.56`；表格首行变为 60 秒内新建的工单（`笔记本电池鼓包 · 04:55:56Z`） | ✅ |
| 8 | 控制台与残留 | 首页与收藏页 console **0 error 0 warning**；复核结束后两端服务干净关闭，3000/3999/3998 端口全部释放、0 个残留 node 进程、`.data` 临时记录已清理 | ✅ |

> 补充：收藏页 KPI「工单总数 26/35」与表格行 status 全为 open —— 证明 `$status` 绑定筛选真实传导到适配器请求（`?status=open`）；投影后表格仅含 x 侧字段（title/day/amount/status），后端 `subject/created_at` 仅存在于适配器内部翻译（y→x 单点）。

---

# E2E 验证报告 —— 轮次 2：双场景扩展（工单看板 + 企业营收 BI）

- 执行脚本：`node demo/e2e.mjs`（仓库根目录；零第三方依赖）
- 执行时间：2026/12/27 15:35:25 · Node v22.20.0 · win32
- 端口（env 覆盖，不传即默认 3000/3999/3998）：前台 3001 / 后台 4001 / 计数代理 4002
- 验证对象：`demo/backend`（工单 + 营收双端点）+ `packages/lang-core` 契约模块 + `demo/frontend`（双场景）
- 本章覆盖：既有工单场景断言全部保持通过；营收场景新增断言（生成仅白名单字段/autoFixed 修复、publish 固化、收藏页经适配器真实命中营收端点、两次取数数据变化）
- 结果：**125/125 断言通过**

## 执行的命令（本轮实际端口）

```bash
pnpm --filter @openuidev/lang-core run build        # A/冒烟：构建源码版契约模块
node demo/backend/server.mjs                       # B/冒烟：外部业务 REST（主链路 TICK_MS=800 加速）
pnpm --dir demo/frontend dev                       # C/冒烟：前台（主链路 MOCK_LLM=1 PORT=3001 TICKET_BACKEND=http://127.0.0.1:4001）
curl -X POST http://localhost:3001/api/chat -H 'Content-Type: application/json' \
  -d '{"messages":[{"role":"user","content":"做一个工单看板：…"}]}'
  # 营收场景：-d '{"scenario":"revenue","messages":[{"role":"user","content":"做一个企业营收 BI 大屏：…"}]}'
curl -X POST http://localhost:3001/api/publish ...  # D/D2：固化（dsl + contractVersion=3 + 各场景 projectionHash）
curl http://localhost:3001/api/published          # D/D2：收藏列表（含两场景记录）
# E/E2：契约适配器（compileContract + 注入 fetch）经计数代理（127.0.0.1:4002）命中 demo/backend
curl 'http://127.0.0.1:4001/api/v1/tickets?days=7&status=open'   # 工单后端直查对照
curl 'http://127.0.0.1:4001/api/v1/revenue?months=12&segment=all'  # 营收后端直查对照
```

## 断言结果（125/125）

### A. 构建准备（pnpm --filter @openuidev/lang-core run build）
- [PASS] 3001/4001/4002 端口空闲（无残留进程） — env 覆盖：E2E_FRONTEND_PORT=3001 E2E_BACKEND_PORT=4001 E2E_PROXY_PORT=4002
- [PASS] demo/frontend 依赖已安装（node_modules/@openuidev/lang-core link 可用） — D:\MyCode\OpenSource\openui\demo\frontend\node_modules\@openuidev\lang-core\dist\index.mjs
- [PASS] pnpm --filter @openuidev/lang-core run build 退出码 0 —   - rolldown-plugin-dts:generate (44%) | See https://rolldown.rs/options/checks#plugintimings for more details.
### B. demo/backend（TICK_MS=800 加速演化）
- [PASS] demo/backend 启动监听 4001
- [PASS] GET / 服务自描述 200 — {"service":"ticket-system-demo","version":1,"description":"外部业务系统 REST demo（工单 + 企业营收 BI，数据随时演化，用于演示 OpenUI 收藏页动态刷新）","e
- [PASS] GET /api/v1/tickets: 顶层键严格 {list,meta}
- [PASS] GET /api/v1/tickets: meta.total === list.length — total=24 len=24
- [PASS] GET /api/v1/tickets: 工单键严格 {id,subject,created_at,amount,status} 且类型合法
- [PASS] GET /api/v1/tickets: list 按 created_at 倒序
- [PASS] GET /api/v1/tickets?days=7&status=open: 顶层键严格 {list,meta}
- [PASS] GET /api/v1/tickets?days=7&status=open: meta.total === list.length — total=5 len=5
- [PASS] GET /api/v1/tickets?days=7&status=open: 工单键严格 {id,subject,created_at,amount,status} 且类型合法
- [PASS] GET /api/v1/tickets?days=7&status=open: list 按 created_at 倒序
- [PASS] status 过滤真实生效：open 与 closed 不相交且并集 = 全量 — open=14 closed=10 all=24
- [PASS] open 视图全部 status=open
- [PASS] days 窗口嵌套：days=1 ⊆ days=7 ⊆ 全量 — d1=1 d7=6 all=24
- [PASS] 组合过滤 = days ∩ status 交集 — combo=5
- [PASS] days=0 → 400 invalid_parameter
- [PASS] status=OPEN（大小写敏感）→ 400 invalid_parameter
- [PASS] GET /api/v1/revenue: 顶层键严格 {records,meta}
- [PASS] GET /api/v1/revenue: meta 严格 {total_rows,total_revenue,total_orders,arpu} 且 total_rows === records.length — total_rows=384 len=384
- [PASS] GET /api/v1/revenue: 记录键严格 {stat_month,biz_line,region_name,rev_amount,ord_cnt} 且类型合法
- [PASS] 营收无过滤: 网格完备（24 月 × 4 业务线 × 4 地区 = 384 行） — len=384
- [PASS] GET /api/v1/revenue?months=6&segment=saas: 顶层键严格 {records,meta}
- [PASS] GET /api/v1/revenue?months=6&segment=saas: meta 严格 {total_rows,total_revenue,total_orders,arpu} 且 total_rows === records.length — total_rows=24 len=24
- [PASS] GET /api/v1/revenue?months=6&segment=saas: 记录键严格 {stat_month,biz_line,region_name,rev_amount,ord_cnt} 且类型合法
- [PASS] 营收过滤: months=6&segment=saas → 6 月 × 4 地区 = 24 行且全部 saas — len=24
- [PASS] 营收 months=0 → 400 invalid_parameter
- [PASS] 营收 segment=SAAS（大小写敏感）→ 400 invalid_parameter
- [PASS] 时变性：两次调用 total 增长 — 5 → 9
- [PASS] 时变性：出现新工单 id（最新在前） — new=TCK-0028
- [PASS] 时变性：响应内容不同
- [PASS] 营收时变性：当月 total_revenue 增长（新订单推高） — 1041.25 → 1242.94
- [PASS] 营收时变性：两次调用响应不同
### C. demo/frontend 启动（pnpm --dir demo/frontend dev，MOCK_LLM=1，端口 3001）
- [PASS] 前端 dev 就绪（/api/published 200，冷启动 .data 为空） — http://127.0.0.1:3001
- [PASS] GET / 200
- [PASS] 首页 SSR 包含 demo-shell 布局根
- [PASS] 首页 SSR 含双场景入口（工单看板 / 企业营收 BI）
- [PASS] POST /api/chat 200（text/event-stream）
- [PASS] SSE 含 RUN_FINISHED 且无 RUN_ERROR
- [PASS] autoFixed 修复演示生效（summary：subject -> title） — ✅ 契约管线：剥离 2 条越权数据层 · autoFixed 修复 1 处（subject -> title） · 校验通过（1 轮）
- [PASS] summary 报告越权数据层剥离 2 条 — ✅ 契约管线：剥离 2 条越权数据层 · autoFixed 修复 1 处（subject -> title） · 校验通过（1 轮）
- [PASS] summary 校验通过（1 轮）
- [PASS] 契约管线报告：autoFixed 确定性修复 1 处
- [PASS] 契约管线报告：剥离 $days、data 两条越权语句
- [PASS] 契约管线报告：validateLang 通过（0 错误）
- [PASS] 契约管线报告：contractVersion 3 + refreshInterval 30s
- [PASS] 报告 projectionHash 与脚本独立计算一致 — report=4ec8387b script=4ec8387b
- [PASS] fullDsl 已产出且 root 为首行 — root = Stack([header, filters, kpiRow, tableCard], "column", "l")
- [PASS] fullDsl 注入契约数据层模板（$声明 + Query + 30s 轮询）
- [PASS] 错误字段已修复：fullDsl 不含 data.rows.subject（后端字段名）
- [PASS] fullDsl 含白名单字段引用 data.rows.title
- [PASS] lang-core validateLang(fullDsl) 通过（仅白名单字段，0 违规）
### C2. 营收场景生成（POST /api/chat scenario=revenue，同一 compileContract + 官方 generateSystemPrompt 管线）
- [PASS] POST /api/chat（scenario=revenue）200（text/event-stream）
- [PASS] 营收 SSE 含 RUN_FINISHED 且无 RUN_ERROR
- [PASS] 营收 autoFixed 修复演示生效（summary：rev_amount -> revenue） — ✅ 契约管线：剥离 3 条越权数据层 · autoFixed 修复 1 处（rev_amount -> revenue） · 校验通过（1 轮）
- [PASS] 营收 summary 报告越权数据层剥离 3 条 — ✅ 契约管线：剥离 3 条越权数据层 · autoFixed 修复 1 处（rev_amount -> revenue） · 校验通过（1 轮）
- [PASS] 营收 summary 校验通过（1 轮）
- [PASS] 营收契约管线报告：剥离 $months、$segment、datarevenue 三条越权语句
- [PASS] 营收契约管线报告：autoFixed 确定性修复 1 处（rev_amount -> revenue）
- [PASS] 营收契约管线报告：validateLang 通过（0 错误）
- [PASS] 营收契约管线报告：contractVersion 3 + refreshInterval 30s + tool list_revenue
- [PASS] 营收报告 projectionHash 与脚本独立计算一致 — report=3586fb5f script=3586fb5f
- [PASS] 营收 fullDsl 已产出且 root 为首行 — root = Stack([header, filters, kpiRow, lineCard, barPieRow, tableCard], "column", "l")
- [PASS] 营收 fullDsl 注入契约数据层模板（$声明 + Query + 30s 轮询，变量名唯一化 datarevenue）
- [PASS] 营收错误字段已修复：fullDsl 不含 datarevenue.rows.rev_amount（后端字段名）
- [PASS] 营收 fullDsl 含白名单字段引用 datarevenue.rows.revenue / datarevenue.totalOrders / datarevenue.arpu
- [PASS] 营收 fullDsl 多图表组件齐备：LineChart+Series / BarChart / PieChart+Slice / Table+Col / Select 联动 / Button+@Run
- [PASS] lang-core validateLang(营收 fullDsl) 通过（仅白名单字段，0 违规）
### D. 固化闸门（POST /api/publish）与收藏列表
- [PASS] POST /api/publish（正确指纹）→ 201 — status=201
- [PASS] 持久化 DSL 文本与提交值逐字一致
- [PASS] 保存 contractVersion=3 + projectionHash
- [PASS] 错误 contractVersion → 409（S12 版本闸门） — {"error":"契约版本不一致（工具 list_tickets）：收到 2，当前 3，请重新生成后再固化"}
- [PASS] 错误 projectionHash → 409（S12 指纹闸门） — {"error":"接口契约已变更（工具 list_tickets，projectionHash deadbeef ≠ 4ec8387b），请重新生成后再固化"}
- [PASS] 非法字段路径 DSL → 422（S8 复检闸门） — {"error":"固化前复检未通过","errs":["非法字段路径: data.rows.hacker"]}
- [PASS] GET /api/published 收藏列表可获取且仅含本次固化记录 — items=1
### D2. 营收固化闸门（按 DSL 工具名路由到 revenue 契约）
- [PASS] POST /api/publish（营收 DSL + 营收指纹）→ 201 — status=201
- [PASS] 营收持久化 DSL 文本与提交值逐字一致
- [PASS] 营收保存 contractVersion=3 + 营收 projectionHash
- [PASS] 营收 DSL 配工单指纹 → 409（S12 按 DSL 工具名路由到 revenue 契约后指纹不匹配） — {"error":"接口契约已变更（工具 list_revenue，projectionHash 4ec8387b ≠ 3586fb5f），请重新生成后再固化"}
- [PASS] GET /api/published 收藏列表含两场景记录（工单 + 营收，新纪录在前） — items=2
### E. 收藏页数据路径（契约适配器 → 计数代理 → demo/backend）
- [PASS] 适配器返回投影形状 {rows,total} — rows,total
- [PASS] rows 非空 — rows=48
- [PASS] rows[].title/day/amount/status（x 侧字段，且 status=open 过滤生效） — {"title":"工牌补办","day":"2026-12-27T07:36:13.103Z","amount":2121.97,"status":"open"}
- [PASS] 投影结果零 y 侧字段（无 subject/created_at）
- [PASS] total === rows.length（投影一致性） — total=48 rows=48
- [PASS] 适配器真实命中 demo/backend（代理观测到请求） — /api/v1/tickets?days=7&status=open
- [PASS] 周期取数：两次取数数据变化（响应不同）
- [PASS] 周期取数：行数增长（后端时变） — 48 → 52
- [PASS] 周期取数：最新工单出现（max(day) 更晚）
- [PASS] 适配器两次取数均命中后端（代理计数 ≥2） — count=2
- [PASS] GET /published/[id] 200
- [PASS] 收藏页 SSR 含标题 + 「最后刷新」角标 + 「轮询 30s」 — htmlLen=27443 命中title=true/最后刷新=true/轮询30s=true
- [PASS] 收藏页 SSR 含 REST 基址徽标（TICKET_BACKEND 注入）
- [PASS] GET /published/不存在 → 404
### E2. 营收收藏页数据路径（契约适配器 → 计数代理 → demo/backend /api/v1/revenue）
- [PASS] 营收适配器返回投影形状 {rows,totalRevenue,totalOrders,arpu} — rows,totalRevenue,totalOrders,arpu
- [PASS] 营收 rows 非空（12 月 × 4 业务线 × 4 地区 = 192 行） — rows=192
- [PASS] rows[].month/segment/region/revenue/orders（x 侧字段，网格完备） — {"month":"2026-01","segment":"cloud","region":"华东","revenue":141.06,"orders":8}
- [PASS] 营收投影结果零 y 侧字段（无 stat_month/biz_line/region_name/rev_amount/ord_cnt）
- [PASS] 营收投影一致性：totalRevenue === Σrevenue（±0.05） — meta=27819.81 Σ=27819.81000000001
- [PASS] 营收投影一致性：totalOrders === Σorders — meta=2882 Σ=2882
- [PASS] 营收 ARPU === totalRevenue×10000/totalOrders（±0.05） — arpu=96529.53
- [PASS] 营收适配器真实命中 demo/backend（代理观测到请求） — /api/v1/tickets?days=7&status=open | /api/v1/tickets?days=7&status=open | /api/v1/revenue?months=12&segment=all
- [PASS] 营收适配器过滤真实生效：months=6&segment=saas → 24 行且全部 saas — rows=24
- [PASS] 营收适配器过滤请求被代理观测（/api/v1/revenue?months=6&segment=saas）
- [PASS] 营收周期取数：两次取数数据变化（响应不同）
- [PASS] 营收周期取数：当月营收增长（新订单推高） — 27819.81 → 27960.08
- [PASS] 营收适配器两次取数均命中后端（代理计数 ≥2） — count=3
- [PASS] GET /published/[营收 id] 200
- [PASS] 营收收藏页 SSR 含标题 + 「最后刷新」角标 + 「轮询 30s」 — htmlLen=34537 命中title=true/最后刷新=true/轮询30s=true
- [PASS] 营收收藏页 SSR 含 REST 基址 + 「工具 list_revenue」路由徽标
- [PASS] 营收收藏页 SSR 实际渲染多图表组件树（趋势/业务线对比/地区占比卡片标题可见） — 命中 趋势=true/业务线=true/地区=true
### F. 全新启动冒烟（冷启动 + 健康检查 + 干净关闭）
- [PASS] 主链路进程已全部退出（3001/4001/4002 释放）
- [PASS] [README 步骤1] lang-core build 退出码 0
- [PASS] [README 步骤2] node demo/backend/server.mjs 冷启动监听 4001
- [PASS] [README 步骤3a] pnpm --dir demo/frontend install 退出码 0 — [WARN] The "pnpm" field in package.json is no longer read by pnpm. The following keys were ignored: "pnpm.onlyBuiltDependencies". See https://pnpm.io/settings for the new home of each setting.
- [PASS] [README 步骤3b] pnpm --dir demo/frontend dev 冷启动就绪（全量重编译） — http://127.0.0.1:3001
- [PASS] 冷启动零状态：收藏库为空（无残留状态依赖） — items=0
- [PASS] 前端健康检查：GET / 200
- [PASS] 后端健康检查：GET /api/v1/tickets 200 且形状合法
- [PASS] 后端健康检查：GET /api/v1/revenue 200 且形状合法（双场景端点共存）
- [PASS] 后端健康检查：GET / 服务自描述 200
- [PASS] 冒烟后干净关闭（3001/4001 端口释放，无残留进程）
- [PASS] 无残留状态：.data 不存在（e2e 临时数据已清理）
- [PASS] 无残留编译缓存：.next-e2e 不存在（默认 .next 未被触碰）

## 关键输出片段

### 工单场景 /api/chat 契约管线报告（节选）

```text
🔧 契约管线报告 · MOCK_LLM 确定性生成
- 越权数据层剥离：2 条（$days、data） —— 数据层由契约模板注入
- autoFixed 确定性修复：1 处（subject -> title）
- 无法识别字段：无
- validateLang：通过（0 错误，共 1 轮生成）
- 固化指纹：contractVersion 3 · projectionHash 4ec8387b · refreshInterval 30s · tool list_tickets
```

### 营收场景 /api/chat 契约管线报告（节选）

```text
🔧 契约管线报告 · MOCK_LLM 确定性生成
- 越权数据层剥离：3 条（$months、$segment、datarevenue） —— 数据层由契约模板注入
- autoFixed 确定性修复：1 处（rev_amount -> revenue）
- 无法识别字段：无
- validateLang：通过（0 错误，共 1 轮生成）
- 固化指纹：contractVersion 3 · projectionHash 3586fb5f · refreshInterval 30s · tool list_revenue
```

### 营收 fullDsl（修复后 + 注入数据层，节选）

```text
root = Stack([header, filters, kpiRow, lineCard, barPieRow, tableCard], "column", "l")
$months = "12"
$segment = "all"
datarevenue = Query("list_revenue", {months: $months, segment: $segment}, {"rows":[],"totalRevenue":0,"totalOrders":0,"arpu":0}, 30)
header = InlineHeader("企业营收图表", "tool list_revenue · 契约字段驱动")
monthOptions = [SelectItem("6", "近6个月"), SelectItem("12", "近12个月"), SelectItem("24", "近24个月")]
segmentOptions = [SelectItem("all", "全部业务线"), SelectItem("saas", "SaaS 订阅"), SelectItem("cloud", "云基础设施"), SelectItem("service", "专业服务"), SelectItem("hardware", "智能硬件")]
filters = Stack([monthsSelect, segmentSelect, refreshBtn], "row", "m")
monthsSelect = Select("months", monthOptions, "时间范围", null, $months)
segmentSelect = Select("segment", segmentOptions, "业务线", null, $segment)
refreshBtn = Button("立即刷新", Action([@Run(datarevenue)]), "secondary")
kpiRow = Stack([revenueCard, ordersCard, arpuCard, avgCard], "row", "m")
revenueCard = Card([TextContent("营收合计（万元）", "small"), TextContent("" + @Round(@Sum(datarevenue.rows.revenue), 1), "large-heavy")])
ordersCard = Card([TextContent("订单总量", "small"), TextContent("" + datarevenue.totalOrders, "large-heavy")])
arpuCard = Card([TextContent("客单价 ARPU（元）", "small"), TextContent("" + @Round(datarevenue.arpu, 2), "large-heavy")])
avgCard = Card([TextContent("行均营收（万元）", "small"), TextContent("" + @Round(@Avg(datarevenue.rows.revenue), 1), "large-heavy")])
lineCard = Card([CardHeader("月度营收趋势", "华东大区 · 首个业务线"), trendChart])
trendChart = LineChart(trendRows.month, [Series("营收（万元）", trendRows.revenue)], "natural", "月份", "营收（万元）")
```

### 固化记录（两场景）

```json
# 工单: {"id":"749dee1e-81d5-4194-be4e-4f2aa1d1b4e3","title":"e2e 验证看板","dsl":"root = Stack([header, filters, kpiRow, tableCard], \"column\", \"l\")\n$days = \"7\"\n$status = \"open\"\ndata = Query(\"list_tickets\", {days: $days, status: $status}, {\"rows\":[],\"total\":0}, 30)\nheader = InlineHeader(\"工单看板\", \"tool list_tickets · 契约字段驱动\")\ndayOptions = [SelectItem(\"7\", \"近7天\"), SelectItem(\"30\", \"近30天\")]\nstatusOptions = [SelectItem(\"open\", \"未处理\"), SelectItem(\"closed\", \"已关闭\")]\nfilters = Stack([daysSelect, statusSelect], \"row\", \"m\")\ndaysSelect = Select(\"days\", dayOptions, \"时间范围\", null, $days)\nstatusSelect = Select(\"status\", statusOptions, \"状态\", null, $status)\nkpiRow = Stack([totalCard, openCard, sumCard], \"row\", \"m\")\ntotalCard = Card([TextContent(\"工单总数\", \"small\"), TextContent(\"\" + data.total, \"large-heavy\")])\nopenCard = Card([TextContent(\"未处理数量\", \"small\"), TextContent(\"\" + @Count(@Filter(data.rows, \"status\", \"==\", \"open\")), \"large-heavy\")])\nsumCard = Card([TextContent(\"金额合计\", \"small\"), TextContent(\"\" + @Sum(data.rows.amount), \"large-heavy\")])\ntableCard = Card([CardHeader(\"工单明细\", \"按契约字段投影渲染\"), ticketTable])\nticketTable = Table([titleCol, dayCol, amountCol, statusCol])\ntitleCol = Col(\"主题\", data.rows.title)\ndayCol = Col(\"创建时间\", data.rows.day)\namountCol = Col(\"金额\", data.rows.amount, \"number\")\nstatusCol = Col(\"状态\", statusTags)\nstatusTags = @Each(data.rows, \"t\", Tag(t.status, null, \"sm\", t.status == \"open\" ? \"success\" : \"danger\"))","contractVersion":3,"projectionHash":"4ec8387b","publishedAt":1798356972319}
# 营收: {"id":"1031f476-fa0a-45cc-bd8a-dccca379d763","title":"e2e 营收 BI 看板","dsl":"root = Stack([header, filters, kpiRow, lineCard, barPieRow, tableCard], \"column\", \"l\")\n$months = \"12\"\n$segment = \"all\"\ndatarevenue = Query(\"list_revenue\", {months: $months, segment: $segment}, {\"rows\":[],\"totalRevenue\":0,\"totalOrders\":0,\"arpu\":0}, 30)\nheader = InlineHeader(\"企业营收图表\", \"tool list_revenue · 契约字段驱动\")\nmonthOptions = [SelectItem(\"6\", \"近6个月\"), SelectItem(\"12\", \"近12个月\"), SelectItem(\"24\", \"近24个月\")]\nsegmentOptions = [SelectItem(\"all\", \"全部业务线\"), SelectItem(\"saas\", \"SaaS 订阅\"), SelectItem(\"cloud\", \"云基础设施\"), SelectItem(\"service\", \"专业服务\"), SelectItem(\"hardware\", \"智能硬件\")]\nfilters = Stack([monthsSelect, segmentSelect, refreshBtn], \"row\", \"m\")\nmonthsSelect = Select(\"months\", monthOptions, \"时间范围\", null, $months)\nsegmentSelect = Select(\"segment\", segmentOptions, \"业务线\", null, $segment)\nrefreshBtn = Button(\"立即刷新\", Action([@Run(datarevenue)]), \"secondary\")\nkpiRow = Stack([revenueCard, ordersCard, arpuCard, avgCard], \"row\", \"m\")\nrevenueCard = Card([TextContent(\"营收合计（万元）\", \"small\"), TextContent(\"\" + @Round(@Sum(datarevenue.rows.revenue), 1), \"large-heavy\")])\nordersCard = Card([TextContent(\"订单总量\", \"small\"), TextContent(\"\" + datarevenue.totalOrders, \"large-heavy\")])\narpuCard = Card([TextContent(\"客单价 ARPU（元）\", \"small\"), TextContent(\"\" + @Round(datarevenue.arpu, 2), \"large-heavy\")])\navgCard = Card([TextContent(\"行均营收（万元）\", \"small\"), TextContent(\"\" + @Round(@Avg(datarevenue.rows.revenue), 1), \"large-heavy\")])\nlineCard = Card([CardHeader(\"月度营收趋势\", \"华东大区 · 首个业务线\"), trendChart])\ntrendChart = LineChart(trendRows.month, [Series(\"营收（万元）\", trendRows.revenue)], \"natural\", \"月份\", \"营收（万元）\")\ntrendRows = @Filter(@Filter(datarevenue.rows, \"segment\", \"==\", firstSegment), \"region\", \"==\", \"华东\")\nfirstSegment = @First(datarevenue.rows.segment)\nbarPieRow = Stack([barCard, pieCard], \"row\", \"m\")\nbarCard = Card([CardHeader(\"业务线对比\", \"最新月份 · 全区域合计\"), bizBar])\nbizBar = BarChart([\"SaaS 订阅\", \"云基础设施\", \"专业服务\", \"智能硬件\"], [Series(\"营收（万元）\", [saasRev, cloudRev, serviceRev, hardwareRev])], \"grouped\", \"业务线\", \"营收（万元）\")\nsaasRev = @Sum(@Filter(latestRows, \"segment\", \"==\", \"saas\").revenue)\ncloudRev = @Sum(@Filter(latestRows, \"segment\", \"==\", \"cloud\").revenue)\nserviceRev = @Sum(@Filter(latestRows, \"segment\", \"==\", \"service\").revenue)\nhardwareRev = @Sum(@Filter(latestRows, \"segment\", \"==\", \"hardware\").revenue)\nlatestRows = @Filter(datarevenue.rows, \"month\", \"==\", latestMonth)\nlatestMonth = @Last(datarevenue.rows.month)\npieCard = Card([CardHeader(\"地区占比\", \"最新月份 · 营收占比\"), regionPie])\nregionPie = PieChart(regionSlices, null, \"donut\")\nregionSlices = [Slice(\"华东\", @Sum(@Filter(latestRows, \"region\", \"==\", \"华东\").revenue)), Slice(\"华北\", @Sum(@Filter(latestRows, \"region\", \"==\", \"华北\").revenue)), Slice(\"华南\", @Sum(@Filter(latestRows, \"region\", \"==\", \"华南\").revenue)), Slice(\"西部\", @Sum(@Filter(latestRows, \"region\", \"==\", \"西部\").revenue))]\ntableCard = Card([CardHeader(\"月度明细\", \"按契约字段投影渲染\"), revenueTable])\nrevenueTable = Table([monthCol, segmentCol, regionCol, revenueCol, ordersCol])\nmonthCol = Col(\"月份\", datarevenue.rows.month)\nsegmentCol = Col(\"业务线\", datarevenue.rows.segment)\nregionCol = Col(\"地区\", datarevenue.rows.region)\nrevenueCol = Col(\"营收（万元）\", datarevenue.rows.revenue, \"number\")\nordersCol = Col(\"订单量\", datarevenue.rows.orders, \"number\")","contractVersion":3,"projectionHash":"3586fb5f","publishedAt":1798356973501}
```

### 适配器两次取数（经计数代理，投影后 x 侧形状）

```text
# 工单第一次: {"rows":[{"title":"工牌补办","day":"2026-12-27T07:36:13.103Z","amount":2121.97,"status":"open"},{"title":"打印机无法识别墨盒","day":"2026-12-27T07:36:12.290Z","amount":3921.07,"status":"open"},{"title":"视频会议杂音","day":"2026-12-27T07:36:11.477Z","amount":740.98,"status":"open"},{"title":"工牌补办","day":"2026-12-27T07
# 工单 3.5s 后: {"rows":[{"title":"打印机无法识别墨盒","day":"2026-12-27T07:36:17.162Z","amount":3863.14,"status":"open"},{"title":"视频会议杂音","day":"2026-12-27T07:36:16.354Z","amount":1992.33,"status":"open"},{"title":"工牌补办","day":"2026-12-27T07:36:15.542Z","amount":4057.88,"status":"open"},{"title":"差旅机票改签","day":"2026-12-27
# 营收第一次: {"rows":[{"month":"2026-01","segment":"cloud","region":"华东","revenue":141.06,"orders":8},{"month":"2026-01","segment":"cloud","region":"华北","revenue":287.19,"orders":14},{"month":"2026-01","segment":"cloud","region":"华南","revenue":275.25,"orders":14},{"month":"2026-01","segment":"cloud","region":"西部
# 营收 3.5s 后: {"rows":[{"month":"2026-01","segment":"cloud","region":"华东","revenue":141.06,"orders":8},{"month":"2026-01","segment":"cloud","region":"华北","revenue":287.19,"orders":14},{"month":"2026-01","segment":"cloud","region":"华南","revenue":275.25,"orders":14},{"month":"2026-01","segment":"cloud","region":"西部
# 代理观测请求: /api/v1/tickets?days=7&status=open , /api/v1/tickets?days=7&status=open
# 工单后端时变: total 5 → 9；新工单 TCK-0028（subject=键盘进水失灵）
# 营收后端时变: 当月 total_revenue 1041.25 → 1242.94；arpu 92968.75 → 97869.29
```

### 指纹一致性（两契约各自计算）

- 工单：脚本独立计算 projectionHash = `4ec8387b`；/api/chat 报告 = `4ec8387b`；/api/publish 持久化 = `4ec8387b`
- 营收：脚本独立计算 projectionHash = `3586fb5f`；/api/chat 报告 = `3586fb5f`；/api/publish 持久化 = `3586fb5f`

## 营收场景人工验证清单（新增，按顺序操作）

| # | 验收点 | 操作步骤 | 预期现象 |
| --- | --- | --- | --- |
| 1 | 场景入口 | 打开前台首页，看对话区顶部 | ThreadHeader 左侧有两个场景按钮「工单看板 / 企业营收 BI」，当前选中项高亮；starters 快捷指令随场景切换 |
| 2 | 营收生成 | 切到「企业营收 BI」，点快捷指令「企业营收 BI」 | 时间线显示「剥离 3 条越权数据层 · autoFixed 修复 1 处（rev_amount -> revenue）」；对话内渲染多图表看板（趋势线/业务线柱状/地区饼图/KPI/明细表，方案 A 为 defaults 静态值） |
| 3 | 草稿画布（方案 B） | 看右侧画布 | 画布以营收契约 fixture 静态渲染同一份 DSL（画布头显示 契约 v3 · 营收 projectionHash · list_revenue） |
| 4 | 收藏固化 | 点「★ 收藏固化」 | 收藏列表出现营收条目；与工单条目并存（按 DSL 工具名各自过闸门） |
| 5 | 营收大屏 | 打开营收收藏条目 /published/[id] | 徽标「● 最后刷新 hh:mm:ss」「轮询 30s」「REST 基址」「工具 list_revenue」「契约 v3 · 营收 hash」；表格为真实后端数据（月份/业务线/地区/营收/订单量五列） |
| 6 | 30s 周期刷新 | 停留约 35~65 秒 | 「最后刷新」角标每 30 秒更新；当月行营收/订单量随后端每 5 秒新订单增长，地区占比饼图微移，ARPU 随重算变化 |
| 7 | 筛选联动 | 在大屏切换「时间范围/业务线」下拉 | Query 参数随 $months/$segment 变化重查（行数变为 N 月 × 4 地区）；点「立即刷新」按钮立即重取（@Run 强制 invalidate） |

> 机制不变性备注：营收场景与工单场景共用同一条 compileContract → 官方 generateSystemPrompt → 生成闭环 → 固化闸门 → 适配器轮询管线；新增仅为一份契约 JSON + 场景入口路由。

---

# E2E 验证报告 —— 轮次 3：模拟数据自动识别扩展（契约自动发现 + inventory 示例场景）

- 执行脚本：`node demo/e2e.mjs`（仓库根目录；零第三方依赖）
- 执行时间：2026/12/27 16:30:34 · Node v22.20.0 · win32
- 端口（env 覆盖，不传即默认 3000/3999/3998）：前台 3002 / 后台 4003 / 计数代理 4004
- 验证对象：`demo/backend`（工单 + 营收双端点 + 通用 mock 端点）+ `packages/lang-core` 契约模块 + `demo/frontend`（契约自动发现多场景）
- 本章覆盖：既有工单/营收场景断言全部保持通过；营收场景断言（生成仅白名单字段/autoFixed 修复、publish 固化、收藏页经适配器真实命中营收端点、两次取数数据变化）
- 本章新增（G 组）：模拟数据自动识别 —— /api/scenarios 契约自动发现 inventory、场景切换器三场景 SSR、未知场景 400、inventory 通用看板生成（仅白名单字段且 validateLang 过）、固化、适配器命中 /api/v1/mock/list_inventory 真实数据、修改 mock JSON 后下一取数反映变化（热更新）
- 结果：**149/149 断言通过**

## 执行的命令（本轮实际端口）

```bash
pnpm --filter @openuidev/lang-core run build        # A/冒烟：构建源码版契约模块
node demo/backend/server.mjs                       # B/冒烟：外部业务 REST（主链路 TICK_MS=800 加速）
pnpm --dir demo/frontend dev                       # C/冒烟：前台（主链路 MOCK_LLM=1 PORT=3002 TICKET_BACKEND=http://127.0.0.1:4003）
curl -X POST http://localhost:3002/api/chat -H 'Content-Type: application/json' \
  -d '{"messages":[{"role":"user","content":"做一个工单看板：…"}]}'
  # 营收场景：-d '{"scenario":"revenue","messages":[{"role":"user","content":"做一个企业营收 BI 大屏：…"}]}'
curl -X POST http://localhost:3002/api/publish ...  # D/D2：固化（dsl + contractVersion=3 + 各场景 projectionHash）
curl http://localhost:3002/api/published          # D/D2：收藏列表（含两场景记录）
curl http://localhost:3002/api/scenarios         # G：契约自动发现（tickets/revenue/inventory…）
# E/E2：契约适配器（compileContract + 注入 fetch）经计数代理（127.0.0.1:4004）命中 demo/backend
curl 'http://127.0.0.1:4003/api/v1/tickets?days=7&status=open'   # 工单后端直查对照
curl 'http://127.0.0.1:4003/api/v1/revenue?months=12&segment=all'  # 营收后端直查对照
curl 'http://127.0.0.1:4003/api/v1/mock/list_inventory'  # G：通用 mock 端点（读 mock-data/list_inventory.json）
```

## 断言结果（149/149）

### A. 构建准备（pnpm --filter @openuidev/lang-core run build）
- [PASS] 3002/4003/4004 端口空闲（无残留进程） — env 覆盖：E2E_FRONTEND_PORT=3002 E2E_BACKEND_PORT=4003 E2E_PROXY_PORT=4004
- [PASS] demo/frontend 依赖已安装（node_modules/@openuidev/lang-core link 可用） — D:\MyCode\OpenSource\openuix\demo\frontend\node_modules\@openuidev\lang-core\dist\index.mjs
- [PASS] pnpm --filter @openuidev/lang-core run build 退出码 0 — ℹ [ESM] 21 files, total: 1.04 MB | ✔ Build complete in 1563ms
### B. demo/backend（TICK_MS=800 加速演化）
- [PASS] demo/backend 启动监听 4003
- [PASS] GET / 服务自描述 200 — {"service":"ticket-system-demo","version":1,"description":"外部业务系统 REST demo（工单 + 企业营收 BI，数据随时演化，用于演示 OpenUI 收藏页动态刷新）","e
- [PASS] GET /api/v1/tickets: 顶层键严格 {list,meta}
- [PASS] GET /api/v1/tickets: meta.total === list.length — total=24 len=24
- [PASS] GET /api/v1/tickets: 工单键严格 {id,subject,created_at,amount,status} 且类型合法
- [PASS] GET /api/v1/tickets: list 按 created_at 倒序
- [PASS] GET /api/v1/tickets?days=7&status=open: 顶层键严格 {list,meta}
- [PASS] GET /api/v1/tickets?days=7&status=open: meta.total === list.length — total=5 len=5
- [PASS] GET /api/v1/tickets?days=7&status=open: 工单键严格 {id,subject,created_at,amount,status} 且类型合法
- [PASS] GET /api/v1/tickets?days=7&status=open: list 按 created_at 倒序
- [PASS] status 过滤真实生效：open 与 closed 不相交且并集 = 全量 — open=9 closed=15 all=24
- [PASS] open 视图全部 status=open
- [PASS] days 窗口嵌套：days=1 ⊆ days=7 ⊆ 全量 — d1=1 d7=6 all=24
- [PASS] 组合过滤 = days ∩ status 交集 — combo=5
- [PASS] days=0 → 400 invalid_parameter
- [PASS] status=OPEN（大小写敏感）→ 400 invalid_parameter
- [PASS] GET /api/v1/revenue: 顶层键严格 {records,meta}
- [PASS] GET /api/v1/revenue: meta 严格 {total_rows,total_revenue,total_orders,arpu} 且 total_rows === records.length — total_rows=384 len=384
- [PASS] GET /api/v1/revenue: 记录键严格 {stat_month,biz_line,region_name,rev_amount,ord_cnt} 且类型合法
- [PASS] 营收无过滤: 网格完备（24 月 × 4 业务线 × 4 地区 = 384 行） — len=384
- [PASS] GET /api/v1/revenue?months=6&segment=saas: 顶层键严格 {records,meta}
- [PASS] GET /api/v1/revenue?months=6&segment=saas: meta 严格 {total_rows,total_revenue,total_orders,arpu} 且 total_rows === records.length — total_rows=24 len=24
- [PASS] GET /api/v1/revenue?months=6&segment=saas: 记录键严格 {stat_month,biz_line,region_name,rev_amount,ord_cnt} 且类型合法
- [PASS] 营收过滤: months=6&segment=saas → 6 月 × 4 地区 = 24 行且全部 saas — len=24
- [PASS] 营收 months=0 → 400 invalid_parameter
- [PASS] 营收 segment=SAAS（大小写敏感）→ 400 invalid_parameter
- [PASS] 时变性：两次调用 total 增长 — 5 → 9
- [PASS] 时变性：出现新工单 id（最新在前） — new=TCK-0028
- [PASS] 时变性：响应内容不同
- [PASS] 营收时变性：当月 total_revenue 增长（新订单推高） — 1028.29 → 1217.87
- [PASS] 营收时变性：两次调用响应不同
### C. demo/frontend 启动（pnpm --dir demo/frontend dev，MOCK_LLM=1，端口 3002）
- [PASS] 前端 dev 就绪（/api/published 200，冷启动 .data 为空） — http://127.0.0.1:3002
- [PASS] GET / 200
- [PASS] 首页 SSR 包含 demo-shell 布局根
- [PASS] 首页 SSR 含双场景入口（工单看板 / 企业营收 BI）
- [PASS] POST /api/chat 200（text/event-stream）
- [PASS] SSE 含 RUN_FINISHED 且无 RUN_ERROR
- [PASS] autoFixed 修复演示生效（summary：subject -> title） — ✅ 契约管线：剥离 2 条越权数据层 · autoFixed 修复 1 处（subject -> title） · 校验通过（1 轮）
- [PASS] summary 报告越权数据层剥离 2 条 — ✅ 契约管线：剥离 2 条越权数据层 · autoFixed 修复 1 处（subject -> title） · 校验通过（1 轮）
- [PASS] summary 校验通过（1 轮）
- [PASS] 契约管线报告：autoFixed 确定性修复 1 处
- [PASS] 契约管线报告：剥离 $days、data 两条越权语句
- [PASS] 契约管线报告：validateLang 通过（0 错误）
- [PASS] 契约管线报告：contractVersion 3 + refreshInterval 30s
- [PASS] 报告 projectionHash 与脚本独立计算一致 — report=4ec8387b script=4ec8387b
- [PASS] fullDsl 已产出且 root 为首行 — root = Stack([header, filters, kpiRow, tableCard], "column", "l")
- [PASS] fullDsl 注入契约数据层模板（$声明 + Query + 30s 轮询）
- [PASS] 错误字段已修复：fullDsl 不含 data.rows.subject（后端字段名）
- [PASS] fullDsl 含白名单字段引用 data.rows.title
- [PASS] lang-core validateLang(fullDsl) 通过（仅白名单字段，0 违规）
### C2. 营收场景生成（POST /api/chat scenario=revenue，同一 compileContract + 官方 generateSystemPrompt 管线）
- [PASS] POST /api/chat（scenario=revenue）200（text/event-stream）
- [PASS] 营收 SSE 含 RUN_FINISHED 且无 RUN_ERROR
- [PASS] 营收 autoFixed 修复演示生效（summary：rev_amount -> revenue） — ✅ 契约管线：剥离 3 条越权数据层 · autoFixed 修复 1 处（rev_amount -> revenue） · 校验通过（1 轮）
- [PASS] 营收 summary 报告越权数据层剥离 3 条 — ✅ 契约管线：剥离 3 条越权数据层 · autoFixed 修复 1 处（rev_amount -> revenue） · 校验通过（1 轮）
- [PASS] 营收 summary 校验通过（1 轮）
- [PASS] 营收契约管线报告：剥离 $months、$segment、datarevenue 三条越权语句
- [PASS] 营收契约管线报告：autoFixed 确定性修复 1 处（rev_amount -> revenue）
- [PASS] 营收契约管线报告：validateLang 通过（0 错误）
- [PASS] 营收契约管线报告：contractVersion 3 + refreshInterval 30s + tool list_revenue
- [PASS] 营收报告 projectionHash 与脚本独立计算一致 — report=3586fb5f script=3586fb5f
- [PASS] 营收 fullDsl 已产出且 root 为首行 — root = Stack([header, filters, kpiRow, lineCard, barPieRow, tableCard], "column", "l")
- [PASS] 营收 fullDsl 注入契约数据层模板（$声明 + Query + 30s 轮询，变量名唯一化 datarevenue）
- [PASS] 营收错误字段已修复：fullDsl 不含 datarevenue.rows.rev_amount（后端字段名）
- [PASS] 营收 fullDsl 含白名单字段引用 datarevenue.rows.revenue / datarevenue.totalOrders / datarevenue.arpu
- [PASS] 营收 fullDsl 多图表组件齐备：LineChart+Series / BarChart / PieChart+Slice / Table+Col / Select 联动 / Button+@Run
- [PASS] lang-core validateLang(营收 fullDsl) 通过（仅白名单字段，0 违规）
### D. 固化闸门（POST /api/publish）与收藏列表
- [PASS] POST /api/publish（正确指纹）→ 201 — status=201
- [PASS] 持久化 DSL 文本与提交值逐字一致
- [PASS] 保存 contractVersion=3 + projectionHash
- [PASS] 错误 contractVersion → 409（S12 版本闸门） — {"error":"契约版本不一致（工具 list_tickets）：收到 2，当前 3，请重新生成后再固化"}
- [PASS] 错误 projectionHash → 409（S12 指纹闸门） — {"error":"接口契约已变更（工具 list_tickets，projectionHash deadbeef ≠ 4ec8387b），请重新生成后再固化"}
- [PASS] 非法字段路径 DSL → 422（S8 复检闸门） — {"error":"固化前复检未通过","errs":["非法字段路径: data.rows.hacker"]}
- [PASS] GET /api/published 收藏列表可获取且仅含本次固化记录 — items=1
### D2. 营收固化闸门（按 DSL 工具名路由到 revenue 契约）
- [PASS] POST /api/publish（营收 DSL + 营收指纹）→ 201 — status=201
- [PASS] 营收持久化 DSL 文本与提交值逐字一致
- [PASS] 营收保存 contractVersion=3 + 营收 projectionHash
- [PASS] 营收 DSL 配工单指纹 → 409（S12 按 DSL 工具名路由到 revenue 契约后指纹不匹配） — {"error":"接口契约已变更（工具 list_revenue，projectionHash 4ec8387b ≠ 3586fb5f），请重新生成后再固化"}
- [PASS] GET /api/published 收藏列表含两场景记录（工单 + 营收，新纪录在前） — items=2
### E. 收藏页数据路径（契约适配器 → 计数代理 → demo/backend）
- [PASS] 适配器返回投影形状 {rows,total} — rows,total
- [PASS] rows 非空 — rows=37
- [PASS] rows[].title/day/amount/status（x 侧字段，且 status=open 过滤生效） — {"title":"VPN 连接频繁掉线","day":"2026-12-27T08:31:11.303Z","amount":4816.6,"status":"open"}
- [PASS] 投影结果零 y 侧字段（无 subject/created_at）
- [PASS] total === rows.length（投影一致性） — total=37 rows=37
- [PASS] 适配器真实命中 demo/backend（代理观测到请求） — /api/v1/tickets?days=7&status=open
- [PASS] 周期取数：两次取数数据变化（响应不同）
- [PASS] 周期取数：行数增长（后端时变） — 37 → 39
- [PASS] 周期取数：最新工单出现（max(day) 更晚）
- [PASS] 适配器两次取数均命中后端（代理计数 ≥2） — count=2
- [PASS] GET /published/[id] 200
- [PASS] 收藏页 SSR 含标题 + 「最后刷新」角标 + 「轮询 30s」 — htmlLen=33029 命中title=true/最后刷新=true/轮询30s=true
- [PASS] 收藏页 SSR 含 REST 基址徽标（TICKET_BACKEND 注入）
- [PASS] GET /published/不存在 → 404
### E2. 营收收藏页数据路径（契约适配器 → 计数代理 → demo/backend /api/v1/revenue）
- [PASS] 营收适配器返回投影形状 {rows,totalRevenue,totalOrders,arpu} — rows,totalRevenue,totalOrders,arpu
- [PASS] 营收 rows 非空（12 月 × 4 业务线 × 4 地区 = 192 行） — rows=192
- [PASS] rows[].month/segment/region/revenue/orders（x 侧字段，网格完备） — {"month":"2026-01","segment":"cloud","region":"华东","revenue":270.06,"orders":14}
- [PASS] 营收投影结果零 y 侧字段（无 stat_month/biz_line/region_name/rev_amount/ord_cnt）
- [PASS] 营收投影一致性：totalRevenue === Σrevenue（±0.05） — meta=27123.71 Σ=27123.71
- [PASS] 营收投影一致性：totalOrders === Σorders — meta=2889 Σ=2889
- [PASS] 营收 ARPU === totalRevenue×10000/totalOrders（±0.05） — arpu=93886.15
- [PASS] 营收适配器真实命中 demo/backend（代理观测到请求） — /api/v1/tickets?days=7&status=open | /api/v1/tickets?days=7&status=open | /api/v1/revenue?months=12&segment=all
- [PASS] 营收适配器过滤真实生效：months=6&segment=saas → 24 行且全部 saas — rows=24
- [PASS] 营收适配器过滤请求被代理观测（/api/v1/revenue?months=6&segment=saas）
- [PASS] 营收周期取数：两次取数数据变化（响应不同）
- [PASS] 营收周期取数：当月营收增长（新订单推高） — 27123.71 → 27228.44
- [PASS] 营收适配器两次取数均命中后端（代理计数 ≥2） — count=3
- [PASS] GET /published/[营收 id] 200
- [PASS] 营收收藏页 SSR 含标题 + 「最后刷新」角标 + 「轮询 30s」 — htmlLen=40123 命中title=true/最后刷新=true/轮询30s=true
- [PASS] 营收收藏页 SSR 含 REST 基址 + 「工具 list_revenue」路由徽标
- [PASS] 营收收藏页 SSR 实际渲染多图表组件树（趋势/业务线对比/地区占比卡片标题可见） — 命中 趋势=true/业务线=true/地区=true
### G. 模拟数据自动识别（/api/scenarios 发现 + inventory 生成/固化/取数/热更新）
- [PASS] GET /api/scenarios 200 且返回场景数组 — status=200
- [PASS] /api/scenarios 发现三场景（tickets/revenue/inventory） — tickets,revenue,inventory
- [PASS] inventory 场景信息一致（tool list_inventory · builtIn · 轮询 30s · 契约 v1 + projectionHash 同源） — {"id":"inventory","title":"库存看板","tool":"list_inventory","description":"契约工具 list_inventory · GET /api/v1/mock/list_inventory · 轮询 30s","builtIn":true,"refreshI
- [PASS] 首页 SSR 场景切换器含三场景入口（工单看板 / 企业营收 BI / 库存看板）
- [PASS] POST /api/chat 未知场景 → 400（按发现列表校验） — status=400
- [PASS] POST /api/chat（scenario=inventory）200（text/event-stream）
- [PASS] inventory SSE 含 RUN_FINISHED 且无 RUN_ERROR
- [PASS] inventory summary 报告越权数据层剥离 2 条（$warehouse、datainventory） — ✅ 契约管线：剥离 2 条越权数据层 · autoFixed 修复 0 处 · 校验通过（1 轮）
- [PASS] inventory summary 校验通过（1 轮） — ✅ 契约管线：剥离 2 条越权数据层 · autoFixed 修复 0 处 · 校验通过（1 轮）
- [PASS] inventory fullDsl 已产出且 root 为首行 — root = Stack([datainventoryHeader, datainventoryFilters, datainventoryKpiRow, datainventoryTrendCard, datainventoryTableCard], "column", "l")
- [PASS] inventory fullDsl 注入契约数据层模板（$warehouse + Query + 30s 轮询）
- [PASS] inventory 仅白名单字段：fullDsl 不含 y 侧字段名（sku_id/item_name/stock_qty/warehouse_loc/updated_at）
- [PASS] inventory 通用看板组件齐备（Table+Col / LineChart+Series / KPI 卡 / Select+FormControl / Button+@Run / @Sum）
- [PASS] lang-core validateLang(inventory fullDsl) 通过（仅白名单字段，0 违规）
- [PASS] POST /api/publish（inventory DSL + inventory 指纹）→ 201 — status=201
- [PASS] inventory 持久化 DSL 文本与提交值逐字一致
- [PASS] inventory 适配器返回投影形状 {rows,totalSkus,lowStock} — rows,totalSkus,lowStock
- [PASS] inventory rows 来自 mock JSON（14 行且 x 侧字段 sku/name/stock/warehouse/day） — rows=14
- [PASS] inventory 标量与 mock JSON 一致（totalSkus=14 且 lowStock 为整数） — totalSkus=14 lowStock=5
- [PASS] inventory 适配器真实命中 /api/v1/mock/list_inventory（代理观测） — /api/v1/tickets?days=7&status=open | /api/v1/tickets?days=7&status=open | /api/v1/revenue?months=12&segment=all | /api/v1/revenue?months=6&segment=saas | /api/v1/revenue?months=12&segment=all | /api/v1/mock/list_inventory?warehouse=all
- [PASS] mock JSON 修改后下一取数反映变化（首行 stock +123 且 lowStock=99，无需重启） — stock=209 lowStock=99
- [PASS] GET /published/[inventory id] 200
- [PASS] inventory 收藏页 SSR 含「工具 list_inventory」路由徽标 +「轮询 30s」+ 标题
- [PASS] inventory 收藏页 SSR 实际渲染通用看板组件树（KPI 卡标题 + 明细卡片标题可见）
### F. 全新启动冒烟（冷启动 + 健康检查 + 干净关闭）
- [PASS] 主链路进程已全部退出（3002/4003/4004 释放）
- [PASS] [README 步骤1] lang-core build 退出码 0
- [PASS] [README 步骤2] node demo/backend/server.mjs 冷启动监听 4003
- [PASS] [README 步骤3a] pnpm --dir demo/frontend install 退出码 0 — [WARN] The "pnpm" field in package.json is no longer read by pnpm. The following keys were ignored: "pnpm.onlyBuiltDependencies". See https://pnpm.io/settings for the new home of each setting.
- [PASS] [README 步骤3b] pnpm --dir demo/frontend dev 冷启动就绪（全量重编译） — http://127.0.0.1:3002
- [PASS] 冷启动零状态：收藏库为空（无残留状态依赖） — items=0
- [PASS] 前端健康检查：GET / 200
- [PASS] 后端健康检查：GET /api/v1/tickets 200 且形状合法
- [PASS] 后端健康检查：GET /api/v1/revenue 200 且形状合法（双场景端点共存）
- [PASS] 后端健康检查：GET / 服务自描述 200
- [PASS] 冒烟后干净关闭（3002/4003 端口释放，无残留进程）
- [PASS] 无残留状态：.data 不存在（e2e 临时数据已清理）
- [PASS] 无残留编译缓存：.next-e2e 不存在（默认 .next 未被触碰）

## 关键输出片段

### 工单场景 /api/chat 契约管线报告（节选）

```text
🔧 契约管线报告 · MOCK_LLM 确定性生成
- 越权数据层剥离：2 条（$days、data） —— 数据层由契约模板注入
- autoFixed 确定性修复：1 处（subject -> title）
- 无法识别字段：无
- validateLang：通过（0 错误，共 1 轮生成）
- 固化指纹：contractVersion 3 · projectionHash 4ec8387b · refreshInterval 30s · tool list_tickets
```

### 营收场景 /api/chat 契约管线报告（节选）

```text
🔧 契约管线报告 · MOCK_LLM 确定性生成
- 越权数据层剥离：3 条（$months、$segment、datarevenue） —— 数据层由契约模板注入
- autoFixed 确定性修复：1 处（rev_amount -> revenue）
- 无法识别字段：无
- validateLang：通过（0 错误，共 1 轮生成）
- 固化指纹：contractVersion 3 · projectionHash 3586fb5f · refreshInterval 30s · tool list_revenue
```

### 营收 fullDsl（修复后 + 注入数据层，节选）

```text
root = Stack([header, filters, kpiRow, lineCard, barPieRow, tableCard], "column", "l")
$months = "12"
$segment = "all"
datarevenue = Query("list_revenue", {months: $months, segment: $segment}, {"rows":[],"totalRevenue":0,"totalOrders":0,"arpu":0}, 30)
header = InlineHeader("企业营收图表", "tool list_revenue · 契约字段驱动")
monthOptions = [SelectItem("6", "近6个月"), SelectItem("12", "近12个月"), SelectItem("24", "近24个月")]
segmentOptions = [SelectItem("all", "全部业务线"), SelectItem("saas", "SaaS 订阅"), SelectItem("cloud", "云基础设施"), SelectItem("service", "专业服务"), SelectItem("hardware", "智能硬件")]
filters = Stack([monthsSelect, segmentSelect, refreshBtn], "row", "m")
monthsSelect = Select("months", monthOptions, "时间范围", null, $months)
segmentSelect = Select("segment", segmentOptions, "业务线", null, $segment)
refreshBtn = Button("立即刷新", Action([@Run(datarevenue)]), "secondary")
kpiRow = Stack([revenueCard, ordersCard, arpuCard, avgCard], "row", "m")
revenueCard = Card([TextContent("营收合计（万元）", "small"), TextContent("" + @Round(@Sum(datarevenue.rows.revenue), 1), "large-heavy")])
ordersCard = Card([TextContent("订单总量", "small"), TextContent("" + datarevenue.totalOrders, "large-heavy")])
arpuCard = Card([TextContent("客单价 ARPU（元）", "small"), TextContent("" + @Round(datarevenue.arpu, 2), "large-heavy")])
avgCard = Card([TextContent("行均营收（万元）", "small"), TextContent("" + @Round(@Avg(datarevenue.rows.revenue), 1), "large-heavy")])
lineCard = Card([CardHeader("月度营收趋势", "华东大区 · 首个业务线"), trendChart])
trendChart = LineChart(trendRows.month, [Series("营收（万元）", trendRows.revenue)], "natural", "月份", "营收（万元）")
```

### 固化记录（两场景）

```json
# 工单: {"id":"324873c2-39e1-4d4d-9eb4-4963d02a51c3","title":"e2e 验证看板","dsl":"root = Stack([header, filters, kpiRow, tableCard], \"column\", \"l\")\n$days = \"7\"\n$status = \"open\"\ndata = Query(\"list_tickets\", {days: $days, status: $status}, {\"rows\":[],\"total\":0}, 30)\nheader = InlineHeader(\"工单看板\", \"tool list_tickets · 契约字段驱动\")\ndayOptions = [SelectItem(\"7\", \"近7天\"), SelectItem(\"30\", \"近30天\")]\nstatusOptions = [SelectItem(\"open\", \"未处理\"), SelectItem(\"closed\", \"已关闭\")]\nfilters = Stack([daysSelect, statusSelect], \"row\", \"m\")\ndaysSelect = Select(\"days\", dayOptions, \"时间范围\", null, $days)\nstatusSelect = Select(\"status\", statusOptions, \"状态\", null, $status)\nkpiRow = Stack([totalCard, openCard, sumCard], \"row\", \"m\")\ntotalCard = Card([TextContent(\"工单总数\", \"small\"), TextContent(\"\" + data.total, \"large-heavy\")])\nopenCard = Card([TextContent(\"未处理数量\", \"small\"), TextContent(\"\" + @Count(@Filter(data.rows, \"status\", \"==\", \"open\")), \"large-heavy\")])\nsumCard = Card([TextContent(\"金额合计\", \"small\"), TextContent(\"\" + @Sum(data.rows.amount), \"large-heavy\")])\ntableCard = Card([CardHeader(\"工单明细\", \"按契约字段投影渲染\"), ticketTable])\nticketTable = Table([titleCol, dayCol, amountCol, statusCol])\ntitleCol = Col(\"主题\", data.rows.title)\ndayCol = Col(\"创建时间\", data.rows.day)\namountCol = Col(\"金额\", data.rows.amount, \"number\")\nstatusCol = Col(\"状态\", statusTags)\nstatusTags = @Each(data.rows, \"t\", Tag(t.status, null, \"sm\", t.status == \"open\" ? \"success\" : \"danger\"))","contractVersion":3,"projectionHash":"4ec8387b","publishedAt":1798360270483}
# 营收: {"id":"907a951d-0d95-4ef7-891b-4f74b1b1b1bd","title":"e2e 营收 BI 看板","dsl":"root = Stack([header, filters, kpiRow, lineCard, barPieRow, tableCard], \"column\", \"l\")\n$months = \"12\"\n$segment = \"all\"\ndatarevenue = Query(\"list_revenue\", {months: $months, segment: $segment}, {\"rows\":[],\"totalRevenue\":0,\"totalOrders\":0,\"arpu\":0}, 30)\nheader = InlineHeader(\"企业营收图表\", \"tool list_revenue · 契约字段驱动\")\nmonthOptions = [SelectItem(\"6\", \"近6个月\"), SelectItem(\"12\", \"近12个月\"), SelectItem(\"24\", \"近24个月\")]\nsegmentOptions = [SelectItem(\"all\", \"全部业务线\"), SelectItem(\"saas\", \"SaaS 订阅\"), SelectItem(\"cloud\", \"云基础设施\"), SelectItem(\"service\", \"专业服务\"), SelectItem(\"hardware\", \"智能硬件\")]\nfilters = Stack([monthsSelect, segmentSelect, refreshBtn], \"row\", \"m\")\nmonthsSelect = Select(\"months\", monthOptions, \"时间范围\", null, $months)\nsegmentSelect = Select(\"segment\", segmentOptions, \"业务线\", null, $segment)\nrefreshBtn = Button(\"立即刷新\", Action([@Run(datarevenue)]), \"secondary\")\nkpiRow = Stack([revenueCard, ordersCard, arpuCard, avgCard], \"row\", \"m\")\nrevenueCard = Card([TextContent(\"营收合计（万元）\", \"small\"), TextContent(\"\" + @Round(@Sum(datarevenue.rows.revenue), 1), \"large-heavy\")])\nordersCard = Card([TextContent(\"订单总量\", \"small\"), TextContent(\"\" + datarevenue.totalOrders, \"large-heavy\")])\narpuCard = Card([TextContent(\"客单价 ARPU（元）\", \"small\"), TextContent(\"\" + @Round(datarevenue.arpu, 2), \"large-heavy\")])\navgCard = Card([TextContent(\"行均营收（万元）\", \"small\"), TextContent(\"\" + @Round(@Avg(datarevenue.rows.revenue), 1), \"large-heavy\")])\nlineCard = Card([CardHeader(\"月度营收趋势\", \"华东大区 · 首个业务线\"), trendChart])\ntrendChart = LineChart(trendRows.month, [Series(\"营收（万元）\", trendRows.revenue)], \"natural\", \"月份\", \"营收（万元）\")\ntrendRows = @Filter(@Filter(datarevenue.rows, \"segment\", \"==\", firstSegment), \"region\", \"==\", \"华东\")\nfirstSegment = @First(datarevenue.rows.segment)\nbarPieRow = Stack([barCard, pieCard], \"row\", \"m\")\nbarCard = Card([CardHeader(\"业务线对比\", \"最新月份 · 全区域合计\"), bizBar])\nbizBar = BarChart([\"SaaS 订阅\", \"云基础设施\", \"专业服务\", \"智能硬件\"], [Series(\"营收（万元）\", [saasRev, cloudRev, serviceRev, hardwareRev])], \"grouped\", \"业务线\", \"营收（万元）\")\nsaasRev = @Sum(@Filter(latestRows, \"segment\", \"==\", \"saas\").revenue)\ncloudRev = @Sum(@Filter(latestRows, \"segment\", \"==\", \"cloud\").revenue)\nserviceRev = @Sum(@Filter(latestRows, \"segment\", \"==\", \"service\").revenue)\nhardwareRev = @Sum(@Filter(latestRows, \"segment\", \"==\", \"hardware\").revenue)\nlatestRows = @Filter(datarevenue.rows, \"month\", \"==\", latestMonth)\nlatestMonth = @Last(datarevenue.rows.month)\npieCard = Card([CardHeader(\"地区占比\", \"最新月份 · 营收占比\"), regionPie])\nregionPie = PieChart(regionSlices, null, \"donut\")\nregionSlices = [Slice(\"华东\", @Sum(@Filter(latestRows, \"region\", \"==\", \"华东\").revenue)), Slice(\"华北\", @Sum(@Filter(latestRows, \"region\", \"==\", \"华北\").revenue)), Slice(\"华南\", @Sum(@Filter(latestRows, \"region\", \"==\", \"华南\").revenue)), Slice(\"西部\", @Sum(@Filter(latestRows, \"region\", \"==\", \"西部\").revenue))]\ntableCard = Card([CardHeader(\"月度明细\", \"按契约字段投影渲染\"), revenueTable])\nrevenueTable = Table([monthCol, segmentCol, regionCol, revenueCol, ordersCol])\nmonthCol = Col(\"月份\", datarevenue.rows.month)\nsegmentCol = Col(\"业务线\", datarevenue.rows.segment)\nregionCol = Col(\"地区\", datarevenue.rows.region)\nrevenueCol = Col(\"营收（万元）\", datarevenue.rows.revenue, \"number\")\nordersCol = Col(\"订单量\", datarevenue.rows.orders, \"number\")","contractVersion":3,"projectionHash":"3586fb5f","publishedAt":1798360271426}
```

### 模拟数据自动识别（G 组）发现结果与 inventory 生成

```text
# /api/scenarios 发现: tickets(list_tickets,内置) | revenue(list_revenue,内置) | inventory(list_inventory,内置)
# inventory 契约管线报告:
🔧 契约管线报告 · MOCK_LLM 确定性生成
- 越权数据层剥离：2 条（$warehouse、datainventory） —— 数据层由契约模板注入
- autoFixed 确定性修复：0 处
- 无法识别字段：无
- validateLang：通过（0 错误，共 1 轮生成）
- 固化指纹：contractVersion 1 · projectionHash 082c4a83 · refreshInterval 30s · tool list_inventory
# inventory fullDsl（通用看板合成，节选前 14 行）:
root = Stack([datainventoryHeader, datainventoryFilters, datainventoryKpiRow, datainventoryTrendCard, datainventoryTableCard], "column", "l")
$warehouse = "all"
datainventory = Query("list_inventory", {warehouse: $warehouse}, {"rows":[],"totalSkus":0,"lowStock":0}, 30)
datainventoryHeader = InlineHeader("库存看板", "tool list_inventory · 契约字段驱动")
datainventoryWarehouseOptions = [SelectItem("all", "全部仓库"), SelectItem("SH01", "上海一号仓"), SelectItem("SH02", "上海二号仓"), SelectItem("BJ01", "北京一号仓"), SelectItem("CD01", "成都一号仓")]
datainventoryWarehouseSelect = Select("warehouse", datainventoryWarehouseOptions, "warehouse", null, $warehouse)
datainventoryRefreshBtn = Button("立即刷新", Action([@Run(datainventory)]), "secondary")
datainventoryWarehouseControl = FormControl("warehouse", datainventoryWarehouseSelect)
datainventoryFilters = Stack([datainventoryWarehouse, datainventoryRefreshBtn], "row", "m")
datainventoryTotalSkusCard = Card([CardHeader("totalSkus"), TextContent("" + datainventory.totalSkus, "large-heavy")])
datainventoryLowStockCard = Card([CardHeader("lowStock"), TextContent("" + datainventory.lowStock, "large-heavy")])
datainventoryStockSumCard = Card([CardHeader("stock 合计"), TextContent("" + @Sum(datainventory.rows.stock), "large-heavy")])
datainventoryKpiRow = Stack([datainventoryTotalSkusCard, datainventoryLowStockCard, datainventoryStockSumCard], "row", "m")
datainventoryTrendChart = LineChart(datainventory.rows.day, [Series("stock", datainventory.rows.stock)], "natural", "day")
```

### 固化记录（inventory，G 组）

```json
# 库存: {"id":"b3065927-ab66-4e14-9837-1072b401c9d8","title":"e2e 库存看板","dsl":"root = Stack([datainventoryHeader, datainventoryFilters, datainventoryKpiRow, datainventoryTrendCard, datainventoryTableCard], \"column\", \"l\")\n$warehouse = \"all\"\ndatainventory = Query(\"list_inventory\", {warehouse: $warehouse}, {\"rows\":[],\"totalSkus\":0,\"lowStock\":0}, 30)\ndatainventoryHeader = InlineHeader(\"库存看板\", \"tool list_inventory · 契约字段驱动\")\ndatainventoryWarehouseOptions = [SelectItem(\"all\", \"全部仓库\"), SelectItem(\"SH01\", \"上海一号仓\"), SelectItem(\"SH02\", \"上海二号仓\"), SelectItem(\"BJ01\", \"北京一号仓\"), SelectItem(\"CD01\", \"成都一号仓\")]\ndatainventoryWarehouseSelect = Select(\"warehouse\", datainventoryWarehouseOptions, \"warehouse\", null, $warehouse)\ndatainventoryRefreshBtn = Button(\"立即刷新\", Action([@Run(datainventory)]), \"secondary\")\ndatainventoryWarehouseControl = FormControl(\"warehouse\", datainventoryWarehouseSelect)\ndatainventoryFilters = Stack([datainventoryWarehouse, datainventoryRefreshBtn], \"row\", \"m\")\ndatainventoryTotalSkusCard = Card([CardHeader(\"totalSkus\"), TextContent(\"\" + datainventory.totalSkus, \"large-heavy\")])\ndatainventoryLowStockCard = Card([CardHeader(\"lowStock\"), TextContent(\"\" + datainventory.lowStock, \"large-heavy\")])\ndatainventoryStockSumCard = Card([CardHeader(\"stock 合计\"), TextContent(\"\" + @Sum(datainventory.rows.stock), \"large-heavy\")])\ndatainventoryKpiRow = Stack([datainventoryTotalSkusCard, datainventoryLowStockCard, datainventoryStockSumCard], \"row\", \"m\")\ndatainventoryTrendChart = LineChart(datainventory.rows.day, [Series(\"stock\", datainventory.rows.stock)], \"natural\", \"day\")\ndatainventoryTrendCard = Card([CardHeader(\"趋势\", \"按 day\"), datainventoryTrendChart])\ndatainventoryTable = Table([datainventorySkuCol, datainventoryNameCol, datainventoryStockCol, datainventoryWarehouseCol, datainventoryDayCol])\ndatainventoryTableCard = Card([CardHeader(\"库存看板 明细\", \"按契约字段投影渲染\"), datainventoryTable])\ndatainventorySkuCol = Col(\"sku\", datainventory.rows.sku)\ndatainventoryNameCol = Col(\"name\", datainventory.rows.name)\ndatainventoryStockCol = Col(\"stock\", datainventory.rows.stock, \"number\")\ndatainventoryWarehouseCol = Col(\"warehouse\", datainventory.rows.warehouse)\ndatainventoryDayCol = Col(\"day\", datainventory.rows.day)","contractVersion":1,"projectionHash":"082c4a83","publishedAt":1798360294358}
```

### 适配器两次取数（经计数代理，投影后 x 侧形状）

```text
# 工单第一次: {"rows":[{"title":"VPN 连接频繁掉线","day":"2026-12-27T08:31:11.303Z","amount":4816.6,"status":"open"},{"title":"打印机无法识别墨盒","day":"2026-12-27T08:31:10.490Z","amount":2040.97,"status":"open"},{"title":"视频会议杂音","day":"2026-12-27T08:31:09.679Z","amount":2151.64,"status":"open"},{"title":"工牌补办","day":"2026-12
# 工单 3.5s 后: {"rows":[{"title":"键盘进水失灵","day":"2026-12-27T08:31:14.545Z","amount":701.11,"status":"open"},{"title":"邮箱收不到外部邮件","day":"2026-12-27T08:31:13.740Z","amount":4923.62,"status":"open"},{"title":"内部 Wiki 无法登录","day":"2026-12-27T08:31:12.927Z","amount":2418.15,"status":"open"},{"title":"内部 Wiki 无法登录","day
# 营收第一次: {"rows":[{"month":"2026-01","segment":"cloud","region":"华东","revenue":270.06,"orders":14},{"month":"2026-01","segment":"cloud","region":"华北","revenue":137.32,"orders":8},{"month":"2026-01","segment":"cloud","region":"华南","revenue":150.91,"orders":8},{"month":"2026-01","segment":"cloud","region":"西部"
# 营收 3.5s 后: {"rows":[{"month":"2026-01","segment":"cloud","region":"华东","revenue":270.06,"orders":14},{"month":"2026-01","segment":"cloud","region":"华北","revenue":137.32,"orders":8},{"month":"2026-01","segment":"cloud","region":"华南","revenue":150.91,"orders":8},{"month":"2026-01","segment":"cloud","region":"西部"
# 库存第一次（mock JSON 静态数据）: {"rows":[{"sku":"SKU-1001","name":"27寸4K显示器","stock":86,"warehouse":"SH01","day":"2026-12-26T09:40:00Z"},{"sku":"SKU-1002","name":"机械键盘（红轴）","stock":12,"warehouse":"SH01","day":"2026-12-26T09:45:00Z"},{"sku":"SKU-1003","name":"无线会议麦克风","stock":45,"warehouse":"SH02","day":"2026-12-26T10:05:00Z"},{"sk
# 库存 mock 热更新后: mock 文件热更新：首行 stock 86 → 209；lowStock → 99
# 代理观测请求: /api/v1/tickets?days=7&status=open , /api/v1/tickets?days=7&status=open
# 工单后端时变: total 5 → 9；新工单 TCK-0028（subject=显示器闪烁）
# 营收后端时变: 当月 total_revenue 1028.29 → 1217.87；arpu 92638.74 → 98215.32
```

### 指纹一致性（三契约各自计算）

- 工单：脚本独立计算 projectionHash = `4ec8387b`；/api/chat 报告 = `4ec8387b`；/api/publish 持久化 = `4ec8387b`
- 营收：脚本独立计算 projectionHash = `3586fb5f`；/api/chat 报告 = `3586fb5f`；/api/publish 持久化 = `3586fb5f`
- 库存：脚本独立计算 projectionHash = `082c4a83`；/api/scenarios = `082c4a83`；/api/publish 持久化 = `082c4a83`

## 营收场景人工验证清单（新增，按顺序操作）

| # | 验收点 | 操作步骤 | 预期现象 |
| --- | --- | --- | --- |
| 1 | 场景入口 | 打开前台首页，看对话区顶部 | ThreadHeader 左侧有两个场景按钮「工单看板 / 企业营收 BI」，当前选中项高亮；starters 快捷指令随场景切换 |
| 2 | 营收生成 | 切到「企业营收 BI」，点快捷指令「企业营收 BI」 | 时间线显示「剥离 3 条越权数据层 · autoFixed 修复 1 处（rev_amount -> revenue）」；对话内渲染多图表看板（趋势线/业务线柱状/地区饼图/KPI/明细表，方案 A 为 defaults 静态值） |
| 3 | 草稿画布（方案 B） | 看右侧画布 | 画布以营收契约 fixture 静态渲染同一份 DSL（画布头显示 契约 v3 · 营收 projectionHash · list_revenue） |
| 4 | 收藏固化 | 点「★ 收藏固化」 | 收藏列表出现营收条目；与工单条目并存（按 DSL 工具名各自过闸门） |
| 5 | 营收大屏 | 打开营收收藏条目 /published/[id] | 徽标「● 最后刷新 hh:mm:ss」「轮询 30s」「REST 基址」「工具 list_revenue」「契约 v3 · 营收 hash」；表格为真实后端数据（月份/业务线/地区/营收/订单量五列） |
| 6 | 30s 周期刷新 | 停留约 35~65 秒 | 「最后刷新」角标每 30 秒更新；当月行营收/订单量随后端每 5 秒新订单增长，地区占比饼图微移，ARPU 随重算变化 |
| 7 | 筛选联动 | 在大屏切换「时间范围/业务线」下拉 | Query 参数随 $months/$segment 变化重查（行数变为 N 月 × 4 地区）；点「立即刷新」按钮立即重取（@Run 强制 invalidate） |

## 模拟数据自动识别人工验证清单（G 组新增：人工补充场景 → 免改码免重启生效）

| # | 验收点 | 操作步骤 | 预期现象 |
| --- | --- | --- | --- |
| 1 | 内置范本 | 打开前台首页 | 场景切换器含「工单看板 / 企业营收 BI / 库存看板」三个按钮；切到「库存看板」出现「生成库存看板」提问模板（通用场景自动生成） |
| 2 | 库存生成 | 切到「库存看板」，点快捷指令「库存看板」 | 时间线显示「剥离 2 条越权数据层 · autoFixed 修复 0 处 · 校验通过（1 轮）」；对话内渲染通用看板（仓库筛选下拉 + KPI 卡 + 趋势图 + 明细表 + 立即刷新按钮） |
| 3 | 固化与大屏 | 点「★ 收藏固化」→ 打开 /published/[id] | 徽标「工具 list_inventory」「轮询 30s」；表格为 mock-data/list_inventory.json 真实数据（sku/name/stock/warehouse/day 五列，14 行） |
| 4 | mock 数据热更新 | 编辑 demo/backend/mock-data/list_inventory.json（如改某行 stock_qty），保存后等待 ≤30s | 下个轮询周期大屏即反映新值（mtime 缓存重读，无需重启任何进程） |
| 5 | 人工补充新场景 | 复制 inventory 两文件改名（如 contracts/assets.contract.json + mock-data/list_assets.json，改 tool/字段），**刷新浏览器** | 场景切换器自动出现新场景按钮 + 提问模板；生成→固化→大屏轮询全链路可用（不改代码、不重启） |

> 机制不变性备注：模拟数据自动识别复用同一条 契约扫描（validateContract）→ compileContract → 官方 generateSystemPrompt → 生成闭环 → 固化闸门 → 适配器轮询 管线；新增仅为契约文件 + mock 数据文件 + 通用看板合成器（generateGenericDashboard）。

> 机制不变性备注：营收场景与工单场景共用同一条 compileContract → 官方 generateSystemPrompt → 生成闭环 → 固化闸门 → 适配器轮询管线；新增仅为一份契约 JSON + 场景入口路由。

---

# E2E 验证报告 —— 轮次 4：模拟数据自动识别扩展（契约自动发现 + inventory 示例场景）

- 执行脚本：`node demo/e2e.mjs`（仓库根目录；零第三方依赖）
- 执行时间：2026/12/27 19:51:21 · Node v22.20.0 · win32
- 端口（env 覆盖，不传即默认 3000/3999/3998）：前台 3002 / 后台 4003 / 计数代理 4004
- 验证对象：`demo/backend`（工单 + 营收双端点 + 通用 mock 端点）+ `packages/lang-core` 契约模块 + `demo/frontend`（契约自动发现多场景）
- 本章覆盖：既有工单/营收场景断言全部保持通过；营收场景断言（生成仅白名单字段/autoFixed 修复、publish 固化、收藏页经适配器真实命中营收端点、两次取数数据变化）
- 本章新增（G 组）：模拟数据自动识别 —— /api/scenarios 契约自动发现 inventory、场景切换器三场景 SSR、未知场景 400、inventory 通用看板生成（仅白名单字段且 validateLang 过）、固化、适配器命中 /api/v1/mock/list_inventory 真实数据、修改 mock JSON 后下一取数反映变化（热更新）
- 结果：**149/149 断言通过**

## 执行的命令（本轮实际端口）

```bash
pnpm --filter @openuidev/lang-core run build        # A/冒烟：构建源码版契约模块
node demo/backend/server.mjs                       # B/冒烟：外部业务 REST（主链路 TICK_MS=800 加速）
pnpm --dir demo/frontend dev                       # C/冒烟：前台（主链路 MOCK_LLM=1 PORT=3002 TICKET_BACKEND=http://127.0.0.1:4003）
curl -X POST http://localhost:3002/api/chat -H 'Content-Type: application/json' \
  -d '{"messages":[{"role":"user","content":"做一个工单看板：…"}]}'
  # 营收场景：-d '{"scenario":"revenue","messages":[{"role":"user","content":"做一个企业营收 BI 大屏：…"}]}'
curl -X POST http://localhost:3002/api/publish ...  # D/D2：固化（dsl + contractVersion=3 + 各场景 projectionHash）
curl http://localhost:3002/api/published          # D/D2：收藏列表（含两场景记录）
curl http://localhost:3002/api/scenarios         # G：契约自动发现（tickets/revenue/inventory…）
# E/E2：契约适配器（compileContract + 注入 fetch）经计数代理（127.0.0.1:4004）命中 demo/backend
curl 'http://127.0.0.1:4003/api/v1/tickets?days=7&status=open'   # 工单后端直查对照
curl 'http://127.0.0.1:4003/api/v1/revenue?months=12&segment=all'  # 营收后端直查对照
curl 'http://127.0.0.1:4003/api/v1/mock/list_inventory'  # G：通用 mock 端点（读 mock-data/list_inventory.json）
```

## 断言结果（149/149）

### A. 构建准备（pnpm --filter @openuidev/lang-core run build）
- [PASS] 3002/4003/4004 端口空闲（无残留进程） — env 覆盖：E2E_FRONTEND_PORT=3002 E2E_BACKEND_PORT=4003 E2E_PROXY_PORT=4004
- [PASS] demo/frontend 依赖已安装（node_modules/@openuidev/lang-core link 可用） — D:\MyCode\OpenSource\openuix\demo\frontend\node_modules\@openuidev\lang-core\dist\index.mjs
- [PASS] pnpm --filter @openuidev/lang-core run build 退出码 0 — ℹ [ESM] 21 files, total: 1.06 MB | ✔ Build complete in 2021ms
### B. demo/backend（TICK_MS=800 加速演化）
- [PASS] demo/backend 启动监听 4003
- [PASS] GET / 服务自描述 200 — {"service":"ticket-system-demo","version":1,"description":"外部业务系统 REST demo（工单 + 企业营收 BI，数据随时演化，用于演示 OpenUI 收藏页动态刷新）","e
- [PASS] GET /api/v1/tickets: 顶层键严格 {list,meta}
- [PASS] GET /api/v1/tickets: meta.total === list.length — total=24 len=24
- [PASS] GET /api/v1/tickets: 工单键严格 {id,subject,created_at,amount,status} 且类型合法
- [PASS] GET /api/v1/tickets: list 按 created_at 倒序
- [PASS] GET /api/v1/tickets?days=7&status=open: 顶层键严格 {list,meta}
- [PASS] GET /api/v1/tickets?days=7&status=open: meta.total === list.length — total=5 len=5
- [PASS] GET /api/v1/tickets?days=7&status=open: 工单键严格 {id,subject,created_at,amount,status} 且类型合法
- [PASS] GET /api/v1/tickets?days=7&status=open: list 按 created_at 倒序
- [PASS] status 过滤真实生效：open 与 closed 不相交且并集 = 全量 — open=11 closed=13 all=24
- [PASS] open 视图全部 status=open
- [PASS] days 窗口嵌套：days=1 ⊆ days=7 ⊆ 全量 — d1=1 d7=5 all=24
- [PASS] 组合过滤 = days ∩ status 交集 — combo=5
- [PASS] days=0 → 400 invalid_parameter
- [PASS] status=OPEN（大小写敏感）→ 400 invalid_parameter
- [PASS] GET /api/v1/revenue: 顶层键严格 {records,meta}
- [PASS] GET /api/v1/revenue: meta 严格 {total_rows,total_revenue,total_orders,arpu} 且 total_rows === records.length — total_rows=384 len=384
- [PASS] GET /api/v1/revenue: 记录键严格 {stat_month,biz_line,region_name,rev_amount,ord_cnt} 且类型合法
- [PASS] 营收无过滤: 网格完备（24 月 × 4 业务线 × 4 地区 = 384 行） — len=384
- [PASS] GET /api/v1/revenue?months=6&segment=saas: 顶层键严格 {records,meta}
- [PASS] GET /api/v1/revenue?months=6&segment=saas: meta 严格 {total_rows,total_revenue,total_orders,arpu} 且 total_rows === records.length — total_rows=24 len=24
- [PASS] GET /api/v1/revenue?months=6&segment=saas: 记录键严格 {stat_month,biz_line,region_name,rev_amount,ord_cnt} 且类型合法
- [PASS] 营收过滤: months=6&segment=saas → 6 月 × 4 地区 = 24 行且全部 saas — len=24
- [PASS] 营收 months=0 → 400 invalid_parameter
- [PASS] 营收 segment=SAAS（大小写敏感）→ 400 invalid_parameter
- [PASS] 时变性：两次调用 total 增长 — 5 → 9
- [PASS] 时变性：出现新工单 id（最新在前） — new=TCK-0028
- [PASS] 时变性：响应内容不同
- [PASS] 营收时变性：当月 total_revenue 增长（新订单推高） — 1033.02 → 1196.14
- [PASS] 营收时变性：两次调用响应不同
### C. demo/frontend 启动（pnpm --dir demo/frontend dev，MOCK_LLM=1，端口 3002）
- [PASS] 前端 dev 就绪（/api/published 200，冷启动 .data 为空） — http://127.0.0.1:3002
- [PASS] GET / 200
- [PASS] 首页 SSR 包含 demo-shell 布局根
- [PASS] 首页 SSR 含双场景入口（工单看板 / 企业营收 BI）
- [PASS] POST /api/chat 200（text/event-stream）
- [PASS] SSE 含 RUN_FINISHED 且无 RUN_ERROR
- [PASS] autoFixed 修复演示生效（summary：subject -> title） — ✅ 契约管线：剥离 2 条越权数据层 · autoFixed 修复 1 处（subject -> title） · 校验通过（1 轮）
- [PASS] summary 报告越权数据层剥离 2 条 — ✅ 契约管线：剥离 2 条越权数据层 · autoFixed 修复 1 处（subject -> title） · 校验通过（1 轮）
- [PASS] summary 校验通过（1 轮）
- [PASS] 契约管线报告：autoFixed 确定性修复 1 处
- [PASS] 契约管线报告：剥离 $days、data 两条越权语句
- [PASS] 契约管线报告：validateLang 通过（0 错误）
- [PASS] 契约管线报告：contractVersion 3 + refreshInterval 30s
- [PASS] 报告 projectionHash 与脚本独立计算一致 — report=4ec8387b script=4ec8387b
- [PASS] fullDsl 已产出且 root 为首行 — root = Stack([header, filters, kpiRow, tableCard], "column", "l")
- [PASS] fullDsl 注入契约数据层模板（$声明 + Query + 30s 轮询）
- [PASS] 错误字段已修复：fullDsl 不含 data.rows.subject（后端字段名）
- [PASS] fullDsl 含白名单字段引用 data.rows.title
- [PASS] lang-core validateLang(fullDsl) 通过（仅白名单字段，0 违规）
### C2. 营收场景生成（POST /api/chat scenario=revenue，同一 compileContract + 官方 generateSystemPrompt 管线）
- [PASS] POST /api/chat（scenario=revenue）200（text/event-stream）
- [PASS] 营收 SSE 含 RUN_FINISHED 且无 RUN_ERROR
- [PASS] 营收 autoFixed 修复演示生效（summary：rev_amount -> revenue） — ✅ 契约管线：剥离 3 条越权数据层 · autoFixed 修复 1 处（rev_amount -> revenue） · 校验通过（1 轮）
- [PASS] 营收 summary 报告越权数据层剥离 3 条 — ✅ 契约管线：剥离 3 条越权数据层 · autoFixed 修复 1 处（rev_amount -> revenue） · 校验通过（1 轮）
- [PASS] 营收 summary 校验通过（1 轮）
- [PASS] 营收契约管线报告：剥离 $months、$segment、datarevenue 三条越权语句
- [PASS] 营收契约管线报告：autoFixed 确定性修复 1 处（rev_amount -> revenue）
- [PASS] 营收契约管线报告：validateLang 通过（0 错误）
- [PASS] 营收契约管线报告：contractVersion 3 + refreshInterval 30s + tool list_revenue
- [PASS] 营收报告 projectionHash 与脚本独立计算一致 — report=3586fb5f script=3586fb5f
- [PASS] 营收 fullDsl 已产出且 root 为首行 — root = Stack([header, filters, kpiRow, lineCard, barPieRow, tableCard], "column", "l")
- [PASS] 营收 fullDsl 注入契约数据层模板（$声明 + Query + 30s 轮询，变量名唯一化 datarevenue）
- [PASS] 营收错误字段已修复：fullDsl 不含 datarevenue.rows.rev_amount（后端字段名）
- [PASS] 营收 fullDsl 含白名单字段引用 datarevenue.rows.revenue / datarevenue.totalOrders / datarevenue.arpu
- [PASS] 营收 fullDsl 多图表组件齐备：LineChart+Series / BarChart / PieChart+Slice / Table+Col / Select 联动 / Button+@Run
- [PASS] lang-core validateLang(营收 fullDsl) 通过（仅白名单字段，0 违规）
### D. 固化闸门（POST /api/publish）与收藏列表
- [PASS] POST /api/publish（正确指纹）→ 201 — status=201
- [PASS] 持久化 DSL 文本与提交值逐字一致
- [PASS] 保存 contractVersion=3 + projectionHash
- [PASS] 错误 contractVersion → 409（S12 版本闸门） — {"error":"契约版本不一致（工具 list_tickets）：收到 2，当前 3，请重新生成后再固化"}
- [PASS] 错误 projectionHash → 409（S12 指纹闸门） — {"error":"接口契约已变更（工具 list_tickets，projectionHash deadbeef ≠ 4ec8387b），请重新生成后再固化"}
- [PASS] 非法字段路径 DSL → 422（S8 复检闸门） — {"error":"固化前复检未通过","errs":["非法字段路径: data.rows.hacker"]}
- [PASS] GET /api/published 收藏列表可获取且仅含本次固化记录 — items=1
### D2. 营收固化闸门（按 DSL 工具名路由到 revenue 契约）
- [PASS] POST /api/publish（营收 DSL + 营收指纹）→ 201 — status=201
- [PASS] 营收持久化 DSL 文本与提交值逐字一致
- [PASS] 营收保存 contractVersion=3 + 营收 projectionHash
- [PASS] 营收 DSL 配工单指纹 → 409（S12 按 DSL 工具名路由到 revenue 契约后指纹不匹配） — {"error":"接口契约已变更（工具 list_revenue，projectionHash 4ec8387b ≠ 3586fb5f），请重新生成后再固化"}
- [PASS] GET /api/published 收藏列表含两场景记录（工单 + 营收，新纪录在前） — items=2
### E. 收藏页数据路径（契约适配器 → 计数代理 → demo/backend）
- [PASS] 适配器返回投影形状 {rows,total} — rows,total
- [PASS] rows 非空 — rows=29
- [PASS] rows[].title/day/amount/status（x 侧字段，且 status=open 过滤生效） — {"title":"视频会议杂音","day":"2026-12-27T11:51:47.822Z","amount":1431.98,"status":"open"}
- [PASS] 投影结果零 y 侧字段（无 subject/created_at）
- [PASS] total === rows.length（投影一致性） — total=29 rows=29
- [PASS] 适配器真实命中 demo/backend（代理观测到请求） — /api/v1/tickets?days=7&status=open
- [PASS] 周期取数：两次取数数据变化（响应不同）
- [PASS] 周期取数：行数增长（后端时变） — 29 → 33
- [PASS] 周期取数：最新工单出现（max(day) 更晚）
- [PASS] 适配器两次取数均命中后端（代理计数 ≥2） — count=2
- [PASS] GET /published/[id] 200
- [PASS] 收藏页 SSR 含标题 + 「最后刷新」角标 + 「轮询 30s」 — htmlLen=32551 命中title=true/最后刷新=true/轮询30s=true
- [PASS] 收藏页 SSR 含 REST 基址徽标（TICKET_BACKEND 注入）
- [PASS] GET /published/不存在 → 404
### E2. 营收收藏页数据路径（契约适配器 → 计数代理 → demo/backend /api/v1/revenue）
- [PASS] 营收适配器返回投影形状 {rows,totalRevenue,totalOrders,arpu} — rows,totalRevenue,totalOrders,arpu
- [PASS] 营收 rows 非空（12 月 × 4 业务线 × 4 地区 = 192 行） — rows=192
- [PASS] rows[].month/segment/region/revenue/orders（x 侧字段，网格完备） — {"month":"2026-01","segment":"cloud","region":"华东","revenue":109.09,"orders":6}
- [PASS] 营收投影结果零 y 侧字段（无 stat_month/biz_line/region_name/rev_amount/ord_cnt）
- [PASS] 营收投影一致性：totalRevenue === Σrevenue（±0.05） — meta=27677.26 Σ=27677.25999999999
- [PASS] 营收投影一致性：totalOrders === Σorders — meta=2946 Σ=2946
- [PASS] 营收 ARPU === totalRevenue×10000/totalOrders（±0.05） — arpu=93948.61
- [PASS] 营收适配器真实命中 demo/backend（代理观测到请求） — /api/v1/tickets?days=7&status=open | /api/v1/tickets?days=7&status=open | /api/v1/revenue?months=12&segment=all
- [PASS] 营收适配器过滤真实生效：months=6&segment=saas → 24 行且全部 saas — rows=24
- [PASS] 营收适配器过滤请求被代理观测（/api/v1/revenue?months=6&segment=saas）
- [PASS] 营收周期取数：两次取数数据变化（响应不同）
- [PASS] 营收周期取数：当月营收增长（新订单推高） — 27677.26 → 27802.73
- [PASS] 营收适配器两次取数均命中后端（代理计数 ≥2） — count=3
- [PASS] GET /published/[营收 id] 200
- [PASS] 营收收藏页 SSR 含标题 + 「最后刷新」角标 + 「轮询 30s」 — htmlLen=39645 命中title=true/最后刷新=true/轮询30s=true
- [PASS] 营收收藏页 SSR 含 REST 基址 + 「工具 list_revenue」路由徽标
- [PASS] 营收收藏页 SSR 实际渲染多图表组件树（趋势/业务线对比/地区占比卡片标题可见） — 命中 趋势=true/业务线=true/地区=true
### G. 模拟数据自动识别（/api/scenarios 发现 + inventory 生成/固化/取数/热更新）
- [PASS] GET /api/scenarios 200 且返回场景数组 — status=200
- [PASS] /api/scenarios 发现三场景（tickets/revenue/inventory） — tickets,revenue,inventory
- [PASS] inventory 场景信息一致（tool list_inventory · builtIn · 轮询 30s · 契约 v1 + projectionHash 同源） — {"id":"inventory","title":"库存看板","tool":"list_inventory","description":"契约工具 list_inventory · GET /api/v1/mock/list_inventory · 轮询 30s","builtIn":true,"refreshI
- [PASS] 首页 SSR 场景切换器含三场景入口（工单看板 / 企业营收 BI / 库存看板）
- [PASS] POST /api/chat 未知场景 → 400（按发现列表校验） — status=400
- [PASS] POST /api/chat（scenario=inventory）200（text/event-stream）
- [PASS] inventory SSE 含 RUN_FINISHED 且无 RUN_ERROR
- [PASS] inventory summary 报告越权数据层剥离 2 条（$warehouse、datainventory） — ✅ 契约管线：剥离 2 条越权数据层 · autoFixed 修复 0 处 · 校验通过（1 轮）
- [PASS] inventory summary 校验通过（1 轮） — ✅ 契约管线：剥离 2 条越权数据层 · autoFixed 修复 0 处 · 校验通过（1 轮）
- [PASS] inventory fullDsl 已产出且 root 为首行 — root = Stack([datainventoryHeader, datainventoryFilters, datainventoryKpiRow, datainventoryTrendCard, datainventoryTableCard], "column", "l")
- [PASS] inventory fullDsl 注入契约数据层模板（$warehouse + Query + 30s 轮询）
- [PASS] inventory 仅白名单字段：fullDsl 不含 y 侧字段名（sku_id/item_name/stock_qty/warehouse_loc/updated_at）
- [PASS] inventory 通用看板组件齐备（Table+Col / LineChart+Series / KPI 卡 / Select+FormControl / Button+@Run / @Sum）
- [PASS] lang-core validateLang(inventory fullDsl) 通过（仅白名单字段，0 违规）
- [PASS] POST /api/publish（inventory DSL + inventory 指纹）→ 201 — status=201
- [PASS] inventory 持久化 DSL 文本与提交值逐字一致
- [PASS] inventory 适配器返回投影形状 {rows,totalSkus,lowStock} — rows,totalSkus,lowStock
- [PASS] inventory rows 来自 mock JSON（14 行且 x 侧字段 sku/name/stock/warehouse/day） — rows=14
- [PASS] inventory 标量与 mock JSON 一致（totalSkus=14 且 lowStock 为整数） — totalSkus=14 lowStock=5
- [PASS] inventory 适配器真实命中 /api/v1/mock/list_inventory（代理观测） — /api/v1/tickets?days=7&status=open | /api/v1/tickets?days=7&status=open | /api/v1/revenue?months=12&segment=all | /api/v1/revenue?months=6&segment=saas | /api/v1/revenue?months=12&segment=all | /api/v1/mock/list_inventory?warehouse=all
- [PASS] mock JSON 修改后下一取数反映变化（首行 stock +123 且 lowStock=99，无需重启） — stock=209 lowStock=99
- [PASS] GET /published/[inventory id] 200
- [PASS] inventory 收藏页 SSR 含「工具 list_inventory」路由徽标 +「轮询 30s」+ 标题
- [PASS] inventory 收藏页 SSR 实际渲染通用看板组件树（KPI 卡标题 + 明细卡片标题可见）
### F. 全新启动冒烟（冷启动 + 健康检查 + 干净关闭）
- [PASS] 主链路进程已全部退出（3002/4003/4004 释放）
- [PASS] [README 步骤1] lang-core build 退出码 0
- [PASS] [README 步骤2] node demo/backend/server.mjs 冷启动监听 4003
- [PASS] [README 步骤3a] pnpm --dir demo/frontend install 退出码 0 — [WARN] The "pnpm" field in package.json is no longer read by pnpm. The following keys were ignored: "pnpm.onlyBuiltDependencies". See https://pnpm.io/settings for the new home of each setting.
- [PASS] [README 步骤3b] pnpm --dir demo/frontend dev 冷启动就绪（全量重编译） — http://127.0.0.1:3002
- [PASS] 冷启动零状态：收藏库为空（无残留状态依赖） — items=0
- [PASS] 前端健康检查：GET / 200
- [PASS] 后端健康检查：GET /api/v1/tickets 200 且形状合法
- [PASS] 后端健康检查：GET /api/v1/revenue 200 且形状合法（双场景端点共存）
- [PASS] 后端健康检查：GET / 服务自描述 200
- [PASS] 冒烟后干净关闭（3002/4003 端口释放，无残留进程）
- [PASS] 无残留状态：.data 不存在（e2e 临时数据已清理）
- [PASS] 无残留编译缓存：.next-e2e 不存在（默认 .next 未被触碰）

## 关键输出片段

### 工单场景 /api/chat 契约管线报告（节选）

```text
🔧 契约管线报告 · MOCK_LLM 确定性生成
- 越权数据层剥离：2 条（$days、data） —— 数据层由契约模板注入
- autoFixed 确定性修复：1 处（subject -> title）
- 无法识别字段：无
- validateLang：通过（0 错误，共 1 轮生成）
- 固化指纹：contractVersion 3 · projectionHash 4ec8387b · refreshInterval 30s · tool list_tickets
```

### 营收场景 /api/chat 契约管线报告（节选）

```text
🔧 契约管线报告 · MOCK_LLM 确定性生成
- 越权数据层剥离：3 条（$months、$segment、datarevenue） —— 数据层由契约模板注入
- autoFixed 确定性修复：1 处（rev_amount -> revenue）
- 无法识别字段：无
- validateLang：通过（0 错误，共 1 轮生成）
- 固化指纹：contractVersion 3 · projectionHash 3586fb5f · refreshInterval 30s · tool list_revenue
```

### 营收 fullDsl（修复后 + 注入数据层，节选）

```text
root = Stack([header, filters, kpiRow, lineCard, barPieRow, tableCard], "column", "l")
$months = "12"
$segment = "all"
datarevenue = Query("list_revenue", {months: $months, segment: $segment}, {"rows":[],"totalRevenue":0,"totalOrders":0,"arpu":0}, 30)
header = InlineHeader("企业营收图表", "tool list_revenue · 契约字段驱动")
monthOptions = [SelectItem("6", "近6个月"), SelectItem("12", "近12个月"), SelectItem("24", "近24个月")]
segmentOptions = [SelectItem("all", "全部业务线"), SelectItem("saas", "SaaS 订阅"), SelectItem("cloud", "云基础设施"), SelectItem("service", "专业服务"), SelectItem("hardware", "智能硬件")]
filters = Stack([monthsSelect, segmentSelect, refreshBtn], "row", "m")
monthsSelect = Select("months", monthOptions, "时间范围", null, $months)
segmentSelect = Select("segment", segmentOptions, "业务线", null, $segment)
refreshBtn = Button("立即刷新", Action([@Run(datarevenue)]), "secondary")
kpiRow = Stack([revenueCard, ordersCard, arpuCard, avgCard], "row", "m")
revenueCard = Card([TextContent("营收合计（万元）", "small"), TextContent("" + @Round(@Sum(datarevenue.rows.revenue), 1), "large-heavy")])
ordersCard = Card([TextContent("订单总量", "small"), TextContent("" + datarevenue.totalOrders, "large-heavy")])
arpuCard = Card([TextContent("客单价 ARPU（元）", "small"), TextContent("" + @Round(datarevenue.arpu, 2), "large-heavy")])
avgCard = Card([TextContent("行均营收（万元）", "small"), TextContent("" + @Round(@Avg(datarevenue.rows.revenue), 1), "large-heavy")])
lineCard = Card([CardHeader("月度营收趋势", "华东大区 · 首个业务线"), trendChart])
trendChart = LineChart(trendRows.month, [Series("营收（万元）", trendRows.revenue)], "natural", "月份", "营收（万元）")
```

### 固化记录（两场景）

```json
# 工单: {"id":"3dc2c253-f9b6-43b4-8095-0e7cfc3865b5","title":"e2e 验证看板","dsl":"root = Stack([header, filters, kpiRow, tableCard], \"column\", \"l\")\n$days = \"7\"\n$status = \"open\"\ndata = Query(\"list_tickets\", {days: $days, status: $status}, {\"rows\":[],\"total\":0}, 30)\nheader = InlineHeader(\"工单看板\", \"tool list_tickets · 契约字段驱动\")\ndayOptions = [SelectItem(\"7\", \"近7天\"), SelectItem(\"30\", \"近30天\")]\nstatusOptions = [SelectItem(\"open\", \"未处理\"), SelectItem(\"closed\", \"已关闭\")]\nfilters = Stack([daysSelect, statusSelect], \"row\", \"m\")\ndaysSelect = Select(\"days\", dayOptions, \"时间范围\", null, $days)\nstatusSelect = Select(\"status\", statusOptions, \"状态\", null, $status)\nkpiRow = Stack([totalCard, openCard, sumCard], \"row\", \"m\")\ntotalCard = Card([TextContent(\"工单总数\", \"small\"), TextContent(\"\" + data.total, \"large-heavy\")])\nopenCard = Card([TextContent(\"未处理数量\", \"small\"), TextContent(\"\" + @Count(@Filter(data.rows, \"status\", \"==\", \"open\")), \"large-heavy\")])\nsumCard = Card([TextContent(\"金额合计\", \"small\"), TextContent(\"\" + @Sum(data.rows.amount), \"large-heavy\")])\ntableCard = Card([CardHeader(\"工单明细\", \"按契约字段投影渲染\"), ticketTable])\nticketTable = Table([titleCol, dayCol, amountCol, statusCol])\ntitleCol = Col(\"主题\", data.rows.title)\ndayCol = Col(\"创建时间\", data.rows.day)\namountCol = Col(\"金额\", data.rows.amount, \"number\")\nstatusCol = Col(\"状态\", statusTags)\nstatusTags = @Each(data.rows, \"t\", Tag(t.status, null, \"sm\", t.status == \"open\" ? \"success\" : \"danger\"))","contractVersion":3,"projectionHash":"4ec8387b","publishedAt":1798372308338}
# 营收: {"id":"b17379ca-8b7d-4a55-a4f4-6f41918c0e6e","title":"e2e 营收 BI 看板","dsl":"root = Stack([header, filters, kpiRow, lineCard, barPieRow, tableCard], \"column\", \"l\")\n$months = \"12\"\n$segment = \"all\"\ndatarevenue = Query(\"list_revenue\", {months: $months, segment: $segment}, {\"rows\":[],\"totalRevenue\":0,\"totalOrders\":0,\"arpu\":0}, 30)\nheader = InlineHeader(\"企业营收图表\", \"tool list_revenue · 契约字段驱动\")\nmonthOptions = [SelectItem(\"6\", \"近6个月\"), SelectItem(\"12\", \"近12个月\"), SelectItem(\"24\", \"近24个月\")]\nsegmentOptions = [SelectItem(\"all\", \"全部业务线\"), SelectItem(\"saas\", \"SaaS 订阅\"), SelectItem(\"cloud\", \"云基础设施\"), SelectItem(\"service\", \"专业服务\"), SelectItem(\"hardware\", \"智能硬件\")]\nfilters = Stack([monthsSelect, segmentSelect, refreshBtn], \"row\", \"m\")\nmonthsSelect = Select(\"months\", monthOptions, \"时间范围\", null, $months)\nsegmentSelect = Select(\"segment\", segmentOptions, \"业务线\", null, $segment)\nrefreshBtn = Button(\"立即刷新\", Action([@Run(datarevenue)]), \"secondary\")\nkpiRow = Stack([revenueCard, ordersCard, arpuCard, avgCard], \"row\", \"m\")\nrevenueCard = Card([TextContent(\"营收合计（万元）\", \"small\"), TextContent(\"\" + @Round(@Sum(datarevenue.rows.revenue), 1), \"large-heavy\")])\nordersCard = Card([TextContent(\"订单总量\", \"small\"), TextContent(\"\" + datarevenue.totalOrders, \"large-heavy\")])\narpuCard = Card([TextContent(\"客单价 ARPU（元）\", \"small\"), TextContent(\"\" + @Round(datarevenue.arpu, 2), \"large-heavy\")])\navgCard = Card([TextContent(\"行均营收（万元）\", \"small\"), TextContent(\"\" + @Round(@Avg(datarevenue.rows.revenue), 1), \"large-heavy\")])\nlineCard = Card([CardHeader(\"月度营收趋势\", \"华东大区 · 首个业务线\"), trendChart])\ntrendChart = LineChart(trendRows.month, [Series(\"营收（万元）\", trendRows.revenue)], \"natural\", \"月份\", \"营收（万元）\")\ntrendRows = @Filter(@Filter(datarevenue.rows, \"segment\", \"==\", firstSegment), \"region\", \"==\", \"华东\")\nfirstSegment = @First(datarevenue.rows.segment)\nbarPieRow = Stack([barCard, pieCard], \"row\", \"m\")\nbarCard = Card([CardHeader(\"业务线对比\", \"最新月份 · 全区域合计\"), bizBar])\nbizBar = BarChart([\"SaaS 订阅\", \"云基础设施\", \"专业服务\", \"智能硬件\"], [Series(\"营收（万元）\", [saasRev, cloudRev, serviceRev, hardwareRev])], \"grouped\", \"业务线\", \"营收（万元）\")\nsaasRev = @Sum(@Filter(latestRows, \"segment\", \"==\", \"saas\").revenue)\ncloudRev = @Sum(@Filter(latestRows, \"segment\", \"==\", \"cloud\").revenue)\nserviceRev = @Sum(@Filter(latestRows, \"segment\", \"==\", \"service\").revenue)\nhardwareRev = @Sum(@Filter(latestRows, \"segment\", \"==\", \"hardware\").revenue)\nlatestRows = @Filter(datarevenue.rows, \"month\", \"==\", latestMonth)\nlatestMonth = @Last(datarevenue.rows.month)\npieCard = Card([CardHeader(\"地区占比\", \"最新月份 · 营收占比\"), regionPie])\nregionPie = PieChart(regionSlices, null, \"donut\")\nregionSlices = [Slice(\"华东\", @Sum(@Filter(latestRows, \"region\", \"==\", \"华东\").revenue)), Slice(\"华北\", @Sum(@Filter(latestRows, \"region\", \"==\", \"华北\").revenue)), Slice(\"华南\", @Sum(@Filter(latestRows, \"region\", \"==\", \"华南\").revenue)), Slice(\"西部\", @Sum(@Filter(latestRows, \"region\", \"==\", \"西部\").revenue))]\ntableCard = Card([CardHeader(\"月度明细\", \"按契约字段投影渲染\"), revenueTable])\nrevenueTable = Table([monthCol, segmentCol, regionCol, revenueCol, ordersCol])\nmonthCol = Col(\"月份\", datarevenue.rows.month)\nsegmentCol = Col(\"业务线\", datarevenue.rows.segment)\nregionCol = Col(\"地区\", datarevenue.rows.region)\nrevenueCol = Col(\"营收（万元）\", datarevenue.rows.revenue, \"number\")\nordersCol = Col(\"订单量\", datarevenue.rows.orders, \"number\")","contractVersion":3,"projectionHash":"3586fb5f","publishedAt":1798372308527}
```

### 模拟数据自动识别（G 组）发现结果与 inventory 生成

```text
# /api/scenarios 发现: tickets(list_tickets,内置) | revenue(list_revenue,内置) | inventory(list_inventory,内置)
# inventory 契约管线报告:
🔧 契约管线报告 · MOCK_LLM 确定性生成
- 越权数据层剥离：2 条（$warehouse、datainventory） —— 数据层由契约模板注入
- autoFixed 确定性修复：0 处
- 无法识别字段：无
- validateLang：通过（0 错误，共 1 轮生成）
- 固化指纹：contractVersion 1 · projectionHash 082c4a83 · refreshInterval 30s · tool list_inventory
# inventory fullDsl（通用看板合成，节选前 14 行）:
root = Stack([datainventoryHeader, datainventoryFilters, datainventoryKpiRow, datainventoryTrendCard, datainventoryTableCard], "column", "l")
$warehouse = "all"
datainventory = Query("list_inventory", {warehouse: $warehouse}, {"rows":[],"totalSkus":0,"lowStock":0}, 30)
datainventoryHeader = InlineHeader("库存看板", "tool list_inventory · 契约字段驱动")
datainventoryWarehouseOptions = [SelectItem("all", "全部仓库"), SelectItem("SH01", "上海一号仓"), SelectItem("SH02", "上海二号仓"), SelectItem("BJ01", "北京一号仓"), SelectItem("CD01", "成都一号仓")]
datainventoryWarehouseSelect = Select("warehouse", datainventoryWarehouseOptions, "warehouse", null, $warehouse)
datainventoryRefreshBtn = Button("立即刷新", Action([@Run(datainventory)]), "secondary")
datainventoryWarehouseControl = FormControl("warehouse", datainventoryWarehouseSelect)
datainventoryFilters = Stack([datainventoryWarehouse, datainventoryRefreshBtn], "row", "m")
datainventoryTotalSkusCard = Card([CardHeader("totalSkus"), TextContent("" + datainventory.totalSkus, "large-heavy")])
datainventoryLowStockCard = Card([CardHeader("lowStock"), TextContent("" + datainventory.lowStock, "large-heavy")])
datainventoryStockSumCard = Card([CardHeader("stock 合计"), TextContent("" + @Sum(datainventory.rows.stock), "large-heavy")])
datainventoryKpiRow = Stack([datainventoryTotalSkusCard, datainventoryLowStockCard, datainventoryStockSumCard], "row", "m")
datainventoryTrendChart = LineChart(datainventory.rows.day, [Series("stock", datainventory.rows.stock)], "natural", "day")
```

### 固化记录（inventory，G 组）

```json
# 库存: {"id":"9d1305ff-9892-41a8-8112-c669dca0c093","title":"e2e 库存看板","dsl":"root = Stack([datainventoryHeader, datainventoryFilters, datainventoryKpiRow, datainventoryTrendCard, datainventoryTableCard], \"column\", \"l\")\n$warehouse = \"all\"\ndatainventory = Query(\"list_inventory\", {warehouse: $warehouse}, {\"rows\":[],\"totalSkus\":0,\"lowStock\":0}, 30)\ndatainventoryHeader = InlineHeader(\"库存看板\", \"tool list_inventory · 契约字段驱动\")\ndatainventoryWarehouseOptions = [SelectItem(\"all\", \"全部仓库\"), SelectItem(\"SH01\", \"上海一号仓\"), SelectItem(\"SH02\", \"上海二号仓\"), SelectItem(\"BJ01\", \"北京一号仓\"), SelectItem(\"CD01\", \"成都一号仓\")]\ndatainventoryWarehouseSelect = Select(\"warehouse\", datainventoryWarehouseOptions, \"warehouse\", null, $warehouse)\ndatainventoryRefreshBtn = Button(\"立即刷新\", Action([@Run(datainventory)]), \"secondary\")\ndatainventoryWarehouseControl = FormControl(\"warehouse\", datainventoryWarehouseSelect)\ndatainventoryFilters = Stack([datainventoryWarehouse, datainventoryRefreshBtn], \"row\", \"m\")\ndatainventoryTotalSkusCard = Card([CardHeader(\"totalSkus\"), TextContent(\"\" + datainventory.totalSkus, \"large-heavy\")])\ndatainventoryLowStockCard = Card([CardHeader(\"lowStock\"), TextContent(\"\" + datainventory.lowStock, \"large-heavy\")])\ndatainventoryStockSumCard = Card([CardHeader(\"stock 合计\"), TextContent(\"\" + @Sum(datainventory.rows.stock), \"large-heavy\")])\ndatainventoryKpiRow = Stack([datainventoryTotalSkusCard, datainventoryLowStockCard, datainventoryStockSumCard], \"row\", \"m\")\ndatainventoryTrendChart = LineChart(datainventory.rows.day, [Series(\"stock\", datainventory.rows.stock)], \"natural\", \"day\")\ndatainventoryTrendCard = Card([CardHeader(\"趋势\", \"按 day\"), datainventoryTrendChart])\ndatainventoryTable = Table([datainventorySkuCol, datainventoryNameCol, datainventoryStockCol, datainventoryWarehouseCol, datainventoryDayCol])\ndatainventoryTableCard = Card([CardHeader(\"库存看板 明细\", \"按契约字段投影渲染\"), datainventoryTable])\ndatainventorySkuCol = Col(\"sku\", datainventory.rows.sku)\ndatainventoryNameCol = Col(\"name\", datainventory.rows.name)\ndatainventoryStockCol = Col(\"stock\", datainventory.rows.stock, \"number\")\ndatainventoryWarehouseCol = Col(\"warehouse\", datainventory.rows.warehouse)\ndatainventoryDayCol = Col(\"day\", datainventory.rows.day)","contractVersion":1,"projectionHash":"082c4a83","publishedAt":1798372323186}
```

### 适配器两次取数（经计数代理，投影后 x 侧形状）

```text
# 工单第一次: {"rows":[{"title":"视频会议杂音","day":"2026-12-27T11:51:47.822Z","amount":1431.98,"status":"open"},{"title":"键盘进水失灵","day":"2026-12-27T11:51:47.009Z","amount":1521.65,"status":"open"},{"title":"内部 Wiki 无法登录","day":"2026-12-27T11:51:46.200Z","amount":2482.47,"status":"open"},{"title":"VPN 连接频繁掉线","day":"2
# 工单 3.5s 后: {"rows":[{"title":"键盘进水失灵","day":"2026-12-27T11:51:51.855Z","amount":4535.14,"status":"open"},{"title":"办公软件许可证过期","day":"2026-12-27T11:51:51.054Z","amount":1987.24,"status":"open"},{"title":"门禁权限申请","day":"2026-12-27T11:51:50.244Z","amount":4280.58,"status":"open"},{"title":"键盘进水失灵","day":"2026-12-
# 营收第一次: {"rows":[{"month":"2026-01","segment":"cloud","region":"华东","revenue":109.09,"orders":6},{"month":"2026-01","segment":"cloud","region":"华北","revenue":230.83,"orders":13},{"month":"2026-01","segment":"cloud","region":"华南","revenue":181.06,"orders":10},{"month":"2026-01","segment":"cloud","region":"西部
# 营收 3.5s 后: {"rows":[{"month":"2026-01","segment":"cloud","region":"华东","revenue":109.09,"orders":6},{"month":"2026-01","segment":"cloud","region":"华北","revenue":230.83,"orders":13},{"month":"2026-01","segment":"cloud","region":"华南","revenue":181.06,"orders":10},{"month":"2026-01","segment":"cloud","region":"西部
# 库存第一次（mock JSON 静态数据）: {"rows":[{"sku":"SKU-1001","name":"27寸4K显示器","stock":86,"warehouse":"SH01","day":"2026-12-26T09:40:00Z"},{"sku":"SKU-1002","name":"机械键盘（红轴）","stock":12,"warehouse":"SH01","day":"2026-12-26T09:45:00Z"},{"sku":"SKU-1003","name":"无线会议麦克风","stock":45,"warehouse":"SH02","day":"2026-12-26T10:05:00Z"},{"sk
# 库存 mock 热更新后: mock 文件热更新：首行 stock 86 → 209；lowStock → 99
# 代理观测请求: /api/v1/tickets?days=7&status=open , /api/v1/tickets?days=7&status=open
# 工单后端时变: total 5 → 9；新工单 TCK-0028（subject=邮箱收不到外部邮件）
# 营收后端时变: 当月 total_revenue 1033.02 → 1196.14；arpu 85373.55 → 87951.47
```

### 指纹一致性（三契约各自计算）

- 工单：脚本独立计算 projectionHash = `4ec8387b`；/api/chat 报告 = `4ec8387b`；/api/publish 持久化 = `4ec8387b`
- 营收：脚本独立计算 projectionHash = `3586fb5f`；/api/chat 报告 = `3586fb5f`；/api/publish 持久化 = `3586fb5f`
- 库存：脚本独立计算 projectionHash = `082c4a83`；/api/scenarios = `082c4a83`；/api/publish 持久化 = `082c4a83`

## 营收场景人工验证清单（新增，按顺序操作）

| # | 验收点 | 操作步骤 | 预期现象 |
| --- | --- | --- | --- |
| 1 | 场景入口 | 打开前台首页，看对话区顶部 | ThreadHeader 左侧有两个场景按钮「工单看板 / 企业营收 BI」，当前选中项高亮；starters 快捷指令随场景切换 |
| 2 | 营收生成 | 切到「企业营收 BI」，点快捷指令「企业营收 BI」 | 时间线显示「剥离 3 条越权数据层 · autoFixed 修复 1 处（rev_amount -> revenue）」；对话内渲染多图表看板（趋势线/业务线柱状/地区饼图/KPI/明细表，方案 A 为 defaults 静态值） |
| 3 | 草稿画布（方案 B） | 看右侧画布 | 画布以营收契约 fixture 静态渲染同一份 DSL（画布头显示 契约 v3 · 营收 projectionHash · list_revenue） |
| 4 | 收藏固化 | 点「★ 收藏固化」 | 收藏列表出现营收条目；与工单条目并存（按 DSL 工具名各自过闸门） |
| 5 | 营收大屏 | 打开营收收藏条目 /published/[id] | 徽标「● 最后刷新 hh:mm:ss」「轮询 30s」「REST 基址」「工具 list_revenue」「契约 v3 · 营收 hash」；表格为真实后端数据（月份/业务线/地区/营收/订单量五列） |
| 6 | 30s 周期刷新 | 停留约 35~65 秒 | 「最后刷新」角标每 30 秒更新；当月行营收/订单量随后端每 5 秒新订单增长，地区占比饼图微移，ARPU 随重算变化 |
| 7 | 筛选联动 | 在大屏切换「时间范围/业务线」下拉 | Query 参数随 $months/$segment 变化重查（行数变为 N 月 × 4 地区）；点「立即刷新」按钮立即重取（@Run 强制 invalidate） |

## 模拟数据自动识别人工验证清单（G 组新增：人工补充场景 → 免改码免重启生效）

| # | 验收点 | 操作步骤 | 预期现象 |
| --- | --- | --- | --- |
| 1 | 内置范本 | 打开前台首页 | 场景切换器含「工单看板 / 企业营收 BI / 库存看板」三个按钮；切到「库存看板」出现「生成库存看板」提问模板（通用场景自动生成） |
| 2 | 库存生成 | 切到「库存看板」，点快捷指令「库存看板」 | 时间线显示「剥离 2 条越权数据层 · autoFixed 修复 0 处 · 校验通过（1 轮）」；对话内渲染通用看板（仓库筛选下拉 + KPI 卡 + 趋势图 + 明细表 + 立即刷新按钮） |
| 3 | 固化与大屏 | 点「★ 收藏固化」→ 打开 /published/[id] | 徽标「工具 list_inventory」「轮询 30s」；表格为 mock-data/list_inventory.json 真实数据（sku/name/stock/warehouse/day 五列，14 行） |
| 4 | mock 数据热更新 | 编辑 demo/backend/mock-data/list_inventory.json（如改某行 stock_qty），保存后等待 ≤30s | 下个轮询周期大屏即反映新值（mtime 缓存重读，无需重启任何进程） |
| 5 | 人工补充新场景 | 复制 inventory 两文件改名（如 contracts/assets.contract.json + mock-data/list_assets.json，改 tool/字段），**刷新浏览器** | 场景切换器自动出现新场景按钮 + 提问模板；生成→固化→大屏轮询全链路可用（不改代码、不重启） |

> 机制不变性备注：模拟数据自动识别复用同一条 契约扫描（validateContract）→ compileContract → 官方 generateSystemPrompt → 生成闭环 → 固化闸门 → 适配器轮询 管线；新增仅为契约文件 + mock 数据文件 + 通用看板合成器（generateGenericDashboard）。

> 机制不变性备注：营收场景与工单场景共用同一条 compileContract → 官方 generateSystemPrompt → 生成闭环 → 固化闸门 → 适配器轮询管线；新增仅为一份契约 JSON + 场景入口路由。

---

# E2E 验证报告 —— 轮次 5：模拟数据自动识别扩展（契约自动发现 + inventory 示例场景）

- 执行脚本：`node demo/e2e.mjs`（仓库根目录；零第三方依赖）
- 执行时间：2026/12/27 20:44:51 · Node v22.20.0 · win32
- 端口（env 覆盖，不传即默认 3000/3999/3998）：前台 3002 / 后台 4003 / 计数代理 4004
- 验证对象：`demo/backend`（工单 + 营收双端点 + 通用 mock 端点）+ `packages/lang-core` 契约模块 + `demo/frontend`（契约自动发现多场景）
- 本章覆盖：既有工单/营收场景断言全部保持通过；营收场景断言（生成仅白名单字段/autoFixed 修复、publish 固化、收藏页经适配器真实命中营收端点、两次取数数据变化）
- 本章新增（G 组）：模拟数据自动识别 —— /api/scenarios 契约自动发现 inventory、场景切换器三场景 SSR、未知场景 400、inventory 通用看板生成（仅白名单字段且 validateLang 过）、固化、适配器命中 /api/v1/mock/list_inventory 真实数据、修改 mock JSON 后下一取数反映变化（热更新）
- 结果：**149/149 断言通过**

## 执行的命令（本轮实际端口）

```bash
pnpm --filter @openuidev/lang-core run build        # A/冒烟：构建源码版契约模块
node demo/backend/server.mjs                       # B/冒烟：外部业务 REST（主链路 TICK_MS=800 加速）
pnpm --dir demo/frontend dev                       # C/冒烟：前台（主链路 MOCK_LLM=1 PORT=3002 TICKET_BACKEND=http://127.0.0.1:4003）
curl -X POST http://localhost:3002/api/chat -H 'Content-Type: application/json' \
  -d '{"messages":[{"role":"user","content":"做一个工单看板：…"}]}'
  # 营收场景：-d '{"scenario":"revenue","messages":[{"role":"user","content":"做一个企业营收 BI 大屏：…"}]}'
curl -X POST http://localhost:3002/api/publish ...  # D/D2：固化（dsl + contractVersion=3 + 各场景 projectionHash）
curl http://localhost:3002/api/published          # D/D2：收藏列表（含两场景记录）
curl http://localhost:3002/api/scenarios         # G：契约自动发现（tickets/revenue/inventory…）
# E/E2：契约适配器（compileContract + 注入 fetch）经计数代理（127.0.0.1:4004）命中 demo/backend
curl 'http://127.0.0.1:4003/api/v1/tickets?days=7&status=open'   # 工单后端直查对照
curl 'http://127.0.0.1:4003/api/v1/revenue?months=12&segment=all'  # 营收后端直查对照
curl 'http://127.0.0.1:4003/api/v1/mock/list_inventory'  # G：通用 mock 端点（读 mock-data/list_inventory.json）
```

## 断言结果（149/149）

### A. 构建准备（pnpm --filter @openuidev/lang-core run build）
- [PASS] 3002/4003/4004 端口空闲（无残留进程） — env 覆盖：E2E_FRONTEND_PORT=3002 E2E_BACKEND_PORT=4003 E2E_PROXY_PORT=4004
- [PASS] demo/frontend 依赖已安装（node_modules/@openuidev/lang-core link 可用） — D:\MyCode\OpenSource\openuix\demo\frontend\node_modules\@openuidev\lang-core\dist\index.mjs
- [PASS] pnpm --filter @openuidev/lang-core run build 退出码 0 — ℹ [ESM] 21 files, total: 1.06 MB | ✔ Build complete in 2152ms
### B. demo/backend（TICK_MS=800 加速演化）
- [PASS] demo/backend 启动监听 4003
- [PASS] GET / 服务自描述 200 — {"service":"ticket-system-demo","version":1,"description":"外部业务系统 REST demo（工单 + 企业营收 BI，数据随时演化，用于演示 OpenUI 收藏页动态刷新）","e
- [PASS] GET /api/v1/tickets: 顶层键严格 {list,meta}
- [PASS] GET /api/v1/tickets: meta.total === list.length — total=24 len=24
- [PASS] GET /api/v1/tickets: 工单键严格 {id,subject,created_at,amount,status} 且类型合法
- [PASS] GET /api/v1/tickets: list 按 created_at 倒序
- [PASS] GET /api/v1/tickets?days=7&status=open: 顶层键严格 {list,meta}
- [PASS] GET /api/v1/tickets?days=7&status=open: meta.total === list.length — total=4 len=4
- [PASS] GET /api/v1/tickets?days=7&status=open: 工单键严格 {id,subject,created_at,amount,status} 且类型合法
- [PASS] GET /api/v1/tickets?days=7&status=open: list 按 created_at 倒序
- [PASS] status 过滤真实生效：open 与 closed 不相交且并集 = 全量 — open=6 closed=18 all=24
- [PASS] open 视图全部 status=open
- [PASS] days 窗口嵌套：days=1 ⊆ days=7 ⊆ 全量 — d1=1 d7=6 all=24
- [PASS] 组合过滤 = days ∩ status 交集 — combo=4
- [PASS] days=0 → 400 invalid_parameter
- [PASS] status=OPEN（大小写敏感）→ 400 invalid_parameter
- [PASS] GET /api/v1/revenue: 顶层键严格 {records,meta}
- [PASS] GET /api/v1/revenue: meta 严格 {total_rows,total_revenue,total_orders,arpu} 且 total_rows === records.length — total_rows=384 len=384
- [PASS] GET /api/v1/revenue: 记录键严格 {stat_month,biz_line,region_name,rev_amount,ord_cnt} 且类型合法
- [PASS] 营收无过滤: 网格完备（24 月 × 4 业务线 × 4 地区 = 384 行） — len=384
- [PASS] GET /api/v1/revenue?months=6&segment=saas: 顶层键严格 {records,meta}
- [PASS] GET /api/v1/revenue?months=6&segment=saas: meta 严格 {total_rows,total_revenue,total_orders,arpu} 且 total_rows === records.length — total_rows=24 len=24
- [PASS] GET /api/v1/revenue?months=6&segment=saas: 记录键严格 {stat_month,biz_line,region_name,rev_amount,ord_cnt} 且类型合法
- [PASS] 营收过滤: months=6&segment=saas → 6 月 × 4 地区 = 24 行且全部 saas — len=24
- [PASS] 营收 months=0 → 400 invalid_parameter
- [PASS] 营收 segment=SAAS（大小写敏感）→ 400 invalid_parameter
- [PASS] 时变性：两次调用 total 增长 — 4 → 8
- [PASS] 时变性：出现新工单 id（最新在前） — new=TCK-0028
- [PASS] 时变性：响应内容不同
- [PASS] 营收时变性：当月 total_revenue 增长（新订单推高） — 1005.24 → 1185.34
- [PASS] 营收时变性：两次调用响应不同
### C. demo/frontend 启动（pnpm --dir demo/frontend dev，MOCK_LLM=1，端口 3002）
- [PASS] 前端 dev 就绪（/api/published 200，冷启动 .data 为空） — http://127.0.0.1:3002
- [PASS] GET / 200
- [PASS] 首页 SSR 包含 demo-shell 布局根
- [PASS] 首页 SSR 含双场景入口（工单看板 / 企业营收 BI）
- [PASS] POST /api/chat 200（text/event-stream）
- [PASS] SSE 含 RUN_FINISHED 且无 RUN_ERROR
- [PASS] autoFixed 修复演示生效（summary：subject -> title） — ✅ 契约管线：剥离 2 条越权数据层 · autoFixed 修复 1 处（subject -> title） · 校验通过（1 轮）
- [PASS] summary 报告越权数据层剥离 2 条 — ✅ 契约管线：剥离 2 条越权数据层 · autoFixed 修复 1 处（subject -> title） · 校验通过（1 轮）
- [PASS] summary 校验通过（1 轮）
- [PASS] 契约管线报告：autoFixed 确定性修复 1 处
- [PASS] 契约管线报告：剥离 $days、data 两条越权语句
- [PASS] 契约管线报告：validateLang 通过（0 错误）
- [PASS] 契约管线报告：contractVersion 3 + refreshInterval 30s
- [PASS] 报告 projectionHash 与脚本独立计算一致 — report=4ec8387b script=4ec8387b
- [PASS] fullDsl 已产出且 root 为首行 — root = Stack([header, filters, kpiRow, tableCard], "column", "l")
- [PASS] fullDsl 注入契约数据层模板（$声明 + Query + 30s 轮询）
- [PASS] 错误字段已修复：fullDsl 不含 data.rows.subject（后端字段名）
- [PASS] fullDsl 含白名单字段引用 data.rows.title
- [PASS] lang-core validateLang(fullDsl) 通过（仅白名单字段，0 违规）
### C2. 营收场景生成（POST /api/chat scenario=revenue，同一 compileContract + 官方 generateSystemPrompt 管线）
- [PASS] POST /api/chat（scenario=revenue）200（text/event-stream）
- [PASS] 营收 SSE 含 RUN_FINISHED 且无 RUN_ERROR
- [PASS] 营收 autoFixed 修复演示生效（summary：rev_amount -> revenue） — ✅ 契约管线：剥离 3 条越权数据层 · autoFixed 修复 1 处（rev_amount -> revenue） · 校验通过（1 轮）
- [PASS] 营收 summary 报告越权数据层剥离 3 条 — ✅ 契约管线：剥离 3 条越权数据层 · autoFixed 修复 1 处（rev_amount -> revenue） · 校验通过（1 轮）
- [PASS] 营收 summary 校验通过（1 轮）
- [PASS] 营收契约管线报告：剥离 $months、$segment、datarevenue 三条越权语句
- [PASS] 营收契约管线报告：autoFixed 确定性修复 1 处（rev_amount -> revenue）
- [PASS] 营收契约管线报告：validateLang 通过（0 错误）
- [PASS] 营收契约管线报告：contractVersion 3 + refreshInterval 30s + tool list_revenue
- [PASS] 营收报告 projectionHash 与脚本独立计算一致 — report=3586fb5f script=3586fb5f
- [PASS] 营收 fullDsl 已产出且 root 为首行 — root = Stack([header, filters, kpiRow, lineCard, barPieRow, tableCard], "column", "l")
- [PASS] 营收 fullDsl 注入契约数据层模板（$声明 + Query + 30s 轮询，变量名唯一化 datarevenue）
- [PASS] 营收错误字段已修复：fullDsl 不含 datarevenue.rows.rev_amount（后端字段名）
- [PASS] 营收 fullDsl 含白名单字段引用 datarevenue.rows.revenue / datarevenue.totalOrders / datarevenue.arpu
- [PASS] 营收 fullDsl 多图表组件齐备：LineChart+Series / BarChart / PieChart+Slice / Table+Col / Select 联动 / Button+@Run
- [PASS] lang-core validateLang(营收 fullDsl) 通过（仅白名单字段，0 违规）
### D. 固化闸门（POST /api/publish）与收藏列表
- [PASS] POST /api/publish（正确指纹）→ 201 — status=201
- [PASS] 持久化 DSL 文本与提交值逐字一致
- [PASS] 保存 contractVersion=3 + projectionHash
- [PASS] 错误 contractVersion → 409（S12 版本闸门） — {"error":"契约版本不一致（工具 list_tickets）：收到 2，当前 3，请重新生成后再固化"}
- [PASS] 错误 projectionHash → 409（S12 指纹闸门） — {"error":"接口契约已变更（工具 list_tickets，projectionHash deadbeef ≠ 4ec8387b），请重新生成后再固化"}
- [PASS] 非法字段路径 DSL → 422（S8 复检闸门） — {"error":"固化前复检未通过","errs":["非法字段路径: data.rows.hacker"]}
- [PASS] GET /api/published 收藏列表可获取且仅含本次固化记录 — items=1
### D2. 营收固化闸门（按 DSL 工具名路由到 revenue 契约）
- [PASS] POST /api/publish（营收 DSL + 营收指纹）→ 201 — status=201
- [PASS] 营收持久化 DSL 文本与提交值逐字一致
- [PASS] 营收保存 contractVersion=3 + 营收 projectionHash
- [PASS] 营收 DSL 配工单指纹 → 409（S12 按 DSL 工具名路由到 revenue 契约后指纹不匹配） — {"error":"接口契约已变更（工具 list_revenue，projectionHash 4ec8387b ≠ 3586fb5f），请重新生成后再固化"}
- [PASS] GET /api/published 收藏列表含两场景记录（工单 + 营收，新纪录在前） — items=2
### E. 收藏页数据路径（契约适配器 → 计数代理 → demo/backend）
- [PASS] 适配器返回投影形状 {rows,total} — rows,total
- [PASS] rows 非空 — rows=24
- [PASS] rows[].title/day/amount/status（x 侧字段，且 status=open 过滤生效） — {"title":"笔记本电池鼓包","day":"2026-12-27T12:45:17.487Z","amount":4666.06,"status":"open"}
- [PASS] 投影结果零 y 侧字段（无 subject/created_at）
- [PASS] total === rows.length（投影一致性） — total=24 rows=24
- [PASS] 适配器真实命中 demo/backend（代理观测到请求） — /api/v1/tickets?days=7&status=open
- [PASS] 周期取数：两次取数数据变化（响应不同）
- [PASS] 周期取数：行数增长（后端时变） — 24 → 27
- [PASS] 周期取数：最新工单出现（max(day) 更晚）
- [PASS] 适配器两次取数均命中后端（代理计数 ≥2） — count=2
- [PASS] GET /published/[id] 200
- [PASS] 收藏页 SSR 含标题 + 「最后刷新」角标 + 「轮询 30s」 — htmlLen=32551 命中title=true/最后刷新=true/轮询30s=true
- [PASS] 收藏页 SSR 含 REST 基址徽标（TICKET_BACKEND 注入）
- [PASS] GET /published/不存在 → 404
### E2. 营收收藏页数据路径（契约适配器 → 计数代理 → demo/backend /api/v1/revenue）
- [PASS] 营收适配器返回投影形状 {rows,totalRevenue,totalOrders,arpu} — rows,totalRevenue,totalOrders,arpu
- [PASS] 营收 rows 非空（12 月 × 4 业务线 × 4 地区 = 192 行） — rows=192
- [PASS] rows[].month/segment/region/revenue/orders（x 侧字段，网格完备） — {"month":"2026-01","segment":"cloud","region":"华东","revenue":243.37,"orders":15}
- [PASS] 营收投影结果零 y 侧字段（无 stat_month/biz_line/region_name/rev_amount/ord_cnt）
- [PASS] 营收投影一致性：totalRevenue === Σrevenue（±0.05） — meta=27719 Σ=27719
- [PASS] 营收投影一致性：totalOrders === Σorders — meta=2971 Σ=2971
- [PASS] 营收 ARPU === totalRevenue×10000/totalOrders（±0.05） — arpu=93298.55
- [PASS] 营收适配器真实命中 demo/backend（代理观测到请求） — /api/v1/tickets?days=7&status=open | /api/v1/tickets?days=7&status=open | /api/v1/revenue?months=12&segment=all
- [PASS] 营收适配器过滤真实生效：months=6&segment=saas → 24 行且全部 saas — rows=24
- [PASS] 营收适配器过滤请求被代理观测（/api/v1/revenue?months=6&segment=saas）
- [PASS] 营收周期取数：两次取数数据变化（响应不同）
- [PASS] 营收周期取数：当月营收增长（新订单推高） — 27719 → 27918.84
- [PASS] 营收适配器两次取数均命中后端（代理计数 ≥2） — count=3
- [PASS] GET /published/[营收 id] 200
- [PASS] 营收收藏页 SSR 含标题 + 「最后刷新」角标 + 「轮询 30s」 — htmlLen=39645 命中title=true/最后刷新=true/轮询30s=true
- [PASS] 营收收藏页 SSR 含 REST 基址 + 「工具 list_revenue」路由徽标
- [PASS] 营收收藏页 SSR 实际渲染多图表组件树（趋势/业务线对比/地区占比卡片标题可见） — 命中 趋势=true/业务线=true/地区=true
### G. 模拟数据自动识别（/api/scenarios 发现 + inventory 生成/固化/取数/热更新）
- [PASS] GET /api/scenarios 200 且返回场景数组 — status=200
- [PASS] /api/scenarios 发现三场景（tickets/revenue/inventory） — tickets,revenue,inventory
- [PASS] inventory 场景信息一致（tool list_inventory · builtIn · 轮询 30s · 契约 v1 + projectionHash 同源） — {"id":"inventory","title":"库存看板","tool":"list_inventory","description":"契约工具 list_inventory · GET /api/v1/mock/list_inventory · 轮询 30s","builtIn":true,"refreshI
- [PASS] 首页 SSR 场景切换器含三场景入口（工单看板 / 企业营收 BI / 库存看板）
- [PASS] POST /api/chat 未知场景 → 400（按发现列表校验） — status=400
- [PASS] POST /api/chat（scenario=inventory）200（text/event-stream）
- [PASS] inventory SSE 含 RUN_FINISHED 且无 RUN_ERROR
- [PASS] inventory summary 报告越权数据层剥离 2 条（$warehouse、datainventory） — ✅ 契约管线：剥离 2 条越权数据层 · autoFixed 修复 0 处 · 校验通过（1 轮）
- [PASS] inventory summary 校验通过（1 轮） — ✅ 契约管线：剥离 2 条越权数据层 · autoFixed 修复 0 处 · 校验通过（1 轮）
- [PASS] inventory fullDsl 已产出且 root 为首行 — root = Stack([datainventoryHeader, datainventoryFilters, datainventoryKpiRow, datainventoryTrendCard, datainventoryTableCard], "column", "l")
- [PASS] inventory fullDsl 注入契约数据层模板（$warehouse + Query + 30s 轮询）
- [PASS] inventory 仅白名单字段：fullDsl 不含 y 侧字段名（sku_id/item_name/stock_qty/warehouse_loc/updated_at）
- [PASS] inventory 通用看板组件齐备（Table+Col / LineChart+Series / KPI 卡 / Select+FormControl / Button+@Run / @Sum）
- [PASS] lang-core validateLang(inventory fullDsl) 通过（仅白名单字段，0 违规）
- [PASS] POST /api/publish（inventory DSL + inventory 指纹）→ 201 — status=201
- [PASS] inventory 持久化 DSL 文本与提交值逐字一致
- [PASS] inventory 适配器返回投影形状 {rows,totalSkus,lowStock} — rows,totalSkus,lowStock
- [PASS] inventory rows 来自 mock JSON（14 行且 x 侧字段 sku/name/stock/warehouse/day） — rows=14
- [PASS] inventory 标量与 mock JSON 一致（totalSkus=14 且 lowStock 为整数） — totalSkus=14 lowStock=5
- [PASS] inventory 适配器真实命中 /api/v1/mock/list_inventory（代理观测） — /api/v1/tickets?days=7&status=open | /api/v1/tickets?days=7&status=open | /api/v1/revenue?months=12&segment=all | /api/v1/revenue?months=6&segment=saas | /api/v1/revenue?months=12&segment=all | /api/v1/mock/list_inventory?warehouse=all
- [PASS] mock JSON 修改后下一取数反映变化（首行 stock +123 且 lowStock=99，无需重启） — stock=209 lowStock=99
- [PASS] GET /published/[inventory id] 200
- [PASS] inventory 收藏页 SSR 含「工具 list_inventory」路由徽标 +「轮询 30s」+ 标题
- [PASS] inventory 收藏页 SSR 实际渲染通用看板组件树（KPI 卡标题 + 明细卡片标题可见）
### F. 全新启动冒烟（冷启动 + 健康检查 + 干净关闭）
- [PASS] 主链路进程已全部退出（3002/4003/4004 释放）
- [PASS] [README 步骤1] lang-core build 退出码 0
- [PASS] [README 步骤2] node demo/backend/server.mjs 冷启动监听 4003
- [PASS] [README 步骤3a] pnpm --dir demo/frontend install 退出码 0 — [WARN] The "pnpm" field in package.json is no longer read by pnpm. The following keys were ignored: "pnpm.onlyBuiltDependencies". See https://pnpm.io/settings for the new home of each setting.
- [PASS] [README 步骤3b] pnpm --dir demo/frontend dev 冷启动就绪（全量重编译） — http://127.0.0.1:3002
- [PASS] 冷启动零状态：收藏库为空（无残留状态依赖） — items=0
- [PASS] 前端健康检查：GET / 200
- [PASS] 后端健康检查：GET /api/v1/tickets 200 且形状合法
- [PASS] 后端健康检查：GET /api/v1/revenue 200 且形状合法（双场景端点共存）
- [PASS] 后端健康检查：GET / 服务自描述 200
- [PASS] 冒烟后干净关闭（3002/4003 端口释放，无残留进程）
- [PASS] 无残留状态：.data 不存在（e2e 临时数据已清理）
- [PASS] 无残留编译缓存：.next-e2e 不存在（默认 .next 未被触碰）

## 关键输出片段

### 工单场景 /api/chat 契约管线报告（节选）

```text
🔧 契约管线报告 · MOCK_LLM 确定性生成
- 越权数据层剥离：2 条（$days、data） —— 数据层由契约模板注入
- autoFixed 确定性修复：1 处（subject -> title）
- 无法识别字段：无
- validateLang：通过（0 错误，共 1 轮生成）
- 固化指纹：contractVersion 3 · projectionHash 4ec8387b · refreshInterval 30s · tool list_tickets
```

### 营收场景 /api/chat 契约管线报告（节选）

```text
🔧 契约管线报告 · MOCK_LLM 确定性生成
- 越权数据层剥离：3 条（$months、$segment、datarevenue） —— 数据层由契约模板注入
- autoFixed 确定性修复：1 处（rev_amount -> revenue）
- 无法识别字段：无
- validateLang：通过（0 错误，共 1 轮生成）
- 固化指纹：contractVersion 3 · projectionHash 3586fb5f · refreshInterval 30s · tool list_revenue
```

### 营收 fullDsl（修复后 + 注入数据层，节选）

```text
root = Stack([header, filters, kpiRow, lineCard, barPieRow, tableCard], "column", "l")
$months = "12"
$segment = "all"
datarevenue = Query("list_revenue", {months: $months, segment: $segment}, {"rows":[],"totalRevenue":0,"totalOrders":0,"arpu":0}, 30)
header = InlineHeader("企业营收图表", "tool list_revenue · 契约字段驱动")
monthOptions = [SelectItem("6", "近6个月"), SelectItem("12", "近12个月"), SelectItem("24", "近24个月")]
segmentOptions = [SelectItem("all", "全部业务线"), SelectItem("saas", "SaaS 订阅"), SelectItem("cloud", "云基础设施"), SelectItem("service", "专业服务"), SelectItem("hardware", "智能硬件")]
filters = Stack([monthsSelect, segmentSelect, refreshBtn], "row", "m")
monthsSelect = Select("months", monthOptions, "时间范围", null, $months)
segmentSelect = Select("segment", segmentOptions, "业务线", null, $segment)
refreshBtn = Button("立即刷新", Action([@Run(datarevenue)]), "secondary")
kpiRow = Stack([revenueCard, ordersCard, arpuCard, avgCard], "row", "m")
revenueCard = Card([TextContent("营收合计（万元）", "small"), TextContent("" + @Round(@Sum(datarevenue.rows.revenue), 1), "large-heavy")])
ordersCard = Card([TextContent("订单总量", "small"), TextContent("" + datarevenue.totalOrders, "large-heavy")])
arpuCard = Card([TextContent("客单价 ARPU（元）", "small"), TextContent("" + @Round(datarevenue.arpu, 2), "large-heavy")])
avgCard = Card([TextContent("行均营收（万元）", "small"), TextContent("" + @Round(@Avg(datarevenue.rows.revenue), 1), "large-heavy")])
lineCard = Card([CardHeader("月度营收趋势", "华东大区 · 首个业务线"), trendChart])
trendChart = LineChart(trendRows.month, [Series("营收（万元）", trendRows.revenue)], "natural", "月份", "营收（万元）")
```

### 固化记录（两场景）

```json
# 工单: {"id":"6824b496-0e04-4279-ad60-7500ed561692","title":"e2e 验证看板","dsl":"root = Stack([header, filters, kpiRow, tableCard], \"column\", \"l\")\n$days = \"7\"\n$status = \"open\"\ndata = Query(\"list_tickets\", {days: $days, status: $status}, {\"rows\":[],\"total\":0}, 30)\nheader = InlineHeader(\"工单看板\", \"tool list_tickets · 契约字段驱动\")\ndayOptions = [SelectItem(\"7\", \"近7天\"), SelectItem(\"30\", \"近30天\")]\nstatusOptions = [SelectItem(\"open\", \"未处理\"), SelectItem(\"closed\", \"已关闭\")]\nfilters = Stack([daysSelect, statusSelect], \"row\", \"m\")\ndaysSelect = Select(\"days\", dayOptions, \"时间范围\", null, $days)\nstatusSelect = Select(\"status\", statusOptions, \"状态\", null, $status)\nkpiRow = Stack([totalCard, openCard, sumCard], \"row\", \"m\")\ntotalCard = Card([TextContent(\"工单总数\", \"small\"), TextContent(\"\" + data.total, \"large-heavy\")])\nopenCard = Card([TextContent(\"未处理数量\", \"small\"), TextContent(\"\" + @Count(@Filter(data.rows, \"status\", \"==\", \"open\")), \"large-heavy\")])\nsumCard = Card([TextContent(\"金额合计\", \"small\"), TextContent(\"\" + @Sum(data.rows.amount), \"large-heavy\")])\ntableCard = Card([CardHeader(\"工单明细\", \"按契约字段投影渲染\"), ticketTable])\nticketTable = Table([titleCol, dayCol, amountCol, statusCol])\ntitleCol = Col(\"主题\", data.rows.title)\ndayCol = Col(\"创建时间\", data.rows.day)\namountCol = Col(\"金额\", data.rows.amount, \"number\")\nstatusCol = Col(\"状态\", statusTags)\nstatusTags = @Each(data.rows, \"t\", Tag(t.status, null, \"sm\", t.status == \"open\" ? \"success\" : \"danger\"))","contractVersion":3,"projectionHash":"4ec8387b","publishedAt":1798375517878}
# 营收: {"id":"25e6c431-fa3e-4867-a698-81bed883280e","title":"e2e 营收 BI 看板","dsl":"root = Stack([header, filters, kpiRow, lineCard, barPieRow, tableCard], \"column\", \"l\")\n$months = \"12\"\n$segment = \"all\"\ndatarevenue = Query(\"list_revenue\", {months: $months, segment: $segment}, {\"rows\":[],\"totalRevenue\":0,\"totalOrders\":0,\"arpu\":0}, 30)\nheader = InlineHeader(\"企业营收图表\", \"tool list_revenue · 契约字段驱动\")\nmonthOptions = [SelectItem(\"6\", \"近6个月\"), SelectItem(\"12\", \"近12个月\"), SelectItem(\"24\", \"近24个月\")]\nsegmentOptions = [SelectItem(\"all\", \"全部业务线\"), SelectItem(\"saas\", \"SaaS 订阅\"), SelectItem(\"cloud\", \"云基础设施\"), SelectItem(\"service\", \"专业服务\"), SelectItem(\"hardware\", \"智能硬件\")]\nfilters = Stack([monthsSelect, segmentSelect, refreshBtn], \"row\", \"m\")\nmonthsSelect = Select(\"months\", monthOptions, \"时间范围\", null, $months)\nsegmentSelect = Select(\"segment\", segmentOptions, \"业务线\", null, $segment)\nrefreshBtn = Button(\"立即刷新\", Action([@Run(datarevenue)]), \"secondary\")\nkpiRow = Stack([revenueCard, ordersCard, arpuCard, avgCard], \"row\", \"m\")\nrevenueCard = Card([TextContent(\"营收合计（万元）\", \"small\"), TextContent(\"\" + @Round(@Sum(datarevenue.rows.revenue), 1), \"large-heavy\")])\nordersCard = Card([TextContent(\"订单总量\", \"small\"), TextContent(\"\" + datarevenue.totalOrders, \"large-heavy\")])\narpuCard = Card([TextContent(\"客单价 ARPU（元）\", \"small\"), TextContent(\"\" + @Round(datarevenue.arpu, 2), \"large-heavy\")])\navgCard = Card([TextContent(\"行均营收（万元）\", \"small\"), TextContent(\"\" + @Round(@Avg(datarevenue.rows.revenue), 1), \"large-heavy\")])\nlineCard = Card([CardHeader(\"月度营收趋势\", \"华东大区 · 首个业务线\"), trendChart])\ntrendChart = LineChart(trendRows.month, [Series(\"营收（万元）\", trendRows.revenue)], \"natural\", \"月份\", \"营收（万元）\")\ntrendRows = @Filter(@Filter(datarevenue.rows, \"segment\", \"==\", firstSegment), \"region\", \"==\", \"华东\")\nfirstSegment = @First(datarevenue.rows.segment)\nbarPieRow = Stack([barCard, pieCard], \"row\", \"m\")\nbarCard = Card([CardHeader(\"业务线对比\", \"最新月份 · 全区域合计\"), bizBar])\nbizBar = BarChart([\"SaaS 订阅\", \"云基础设施\", \"专业服务\", \"智能硬件\"], [Series(\"营收（万元）\", [saasRev, cloudRev, serviceRev, hardwareRev])], \"grouped\", \"业务线\", \"营收（万元）\")\nsaasRev = @Sum(@Filter(latestRows, \"segment\", \"==\", \"saas\").revenue)\ncloudRev = @Sum(@Filter(latestRows, \"segment\", \"==\", \"cloud\").revenue)\nserviceRev = @Sum(@Filter(latestRows, \"segment\", \"==\", \"service\").revenue)\nhardwareRev = @Sum(@Filter(latestRows, \"segment\", \"==\", \"hardware\").revenue)\nlatestRows = @Filter(datarevenue.rows, \"month\", \"==\", latestMonth)\nlatestMonth = @Last(datarevenue.rows.month)\npieCard = Card([CardHeader(\"地区占比\", \"最新月份 · 营收占比\"), regionPie])\nregionPie = PieChart(regionSlices, null, \"donut\")\nregionSlices = [Slice(\"华东\", @Sum(@Filter(latestRows, \"region\", \"==\", \"华东\").revenue)), Slice(\"华北\", @Sum(@Filter(latestRows, \"region\", \"==\", \"华北\").revenue)), Slice(\"华南\", @Sum(@Filter(latestRows, \"region\", \"==\", \"华南\").revenue)), Slice(\"西部\", @Sum(@Filter(latestRows, \"region\", \"==\", \"西部\").revenue))]\ntableCard = Card([CardHeader(\"月度明细\", \"按契约字段投影渲染\"), revenueTable])\nrevenueTable = Table([monthCol, segmentCol, regionCol, revenueCol, ordersCol])\nmonthCol = Col(\"月份\", datarevenue.rows.month)\nsegmentCol = Col(\"业务线\", datarevenue.rows.segment)\nregionCol = Col(\"地区\", datarevenue.rows.region)\nrevenueCol = Col(\"营收（万元）\", datarevenue.rows.revenue, \"number\")\nordersCol = Col(\"订单量\", datarevenue.rows.orders, \"number\")","contractVersion":3,"projectionHash":"3586fb5f","publishedAt":1798375518110}
```

### 模拟数据自动识别（G 组）发现结果与 inventory 生成

```text
# /api/scenarios 发现: tickets(list_tickets,内置) | revenue(list_revenue,内置) | inventory(list_inventory,内置)
# inventory 契约管线报告:
🔧 契约管线报告 · MOCK_LLM 确定性生成
- 越权数据层剥离：2 条（$warehouse、datainventory） —— 数据层由契约模板注入
- autoFixed 确定性修复：0 处
- 无法识别字段：无
- validateLang：通过（0 错误，共 1 轮生成）
- 固化指纹：contractVersion 1 · projectionHash 082c4a83 · refreshInterval 30s · tool list_inventory
# inventory fullDsl（通用看板合成，节选前 14 行）:
root = Stack([datainventoryHeader, datainventoryFilters, datainventoryKpiRow, datainventoryTrendCard, datainventoryTableCard], "column", "l")
$warehouse = "all"
datainventory = Query("list_inventory", {warehouse: $warehouse}, {"rows":[],"totalSkus":0,"lowStock":0}, 30)
datainventoryHeader = InlineHeader("库存看板", "tool list_inventory · 契约字段驱动")
datainventoryWarehouseOptions = [SelectItem("all", "全部仓库"), SelectItem("SH01", "上海一号仓"), SelectItem("SH02", "上海二号仓"), SelectItem("BJ01", "北京一号仓"), SelectItem("CD01", "成都一号仓")]
datainventoryWarehouseSelect = Select("warehouse", datainventoryWarehouseOptions, "warehouse", null, $warehouse)
datainventoryRefreshBtn = Button("立即刷新", Action([@Run(datainventory)]), "secondary")
datainventoryWarehouseControl = FormControl("warehouse", datainventoryWarehouseSelect)
datainventoryFilters = Stack([datainventoryWarehouse, datainventoryRefreshBtn], "row", "m")
datainventoryTotalSkusCard = Card([CardHeader("totalSkus"), TextContent("" + datainventory.totalSkus, "large-heavy")])
datainventoryLowStockCard = Card([CardHeader("lowStock"), TextContent("" + datainventory.lowStock, "large-heavy")])
datainventoryStockSumCard = Card([CardHeader("stock 合计"), TextContent("" + @Sum(datainventory.rows.stock), "large-heavy")])
datainventoryKpiRow = Stack([datainventoryTotalSkusCard, datainventoryLowStockCard, datainventoryStockSumCard], "row", "m")
datainventoryTrendChart = LineChart(datainventory.rows.day, [Series("stock", datainventory.rows.stock)], "natural", "day")
```

### 固化记录（inventory，G 组）

```json
# 库存: {"id":"da21aade-f0b2-4fac-a037-acaed3f77144","title":"e2e 库存看板","dsl":"root = Stack([datainventoryHeader, datainventoryFilters, datainventoryKpiRow, datainventoryTrendCard, datainventoryTableCard], \"column\", \"l\")\n$warehouse = \"all\"\ndatainventory = Query(\"list_inventory\", {warehouse: $warehouse}, {\"rows\":[],\"totalSkus\":0,\"lowStock\":0}, 30)\ndatainventoryHeader = InlineHeader(\"库存看板\", \"tool list_inventory · 契约字段驱动\")\ndatainventoryWarehouseOptions = [SelectItem(\"all\", \"全部仓库\"), SelectItem(\"SH01\", \"上海一号仓\"), SelectItem(\"SH02\", \"上海二号仓\"), SelectItem(\"BJ01\", \"北京一号仓\"), SelectItem(\"CD01\", \"成都一号仓\")]\ndatainventoryWarehouseSelect = Select(\"warehouse\", datainventoryWarehouseOptions, \"warehouse\", null, $warehouse)\ndatainventoryRefreshBtn = Button(\"立即刷新\", Action([@Run(datainventory)]), \"secondary\")\ndatainventoryWarehouseControl = FormControl(\"warehouse\", datainventoryWarehouseSelect)\ndatainventoryFilters = Stack([datainventoryWarehouse, datainventoryRefreshBtn], \"row\", \"m\")\ndatainventoryTotalSkusCard = Card([CardHeader(\"totalSkus\"), TextContent(\"\" + datainventory.totalSkus, \"large-heavy\")])\ndatainventoryLowStockCard = Card([CardHeader(\"lowStock\"), TextContent(\"\" + datainventory.lowStock, \"large-heavy\")])\ndatainventoryStockSumCard = Card([CardHeader(\"stock 合计\"), TextContent(\"\" + @Sum(datainventory.rows.stock), \"large-heavy\")])\ndatainventoryKpiRow = Stack([datainventoryTotalSkusCard, datainventoryLowStockCard, datainventoryStockSumCard], \"row\", \"m\")\ndatainventoryTrendChart = LineChart(datainventory.rows.day, [Series(\"stock\", datainventory.rows.stock)], \"natural\", \"day\")\ndatainventoryTrendCard = Card([CardHeader(\"趋势\", \"按 day\"), datainventoryTrendChart])\ndatainventoryTable = Table([datainventorySkuCol, datainventoryNameCol, datainventoryStockCol, datainventoryWarehouseCol, datainventoryDayCol])\ndatainventoryTableCard = Card([CardHeader(\"库存看板 明细\", \"按契约字段投影渲染\"), datainventoryTable])\ndatainventorySkuCol = Col(\"sku\", datainventory.rows.sku)\ndatainventoryNameCol = Col(\"name\", datainventory.rows.name)\ndatainventoryStockCol = Col(\"stock\", datainventory.rows.stock, \"number\")\ndatainventoryWarehouseCol = Col(\"warehouse\", datainventory.rows.warehouse)\ndatainventoryDayCol = Col(\"day\", datainventory.rows.day)","contractVersion":1,"projectionHash":"082c4a83","publishedAt":1798375533933}
```

### 适配器两次取数（经计数代理，投影后 x 侧形状）

```text
# 工单第一次: {"rows":[{"title":"笔记本电池鼓包","day":"2026-12-27T12:45:17.487Z","amount":4666.06,"status":"open"},{"title":"内部 Wiki 无法登录","day":"2026-12-27T12:45:16.675Z","amount":2016.1,"status":"open"},{"title":"键盘进水失灵","day":"2026-12-27T12:45:15.865Z","amount":3180.53,"status":"open"},{"title":"门禁权限申请","day":"2026-
# 工单 3.5s 后: {"rows":[{"title":"考勤系统补签","day":"2026-12-27T12:45:21.541Z","amount":396.16,"status":"open"},{"title":"VPN 连接频繁掉线","day":"2026-12-27T12:45:20.725Z","amount":3835.5,"status":"open"},{"title":"打印机无法识别墨盒","day":"2026-12-27T12:45:19.913Z","amount":999.65,"status":"open"},{"title":"门禁权限申请","day":"2026-12
# 营收第一次: {"rows":[{"month":"2026-01","segment":"cloud","region":"华东","revenue":243.37,"orders":15},{"month":"2026-01","segment":"cloud","region":"华北","revenue":76.96,"orders":5},{"month":"2026-01","segment":"cloud","region":"华南","revenue":147.09,"orders":8},{"month":"2026-01","segment":"cloud","region":"西部",
# 营收 3.5s 后: {"rows":[{"month":"2026-01","segment":"cloud","region":"华东","revenue":243.37,"orders":15},{"month":"2026-01","segment":"cloud","region":"华北","revenue":76.96,"orders":5},{"month":"2026-01","segment":"cloud","region":"华南","revenue":147.09,"orders":8},{"month":"2026-01","segment":"cloud","region":"西部",
# 库存第一次（mock JSON 静态数据）: {"rows":[{"sku":"SKU-1001","name":"27寸4K显示器","stock":86,"warehouse":"SH01","day":"2026-12-26T09:40:00Z"},{"sku":"SKU-1002","name":"机械键盘（红轴）","stock":12,"warehouse":"SH01","day":"2026-12-26T09:45:00Z"},{"sku":"SKU-1003","name":"无线会议麦克风","stock":45,"warehouse":"SH02","day":"2026-12-26T10:05:00Z"},{"sk
# 库存 mock 热更新后: mock 文件热更新：首行 stock 86 → 209；lowStock → 99
# 代理观测请求: /api/v1/tickets?days=7&status=open , /api/v1/tickets?days=7&status=open
# 工单后端时变: total 4 → 8；新工单 TCK-0028（subject=打印机无法识别墨盒）
# 营收后端时变: 当月 total_revenue 1005.24 → 1185.34；arpu 81726.83 → 84667.14
```

### 指纹一致性（三契约各自计算）

- 工单：脚本独立计算 projectionHash = `4ec8387b`；/api/chat 报告 = `4ec8387b`；/api/publish 持久化 = `4ec8387b`
- 营收：脚本独立计算 projectionHash = `3586fb5f`；/api/chat 报告 = `3586fb5f`；/api/publish 持久化 = `3586fb5f`
- 库存：脚本独立计算 projectionHash = `082c4a83`；/api/scenarios = `082c4a83`；/api/publish 持久化 = `082c4a83`

## 营收场景人工验证清单（新增，按顺序操作）

| # | 验收点 | 操作步骤 | 预期现象 |
| --- | --- | --- | --- |
| 1 | 场景入口 | 打开前台首页，看对话区顶部 | ThreadHeader 左侧有两个场景按钮「工单看板 / 企业营收 BI」，当前选中项高亮；starters 快捷指令随场景切换 |
| 2 | 营收生成 | 切到「企业营收 BI」，点快捷指令「企业营收 BI」 | 时间线显示「剥离 3 条越权数据层 · autoFixed 修复 1 处（rev_amount -> revenue）」；对话内渲染多图表看板（趋势线/业务线柱状/地区饼图/KPI/明细表，方案 A 为 defaults 静态值） |
| 3 | 草稿画布（方案 B） | 看右侧画布 | 画布以营收契约 fixture 静态渲染同一份 DSL（画布头显示 契约 v3 · 营收 projectionHash · list_revenue） |
| 4 | 收藏固化 | 点「★ 收藏固化」 | 收藏列表出现营收条目；与工单条目并存（按 DSL 工具名各自过闸门） |
| 5 | 营收大屏 | 打开营收收藏条目 /published/[id] | 徽标「● 最后刷新 hh:mm:ss」「轮询 30s」「REST 基址」「工具 list_revenue」「契约 v3 · 营收 hash」；表格为真实后端数据（月份/业务线/地区/营收/订单量五列） |
| 6 | 30s 周期刷新 | 停留约 35~65 秒 | 「最后刷新」角标每 30 秒更新；当月行营收/订单量随后端每 5 秒新订单增长，地区占比饼图微移，ARPU 随重算变化 |
| 7 | 筛选联动 | 在大屏切换「时间范围/业务线」下拉 | Query 参数随 $months/$segment 变化重查（行数变为 N 月 × 4 地区）；点「立即刷新」按钮立即重取（@Run 强制 invalidate） |

## 模拟数据自动识别人工验证清单（G 组新增：人工补充场景 → 免改码免重启生效）

| # | 验收点 | 操作步骤 | 预期现象 |
| --- | --- | --- | --- |
| 1 | 内置范本 | 打开前台首页 | 场景切换器含「工单看板 / 企业营收 BI / 库存看板」三个按钮；切到「库存看板」出现「生成库存看板」提问模板（通用场景自动生成） |
| 2 | 库存生成 | 切到「库存看板」，点快捷指令「库存看板」 | 时间线显示「剥离 2 条越权数据层 · autoFixed 修复 0 处 · 校验通过（1 轮）」；对话内渲染通用看板（仓库筛选下拉 + KPI 卡 + 趋势图 + 明细表 + 立即刷新按钮） |
| 3 | 固化与大屏 | 点「★ 收藏固化」→ 打开 /published/[id] | 徽标「工具 list_inventory」「轮询 30s」；表格为 mock-data/list_inventory.json 真实数据（sku/name/stock/warehouse/day 五列，14 行） |
| 4 | mock 数据热更新 | 编辑 demo/backend/mock-data/list_inventory.json（如改某行 stock_qty），保存后等待 ≤30s | 下个轮询周期大屏即反映新值（mtime 缓存重读，无需重启任何进程） |
| 5 | 人工补充新场景 | 复制 inventory 两文件改名（如 contracts/assets.contract.json + mock-data/list_assets.json，改 tool/字段），**刷新浏览器** | 场景切换器自动出现新场景按钮 + 提问模板；生成→固化→大屏轮询全链路可用（不改代码、不重启） |

> 机制不变性备注：模拟数据自动识别复用同一条 契约扫描（validateContract）→ compileContract → 官方 generateSystemPrompt → 生成闭环 → 固化闸门 → 适配器轮询 管线；新增仅为契约文件 + mock 数据文件 + 通用看板合成器（generateGenericDashboard）。

> 机制不变性备注：营收场景与工单场景共用同一条 compileContract → 官方 generateSystemPrompt → 生成闭环 → 固化闸门 → 适配器轮询管线；新增仅为一份契约 JSON + 场景入口路由。

---

# E2E 验证报告 —— 轮次 6：模拟数据自动识别扩展（契约自动发现 + inventory 示例场景）

- 执行脚本：`node demo/e2e.mjs`（仓库根目录；零第三方依赖）
- 执行时间：2026/12/27 22:23:19 · Node v22.20.0 · win32
- 端口（env 覆盖，不传即默认 3000/3999/3998）：前台 3002 / 后台 4003 / 计数代理 4004
- 验证对象：`demo/backend`（工单 + 营收双端点 + 通用 mock 端点）+ `packages/lang-core` 契约模块 + `demo/frontend`（契约自动发现多场景）
- 本章覆盖：既有工单/营收场景断言全部保持通过；营收场景断言（生成仅白名单字段/autoFixed 修复、publish 固化、收藏页经适配器真实命中营收端点、两次取数数据变化）
- 本章新增（G 组）：模拟数据自动识别 —— /api/scenarios 契约自动发现 inventory、场景切换器三场景 SSR、未知场景 400、inventory 通用看板生成（仅白名单字段且 validateLang 过）、固化、适配器命中 /api/v1/mock/list_inventory 真实数据、修改 mock JSON 后下一取数反映变化（热更新）
- 结果：**149/149 断言通过**

## 执行的命令（本轮实际端口）

```bash
pnpm --filter @openuidev/lang-core run build        # A/冒烟：构建源码版契约模块
node demo/backend/server.mjs                       # B/冒烟：外部业务 REST（主链路 TICK_MS=800 加速）
pnpm --dir demo/frontend dev                       # C/冒烟：前台（主链路 MOCK_LLM=1 PORT=3002 TICKET_BACKEND=http://127.0.0.1:4003）
curl -X POST http://localhost:3002/api/chat -H 'Content-Type: application/json' \
  -d '{"messages":[{"role":"user","content":"做一个工单看板：…"}]}'
  # 营收场景：-d '{"scenario":"revenue","messages":[{"role":"user","content":"做一个企业营收 BI 大屏：…"}]}'
curl -X POST http://localhost:3002/api/publish ...  # D/D2：固化（dsl + contractVersion=3 + 各场景 projectionHash）
curl http://localhost:3002/api/published          # D/D2：收藏列表（含两场景记录）
curl http://localhost:3002/api/scenarios         # G：契约自动发现（tickets/revenue/inventory…）
# E/E2：契约适配器（compileContract + 注入 fetch）经计数代理（127.0.0.1:4004）命中 demo/backend
curl 'http://127.0.0.1:4003/api/v1/tickets?days=7&status=open'   # 工单后端直查对照
curl 'http://127.0.0.1:4003/api/v1/revenue?months=12&segment=all'  # 营收后端直查对照
curl 'http://127.0.0.1:4003/api/v1/mock/list_inventory'  # G：通用 mock 端点（读 mock-data/list_inventory.json）
```

## 断言结果（149/149）

### A. 构建准备（pnpm --filter @openuidev/lang-core run build）
- [PASS] 3002/4003/4004 端口空闲（无残留进程） — env 覆盖：E2E_FRONTEND_PORT=3002 E2E_BACKEND_PORT=4003 E2E_PROXY_PORT=4004
- [PASS] demo/frontend 依赖已安装（node_modules/@openuidev/lang-core link 可用） — D:\MyCode\OpenSource\openuix\demo\frontend\node_modules\@openuidev\lang-core\dist\index.mjs
- [PASS] pnpm --filter @openuidev/lang-core run build 退出码 0 —   - rolldown-plugin-dts:resolver (27%) | See https://rolldown.rs/options/checks#plugintimings for more details.
### B. demo/backend（TICK_MS=800 加速演化）
- [PASS] demo/backend 启动监听 4003
- [PASS] GET / 服务自描述 200 — {"service":"ticket-system-demo","version":1,"description":"外部业务系统 REST demo（工单 + 企业营收 BI，数据随时演化，用于演示 OpenUI 收藏页动态刷新）","e
- [PASS] GET /api/v1/tickets: 顶层键严格 {list,meta}
- [PASS] GET /api/v1/tickets: meta.total === list.length — total=24 len=24
- [PASS] GET /api/v1/tickets: 工单键严格 {id,subject,created_at,amount,status} 且类型合法
- [PASS] GET /api/v1/tickets: list 按 created_at 倒序
- [PASS] GET /api/v1/tickets?days=7&status=open: 顶层键严格 {list,meta}
- [PASS] GET /api/v1/tickets?days=7&status=open: meta.total === list.length — total=5 len=5
- [PASS] GET /api/v1/tickets?days=7&status=open: 工单键严格 {id,subject,created_at,amount,status} 且类型合法
- [PASS] GET /api/v1/tickets?days=7&status=open: list 按 created_at 倒序
- [PASS] status 过滤真实生效：open 与 closed 不相交且并集 = 全量 — open=9 closed=15 all=24
- [PASS] open 视图全部 status=open
- [PASS] days 窗口嵌套：days=1 ⊆ days=7 ⊆ 全量 — d1=1 d7=6 all=24
- [PASS] 组合过滤 = days ∩ status 交集 — combo=5
- [PASS] days=0 → 400 invalid_parameter
- [PASS] status=OPEN（大小写敏感）→ 400 invalid_parameter
- [PASS] GET /api/v1/revenue: 顶层键严格 {records,meta}
- [PASS] GET /api/v1/revenue: meta 严格 {total_rows,total_revenue,total_orders,arpu} 且 total_rows === records.length — total_rows=384 len=384
- [PASS] GET /api/v1/revenue: 记录键严格 {stat_month,biz_line,region_name,rev_amount,ord_cnt} 且类型合法
- [PASS] 营收无过滤: 网格完备（24 月 × 4 业务线 × 4 地区 = 384 行） — len=384
- [PASS] GET /api/v1/revenue?months=6&segment=saas: 顶层键严格 {records,meta}
- [PASS] GET /api/v1/revenue?months=6&segment=saas: meta 严格 {total_rows,total_revenue,total_orders,arpu} 且 total_rows === records.length — total_rows=24 len=24
- [PASS] GET /api/v1/revenue?months=6&segment=saas: 记录键严格 {stat_month,biz_line,region_name,rev_amount,ord_cnt} 且类型合法
- [PASS] 营收过滤: months=6&segment=saas → 6 月 × 4 地区 = 24 行且全部 saas — len=24
- [PASS] 营收 months=0 → 400 invalid_parameter
- [PASS] 营收 segment=SAAS（大小写敏感）→ 400 invalid_parameter
- [PASS] 时变性：两次调用 total 增长 — 5 → 9
- [PASS] 时变性：出现新工单 id（最新在前） — new=TCK-0028
- [PASS] 时变性：响应内容不同
- [PASS] 营收时变性：当月 total_revenue 增长（新订单推高） — 1019.61 → 1235.96
- [PASS] 营收时变性：两次调用响应不同
### C. demo/frontend 启动（pnpm --dir demo/frontend dev，MOCK_LLM=1，端口 3002）
- [PASS] 前端 dev 就绪（/api/published 200，冷启动 .data 为空） — http://127.0.0.1:3002
- [PASS] GET / 200
- [PASS] 首页 SSR 包含 demo-shell 布局根
- [PASS] 首页 SSR 含双场景入口（工单看板 / 企业营收 BI）
- [PASS] POST /api/chat 200（text/event-stream）
- [PASS] SSE 含 RUN_FINISHED 且无 RUN_ERROR
- [PASS] autoFixed 修复演示生效（summary：subject -> title） — ✅ 契约管线：剥离 2 条越权数据层 · autoFixed 修复 1 处（subject -> title） · 校验通过（1 轮）
- [PASS] summary 报告越权数据层剥离 2 条 — ✅ 契约管线：剥离 2 条越权数据层 · autoFixed 修复 1 处（subject -> title） · 校验通过（1 轮）
- [PASS] summary 校验通过（1 轮）
- [PASS] 契约管线报告：autoFixed 确定性修复 1 处
- [PASS] 契约管线报告：剥离 $days、data 两条越权语句
- [PASS] 契约管线报告：validateLang 通过（0 错误）
- [PASS] 契约管线报告：contractVersion 3 + refreshInterval 30s
- [PASS] 报告 projectionHash 与脚本独立计算一致 — report=4ec8387b script=4ec8387b
- [PASS] fullDsl 已产出且 root 为首行 — root = Stack([header, filters, kpiRow, tableCard], "column", "l")
- [PASS] fullDsl 注入契约数据层模板（$声明 + Query + 30s 轮询）
- [PASS] 错误字段已修复：fullDsl 不含 data.rows.subject（后端字段名）
- [PASS] fullDsl 含白名单字段引用 data.rows.title
- [PASS] lang-core validateLang(fullDsl) 通过（仅白名单字段，0 违规）
### C2. 营收场景生成（POST /api/chat scenario=revenue，同一 compileContract + 官方 generateSystemPrompt 管线）
- [PASS] POST /api/chat（scenario=revenue）200（text/event-stream）
- [PASS] 营收 SSE 含 RUN_FINISHED 且无 RUN_ERROR
- [PASS] 营收 autoFixed 修复演示生效（summary：rev_amount -> revenue） — ✅ 契约管线：剥离 3 条越权数据层 · autoFixed 修复 1 处（rev_amount -> revenue） · 校验通过（1 轮）
- [PASS] 营收 summary 报告越权数据层剥离 3 条 — ✅ 契约管线：剥离 3 条越权数据层 · autoFixed 修复 1 处（rev_amount -> revenue） · 校验通过（1 轮）
- [PASS] 营收 summary 校验通过（1 轮）
- [PASS] 营收契约管线报告：剥离 $months、$segment、datarevenue 三条越权语句
- [PASS] 营收契约管线报告：autoFixed 确定性修复 1 处（rev_amount -> revenue）
- [PASS] 营收契约管线报告：validateLang 通过（0 错误）
- [PASS] 营收契约管线报告：contractVersion 3 + refreshInterval 30s + tool list_revenue
- [PASS] 营收报告 projectionHash 与脚本独立计算一致 — report=3586fb5f script=3586fb5f
- [PASS] 营收 fullDsl 已产出且 root 为首行 — root = Stack([header, filters, kpiRow, lineCard, barPieRow, tableCard], "column", "l")
- [PASS] 营收 fullDsl 注入契约数据层模板（$声明 + Query + 30s 轮询，变量名唯一化 datarevenue）
- [PASS] 营收错误字段已修复：fullDsl 不含 datarevenue.rows.rev_amount（后端字段名）
- [PASS] 营收 fullDsl 含白名单字段引用 datarevenue.rows.revenue / datarevenue.totalOrders / datarevenue.arpu
- [PASS] 营收 fullDsl 多图表组件齐备：LineChart+Series / BarChart / PieChart+Slice / Table+Col / Select 联动 / Button+@Run
- [PASS] lang-core validateLang(营收 fullDsl) 通过（仅白名单字段，0 违规）
### D. 固化闸门（POST /api/publish）与收藏列表
- [PASS] POST /api/publish（正确指纹）→ 201 — status=201
- [PASS] 持久化 DSL 文本与提交值逐字一致
- [PASS] 保存 contractVersion=3 + projectionHash
- [PASS] 错误 contractVersion → 409（S12 版本闸门） — {"error":"契约版本不一致（工具 list_tickets）：收到 2，当前 3，请重新生成后再固化"}
- [PASS] 错误 projectionHash → 409（S12 指纹闸门） — {"error":"接口契约已变更（工具 list_tickets，projectionHash deadbeef ≠ 4ec8387b），请重新生成后再固化"}
- [PASS] 非法字段路径 DSL → 422（S8 复检闸门） — {"error":"固化前复检未通过","errs":["非法字段路径: data.rows.hacker"]}
- [PASS] GET /api/published 收藏列表可获取且仅含本次固化记录 — items=1
### D2. 营收固化闸门（按 DSL 工具名路由到 revenue 契约）
- [PASS] POST /api/publish（营收 DSL + 营收指纹）→ 201 — status=201
- [PASS] 营收持久化 DSL 文本与提交值逐字一致
- [PASS] 营收保存 contractVersion=3 + 营收 projectionHash
- [PASS] 营收 DSL 配工单指纹 → 409（S12 按 DSL 工具名路由到 revenue 契约后指纹不匹配） — {"error":"接口契约已变更（工具 list_revenue，projectionHash 4ec8387b ≠ 3586fb5f），请重新生成后再固化"}
- [PASS] GET /api/published 收藏列表含两场景记录（工单 + 营收，新纪录在前） — items=2
### E. 收藏页数据路径（契约适配器 → 计数代理 → demo/backend）
- [PASS] 适配器返回投影形状 {rows,total} — rows,total
- [PASS] rows 非空 — rows=47
- [PASS] rows[].title/day/amount/status（x 侧字段，且 status=open 过滤生效） — {"title":"门禁权限申请","day":"2026-12-27T14:24:14.392Z","amount":2001.26,"status":"open"}
- [PASS] 投影结果零 y 侧字段（无 subject/created_at）
- [PASS] total === rows.length（投影一致性） — total=47 rows=47
- [PASS] 适配器真实命中 demo/backend（代理观测到请求） — /api/v1/tickets?days=7&status=open
- [PASS] 周期取数：两次取数数据变化（响应不同）
- [PASS] 周期取数：行数增长（后端时变） — 47 → 50
- [PASS] 周期取数：最新工单出现（max(day) 更晚）
- [PASS] 适配器两次取数均命中后端（代理计数 ≥2） — count=2
- [PASS] GET /published/[id] 200
- [PASS] 收藏页 SSR 含标题 + 「最后刷新」角标 + 「轮询 30s」 — htmlLen=32551 命中title=true/最后刷新=true/轮询30s=true
- [PASS] 收藏页 SSR 含 REST 基址徽标（TICKET_BACKEND 注入）
- [PASS] GET /published/不存在 → 404
### E2. 营收收藏页数据路径（契约适配器 → 计数代理 → demo/backend /api/v1/revenue）
- [PASS] 营收适配器返回投影形状 {rows,totalRevenue,totalOrders,arpu} — rows,totalRevenue,totalOrders,arpu
- [PASS] 营收 rows 非空（12 月 × 4 业务线 × 4 地区 = 192 行） — rows=192
- [PASS] rows[].month/segment/region/revenue/orders（x 侧字段，网格完备） — {"month":"2026-01","segment":"cloud","region":"华东","revenue":149.23,"orders":8}
- [PASS] 营收投影结果零 y 侧字段（无 stat_month/biz_line/region_name/rev_amount/ord_cnt）
- [PASS] 营收投影一致性：totalRevenue === Σrevenue（±0.05） — meta=26691.89 Σ=26691.890000000003
- [PASS] 营收投影一致性：totalOrders === Σorders — meta=2755 Σ=2755
- [PASS] 营收 ARPU === totalRevenue×10000/totalOrders（±0.05） — arpu=96885.26
- [PASS] 营收适配器真实命中 demo/backend（代理观测到请求） — /api/v1/tickets?days=7&status=open | /api/v1/tickets?days=7&status=open | /api/v1/revenue?months=12&segment=all
- [PASS] 营收适配器过滤真实生效：months=6&segment=saas → 24 行且全部 saas — rows=24
- [PASS] 营收适配器过滤请求被代理观测（/api/v1/revenue?months=6&segment=saas）
- [PASS] 营收周期取数：两次取数数据变化（响应不同）
- [PASS] 营收周期取数：当月营收增长（新订单推高） — 26691.89 → 26889.32
- [PASS] 营收适配器两次取数均命中后端（代理计数 ≥2） — count=3
- [PASS] GET /published/[营收 id] 200
- [PASS] 营收收藏页 SSR 含标题 + 「最后刷新」角标 + 「轮询 30s」 — htmlLen=39645 命中title=true/最后刷新=true/轮询30s=true
- [PASS] 营收收藏页 SSR 含 REST 基址 + 「工具 list_revenue」路由徽标
- [PASS] 营收收藏页 SSR 实际渲染多图表组件树（趋势/业务线对比/地区占比卡片标题可见） — 命中 趋势=true/业务线=true/地区=true
### G. 模拟数据自动识别（/api/scenarios 发现 + inventory 生成/固化/取数/热更新）
- [PASS] GET /api/scenarios 200 且返回场景数组 — status=200
- [PASS] /api/scenarios 发现三场景（tickets/revenue/inventory） — tickets,revenue,inventory
- [PASS] inventory 场景信息一致（tool list_inventory · builtIn · 轮询 30s · 契约 v1 + projectionHash 同源） — {"id":"inventory","title":"库存看板","tool":"list_inventory","description":"契约工具 list_inventory · GET /api/v1/mock/list_inventory · 轮询 30s","builtIn":true,"refreshI
- [PASS] 首页 SSR 场景切换器含三场景入口（工单看板 / 企业营收 BI / 库存看板）
- [PASS] POST /api/chat 未知场景 → 400（按发现列表校验） — status=400
- [PASS] POST /api/chat（scenario=inventory）200（text/event-stream）
- [PASS] inventory SSE 含 RUN_FINISHED 且无 RUN_ERROR
- [PASS] inventory summary 报告越权数据层剥离 2 条（$warehouse、datainventory） — ✅ 契约管线：剥离 2 条越权数据层 · autoFixed 修复 0 处 · 校验通过（1 轮）
- [PASS] inventory summary 校验通过（1 轮） — ✅ 契约管线：剥离 2 条越权数据层 · autoFixed 修复 0 处 · 校验通过（1 轮）
- [PASS] inventory fullDsl 已产出且 root 为首行 — root = Stack([datainventoryHeader, datainventoryFilters, datainventoryKpiRow, datainventoryTrendCard, datainventoryTableCard], "column", "l")
- [PASS] inventory fullDsl 注入契约数据层模板（$warehouse + Query + 30s 轮询）
- [PASS] inventory 仅白名单字段：fullDsl 不含 y 侧字段名（sku_id/item_name/stock_qty/warehouse_loc/updated_at）
- [PASS] inventory 通用看板组件齐备（Table+Col / LineChart+Series / KPI 卡 / Select+FormControl / Button+@Run / @Sum）
- [PASS] lang-core validateLang(inventory fullDsl) 通过（仅白名单字段，0 违规）
- [PASS] POST /api/publish（inventory DSL + inventory 指纹）→ 201 — status=201
- [PASS] inventory 持久化 DSL 文本与提交值逐字一致
- [PASS] inventory 适配器返回投影形状 {rows,totalSkus,lowStock} — rows,totalSkus,lowStock
- [PASS] inventory rows 来自 mock JSON（14 行且 x 侧字段 sku/name/stock/warehouse/day） — rows=14
- [PASS] inventory 标量与 mock JSON 一致（totalSkus=14 且 lowStock 为整数） — totalSkus=14 lowStock=5
- [PASS] inventory 适配器真实命中 /api/v1/mock/list_inventory（代理观测） — /api/v1/tickets?days=7&status=open | /api/v1/tickets?days=7&status=open | /api/v1/revenue?months=12&segment=all | /api/v1/revenue?months=6&segment=saas | /api/v1/revenue?months=12&segment=all | /api/v1/mock/list_inventory?warehouse=all
- [PASS] mock JSON 修改后下一取数反映变化（首行 stock +123 且 lowStock=99，无需重启） — stock=209 lowStock=99
- [PASS] GET /published/[inventory id] 200
- [PASS] inventory 收藏页 SSR 含「工具 list_inventory」路由徽标 +「轮询 30s」+ 标题
- [PASS] inventory 收藏页 SSR 实际渲染通用看板组件树（KPI 卡标题 + 明细卡片标题可见）
### F. 全新启动冒烟（冷启动 + 健康检查 + 干净关闭）
- [PASS] 主链路进程已全部退出（3002/4003/4004 释放）
- [PASS] [README 步骤1] lang-core build 退出码 0
- [PASS] [README 步骤2] node demo/backend/server.mjs 冷启动监听 4003
- [PASS] [README 步骤3a] pnpm --dir demo/frontend install 退出码 0 — [WARN] The "pnpm" field in package.json is no longer read by pnpm. The following keys were ignored: "pnpm.onlyBuiltDependencies". See https://pnpm.io/settings for the new home of each setting.
- [PASS] [README 步骤3b] pnpm --dir demo/frontend dev 冷启动就绪（全量重编译） — http://127.0.0.1:3002
- [PASS] 冷启动零状态：收藏库为空（无残留状态依赖） — items=0
- [PASS] 前端健康检查：GET / 200
- [PASS] 后端健康检查：GET /api/v1/tickets 200 且形状合法
- [PASS] 后端健康检查：GET /api/v1/revenue 200 且形状合法（双场景端点共存）
- [PASS] 后端健康检查：GET / 服务自描述 200
- [PASS] 冒烟后干净关闭（3002/4003 端口释放，无残留进程）
- [PASS] 无残留状态：.data 不存在（e2e 临时数据已清理）
- [PASS] 无残留编译缓存：.next-e2e 不存在（默认 .next 未被触碰）

## 关键输出片段

### 工单场景 /api/chat 契约管线报告（节选）

```text
🔧 契约管线报告 · MOCK_LLM 确定性生成
- 越权数据层剥离：2 条（$days、data） —— 数据层由契约模板注入
- autoFixed 确定性修复：1 处（subject -> title）
- 无法识别字段：无
- validateLang：通过（0 错误，共 1 轮生成）
- 固化指纹：contractVersion 3 · projectionHash 4ec8387b · refreshInterval 30s · tool list_tickets
```

### 营收场景 /api/chat 契约管线报告（节选）

```text
🔧 契约管线报告 · MOCK_LLM 确定性生成
- 越权数据层剥离：3 条（$months、$segment、datarevenue） —— 数据层由契约模板注入
- autoFixed 确定性修复：1 处（rev_amount -> revenue）
- 无法识别字段：无
- validateLang：通过（0 错误，共 1 轮生成）
- 固化指纹：contractVersion 3 · projectionHash 3586fb5f · refreshInterval 30s · tool list_revenue
```

### 营收 fullDsl（修复后 + 注入数据层，节选）

```text
root = Stack([header, filters, kpiRow, lineCard, barPieRow, tableCard], "column", "l")
$months = "12"
$segment = "all"
datarevenue = Query("list_revenue", {months: $months, segment: $segment}, {"rows":[],"totalRevenue":0,"totalOrders":0,"arpu":0}, 30)
header = InlineHeader("企业营收图表", "tool list_revenue · 契约字段驱动")
monthOptions = [SelectItem("6", "近6个月"), SelectItem("12", "近12个月"), SelectItem("24", "近24个月")]
segmentOptions = [SelectItem("all", "全部业务线"), SelectItem("saas", "SaaS 订阅"), SelectItem("cloud", "云基础设施"), SelectItem("service", "专业服务"), SelectItem("hardware", "智能硬件")]
filters = Stack([monthsSelect, segmentSelect, refreshBtn], "row", "m")
monthsSelect = Select("months", monthOptions, "时间范围", null, $months)
segmentSelect = Select("segment", segmentOptions, "业务线", null, $segment)
refreshBtn = Button("立即刷新", Action([@Run(datarevenue)]), "secondary")
kpiRow = Stack([revenueCard, ordersCard, arpuCard, avgCard], "row", "m")
revenueCard = Card([TextContent("营收合计（万元）", "small"), TextContent("" + @Round(@Sum(datarevenue.rows.revenue), 1), "large-heavy")])
ordersCard = Card([TextContent("订单总量", "small"), TextContent("" + datarevenue.totalOrders, "large-heavy")])
arpuCard = Card([TextContent("客单价 ARPU（元）", "small"), TextContent("" + @Round(datarevenue.arpu, 2), "large-heavy")])
avgCard = Card([TextContent("行均营收（万元）", "small"), TextContent("" + @Round(@Avg(datarevenue.rows.revenue), 1), "large-heavy")])
lineCard = Card([CardHeader("月度营收趋势", "华东大区 · 首个业务线"), trendChart])
trendChart = LineChart(trendRows.month, [Series("营收（万元）", trendRows.revenue)], "natural", "月份", "营收（万元）")
```

### 固化记录（两场景）

```json
# 工单: {"id":"b3dfcca0-fe07-4d17-9fe3-3837f6215817","title":"e2e 验证看板","dsl":"root = Stack([header, filters, kpiRow, tableCard], \"column\", \"l\")\n$days = \"7\"\n$status = \"open\"\ndata = Query(\"list_tickets\", {days: $days, status: $status}, {\"rows\":[],\"total\":0}, 30)\nheader = InlineHeader(\"工单看板\", \"tool list_tickets · 契约字段驱动\")\ndayOptions = [SelectItem(\"7\", \"近7天\"), SelectItem(\"30\", \"近30天\")]\nstatusOptions = [SelectItem(\"open\", \"未处理\"), SelectItem(\"closed\", \"已关闭\")]\nfilters = Stack([daysSelect, statusSelect], \"row\", \"m\")\ndaysSelect = Select(\"days\", dayOptions, \"时间范围\", null, $days)\nstatusSelect = Select(\"status\", statusOptions, \"状态\", null, $status)\nkpiRow = Stack([totalCard, openCard, sumCard], \"row\", \"m\")\ntotalCard = Card([TextContent(\"工单总数\", \"small\"), TextContent(\"\" + data.total, \"large-heavy\")])\nopenCard = Card([TextContent(\"未处理数量\", \"small\"), TextContent(\"\" + @Count(@Filter(data.rows, \"status\", \"==\", \"open\")), \"large-heavy\")])\nsumCard = Card([TextContent(\"金额合计\", \"small\"), TextContent(\"\" + @Sum(data.rows.amount), \"large-heavy\")])\ntableCard = Card([CardHeader(\"工单明细\", \"按契约字段投影渲染\"), ticketTable])\nticketTable = Table([titleCol, dayCol, amountCol, statusCol])\ntitleCol = Col(\"主题\", data.rows.title)\ndayCol = Col(\"创建时间\", data.rows.day)\namountCol = Col(\"金额\", data.rows.amount, \"number\")\nstatusCol = Col(\"状态\", statusTags)\nstatusTags = @Each(data.rows, \"t\", Tag(t.status, null, \"sm\", t.status == \"open\" ? \"success\" : \"danger\"))","contractVersion":3,"projectionHash":"4ec8387b","publishedAt":1798381453843}
# 营收: {"id":"67165197-e10e-404f-9312-5fba0bd24e64","title":"e2e 营收 BI 看板","dsl":"root = Stack([header, filters, kpiRow, lineCard, barPieRow, tableCard], \"column\", \"l\")\n$months = \"12\"\n$segment = \"all\"\ndatarevenue = Query(\"list_revenue\", {months: $months, segment: $segment}, {\"rows\":[],\"totalRevenue\":0,\"totalOrders\":0,\"arpu\":0}, 30)\nheader = InlineHeader(\"企业营收图表\", \"tool list_revenue · 契约字段驱动\")\nmonthOptions = [SelectItem(\"6\", \"近6个月\"), SelectItem(\"12\", \"近12个月\"), SelectItem(\"24\", \"近24个月\")]\nsegmentOptions = [SelectItem(\"all\", \"全部业务线\"), SelectItem(\"saas\", \"SaaS 订阅\"), SelectItem(\"cloud\", \"云基础设施\"), SelectItem(\"service\", \"专业服务\"), SelectItem(\"hardware\", \"智能硬件\")]\nfilters = Stack([monthsSelect, segmentSelect, refreshBtn], \"row\", \"m\")\nmonthsSelect = Select(\"months\", monthOptions, \"时间范围\", null, $months)\nsegmentSelect = Select(\"segment\", segmentOptions, \"业务线\", null, $segment)\nrefreshBtn = Button(\"立即刷新\", Action([@Run(datarevenue)]), \"secondary\")\nkpiRow = Stack([revenueCard, ordersCard, arpuCard, avgCard], \"row\", \"m\")\nrevenueCard = Card([TextContent(\"营收合计（万元）\", \"small\"), TextContent(\"\" + @Round(@Sum(datarevenue.rows.revenue), 1), \"large-heavy\")])\nordersCard = Card([TextContent(\"订单总量\", \"small\"), TextContent(\"\" + datarevenue.totalOrders, \"large-heavy\")])\narpuCard = Card([TextContent(\"客单价 ARPU（元）\", \"small\"), TextContent(\"\" + @Round(datarevenue.arpu, 2), \"large-heavy\")])\navgCard = Card([TextContent(\"行均营收（万元）\", \"small\"), TextContent(\"\" + @Round(@Avg(datarevenue.rows.revenue), 1), \"large-heavy\")])\nlineCard = Card([CardHeader(\"月度营收趋势\", \"华东大区 · 首个业务线\"), trendChart])\ntrendChart = LineChart(trendRows.month, [Series(\"营收（万元）\", trendRows.revenue)], \"natural\", \"月份\", \"营收（万元）\")\ntrendRows = @Filter(@Filter(datarevenue.rows, \"segment\", \"==\", firstSegment), \"region\", \"==\", \"华东\")\nfirstSegment = @First(datarevenue.rows.segment)\nbarPieRow = Stack([barCard, pieCard], \"row\", \"m\")\nbarCard = Card([CardHeader(\"业务线对比\", \"最新月份 · 全区域合计\"), bizBar])\nbizBar = BarChart([\"SaaS 订阅\", \"云基础设施\", \"专业服务\", \"智能硬件\"], [Series(\"营收（万元）\", [saasRev, cloudRev, serviceRev, hardwareRev])], \"grouped\", \"业务线\", \"营收（万元）\")\nsaasRev = @Sum(@Filter(latestRows, \"segment\", \"==\", \"saas\").revenue)\ncloudRev = @Sum(@Filter(latestRows, \"segment\", \"==\", \"cloud\").revenue)\nserviceRev = @Sum(@Filter(latestRows, \"segment\", \"==\", \"service\").revenue)\nhardwareRev = @Sum(@Filter(latestRows, \"segment\", \"==\", \"hardware\").revenue)\nlatestRows = @Filter(datarevenue.rows, \"month\", \"==\", latestMonth)\nlatestMonth = @Last(datarevenue.rows.month)\npieCard = Card([CardHeader(\"地区占比\", \"最新月份 · 营收占比\"), regionPie])\nregionPie = PieChart(regionSlices, null, \"donut\")\nregionSlices = [Slice(\"华东\", @Sum(@Filter(latestRows, \"region\", \"==\", \"华东\").revenue)), Slice(\"华北\", @Sum(@Filter(latestRows, \"region\", \"==\", \"华北\").revenue)), Slice(\"华南\", @Sum(@Filter(latestRows, \"region\", \"==\", \"华南\").revenue)), Slice(\"西部\", @Sum(@Filter(latestRows, \"region\", \"==\", \"西部\").revenue))]\ntableCard = Card([CardHeader(\"月度明细\", \"按契约字段投影渲染\"), revenueTable])\nrevenueTable = Table([monthCol, segmentCol, regionCol, revenueCol, ordersCol])\nmonthCol = Col(\"月份\", datarevenue.rows.month)\nsegmentCol = Col(\"业务线\", datarevenue.rows.segment)\nregionCol = Col(\"地区\", datarevenue.rows.region)\nrevenueCol = Col(\"营收（万元）\", datarevenue.rows.revenue, \"number\")\nordersCol = Col(\"订单量\", datarevenue.rows.orders, \"number\")","contractVersion":3,"projectionHash":"3586fb5f","publishedAt":1798381454456}
```

### 模拟数据自动识别（G 组）发现结果与 inventory 生成

```text
# /api/scenarios 发现: tickets(list_tickets,内置) | revenue(list_revenue,内置) | inventory(list_inventory,内置)
# inventory 契约管线报告:
🔧 契约管线报告 · MOCK_LLM 确定性生成
- 越权数据层剥离：2 条（$warehouse、datainventory） —— 数据层由契约模板注入
- autoFixed 确定性修复：0 处
- 无法识别字段：无
- validateLang：通过（0 错误，共 1 轮生成）
- 固化指纹：contractVersion 1 · projectionHash 082c4a83 · refreshInterval 30s · tool list_inventory
# inventory fullDsl（通用看板合成，节选前 14 行）:
root = Stack([datainventoryHeader, datainventoryFilters, datainventoryKpiRow, datainventoryTrendCard, datainventoryTableCard], "column", "l")
$warehouse = "all"
datainventory = Query("list_inventory", {warehouse: $warehouse}, {"rows":[],"totalSkus":0,"lowStock":0}, 30)
datainventoryHeader = InlineHeader("库存看板", "tool list_inventory · 契约字段驱动")
datainventoryWarehouseOptions = [SelectItem("all", "全部仓库"), SelectItem("SH01", "上海一号仓"), SelectItem("SH02", "上海二号仓"), SelectItem("BJ01", "北京一号仓"), SelectItem("CD01", "成都一号仓")]
datainventoryWarehouseSelect = Select("warehouse", datainventoryWarehouseOptions, "warehouse", null, $warehouse)
datainventoryRefreshBtn = Button("立即刷新", Action([@Run(datainventory)]), "secondary")
datainventoryWarehouseControl = FormControl("warehouse", datainventoryWarehouseSelect)
datainventoryFilters = Stack([datainventoryWarehouse, datainventoryRefreshBtn], "row", "m")
datainventoryTotalSkusCard = Card([CardHeader("totalSkus"), TextContent("" + datainventory.totalSkus, "large-heavy")])
datainventoryLowStockCard = Card([CardHeader("lowStock"), TextContent("" + datainventory.lowStock, "large-heavy")])
datainventoryStockSumCard = Card([CardHeader("stock 合计"), TextContent("" + @Sum(datainventory.rows.stock), "large-heavy")])
datainventoryKpiRow = Stack([datainventoryTotalSkusCard, datainventoryLowStockCard, datainventoryStockSumCard], "row", "m")
datainventoryTrendChart = LineChart(datainventory.rows.day, [Series("stock", datainventory.rows.stock)], "natural", "day")
```

### 固化记录（inventory，G 组）

```json
# 库存: {"id":"613d9486-d2aa-424a-9a9c-442db1b20309","title":"e2e 库存看板","dsl":"root = Stack([datainventoryHeader, datainventoryFilters, datainventoryKpiRow, datainventoryTrendCard, datainventoryTableCard], \"column\", \"l\")\n$warehouse = \"all\"\ndatainventory = Query(\"list_inventory\", {warehouse: $warehouse}, {\"rows\":[],\"totalSkus\":0,\"lowStock\":0}, 30)\ndatainventoryHeader = InlineHeader(\"库存看板\", \"tool list_inventory · 契约字段驱动\")\ndatainventoryWarehouseOptions = [SelectItem(\"all\", \"全部仓库\"), SelectItem(\"SH01\", \"上海一号仓\"), SelectItem(\"SH02\", \"上海二号仓\"), SelectItem(\"BJ01\", \"北京一号仓\"), SelectItem(\"CD01\", \"成都一号仓\")]\ndatainventoryWarehouseSelect = Select(\"warehouse\", datainventoryWarehouseOptions, \"warehouse\", null, $warehouse)\ndatainventoryRefreshBtn = Button(\"立即刷新\", Action([@Run(datainventory)]), \"secondary\")\ndatainventoryWarehouseControl = FormControl(\"warehouse\", datainventoryWarehouseSelect)\ndatainventoryFilters = Stack([datainventoryWarehouse, datainventoryRefreshBtn], \"row\", \"m\")\ndatainventoryTotalSkusCard = Card([CardHeader(\"totalSkus\"), TextContent(\"\" + datainventory.totalSkus, \"large-heavy\")])\ndatainventoryLowStockCard = Card([CardHeader(\"lowStock\"), TextContent(\"\" + datainventory.lowStock, \"large-heavy\")])\ndatainventoryStockSumCard = Card([CardHeader(\"stock 合计\"), TextContent(\"\" + @Sum(datainventory.rows.stock), \"large-heavy\")])\ndatainventoryKpiRow = Stack([datainventoryTotalSkusCard, datainventoryLowStockCard, datainventoryStockSumCard], \"row\", \"m\")\ndatainventoryTrendChart = LineChart(datainventory.rows.day, [Series(\"stock\", datainventory.rows.stock)], \"natural\", \"day\")\ndatainventoryTrendCard = Card([CardHeader(\"趋势\", \"按 day\"), datainventoryTrendChart])\ndatainventoryTable = Table([datainventorySkuCol, datainventoryNameCol, datainventoryStockCol, datainventoryWarehouseCol, datainventoryDayCol])\ndatainventoryTableCard = Card([CardHeader(\"库存看板 明细\", \"按契约字段投影渲染\"), datainventoryTable])\ndatainventorySkuCol = Col(\"sku\", datainventory.rows.sku)\ndatainventoryNameCol = Col(\"name\", datainventory.rows.name)\ndatainventoryStockCol = Col(\"stock\", datainventory.rows.stock, \"number\")\ndatainventoryWarehouseCol = Col(\"warehouse\", datainventory.rows.warehouse)\ndatainventoryDayCol = Col(\"day\", datainventory.rows.day)","contractVersion":1,"projectionHash":"082c4a83","publishedAt":1798381480934}
```

### 适配器两次取数（经计数代理，投影后 x 侧形状）

```text
# 工单第一次: {"rows":[{"title":"门禁权限申请","day":"2026-12-27T14:24:14.392Z","amount":2001.26,"status":"open"},{"title":"内部 Wiki 无法登录","day":"2026-12-27T14:24:13.584Z","amount":4148.48,"status":"open"},{"title":"报销单审批流程卡住","day":"2026-12-27T14:24:12.773Z","amount":659.19,"status":"open"},{"title":"邮箱收不到外部邮件","day":"
# 工单 3.5s 后: {"rows":[{"title":"会议室预订系统报错","day":"2026-12-27T14:24:17.666Z","amount":1243.21,"status":"open"},{"title":"视频会议杂音","day":"2026-12-27T14:24:16.851Z","amount":413.19,"status":"open"},{"title":"邮箱收不到外部邮件","day":"2026-12-27T14:24:16.013Z","amount":2014.68,"status":"open"},{"title":"工牌补办","day":"2026-12-
# 营收第一次: {"rows":[{"month":"2026-01","segment":"cloud","region":"华东","revenue":149.23,"orders":8},{"month":"2026-01","segment":"cloud","region":"华北","revenue":238.38,"orders":12},{"month":"2026-01","segment":"cloud","region":"华南","revenue":330.53,"orders":16},{"month":"2026-01","segment":"cloud","region":"西部
# 营收 3.5s 后: {"rows":[{"month":"2026-01","segment":"cloud","region":"华东","revenue":149.23,"orders":8},{"month":"2026-01","segment":"cloud","region":"华北","revenue":238.38,"orders":12},{"month":"2026-01","segment":"cloud","region":"华南","revenue":330.53,"orders":16},{"month":"2026-01","segment":"cloud","region":"西部
# 库存第一次（mock JSON 静态数据）: {"rows":[{"sku":"SKU-1001","name":"27寸4K显示器","stock":86,"warehouse":"SH01","day":"2026-12-26T09:40:00Z"},{"sku":"SKU-1002","name":"机械键盘（红轴）","stock":12,"warehouse":"SH01","day":"2026-12-26T09:45:00Z"},{"sku":"SKU-1003","name":"无线会议麦克风","stock":45,"warehouse":"SH02","day":"2026-12-26T10:05:00Z"},{"sk
# 库存 mock 热更新后: mock 文件热更新：首行 stock 86 → 209；lowStock → 99
# 代理观测请求: /api/v1/tickets?days=7&status=open , /api/v1/tickets?days=7&status=open
# 工单后端时变: total 5 → 9；新工单 TCK-0028（subject=键盘进水失灵）
# 营收后端时变: 当月 total_revenue 1019.61 → 1235.96；arpu 91036.61 → 98876.8
```

### 指纹一致性（三契约各自计算）

- 工单：脚本独立计算 projectionHash = `4ec8387b`；/api/chat 报告 = `4ec8387b`；/api/publish 持久化 = `4ec8387b`
- 营收：脚本独立计算 projectionHash = `3586fb5f`；/api/chat 报告 = `3586fb5f`；/api/publish 持久化 = `3586fb5f`
- 库存：脚本独立计算 projectionHash = `082c4a83`；/api/scenarios = `082c4a83`；/api/publish 持久化 = `082c4a83`

## 营收场景人工验证清单（新增，按顺序操作）

| # | 验收点 | 操作步骤 | 预期现象 |
| --- | --- | --- | --- |
| 1 | 场景入口 | 打开前台首页，看对话区顶部 | ThreadHeader 左侧有两个场景按钮「工单看板 / 企业营收 BI」，当前选中项高亮；starters 快捷指令随场景切换 |
| 2 | 营收生成 | 切到「企业营收 BI」，点快捷指令「企业营收 BI」 | 时间线显示「剥离 3 条越权数据层 · autoFixed 修复 1 处（rev_amount -> revenue）」；对话内渲染多图表看板（趋势线/业务线柱状/地区饼图/KPI/明细表，方案 A 为 defaults 静态值） |
| 3 | 草稿画布（方案 B） | 看右侧画布 | 画布以营收契约 fixture 静态渲染同一份 DSL（画布头显示 契约 v3 · 营收 projectionHash · list_revenue） |
| 4 | 收藏固化 | 点「★ 收藏固化」 | 收藏列表出现营收条目；与工单条目并存（按 DSL 工具名各自过闸门） |
| 5 | 营收大屏 | 打开营收收藏条目 /published/[id] | 徽标「● 最后刷新 hh:mm:ss」「轮询 30s」「REST 基址」「工具 list_revenue」「契约 v3 · 营收 hash」；表格为真实后端数据（月份/业务线/地区/营收/订单量五列） |
| 6 | 30s 周期刷新 | 停留约 35~65 秒 | 「最后刷新」角标每 30 秒更新；当月行营收/订单量随后端每 5 秒新订单增长，地区占比饼图微移，ARPU 随重算变化 |
| 7 | 筛选联动 | 在大屏切换「时间范围/业务线」下拉 | Query 参数随 $months/$segment 变化重查（行数变为 N 月 × 4 地区）；点「立即刷新」按钮立即重取（@Run 强制 invalidate） |

## 模拟数据自动识别人工验证清单（G 组新增：人工补充场景 → 免改码免重启生效）

| # | 验收点 | 操作步骤 | 预期现象 |
| --- | --- | --- | --- |
| 1 | 内置范本 | 打开前台首页 | 场景切换器含「工单看板 / 企业营收 BI / 库存看板」三个按钮；切到「库存看板」出现「生成库存看板」提问模板（通用场景自动生成） |
| 2 | 库存生成 | 切到「库存看板」，点快捷指令「库存看板」 | 时间线显示「剥离 2 条越权数据层 · autoFixed 修复 0 处 · 校验通过（1 轮）」；对话内渲染通用看板（仓库筛选下拉 + KPI 卡 + 趋势图 + 明细表 + 立即刷新按钮） |
| 3 | 固化与大屏 | 点「★ 收藏固化」→ 打开 /published/[id] | 徽标「工具 list_inventory」「轮询 30s」；表格为 mock-data/list_inventory.json 真实数据（sku/name/stock/warehouse/day 五列，14 行） |
| 4 | mock 数据热更新 | 编辑 demo/backend/mock-data/list_inventory.json（如改某行 stock_qty），保存后等待 ≤30s | 下个轮询周期大屏即反映新值（mtime 缓存重读，无需重启任何进程） |
| 5 | 人工补充新场景 | 复制 inventory 两文件改名（如 contracts/assets.contract.json + mock-data/list_assets.json，改 tool/字段），**刷新浏览器** | 场景切换器自动出现新场景按钮 + 提问模板；生成→固化→大屏轮询全链路可用（不改代码、不重启） |

> 机制不变性备注：模拟数据自动识别复用同一条 契约扫描（validateContract）→ compileContract → 官方 generateSystemPrompt → 生成闭环 → 固化闸门 → 适配器轮询 管线；新增仅为契约文件 + mock 数据文件 + 通用看板合成器（generateGenericDashboard）。

> 机制不变性备注：营收场景与工单场景共用同一条 compileContract → 官方 generateSystemPrompt → 生成闭环 → 固化闸门 → 适配器轮询管线；新增仅为一份契约 JSON + 场景入口路由。

---

# E2E 验证报告 —— 轮次 7：模拟数据自动识别扩展（契约自动发现 + inventory 示例场景）

- 执行脚本：`node demo/e2e.mjs`（仓库根目录；零第三方依赖）
- 执行时间：2026/12/27 23:02:10 · Node v22.20.0 · win32
- 端口（env 覆盖，不传即默认 3000/3999/3998）：前台 3002 / 后台 4003 / 计数代理 4004
- 验证对象：`demo/backend`（工单 + 营收双端点 + 通用 mock 端点）+ `packages/lang-core` 契约模块 + `demo/frontend`（契约自动发现多场景）
- 本章覆盖：既有工单/营收场景断言全部保持通过；营收场景断言（生成仅白名单字段/autoFixed 修复、publish 固化、收藏页经适配器真实命中营收端点、两次取数数据变化）
- 本章新增（G 组）：模拟数据自动识别 —— /api/scenarios 契约自动发现 inventory、场景切换器三场景 SSR、未知场景 400、inventory 通用看板生成（仅白名单字段且 validateLang 过）、固化、适配器命中 /api/v1/mock/list_inventory 真实数据、修改 mock JSON 后下一取数反映变化（热更新）
- 结果：**149/149 断言通过**

## 执行的命令（本轮实际端口）

```bash
pnpm --filter @openuidev/lang-core run build        # A/冒烟：构建源码版契约模块
node demo/backend/server.mjs                       # B/冒烟：外部业务 REST（主链路 TICK_MS=800 加速）
pnpm --dir demo/frontend dev                       # C/冒烟：前台（主链路 MOCK_LLM=1 PORT=3002 TICKET_BACKEND=http://127.0.0.1:4003）
curl -X POST http://localhost:3002/api/chat -H 'Content-Type: application/json' \
  -d '{"messages":[{"role":"user","content":"做一个工单看板：…"}]}'
  # 营收场景：-d '{"scenario":"revenue","messages":[{"role":"user","content":"做一个企业营收 BI 大屏：…"}]}'
curl -X POST http://localhost:3002/api/publish ...  # D/D2：固化（dsl + contractVersion=3 + 各场景 projectionHash）
curl http://localhost:3002/api/published          # D/D2：收藏列表（含两场景记录）
curl http://localhost:3002/api/scenarios         # G：契约自动发现（tickets/revenue/inventory…）
# E/E2：契约适配器（compileContract + 注入 fetch）经计数代理（127.0.0.1:4004）命中 demo/backend
curl 'http://127.0.0.1:4003/api/v1/tickets?days=7&status=open'   # 工单后端直查对照
curl 'http://127.0.0.1:4003/api/v1/revenue?months=12&segment=all'  # 营收后端直查对照
curl 'http://127.0.0.1:4003/api/v1/mock/list_inventory'  # G：通用 mock 端点（读 mock-data/list_inventory.json）
```

## 断言结果（149/149）

### A. 构建准备（pnpm --filter @openuidev/lang-core run build）
- [PASS] 3002/4003/4004 端口空闲（无残留进程） — env 覆盖：E2E_FRONTEND_PORT=3002 E2E_BACKEND_PORT=4003 E2E_PROXY_PORT=4004
- [PASS] demo/frontend 依赖已安装（node_modules/@openuidev/lang-core link 可用） — D:\MyCode\OpenSource\openuix\demo\frontend\node_modules\@openuidev\lang-core\dist\index.mjs
- [PASS] pnpm --filter @openuidev/lang-core run build 退出码 0 — ℹ [ESM] 21 files, total: 1.06 MB | ✔ Build complete in 3013ms
### B. demo/backend（TICK_MS=800 加速演化）
- [PASS] demo/backend 启动监听 4003
- [PASS] GET / 服务自描述 200 — {"service":"ticket-system-demo","version":1,"description":"外部业务系统 REST demo（工单 + 企业营收 BI，数据随时演化，用于演示 OpenUI 收藏页动态刷新）","e
- [PASS] GET /api/v1/tickets: 顶层键严格 {list,meta}
- [PASS] GET /api/v1/tickets: meta.total === list.length — total=24 len=24
- [PASS] GET /api/v1/tickets: 工单键严格 {id,subject,created_at,amount,status} 且类型合法
- [PASS] GET /api/v1/tickets: list 按 created_at 倒序
- [PASS] GET /api/v1/tickets?days=7&status=open: 顶层键严格 {list,meta}
- [PASS] GET /api/v1/tickets?days=7&status=open: meta.total === list.length — total=5 len=5
- [PASS] GET /api/v1/tickets?days=7&status=open: 工单键严格 {id,subject,created_at,amount,status} 且类型合法
- [PASS] GET /api/v1/tickets?days=7&status=open: list 按 created_at 倒序
- [PASS] status 过滤真实生效：open 与 closed 不相交且并集 = 全量 — open=14 closed=10 all=24
- [PASS] open 视图全部 status=open
- [PASS] days 窗口嵌套：days=1 ⊆ days=7 ⊆ 全量 — d1=1 d7=5 all=24
- [PASS] 组合过滤 = days ∩ status 交集 — combo=5
- [PASS] days=0 → 400 invalid_parameter
- [PASS] status=OPEN（大小写敏感）→ 400 invalid_parameter
- [PASS] GET /api/v1/revenue: 顶层键严格 {records,meta}
- [PASS] GET /api/v1/revenue: meta 严格 {total_rows,total_revenue,total_orders,arpu} 且 total_rows === records.length — total_rows=384 len=384
- [PASS] GET /api/v1/revenue: 记录键严格 {stat_month,biz_line,region_name,rev_amount,ord_cnt} 且类型合法
- [PASS] 营收无过滤: 网格完备（24 月 × 4 业务线 × 4 地区 = 384 行） — len=384
- [PASS] GET /api/v1/revenue?months=6&segment=saas: 顶层键严格 {records,meta}
- [PASS] GET /api/v1/revenue?months=6&segment=saas: meta 严格 {total_rows,total_revenue,total_orders,arpu} 且 total_rows === records.length — total_rows=24 len=24
- [PASS] GET /api/v1/revenue?months=6&segment=saas: 记录键严格 {stat_month,biz_line,region_name,rev_amount,ord_cnt} 且类型合法
- [PASS] 营收过滤: months=6&segment=saas → 6 月 × 4 地区 = 24 行且全部 saas — len=24
- [PASS] 营收 months=0 → 400 invalid_parameter
- [PASS] 营收 segment=SAAS（大小写敏感）→ 400 invalid_parameter
- [PASS] 时变性：两次调用 total 增长 — 5 → 9
- [PASS] 时变性：出现新工单 id（最新在前） — new=TCK-0028
- [PASS] 时变性：响应内容不同
- [PASS] 营收时变性：当月 total_revenue 增长（新订单推高） — 1012.93 → 1076.33
- [PASS] 营收时变性：两次调用响应不同
### C. demo/frontend 启动（pnpm --dir demo/frontend dev，MOCK_LLM=1，端口 3002）
- [PASS] 前端 dev 就绪（/api/published 200，冷启动 .data 为空） — http://127.0.0.1:3002
- [PASS] GET / 200
- [PASS] 首页 SSR 包含 demo-shell 布局根
- [PASS] 首页 SSR 含双场景入口（工单看板 / 企业营收 BI）
- [PASS] POST /api/chat 200（text/event-stream）
- [PASS] SSE 含 RUN_FINISHED 且无 RUN_ERROR
- [PASS] autoFixed 修复演示生效（summary：subject -> title） — ✅ 契约管线：剥离 2 条越权数据层 · autoFixed 修复 1 处（subject -> title） · 校验通过（1 轮）
- [PASS] summary 报告越权数据层剥离 2 条 — ✅ 契约管线：剥离 2 条越权数据层 · autoFixed 修复 1 处（subject -> title） · 校验通过（1 轮）
- [PASS] summary 校验通过（1 轮）
- [PASS] 契约管线报告：autoFixed 确定性修复 1 处
- [PASS] 契约管线报告：剥离 $days、data 两条越权语句
- [PASS] 契约管线报告：validateLang 通过（0 错误）
- [PASS] 契约管线报告：contractVersion 3 + refreshInterval 30s
- [PASS] 报告 projectionHash 与脚本独立计算一致 — report=4ec8387b script=4ec8387b
- [PASS] fullDsl 已产出且 root 为首行 — root = Stack([header, filters, kpiRow, tableCard], "column", "l")
- [PASS] fullDsl 注入契约数据层模板（$声明 + Query + 30s 轮询）
- [PASS] 错误字段已修复：fullDsl 不含 data.rows.subject（后端字段名）
- [PASS] fullDsl 含白名单字段引用 data.rows.title
- [PASS] lang-core validateLang(fullDsl) 通过（仅白名单字段，0 违规）
### C2. 营收场景生成（POST /api/chat scenario=revenue，同一 compileContract + 官方 generateSystemPrompt 管线）
- [PASS] POST /api/chat（scenario=revenue）200（text/event-stream）
- [PASS] 营收 SSE 含 RUN_FINISHED 且无 RUN_ERROR
- [PASS] 营收 autoFixed 修复演示生效（summary：rev_amount -> revenue） — ✅ 契约管线：剥离 3 条越权数据层 · autoFixed 修复 1 处（rev_amount -> revenue） · 校验通过（1 轮）
- [PASS] 营收 summary 报告越权数据层剥离 3 条 — ✅ 契约管线：剥离 3 条越权数据层 · autoFixed 修复 1 处（rev_amount -> revenue） · 校验通过（1 轮）
- [PASS] 营收 summary 校验通过（1 轮）
- [PASS] 营收契约管线报告：剥离 $months、$segment、datarevenue 三条越权语句
- [PASS] 营收契约管线报告：autoFixed 确定性修复 1 处（rev_amount -> revenue）
- [PASS] 营收契约管线报告：validateLang 通过（0 错误）
- [PASS] 营收契约管线报告：contractVersion 3 + refreshInterval 30s + tool list_revenue
- [PASS] 营收报告 projectionHash 与脚本独立计算一致 — report=3586fb5f script=3586fb5f
- [PASS] 营收 fullDsl 已产出且 root 为首行 — root = Stack([header, filters, kpiRow, lineCard, barPieRow, tableCard], "column", "l")
- [PASS] 营收 fullDsl 注入契约数据层模板（$声明 + Query + 30s 轮询，变量名唯一化 datarevenue）
- [PASS] 营收错误字段已修复：fullDsl 不含 datarevenue.rows.rev_amount（后端字段名）
- [PASS] 营收 fullDsl 含白名单字段引用 datarevenue.rows.revenue / datarevenue.totalOrders / datarevenue.arpu
- [PASS] 营收 fullDsl 多图表组件齐备：LineChart+Series / BarChart / PieChart+Slice / Table+Col / Select 联动 / Button+@Run
- [PASS] lang-core validateLang(营收 fullDsl) 通过（仅白名单字段，0 违规）
### D. 固化闸门（POST /api/publish）与收藏列表
- [PASS] POST /api/publish（正确指纹）→ 201 — status=201
- [PASS] 持久化 DSL 文本与提交值逐字一致
- [PASS] 保存 contractVersion=3 + projectionHash
- [PASS] 错误 contractVersion → 409（S12 版本闸门） — {"error":"契约版本不一致（工具 list_tickets）：收到 2，当前 3，请重新生成后再固化"}
- [PASS] 错误 projectionHash → 409（S12 指纹闸门） — {"error":"接口契约已变更（工具 list_tickets，projectionHash deadbeef ≠ 4ec8387b），请重新生成后再固化"}
- [PASS] 非法字段路径 DSL → 422（S8 复检闸门） — {"error":"固化前复检未通过","errs":["非法字段路径: data.rows.hacker"]}
- [PASS] GET /api/published 收藏列表可获取且仅含本次固化记录 — items=1
### D2. 营收固化闸门（按 DSL 工具名路由到 revenue 契约）
- [PASS] POST /api/publish（营收 DSL + 营收指纹）→ 201 — status=201
- [PASS] 营收持久化 DSL 文本与提交值逐字一致
- [PASS] 营收保存 contractVersion=3 + 营收 projectionHash
- [PASS] 营收 DSL 配工单指纹 → 409（S12 按 DSL 工具名路由到 revenue 契约后指纹不匹配） — {"error":"接口契约已变更（工具 list_revenue，projectionHash 4ec8387b ≠ 3586fb5f），请重新生成后再固化"}
- [PASS] GET /api/published 收藏列表含两场景记录（工单 + 营收，新纪录在前） — items=2
### E. 收藏页数据路径（契约适配器 → 计数代理 → demo/backend）
- [PASS] 适配器返回投影形状 {rows,total} — rows,total
- [PASS] rows 非空 — rows=33
- [PASS] rows[].title/day/amount/status（x 侧字段，且 status=open 过滤生效） — {"title":"考勤系统补签","day":"2026-12-27T15:02:38.505Z","amount":3601.51,"status":"open"}
- [PASS] 投影结果零 y 侧字段（无 subject/created_at）
- [PASS] total === rows.length（投影一致性） — total=33 rows=33
- [PASS] 适配器真实命中 demo/backend（代理观测到请求） — /api/v1/tickets?days=7&status=open
- [PASS] 周期取数：两次取数数据变化（响应不同）
- [PASS] 周期取数：行数增长（后端时变） — 33 → 36
- [PASS] 周期取数：最新工单出现（max(day) 更晚）
- [PASS] 适配器两次取数均命中后端（代理计数 ≥2） — count=2
- [PASS] GET /published/[id] 200
- [PASS] 收藏页 SSR 含标题 + 「最后刷新」角标 + 「轮询 30s」 — htmlLen=32551 命中title=true/最后刷新=true/轮询30s=true
- [PASS] 收藏页 SSR 含 REST 基址徽标（TICKET_BACKEND 注入）
- [PASS] GET /published/不存在 → 404
### E2. 营收收藏页数据路径（契约适配器 → 计数代理 → demo/backend /api/v1/revenue）
- [PASS] 营收适配器返回投影形状 {rows,totalRevenue,totalOrders,arpu} — rows,totalRevenue,totalOrders,arpu
- [PASS] 营收 rows 非空（12 月 × 4 业务线 × 4 地区 = 192 行） — rows=192
- [PASS] rows[].month/segment/region/revenue/orders（x 侧字段，网格完备） — {"month":"2026-01","segment":"cloud","region":"华东","revenue":102.38,"orders":6}
- [PASS] 营收投影结果零 y 侧字段（无 stat_month/biz_line/region_name/rev_amount/ord_cnt）
- [PASS] 营收投影一致性：totalRevenue === Σrevenue（±0.05） — meta=27119.66 Σ=27119.659999999996
- [PASS] 营收投影一致性：totalOrders === Σorders — meta=2747 Σ=2747
- [PASS] 营收 ARPU === totalRevenue×10000/totalOrders（±0.05） — arpu=98724.65
- [PASS] 营收适配器真实命中 demo/backend（代理观测到请求） — /api/v1/tickets?days=7&status=open | /api/v1/tickets?days=7&status=open | /api/v1/revenue?months=12&segment=all
- [PASS] 营收适配器过滤真实生效：months=6&segment=saas → 24 行且全部 saas — rows=24
- [PASS] 营收适配器过滤请求被代理观测（/api/v1/revenue?months=6&segment=saas）
- [PASS] 营收周期取数：两次取数数据变化（响应不同）
- [PASS] 营收周期取数：当月营收增长（新订单推高） — 27119.66 → 27306.2
- [PASS] 营收适配器两次取数均命中后端（代理计数 ≥2） — count=3
- [PASS] GET /published/[营收 id] 200
- [PASS] 营收收藏页 SSR 含标题 + 「最后刷新」角标 + 「轮询 30s」 — htmlLen=39645 命中title=true/最后刷新=true/轮询30s=true
- [PASS] 营收收藏页 SSR 含 REST 基址 + 「工具 list_revenue」路由徽标
- [PASS] 营收收藏页 SSR 实际渲染多图表组件树（趋势/业务线对比/地区占比卡片标题可见） — 命中 趋势=true/业务线=true/地区=true
### G. 模拟数据自动识别（/api/scenarios 发现 + inventory 生成/固化/取数/热更新）
- [PASS] GET /api/scenarios 200 且返回场景数组 — status=200
- [PASS] /api/scenarios 发现三场景（tickets/revenue/inventory） — tickets,revenue,inventory
- [PASS] inventory 场景信息一致（tool list_inventory · builtIn · 轮询 30s · 契约 v1 + projectionHash 同源） — {"id":"inventory","title":"库存看板","tool":"list_inventory","description":"契约工具 list_inventory · GET /api/v1/mock/list_inventory · 轮询 30s","builtIn":true,"refreshI
- [PASS] 首页 SSR 场景切换器含三场景入口（工单看板 / 企业营收 BI / 库存看板）
- [PASS] POST /api/chat 未知场景 → 400（按发现列表校验） — status=400
- [PASS] POST /api/chat（scenario=inventory）200（text/event-stream）
- [PASS] inventory SSE 含 RUN_FINISHED 且无 RUN_ERROR
- [PASS] inventory summary 报告越权数据层剥离 2 条（$warehouse、datainventory） — ✅ 契约管线：剥离 2 条越权数据层 · autoFixed 修复 0 处 · 校验通过（1 轮）
- [PASS] inventory summary 校验通过（1 轮） — ✅ 契约管线：剥离 2 条越权数据层 · autoFixed 修复 0 处 · 校验通过（1 轮）
- [PASS] inventory fullDsl 已产出且 root 为首行 — root = Stack([datainventoryHeader, datainventoryFilters, datainventoryKpiRow, datainventoryTrendCard, datainventoryTableCard], "column", "l")
- [PASS] inventory fullDsl 注入契约数据层模板（$warehouse + Query + 30s 轮询）
- [PASS] inventory 仅白名单字段：fullDsl 不含 y 侧字段名（sku_id/item_name/stock_qty/warehouse_loc/updated_at）
- [PASS] inventory 通用看板组件齐备（Table+Col / LineChart+Series / KPI 卡 / Select+FormControl / Button+@Run / @Sum）
- [PASS] lang-core validateLang(inventory fullDsl) 通过（仅白名单字段，0 违规）
- [PASS] POST /api/publish（inventory DSL + inventory 指纹）→ 201 — status=201
- [PASS] inventory 持久化 DSL 文本与提交值逐字一致
- [PASS] inventory 适配器返回投影形状 {rows,totalSkus,lowStock} — rows,totalSkus,lowStock
- [PASS] inventory rows 来自 mock JSON（14 行且 x 侧字段 sku/name/stock/warehouse/day） — rows=14
- [PASS] inventory 标量与 mock JSON 一致（totalSkus=14 且 lowStock 为整数） — totalSkus=14 lowStock=5
- [PASS] inventory 适配器真实命中 /api/v1/mock/list_inventory（代理观测） — /api/v1/tickets?days=7&status=open | /api/v1/tickets?days=7&status=open | /api/v1/revenue?months=12&segment=all | /api/v1/revenue?months=6&segment=saas | /api/v1/revenue?months=12&segment=all | /api/v1/mock/list_inventory?warehouse=all
- [PASS] mock JSON 修改后下一取数反映变化（首行 stock +123 且 lowStock=99，无需重启） — stock=209 lowStock=99
- [PASS] GET /published/[inventory id] 200
- [PASS] inventory 收藏页 SSR 含「工具 list_inventory」路由徽标 +「轮询 30s」+ 标题
- [PASS] inventory 收藏页 SSR 实际渲染通用看板组件树（KPI 卡标题 + 明细卡片标题可见）
### F. 全新启动冒烟（冷启动 + 健康检查 + 干净关闭）
- [PASS] 主链路进程已全部退出（3002/4003/4004 释放）
- [PASS] [README 步骤1] lang-core build 退出码 0
- [PASS] [README 步骤2] node demo/backend/server.mjs 冷启动监听 4003
- [PASS] [README 步骤3a] pnpm --dir demo/frontend install 退出码 0 — [WARN] The "pnpm" field in package.json is no longer read by pnpm. The following keys were ignored: "pnpm.onlyBuiltDependencies". See https://pnpm.io/settings for the new home of each setting.
- [PASS] [README 步骤3b] pnpm --dir demo/frontend dev 冷启动就绪（全量重编译） — http://127.0.0.1:3002
- [PASS] 冷启动零状态：收藏库为空（无残留状态依赖） — items=0
- [PASS] 前端健康检查：GET / 200
- [PASS] 后端健康检查：GET /api/v1/tickets 200 且形状合法
- [PASS] 后端健康检查：GET /api/v1/revenue 200 且形状合法（双场景端点共存）
- [PASS] 后端健康检查：GET / 服务自描述 200
- [PASS] 冒烟后干净关闭（3002/4003 端口释放，无残留进程）
- [PASS] 无残留状态：.data 不存在（e2e 临时数据已清理）
- [PASS] 无残留编译缓存：.next-e2e 不存在（默认 .next 未被触碰）

## 关键输出片段

### 工单场景 /api/chat 契约管线报告（节选）

```text
🔧 契约管线报告 · MOCK_LLM 确定性生成
- 越权数据层剥离：2 条（$days、data） —— 数据层由契约模板注入
- autoFixed 确定性修复：1 处（subject -> title）
- 无法识别字段：无
- validateLang：通过（0 错误，共 1 轮生成）
- 固化指纹：contractVersion 3 · projectionHash 4ec8387b · refreshInterval 30s · tool list_tickets
```

### 营收场景 /api/chat 契约管线报告（节选）

```text
🔧 契约管线报告 · MOCK_LLM 确定性生成
- 越权数据层剥离：3 条（$months、$segment、datarevenue） —— 数据层由契约模板注入
- autoFixed 确定性修复：1 处（rev_amount -> revenue）
- 无法识别字段：无
- validateLang：通过（0 错误，共 1 轮生成）
- 固化指纹：contractVersion 3 · projectionHash 3586fb5f · refreshInterval 30s · tool list_revenue
```

### 营收 fullDsl（修复后 + 注入数据层，节选）

```text
root = Stack([header, filters, kpiRow, lineCard, barPieRow, tableCard], "column", "l")
$months = "12"
$segment = "all"
datarevenue = Query("list_revenue", {months: $months, segment: $segment}, {"rows":[],"totalRevenue":0,"totalOrders":0,"arpu":0}, 30)
header = InlineHeader("企业营收图表", "tool list_revenue · 契约字段驱动")
monthOptions = [SelectItem("6", "近6个月"), SelectItem("12", "近12个月"), SelectItem("24", "近24个月")]
segmentOptions = [SelectItem("all", "全部业务线"), SelectItem("saas", "SaaS 订阅"), SelectItem("cloud", "云基础设施"), SelectItem("service", "专业服务"), SelectItem("hardware", "智能硬件")]
filters = Stack([monthsSelect, segmentSelect, refreshBtn], "row", "m")
monthsSelect = Select("months", monthOptions, "时间范围", null, $months)
segmentSelect = Select("segment", segmentOptions, "业务线", null, $segment)
refreshBtn = Button("立即刷新", Action([@Run(datarevenue)]), "secondary")
kpiRow = Stack([revenueCard, ordersCard, arpuCard, avgCard], "row", "m")
revenueCard = Card([TextContent("营收合计（万元）", "small"), TextContent("" + @Round(@Sum(datarevenue.rows.revenue), 1), "large-heavy")])
ordersCard = Card([TextContent("订单总量", "small"), TextContent("" + datarevenue.totalOrders, "large-heavy")])
arpuCard = Card([TextContent("客单价 ARPU（元）", "small"), TextContent("" + @Round(datarevenue.arpu, 2), "large-heavy")])
avgCard = Card([TextContent("行均营收（万元）", "small"), TextContent("" + @Round(@Avg(datarevenue.rows.revenue), 1), "large-heavy")])
lineCard = Card([CardHeader("月度营收趋势", "华东大区 · 首个业务线"), trendChart])
trendChart = LineChart(trendRows.month, [Series("营收（万元）", trendRows.revenue)], "natural", "月份", "营收（万元）")
```

### 固化记录（两场景）

```json
# 工单: {"id":"ee0a6652-5240-4122-85b3-cbb98f7239a3","title":"e2e 验证看板","dsl":"root = Stack([header, filters, kpiRow, tableCard], \"column\", \"l\")\n$days = \"7\"\n$status = \"open\"\ndata = Query(\"list_tickets\", {days: $days, status: $status}, {\"rows\":[],\"total\":0}, 30)\nheader = InlineHeader(\"工单看板\", \"tool list_tickets · 契约字段驱动\")\ndayOptions = [SelectItem(\"7\", \"近7天\"), SelectItem(\"30\", \"近30天\")]\nstatusOptions = [SelectItem(\"open\", \"未处理\"), SelectItem(\"closed\", \"已关闭\")]\nfilters = Stack([daysSelect, statusSelect], \"row\", \"m\")\ndaysSelect = Select(\"days\", dayOptions, \"时间范围\", null, $days)\nstatusSelect = Select(\"status\", statusOptions, \"状态\", null, $status)\nkpiRow = Stack([totalCard, openCard, sumCard], \"row\", \"m\")\ntotalCard = Card([TextContent(\"工单总数\", \"small\"), TextContent(\"\" + data.total, \"large-heavy\")])\nopenCard = Card([TextContent(\"未处理数量\", \"small\"), TextContent(\"\" + @Count(@Filter(data.rows, \"status\", \"==\", \"open\")), \"large-heavy\")])\nsumCard = Card([TextContent(\"金额合计\", \"small\"), TextContent(\"\" + @Sum(data.rows.amount), \"large-heavy\")])\ntableCard = Card([CardHeader(\"工单明细\", \"按契约字段投影渲染\"), ticketTable])\nticketTable = Table([titleCol, dayCol, amountCol, statusCol])\ntitleCol = Col(\"主题\", data.rows.title)\ndayCol = Col(\"创建时间\", data.rows.day)\namountCol = Col(\"金额\", data.rows.amount, \"number\")\nstatusCol = Col(\"状态\", statusTags)\nstatusTags = @Each(data.rows, \"t\", Tag(t.status, null, \"sm\", t.status == \"open\" ? \"success\" : \"danger\"))","contractVersion":3,"projectionHash":"4ec8387b","publishedAt":1798383758495}
# 营收: {"id":"85e5fe0f-91ef-401c-be3c-b6401331f801","title":"e2e 营收 BI 看板","dsl":"root = Stack([header, filters, kpiRow, lineCard, barPieRow, tableCard], \"column\", \"l\")\n$months = \"12\"\n$segment = \"all\"\ndatarevenue = Query(\"list_revenue\", {months: $months, segment: $segment}, {\"rows\":[],\"totalRevenue\":0,\"totalOrders\":0,\"arpu\":0}, 30)\nheader = InlineHeader(\"企业营收图表\", \"tool list_revenue · 契约字段驱动\")\nmonthOptions = [SelectItem(\"6\", \"近6个月\"), SelectItem(\"12\", \"近12个月\"), SelectItem(\"24\", \"近24个月\")]\nsegmentOptions = [SelectItem(\"all\", \"全部业务线\"), SelectItem(\"saas\", \"SaaS 订阅\"), SelectItem(\"cloud\", \"云基础设施\"), SelectItem(\"service\", \"专业服务\"), SelectItem(\"hardware\", \"智能硬件\")]\nfilters = Stack([monthsSelect, segmentSelect, refreshBtn], \"row\", \"m\")\nmonthsSelect = Select(\"months\", monthOptions, \"时间范围\", null, $months)\nsegmentSelect = Select(\"segment\", segmentOptions, \"业务线\", null, $segment)\nrefreshBtn = Button(\"立即刷新\", Action([@Run(datarevenue)]), \"secondary\")\nkpiRow = Stack([revenueCard, ordersCard, arpuCard, avgCard], \"row\", \"m\")\nrevenueCard = Card([TextContent(\"营收合计（万元）\", \"small\"), TextContent(\"\" + @Round(@Sum(datarevenue.rows.revenue), 1), \"large-heavy\")])\nordersCard = Card([TextContent(\"订单总量\", \"small\"), TextContent(\"\" + datarevenue.totalOrders, \"large-heavy\")])\narpuCard = Card([TextContent(\"客单价 ARPU（元）\", \"small\"), TextContent(\"\" + @Round(datarevenue.arpu, 2), \"large-heavy\")])\navgCard = Card([TextContent(\"行均营收（万元）\", \"small\"), TextContent(\"\" + @Round(@Avg(datarevenue.rows.revenue), 1), \"large-heavy\")])\nlineCard = Card([CardHeader(\"月度营收趋势\", \"华东大区 · 首个业务线\"), trendChart])\ntrendChart = LineChart(trendRows.month, [Series(\"营收（万元）\", trendRows.revenue)], \"natural\", \"月份\", \"营收（万元）\")\ntrendRows = @Filter(@Filter(datarevenue.rows, \"segment\", \"==\", firstSegment), \"region\", \"==\", \"华东\")\nfirstSegment = @First(datarevenue.rows.segment)\nbarPieRow = Stack([barCard, pieCard], \"row\", \"m\")\nbarCard = Card([CardHeader(\"业务线对比\", \"最新月份 · 全区域合计\"), bizBar])\nbizBar = BarChart([\"SaaS 订阅\", \"云基础设施\", \"专业服务\", \"智能硬件\"], [Series(\"营收（万元）\", [saasRev, cloudRev, serviceRev, hardwareRev])], \"grouped\", \"业务线\", \"营收（万元）\")\nsaasRev = @Sum(@Filter(latestRows, \"segment\", \"==\", \"saas\").revenue)\ncloudRev = @Sum(@Filter(latestRows, \"segment\", \"==\", \"cloud\").revenue)\nserviceRev = @Sum(@Filter(latestRows, \"segment\", \"==\", \"service\").revenue)\nhardwareRev = @Sum(@Filter(latestRows, \"segment\", \"==\", \"hardware\").revenue)\nlatestRows = @Filter(datarevenue.rows, \"month\", \"==\", latestMonth)\nlatestMonth = @Last(datarevenue.rows.month)\npieCard = Card([CardHeader(\"地区占比\", \"最新月份 · 营收占比\"), regionPie])\nregionPie = PieChart(regionSlices, null, \"donut\")\nregionSlices = [Slice(\"华东\", @Sum(@Filter(latestRows, \"region\", \"==\", \"华东\").revenue)), Slice(\"华北\", @Sum(@Filter(latestRows, \"region\", \"==\", \"华北\").revenue)), Slice(\"华南\", @Sum(@Filter(latestRows, \"region\", \"==\", \"华南\").revenue)), Slice(\"西部\", @Sum(@Filter(latestRows, \"region\", \"==\", \"西部\").revenue))]\ntableCard = Card([CardHeader(\"月度明细\", \"按契约字段投影渲染\"), revenueTable])\nrevenueTable = Table([monthCol, segmentCol, regionCol, revenueCol, ordersCol])\nmonthCol = Col(\"月份\", datarevenue.rows.month)\nsegmentCol = Col(\"业务线\", datarevenue.rows.segment)\nregionCol = Col(\"地区\", datarevenue.rows.region)\nrevenueCol = Col(\"营收（万元）\", datarevenue.rows.revenue, \"number\")\nordersCol = Col(\"订单量\", datarevenue.rows.orders, \"number\")","contractVersion":3,"projectionHash":"3586fb5f","publishedAt":1798383758703}
```

### 模拟数据自动识别（G 组）发现结果与 inventory 生成

```text
# /api/scenarios 发现: tickets(list_tickets,内置) | revenue(list_revenue,内置) | inventory(list_inventory,内置)
# inventory 契约管线报告:
🔧 契约管线报告 · MOCK_LLM 确定性生成
- 越权数据层剥离：2 条（$warehouse、datainventory） —— 数据层由契约模板注入
- autoFixed 确定性修复：0 处
- 无法识别字段：无
- validateLang：通过（0 错误，共 1 轮生成）
- 固化指纹：contractVersion 1 · projectionHash 082c4a83 · refreshInterval 30s · tool list_inventory
# inventory fullDsl（通用看板合成，节选前 14 行）:
root = Stack([datainventoryHeader, datainventoryFilters, datainventoryKpiRow, datainventoryTrendCard, datainventoryTableCard], "column", "l")
$warehouse = "all"
datainventory = Query("list_inventory", {warehouse: $warehouse}, {"rows":[],"totalSkus":0,"lowStock":0}, 30)
datainventoryHeader = InlineHeader("库存看板", "tool list_inventory · 契约字段驱动")
datainventoryWarehouseOptions = [SelectItem("all", "全部仓库"), SelectItem("SH01", "上海一号仓"), SelectItem("SH02", "上海二号仓"), SelectItem("BJ01", "北京一号仓"), SelectItem("CD01", "成都一号仓")]
datainventoryWarehouseSelect = Select("warehouse", datainventoryWarehouseOptions, "warehouse", null, $warehouse)
datainventoryRefreshBtn = Button("立即刷新", Action([@Run(datainventory)]), "secondary")
datainventoryWarehouseControl = FormControl("warehouse", datainventoryWarehouseSelect)
datainventoryFilters = Stack([datainventoryWarehouse, datainventoryRefreshBtn], "row", "m")
datainventoryTotalSkusCard = Card([CardHeader("totalSkus"), TextContent("" + datainventory.totalSkus, "large-heavy")])
datainventoryLowStockCard = Card([CardHeader("lowStock"), TextContent("" + datainventory.lowStock, "large-heavy")])
datainventoryStockSumCard = Card([CardHeader("stock 合计"), TextContent("" + @Sum(datainventory.rows.stock), "large-heavy")])
datainventoryKpiRow = Stack([datainventoryTotalSkusCard, datainventoryLowStockCard, datainventoryStockSumCard], "row", "m")
datainventoryTrendChart = LineChart(datainventory.rows.day, [Series("stock", datainventory.rows.stock)], "natural", "day")
```

### 固化记录（inventory，G 组）

```json
# 库存: {"id":"6b754142-39e0-4588-a935-b3a4694c20a6","title":"e2e 库存看板","dsl":"root = Stack([datainventoryHeader, datainventoryFilters, datainventoryKpiRow, datainventoryTrendCard, datainventoryTableCard], \"column\", \"l\")\n$warehouse = \"all\"\ndatainventory = Query(\"list_inventory\", {warehouse: $warehouse}, {\"rows\":[],\"totalSkus\":0,\"lowStock\":0}, 30)\ndatainventoryHeader = InlineHeader(\"库存看板\", \"tool list_inventory · 契约字段驱动\")\ndatainventoryWarehouseOptions = [SelectItem(\"all\", \"全部仓库\"), SelectItem(\"SH01\", \"上海一号仓\"), SelectItem(\"SH02\", \"上海二号仓\"), SelectItem(\"BJ01\", \"北京一号仓\"), SelectItem(\"CD01\", \"成都一号仓\")]\ndatainventoryWarehouseSelect = Select(\"warehouse\", datainventoryWarehouseOptions, \"warehouse\", null, $warehouse)\ndatainventoryRefreshBtn = Button(\"立即刷新\", Action([@Run(datainventory)]), \"secondary\")\ndatainventoryWarehouseControl = FormControl(\"warehouse\", datainventoryWarehouseSelect)\ndatainventoryFilters = Stack([datainventoryWarehouse, datainventoryRefreshBtn], \"row\", \"m\")\ndatainventoryTotalSkusCard = Card([CardHeader(\"totalSkus\"), TextContent(\"\" + datainventory.totalSkus, \"large-heavy\")])\ndatainventoryLowStockCard = Card([CardHeader(\"lowStock\"), TextContent(\"\" + datainventory.lowStock, \"large-heavy\")])\ndatainventoryStockSumCard = Card([CardHeader(\"stock 合计\"), TextContent(\"\" + @Sum(datainventory.rows.stock), \"large-heavy\")])\ndatainventoryKpiRow = Stack([datainventoryTotalSkusCard, datainventoryLowStockCard, datainventoryStockSumCard], \"row\", \"m\")\ndatainventoryTrendChart = LineChart(datainventory.rows.day, [Series(\"stock\", datainventory.rows.stock)], \"natural\", \"day\")\ndatainventoryTrendCard = Card([CardHeader(\"趋势\", \"按 day\"), datainventoryTrendChart])\ndatainventoryTable = Table([datainventorySkuCol, datainventoryNameCol, datainventoryStockCol, datainventoryWarehouseCol, datainventoryDayCol])\ndatainventoryTableCard = Card([CardHeader(\"库存看板 明细\", \"按契约字段投影渲染\"), datainventoryTable])\ndatainventorySkuCol = Col(\"sku\", datainventory.rows.sku)\ndatainventoryNameCol = Col(\"name\", datainventory.rows.name)\ndatainventoryStockCol = Col(\"stock\", datainventory.rows.stock, \"number\")\ndatainventoryWarehouseCol = Col(\"warehouse\", datainventory.rows.warehouse)\ndatainventoryDayCol = Col(\"day\", datainventory.rows.day)","contractVersion":1,"projectionHash":"082c4a83","publishedAt":1798383773129}
```

### 适配器两次取数（经计数代理，投影后 x 侧形状）

```text
# 工单第一次: {"rows":[{"title":"考勤系统补签","day":"2026-12-27T15:02:38.505Z","amount":3601.51,"status":"open"},{"title":"门禁权限申请","day":"2026-12-27T15:02:37.691Z","amount":1584.5,"status":"open"},{"title":"笔记本电池鼓包","day":"2026-12-27T15:02:36.880Z","amount":2486.33,"status":"open"},{"title":"办公软件许可证过期","day":"2026-12-
# 工单 3.5s 后: {"rows":[{"title":"键盘进水失灵","day":"2026-12-27T15:02:41.751Z","amount":3990.66,"status":"open"},{"title":"VPN 连接频繁掉线","day":"2026-12-27T15:02:40.936Z","amount":1471.63,"status":"open"},{"title":"视频会议杂音","day":"2026-12-27T15:02:40.123Z","amount":2136.22,"status":"open"},{"title":"键盘进水失灵","day":"2026-12
# 营收第一次: {"rows":[{"month":"2026-01","segment":"cloud","region":"华东","revenue":102.38,"orders":6},{"month":"2026-01","segment":"cloud","region":"华北","revenue":176.53,"orders":11},{"month":"2026-01","segment":"cloud","region":"华南","revenue":237.5,"orders":13},{"month":"2026-01","segment":"cloud","region":"西部"
# 营收 3.5s 后: {"rows":[{"month":"2026-01","segment":"cloud","region":"华东","revenue":102.38,"orders":6},{"month":"2026-01","segment":"cloud","region":"华北","revenue":176.53,"orders":11},{"month":"2026-01","segment":"cloud","region":"华南","revenue":237.5,"orders":13},{"month":"2026-01","segment":"cloud","region":"西部"
# 库存第一次（mock JSON 静态数据）: {"rows":[{"sku":"SKU-1001","name":"27寸4K显示器","stock":86,"warehouse":"SH01","day":"2026-12-26T09:40:00Z"},{"sku":"SKU-1002","name":"机械键盘（红轴）","stock":12,"warehouse":"SH01","day":"2026-12-26T09:45:00Z"},{"sku":"SKU-1003","name":"无线会议麦克风","stock":45,"warehouse":"SH02","day":"2026-12-26T10:05:00Z"},{"sk
# 库存 mock 热更新后: mock 文件热更新：首行 stock 86 → 209；lowStock → 99
# 代理观测请求: /api/v1/tickets?days=7&status=open , /api/v1/tickets?days=7&status=open
# 工单后端时变: total 5 → 9；新工单 TCK-0028（subject=办公软件许可证过期）
# 营收后端时变: 当月 total_revenue 1012.93 → 1076.33；arpu 94666.36 → 94414.91
```

### 指纹一致性（三契约各自计算）

- 工单：脚本独立计算 projectionHash = `4ec8387b`；/api/chat 报告 = `4ec8387b`；/api/publish 持久化 = `4ec8387b`
- 营收：脚本独立计算 projectionHash = `3586fb5f`；/api/chat 报告 = `3586fb5f`；/api/publish 持久化 = `3586fb5f`
- 库存：脚本独立计算 projectionHash = `082c4a83`；/api/scenarios = `082c4a83`；/api/publish 持久化 = `082c4a83`

## 营收场景人工验证清单（新增，按顺序操作）

| # | 验收点 | 操作步骤 | 预期现象 |
| --- | --- | --- | --- |
| 1 | 场景入口 | 打开前台首页，看对话区顶部 | ThreadHeader 左侧有两个场景按钮「工单看板 / 企业营收 BI」，当前选中项高亮；starters 快捷指令随场景切换 |
| 2 | 营收生成 | 切到「企业营收 BI」，点快捷指令「企业营收 BI」 | 时间线显示「剥离 3 条越权数据层 · autoFixed 修复 1 处（rev_amount -> revenue）」；对话内渲染多图表看板（趋势线/业务线柱状/地区饼图/KPI/明细表，方案 A 为 defaults 静态值） |
| 3 | 草稿画布（方案 B） | 看右侧画布 | 画布以营收契约 fixture 静态渲染同一份 DSL（画布头显示 契约 v3 · 营收 projectionHash · list_revenue） |
| 4 | 收藏固化 | 点「★ 收藏固化」 | 收藏列表出现营收条目；与工单条目并存（按 DSL 工具名各自过闸门） |
| 5 | 营收大屏 | 打开营收收藏条目 /published/[id] | 徽标「● 最后刷新 hh:mm:ss」「轮询 30s」「REST 基址」「工具 list_revenue」「契约 v3 · 营收 hash」；表格为真实后端数据（月份/业务线/地区/营收/订单量五列） |
| 6 | 30s 周期刷新 | 停留约 35~65 秒 | 「最后刷新」角标每 30 秒更新；当月行营收/订单量随后端每 5 秒新订单增长，地区占比饼图微移，ARPU 随重算变化 |
| 7 | 筛选联动 | 在大屏切换「时间范围/业务线」下拉 | Query 参数随 $months/$segment 变化重查（行数变为 N 月 × 4 地区）；点「立即刷新」按钮立即重取（@Run 强制 invalidate） |

## 模拟数据自动识别人工验证清单（G 组新增：人工补充场景 → 免改码免重启生效）

| # | 验收点 | 操作步骤 | 预期现象 |
| --- | --- | --- | --- |
| 1 | 内置范本 | 打开前台首页 | 场景切换器含「工单看板 / 企业营收 BI / 库存看板」三个按钮；切到「库存看板」出现「生成库存看板」提问模板（通用场景自动生成） |
| 2 | 库存生成 | 切到「库存看板」，点快捷指令「库存看板」 | 时间线显示「剥离 2 条越权数据层 · autoFixed 修复 0 处 · 校验通过（1 轮）」；对话内渲染通用看板（仓库筛选下拉 + KPI 卡 + 趋势图 + 明细表 + 立即刷新按钮） |
| 3 | 固化与大屏 | 点「★ 收藏固化」→ 打开 /published/[id] | 徽标「工具 list_inventory」「轮询 30s」；表格为 mock-data/list_inventory.json 真实数据（sku/name/stock/warehouse/day 五列，14 行） |
| 4 | mock 数据热更新 | 编辑 demo/backend/mock-data/list_inventory.json（如改某行 stock_qty），保存后等待 ≤30s | 下个轮询周期大屏即反映新值（mtime 缓存重读，无需重启任何进程） |
| 5 | 人工补充新场景 | 复制 inventory 两文件改名（如 contracts/assets.contract.json + mock-data/list_assets.json，改 tool/字段），**刷新浏览器** | 场景切换器自动出现新场景按钮 + 提问模板；生成→固化→大屏轮询全链路可用（不改代码、不重启） |

> 机制不变性备注：模拟数据自动识别复用同一条 契约扫描（validateContract）→ compileContract → 官方 generateSystemPrompt → 生成闭环 → 固化闸门 → 适配器轮询 管线；新增仅为契约文件 + mock 数据文件 + 通用看板合成器（generateGenericDashboard）。

> 机制不变性备注：营收场景与工单场景共用同一条 compileContract → 官方 generateSystemPrompt → 生成闭环 → 固化闸门 → 适配器轮询管线；新增仅为一份契约 JSON + 场景入口路由。
