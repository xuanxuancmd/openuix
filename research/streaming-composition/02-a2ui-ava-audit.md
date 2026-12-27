# 02 · 本地仓库审计：a2ui 与 AVA 的组件组合模型与图表布局策略

> 调研任务 t2。审计对象：`D:\MyCode\OpenSource\a2ui`（A2UI，Agent-to-User Interface 生成式 UI 框架）与 `D:\MyCode\OpenSource\AVA`（antvis/AVA v4.0.9，蚂蚁 AntV 的 AI 可视分析框架）。
> 服务于两大命题：① 组件亲和性/反亲和性决定嵌套组合；② 根据业务与组件默认尺寸自适应布局（重点 ECharts 类图表，避免大量留白）。
> 所有引用均给出本地文件路径与行号（路径以两个仓库根目录为基准）。

---

## 0. 结论摘要

| 维度 | a2ui | AVA |
| --- | --- | --- |
| 组件组合约束（命题①） | **协议级一等公民**：catalog 中组件可声明 `allowedParents` / `allowedChildren`，渲染器运行时校验并返回 `UNALLOWED_PARENT` / `UNALLOWED_CHILD` 错误；并进一步被决策模型（cascade router）当作**生成合法 UI 树的图结构**使用 | **图表知识库（chartDefinitions）**：每种图表声明 `features / useCases / dataRequirements / limitations`，由 LLM advisor 提示词消费，本质是"数据特征/业务场景 → 图表类型"的亲和性知识；此外 zod 契约（`vizInputSchema`）在结构层校验数据形状 |
| 流式更新 | 组件为**扁平邻接表 + ID 引用**；`updateComponents` 按组件 ID **合并/替换**（非整体重发），未到达组件渲染为占位符（placeholder）并**原地升级**；数据与结构分离（`updateDataModel` 独立流式更新） | 无 UI 流式协议；报告是**一次性生成**（report.json → report.mjs → HTML），但内部有 per-chart 的**渲染失败回退表**机制 |
| 图表尺寸（命题②） | VegaChart 组件：**Agent 只控 `height`（默认 290px），宽度始终由容器驱动**（ResizeObserver + `autosize:fit` + `width:'container'`）；facet 图按数据量计算子图尺寸（bar 每项 25px / point 每项 40px） | 生成的 GPT-Vis config **默认不含尺寸**（"默认省略主题、样式和尺寸"）；尺寸全部由容器 CSS 决定：`.plot{height:clamp(285px,46vw,410px)}`、pie 专用 `aspect-ratio:1.5`、pair 两列 grid 仅 ≥850px |
| 多图组合 | 组件树任意嵌套（Row/Column/List/Tabs/Card），catalog 层面无"多图表合一"特化 | 报告层 `pair` block（两图并排 grid）、方法层 `companions`（主图+伴生图自动配对）、图表层 `dual-axes`（column+line 合一）；**数据过密时自动降级为表格** |

---

## 1. A2UI 审计

A2UI 是"UI 即数据"的生成式 UI 框架：Agent 生成 JSON 流 → 渲染器用原生框架组件渲染。核心分三层：协议（`specification/`）、核心库与渲染器（`typescript/core/web_core` + `typescript/renderers/*`）、组件目录（`catalogs/`）。README 自述其协议"optimized for streaming dynamic user interfaces at low latency"（`README.md:5-7`）。

### 1.1 流式更新机制：组件是"合并/原地升级"，不是整体替换

**协议层**（`specification/v1_0/docs/a2ui_protocol.md`）：

- 六种消息：`createSurface` / `updateComponents` / `updateDataModel` / `deleteSurface` / `callRendererFunction` / `agentFunctionResponse`（`a2ui_protocol.md:24-31`）。
- `updateComponents` 定义为"to be **added to or updated** in a specific surface"——按组件 ID 增量合并，**不是替换整个 surface**；且"components may reference children or data bindings that do not yet exist, renderers should handle missing references gracefully by rendering **placeholders** (progressive rendering)"（`a2ui_protocol.md:227`）。
- **邻接表模型**：UI 是扁平组件列表 + ID 引用构成树；"The agent can send component definitions **in any order**. Rendering can begin as soon as the `root` component is defined, with the renderer filling in or updating the rest of the tree progressively as additional definitions arrive"（`a2ui_protocol.md:784-793`）。`root` 未到前其它组件先缓冲。
- **结构与数据双通道**：`updateDataModel` 按 JSON Pointer 做 upsert（存在则更新、不存在则创建、`null` 则删除，`a2ui_protocol.md:1044-1050`），数据未到时绑定解析为 `undefined`，渲染器按空串/loading 处理（`a2ui_protocol.md:920`）。

**渲染器实现**（`typescript/core/web_core`）：

- `NodeResolver` 把扁平组件字典解析为响应式树："**not-yet-arrived components appear as placeholder nodes and are upgraded in place**"（`src/resolution/node-resolver.ts:84-88`）；`pendingParents` Map 记录"持有某 ID 占位符、等待其到达的父节点"（`node-resolver.ts:105-106`）。被删组件的子节点会"reconciles back to a placeholder"（`node-resolver.test.ts:588`）。
- `MessageProcessor.applyComponentUpdate`（`src/processing/message-processor.ts:1731-1771`）：同 ID 且同类型/同 catalog → `existing.applyUpdate(properties)` **原地属性合并**（部分更新保留未提及属性，见 `adapters.test.ts:457`）；类型或 catalog 变了 → 删除重建；新 ID → 新增。**消息中未提及的组件不受影响**（surface 级合并语义）。v1.0 起"every update is a full replacement"指**单条组件记录**整体替换（`message-processor.ts:1522-1528`）。
- 删除单组件：通过改写父容器 `children` 引用列表实现；孤儿组件可按配置保留/丢弃（`allowOrphanComponents`，见 `web_core CHANGELOG.md:109,138`）。

**对 OpenUI 的含义**：A2UI 证明了"流式布局调整"可以做到组件粒度——后到的组件通过**修改父容器 children 数组**即可插入/移动/删除，无需重发整树；占位符机制保证乱序到达时不闪跳。

### 1.2 组件亲和性/反亲和性：`allowedParents` / `allowedChildren`（命题①核心）

这是两仓库中最直接的"亲和性决定嵌套"参考：

- **协议规范**："A2UI component catalogs support composition constraints via `allowedParents` and `allowedChildren`. You define these constraints on component type definitions in the catalog JSON Schema, and the renderer evaluates them against the component tree **at runtime**"（`a2ui_protocol.md:817-823`）。
  - `allowedParents`（string[]，可选）：本组件允许被哪些父类型包含；缺省 = 全部允许。
  - `allowedChildren`（string[]，可选）：本容器允许包含哪些子类型；缺省 = 全部允许。
  - 保留名 `"Surface"` 作为规范根容器，`allowedParents:["Surface"]` 即"只能做根"（`a2ui_protocol.md:824-827`）。
  - 违规错误码：`UNALLOWED_PARENT` / `UNALLOWED_CHILD`（`a2ui_protocol.md:863-865`）。
- **Schema 定义**：`specification/v1_0/json/catalog_definition.json:247-260`；`common_types.json:369` 中 `Surface` 自身声明 `allowedParents: []`。
- **设计动机**："Because JSON Schema cannot natively restrict child component types across a flat adjacency list of ID references, these rules allow catalogs to declare valid parent-child relationships without altering the wire format"（`specification/v1_0/docs/evolution_guide.md:34,51-53`）——**扁平 ID 引用模型无法用 JSON Schema 表达嵌套约束，所以把约束做成 catalog 级元数据 + 运行时图校验**。这正是 OpenUI 若采用"ID 引用扁平树"时会遇到的同款问题。
- **运行时校验**（TS）：`typescript/core/web_core/src/state/validation-helpers.ts:271-284` 遍历校验；`validateParentConstraints`（369-402）逐父检查；`validateChildConstraints`（411-434）逐子检查。**只有用 `ComponentId` / `ChildList` 类型声明的属性才算结构性子引用**，普通 `z.string()` 属性里的 ID 不参与 allowedChildren 校验（`typescript/renderers/react/README.md:155`）——即"槽位（slot）必须显式类型化"。
- **性能优化**：增量校验只检查本条消息影响的组件及其引用链，n 条单组件消息从 O(n²) 降为 O(n)；且"任一 catalog 都不声明 allowedParents/allowedChildren 时直接跳过组合校验"（`web_core CHANGELOG.md:138`）。
- **官方 basic catalog 并未给 Row/Column 声明约束**（`catalogs/basic/v1/catalog.json`，Row 定义在 202-237 行、Column 在 239-272 行，均无 allowedParents/allowedChildren）——亲和性约束是**给自定义 catalog（业务设计系统）用的机制**，官方最小目录靠 prompt 指引（`catalog.json:8` 的 `instructions`："For layout, use the Row and Column components…" 及"Strict Hierarchy"准则）。conformance 测试目录给出了用法实例（`conformance/test_data/catalogs/composition_catalog_v1_0.json`：`Text.allowedParents:["Column"]`，`Column.allowedParents:["Surface","Column"]` + `allowedChildren:["Text","Column"]`）。
- **约束的模式化表达**（规范内建三种配方，`a2ui_protocol.md:829-862`）：
  - 仅根级：`allowedParents:["Surface"]`
  - 根级或特定容器：`allowedParents:["Surface","CanvasContainer"]`
  - 容器互斥配对：`Menu.allowedChildren:["MenuItem"]` + `MenuItem.allowedParents:["Menu"]`

### 1.3 决策模型驱动的组合路由（cascade router，命题①的"生成侧"用法）

`python/a2ui_agent_experimental/` 提供了把组合约束用作**生成器**的完整实现（替代 LLM 的决策模型路线，对应 Jev）：

- `catalog_graph.py:80-82`：`CatalogDecisionGraph` 从 catalog 提取每个组件的 `ComponentNodeSpec`（含 `allowed_parents` / `allowed_children` / slots / is_container），构成"组件决策图"。
- `cascade/router.py`：
  - `CascadeConfig.prune_threshold = 0.25`（`router.py:166`）：决策模型对每个组件回答 yes/no 置信分，低于阈值剪除（`_prune_catalogs`，`router.py:756-823`，过滤在 792 行）。
  - `_build_parent_to_children_edges`（455-473）：按 `allowedParents` 构建**合法父子边**；`_edge_allowed`（433-452）双向校验父子的 allowed 列表。
  - `_compute_surface_distances`（476-494）：BFS 计算每个组件到 `Surface` 根的最短父链距离——**亲和性约束变成图拓扑**。
  - `_close_upward` / `_close_downward`（573+/638+）：保留下来的组件向上闭合到 Surface 可达根、向下保留容器的最优合法子——**剪枝后自动补全成合法树**。
  - `_derive_structural_floor`（675）：即使全被剪掉，也保留每个槽位桶里得分最高的组件作为"结构地板"，保证 UI 仍可生成。
- **要点**：这套东西证明"亲和性约束"不只是校验器，还可以是**生成时的搜索空间**（合法边图 + 评分剪枝 + 闭合），OpenUI 若要在流式生成中"组件还没全到就决定怎么嵌套"，可直接借鉴该图模型。

### 1.4 尺寸/布局表达（命题②基础）

- 布局词汇表（`catalogs/basic/v1/catalog.json`）：`Row`（202-237）与 `Column`（239-272）提供 `justify`（主轴排列）、`align`（交叉轴对齐）、`weight`；`$defs/Weight`（1219-1223）："The relative weight of this component within a Row or Column. This is similar to the CSS 'flex-grow' property. Note: this may **ONLY** be set when the component is a direct descendant of a Row or Column"——**比例尺寸（weight）只在直接父级为弹性容器时有效**，这是一种"结构条件化的尺寸属性"。
- **没有绝对像素尺寸**：basic catalog 无 width/height 概念；`Image` 用语义档位 `variant`（icon/avatar/smallFeature/mediumFeature/largeFeature/header，枚举见 `catalogs/basic/v1/catalog.json` 的 Image 定义）+ `fit`（object-fit 语义）表达尺寸意图。
- Foundation catalog（下一代设计系统目录，`catalogs/foundation/v1/catalog.json`）进一步语义化：`Row.spacing`（语义 token：extra-extra-small…medium，30 行）/`Row.padding` / `Row.overflow`（none/**wrap**/scroll/**stack**，76 行）——溢出策略（换行/堆叠）是容器声明而非全局规则；`.highlights` 式响应式靠渲染端。
- **流式布局示例**：Express DSL 提案中的 incremental dashboard（`specification/proposals/express/examples/31_incremental-dashboard.a2ui:1-5`）：`right_panel = Column([logs_list], _, _, 1)` 第四个位置参数即 `weight`，配合 List 模板 `$template($/logs, log_template)` 流式追加日志项——**"占半屏面板 + 追加式列表"在协议层就是 weight + 模板**。

### 1.5 VegaChart：图表组件的尺寸自适应策略（命题②重点）

`typescript/catalogs/vegachart/`（对应目录 schema `catalogs/vegachart/v1/catalog.json`）：

- **Agent 侧接口极简**：`VegaChart` 只有 `spec`（DynamicValue，Vega-Lite JSON）和 `height`（DynamicNumber，"Optional height of the chart in pixels. **Defaults to 290**"）（`catalogs/vegachart/v1/catalog.json:9-26`）。**宽度完全不暴露给 Agent**。
- **渲染端尺寸三策略**（`typescript/catalogs/vegachart/src/components/vegaChart.ts`）：
  1. **容器驱动宽度**：`ResizeObserver` 监听容器（545-587 行 `observeContainer`），宽度变化即重渲染；容器宽为 0（如内嵌 flex 项）连续两帧后用 `FALLBACK_WIDTH_PX = 400` 兜底（35 行），容器可测后自动重渲染回真实宽度。
  2. **transformSpec**（366-411 行）：普通图 `autosize:{type:'fit',contains:'padding'}`，`width = containerWidth > 0 ? containerWidth : 'container'`（407 行），`height` = Agent 给定值或默认 290；即 **"Agent 控高、容器控宽"**。
  3. **facet 图数据驱动尺寸**：`calculateFacetSize`（190-314 行）从数据估子图大小——nominal/ordinal 轴按类目数乘每项像素（bar 25px/项，point 40px/项，常量 37-41 行），高度下限 100、宽度下限 150、默认 3 列；总尺寸 = 列数×(子图宽+60)+40 等估算（308-313 行）。facet 图容器 `overflow-x:auto` 横向滚动（648 行），普通图 `width:100%`（643 行）。
- **CSS 层**：host `display:block; width:100%`（440-444 行），容器 `min-height:290px`（447 行）。
- **对 OpenUI 的含义**：这套"**高度走协议（Agent 可调）、宽度走容器（ResizeObserver）、复合图按数据量自算尺寸**"的三分法，正好命中"ECharts 类图表如何自适应"的问题；ECharts 的 `resize()` 监听容器与 Vega `autosize:fit` 等价。

---

## 2. AVA 审计

**仓库形态说明**：本地 `D:\MyCode\OpenSource\AVA` 是 `@antv/ava` **v4.0.9**（`package.json` version 字段；git `v4.0.9-4-gba894458`），即新一代 "AI-native Visual Analytics" 单包架构。旧版 AVA monorepo 中的 `@antv/ckb`（图表知识库，带 hard/soft 规则打分）与 G2Plot spec 生成**不在此 checkout 中**；其知识被继承为 `chartDefinitions`（结构化元数据）+ LLM 提示词 + zod 契约三件套。渲染器统一为 GPT-Vis（非 G2Plot）。Sive（`https://sive.antv.antgroup.com/`）是外部应用，仓库内仅有链接（`README.md:18-19`），无源码。

### 2.1 图表推荐与"图表亲和性"知识（命题①类比）

两阶段 LLM 流水线（`src/ava.ts:394-407` `recommend()`）：

1. **adviseChartType**（`src/visualization/advisor.ts:121-137`）：LLM 只返回一个图表标识或 `none`。提示词由三部分构成（86-110 行）：
   - **判断方法**（90-98 行）：任务→图表的启发式规则，如"时间顺序用 line，可加总的多系列构成用 area，量纲不同用 dual-axes。无序排名用 bar 或 column，长标签优先 bar""比较组间中位数或离群点用 boxplot""有权重的流向用 sankey"……
   - **目录**（100-101 行）：`buildChartCatalog` 把 `chartDefinitions` 压成 `"type" name｜useCases｜dataRequirements` 行（15-26 行）。
   - **数据结构描述**（103-104 行）：`describeData` 先做一趟统计（distinctCount/nullCount/maxLength/数组嵌套，32-58 行），**不发原始数据**。
2. **generateVisualizationConfig**（`src/visualization/generator.ts:73-94`）：按选定图表的 zod schema 生成 JSON Schema 输入契约（32-42 行 `describeConfig`），LLM 产出 GPT-Vis config，`vizInputSchema.parse` 兜底校验。

**图表知识库的结构化形式**（`src/visualization/vis.ts:7-229` + `src/types.ts:294-310`）——28 种图表，每条含五个字段：

```ts
interface ChartTypeDefinition {
  type: string;              // 'pie'
  name: string;              // '饼图'
  features: string[];         // ['占比', '成分分析']          —— 业务场景
  useCases: string[];         // 显示组成部分占整体的比例
  dataRequirements: string[]; // 一个分类字段+一个数值字段；分类应构成一个整体 —— 数据特征
  limitations: string[];      // 类别过多（建议不超过 5 个）不适用 —— 反亲和（负面知识）
}
```

例：pie（`vis.ts:33-44`）的 limitations 明确"类别过多时（建议不超过 5 个）不适用"；dual-axes（62-68 行）"两个序列量级相近或含义无关时不适用，应使用 line 或 column"——**limitations 就是反亲和规则**。Agent 技能侧还有一份按"关系类型"组织的知识表 `skills/ava/references/chart-types.md`（按 Time series / Comparisons / Composition / Distributions / Associations / Flows / Progress 分组，每行给出 chart type + 字段绑定 + 标注用法，5-96 行），以及 `visualization.md:36-42` 的"分析任务 → 图表组"映射。

**结构层校验**：`src/contracts/visualize.ts:285-432` `vizInputSchema` 是 28 个图表 schema 的 discriminated union，每个图表的数据契约含语义校验（如 sankey 无环、graphData 的边必须引用存在节点 46-69 行、dual-axes 的 series 必须与 categories 对齐 274-283 行）。

**对 OpenUI 的含义**：命题①的"亲和性"在 AVA 中体现为**"数据形状/分析任务 ↔ 图表类型"的知识**，其结构化形式是"五字段元数据表 + 提示词规则 + zod 结构校验"三层。若 OpenUI 要做"图表组件亲和性"（比如饼图适合和什么并排、柱线合一），可直接复用这种"元数据 + limitations（负面知识）+ 契约校验"的形式。

### 2.2 spec 生成中 width/height/aspect 的处理（命题②）

结论：**生成侧完全不做尺寸，尺寸是渲染容器的职责**。

- 生成提示词明令："默认省略主题、样式和**尺寸**"（`src/visualization/generator.ts:53`）——LLM 产出的 GPT-Vis config 不含 width/height/aspect。
- 全 `src/` 目录 grep `width|height|aspect|resize` 仅命中 HTML 包装的容器 CSS（`src/visualization/html.ts:22-23`：`html, body, #container { width:100%; height:100% }`），图表随视口铺满。
- 独立图表 CLI（`ava viz`，`src/cli/commands/viz.ts:18-31`）只做 schema 校验 + HTML 包装，无尺寸参数。
- 技能文档自定义 HTML 示例中，尺寸写在外层 div：`<div id="chart" style="height:240px">`（`skills/ava/references/visualization.md:113`）——**高度是文档流/布局层属性，不是图表 spec 属性**。

### 2.3 报告/看板布局：blocks 体系 + 响应式 CSS（命题②重点）

AVA 的"看板"是 HTML 分析报告，由 `skills/ava/scripts/report/report.mjs` 从 `report.json` 规格生成（1187 行，布局全在这一个脚本里）：

**报告规格（数据结构）**（`skills/ava/references/worked-example.md:5-24`）：

- `sections[].blocks[]` 按数组顺序渲染，**每 block 恰一种内容**：`text`（段落）、`claim`（已验证事实）、`visual`（图表）、**`pair`（两个 visual 并排）**（13-18 行）。
- 顶层 `highlights` 引用 value facts 渲染**指标卡**（23 行）。
- 方法源可带 `companions`：主图自动配伴生摘要视图（如"净贡献 + 两期总量"），由 `visualSet` 自动排布（`worked-example.md:49`）。
- 布局指引（`visualization.md:72-74`，`worked-example.md`）：长时序**纵向堆叠**且窗口/粒度/端点对齐；**两个短的、可独立阅读的图用 pair 并排**；窄屏按数组顺序堆叠。

**渲染层布局 CSS**（`skills/ava/scripts/report/report.mjs:749-773`）：

| 规则 | 代码 | 语义 |
| --- | --- | --- |
| 单列文档流 | `main{width:min(924px,92vw)}`（751 行） | 报告默认单列响应式（`reports.md:90`："AVA HTML reports default to a responsive single column"） |
| 图表流式高度 | `.plot{height:clamp(285px,46vw,410px)}`（767 行） | **高度随视口宽度流动**（约 2.17:1 宽高比，带上下限）——半屏宽图表自然得到约半屏高 |
| pair 两列 | `@media(min-width:850px){.comparison.pair{grid-template-columns:repeat(2,minmax(0,1fr))}}`（766 行） | **≥850px 才并排两列**，窄屏单列堆叠（`.comparison` 默认 grid 单列，763 行） |
| pair 内固定高 | `.comparison .plot{height:290px}`（763 行） | 并排对比图统一高度对齐基线 |
| **pie 专用比例** | `.plot[data-chart=pie]{width:100%;height:auto;aspect-ratio:1.5;max-height:410px}`（765 行） | **按图表类型定制纵横比**，避免饼图继承矩形高度造成留白 |
| 指标卡 | `.highlights{grid-template-columns:repeat(auto-fit,minmax(min(100%,180px),1fr))}`（758 行） | auto-fit 自适应列数 |
| 打印分页 | `@media print{...break-inside:avoid}`（772 行） | 图/表不跨页断裂 |

**pair 的生成逻辑**（`report.mjs:740-746`）：`pair(items)` 输出 `<div class="comparison pair">`；`visualSet`（712-747 行）对"主图 + 伴生面板"也有配对规则：单伴生且主图有 caption 时主图与伴生并排（744-745 行），scenario 图与主图并排（742 行），表格型主图则伴生先 pair、主表后置（743 行）。

**渲染失败回退**（`report.mjs:776-798` `mount()`）：每个 chart div 后跟一个 fallback 表格兄弟节点；渲染异常或 canvas/svg 无尺寸时隐藏图、显示表——**"图表是数据的可选视图，表格是兜底"**。

### 2.4 数据密度自适应：过密自动降级（命题②的"业务自适应"）

`report.mjs` 在渲染前做**基数检查，超限直接不画图改画表**（640-653 行）：

```js
const groupLabelsDense = data.length > 18 || series.size > 6;      // 642
const maxBars = type === 'column' && spec.calendar && !group ? 120 : 24;  // 643
const tooDense = bars && (group && !spec.stack ? groupLabelsDense : barCount > maxBars);
if (bars && group && (tooDense || series.size > colors.length)) return asTable('Too many groups...');  // 645-649
if (missing || tooDense || series.size > colors.length) return asTable('Too many categories or series');  // 650-653
```

注释明说校准依据："Allow about **two pixels per column at phone widths**"（640-641 行）——**密度阈值按手机屏每列约 2px 反推**。伴生视图同理：pie 行数 >6 或标签长 >6 字符即降级表格，理由写进 review（`summary-views.mjs:32-44`）。饼图主图也有"数据构成整体、非负、去重、≥2 项"的强校验（`composition.mjs:4-48`）。

**对 OpenUI 的含义**："后到饼图与前面占半屏柱状图合一"这类问题，AVA 的答案是分层解决：**布局层（pair grid + 类型化 aspect-ratio）解决摆放，密度层（基数阈值降级）解决可读性，兜底层（每图带 fallback 表）解决失败**。它从不尝试让 LLM 输出尺寸。

### 2.5 多图合并/组合为复合组件的机制

1. **报告层 `pair` block**：规格级"两图并排"原语（`report.mjs:965-968` 渲染 `comparison pair` div）。
2. **方法层 `companions`**：方法默认映射自带伴生视图，自动与主图组合（`worked-example.md:49`、`report.mjs:712-747`）——**复合是"主图 + 语义关联的伴生"**，不是任意拼盘。
3. **图表层 `dual-axes`**：单图内 column+line 双轴合一（`contracts/visualize.ts:262-283`），series 逐条校验与 categories 对齐——**"柱+线合一"在数据契约层有显式类型**。
4. **跨图一致性**：`colorScope` 共享调色板、实体跨图颜色稳定（`worked-example.md:83`、`report.mjs:667-673` 注释"Do not recycle a color for a different group when a later panel has a new mix"）。

---

## 3. 对 OpenUI（thesysdev/openui）的可借鉴点

### 命题①：组件亲和性/反亲和性决定嵌套组合

1. **把组合约束做成组件目录的一等元数据**（a2ui `allowedParents`/`allowedChildren`）：OpenUI 若用扁平组件流（AI 逐个吐组件），无法靠 JSON Schema 表达嵌套合法性——应学 a2ui 在组件定义上加两个可选数组 + 运行时图校验 + 明确错误码（`UNALLOWED_PARENT`/`UNALLOWED_CHILD`）。对 ECharts 组件即可表达"Chart 只能进 Card/Grid 区""KPI 卡不进 Tabs"这类反亲和。
2. **双向声明 + 规范根**：`allowedParents:["Surface"]` 表"仅根级"；容器与子件互指（Menu/MenuItem 模式）；预留规范根名（a2ui 的 `Surface`）作为拓扑锚点（`a2ui_protocol.md:829-862`）。
3. **槽位显式类型化**：只有类型化为 child 引用的属性才参与嵌套校验（`react/README.md:155`）——OpenUI 的组件 props 需区分"结构引用"与"普通字符串"，否则亲和性校验会有漏网。
4. **亲和性约束作为生成搜索空间**（cascade router）：图 = 合法父子边；决策/LLM 打分剪枝（阈值 0.25）；向上闭合到根、向下保留最优合法子；结构地板保证总能出图（`router.py:426-823`）。流式场景下"组件未到齐就规划嵌套"可复用此图模型。
5. **图表亲和性知识五字段化**（AVA）：`features/useCases/dataRequirements/limitations` 作为组件目录的图表元数据，limitations 即反亲和负面知识（"饼图类别>5 不适用""dual-axes 量级相近不适用"），配合提示词规则与 zod 契约三层（`vis.ts:7-229`、`advisor.ts:86-110`、`visualize.ts:285-432`）。

### 命题②：业务与默认尺寸自适应布局（ECharts 类）

1. **尺寸职责三分法**（a2ui VegaChart）：**高度走协议（Agent/LLM 可设，带默认 290）、宽度走容器（ResizeObserver/100%）、复合图按数据自算**（facet 每类目 25-40px）（`vegaChart.ts:27,35,190-314,366-411`）。OpenUI 的 ECharts 组件建议：暴露 `height`（默认值）+ 可选 `aspectRatio`，宽度永不暴露；容器 ResizeObserver → `chart.resize()`。
2. **零尺寸兜底**：容器测得 0 宽（flex 内在尺寸等）时用 FALLBACK_WIDTH（400px）先渲染、测得后自动重渲染（`vegaChart.ts:35,545-587`）——避免流式插入瞬间的 0 尺图表。
3. **LLM/Agent 不产尺寸，布局层产尺寸**（AVA）：生成 config 明令省略尺寸（`generator.ts:53`），容器 CSS 决定：流式高度 `clamp(285px,46vw,410px)`、**按图表类型定制纵横比（pie aspect-ratio:1.5）**、并排 grid 仅宽屏（`report.mjs:751-773`）。对"后到饼图与半屏柱状图合一"：饼图应作为**独立组件类型携带自身 aspect-ratio**，进 pair grid 时自动取半宽半高，而非继承矩形高度产生留白。
4. **密度阈值降级**：图表组件在数据超基数（类目>18、系列>6、非日历柱>24 根）时降级为表格并给出理由（`report.mjs:640-653`、`summary-views.mjs:32-44`）——OpenUI 的图表组件可内置"数据→最佳展示形式"的自适应，避免留白与不可读两难。
5. **每图带 fallback**：图表渲染失败显示数据表（`report.mjs:776-798`）——流式 UI 中图表库加载失败不应留白块。
6. **复合的原语化**：`pair`（两图并排）+ `companions`（主图配语义伴生）+ `dual-axes`（单图柱线合一）三级复合（`worked-example.md:13-18,49`、`visualize.ts:262-283`）——OpenUI 可把"饼图与柱状图合一"做成布局原语（pair）或图表原语（组合图组件），而非让 LLM 手写 CSS。
7. **比例尺寸的结构条件化**：a2ui `Weight` 仅在直接父级为 Row/Column 时有效（`catalogs/basic/v1/catalog.json:1219-1223`）；foundation catalog 的 `overflow: wrap|stack|scroll`（`catalogs/foundation/v1/catalog.json:76`）——OpenUI 的尺寸/溢出属性应绑定到容器类型上声明。

---

## 4. 证据索引

### A2UI（根：`D:\MyCode\OpenSource\a2ui`）

| 主题 | 证据 |
| --- | --- |
| 流式消息类型/合并语义 | `specification/v1_0/docs/a2ui_protocol.md:24-31,227,784-793,920,1044-1050`；`typescript/core/web_core/src/processing/message-processor.ts:1522-1528,1731-1771` |
| 占位符/原地升级 | `typescript/core/web_core/src/resolution/node-resolver.ts:84-88,105-106`；`node-resolver.test.ts:588` |
| 组件增删模型 | `typescript/core/web_core/src/state/surface-components-model.ts:140-194` |
| 组合约束规范 | `specification/v1_0/docs/a2ui_protocol.md:817-865`；`specification/v1_0/json/catalog_definition.json:247-260`；`common_types.json:369`；`evolution_guide.md:34,51-53`；测试 `specification/v1_0/test/cases/composition_constraints.json`；实例 `conformance/test_data/catalogs/composition_catalog_v1_0.json` |
| 运行时校验实现 | `typescript/core/web_core/src/state/validation-helpers.ts:271-284,350,369-434`；`typescript/renderers/react/README.md:155`；性能优化 `typescript/core/web_core/CHANGELOG.md:109,138` |
| 决策图/级联路由 | `python/a2ui_agent_experimental/src/a2ui/experimental/decision/catalog_graph.py:80-82,86-140`；`decision/cascade/router.py:166,426-452,455-494,675,756-823` |
| 布局词汇 | `catalogs/basic/v1/catalog.json:8,202-272,1219-1223`（Row/Column/Weight/instructions）；`catalogs/foundation/v1/catalog.json:30,66,76`（spacing/overflow） |
| 流式 dashboard 示例 | `specification/proposals/express/examples/31_incremental-dashboard.a2ui:1-5` |
| VegaChart 尺寸策略 | `catalogs/vegachart/v1/catalog.json:9-26`；`typescript/catalogs/vegachart/src/components/vegaChart.ts:27,35,37-41,190-314,366-411,440-461,503-587,620-684`；`typescript/catalogs/vegachart/README.md:74-84` |

### AVA（根：`D:\MyCode\OpenSource\AVA`，@antv/ava v4.0.9）

| 主题 | 证据 |
| --- | --- |
| 图表知识库 | `src/visualization/vis.ts:7-229`（28 种图表五字段）；`src/types.ts:294-310`（ChartTypeDefinition） |
| 推荐 advisor | `src/visualization/advisor.ts:15-26,32-58,86-110,121-137`；`src/ava.ts:394-407`（recommend 流水线） |
| config 生成（无尺寸） | `src/visualization/generator.ts:32-42,44-68,73-94`（53 行"默认省略主题、样式和尺寸"） |
| 输入契约 | `src/contracts/visualize.ts:285-439`（chartSchemas/vizInputSchema）；`262-283`（dual-axes） |
| HTML 包装 | `src/visualization/html.ts:4-39`；CLI `src/cli/commands/viz.ts:18-31` |
| 报告规格/布局 | `skills/ava/references/worked-example.md:5-24,47-83`；`skills/ava/references/reports.md:88-96` |
| 布局 CSS（尺寸） | `skills/ava/scripts/report/report.mjs:749-773`（751/758/763/765-767/772 各行见正文表格） |
| pair/companions | `skills/ava/scripts/report/report.mjs:712-747,965-968`；`skills/ava/scripts/report/summary-views.mjs:3-46`；`skills/ava/scripts/report/composition.mjs:4-48` |
| 密度降级 | `skills/ava/scripts/report/report.mjs:640-653`；`summary-views.mjs:32-44` |
| 渲染失败回退 | `skills/ava/scripts/report/report.mjs:776-798` |
| 技能侧图表知识 | `skills/ava/references/chart-types.md:3-96`；`skills/ava/references/visualization.md:19-28,36-42,72-74,103-149`（113 行 height:240px 示例） |
| 旧 CKB 不在本地 | `package.json`（version 4.0.9）；仓库无 ckb/G2Plot 目录（grep 验证）；Sive 仅外链 `README.md:18-19` |
