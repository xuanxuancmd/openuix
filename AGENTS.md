# AGENTS.md — openuix 项目导航与修改纪律

## 1. 项目定位

**openuix = openui 源码 + 本项目扩展功能。**

- 本仓库由 [openui](https://github.com/thesysdev/openui)（开源 Generative UI 框架）延续而来。
- **每次修改代码必须同步维护本文档**。

## 2. 基于 openui 的功能扩展总览

在 openui 官方能力（OpenUI Lang 语言 + 解析器 + 官方提示词管线 + React 运行时）之上，本项目扩展了五块能力：

| # | 扩展 | 内容 | 落点 |
| --- | --- | --- | --- |
| 1 | **lang-core 契约模块** | 数据绑定契约（contract JSON）作为单一事实源：`compileContract`（派生提示词投喂/适配器/fixture/规则/数据层模板五件套）、`validateContract`（结构校验）、`validateLang`（字段白名单校验）、`repair`（别名表 + 编辑距离确定性修复）、`stripDataLayer`（越权数据层剥离）、`contractPromptOptions`/`buildContractSystemPrompt`（官方 generateSystemPrompt 管线投喂，零平行提示词） | `packages/lang-core/src/contract/` |
| 2 | **demo 双内置演化场景** | 工单看板（`list_tickets`，数据每 5s 演化）与企业营收 BI（`list_revenue`，多图表大屏）：草稿生成（MOCK 或真实 LLM）→ 契约管线（剥离/修复/校验）→ ★收藏固化（版本 + 投影指纹闸门）→ 独立大屏 `/published/[id]` 30s 轮询动态刷新 | `demo/backend`、`demo/frontend` |
| 3 | **通用模拟数据自动识别体系** | 人工补充模拟数据后**系统自动识别**：场景注册表改为每请求扫描 `demo/frontend/contracts/*.contract.json`；`GET /api/scenarios` 发现接口；后台通用 mock 端点 `GET /api/v1/mock/<tool>`（读 `demo/backend/mock-data/<tool>.json` 静态或 `.mjs` 动态，mtime 缓存热更新）；无手写模板场景由 `generateGenericDashboard` 按契约 modelView 合成模板化看板；内置 inventory（库存）示例场景作为范本 | `demo/frontend/src/lib/contract-registry.ts`、`demo/backend/server.mjs`、`demo/frontend/src/lib/mock-llm.ts`、`demo/frontend/contracts/`、`demo/backend/mock-data/` |
| 4 | **e2e 验证体系** | `node demo/e2e.mjs` 端到端全链路（零第三方依赖、headless）：后端形状/过滤/时变 → 前端生成（SSE 断言 fullDsl）→ 固化闸门（正/负例）→ 适配器经计数代理真实命中后端 → 冷启动冒烟 →（本次新增 G 组）模拟数据自动识别全链路含 mock 文件热更新；报告追加 `demo/e2e-report.md` | `demo/e2e.mjs`、`demo/e2e-report.md`、`demo/backend/test.mjs` |
| 5 | **流式组合与自适应布局（streaming-composition Wave 1）** | ①组件亲和性关系层：`defineComponent` 新增 `allowedParents`/`allowedChildren` 可选元数据（缺省允许，A2UI 同款），解析侧逐边校验、违规剔除并产出 `UNALLOWED_PARENT`/`UNALLOWED_CHILD` 结构化错误码，prompt 序列化 `### Composition` 小节（仅声明约束时出现）；②图表容器契约：饼图 aspect 预留（内联图例 1.5 / 远程或禁用 1.0、高度档位 [240,640]、0 宽种子 400、失败回表）+ BarChart 密度降级（类目 >18 / 系列 >6 / 柱 >24 自动转表格并说明理由）；③统一验证页 `/verify` 承载全部场景验证（见 §6.1） | `packages/lang-core/src/parser/`、`packages/react-lang/src/library.ts`、`packages/react-ui/src/components/Charts/`、`demo/frontend/src/components/verify/`、`demo/backend/mock-data/` |

## 3. 设计文档索引

| 路径 | 一句话说明 |
| --- | --- |
| `spec/extend/OpenUI数据绑定与动态REST刷新实现设计方案.md` | 契约模块 + 动态 REST 刷新的设计方案 v1.1（S1~S15 决策与 §1~§15 章节，一切实现的依据） |
| `spec/extend/方案审查报告-数据绑定与REST刷新.md` | 上述设计方案的独立审查报告（风险与修正项） |
| `demo/backend/README.md` | demo 后端（工单/营收演化端点 + 通用 mock 端点）启动与接口说明 |
| `demo/frontend/README.md` | demo 前台启动、场景切换、收藏固化与大屏验证指引 |
| `demo/e2e-report.md` | e2e 各轮验证报告（追加式；含人工验证清单与断言明细） |
| `DEMO.md` | 场景构造与演示速查（数据场景两文件法与复杂化清单、/verify 布局场景、复杂意图写法与边界、对话内调试开关、快速验证清单） |
| `research/streaming-composition/08-final-report.md` | 流式组合与自适应布局终稿（亲和性四层模型 + 尺寸责任链 + 双模式 + 模板层，Wave 1 的实施依据） |
| `research/streaming-composition/09-implementation-wave1.md` | Wave 1 实施日志（改动清单、验证结果、遗留项与 Wave 2 建议） |

## 4. 修改纪律（醒目规则）

> **每次修改代码，必须同步补充"基于 openui 增加了什么功能"的说明**，否则视为未完成的变更。

1. **视改动更新文档索引**：影响设计决策的实现改动，同步更新 `spec/extend/` 对应设计文档或 `demo/docs/` 走读文档；e2e 行为变化须反映到 `demo/e2e-report.md` 新章节。

## 5. 修改后如何自验证（四层阶梯）

在仓库根（PowerShell）依次执行，**全部通过才算完成**：

```powershell
# 第 1 层：契约模块（零改动时应全绿）
pnpm --filter @openuidev/lang-core run build        # 构建 dist（demo/frontend 的 link: 依赖需要它）
pnpm --filter @openuidev/lang-core run test         # vitest 全量（含契约模块 498 项）
pnpm --filter @openuidev/lang-core run typecheck   # tsc --noEmit

# 第 2 层：demo 后端（工单/营收 230 项 + 通用 mock 端点 13 项 = 243 项）
node demo/backend/test.mjs

# 第 3 层：demo 前台（无 API Key / MOCK 默认路径可构建）
pnpm --dir demo/frontend build

# 第 4 层：端到端全链路（生成→校验→固化→大屏轮询→冷启动冒烟→模拟数据自动识别）
node demo/e2e.mjs
```

**e2e 端口参数化**（3000/3999 常被其他项目占用时，绝不 kill 非自己启动的进程）：

```powershell
$env:E2E_FRONTEND_PORT = "3002"   # 前台（默认 3000）
$env:E2E_BACKEND_PORT   = "4003"   # 后台（默认 3999）
$env:E2E_PROXY_PORT     = "4004"   # 计数代理（默认 3998）
node demo/e2e.mjs
```

`NEXT_DIST_DIR` 由 e2e 固定为 `.next-e2e`（与可能存在的常驻 dev 服务的 `.next/` 隔离，结束后自动清理）。e2e 只读写 `demo/e2e-report.md`、`demo/e2e-logs/` 与 `demo/frontend/.data`（临时态，结束恢复）。

## 6. 如何启动 demo 供人工手动验证

首次使用（环境准备）：

```powershell
pnpm install --filter @openuidev/lang-core   # 装契约模块依赖（构建脚本审批可跳过，随后手动 build）
pnpm --filter @openuidev/lang-core run build  # 生成 dist
pnpm --dir demo/frontend install              # 前台依赖（link: 依赖需要上一步的 dist）
```

日常启动（两个终端）：

```powershell
node demo/backend/server.mjs              # 终端 1：后台 REST（默认 http://127.0.0.1:3999，PORT 可改）
pnpm --dir demo/frontend dev              # 终端 2：前台（默认 http://localhost:3000，PORT 可改）
```

浏览器打开 <http://localhost:3000>：左侧对话选场景（工单看板 / 企业营收 BI / 库存看板…）→ 快捷指令生成 → 右侧画布预览 → ★收藏固化 → 打开收藏进入 `/published/[id]` 动态大屏（30s 轮询）。

人工验证清单（逐项操作步骤与预期现象）见 **`demo/e2e-report.md`** 对应轮次章节的表格：

- 「营收场景人工验证清单」（场景入口/生成/画布/固化/大屏/周期刷新/筛选联动）；
- 「模拟数据自动识别人工验证清单」（内置范本/库存生成/固化与大屏/mock 数据热更新/人工补充新场景）。

### 6.1 统一验证页 /verify —— 新增验证点遵守的原则

> 所有场景验证共用同一个大页面：`http://localhost:3000/verify`（左 LUI 场景选择 + 右画布，与主页面同款渲染链路）。新增验证点时遵守：

1. **不另建平行 demo**：不用 Storybook/独立测试页承载验证场景，全部收敛到 /verify（后续 Demo 5/6/7/9 落地时同样挂进此页）。
2. **场景用下拉框区分并分组**：「数据场景（既有）」（GET /api/scenarios 实时发现，原样接入，**老场景永不删除**）+「布局验证场景（新增）」；新验证点 = 在 `demo/frontend/src/components/verify/VerifyClient.tsx` 的 `LAYOUT_SCENARIOS` 数组加一项（占位场景先以禁用态出现）。
3. **场景命名 ≤10 字**（含括号）：简短主名 +（验证功能点），如「柱饼同行（留白治理）」；既有数据场景保持原名不加备注。
4. **场景数据必须关联后台**：布局验证场景的数据放 `demo/backend/mock-data/<tool>.json`（通用端点 `/api/v1/mock/<tool>` 直接服务，无需契约），前端不硬编码数据；验证程序用官方 Query 数据层语句绑定，不写平行组件集。
5. **断言从探针读数**：`window.__probe`（resizeLog / domOrder / errors），探针只观测不干预。
6. **BEFORE/AFTER 证据**：图表/渲染行为类改动必须在改代码前先采 BEFORE（仓库无 git 基线可回退），证据与数值落 `research/streaming-composition/evidence/`。

## 7. 模拟数据体系（核心章节：人工补充数据即新场景）

### 7.1 内置演化场景

- **工单看板**（`tickets` / `list_tickets`）：`GET /api/v1/tickets?days=&status=`，内存 store 每 5s（`TICK_MS` 可调）演化（新增工单/估价核定/状态翻转）；
- **企业营收 BI**（`revenue` / `list_revenue`）：`GET /api/v1/revenue?months=&segment=`，当月新订单推高营收 + 地区占比微移 + ARPU 重算；
- 两场景 y 侧字段名刻意不同于 x 侧（y→x 投影只发生在前端适配器一处），数据相邻两次请求必然不同，30s 轮询肉眼可见。

### 7.2 人工补充模拟数据指南（只需两个文件）

**① `demo/frontend/contracts/<名>.contract.json`** —— 数据契约（四块结构）：

- `rest.path` 写 **`/api/v1/mock/<tool>`**（指向通用 mock 端点）；
- `backendSchema` 描述后端响应形状（y 侧字段名随意，甚至刻意不同于 x 侧）；
- `projection` 把 y 侧映射到 x 侧（rows 行字段共享一个数组前缀；标量输出同源）；`modelView` 声明变量名（全小写）、字段、筛选状态、defaults 与 `refreshInterval`（建议 30）；`aliases` 覆盖常见 y 侧名以便 repair 兜底；
- 最省事的做法：**整段复制 `inventory.contract.json` 改字段**。

**② `demo/backend/mock-data/<tool>.json`** —— 模拟数据（结构对齐 backendSchema）：

- 或用 **`<tool>.mjs`**：`export default <数据>` 或 `export default (params) => <数据>`（每次请求动态求值，params 为查询参数对象）。

**放好后刷新浏览器即自动识别**（不改代码、不重启任何进程）：

1. 场景切换器出现新场景按钮（`/api/scenarios` 每请求实时扫描契约目录）；
2. 自动出现「生成{title}看板」式提问模板（starters 按场景动态生成）；
3. 生成 → ★收藏固化 → 大屏 30s 轮询**全链路可用**（同一套契约管线零改动复用）；
4. **改 mock JSON 文件内容，下个轮询周期（默认 30s）大屏即变化**（服务端 mtime 缓存重读，无需重启）。

最小可复制示例（inventory 两文件关键片段）：

```jsonc
// demo/frontend/contracts/inventory.contract.json（节选）
{
  "contractVersion": 1,
  "tool": "list_inventory",                       // 契约文件名建议与 tool 呼应
  "title": "库存看板",
  "rest": { "method": "GET", "path": "/api/v1/mock/list_inventory", "auth": "none" },
  "backendSchema": { "properties": {
    "items": { "type": "array", "items": { "properties": {
      "sku_id": { "type": "string" }, "item_name": { "type": "string" },
      "stock_qty": { "type": "integer" }, "warehouse_loc": { "type": "string" },
      "updated_at": { "type": "string", "format": "date-time" } } } },
    "meta": { "properties": { "total_skus": { "type": "integer" }, "low_stock": { "type": "integer" } } }
  } },
  "projection": {
    "rows": { "sku": "items[*].sku_id", "name": "items[*].item_name",
              "stock": "items[*].stock_qty", "warehouse": "items[*].warehouse_loc",
              "day": "items[*].updated_at" },      // y→x 映射
    "totalSkus": "meta.total_skus", "lowStock": "meta.low_stock"
  },
  "modelView": {
    "var": "datainventory",                       // 全小写标识符（词法器约束）
    "fields": ["sku", "name", "stock", "warehouse", "day"],   // 必须与 rows 键一致
    "states": { "warehouse": { "type": "string", "default": "all",
                "options": [["all", "全部仓库"], ["SH01", "上海一号仓"], "..."] } },
    "defaults": { "rows": [], "totalSkus": 0, "lowStock": 0 },  // 键 = rows + 标量
    "refreshInterval": 30
  },
  "aliases": { "sku_id": "sku", "item_name": "name", "stock_qty": "stock", "...": "..." }
}
```

```jsonc
// demo/backend/mock-data/list_inventory.json（节选，结构对齐 backendSchema）
{
  "items": [
    { "sku_id": "SKU-1001", "item_name": "27寸4K显示器",
      "stock_qty": 86, "warehouse_loc": "SH01", "updated_at": "2026-12-26T09:40:00Z" }
    // ……10~20 行即可
  ],
  "meta": { "total_skus": 14, "low_stock": 5 }
}
```

## 8. 变更记录

| 日期 | 内容 | 主要落点 |
| --- | --- | --- |
| 2026-12-27 | 真实 LLM 流式化 + LUI 对话内实时调试 + DEMO.md（stream-fix / lui-toggles / chat-debug-inline 三子代理接力）：①`/api/chat` 改真流式（`stream:true` 逐 delta 透传，**保持 LlmCall `(messages)=>Promise<string>` 契约、契约管线与反思重试零改动**）——思考型模型（glm-5.3）思考流（`reasoning_content`）经 `]]>openui:context` 协议节以"🧠 模型思考中"过程消息展示，程序正文（`content`）带 `]]>openui:content` 标记边生成边流出、`root =` 落地画布即逐语句生长；含标记的 assistant 消息不进后续 LLM 历史（历史形状与改造前一致）；反思重试每轮新 messageId；超时为每轮总超时且 START/END 兜底。实测：首字节 1.97s、画布 164.8s 开始生长、171s RUN_FINISHED（300s 预算）；MOCK 三场景 SSE 逐字节 MD5 一致、e2e 149/149。②「DSL」「Prompt」调试开关（ThreadHeader end 槽零占位 chip）为**对话内实时穿插**：Prompt 开 → 请求瞬间（实测 +74ms，先于 LLM 调用）出现 `📋 本轮发送给 LLM 的提示词（实时）` 消息（逐条展示该轮真实消息，反思轮带错误反馈、按轮编号 -2/-3）；DSL 开 → 生成完成后出现 `📄 本轮生成的 DSL（实时终稿）`（代码围栏）；调试消息带 `│ ` 行前缀（防 hasLangSyntax 答案槽劫持）+ `]]>openui:` 标记（不进 LLM 历史、经 latest-dsl 前缀跳过不驱动画布——全开/全关画布与 generated-dsl 逐字节一致）；`POST /api/debug/prompt` 保留为 curl 预检端点。③新增 `DEMO.md` 场景构造速查；README FAQ 同步更新 | `demo/frontend/src/app/api/chat/route.ts`、`src/app/api/debug/prompt/route.ts`、`src/components/{DebugInspector,HomeClient,DraftCanvas}.tsx`、`src/lib/{debug-flags,latest-dsl}.ts`、`src/app/globals.css`、`DEMO.md`、`README.md`、`research/streaming-composition/evidence/{stream-fix,lui-toggles,chat-debug-inline}/` |
| 2026-12-27 | 主页面体验修复（chat-ux）：①"卡住没动静"定性——MOCK 全链路 ~0.5s 健康，真凶为 `/api/chat` 的 `openAICall` 非流式聚合（`stream:false`：glm-5.3 看板任务直连实测 92.5s/2.3 万字符，叠加契约提示词两轮均 120s 触顶超时 RUN_ERROR），画布新增"生成中…已等待 N 秒"状态条（`useThread isRunning` 驱动）；②核实前端画布为流式渲染（模板 root 先行 + Playwright 实测 MOCK 画布 DOM 10→141 渐进增长），真实 LLM 观感受非流式聚合拖累——根治（`stream:true` 透传）待决策；③修复场景 tab 被覆盖布局 bug：ThreadHeader 三列网格中央标题列（自动命名长标题，max-width 360px）把 start 列压到 6px 致 tab 被盖（elementFromPoint 命中标题而非按钮），`showChatTitle={false}` 官方 prop 修复，修复后相交面积 7149px²→0 | `demo/frontend/src/components/DraftCanvas.tsx`、`demo/frontend/src/components/HomeClient.tsx`、`demo/frontend/src/app/globals.css`、`demo/frontend/README.md`、`research/streaming-composition/evidence/chat-ux-fix/` |
| 2026-12-27 | streaming-composition Wave 1 落地：①lang-core 关系层亲和校验（allowedParents/allowedChildren 元数据 + 逐边校验 + UNALLOWED_PARENT/UNALLOWED_CHILD 错误码 + prompt Composition 序列化，新增 16 用例、全量 514 全绿）；②react-ui 图表容器契约（饼图 aspect 1.5/1.0 + 高度档位 + 0 宽种子 + 失败回表、BarChart 密度降级转表格，新增 30 用例）；③react-lang defineComponent 类型放宽；④demo/frontend 切工作区 link: 栈并新增统一验证页 /verify（场景下拉框、老场景共存、Query 数据绑定、探针）；⑤demo/backend 新增 3 个布局验证 mock 文件；四层阶梯全绿 + BEFORE/AFTER 证据 | `packages/lang-core/src/parser/`、`packages/react-lang/src/library.ts`、`packages/react-ui/src/components/Charts/`、`demo/frontend/`、`demo/backend/mock-data/`、`research/streaming-composition/` |
| 2026-12-27 | 模型接入改为 `demo/frontend/.env` 文件配置（Next.js 自动加载，dev 运行中修改即时生效），撤销「不创建 .env」硬性边界，提供 `.env.example` 模板，并以 DSH hw-gateway（glm-5.3，OpenAI 兼容协议）实配验证全链路 | `demo/frontend/.env`、`demo/frontend/.env.example`、`AGENTS.md`、`demo/frontend/README.md` |

