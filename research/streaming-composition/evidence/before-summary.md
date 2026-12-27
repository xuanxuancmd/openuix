# BEFORE 证据汇总（流式渲染两大命题 · Demo 前置基线）— 统一验证页 /verify

- **采集时间**：2026-12-27 18:46–18:50 (Asia/Shanghai)
- **采集载体**：**统一验证页 `http://localhost:3001/verify`**（demo/frontend，`左 LUI + 右画布`复用主页面形态；Playwright 打开、browser_evaluate 读数；截图见同目录 `*.png`，原始数值 `*.json`）
- **环境**：前端 `pnpm --dir demo/frontend exec next dev -p 3001`（`NEXT_DIST_DIR=.next-verify`、`MOCK_LLM=1`），后端复用已运行的 `node demo/backend/server.mjs`（http://localhost:3999）
- **组件状态**：packages/react-ui 全部组件为**当前未修改版本**（BEFORE 基线；0.20.8 workspace link）；lang-core 关系层已合入（S3 验证其生效）
- **探针**：`window.__probe = { resizeLog, domOrder, errors }`（`demo/frontend/src/components/verify/verifyTestkit.tsx`），t = 相对探针安装的 ms
- **历史对照**：Storybook 时代（stories 方案，已按用户指示删除）的内联数据版证据完整保留在 `before-storybook-archive/`（含"满宽 1198px→挤半宽 589px"的柱图 resize 跳动实录——Query 绑定流式期间不执行，跳动只在内联数据时出现，两份互为补充）
- **画布场景宽**：固定 1200px（几何可复现）

## S1「柱饼同行（留白治理）」（Demo 4 前置）

程序：`root = Stack([barCard, pieCard], "row", "l")` + `layoutdata = Query("list_layout_bar_pie", {}, {…空 fallback}, 30)`，柱图 12 个月营收、饼图 8 渠道占比（数据 GET /api/v1/mock/list_layout_bar_pie，demo/backend）。9 条语句、300ms/条。

| 测量对象 | 宽 (px) | 高 (px) | 宽高比 | 备注 |
| --- | --- | --- | --- | --- |
| barCard | 591 | 431 | 1.371 | Stack 行内 50/50 均分（无 2/3+1/3 语义） |
| pieCard | 591 | 431 | 1.371 | |
| pieCard 内 ChartWithStackedLegend | 589 | 296 | 1.991 | 饼区+图例并排 |
| **PieChart 容器** | **285** | **285** | **1.0** | **正方形自撑**（clamp 150–500）——槽位契约（1:1.5 预留）不存在 |
| 图例列 | 285 | 296 | 0.962 | |

resizeLog（共 16 条）要点：
- **柱图容器：1 次**（t=3227，589×361）——Query 绑定下数据收流后到达，一次成型于半宽。内联数据版的"满宽→挤半宽"（1198→589，2 次宽度变化）见 archive `s1-streamed-row.json`。
- **饼图：6 条**——骨架 200×200 → 0×0 → 284.7×300 → svg wrapper 300×300 → 284.7×284.7（方形落定）。
- 场景容器高度随语句到达渐进：0 → 1.6 → 58.1 → 294.1 → 431.1。

domOrder 24 条：卡级子节点纯追加、无重排。errors `[]`。

## S2「30类目（密度降级）」（Demo 2 前置）

程序：`root = Stack([denseCard])` + `densitydata = Query("list_layout_density", …)`（30 城市，GET /api/v1/mock/list_layout_density）。6 条语句。

- 柱图容器 1198×361；**30 根柱照常渲染**（fit 模式），x 轴 30 标签**隔一显示 15 个**（上海、深圳、杭州、武汉、南京、重庆…）
- **无密度降级**：无表格回退（`hasTable=false`）、无 "Too many categories" 理由文本、无 console 错误；柱图容器 resize **1 次**
- errors `[]`。与 Storybook 版测量一致（archive `s2-*.json`）

## S3「违规嵌套（关系校验）」（Demo 1）

ChartPanel（`allowedParents: ["Card"]`，verifyTestkit 扩展库）两变体，数据 GET /api/v1/mock/list_layout_affinity：

- **违规版**（裸挂 root Stack）：面板被**剔除**（DOM 无 `.openui-chartpanel`），结构化错误进入探针与左侧错误面板：
  ```json
  { "source": "parser", "code": "UNALLOWED_PARENT",
    "message": "component \"ChartPanel\" is only allowed inside: Card — it was nested under \"Stack\" and removed",
    "component": "ChartPanel", "statementId": "loosePanel" }
  ```
  domOrder 完整记录剪枝过程：`[intro] → [intro, panel]（语句到达）→ [intro]（流结束剪枝）`。
- **对照版**（放进 Card）：面板正常渲染（1198×137，标题"结算漏斗（2026 Q4）"、4 根漏斗条，真实后台数据），errors `[]`——缺省允许/合法零误报。
- BEFORE 基线（无约束 = 违规照常渲染、无错误码）见 archive `s3-before-unconstrained.json`。
- 通道差距：enrichErrors 白名单不拷 parent/rule 字段（值内嵌 message）；机器可读需挂 `onParseResult` 读 `parseResult.meta.errors`。

## 老场景冒烟（工单看板 · 主页面同款链路）

starter → POST /api/chat（MOCK 确定性生成：剥离 2 条越权数据层、autoFixed subject→title、校验通过 1 轮）→ SSE → DSL（21 语句）→ 画布流式回放 → Query 契约适配器 → 真实 REST /api/v1/tickets。结果：21/21 完成、4 卡、表格 10 行**实时数据**、探针 resize 15 / dom 18 / errors 0。**零回归**。

## 证据文件清单

| 文件 | 内容 |
| --- | --- |
| `old-scenario-tickets-smoke.png / .json` | 老场景冒烟 |
| `s1-bar-pie-row.png / .json` | S1（Query 绑定版） |
| `s2-30-categories.png / .json` | S2 |
| `s3-violation-pruned.png`、`s3-compliant-in-card.png`、`s3-affinity.json` | S3 双变体 |
| `before-storybook-archive/` | Storybook 时代完整存档（内联数据版：S1 挤压跳动 / S1 静态 50% 槽几何 / S2 双变体 / S3 BEFORE 无约束） |
