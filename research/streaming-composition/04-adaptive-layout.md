# 04 · 自适应布局与尺寸推断（图表 / 仪表盘重点）——业界参考调研

> - **任务**：t4 业界调研（二）：图表/仪表盘自适应布局与尺寸推断参考
> - **对应命题**：OpenUI（thesysdev/openui）流式渲染命题②——"根据业务语义与组件默认尺寸做自适应布局、避免大量留白"（典型场景：后到饼图与前面占半屏的柱状图合并为一行）
> - **调研时间**：2026-12；撰写：web-researcher-layout
> - **方法**：以官方文档 / 规范 / 源码等一手来源为主，社区文章标注为"实践参考"。所有结论附 URL。
> - **配套文档**：本目录下 01–03（a2ui、AVA 本地仓库与业界调研一）由其他任务产出；本文档专注 Web 业界参考。

---

## TL;DR（关键可量化规则速览）

| 主题 | 业界规则 | 来源 |
|---|---|---|
| Grafana 栅格 | 24 列；行高单位 = 30px；面板上方的空洞会被"负重力"自动上移填满 | [Grafana JSON model](https://grafana.com/docs/grafana-cloud/learn-and-build/visualizations/dashboards/build-dashboards/view-dashboard-json-model/) |
| Grafana Auto grid 行高档位 | Short 168px / Standard 320px / Tall 512px / Custom；最大列数 ≤10；Auto fit 最小高 50–2000px、最大高 50–10000px | [Grafana Create dashboards](https://grafana.com/docs/grafana/latest/visualizations/dashboards/build-dashboards/create-dashboard/) |
| Metabase 默认尺寸 | 24 列栅格；按组件类型给默认尺寸：数值卡 6×3、**饼图 12×8**、表格 12×9、桑基 16×10、标题 24×1；满宽 = 24 | [Metabase dashboard-layout SKILL.md](https://github.com/metabase/metabase/blob/e2b9d08291bff806cfcf4f92e4d3e9a30ca37961/resources/mcp/v2/skills/dashboard-layout/SKILL.md) |
| Metabase autoplace | 省略 position 时自动放到既有卡片旁边/下方；"显式放置与自动放置不要混用" | 同上 |
| Superset 栅格 | 12 列；基础单位 8px；gutter 16px；行单位 5–100；图表默认 4 列宽 × 50 单位高（=400px） | [superset constants（旧版 diff）](https://apache.googlesource.com/superset/+/c06531950869d84a50e7914b945ba6ceb5a5c179%5E%21/)、[MCP constants](https://gitlab.com/gitlab-oss-package-research/source/pypi/ap/apache-superset-0a31d8da/-/blob/6.1.0rc2/superset/mcp_service/dashboard/constants.py?ref_type=tags#L31) |
| Chart.js 宽高比 | `responsive`/`maintainAspectRatio` 默认 true；`aspectRatio`：径向图（饼/环/雷达/极坐标）默认 **1**，其余默认 **2** | [Chart.js Responsive](https://www.chartjs.org/docs/latest/configuration/responsive.html) |
| Vega-Lite 尺寸语义 | width/height 默认指"数据矩形"；连续型默认 200；离散维度 = 类目数 × step，step 默认 **20px**（tick 为其 3/4） | [Vega-Lite Size](https://vega.github.io/vega-lite/docs/size.html)、[vega-lite#4351](https://github.com/vega/vega-lite/pull/4351) |
| AntV G2 v5 | 默认 640×480；`autoFit:false` 默认；`autoFit:true` 取容器宽高但尊重用户显式 height | [G2 Chart API](https://g2.antv.antgroup.com/en/manual/api/) |
| Observable Plot | 默认 width **640**；height 可由 `aspectRatio` 推断 | [Plot Layout options](https://observablehq.com/plot/features/plots) |
| react-grid-layout | 默认 12 列 / rowHeight 150px / margin 10px；断点 {lg:1200, md:996, sm:768, xs:480, xxs:0} → 列数 {12,10,6,4,2}；默认 verticalCompactor 向上压缩 | [RGL npm README](https://www.npmjs.com/package/react-grid-layout/v/2.2.2) |
| gridstack | `cellHeight:'auto'` = 方格（宽/列数）随窗口实时变化；引擎默认 `mode('top')` 顶部重力打包；碰撞时推挤未 locked 的项 | [GridStackOptions](https://gridstackjs.com/doc/html/interfaces/GridStackOptions.html)、[GridStack](https://gridstackjs.com/doc/html/classes/GridStack.html) |
| CSS Grid 自动放置 | 默认 sparse（游标只前进不回填），`dense` 回填空洞但会打乱视觉顺序（可访问性警示） | [css-grid-1 §8.5](https://www.w3.org/TR/css-grid-1/#auto-placement-algo) |
| 流式 Markdown | streamdown：块级 memoization + 稳定 key，每 token 到达的重渲染成本≈常数，只有最后一个未完成块重渲染 | [streamdown memoization](https://streamdown.ai/docs/memoization) |

---

## 1. 图表库的尺寸语义与响应式机制

### 1.1 ECharts：容器驱动 + 显式 resize

ECharts 的核心设计是"**尺寸完全由容器决定，图表自己不做布局**"：

- 官方 Handbook《图表容器及大小》：初始化时若不传 `opts.width/height`，图表大小**默认取容器节点的大小**；且要求在调用 `echarts.init` 时容器必须已有宽度和高度（典型写法：`<div style="width:600px;height:400px">`）。官方推荐场景就是"HTML 中定义有宽高的父容器"。来源：[ECharts Handbook: Chart Container and Size（en）](https://echarts.apache.org/handbook/en/concepts/chart-size/)、[（zh）](https://echarts.apache.org/handbook/zh/concepts/chart-size/)。
- **容器变化响应是手动的**：官方建议监听 window `resize` 事件后调用 `echartsInstance.resize()`；ECharts 核心不内置 ResizeObserver。来源：[ECharts Handbook: Chart Container and Size（zh）](https://echarts.apache.org/handbook/zh/concepts/chart-size/)。
- **内部组件级响应式**：ECharts 组件/系列采用类绝对布局，`left/right/top/bottom/width/height` 六个量支持 px 绝对值、百分比、位置描述（`center`），并支持类 CSS Media Query 的 `baseOption + media` 机制按容器尺寸切换内部配置。来源：[echarts-doc zh/tutorial/media-query.md](https://github.com/apache/echarts-doc/blob/2e15d7c7321dce0c62fda00b8d2426c171bd8b0a/zh/tutorial/media-query.md)。

**Wrapper 层的 autoResize 事实**（对 OpenUI 直接有用）：

- `echarts-for-react`：`autoResize` prop **默认 true**，在 window resize 时自动调用 `this.resize()`（该默认值由作者在 PR 中明确）。来源：[echarts-for-react npm README](https://www.npmjs.com/package/echarts-for-react/v/3.1.0)、[PR #490](https://github.com/hustcc/echarts-for-react/pull/490)。
- vue-echarts 的 `autoresize` 属性：监听容器尺寸变化自动 `resize`；但注意容器初次挂载尺寸为 0 时，resize 会把动画拉到最终帧（"看不到入场动画"的坑）。来源（实践参考）：[volcengine：Vue-ECharts 饼图动画失效排查](https://www.volcengine.com/article/3955151)。
- `react-use-echarts`：`autoResize` 默认 true，用 ResizeObserver 在容器变化时 resize，**每帧至多一次**，并支持 `throttle` 节流与后台标签页补偿。来源：[react-use-echarts npm](https://www.npmjs.com/package/react-use-echarts)。

> **结论（对 OpenUI）**：ECharts 类图表不携带"默认宽高比"，高度永远来自外部容器。流式布局系统若不给容器高度，就会出现"宽度撑满、高度塌陷或留白"。业界做法是**由布局层（而非图表库）负责给出容器尺寸**，并在容器尺寸变化时统一触发 `resize()`。

### 1.2 AntV G2 v5 与 GPT-Vis

- G2 v5：`ChartCfg.width` 默认 **640**、`height` 默认 **480**；`autoFit` 默认 **false**；`autoFit:true` 时自动取容器宽高，**但用户显式设置的 height 优先**。来源：[G2 Chart API（en）](https://g2.antv.antgroup.com/en/manual/api/)、[（zh，仓库源文件）](https://github.com/antvis/G2/blob/57c10990bb24bf7ef1647762cc3014f2c63fea11/site/docs/manual/api/index.zh.mdx)。
- **GPT-Vis（AntV 面向 LLM 时代的可视化组件库，与 OpenUI 场景直接对标）**：
  - 构造 `new GPTVis({ container, width?, height?, theme? })`，width/height 为可选像素值；内置主题 default/light/dark/academy。来源：[GPT-Vis docs](https://gpt-vis.antv.vision/docs)。
  - 配套 markdown-it 插件把代码块转为图表组件，插件级可配置**默认图表 width/height（px）**（不配则 undefined，交由容器）。来源：[@gpt-vis-plugin/markdown-it（socket.dev 镜像 README）](https://socket.dev/npm/package/@gpt-vis-plugin/markdown-it)。
  - Sive 的 GPT-Vis Skill 明确："可生成 JSON 配置、流式 Syntax 或可运行的集成代码；wrapper 的宽高为可选像素尺寸，**需确保容器有可计算的宽高**"。来源：[Sive GPT-Vis Skill](https://sive.antv.antgroup.com/skills/eMPZdyWVXBEdRO8kn1mY)。

### 1.3 Chart.js：`aspectRatio` 驱动（按图表类型给默认宽高比的先例）

Chart.js 是"**按图表类型内置默认宽高比**"的最好先例：

- `responsive` 默认 **true**（容器变化时自动调整画布）；`maintainAspectRatio` 默认 **true**（resize 期间保持画布宽高比）；`aspectRatio` 默认值**因图表类型而异：径向图（圆环图、饼图、极坐标图、雷达图）为 1，其他图表为 2**；若容器高度显式定义则忽略 aspectRatio。来源：[Chart.js Responsive Charts（en）](https://www.chartjs.org/docs/latest/configuration/responsive.html)、[（zh 官方镜像）](https://chart.js.cn/docs/latest/configuration/responsive.html)。
- 实践：容器自适应时若保留 `maintainAspectRatio:true`，饼图会在容器内等比缩小、**底部出现大片空白**；解法是 `maintainAspectRatio:false` + 给容器高度（移动端典型做法 320/380px）。来源（实践参考）：[volcengine：饼图卡片减少底部空白](https://www.volcengine.com/article/4493792)。

### 1.4 Vega-Lite：语义化尺寸（宽度可由类目数推断）

Vega-Lite 的尺寸模型最"语义化"，对"根据业务语义推断尺寸"最有参考价值：

- `width/height` 默认指**数据矩形（plotting area）**尺寸，整体尺寸由 `autosize`（pad/fit/none，默认 pad）决定。来源：[Vega-Lite: Customizing Size](https://vega.github.io/vega-lite/docs/size.html)。
- 默认值：连续 x 字段时 `config.view.continuousWidth = 200`（height 同理 200）；**离散字段时宽度 = 类目数 × step**，step 默认基于 `config.view.step`。来源：[Vega-Lite Size](https://vega.github.io/vega-lite/docs/size.html)、[vega-lite v5 schema ViewConfig](https://vega.github.io/schema/vega-lite/v5.json)。
- step 默认值 = **20px**（历史上称 rangeStep，配套 tick 长度为其 3/4=15px）。来源：[vega-lite PR #4351: Change default scale rangeStep to 20](https://github.com/vega/vega-lite/pull/4351)。

> **可操作规则**：离散类目图的"自然宽度" ≈ `类目数 × 20px + 轴/图例边距`。OpenUI 可据此从业务语义（维度基数）推断图表期望宽度，而不是一律占半屏。

### 1.5 Observable Plot

- 布局选项（margin/width/height/aspectRatio）均为像素值；**默认 width = 640**；`aspectRatio`（数据的期望宽高比）影响默认高度；在 Observable 上可接入"standard width"实现响应式。来源：[Observable Plot: Plots/Layout options](https://observablehq.com/plot/features/plots)、[@observablehq/plot README（默认 width 640）](https://www.npmjs.com/package/@observablehq/plot/v/0.6.6)。

### 1.6 Plotly（实践参考）

- 响应式组合 = `config.responsive:true` + `layout.autosize:true` + 父容器有明确宽度约束（如 `width:90%; max-width:1000px`），并**移除任何固定 width/height**。来源（实践参考）：[volcengine：Plotly 仅自适应父 div 宽度](https://www.volcengine.com/article/142938)、[Plotly 社区讨论](https://community.plotly.com/t/plot-sizing-problems/1620/34)。

### 1.7 大屏适配的"避免留白"路径（实践参考）

固定比例大屏的三种方案对比（scale 等比缩放 / vw-vh 真流式 / rem+vw+JS 混合）：vw/vh 真流式"内容铺满不留白"但 ECharts 字号只认 px、需 JS 换算并给最小宽度兜底。来源（实践参考）：[腾讯云开发者：前端大屏方案](https://cloud.tencent.com.cn/developer/article/2665623)。

### 1.8 图表尺寸规则小结（跨库对比）

| 库 | 尺寸由谁决定 | 内置默认 | 按类型区分 | 响应式触发 |
|---|---|---|---|---|
| ECharts | 容器 | 无（文档示例 600×400） | 否 | 手动 `resize()` / wrapper autoResize |
| AntV G2 v5 | 显式或容器（autoFit） | 640×480 | 否 | autoFit |
| Chart.js | 容器 + aspectRatio | aspectRatio 1（径向）/2（其余） | **是** | responsive（默认开） |
| Vega-Lite | 语义（数据矩形） | 连续 200；离散=类目数×20 | **是（按字段类型）** | autosize fit |
| Observable Plot | 显式 | width 640；height 由 aspectRatio | 部分 | 手动/容器 |

> **对 OpenUI 的启示**：图表组件的"默认尺寸"应显式建模为三元组——**期望宽高比（Chart.js 先例）+ 期望跨度（Metabase 先例）+ 语义化最小宽（Vega-Lite step 先例）**；渲染后由布局层保证容器有确定尺寸，再触发图表 resize。

---

## 2. 仪表盘栅格系统与默认尺寸模型

### 2.1 react-grid-layout

- 默认参数：`cols=12`、`rowHeight=150px`、`margin=[10,10]`、`containerPadding=null`（等于 margin）；响应式断点 `{lg:1200, md:996, sm:768, xs:480, xxs:0}`，每档列数 `{lg:12, md:10, sm:6, xs:4, xxs:2}`。来源：[react-grid-layout npm README（v2.2.2）](https://www.npmjs.com/package/react-grid-layout/v/2.2.2)、[GitHub 仓库](https://github.com/react-grid-layout/react-grid-layout)。
- **压缩器（Compactor）抽象**：内置 `verticalCompactor`（默认，**向上压缩消洞**）、`horizontalCompactor`（向左）、`noCompactor`；并提供 `getCompactor('vertical', allowOverlap, preventCollision)` 工厂；**官方文档明示可自定义 Compactor 实现 masonry、gravity、shelf-packing 等策略**。来源：[react-grid-layout npm README](https://www.npmjs.com/package/react-grid-layout/v/2.2.1)。
- 复杂度参考：经典压缩每步碰撞检测 `getFirstCollision` 为 O(n)，整体 O(n²)（3000 随机项 2.7s）；引入空间索引后提升 10–43 倍。来源：[RGL PR #2351: spatial indexes for compaction](https://github.com/react-grid-layout/react-grid-layout/pull/2351)。

### 2.2 gridstack.js

- `cellHeight` 语义：`'auto'`（**方格**：单元格高 = 容器宽/列数，窗口 resize 时实时更新）、`'initial'`（auto 但固定初值）、整数 px、CSS 字符串、`0`（自管样式）、`'fill'`（行高按容器高度均分）。来源：[GridStackOptions](https://gridstackjs.com/doc/html/interfaces/GridStackOptions.html)。
- 引擎行为：`GridStackEngine` 负责"节点定位与碰撞检测、widget 移动/缩放"；`addNode` 即"加入新 widget 时处理碰撞检测并重排（re-packing）"；`mode('top')` = **顶部重力打包（默认）**，`mode('float')` = 无重力（保持落点），另有 `mode('list')`；被碰撞推挤可用 `locked` 属性豁免。来源：[GridStackEngine](https://gridstackjs.com/doc/html/classes/GridStackEngine.html)、[GridStack](https://gridstackjs.com/doc/html/classes/GridStack.html)。

### 2.3 Grafana（24 列 + 负重力 + Auto grid）

- **经典模型**：`gridPos {x,y,w,h}`；`w` 1–24（**看板宽 24 列**）；`h` 单位 = **30px**；**网格具有负重力（negative gravity）：面板上方出现空洞会自动上移**。来源：[Grafana Dashboard JSON model](https://grafana.com/docs/grafana-cloud/learn-and-build/visualizations/dashboards/build-dashboards/view-dashboard-json-model/)。
- **新版 Auto grid 布局**（与 OpenUI 命题②最接近的官方实现）：
  - 面板布局分 **Custom**（手动）与 **Auto grid**（自动统一网格）；**新建看板默认 Auto**（可在设置中改默认）。
  - Auto grid 可调参数：**Min column width**（Standard/Narrow/Wide/Custom px）、**Max columns ≤10**、**Row height**（Short **168px** / Standard **320px** / Tall **512px** / Custom）、**Fill screen**、**Auto fit**（面板高度贴合内容，Min height None/50–2000px、Max height Unlimited/50–10000px、**Match row heights 默认开启**——同行面板拉伸到最高者；Auto fit 目前仅 table/text 支持）。
  - 来源：[Grafana: Create dashboards → Panel layouts / Auto grid](https://grafana.com/docs/grafana/latest/visualizations/dashboards/build-dashboards/create-dashboard/)。
- **Repeat + maxPerRow**（"批量图表自动分列并自动调宽"的先例）：水平方向重复时 **Grafana 自动调整重复面板的宽度**、由 **Max per row** 控制每行最大数量，且重复面板所在行不能混放其它面板。来源：[Grafana: Create dashboards → Configure repeat options](https://grafana.com/docs/grafana/latest/visualizations/dashboards/build-dashboards/create-dashboard/)、[foundation-sdk PanelBuilder（span/height/maxPerRow）](https://grafana.github.io/grafana-foundation-sdk/typescript/Reference/xychart/builder-PanelBuilder/)。

### 2.4 Apache Superset（12 列 + 8px 基础单位）

- 栅格常量（前端 `dashboard/util/constants`，历史初版即定）：`GRID_BASE_UNIT = 8`（px）、`GRID_GUTTER_SIZE = 2×8 = 16`、`GRID_COLUMN_COUNT = 12`、`GRID_MIN_COLUMN_COUNT = 1`、`GRID_MIN_ROW_UNITS = 5`、`GRID_MAX_ROW_UNITS = 100`。来源：[superset 首次引入 dashboard 布局常量的 commit diff](https://apache.googlesource.com/superset/+/c06531950869d84a50e7914b945ba6ceb5a5c179%5E%21/)。
- **默认图表尺寸**：后端导出/追加图表时 `DEFAULT_CHART_WIDTH = 4`（列）、`DEFAULT_CHART_HEIGHT = 50`（单位，×8px = **400px**）。来源：[superset/commands/dashboard/export.py](https://github.com/apache/superset/blob/2e4f6d3f38404b70f8d0324743c229a4917acaed/superset/commands/dashboard/export.py)。
- MCP/AI 侧常量与后端对齐：`GRID_DEFAULT_CHART_WIDTH = 4`、`GRID_COLUMN_COUNT = 12`（注释声明"与前端 constants.ts 一致"）。来源：[superset mcp_service/dashboard/constants.py](https://gitlab.com/gitlab-oss-package-research/source/pypi/ap/apache-superset-0a31d8da/-/blob/6.1.0rc2/superset/mcp_service/dashboard/constants.py?ref_type=tags#L31)；前端默认宽=4 也在 [PR #37970](https://github.com/apache/superset/pull/37970) 中被确认为 `constants.ts` 的 `GRID_DEFAULT_CHART_WIDTH`。
- **AI 生成看板的布局策略**（`generate_dashboard` MCP tool）：按"真实 Superset 看板模式"取 **每行 2 图**、图表高 50 单位（"对多数图表类型合适的宽度"），并生成 `ROW > COLUMN > CHART` 层级。来源：[superset/mcp_service/dashboard/tool/generate_dashboard.py](https://github.com/apache/superset/blob/cdb6c8e0c90aacbe0f9c998a7f580d9daf00859b/superset/mcp_service/dashboard/tool/generate_dashboard.py)。
- AI 追加 markdown tile 的规则：宽 1–12 列（**默认 4**）、高为 8px 单位（**默认 50**），且**宽度必须适配同行剩余空间，否则换行**。来源：[Superset: Using AI with Superset](https://superset.apache.org/user-docs/using-superset/using-ai-with-superset/)。

### 2.5 Metabase（24 列 + 按类型默认尺寸表 + autoplace）

Metabase 的 MCP/Agent Skill 文档是目前**最完整的"按组件类型给默认尺寸"的公开规格**：

- 栅格：**24 列**；dashcard = `{row, col, size_x, size_y}`，col 从 0 起、行向下增长、`col + size_x ≤ 24`；满宽 `size_x:24`；"按 12 列假设排的布局会挤在左半边——若没有卡片跨过第 12 列，把所有宽度翻倍"。
- **默认尺寸表（w×h）**：`scalar`/`smartscalar` **6×3** · `pie` **12×8** · `table`/`pivot` **12×9** · `waterfall` **14×6** · `sankey` **16×10** · `iframe` 12×8 · heading 24×1 · text 12×3 · 其它图表 **12×6**。
- **常见版式（推荐构图）**："一排数字卡（各 6×3）→ 图表对半分（12×6）→ 全宽表格（24×9）"。
- **autoplace**：省略 `position` 时自动放置（既有卡片旁/下方），省略 `size` 用各 display 默认；**"整版显式放置或全部自动放置，绝不混用"**；自检规则："每行填满到 24，至少一张卡 `col+size_x=24`"。
- 来源：[metabase resources/mcp/v2/skills/dashboard-layout/SKILL.md](https://github.com/metabase/metabase/blob/e2b9d08291bff806cfcf4f92e4d3e9a30ca37961/resources/mcp/v2/skills/dashboard-layout/SKILL.md)、[metabot/skills/write-dashboard.md](https://github.com/metabase/metabase/blob/e2b9d08291bff806cfcf4f92e4d3e9a30ca37961/resources/metabot/skills/write-dashboard.md)、[Metabase CLI: mb dashboard（24-column grid）](https://www.metabase.com/docs/latest/cli/dashboard)。

### 2.6 栅格参数对比表

| 系统 | 列数 | 行高单位 | 默认面板尺寸 | 自动重排 |
|---|---|---|---|---|
| Grafana | 24 | 30px | Auto grid 行高档位 168/320/512px | 负重力上移；Auto grid 自动适配 |
| Metabase | 24 | 自定（网格单位） | 按类型（pie 12×8 等） | autoplace（旁/下） |
| Superset | 12 | 8px 基础单位，5–100 行 | 4 列 × 50 单位（400px） | 前端拖拽引擎；AI 端"每行 2 图" |
| react-grid-layout | 12（断点可变） | rowHeight 150px | 无（由用户提供 layout） | verticalCompactor 向上压缩 |
| gridstack | 任意（默认 12） | cellHeight 'auto'=方格 | 无 | top gravity（默认）碰撞推挤重排 |

---

## 3. AI 生成看板与自动布局算法

### 3.1 Microsoft LIDA（论文 + 开源）

- 四模块管线：**SUMMARIZER**（数据→紧凑自然语言摘要）→ **GOAL EXPLORER**（枚举可视化目标）→ **VISGENERATOR**（生成/修复/执行/过滤可视化代码）→ **INFOGRAPHER**（数据保真 + 图像生成模型风格化信息图）。grammar-agnostic（matplotlib/seaborn/altair/d3 等），多 LLM provider。来源：[ACL 2023 Demo 论文页](https://aclanthology.org/2023.acl-demo.11/)、[arXiv 2303.02927（ar5iv 全文）](https://ar5iv.labs.arxiv.org/html/2303.02927)、[GitHub microsoft/lida](https://github.com/microsoft/lida)、[PyPI lida](https://pypi.org/project/lida/0.0.2a0/)。
- **布局启示**：LIDA 把"业务语义 → 可视化"做成**先语义摘要、再目标枚举、逐图生成**的管线；但 LIDA 核心是**单图/信息图**生成，**不提供多图看板的全局栅格布局引擎**——多图组合恰是 OpenUI 需要自行补齐的部分（可用本文 §2 的栅格模型对接）。

### 3.2 AntV AVA v4 / Sive / GPT-Vis

- **AVA 演进**：v1–v3 以**规则**完成自动分析、洞察与可视化推荐（确定性场景有效，覆盖有限）；**v4 重构为 "A framework for AI-native Visual Analytics"**：接入理解数据、自然语言→可执行分析、输出结构化结论与可视化；能力在 **Sive**（AI 数据分析创作平台/桌面工作台）真实场景中验证。来源：[antvis/AVA Issue #969（AVA v4 RPC）](https://github.com/antvis/AVA/issues/969)、[Sive 官网](https://sive.antv.antgroup.com/)。
- **Sive**：自然语言提问 → 自动执行 SQL → 生成图表与可追溯分析（结论、数据、SQL、过程并排展开，可沉淀为卡片），本地优先。来源：[Sive 官网](https://sive.antv.antgroup.com/)、[阿里云开发者：Sive Desktop 介绍（实践参考）](https://developer.aliyun.com/article/1793442)。
- **GPT-Vis**（AntV 面向 LLM 的图表组件库）：支持 JSON 配置、**流式 Syntax**、集成代码三种输出；图表选型按"分析目标+数据结构"查参考表（折线/面积/柱/条/饼/环/散点/雷达/漏斗/瀑布/双轴/直方/箱线/小提琴/韦恩/桑基/矩形树图/词云等）；wrapper 宽高可选、需容器可计算。来源：[GPT-Vis docs](https://gpt-vis.antv.vision/docs)、[Sive GPT-Vis Skill](https://sive.antv.antgroup.com/skills/eMPZdyWVXBEdRO8kn1mY)。

### 3.3 Grafana Assistant（官方 AI 建看板 = AI 生成 + 自动栅格的组合先例）

- Grafana 官方支持"**用一句话描述需求即建看板**"（Grafana Assistant，public preview），配合 Auto grid 布局自动排布面板。这是"AI 生成图表 + 系统级自动栅格"分离协作的官方范式：**AI 只产面板，布局交给 Auto grid**。来源：[Grafana: Create dashboards（第 3 步）](https://grafana.com/docs/grafana/latest/visualizations/dashboards/build-dashboards/create-dashboard/)。

### 3.4 布局算法家族

#### (a) CSS Grid auto-placement（sparse / dense）

规范步骤（摘要）：算法以 **order-modified document order** 处理 items；先处理**锁定行**的项目（取**最早的、不与已占用单元格重叠**的列起点）；再确定隐式网格的列；剩余自动项按 **sparse（默认，游标只前进不回填）** 或 **dense（每项放最早可用空洞）** 放置。来源：[CSS Grid Layout Module Level 1 §8.5 Grid Item Placement Algorithm](https://www.w3.org/TR/css-grid-1/#auto-placement-algo)、[2017 CR 版 §6（含 dense 步骤原文）](https://www.w3.org/TR/2017/CR-css-grid-1-20170209/#6)、[2016 WD 版 §6](https://www.w3.org/TR/2016/WD-css-grid-1-20160519/#6)。
- **警示**：`dense` 会造成视觉顺序 ≠ 源顺序，规范明确要求重排仅用于视觉、不得破坏可访问性（§4）。来源：[css-grid-1 §4 Reordering and Accessibility](https://www.w3.org/TR/css-grid-1/#order-accessibility)。
- Chrome 官方指南：**今天就可用 `grid-auto-flow: dense` 做密集打包**；原生 masonry（grid lanes）等 Baseline 后再上；用 `aspect-ratio` 预留媒体空间**防 CLS**。来源：[Chrome for Developers: CSS layouts](https://developer.chrome.com/docs/modern-web-guidance/guides/css/css-layout)。

#### (b) bin-packing

- Packery："**使用 bin-packing 算法——说白了就是填满空洞（fills empty gaps）**"，`columnWidth` 非必需（相对 masonry 的差异点）。来源：[Isotope: packery layout mode](https://isotope.metafizzy.co/layout-modes/packery)、[Packery 项目站（gapless bin-packing 布局库）](https://packery.metafizzy.co)。
- 近似界：一维 bin-packing 的 **First-Fit-Decreasing 是 3/2 近似**（Simchi-Levi 1994 讲义结论；经典结果 FFD ≤ 11/9·OPT+6/9）——若用 FFD 做"图表装箱"，留白有理论上界。来源：[TUGraz 讲义（FFD 3/2 近似）](https://diglib.tugraz.at/download.php?id=577a023196b64&location=browse)。

#### (c) masonry（最短列）

- CSSWG masonry explainer：masonry 为每个新项选择"**更接近顶部**"的列（而非顺序灌满第一列）。来源：[csswg-drafts MASONRY-EXPLAINER（css-grid-2）](https://github.com/oSamDavis/csswg-drafts-osd/blob/rule-insets-no-auto/css-grid-2/MASONRY-EXPLAINER.md)。
- Pinterest gestalt 的 masonry 定位算法 V2：对**跨多列**的项求"最小空白（minimum whitespace）"的落点。来源：[pinterest/gestalt PR #4016](https://github.com/pinterest/gestalt/pull/4016)。
- 通用实现："shortest column"最短列优先 + 可选按实测高度重平衡（`balanced` vs `count` 策略，`balanceThreshold` 默认 5%）。来源：[tutur3u/platform masonry.tsx](https://raw.githubusercontent.com/tutur3u/platform/main/packages/masonry/src/masonry.tsx)。
- **CSS Grid + JS row-span 技巧**：`grid-auto-rows: 8px`（微行高）+ 加载后测量高度设 `grid-row-end: span N`，保持阅读顺序（列填充式 `column-count` 会破坏叙事顺序，不推荐）。来源：[Xpycode/LLM-Directions cookbook 53](https://github.com/Xpycode/LLM-Directions/blob/main/cookbook/53-web-grid-masonry-jsspan.md)。

#### (d) aspect-ratio 驱动排版

- CSS `aspect-ratio` 属性：为媒体预留空间防止布局偏移（CLS）。来源：[Chrome CSS layouts 指南](https://developer.chrome.com/docs/modern-web-guidance/guides/css/css-layout)。
- 图表侧先例：Chart.js 按类型默认 aspectRatio（§1.3）；Metabase 按类型默认 w×h（§2.5）；masonry row-span 由实测高/宽高比计算（上条）。

---

## 4. "后到组件与已渲染内容合并 / 重排"的先例

### 4.1 交互式仪表盘：插入即重排是成熟模式

"后到组件与已渲染组件合并"在仪表盘领域就是日常操作，业界有五种直接可复用的机制：

| 机制 | 行为 | 来源 |
|---|---|---|
| Grafana 负重力 | 新面板插入/移动后，其它面板上方出现空洞会自动上移 | [Grafana JSON model](https://grafana.com/docs/grafana-cloud/learn-and-build/visualizations/dashboards/build-dashboards/view-dashboard-json-model/) |
| Grafana Auto grid | "面板加入时自动调整尺寸和位置，形成统一网格" | [Grafana Create dashboards](https://grafana.com/docs/grafana/latest/visualizations/dashboards/build-dashboards/create-dashboard/) |
| Grafana repeat + maxPerRow | 同构面板批量生成时自动分列并**自动调整宽度** | [Grafana Create dashboards](https://grafana.com/docs/grafana/latest/visualizations/dashboards/build-dashboards/create-dashboard/) |
| Metabase autoplace | 后加卡片自动放到既有卡片旁/下，不强制重排整版 | [Metabase SKILL.md](https://github.com/metabase/metabase/blob/e2b9d08291bff806cfcf4f92e4d3e9a30ca37961/resources/mcp/v2/skills/dashboard-layout/SKILL.md) |
| react-grid-layout verticalCompactor | 增删改后向上压缩消洞 | [RGL README](https://www.npmjs.com/package/react-grid-layout/v/2.2.1) |
| gridstack top gravity + addNode repack | 新 widget 触发碰撞检测与重打包 | [GridStackEngine](https://gridstackjs.com/doc/html/classes/GridStackEngine.html) |
| CSS Grid dense | 自动项回填早期空洞 | [css-grid-1 §8.5](https://www.w3.org/TR/css-grid-1/#auto-placement-algo) |

> 共性：**"增量插入 + 明确的重排算法（compaction / gravity / dense）"**，而不是改写 DOM 顺序。这正是"后到饼图与半屏柱状图合一"的技术本质：新图表到达 → 计算目标跨度 → 触发一次局部重排 → 图表 resize。

### 4.2 流式渲染界的先例

- **streamdown（vercel）**：面向 AI 流式 Markdown 的组件库，是"流式 UI 重排"的标杆：
  - `remend` 预处理器**治愈不完整的 Markdown 语法**（未闭合加粗/代码块等），保证增量渲染稳定。来源：[vercel/streamdown](https://github.com/vercel/streamdown)。
  - **块级 memoization**：流式模式下把文档切成顶层块（段落/标题/代码栅栏等），每块独立 `React.memo` + **稳定 key**；前面的块已完成且不变，只有最后一个"进行中"块重渲染——**每个 token 到达的渲染成本≈常数**；配合 React Transitions 降低长文档流式渲染开销。来源：[streamdown.ai/docs/memoization](https://streamdown.ai/docs/memoization)。
  - 边界教训：memo 等价判断若用"源位置"做代理会漏判（同长度替换内容变了但位置没变）——PR #584 修复了该契约。来源：[streamdown PR #584](https://github.com/vercel/streamdown/pull/584)。
  - 管线细节（remend → block lexer → sanitize → hast→JSX）：[AIDotNet/TKCode.Arc 的 streamdown 研究笔记（实践参考）](https://github.com/AIDotNet/TKCode.Arc/blob/f01d0e9629c47813a3dfecd9ed12d9f27b4aa4f0/docs/streammark/research/01-streamdown.md)。
- **React Streaming SSR + Suspense**：`<Suspense>` 先渲染 fallback，内容就绪后**原位替换**——这是"后到内容插入既有文档而不整页重排"的平台级先例。来源：[react.dev: <Suspense>](https://react.dev/reference/react/Suspense)、[18.react.dev: <Suspense>](https://18.react.dev/reference/react/Suspense)。
- 聊天消息重排：streamdown 的定位即"AI chat 界面的 drop-in react-markdown 替代"，并配套 Conversation 组件套件处理会话式布局。来源：[vercel/streamdown](https://github.com/vercel/streamdown)。

### 4.3 小结与风险

- **成熟度**：仪表盘侧（§4.1）与流式文本侧（§4.2）各自成熟；**"流式 + 图表 + 栅格合并"三者叠加**没有单一现成开源系统完整覆盖（Grafana Assistant+Auto grid 最接近，但非流式增量场景）——这是 OpenUI 的差异化空间。
- 风险清单（业界已踩过的坑）：
  1. 图表 resize 会把动画拉到最终帧（vue-echarts autoresize 初次 0 尺寸坑）。来源：[volcengine](https://www.volcengine.com/article/3955151)。
  2. dense/重排打乱视觉顺序 → 可访问性与阅读顺序受损（CSS 规范警示）。来源：[css-grid-1 §4](https://www.w3.org/TR/css-grid-1/#order-accessibility)。
  3. memo 等价判断的错误代理导致内容不更新。来源：[streamdown PR #584](https://github.com/vercel/streamdown/pull/584)。
  4. 12 列/24 列假设混用会把内容挤到半屏（Metabase 明确提示翻倍规则）。来源：[Metabase SKILL.md](https://github.com/metabase/metabase/blob/e2b9d08291bff806cfcf4f92e4d3e9a30ca37961/resources/mcp/v2/skills/dashboard-layout/SKILL.md)。

---

## 5. 对 OpenUI 命题②的直接启示（规则汇总，供方案设计引用）

### 5.1 "组件默认尺寸表"应长什么样（业界先例合成）

建议为每类图表组件建模四元组（全部有业界出处）：

1. **默认跨度（栅格列）**：饼图 12/24 列（Metabase pie 12×8）；数值卡 6/24（Metabase scalar 6×3）；图表默认 4/12 列（Superset GRID_DEFAULT_CHART_WIDTH=4）。
2. **默认宽高比**：径向图 1:1、其余 2:1（Chart.js aspectRatio）；Grafana Auto grid 行高档位 168/320/512px 作为"高度桶"。
3. **语义化最小宽**：离散类目图 = 类目数 × 20px（Vega-Lite step）。
4. **高度单位**：Grafana 30px/行；Superset 8px 基础单位（50 单位 ≈ 400px 默认图表高）。

### 5.2 "后到饼图与半屏柱状图合一"的决策路径（业界依据）

1. **触发**：后到组件解析完成时，先查当前"行"的剩余跨度（24 列 - 已占）。剩余 ≥ 该组件默认跨度（饼 12）→ 同行填充（Metabase autoplace"旁边"语义）。
2. **不够放**：看"已渲染组件"是否是"可缩组件"（宽 > 最小宽）→ 收缩已渲染组件（Grafana repeat"自动调整重复面板宽度"先例 + CSS `min-width` 语义）；否则换行（Superset markdown tile"宽度必须适配同行剩余空间，否则换行"规则）。
3. **重排**：执行 compaction（react-grid-layout verticalCompactor / Grafana 负重力 / gridstack top gravity 同构语义），**只动几何、不动 DOM 顺序**（CSS 规范警示）。
4. **行高对齐**：同行取 max 高或档位化（Grafana Match row heights 默认开、Short/Standard/Tall 168/320/512px）。
5. **图表刷新**：容器尺寸变化后统一触发 `chart.resize()`（echarts-for-react autoResize 先例；注意节流与动画坑）。

### 5.3 待决策点（供后续方案讨论）

- 栅格口径：12 列（Superset/RGL）还是 24 列（Grafana/Metabase）？24 列对"后到组件半行合并"更细粒度（半屏柱 12 + 饼 12）。
- 重排策略：**追加型（Metabase autoplace，不动历史）** vs **压缩型（RGL/Grafana，消洞优先）** vs **dense 回填（CSS Grid）**——流式场景需权衡"已读内容不跳动"与"不留白"。
- 高度来源：固定行高档位（Grafana 168/320/512）vs aspect-ratio 推导（Chart.js）vs 内容自适应（Grafana Auto fit 仅 table/text 支持的限制值得注意——**图表高度不能等内容**，必须档位化或按宽高比算）。
- memo/重挂载：必须用块级稳定 key + 内容等价判断（streamdown PR #584 教训），避免 ECharts 实例反复重建。

---

## 6. 来源索引（一手优先）

**ECharts / 图表库**
- ECharts Handbook: Chart Container and Size — https://echarts.apache.org/handbook/en/concepts/chart-size/ ；中文 https://echarts.apache.org/handbook/zh/concepts/chart-size/
- ECharts 移动端自适应（media query）— https://github.com/apache/echarts-doc/blob/2e15d7c7321dce0c62fda00b8d2426c171bd8b0a/zh/tutorial/media-query.md
- echarts-for-react（autoResize 默认 true）— https://www.npmjs.com/package/echarts-for-react/v/3.1.0 ；https://github.com/hustcc/echarts-for-react/pull/490
- react-use-echarts（ResizeObserver + 节流）— https://www.npmjs.com/package/react-use-echarts
- vue-echarts autoresize 动画坑（实践参考）— https://www.volcengine.com/article/3955151
- AntV G2 v5 Chart API — https://g2.antv.antgroup.com/en/manual/api/ ；中文源 https://github.com/antvis/G2/blob/57c10990bb24bf7ef1647762cc3014f2c63fea11/site/docs/manual/api/index.zh.mdx
- GPT-Vis — https://gpt-vis.antv.vision/docs ；markdown-it 插件选项 https://socket.dev/npm/package/@gpt-vis-plugin/markdown-it
- Chart.js Responsive — https://www.chartjs.org/docs/latest/configuration/responsive.html ；中文镜像 https://chart.js.cn/docs/latest/configuration/responsive.html
- Chart.js 饼图留白实践 — https://www.volcengine.com/article/4493792
- Vega-Lite Size — https://vega.github.io/vega-lite/docs/size.html ；schema（ViewConfig）https://vega.github.io/schema/vega-lite/v5.json ；step=20 https://github.com/vega/vega-lite/pull/4351
- Observable Plot Layout options — https://observablehq.com/plot/features/plots ；README（width 640）https://www.npmjs.com/package/@observablehq/plot/v/0.6.6
- Plotly 响应式实践 — https://www.volcengine.com/article/142938 ；https://community.plotly.com/t/plot-sizing-problems/1620/34
- 前端大屏方案对比（实践参考）— https://cloud.tencent.com.cn/developer/article/2665623

**仪表盘栅格**
- react-grid-layout — https://www.npmjs.com/package/react-grid-layout/v/2.2.2 ；https://github.com/react-grid-layout/react-grid-layout ；压缩性能 https://github.com/react-grid-layout/react-grid-layout/pull/2351
- gridstack — https://gridstackjs.com/doc/html/interfaces/GridStackOptions.html ；https://gridstackjs.com/doc/html/classes/GridStack.html ；https://gridstackjs.com/doc/html/classes/GridStackEngine.html
- Grafana JSON model — https://grafana.com/docs/grafana-cloud/learn-and-build/visualizations/dashboards/build-dashboards/view-dashboard-json-model/
- Grafana Create dashboards（Auto grid / repeat / Assistant）— https://grafana.com/docs/grafana/latest/visualizations/dashboards/build-dashboards/create-dashboard/
- Grafana foundation-sdk PanelBuilder — https://grafana.github.io/grafana-foundation-sdk/typescript/Reference/xychart/builder-PanelBuilder/
- Superset 布局常量（历史初版）— https://apache.googlesource.com/superset/+/c06531950869d84a50e7914b945ba6ceb5a5c179%5E%21/
- Superset export 默认尺寸 — https://github.com/apache/superset/blob/2e4f6d3f38404b70f8d0324743c229a4917acaed/superset/commands/dashboard/export.py
- Superset MCP constants — https://gitlab.com/gitlab-oss-package-research/source/pypi/ap/apache-superset-0a31d8da/-/blob/6.1.0rc2/superset/mcp_service/dashboard/constants.py?ref_type=tags#L31
- Superset MCP generate_dashboard — https://github.com/apache/superset/blob/cdb6c8e0c90aacbe0f9c998a7f580d9daf00859b/superset/mcp_service/dashboard/tool/generate_dashboard.py
- Superset PR #37970（前端默认宽 4）— https://github.com/apache/superset/pull/37970
- Superset: Using AI with Superset — https://superset.apache.org/user-docs/using-superset/using-ai-with-superset/
- Metabase dashboard-layout SKILL — https://github.com/metabase/metabase/blob/e2b9d08291bff806cfcf4f92e4d3e9a30ca37961/resources/mcp/v2/skills/dashboard-layout/SKILL.md
- Metabase write-dashboard SKILL — https://github.com/metabase/metabase/blob/e2b9d08291bff806cfcf4f92e4d3e9a30ca37961/resources/metabot/skills/write-dashboard.md
- Metabase CLI: mb dashboard — https://www.metabase.com/docs/latest/cli/dashboard

**AI 生成看板 / 布局算法**
- LIDA 论文 — https://aclanthology.org/2023.acl-demo.11/ ；全文 https://ar5iv.labs.arxiv.org/html/2303.02927 ；仓库 https://github.com/microsoft/lida ；PyPI https://pypi.org/project/lida/0.0.2a0/
- AVA v4 RPC — https://github.com/antvis/AVA/issues/969
- Sive — https://sive.antv.antgroup.com/ ；GPT-Vis Skill https://sive.antv.antgroup.com/skills/eMPZdyWVXBEdRO8kn1mY ；Sive Desktop 介绍（实践参考）https://developer.aliyun.com/article/1793442
- CSS Grid §8.5 自动放置算法 — https://www.w3.org/TR/css-grid-1/#auto-placement-algo ；dense 步骤（2017 CR）https://www.w3.org/TR/2017/CR-css-grid-1-20170209/#6 ；§4 可访问性 https://www.w3.org/TR/css-grid-1/#order-accessibility
- CSSWG Masonry Explainer — https://github.com/oSamDavis/csswg-drafts-osd/blob/rule-insets-no-auto/css-grid-2/MASONRY-EXPLAINER.md
- Pinterest gestalt masonry V2 — https://github.com/pinterest/gestalt/pull/4016
- masonry shortest-column 实现 — https://raw.githubusercontent.com/tutur3u/platform/main/packages/masonry/src/masonry.tsx
- CSS Grid + JS row-span masonry — https://github.com/Xpycode/LLM-Directions/blob/main/cookbook/53-web-grid-masonry-jsspan.md
- Isotope packery（bin-packing）— https://isotope.metafizzy.co/layout-modes/packery ；Packery https://packery.metafizzy.co
- FFD 3/2 近似（讲义）— https://diglib.tugraz.at/download.php?id=577a023196b64&location=browse
- Chrome CSS layouts 指南（dense/aspect-ratio/CLS）— https://developer.chrome.com/docs/modern-web-guidance/guides/css/css-layout

**流式重排**
- vercel/streamdown — https://github.com/vercel/streamdown ；memoization https://streamdown.ai/docs/memoization ；PR #584 https://github.com/vercel/streamdown/pull/584
- streamdown 管线研究（实践参考）— https://github.com/AIDotNet/TKCode.Arc/blob/f01d0e9629c47813a3dfecd9ed12d9f27b4aa4f0/docs/streammark/research/01-streamdown.md
- React <Suspense> — https://react.dev/reference/react/Suspense ；https://18.react.dev/reference/react/Suspense
