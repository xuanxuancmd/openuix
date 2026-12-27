# AGENTS.md — openuix 项目导航与修改纪律

> 本文件是 AI 协作代理与人类维护者共用的**项目单一入口**：项目定位、扩展总览、
> 文档索引、修改纪律、自验证阶梯、启动指南与模拟数据体系。
> 时间基准：Asia/Shanghai。最后更新：2026-12-27。

---

## 1. 项目定位

**openuix = openui 源码 + 本项目扩展的正式家。**

- 本仓库由 [openui](https://github.com/thesysdev/openui)（开源 Generative UI 框架）延续而来：原 openui 仓库**已弃用**（其上另有用户常驻服务，禁止触碰），后续所有修改、演进与维护都在 openuix 进行。
- 与上游的关系：`packages/**`（lang-core / react-lang / react-ui 等官方包）是**冻结基线**；本项目的一切扩展以「不改 packages、只加 demo 层接线」为纪律（例外需在变更记录中显式说明理由）。
- 本轮起所有新能力集中在 `demo/`（后端 mock 服务 + Next.js 前台 + e2e）与 `spec/extend/`（设计文档），契约模块（`packages/lang-core/src/contract/`）已在上一轮定稿。
- **每次修改代码必须同步维护本文档**（见第 4 节修改纪律）。

## 2. 基于 openui 的功能扩展总览

在 openui 官方能力（OpenUI Lang 语言 + 解析器 + 官方提示词管线 + React 运行时）之上，本项目扩展了四块能力：

| # | 扩展 | 内容 | 落点 |
| --- | --- | --- | --- |
| 1 | **lang-core 契约模块** | 数据绑定契约（contract JSON）作为单一事实源：`compileContract`（派生提示词投喂/适配器/fixture/规则/数据层模板五件套）、`validateContract`（结构校验）、`validateLang`（字段白名单校验）、`repair`（别名表 + 编辑距离确定性修复）、`stripDataLayer`（越权数据层剥离）、`contractPromptOptions`/`buildContractSystemPrompt`（官方 generateSystemPrompt 管线投喂，零平行提示词） | `packages/lang-core/src/contract/` |
| 2 | **demo 双内置演化场景** | 工单看板（`list_tickets`，数据每 5s 演化）与企业营收 BI（`list_revenue`，多图表大屏）：草稿生成（MOCK 或真实 LLM）→ 契约管线（剥离/修复/校验）→ ★收藏固化（版本 + 投影指纹闸门）→ 独立大屏 `/published/[id]` 30s 轮询动态刷新 | `demo/backend`、`demo/frontend` |
| 3 | **通用模拟数据自动识别体系**（本次新增） | 人工补充模拟数据后**系统自动识别**：场景注册表改为每请求扫描 `demo/frontend/contracts/*.contract.json`（validateContract 校验，非法跳过不崩溃）；`GET /api/scenarios` 发现接口；后台通用 mock 端点 `GET /api/v1/mock/<tool>`（读 `demo/backend/mock-data/<tool>.json` 静态或 `.mjs` 动态，mtime 缓存热更新）；无手写模板场景由 `generateGenericDashboard` 按契约 modelView 合成模板化看板；内置 inventory（库存）示例场景作为范本 | `demo/frontend/src/lib/contract-registry.ts`、`demo/backend/server.mjs`、`demo/frontend/src/lib/mock-llm.ts`、`demo/frontend/contracts/`、`demo/backend/mock-data/` |
| 4 | **e2e 验证体系** | `node demo/e2e.mjs` 端到端全链路（零第三方依赖、headless）：后端形状/过滤/时变 → 前端生成（SSE 断言 fullDsl）→ 固化闸门（正/负例）→ 适配器经计数代理真实命中后端 → 冷启动冒烟 →（本次新增 G 组）模拟数据自动识别全链路含 mock 文件热更新；报告追加 `demo/e2e-report.md` | `demo/e2e.mjs`、`demo/e2e-report.md`、`demo/backend/test.mjs` |

## 3. 设计文档索引

| 路径 | 一句话说明 |
| --- | --- |
| `spec/extend/OpenUI数据绑定与动态REST刷新实现设计方案.md` | 契约模块 + 动态 REST 刷新的设计方案 v1.1（S1~S15 决策与 §1~§15 章节，一切实现的依据） |
| `spec/extend/方案审查报告-数据绑定与REST刷新.md` | 上述设计方案的独立审查报告（风险与修正项） |
| `demo/docs/代码走读-从静态草稿到动态刷新.md` | 代码走读：草稿生成 → 固化 → 大屏轮询的完整调用链导读 |
| `demo/backend/README.md` | demo 后端（工单/营收演化端点 + 通用 mock 端点）启动与接口说明 |
| `demo/frontend/README.md` | demo 前台启动、场景切换、收藏固化与大屏验证指引 |
| `demo/e2e-report.md` | e2e 各轮验证报告（追加式；含人工验证清单与断言明细） |

## 4. 修改纪律（醒目规则）

> **每次修改代码，必须同步补充"基于 openui 增加了什么功能"的说明**，否则视为未完成的变更。

1. **更新第 2 节清单**：新能力加一行（或修订既有行），写明落点路径。
2. **更新文末变更记录表**：一行一条变更（日期 + 内容 + 主要落点）。
3. **视改动更新文档索引**：影响设计决策的实现改动，同步更新 `spec/extend/` 对应设计文档或 `demo/docs/` 走读文档；e2e 行为变化须反映到 `demo/e2e-report.md` 新章节。
4. **硬性边界**：不改 `packages/**`（契约模块已定稿；发现能力缺口就报告，不要改）；不做 `git commit / git push`（由维护者在确认后处理）；不创建任何 `.env` 文件；一切改动限于 openuix 仓库内。
5. **风格约束**：复用既有契约模块 API，不写平行管线；注释与文案跟随既有风格（运行时错误信息中文、模块注释说明设计出处）。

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

环境变量（均**禁止写入 .env 文件提交**，只做会话级设置）：

| 变量 | 作用 |
| --- | --- |
| `OPENAI_API_KEY` | 配置后走真实 OpenAI 兼容接口；缺省走确定性 MOCK 生成 |
| `OPENAI_BASE_URL` / `OPENAI_MODEL` / `OPENAI_TIMEOUT_MS` | 自定义接口基址 / 模型 / 超时 |
| `MOCK_LLM=1` | 强制确定性 MOCK（即使配了 Key） |
| `TICKET_BACKEND` | 收藏页/大屏的 REST 基址（默认 `http://localhost:3999`） |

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

### 7.3 能力边界

- 通用场景的 MOCK 生成是**模板化看板**（筛选行 + KPI 卡 + 趋势图 + 明细表），布局与文案不如内置场景手写模板精致；
- 要更精致的布局：为该场景在 `demo/frontend/src/lib/mock-llm.ts` 手写 mock 模板（按场景 id 分支），或配置真实 LLM（`OPENAI_API_KEY`）；
- 字段类型由契约 fixture 样本推断（数值 → number 列 / KPI / 趋势 Series；ISO 日期字符串 → 趋势横轴），非常规类型可能只出现在明细表；
- 大屏适配器对失败的 REST 请求回落契约 fixture 渲染（console.warn 留痕），**不**代表后端健康，排查请看后端日志。

## 8. 变更记录表

| 日期 | 变更 | 主要落点 |
| --- | --- | --- |
| 2026-12-27 | 同步导入（commit c1812744）：lang-core 契约模块（编译/校验/修复/官方提示词管线投喂）+ 工单/营收双场景 demo（草稿→收藏固化→30s 轮询）+ e2e 验证体系 + 设计文档 v1.1 与审查报告 | `packages/lang-core/src/contract/`、`demo/`、`spec/extend/` |
| 2026-12-27 | 本次新增：**通用模拟数据自动识别体系**（契约目录每请求扫描 + `/api/scenarios` + 后台 `/api/v1/mock/<tool>` + mtime 热更新 + `generateGenericDashboard` 通用看板合成 + inventory 内置范本）与 **AGENTS.md** | `demo/frontend/src/lib/contract-registry.ts`、`demo/frontend/src/lib/{contract,mock-llm,starters,scenario,system-prompt}.ts`、`demo/frontend/src/app/**`、`demo/frontend/src/components/**`、`demo/frontend/contracts/inventory.contract.json`、`demo/backend/server.mjs`、`demo/backend/mock-data/list_inventory.json`、`demo/backend/test.mjs`、`demo/e2e.mjs`、`AGENTS.md` |
