# demo/frontend —— 前台 Demo（左 1/3 对话 + 右画布 · 契约自动发现多场景）

Next.js 独立应用（结构参考 `examples/agent-frameworks/vercel-ai-sdk`，置于 `demo/frontend/`，**不注册进 examples 目录体系**）。验证《OpenUI 数据绑定与动态 REST 刷新实现设计方案》（v1.1）的核心闭环：

> **AI 草稿（静态）→ 收藏固化 → 收藏页动态 REST 周期刷新**

内置示例场景（同一契约管线零改动复用，验证「复杂场景机制不变」）：

- **工单看板**（契约 `list_tickets`）：按时间范围/状态筛选，KPI + 明细表；
- **企业营收 BI**（契约 `list_revenue`）：复杂注入数据 —— 多字段（月/业务线/地区）、多指标
  （营收/订单量/ARPU）、多图表（LineChart 月度趋势 + Series、BarChart 业务线对比、
  PieChart 地区占比 + Slice、KPI 卡 @Sum/@Avg/@Round、Table 明细）、Select 筛选联动、
  手动刷新 Button + `Action([@Run(datarevenue)])`；
- **库存看板**（契约 `list_inventory`）：**模拟数据自动识别体系**的内置范本 —— 契约指向
  通用 mock 端点 `/api/v1/mock/list_inventory`（`demo/backend/mock-data/list_inventory.json`），
  通用看板由 `generateGenericDashboard` 按契约 modelView 合成（筛选行 + KPI + 趋势 + 明细表）。

**场景注册表已改为契约目录自动发现**（`src/lib/contract-registry.ts` 每请求实时扫描
`contracts/*.contract.json`，`GET /api/scenarios` 为发现入口）：人工把新契约 + mock 数据
两个文件放进目录，**刷新浏览器即出现新场景**（不改代码、不重启）；完整指南与示例见
仓库根 `AGENTS.md` 第 7 节。

三部分拓扑（宿主服务端点全部由本应用的 Next.js API routes 承担，`demo/backend` 保持纯业务 REST）：

```
浏览器
 ├─ 首页（对话 + 画布）
 │   ├─ 左：AgentInterface 对话区（ThreadHeader 场景入口「工单看板 / 企业营收 BI / 库存看板…」
 │   │      + starters 快捷指令随场景动态生成；fetchLLM → /api/chat，AG-UI SSE 流）
 │   └─ 右：画布（草稿 fixture 静态预览 + 收藏固化 + 收藏列表）
 ├─ Next.js API routes（宿主服务端，本应用内）
 │   ├─ POST /api/chat      scenario 参数按发现列表校验（未知 400）→ 同一 compileContract
 │   │                      + 官方 generateSystemPrompt 管线组装提示词 + 生成闭环（§9.1）
 │   ├─ GET  /api/scenarios 契约自动发现（每请求实时扫描 contracts/，mtime 缓存）
 │   ├─ POST /api/publish   固化闸门（按 DSL 工具名在发现列表路由契约；S8 复检 + S12 指纹）
 │   └─ GET  /api/published 收藏列表
 └─ /published/[id] 收藏大屏（同一 DSL + 全部已发现契约的适配器 toolProvider 直连
      demo/backend，Renderer 按 DSL 中 Query 工具名自动路由；REST 失败回落契约 fixture；
      refreshInterval=30s 周期轮询 + 「最后刷新时间」角标 + 「工具」徽标）
```

## 快速开始（3 步）

```bash
# 0. 前置：Node.js ≥ 20；仓库根目录执行
# 1. 构建源码版 lang-core（契约模块所在，demo 以 link: 依赖它）
pnpm --filter @openuidev/lang-core run build

# 2. 启动外部业务 REST（工单 + 营收双端点，时变数据源，默认 http://127.0.0.1:3999）
node demo/backend/server.mjs

# 3. 安装并启动前台（默认 http://localhost:3000）
pnpm --dir demo/frontend install
pnpm --dir demo/frontend dev
```

打开 <http://localhost:3000>，先在对话区顶部选场景，再点快捷指令：

**场景一 · 工单看板**（默认）：

1. **生成**：点「工单看板」→ `/api/chat` 用工单契约派生 ToolSpec + 官方 `generateSystemPrompt`
   组装系统提示词；MOCK 模式确定性生成引用契约字段的组件树，并**故意**输出一个错误字段
   （`data.rows.subject`，后端字段名）与越权数据层，走 `剥离 → repair → validate → 注入数据层模板`
   修复链 —— 聊天里先出现「契约管线报告」说明 `autoFixed: subject -> title`，随后是可渲染的 fullDsl；
2. **草稿**：右侧画布以 §10.2 **方案 B**（契约 fixture 作 stub provider）静态渲染同一份 DSL；
   对话流内 GenUI 消息则是 **方案 A**（不传 toolProvider，Query 显示 defaults）；
3. **固化**：点击「★ 收藏固化」→ `POST /api/publish`（服务端按 DSL 工具名过对应契约闸门）
   → 持久化到 `.data/published.json`，画布下方出现收藏入口；
4. **动态刷新**：打开 `/published/[id]` 大屏 —— 同一 DSL 这次带契约适配器 toolProvider 直连
   `demo/backend`（`GET /api/v1/tickets?days=7&status=open`，`list[*].subject → title` 等
   y→x 投影只发生在适配器一处）；后端每 5 秒演化数据，**30 秒轮询**后表格/角标肉眼可见地变化。

**场景二 · 企业营收 BI**：切到「企业营收 BI」入口后同一条流程，只是契约换成 `revenue.contract.json`：

1. **生成**：点「企业营收 BI」→ 同一管线（compileContract + 官方 generateSystemPrompt + 生成闭环）
   组装营收系统提示词；MOCK 确定性生成**多图表组件树**（LineChart 月度趋势 + Series、
   BarChart 业务线对比、PieChart 地区占比 + Slice、KPI 卡 @Sum/@Avg/@Round、Table 明细、
   Select 时间范围/业务线筛选联动、手动刷新 Button + `@Run(datarevenue)`），同样**故意**
   含 1 个 y 侧错误字段（`datarevenue.rows.rev_amount`，别名表修复为 `revenue`）与 3 条越权
   数据层（`$months`、`$segment`、`datarevenue` Query）—— 管线报告可见
   `剥离 3 条 · autoFixed: rev_amount -> revenue`；
2. **草稿**：画布 fixture provider 注册了**两个**工具（`list_tickets` + `list_revenue`），
   按 DSL 中 Query 工具名自动路由 —— 营收草稿用营收契约 fixture 静态渲染（方案 B），
   对话内为 defaults 静态（方案 A）；
3. **固化**：画布按草稿检测到的契约提交指纹，服务端路由到 `revenue` 契约过闸门；
4. **动态刷新**：营收大屏徽标含「工具 list_revenue」；后端当月营收被新订单持续推高、
   地区占比微移、ARPU 重算 —— 30 秒轮询后 KPI/图表/表格肉眼可见变化；切换筛选
   （近 6/12/24 个月 × 业务线）Query 重查，点「立即刷新」强制重取。

> **契约变量名唯一化（§15）**：营收契约 `modelView.var = datarevenue`（小写标识符，
> 与工单的 `data` 不同名），同页多数据源互不覆盖。注：契约模块校验要求 var 为全小写
> 标识符（PascalCase 会被词法器切成组件名 token），故不能使用 `dataRevenue` 驼峰写法。

## 环境变量（可选，通过 `demo/frontend/.env` 配置）

复制 `.env.example` 为 `.env` 后按需填写：`next dev` / `next build` 自动加载，**dev 运行中修改即时生效**（无需重启）；`.env` 已被根 `.gitignore` 忽略，真实密钥不入库。不配置 `OPENAI_API_KEY` 时走确定性 MOCK 生成，零依赖可运行：

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `OPENAI_API_KEY` | （空→MOCK） | 配置后走真实 OpenAI 兼容接口；未配置时 MOCK_LLM 确定性生成（默认开启） |
| `OPENAI_BASE_URL` | `https://api.openai.com/v1` | OpenAI 兼容接口基址（可指向任意兼容网关） |
| `OPENAI_MODEL` | `gpt-4o-mini` | 真实模式使用的模型名 |
| `OPENAI_TIMEOUT_MS` | `60000` | 真实模式单次调用超时（毫秒） |
| `MOCK_LLM` | （未配 Key 时等价于 1） | `MOCK_LLM=1` 强制确定性生成（有 Key 也走 MOCK）；`0` 不改变默认行为 |
| `TICKET_BACKEND` | `http://localhost:3999` | 收藏页轮询的 demo/backend 基址（运行时读取；两场景端点同进程，共用一个基址） |
| `NEXT_DIST_DIR` | （默认 `.next`） | Next 编译目录（含 dev 锁）。同目录并行第二个 dev server 时需换值（e2e 用 `.next-e2e`）；日常不用设置 |

示例（`demo/frontend/.env`）：

```dotenv
# 真实 LLM 模式（任意 OpenAI 兼容网关）
OPENAI_API_KEY=sk-...
OPENAI_BASE_URL=https://api.openai.com/v1
OPENAI_MODEL=gpt-4o-mini

# 强制 MOCK（即使配了 Key）
# MOCK_LLM=1
```

也可以沿用 shell 环境变量临时覆盖（优先级高于 `.env`；e2e 即以此注入 `MOCK_LLM=1`，不受 `.env` 影响）：

```powershell
# 真实 LLM 模式（临时覆盖）
$env:OPENAI_API_KEY="sk-..."; $env:OPENAI_BASE_URL="https://api.openai.com/v1"; pnpm --dir demo/frontend dev

# 强制 MOCK（即使配了 Key）
$env:MOCK_LLM="1"; pnpm --dir demo/frontend dev

# 换端口（后端 3998，前台 3001；Next 16 同目录第二个 dev 需换 NEXT_DIST_DIR）
$env:PORT="3998"; node demo/backend/server.mjs
$env:PORT="3001"; $env:NEXT_DIST_DIR=".next-e2e"; $env:TICKET_BACKEND="http://localhost:3998"; pnpm --dir demo/frontend dev
```

## MOCK_LLM 说明

- **无任何外部依赖、无 API Key 即可运行**（端到端验证的前置条件）；
- 纯函数确定性输出：同一（场景 × 提示词）永远得到同一组件树；内置两场景按关键词在
  「看板 / 图表 / 表格」三个模板间分支；**无手写模板的场景（契约自动发现，如库存）
  由 `generateGenericDashboard` 按契约 modelView 合成模板化看板**（筛选行 + KPI 卡 +
  趋势图 + 明细表，零错误直出）；
- 内置两场景的模板**故意**包含：一个契约别名表可修的错误字段（工单 `data.rows.subject`；
  营收 `datarevenue.rows.rev_amount`）+ 一段越权数据层（工单 2 条；营收 3 条），用于演示
  `stripDataLayer → repair(别名修复) → validateLang` 修复链与 S1 剥离；通用场景只带越权
  数据层（剥离演示），字段全部来自契约（零修复直出）；
- 生成闭环（§9.1）对 MOCK 与真实模式同一条代码路径：校验失败时反思回灌重试 ≤2，
  仍失败则 `RUN_ERROR` 阻断（聊天显示错误 Callout）。

## 关键实现映射（v1.1 文档 → 本目录）

| 文档机制 | 落地 |
| --- | --- |
| §5/§6.2 契约编译 + 官方管线投喂 | `src/lib/contract-registry.ts`（契约自动发现：扫描 `contracts/*.contract.json` + validateContract + mtime 缓存）、`src/lib/contract.ts`（compileScenario/projectionHash/按 DSL 工具名路由/adaptersForBackend）、`src/lib/system-prompt.ts`（按场景对象缓存的 generateSystemPrompt + contractPromptOptions）；组件库规格由 `scripts/gen-library-spec.mjs` 从 `src/library.ts` 生成 → `src/generated/spec.json` |
| §9.1 生成闭环（剥离→repair→validate→反思≤2→拼接数据层） | `src/lib/chat-pipeline.ts` + `src/app/api/chat/route.ts`（scenario 参数按发现列表校验，未知 400；MOCK 模板在 `src/lib/mock-llm.ts`，全场景共用修复链） |
| §10.2 草稿静态渲染 | 画布 fixture provider（方案 B，全部已发现契约注册，按 DSL 工具名路由）+ 对话内 defaults（方案 A，AgentInterface 默认行为） |
| §10.3 固化闸门 | `src/app/api/publish/route.ts`（按 DSL 工具名在发现列表路由契约后 S8 复检 + S12 projectionHash） |
| §10.4 收藏页动态刷新 | `src/app/published/[id]/page.tsx` + `src/components/PublishedView.tsx`（全部已发现契约的适配器 toolProvider、REST 失败回落契约 fixture、最后刷新时间角标、工具徽标、onError 结构化上屏） |
| §4.2 契约（单一事实源） | `contracts/*.contract.json`（tickets / revenue / inventory…，与 demo/backend 端点规格一致） |
| §15 多契约变量名唯一化 | 营收契约 `modelView.var = datarevenue`（≠ 工单 `data` ≠ 库存 `datainventory`）；适配器/收藏/固化按 `Query("工具名")` 路由，场景互不干扰 |
| 模拟数据自动识别 | `GET /api/scenarios`（发现入口）+ 首页 server component 每请求扫描注入 + `src/lib/starters.ts`（通用场景提问模板自动生成）；人工补充指南见仓库根 `AGENTS.md` 第 7 节 |
| 布局硬性要求（左约 1/3 对话 + 右画布） | `AgentInterface` + `Workspace` 槽自绘（`src/app/page.tsx` server 入口 + `src/components/HomeClient.tsx` 客户端主体），比例经 `src/app/globals.css` 最小覆盖（对话区 flex:1 / 画布 flex:2，均 420px 底线） |

## 常用命令

```bash
pnpm --dir demo/frontend install      # 安装（lang-core/react-ui/react-lang/react-headless 均为工作区 link: 源码版）
pnpm --dir demo/frontend dev          # 开发（predev 自动重新生成组件库规格）
pnpm --dir demo/frontend build        # 生产构建（无 API Key / MOCK 默认下可通过；prebuild 自动生成规格）
pnpm --dir demo/frontend start        # 生产启动（需先 build）
node demo/e2e.mjs                     # 端到端验证（端口可用 E2E_FRONTEND_PORT/E2E_BACKEND_PORT/E2E_PROXY_PORT 覆盖）
```

## 常见问题

- **画布/收藏页不显示数据**：确认 `demo/backend` 已启动（默认 3999 端口），收藏页角标会显示实际请求的基址；改端口用 `TICKET_BACKEND` 环境变量。REST 请求失败时大屏回落契约 fixture 渲染（console.warn 留痕）—— 那只是兜底，不是后端健康。
- **新增/修改契约后场景没出现**：场景注册表每请求实时扫描 `contracts/`，**刷新浏览器**即生效（无需重启）；确认文件名以 `.contract.json` 结尾且通过 validateContract（非法契约被跳过，server 控制台有 console.warn）。
- **改动契约后收藏失效**：`projectionHash` 指纹不匹配是设计行为（S12）—— 重新生成草稿再固化。各契约指纹独立计算，互不影响。
- **mock 数据改了没变化**：mock 端点按 mtime 缓存重读，保存文件后**下个轮询周期（默认 30s）**大屏即反映；确认改的是 `demo/backend/mock-data/<tool>.json`（静态）或 `.mjs` 导出。
- **组件库规格**：`src/generated/spec.json` 由 `pnpm --dir demo/frontend gen:spec` 从 `src/library.ts`（react-ui `openuiLibrary`）生成，已入库；升级 react-ui 版本后重跑该命令。
- **Windows 端口占用**：`demo/backend` 用 `PORT=3998 node demo/backend/server.mjs`（PowerShell：`$env:PORT="3998"; node demo/backend/server.mjs`），前台对应设置 `TICKET_BACKEND=http://localhost:3998`。
- **真实 LLM 模式的等待与超时**：`/api/chat` 为**真流式**（`stream:true`）——思考型模型（如 glm-5.3）的思考流（`reasoning_content`）与程序正文（`content`）都边生成边透出（首 SSE 字节 ~2s 到达，思考流以 `🧠 模型思考中` 过程消息展示，正文含 `root =` 后画布逐语句生长），等待期间画布头部有「生成中 · 已等待 N 秒」状态条。注意思考相位可达数分钟且随网关负载波动（实测 163~235s）：`OPENAI_TIMEOUT_MS`（默认 120s）是**每轮调用的总超时**，预算不足会在思考中途 abort（已流出的内容留在界面上，随后 RUN_ERROR）——建议调到 `300000` 及以上。MOCK 模式几乎瞬时、只短暂闪现状态条。
- **LUI 调试开关（DSL / Prompt）**：ThreadHeader 右上两个 toggle——「DSL」实时显示画布草稿程序（生成期间随流增长）；「Prompt」经 `POST /api/debug/prompt` 预演**下一次调用将发送的完整提示词**（system prompt + 消息数组，纯确定性组合、不调 LLM；含 `]]>openui:` 协议标记的流式过程消息已按真实调用同样剔除，反思重试轮不在此预演范围）。
- **对话顶部场景 tab 被内容盖住**：ThreadHeader 为 `1fr/auto/1fr` 三列网格，中央聊天标题列（自动命名的长标题，上限 360px）会与 start 槽的场景 tab 行（约 234px）在 420px 对话列内争抢轨道 —— 首页已用 `showChatTitle={false}` 关闭标题列消除覆盖（见 `HomeClient.tsx` 对应注释）。
- **同目录第二个 dev server 报 "Another next dev server is already running"**：Next 16 的 dev 锁在 distDir 下按项目目录互斥 —— 给第二个实例设 `NEXT_DIST_DIR`（如 `.next-e2e`）即可。
