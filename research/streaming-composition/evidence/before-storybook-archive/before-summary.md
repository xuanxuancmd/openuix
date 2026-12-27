# BEFORE 证据汇总（流式渲染两大命题 · Demo 前置基线）

- **采集时间**：2026-12-27 18:15–18:22 (Asia/Shanghai)
- **采集工具**：Playwright（MCP browser tools），视口 1400×900，场景容器固定 1200px
- **Storybook**：`http://127.0.0.1:6006/`（react-ui dev server，仓库根 `pnpm --filter @openuidev/react-ui run storybook`）
- **组件状态**：主库组件全部为**当前未修改版本**（BEFORE 基线）；lang-core 关系层已合入（S3 的 AFTER 变体顺带验证）
- **探针**：`window.__probe = { resizeLog, domOrder, errors }`（`packages/react-ui/src/components/Charts/stories/streamingTestkit.tsx`），t = 相对探针安装的 ms
- **采集协议**：打开 story iframe 直链 → 等 `[data-stream-state="done"]`（流式回放结束）→ 读 getBoundingClientRect / 探针数组；截图见同目录 `*.png`，原始数值见 `*.json`
- **控制台**：全部 7 个 story 全程仅 favicon.ico 404 一条（非构建错误）；零渲染错误、零 React 警告

## S1「半宽柱 + 半宽饼」（Demo 4 前置）

### S1a. 流式回放（`root = Stack([barCard, pieCard], "row", "l")`，12 条语句、300ms/条）
Story：`dev-streaming-composition-s1-half-width-bar-pie--streamed-row`，采集于 18:18。

| 测量对象 | 宽 (px) | 高 (px) | 宽高比 | 备注 |
| --- | --- | --- | --- | --- |
| barCard（第 1 张 .openui-card） | 591 | 431 | 1.371 | Stack 行内 50/50 均分 |
| pieCard（第 2 张 .openui-card） | 591 | 431 | 1.371 | 与 barCard 完全等分，无 2/3+1/3 比例语义 |
| BarChart 容器 | 589 | 361 | 1.633 | settle 后 |
| PieChart 容器 | **285** | **285** | **1.0** | **正方形自撑**；其所在卡 591px 宽 → 右侧约 306px 未用（方形饼留白实锤） |

**resizeLog（柱图容器，Demo 6「现状对照组」）**——3 次 resize、宽度 2 跳：

| t (ms) | 宽 | 高 | 语义 |
| --- | --- | --- | --- |
| 1852 | **1198.4** | 346 | barChart 语句完成，Stack 仅 1 子 → 柱图**满宽** |
| 2124 | 1198.4 | 361 | 图例项到达（仅高变） |
| 2406 | **589.4** | 361 | pieCard 语句到达 → **flex 挤压半宽**（"先满宽后挤半宽"跳动） |

**resizeLog（饼图容器）**：589.4×300 → 300×300(svg wrapper) → 284.7×300 → 284.7×284.7 —— ChartWithStackedLegend 先 column 布局再切 row（t=3634），饼自撑方形落定 284.7px。

**domOrder**：15 条；Stack 容器（target `scene>0>0>0>0`）子序列为**纯追加**：`[barCard空] → [barCard(+header)] → [barCard(+chart)] → [barCard, pieCard空] → [barCard, pieCard(+header)] → [barCard, pieCard(+chart)]`——无任何重排/回填。
**errors**：`[]`。

### S1b. 静态 React（PieChart 带图例直接放 50% 容器）
Story：`dev-streaming-composition-s1-half-width-bar-pie--static-pie-in-half-width`，采集于 18:19。

| 测量对象 | 宽 | 高 | 宽高比 | 备注 |
| --- | --- | --- | --- | --- |
| 50% 槽（1200 场景） | 600 | 426 | 1.408 | |
| Card（width="full"） | 600 | 426 | **1.408** | Demo 4 目标为 ≈1.5±0.1（1:1.5 槽契约）；当前值靠图例列恰好凑出 |
| ChartWithStackedLegend | 550 | 296 | 1.859 | 饼区+图例并排 |
| PieChart 容器 | **265** | **265** | **1.0** | **正方形**：由 `clamp(150,500,min(宽,高))` 自撑，与槽契约无关 |
| 图例列 | 265 | 296 | 0.896 | |

附带发现：Card 不传 width 时默认 `standard`（测得仅 480px），要吃满半宽槽需显式 `width="full"`——静态复刻时注意与流式版（genui-lib Card 固定传 full）对齐。

## S2「30 类目柱状图」（Demo 2 前置）

### S2a. 流式回放（7 条语句、300ms/条）
Story：`dev-streaming-composition-s2-30-category-bar-chart--streamed-program`，采集于 18:20。

- 渲染结果：**30 根柱照常渲染**（bar rect 31 个含轴线），fit/condensed 模式塞进 1198px 容器；x 轴 30 个类目标签**隔一显示 15 个**（Houston、Philadelphia、San Diego…）
- **无密度降级**：`hasTableFallback=false`，无 "Too many categories" 类理由文本（DOM 全文检索无命中）
- errors：`[]`；domOrder 8 条；resizeLog 9 条（div/bar-chart-container/svg）
- 图表容器 1198×361，svg 1198×296

### S2b. 静态 React（BarChartCondensed 30 类目）
Story：`dev-streaming-composition-s2-30-category-bar-chart--static-react`，采集于 18:21。

- 容器 1200×323；同样 15/30 标签可见；无表格回退；errors `[]`
- 结论：BEFORE 无密度守卫（类目 >18 → 表格的 Demo 2 目标态不存在），两个变体行为一致

## S3「亲和性违规」（Demo 1）

> lang-core 关系层已合入（另一并行任务），故 S3 提供 BEFORE（无约束=主库现状）与 AFTER（声明 allowedParents）双变体。程序均为 `root = Stack([intro, loosePanel])`，loosePanel 直接挂在 Stack 下。

### S3a. BEFORE（ChartPanel 无任何亲和元数据）
Story：`dev-streaming-composition-s3-affinity-scaffold--before-unconstrained`，采集于 18:21。

- **违规面板照常渲染**：`.openui-chartpanel` 1200×129，标题 "Checkout Funnel" 可见
- Stack 子序：`[intro TextContent, ChartPanel]`
- **errors：`[]`**——无任何错误码（G1 差距实录）

### S3b. AFTER（ChartPanel 声明 `allowedParents: ["Card"]`）
Story：`dev-streaming-composition-s3-affinity-scaffold--after-allowed-parents`，采集于 18:21。

- **违规面板被剔除**（DOM 中无 `.openui-chartpanel`），仅 intro 文本渲染
- **结构化错误落地 errors 通道**（Renderer onError → 流结束聚合）：

```json
{
  "source": "parser",
  "code": "UNALLOWED_PARENT",
  "message": "component \"ChartPanel\" is only allowed inside: Card — it was nested under \"Stack\" and removed",
  "component": "ChartPanel",
  "statementId": "loosePanel"
}
```

- 通道差距说明：原始 ValidationError 带 `parent`/`rule` 字段（validation.ts L211-214），但 `enrichErrors`（enrich-errors.ts L30-39）只拷贝白名单字段，onError payload 不含 parent/rule（数值内嵌在 message 文本里）。需要机器可读 parent/rule 时改挂 `onParseResult` 读 `parseResult.meta.errors`，或给 enrichErrors 补拷贝。

### S3c. AFTER 合法嵌套（ChartPanel 在 Card 内）
Story：`dev-streaming-composition-s3-affinity-scaffold--after-compliant-in-card`，采集于 18:21。

- 面板正常渲染在 `.openui-card` 内（`panelInsideCard=true`）；errors `[]` —— "缺省允许/合法零误报"回归通过

## 证据文件清单（本目录 before/）

| 文件 | 内容 |
| --- | --- |
| `s1-streamed-row.png / .json` | S1a 截图 + 全部数值 |
| `s1-static-pie.png / .json` | S1b 截图 + 全部数值 |
| `s2-streamed-program.png / .json` | S2a 截图 + 数值 |
| `s2-static-react.png / .json` | S2b 截图 + 数值 |
| `s3-before-unconstrained.png / .json` | S3a 截图 + 数值 |
| `s3-after-allowed-parents.png / .json` | S3b 截图 + 数值 |
| `s3-after-compliant-in-card.png` | S3c 截图 |
