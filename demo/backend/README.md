# demo/backend — 外部业务系统 REST Demo（时变数据源：工单 + 企业营收 BI + 通用 mock 端点）

模拟「被集成方」的外部业务系统：一个**纯 Node.js、零第三方依赖**的 REST 服务，
为 openui 收藏页「动态 REST 周期刷新」演示提供数据源。含两个示例场景的数据源：

- **工单**（`GET /api/v1/tickets`）——第一个示例场景「工单看板」；
- **企业营收 BI**（`GET /api/v1/revenue`）——第二个示例场景：用复杂注入数据
  （多字段 / 多指标 / 多图表 / 筛选联动）演示「复杂场景机制不变」——同一契约管线零改动复用；
- **通用 mock 端点**（`GET /api/v1/mock/<tool>`）——模拟数据自动识别体系的后台数据源：
  人工往 `mock-data/` 目录放 `<tool>.json` / `<tool>.mjs` 即为任意新场景供数（内置范本：
  `list_inventory` 库存场景）。

它是本演示三部分之一（其余两部分：`packages/` 源码契约模块、`demo/frontend/` 前台 demo），
对应设计方案《OpenUI数据绑定与动态REST刷新实现设计方案》§4.2 契约的 `backendSchema` 落地，
即时序图中 "RS 真实 REST 接口" 一角。

**为什么数据必须随时演化**：收藏页每 30 秒轮询一次（契约 `modelView.refreshInterval: 30`），
本服务默认每 5 秒演化一次，保证相邻两次请求结果肉眼可见不同——轮询刷新才有演示意义。

## 快速开始

前置：Node.js ≥ 20（与仓库 `engines` 一致）。仅用内置模块，**无需任何 install**。

```bash
# 在仓库根目录
node demo/backend/server.mjs

# 或在 demo/backend 目录下
node server.mjs
```

启动后输出（默认监听 `http://127.0.0.1:3999`）：

```
[backend-demo] 外部业务系统 REST 服务已启动: http://127.0.0.1:3999
[backend-demo] 数据每 5000ms 演化一次；接口: GET /api/v1/tickets?days=7&status=open · GET /api/v1/revenue?months=12&segment=all
```

### 环境变量

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `PORT` | `3999` | 监听端口；设为 `0` 则随机端口（启动日志打印实际值） |
| `HOST` | `127.0.0.1` | 监听地址 |
| `TICK_MS` | `5000` | 数据演化间隔（毫秒）；测试与演示可调快 |
| `MAX_TICKETS` | `500` | 工单内存 store 上限，超出按 `created_at` 丢弃最老工单 |

> 端口约定：默认 **3999**，避开 Vite 前端 dev（5173）等常用端口。被占用时用
> `PORT=3998 node server.mjs`（Windows PowerShell：`$env:PORT="3998"; node server.mjs`）换端口。

## 接口文档

### `GET /api/v1/tickets`（工单场景）

查询参数（均可省略，可任意组合；参数名区分大小写，未知参数被忽略）：

| 参数 | 合法值 | 语义 |
| --- | --- | --- |
| `days` | 整数 `1..365` | 仅返回最近 n 天内创建的工单（按 `created_at` 与请求时刻比较，下界含当天）；空串 `?days=` 视为省略 |
| `status` | `open` \| `closed` | 按状态过滤，大小写敏感 |

响应 `200`（形状严格，与契约 `backendSchema` 一致）：

```json
{
  "list": [
    {
      "id": "TCK-0007",
      "subject": "VPN 连接频繁掉线",
      "created_at": "2026-12-27T03:35:12.481Z",
      "amount": 1234.56,
      "status": "open"
    }
  ],
  "meta": { "total": 1 }
}
```

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | string | 工单号，`TCK-xxxx` 自增，服务生命周期内唯一 |
| `subject` | string | 工单标题（随机生成） |
| `created_at` | string | 创建时间，**ISO8601 UTC**（如 `2026-12-27T03:35:12.481Z`） |
| `amount` | number | 金额；新工单会经历一次「估价核定」而变动 |
| `status` | string | `open` / `closed`；老工单会被周期性关闭 |

- `list` 按 `created_at` 倒序（最新在前）。
- `meta.total` 是**过滤后的条数**，恒等于 `list.length`。
- 刻意保留 snake_case 的 `created_at`：这是后端（y 侧）命名，与 DSL 侧投影名
  `title` / `day`（契约 `projection`）不同。y→x 映射只发生在前端适配器一处：

```js
// 适配器（y → x），来自设计方案 §5 compileContract 生成的 adapterSource
const j = await (await fetch("http://127.0.0.1:3999/api/v1/tickets?days=7&status=open")).json();
const normalized = {
  rows: j.list.map((t) => ({ title: t.subject, day: t.created_at, amount: t.amount, status: t.status })),
  total: j.meta.total,
};
```

### `GET /api/v1/revenue`（企业营收 BI 场景）

多字段 / 多指标网格数据：每行 = 一个「月份 × 业务线 × 地区」单元格（营收单位**万元**）。
y 侧字段刻意与 x 侧不同以演示投影价值（`stat_month/biz_line/region_name/rev_amount/ord_cnt`
vs `month/segment/region/revenue/orders`），`meta` 给总营收 / 订单量 / ARPU 汇总。

查询参数（均可省略，可任意组合；参数名区分大小写，未知参数被忽略）：

| 参数 | 合法值 | 语义 |
| --- | --- | --- |
| `months` | 整数 `1..24` | 仅返回最近 n 个自然月（**含当月**）；空串 `?months=` 视为省略 |
| `segment` | `all` \| `cloud` \| `hardware` \| `saas` \| `service` | 按业务线过滤，大小写敏感；`all` = 全部业务线 |

响应 `200`（形状严格，与营收契约 `backendSchema` 一致）：

```json
{
  "records": [
    {
      "stat_month": "2026-08",
      "biz_line": "saas",
      "region_name": "华东",
      "rev_amount": 210.42,
      "ord_cnt": 18
    }
  ],
  "meta": { "total_rows": 192, "total_revenue": 3210.5, "total_orders": 1450, "arpu": 22.14 }
}
```

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `stat_month` | string | 统计月份，`YYYY-MM`（y 侧；DSL 侧投影名 `month`） |
| `biz_line` | string | 业务线 key：`cloud/hardware/saas/service`（y 侧；DSL 侧投影名 `segment`） |
| `region_name` | string | 地区名：`华东/华北/华南/西部`（y 侧；DSL 侧投影名 `region`） |
| `rev_amount` | number | 当月该业务线该地区营收（万元；y 侧；DSL 侧投影名 `revenue`） |
| `ord_cnt` | integer | 当月该业务线该地区订单量（y 侧；DSL 侧投影名 `orders`） |
| `meta.total_rows` | integer | 过滤后行数，恒等于 `records.length` |
| `meta.total_revenue` | number | 过滤结果营收合计（万元，按请求现算） |
| `meta.total_orders` | integer | 过滤结果订单量合计 |
| `meta.arpu` | number | 客单价（元）= `total_revenue × 10000 / total_orders`，按请求现算 |

- `records` 按 `(stat_month ↑, biz_line ↑, region 固定序)` 升序 —— 网格完备稳定，
  前端可按「单业务线 + 单地区」过滤得到每月一行的干净趋势序列。
- 初始 seed：**24 个自然月 × 4 业务线 × 4 地区 = 384 行**；越近的月份基线越高
  （缓慢增长趋势），**当月只跑了一部分**（约 35%~60%）且持续被新订单推高。

### `GET /api/v1/mock/<tool>`（通用 mock 端点：模拟数据自动识别体系）

从 `demo/backend/mock-data/` 目录按工具名读模拟数据，**为人工补充的场景供数**：

| 文件 | 语义 |
| --- | --- |
| `mock-data/<tool>.json` | 静态 JSON 对象，**原样返回**（查询参数被忽略） |
| `mock-data/<tool>.mjs` | ESM 模块：`export default <数据>` 或 `export default (params) => <数据>`；函数则**每次请求动态求值**（`params` 为查询参数对象，如 `{ warehouse: "SH01" }`） |

- `<tool>.json` 优先于 `<tool>.mjs`（同名并存时取 json）；
- **mtime 缓存**：文件内容变更后下一个请求即重读（人工改 JSON 后，下个轮询周期
  （默认 30s）大屏即变化，**无需重启**）；
- 目录不存在时自动创建；未找到 → `404`；工具名仅允许 `字母/数字/下划线/连字符`
  （拒绝路径穿越）；`.mjs` 导出既非数据也非函数 / 求值抛错 → `500 mock_data_error`。

内置范本：`mock-data/list_inventory.json`（库存场景 `list_inventory`，14 行样本，
配套契约 `demo/frontend/contracts/inventory.contract.json`）。人工补充新场景的完整
指南见仓库根 `AGENTS.md` 第 7 节。

```bash
curl -s "http://127.0.0.1:3999/api/v1/mock/list_inventory" | jq '.meta'   # {"total_skus":14,"low_stock":5}
# 编辑 mock-data/list_inventory.json 改某行 stock_qty 后再请求 → 立即反映（mtime 重读）
```

错误响应（非 `200` 时均为 `{"error":{"code","message"}}`）：

| 状态 | `error.code` | 触发条件 |
| --- | --- | --- |
| `400` | `invalid_parameter` | 工单：`days` 不是 1..365 的整数 / `status` 不是 `open`/`closed`；营收：`months` 不是 1..24 的整数 / `segment` 不在合法值集合 |
| `404` | `not_found` | 未知路由 / mock 数据文件不存在（含非法工具名） |
| `405` | `method_not_allowed` | 对 `/api/v1/tickets`、`/api/v1/revenue`、`/api/v1/mock/<tool>` 使用非 GET 方法 |
| `500` | `mock_data_error` | `.mjs` 无合法导出或导出函数抛错 |

其他端点：

- `GET /` → 服务自描述 JSON（浏览器访问端口可见，endpoints 列出全部接口，含 mock 端点）。
- `OPTIONS *` → `204`，CORS 预检。

### curl 示例（感受时变性）

```bash
node demo/backend/server.mjs &
curl -s "http://127.0.0.1:3999/api/v1/tickets?days=7&status=open" | jq '.meta.total'   # 例如 5
sleep 6
curl -s "http://127.0.0.1:3999/api/v1/tickets?days=7&status=open" | jq '.meta.total'   # 必然更大

# 营收：当月营收/订单量每 5 秒被新订单推高，地区占比微移，ARPU 随重算变化
curl -s "http://127.0.0.1:3999/api/v1/revenue?months=1" | jq '.meta'
sleep 6
curl -s "http://127.0.0.1:3999/api/v1/revenue?months=1" | jq '.meta'   # total_revenue/total_orders 必然更大
```

## 数据演化规则

数据只存内存（重启即重置 seed，无持久化）。默认每 **5 秒**（`TICK_MS`）一个 tick，
两个场景各自演化、互不干扰：

**工单 store**（既有规则，保持不变）：

1. **必定新增 1 张 `open` 工单**，`created_at` = 当前时刻 → 相邻两次请求 `list` 必然变长；
2. **估价核定**：上一 tick 新增的工单金额变动一次（`amount × (1 ± 2%~10%)`）→ 新工单金额创建后必变；
3. **每 3 个 tick 关闭最老的一张 `open` 工单**（保底留 1 张）→ 演示 `status` 翻转；
4. 超过 `MAX_TICKETS`（500）时按 `created_at` 丢弃最老工单。

初始 seed：**24 张工单**，创建时间带抖动铺满最近 30 天；越新的越可能 `open`、越老的越可能
`closed` → `days=1 / 7 / 30` 与 `status` 过滤都有区分度（`days=1` 初始恰为 1 条）。

**营收 store**（企业营收 BI 场景，同一 tick 节奏）：

1. **当前月新订单推高营收**：每 tick 随机挑 1~2 个「业务线 × 地区」格子加 1~3 单，
   营收按该业务线客单价上浮 9%~15% 计入 → `total_revenue` / `total_orders` 每 tick 必然增长；
2. **地区占比微移**：每 tick 在同一业务线内从随机地区转移 0.5%~2% 当月营收到另一地区
   （总额不变）→ 收藏页地区占比饼图相邻轮询肉眼可见变化；
3. **ARPU 重算**：`meta.arpu` 不落库，每次请求按过滤结果现算
   （`total_revenue × 10000 / total_orders`）→ 营收/订单一变即随动。

历史月份一经 seed 即冻结（只有当月在演化）——趋势稳定、当月「进行中」，符合 BI 直觉。

30s 轮询视角：每个刷新周期约 6 个 tick → 工单 +6 张新工单、约 2 次 `open→closed` 翻转；
营收当月 +6~12 次订单注入 + 6 次地区占比微移 + ARPU 重算 → 两个场景的收藏页刷新均必然可见变化。

## CORS

演示服务直接面向 localhost 前端 dev，**无需代理**：

- 所有响应带 `Access-Control-Allow-Origin: *`，支持 `GET` / `OPTIONS`；
- 预检已放行 `Content-Type` 与 `Authorization` 头（设计方案 §5 的适配器会带 `Bearer` 头，本 demo 忽略鉴权）；
- 响应带 `Cache-Control: no-store`，保证轮询拿到新数据。

前端（Vite 等）直接：

```js
fetch("http://127.0.0.1:3999/api/v1/tickets?days=7&status=open");
fetch("http://127.0.0.1:3999/api/v1/revenue?months=12&segment=all");
```

> 若你想收紧来源（生产不应使用 `*`）：在 `server.mjs` 的 `corsHeaders()` 里改白名单即可，超出演示范围。

## 自测

```bash
node demo/backend/test.mjs   # 任意工作目录均可；自动随机端口，不占用 3999
```

流程：随机端口启动 → **两个实例** —— 冻结实例（`TICK_MS=3600000`）断言形状 / 过滤 / 错误处理，
加速实例（`TICK_MS=250`）断言时变性 → 全部通过**退出码 0**，任一失败退出码 1。

断言覆盖（工单 + 营收 + 通用 mock 三个端点，共 243 项）：

- 契约形状（工单）：顶层键严格 `{list, meta}`、每条工单严格 `{id, subject, created_at, amount, status}`、
  类型合法（`created_at` 可被 `Date.parse`、ISO8601）、`meta.total === list.length`、倒序排列；
- 契约形状（营收）：顶层键严格 `{records, meta}`、每条记录严格
  `{stat_month, biz_line, region_name, rev_amount, ord_cnt}` 且 `YYYY-MM`/枚举/整数类型合法、
  `meta` 严格 `{total_rows, total_revenue, total_orders, arpu}` 且三重汇总一致性
  （Σ营收 / Σ订单 / ARPU 重算）、`(stat_month, biz_line, region)` 稳定升序；
- 过滤真实生效（工单）：`status` 单独过滤、`days=1/7/30` 窗口与嵌套（`days=1 ⊆ days=7 ⊆ 全量`，按 id 集合）、
  组合过滤恰等于 `days ∩ status` 交集、`open + closed === 全量` 守恒；
- 过滤真实生效（营收）：网格完备可精确计数（无过滤 384 行、`months=6` 96 行、
  `months=6&segment=cloud` 24 行）、`segment=all` ≡ 无过滤、嵌套一致（按单元格键集）、
  组合过滤恰等于 `months ∩ segment`；
- 参数校验：工单 `days=0/-5/abc/1.5/366`、`status=OPEN/paused`；营收 `months=0/25/abc/1.5`、
  `segment=SAAS/foo` → 400；空串视为缺省；未知参数忽略；POST → 405；
- 时变性（工单）：间隔约 1.1s 的两次请求 —— `total` 增长、出现新 `id`、响应内容不同、
  最新工单金额已核定、最老 `open` 工单已关闭、`days=1` 视图同步增长；
- 时变性（营收）：两次请求 —— 当月 `total_revenue` / `total_orders` 增长、响应内容不同、
  地区营收分布变化（占比微移可见）、ARPU 重算值不同、`months=12` 视图同步变化；
- 通用 mock 端点：`json` 静态原样返回（inventory 样本形状与汇总一致）、CORS/缓存头、
  查询参数忽略、未知工具与非法名 404、POST 405、`mjs` 导出函数按请求求值（参数透传）、
  `json` 优先于 `mjs`、mtime 变更后下一请求重读（热更新）；
- CORS：响应头放行 + `OPTIONS` 预检 204（含 `Authorization`）。
