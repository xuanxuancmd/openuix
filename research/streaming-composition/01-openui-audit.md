# OpenUI（thesysdev/openui）流式渲染与组件组合/尺寸现状审计

> 审计对象：本地仓库 `D:\MyCode\OpenSource\openui`（README 自述版本：packages/react-ui 0.20.3，spec 1.0/1.1）。
> 所有结论均基于实际读取的源码，每条附文件路径与行号。文中行号以审计时工作区文件为准。
> 说明：任务提到的 `spec/extend.md` 不存在；库扩展机制实际写在 `spec/prompt.md` §2.8（L172–L184）与 `packages/lang-core/src/extend.ts`。

## 0. 执行摘要（与两大命题的对应关系）

| 命题 | OpenUI 现状一句话 | 仓库内最强先例 |
| --- | --- | --- |
| ① 组件亲和性/反亲和性决定嵌套组合 | 亲和性 = Zod schema 里的**组件类型 union（白名单 slot）**；反亲和性（禁止嵌套、只许内嵌）只存在于 prompt 的 description/notes 文本，解析层不强制 | `packages/libraries/dashboard/src/lib/slots.ts` 的 CARD_CONTENT/CARD_CONTROLS/SECTION_ROWS 分槽白名单 + `library.extend({ slots })` 机制 |
| ② 按业务与组件默认尺寸自适应布局 | 语言层**零布局/尺寸语义**（无 width/span/col）；主库布局 = Stack flex + wrap，行内卡片 flex:1 均分；图表默认高 296px、饼图自撑方形（≤500px） | `packages/libraries/dashboard` 的 Row：Width 语义枚举（12 列 grid）+ `fillLines()` 不满行补列 + 内容推断行高 + 流式 sheen 占位 |

图表技术栈：全仓库代码**无 ECharts**（`grep echarts` 的 187 处命中全部是 `r`echarts 的子串；用 `[^r]echarts` 精确复核后，代码引用为 0——唯一真实的 ECharts 内容是本 team 另一份研究文档 `research/streaming-composition/04-adaptive-layout.md`）。`react-ui`/`react-components` 图表为自研 D3 SVG 图表（`packages/react-ui/package.json` L159–L161 依赖 `d3-scale/d3-selection/d3-shape`；迁移记录见 `packages/react-ui/CHANGELOG.md` L236 "Charts are now drawn with D3 instead of Recharts"）；`packages/libraries/dashboard` 用 `recharts@^3.8.0`（`packages/libraries/dashboard/package.json` L40）；`examples/design-systems/shadcn` 用 recharts 2。用户命题中的"ECharts 类图表"在 OpenUI 中对应这些图表组件，且其布局痛点（饼图自撑方形、固定默认高度、容器宽突变重绘）在 OpenUI 中同样存在。

---

## 1. OpenUI Lang 规范层现状

### 1.1 组件如何声明与嵌套

- 语言是行导向的语句序列：`name = Expression`，每行一条语句（`spec/language.md` L93–L107，完整文法 L150–L179）。组件调用 `TypeName(args)` 的实参按 **position** 映射到 prop（`spec/prompt.md` L131–L140："The key order of a component's `properties` in `$defs` is its positional order"）。
- 嵌套通过**引用**而非字面量树实现：`root = Card([header, chart])` 先声明结构，`header`/`chart` 后到（hoisting，`spec/overview.md` L126–L140）。"A name with no statement yet is unresolved. That means 'not yet', not 'error'"（`spec/overview.md` L140）。
- 入口：`root` 语句；否则第一个调用库根组件的 value 语句（`spec/language.md` §2.2 L202–L216）。`openuiLibrary` 的 root 是 `Stack`（`packages/react-ui/src/genui-lib/openuiLibrary.tsx` L282），chat 库是 `Card`，dashboard 库是 `Dashboard`（`packages/libraries/dashboard/src/lib/library.tsx` L25）。

### 1.2 语言层是否有布局/尺寸语义

**没有。** `spec/language.md` 的文法（L150–L179）与保留名表（L53–L63）中没有任何 width/span/col/columns 类属性；语言只有值、表达式、组件调用、Query/Mutation/Action、`$state`、`@函数`。布局语义完全由**组件库的 props**（如 Stack 的 `direction/gap/wrap`）表达——语言层不认识它们。也就是说：布局能力是"组件约定的 props"，不是语言内建语义。仓库内组件库提供的布局 props 词汇：

| 库 | 布局容器 | 尺寸/跨度 props | 出处 |
| --- | --- | --- | --- |
| react-ui genui-lib（主库） | Stack、Card、Tabs、Accordion、Steps、Carousel、Separator、Modal | Stack: direction/gap/align/justify/**wrap**；Card: 同 Stack flex 参数；**无宽度 props** | `packages/react-ui/src/genui-lib/Stack/schema.ts` L3–L16；`Stack/index.tsx` L35–L57；`Card/index.tsx` L36–L59 |
| react-ui chat 库 | 仅 Card（"Layout (no Stack)"） | 无（"children stack vertically automatically. No layout params are needed on Card."） | `packages/react-ui/src/genui-lib/openuiChatLibrary.tsx` L55、L388–L389（root: "Card"）；`genui-lib/prompt-options/index.ts` L379–L380 |
| libraries/dashboard | Dashboard>Section>Row>Card 四层 | Card.width: `"quarter"|"third"|"half"|"two-thirds"|"three-quarters"|"full"`（12 列 grid，默认 half）；Row.height: 240..640 阶梯 | `packages/libraries/dashboard/src/shared/schema.ts` L3–L9；`src/lib/structure/Card/schema.ts` L5–L11；`src/lib/structure/Row/schema.ts` L4–L16 |
| libraries/intelligent-ui | Col/Row/Box/Grid/Card/Carousel/Popover/Divider/Spacer | Grid: columns 1–12（默认 2）+ minChildWidth(px) 响应式降列；Chart: height(px) | `packages/libraries/intelligent-ui/src/lib/Grid/schema.ts` L4–L9；`Grid/index.tsx` L9–L19；`lib/Chart/schema.ts` L15–L23 |

### 1.3 流式 token 到达后解析器如何增量构建 UI 树

规范（`spec/language.md` §4，L328–L340）与实现（`packages/lang-core/src/parser/parser.ts` `createStreamParser` L555–L746）：

1. **语句完成判定**：语句的结束换行到达且不能被续行规则（L95–L107：未闭合括号、未闭合字符串、跨行三元）延长时完成；完成的语句**只解析一次、永不改变**（L330；实现 `parser.ts` L594–L652 `scanNewCompleted` 用 `completedEnd` 水位线 + `completedStmtMap` 缓存）。
2. **pending 尾部**：每个 chunk 到达后，对最后一条未完成语句做隐式闭合（自动补引号/括号）再解析（L331；实现 `parser.ts` L674–L699）。`root = Card([header` 已能渲染一个空 Card（`spec/overview.md` L152–L154）。
3. **pending 不覆盖 completed**：需要隐式闭合的 pending 语句不替换同名 completed 语句（L332；`parser.ts` L694 `if (completedStmtMap.has(s.id) && wasIncomplete) continue`）。
4. **前缀失效重建**：若预处理后的文本不再以已完成前缀开头（如 fence 开启符到达），清空缓存全量重扫（L333；`parser.ts` L584–L592 `refreshCleaned`）。
5. **无占位符**：unresolved 引用作为数组元素时**被剔除**，不显示 skeleton 或空洞（L334；`spec/overview.md` L140 "the `Stack` shows one metric until `closedCount` arrives"——展示的是"少一个"，不是"留个坑"）。
6. **交互特性等待**：Query/Mutation 在流式中不执行（L335；`packages/react-lang/src/hooks/useOpenUIState.ts` L92 `blocked = isStreaming || ...`，L218–L232）。
7. **流结束信号**由宿主给出（React 中 `isStreaming` 变 false），隐式闭合的 pending 变为 completed（L336）。
8. **流式等于批解析**：流结束时的结果必须等于一次全量 parse（L338）。

React 侧每 chunk 的更新链：`useOpenUIState` 以 `useMemo` 调 `sp.set(bundle.program, !isStreaming)`（`packages/react-lang/src/hooks/useOpenUIState.ts` L124–L141）→ `buildResult` 重建整棵 `ElementNode` 树（`packages/lang-core/src/parser/parser.ts` L302–L400）→ `evaluateRoot` 求值（`useOpenUIState.ts` L457–L477）→ `Renderer` 重渲染。

### 1.4 已渲染组件在新兄弟节点到达时是否 reflow

**会，但 reflow 是 CSS 层的自然结果，OpenUI 没有布局协调器。**证据链：

- `RenderNode` 用 `React.memo` + `rendersSame` 深比较 memo（`packages/react-lang/src/Renderer.tsx` L222–L236，比较函数 L174–L215）：新 chunk 未改变的组件节点**跳过 React 重渲染**（注释 L218–L221："an element a chunk leaves unchanged renders the same, so it skips rendering"）。
- 但父容器（如 Stack/Card）的 `children` 数组变化 → 父组件重渲染 → 浏览器按 flex 规则重排 DOM；已渲染图表通过 `ResizeObserver` 感知容器尺寸变化并重绘（`packages/react-ui/src/components/Charts/hooks/core/useContainerSize.ts` L13–L39：ResizeObserver + clientWidth 种子）。
- 典型场景（用户命题"后到饼图与前面柱状图合一"）：`root = Stack([barCard, pieCard], "row", ..., true)` 流式到达时，`barCard` 引用先解析 → 单独占满行宽；`pieCard` 语句后到 → Stack 的 children 数组从 1 个变 2 个 → `Card` 组件的 `flex: 1; min-width: 0`（`packages/react-ui/src/genui-lib/Card/index.tsx` L46–L47）让两张卡**均分**为 50/50，柱状图重绘变窄。**没有任何机制阻止这种"先满宽后挤半宽"的跳动，也没有占位预留**（规范明确反对占位，见上）。
- spec 唯一允许的"节奏"控制是软性的："MAY pace the visual reveal of streamed content, as long as parsing follows section 4"（`spec/language.md` L579）。

### 1.5 增量编辑（edit merge）

编辑面（canvas/dashboard/artifact）模式：模型只回传变化的语句，宿主在 patch 流完后按名字合并（`spec/language.md` §7 L468–L479；实现 `packages/lang-core/src/parser/merge.ts` `mergeStatements` L91–L133：同名替换、`name = null` 删除、`gcUnreachable` L42–L83 从 root 做 BFS 回收不可达语句）。**给 root 增加新兄弟（如把饼图加进某行）需要重发 root 语句**——这是流式"后到组件"的另一条路径：整树 children 数组变化同样触发全行 reflow。

---

## 2. 渲染器与核心（packages/lang-core、react-lang、react-headless）

### 2.1 增量渲染管线

- **lang-core**（框架无关）：parser（lexer/expressions/statements/materialize/validation）+ streaming parser + runtime evaluator + queryManager + prompt 生成。解析产物 `ParseResult = { root: ElementNode, rootExpression?, meta, stateDeclarations, queryStatements, mutationStatements }`（`packages/lang-core/src/parser/types.ts`）。
- **react-lang**：`Renderer`（`packages/react-lang/src/Renderer.tsx`）→ `useOpenUIState`（`hooks/useOpenUIState.ts`）→ 流式 parser → `evaluateRoot` → `RenderNode` 递归（`renderDeep` L149–L167）。挂载/更新/替换策略：
  - **挂载**：root ElementNode 每次 parse 都是新建对象，但 `rendersSame` 结构比较让等价节点复用（memo 命中）→ React 元素不重挂载（DOM 节点保序保身份）。
  - **更新**：`statementId`/`componentId` 稳定标识（`packages/lang-core/src/parser/parser.ts` L313–L328 为每个组件调用打 componentId），error boundary 挂 `componentName`。
  - **替换/容错**：`ElementErrorBoundary` 组件渲染抛错时**保留上一次成功渲染**（"show last good state"，L92–L141），对应 spec `render-error` 恢复策略（`spec/language.md` L507）。
- **渲染层是否参与布局决策：否。** `Renderer.tsx` 只做 `renderDeep` 递归 + memo；没有任何布局计算、测量、调度。布局 100% 由组件自身 CSS（flex/grid）+ `ResizeObserver` 完成。查询加载时 `DefaultRendererContent` 只是加 dimmed/spinner 遮罩（L416–L427）。

### 2.2 react-headless

纯聊天状态层：Zustand store（threads/messages/streaming）+ SSE/SDK 适配器 + 消息格式转换（`packages/react-headless/README.md` L32–L40；文件地图见该包 `AGENTS.md`）。**与布局无关**，不参与组件组合或尺寸决策——审计确认其对两大命题无直接影响，仅提供 `isStreaming` 信号链路。

---

## 3. 内置组件库现状（命题二主战场）

### 3.1 react-ui genui-lib（`openuiLibrary` / `openuiChatLibrary`）

- 库定义：`packages/react-ui/src/genui-lib/openuiLibrary.tsx` L281–L380（root: "Stack"，约 80 个组件，10 个 componentGroups）。chat 库 `openuiChatLibrary.tsx` L388–L389 是单列变体（root: "Card"；"Every response is a single Card(children)"，`genui-lib/prompt-options/index.ts` L379–L380）。
- **布局容器与语义**：
  - `Stack`：flex 容器，direction row/column（默认 column）、gap 枚举（none..2xl，默认 m）、align、justify、wrap（`Stack/schema.ts` L3–L16；`Stack/index.tsx` L35–L57）。**无宽度/flex-basis/span**。
  - `Card`：`flex: 1; min-width: 0`，全宽，"Cards flex to share space in row/wrap layouts"（`Card/index.tsx` L40–L54）——**行内多卡 = 均分**，无法表达 2/3+1/3。
  - "网格"的官方姿势是 prompt 文本：Layout 组 notes "For grid-like layouts, use Stack with direction 'row' and wrap set to true"（`openuiLibrary.tsx` L114）+ additionalRules L113；卡片块（ContextCardBlock 等）自带 `layout: "grid"|"carousel"` + `responsive`（`ContextCardBlock/schema.ts` L27–L33），grid 实现是 **flex wrap + 卡片 min-width 196px**（`components/ContextCardBlock/contextCardBlock.scss` L4–L9）。
- **图表（D3 自研）**：
  - 2D 图（BarChart/LineChart/AreaChart/HorizontalBarChart/RadarChart）有可选 `height: number`（px）（`Charts/BarChartCondensed.ts` L10–L17、`LineChartCondensed.ts` L10–L17）。
  - **默认高度 296px**（`components/Charts/utils/constants.ts` L18 `DEFAULT_CHART_HEIGHT = 296`；`useChartDimensions.ts` L103–L108 无 height 且容器无高时用它）。宽度恒等于容器宽（`useContainerSize.ts` ResizeObserver）。
  - 1D 图（**PieChart**/RadialChart/SingleStackedBarChart）**没有 height prop**（`Charts/PieChart.ts` L10–L15）；尺寸自撑：`chartSize = clamp(min 150, max 500, min(containerWidth, containerHeight||300))` → 方形（`components/Charts/hooks/polar/useCategoricalChartOrchestrator.ts` L86–L96；max/min 默认值在 `components/Charts/PieChart/PieChart.tsx` L61–L62）。**放进无固定高的容器时饼图 ≈300px 方块，右半留白/下方留白由此产生**。
  - 查询加载期 PieChart 显示 200px skeleton（`Charts/PieChart.ts` L57–L62 + `components/Skeleton/Skeleton.tsx` L44–L86）——这是**数据加载占位**，不是流式语句占位。
  - BarChart 有 condensed（fit，挤入容器宽）与 scroll 两种模式（`components/Charts/BarChart/BarChart.tsx` L79 `mode = condensed ? "fit" : "scroll"`），genui-lib 全部用 condensed。

### 3.2 packages/libraries/dashboard —— 仓库内"尺寸自适应"最完整的先例

这是对命题二最有价值的参照物，机制值得逐条对标：

1. **语义宽度枚举 + 12 列 grid**：`Width = "quarter"|"third"|"half"|"two-thirds"|"three-quarters"|"full"`（`src/shared/schema.ts` L3–L9），SPAN 映射 3/4/6/8/9/12 列（`src/components/structure/Row/Row.tsx` L54–L61）。Card 声明宽度（`src/lib/structure/Card/schema.ts` L5–L11，description L8–L13 明说 `Default width "half"`），Row 负责排版。
2. **fillLines() 防留白算法**：一行卡片宽度加不满 12 列时，把剩余列数尽量均摊给该行各卡（余数给最后几张），"Rows that add up are untouched"（`Row.tsx` L63–L95）——**直接命中"避免大量留白"命题**。
3. **响应式孤儿处理**：窄屏（<1100px quarter/third/half 降级、<720px quarter 降级）时，会独占一行的"半卡"自动变全宽（`orphans()` L97–L118）。
4. **行高按内容推断**：Row 无显式 height 时，`cardHeight()` 按卡内组件类型选高度：GeoMap/Flow 560、PointMap/Cohorts 480、Stat/KeyValues/SegmentedBar 320、默认 400；Table 按**实际行数**计算（`tableHeight()` 用实测 chrome 103px/行 36px/分组 49px 等常量，`src/lib/structure/Row/index.tsx` L18–L85）。Table/KeyValues/Donut 标记 `fit`（内容自撑高）（L26、L88–L91、`Row.tsx` L23）。**这是"根据组件默认尺寸自适应"的现成实现**。
5. **prompt 教学完整**：Row 的 description 把高度推断规则直接写给模型（"Leave height out, always for a Row with a Table: the row picks one from its content, 400 for charts, 560 for GeoMap..."，`src/lib/structure/Row/index.tsx` L13–L15）；Structure 组 notes 定义 Width 类型（`src/lib/prompt-options/index.ts` L38）；示例演示 `Card("Revenue", [TimeSeries...], "two-thirds")` + `Card("Revenue by channel", [Donut...], "third")` 同行（`src/lib/prompt-options/examples.ts` L13）——**就是"柱状图 2/3 + 饼图 1/3 合一"的官方示范**。
6. **流式占位（sheen）**：Card 组件接收 `streaming` prop，正在写的卡（DOM 里最后一张，MutationObserver 判定）或内容未到的卡显示 loading shimmer，**保留网格槽位**（`src/components/structure/Card/Card.tsx` L20–L72，`useBeingWritten` L79–L95）。这是对 spec "No placeholders" 的库层补丁。
7. 层级固定四层：Dashboard > (FilterBar, Section) > (Kpis, Row) > Card > 23 种内容组件白名单（`src/lib/slots.ts` L10–L40；prompt 规则 `promptOptions.ts` L18）。

### 3.3 packages/libraries/intelligent-ui

- `Grid`：等宽列 1–12（默认 2），`minChildWidth`(px) 窄屏降列（`src/lib/Grid/schema.ts` L4–L9，index.tsx L12–L13 描述）。子项无 span，仍均分。
- `Chart`：单组件 + `type` 参数（bar/line/area/pie/donut/scatter）+ 可选 `height`；**description 明确记录饼图问题**："height sets the plot height in px; **pie and donut ignore it and size themselves**"（`src/lib/Chart/index.tsx` L75）；代码注释 L85–L87 更直接："No height: PieChart gives it to the box but not the pie, so a short one lets the pie spill over the content below."——**仓库自己承认饼图不自适应容器高度**。
- 布局组：Col/Row/Box/Grid/Card/Carousel/Popover/Divider/Spacer（`src/lib/library.ts` L5–L13）。

### 3.4 react-ui / react-components 中的图表底层

- 两包共享同构的 D3 图表实现（`packages/react-components/src/components/Charts/index.ts` 与 `packages/react-ui/src/components/Charts/index.ts` 导出同一套组件名）。responsive 机制统一为：容器 ResizeObserver 测宽、无 height 时 296px 默认高、fit/scroll 两种 x 轴模式。**无 ECharts**（全仓库 grep 0 命中；recharts 出现在 dashboard 库、shadcn 示例、channels 服务端光栅化）。

---

## 4. Prompt 生成现状（模型能看到什么、看不到什么）

### 4.1 生成机制

`generateSystemPrompt({ library, promptOptions })`（`packages/lang-core/src/parser/prompt.ts` L766–L782）→ `generatePrompt` L621–L728 组装顺序：preamble → Syntax Rules → **Component Signatures（含 componentGroups + notes）** → Built-in Functions → Query/Mutation → Action → Interactive Filters/Forms → Data Workflow → Tools → **Hoisting & Streaming** → Examples → Edit Mode → Inline Mode → Important Rules → additionalRules（L635–L727）。

### 4.2 嵌套约束如何传达（命题一的 prompt 现状）

- **签名行**：每组件一行 `Name(prop: type, ...) — description`，一行内必须写完（`spec/prompt.md` §5 L259–L277）。slot 类型由 Zod 组件 ref 序列化为**组件名 union**（`packages/lang-core/src/signature.ts` `resolveBaseType` L154–L215：union join L160–L165，数组 L167–L176）。模型由此读到如 `content: (Stat | TimeSeries | Bars | Donut | ...)[]`——这就是**机器可读的亲和性白名单**（也是校验依据：`spec/prompt.md` L133–L137 组件 prop = `$ref`/union）。
- **description 与组 notes 是反亲和性的唯一载体**（纯文本，解析层不强制）：例如 "NEVER nest Form inside Form"（`openuiLibrary.tsx` L217）、"Text/BoldText/... 是 inline building blocks used INSIDE card items — do not place them directly in the root Card"（`genui-lib/prompt-options/index.ts` L122、L398）、"Every chart, map, Table... goes inside a Card's content, never straight into a Row or a Section"（dashboard `promptOptions.ts` L18）。
- Syntax Rules 第 5 条还教了可达性反模式："EVERY variable (except root) MUST be referenced... Unreferenced variables are silently dropped"（`prompt.ts` L134）。

### 4.3 尺寸/布局如何传达（命题二的 prompt 现状）

- **主库几乎不传达**：Stack/Card 的 description 只讲 flex 语义（`Stack/index.tsx` L38–L39、`Card/index.tsx` L40）；图表 description 不含默认高/饼图方形等信息；模型看不到 296px、min-width 196px、`containerHeight||300` 这些事实。
- 唯一的布局 guidance 是组 notes/additionalRules 文本（`openuiLibrary.tsx` L113–L121、`prompt-options/index.ts` L113）。
- **dashboard 库是正面例外**：Row description 内嵌高度推断规则（见 §3.2.5），Structure notes 定义 Width 语义（`prompt-options/index.ts` L38），示例教 two-thirds+third 组合。
- **流式顺序教学**：streamingRules 要求 root 先行（"`root = Stack(...)` — UI shell appears immediately"，`prompt.ts` L358）与推荐语句顺序（结构 → 状态 → Query → 组件 → 数据，L366–L371）。

### 4.4 模型看不到的东西（清单）

1. 组件渲染后的实际默认尺寸（296px 图高、饼图 ≤500px 方形、卡 min-width 196px、Card flex:1 均分规则）；
2. 响应式断点（dashboard 的 1100/720、intelligent-ui 的 minChildWidth 降列）；
3. 容器可用宽度与"当前已占宽度"——语言无反馈回路，模型不知道自己上一张卡把行占满了；
4. 库校验后的运行时剔除结果（错误要等流结束才回报，`spec/language.md` L511 "no-root and enum checks wait for the stream to end"）。

---

## 5. 模板与示例中的实际惯例

- `templates/templates.json`：仅 openui-cloud / openui-self-hosted 两个脚手架模板（L2–L47），无布局相关模板。
- `benchmarks/samples/dashboard.oui`（模型输出基线样本）：`kpiRow = Stack([kpi1..kpi4], "row", "m", "stretch", "start", true)`（wrap）放 4 张 KPI 卡；`chartsRow1 = Stack([mauCard, acquisitionCard], "row", "l", "stretch", "start", true)` 把 **BarChart 卡与 PieChart 卡并排**（L21–L29）——两张卡 flex:1 均分 50/50，是"柱状图+饼图合一"的当前默认形态（无宽度控制）。
- `examples/cookbooks/conversational-analytics`：用 `@openuidev/intelligent-ui-library`（`src/library.ts` L2），即 Grid(minChildWidth)/Chart(height) 那套尺寸词汇。
- `examples/design-systems/shadcn`：recharts 2 + shadcn chart 组件（`src/lib/shadcn-genui/components/charts.tsx`），示范"设计系统映射"而非尺寸策略。
- `docs/content/docs/openui-lang/defining-components.mdx` L222 复述 "use Stack with direction 'row' and wrap=true"——文档与库 notes 一致。

---

## 6. 与两大命题直接相关的差距清单（Gaps）

> 每条 gap 标注命题归属（①亲和性 / ②尺寸自适应）、现状证据、以及缺口描述。

### 命题①：组件亲和性/反亲和性决定嵌套组合

**G1（①）反亲和性无机器可读表达。**
现状：亲和性 = Zod union slot（校验强制，`spec/prompt.md` L133–L137；`lang-core/src/parser/validation.ts` type-mismatch 剔除）；反亲和性（"不许嵌""只许在 X 内"）只存在于 description/notes 文本（`openuiLibrary.tsx` L217、`genui-lib/prompt-options/index.ts` L122）。缺口：没有类似 `slotConstraints: { forbidden: [...], onlyIn: [...] }` 的声明层，解析器无法在流式阶段提前剔除"内联块直接放 root"这类违规，只能靠模型自觉；也没有任何库暴露"亲和度权重"（哪些组件常与哪些共现）。

**G2（①）大 union 签名平铺无分组语义。**
现状：dashboard CARD_CONTENT 23 个组件的 union 打印为一长串（`slots.ts` L10–L34；`signature.ts` L160–L165 直接 `names.join(" | ")`）。缺口：模型看到的是无序平铺，没有"主内容 vs 罕见内容"的层级，也没有 slot 描述（为何这些组件可以放这）；tokens 也在膨胀（OpenUI 主打省 token，但大 union 是逆向因素）。

**G3（①）层级结构靠 prompt 文本而非 schema。**
现状：dashboard 的 Dashboard>Section>Row>Card 四层是 additionalRules 一句话（`promptOptions.ts` L18）+ slots 白名单合围出来的；语言层/schema 层没有"深度/父子路径"约束。缺口：没有结构 schema（如 JSON-LD 式的 containment path），导致（a）模型偶尔越层（直接把图表放进 Section）只能靠运行时校验兜底，（b）无法做"组合合法性"静态分析或 lint。

**G4（①）渲染层不参与组合决策。**
现状：`Renderer.tsx` 纯递归渲染（L149–L167），无布局钩子。缺口：没有"组合建议器/校验器"的渲染期 hook（例如宿主无法在渲染时对"Modal 里放全宽 Table"这类语义冲突做干预），组件间的互斥只能写进 prompt。

### 命题②：按业务与组件默认尺寸自适应布局（重点图表类）

**G5（②）主库无宽度语义，行内组件只能均分。**
现状：Stack/Card 无 width/span（§1.2、§3.1）；`Card` flex:1 均分（`Card/index.tsx` L46）。"半屏柱状图 + 1/3 饼图 + 2/3 表格"这类业务需求无法表达；dashboard 库已有 Width 枚举 + fillLines（§3.2.1–3.2.2）但**未回移到 genui-lib**，两套词汇并存且不互通。

**G6（②）组件默认尺寸是渲染层私有知识，模型与语言层都看不到。**
现状：296px 默认高（`constants.ts` L18）、饼图 300px 方形自撑（`useCategoricalChartOrchestrator.ts` L86–L96）、卡 min-width 196px（`contextCardBlock.scss` L9）都埋在实现里；prompt 只有 dashboard Row 一个例外把高度规则写给模型（`Row/index.tsx` L13–L15）。缺口：没有"组件尺寸元数据"（默认高/宽、最小尺寸、理想宽高比）进入 LibrarySpec（`spec/prompt.md` §2 的字段表 L22–L31 无尺寸字段），模型无法据此决定"这行还放得下吗"。

**G7（②）"后到组件"无占位、无再平衡。**
现状：spec 明文 "No placeholders"（`spec/language.md` L334），unresolved 引用直接剔除；后到兄弟触发 CSS reflow + 图表 ResizeObserver 重绘（§1.4）；先到的柱状图会先满宽、后被挤半宽（视觉跳动）。dashboard 库用 streaming sheen 自己补了占位（`Card.tsx` L35–L41、L51），genui-lib 没有（只有 query-loading skeleton，`Charts/PieChart.ts` L57–L62）。缺口：没有跨组件的"流式布局协调器"（如：容器检测 children 数量变化时先按预期数量预留 grid 轨道，或对后到元素做入场动画补偿），也没有把 root 的 children 数组长度（模型已声明 `[barCard, pieCard]`）利用为槽位数——**这是语言层已有的信息但渲染层弃用了**。

**G8（②）图表尺寸语义碎片化。**
现状：2D 图 height(px) 可选（`BarChartCondensed.ts` L16）、1D 图无 height 且自撑方形（`PieChart.ts` L10–L15 + orchestrator clamp）；intelligent-ui Chart 声明 "pie and donut ignore height"（`Chart/index.tsx` L75，注释 L85–L87 承认溢出问题）；dashboard 则把高度约束在 Row 层（240..640 阶梯）。缺口：没有统一的尺寸契约（组件理想宽高比/最小可用宽度），不同库不同语义，业务侧（如"ECharts 类图表"接入）没有可遵循的适配协议。

**G9（②）无业务密度→布局的映射语言。**
现状：布局决策完全在模型（prompt 文本教学），库方无法表达"数据列数多时用全宽表""两个相关指标并排"这类策略；唯一先例是 dashboard 的 pageOrderNote（"a lead Section with one Kpis strip... then detail"，`prompt-options/index.ts` L30）与 Row 高度推断（内容类型 → 高度）。缺口：没有"业务语义 → 布局模板"的声明式映射（如规则引擎/布局意图层），模型每代一次都要重新发明布局。

**G10（②·跨命题）流式与编辑模式下的布局稳定性无保障。**
现状：edit merge 按语句替换（`merge.ts` L91–L133），root 替换即整树 reflow；流式中 pending 不覆盖 completed（`parser.ts` L694）保证了内容稳定，但**布局稳定性无任何保证**（flex 重排 + ResizeObserver 重绘每次都可能跳动）。缺口：没有"布局事务"概念（如：流式期间锁定已渲染元素的占位矩形，结束后再统一重排一次）。

---

## 7. 附：关键文件索引（速查）

| 主题 | 文件:行 |
| --- | --- |
| 语言文法与流式规则 | `spec/language.md` L150–L179（文法）、L328–L340（流式 7 规则）、L334（No placeholders） |
| LibrarySpec 字段（无尺寸字段） | `spec/prompt.md` L22–L31、L133–L140（位置序）、L162–L164（不管渲染） |
| 流式解析器 | `packages/lang-core/src/parser/parser.ts` L555–L746 |
| 编辑合并 | `packages/lang-core/src/parser/merge.ts` L91–L133 |
| Prompt 生成 | `packages/lang-core/src/parser/prompt.ts` L621–L728 |
| 签名/union 序列化 | `packages/lang-core/src/signature.ts` L145–L215 |
| React 渲染器（memo/reflow） | `packages/react-lang/src/Renderer.tsx` L149–L236 |
| 状态/解析驱动 | `packages/react-lang/src/hooks/useOpenUIState.ts` L91–L141、L457–L477 |
| 主库布局组件 | `packages/react-ui/src/genui-lib/Stack/index.tsx` L35–L57；`Card/index.tsx` L36–L59 |
| 图表默认尺寸 | `packages/react-ui/src/components/Charts/utils/constants.ts` L18；`hooks/polar/useCategoricalChartOrchestrator.ts` L86–L96；`hooks/core/useContainerSize.ts` L13–L39 |
| 饼图无 height + skeleton | `packages/react-ui/src/genui-lib/Charts/PieChart.ts` L10–L15、L57–L62 |
| dashboard Row（宽度/补列/行高推断） | `packages/libraries/dashboard/src/components/structure/Row/Row.tsx` L54–L118；`src/lib/structure/Row/index.tsx` L13–L106 |
| dashboard 流式 sheen | `packages/libraries/dashboard/src/components/structure/Card/Card.tsx` L20–L95 |
| dashboard prompt 教学 | `packages/libraries/dashboard/src/lib/prompt-options/index.ts` L33–L51；`examples.ts` L13 |
| intelligent-ui Grid/Chart | `packages/libraries/intelligent-ui/src/lib/Grid/index.tsx` L9–L19；`lib/Chart/index.tsx` L75–L136 |
| 模型输出基线（柱+饼并排） | `benchmarks/samples/dashboard.oui` L21–L29 |
