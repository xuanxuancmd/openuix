# 业界调研（一）：生成式 UI 流式渲染中的组件组合约束 / 亲和性参考

> 任务：t3 · 日期：2026-12-27 · 作者：web-researcher-genui
>
> **核心问题**：LLM 流式生成 UI 时，业界是否有人显式建模"组件亲和性/反亲和性"（哪些组件可以嵌套组合）？用什么形式（schema/类型约束、prompt 规则、运行时校验、编译期 lint、设计系统规则）？
>
> **证据分级约定**：本文严格区分三级证据——
> - 🟢 **直接先例**：显式建模"组件 A 能否嵌套在组件 B 内"这类组合关系，且有规范/源码可查；
> - 🟡 **相近机制**：不直接建模亲和性，但用其他手段约束或规避组合错误（名称白名单、整体沙箱、错误剪枝等）；
> - ⚪ **背景参考**：提供方向性佐证的实践或论文。
>
> 所有结论均附 URL；OpenUI 相关结论另附本地仓库源码验证（工作目录即 thesysdev/openui 检出）。

---

## 一、TL;DR：正面回答

1. **业界存在直接先例，且就在 agentic UI 协议层**：Google 开源的 **A2UI v1.0 协议**（2026-06 发布规范，`allowedParents`/`allowedChildren` 约束于 2026-08 合入）在组件 catalog 的 JSON Schema 中显式声明每个组件类型允许的父/子组件集合，并由渲染器在运行时逐边校验，Agent 侧（Python validator）同步预校验。这是目前找到的**唯一一个协议级、显式的组件亲和/反亲和机制** 🟢。
2. **类型系统承载嵌套白名单**：Thesys **OpenUI Lang**（即本仓库）用 Zod 的 `.ref` / `z.union` 在 prop 类型上表达"这个槽位只允许哪些子组件"，由自动生成的系统 prompt（签名打印为 `items: Item[]`、`content: (TextBlock | CalloutBlock)[]`）与流式解析器校验共同执行——**亲和性以类型约束的形式存在**，而非独立的 affinity 字段 🟢。
3. **主流商业方案大多"不建模嵌套"**：assistant-ui 的 `present` 工具 schema 是 `_type` 枚举 + 通用 `children` 递归（任何组件都能有 children），allowlist 只约束组件名、不约束嵌套结构；Vercel AI SDK 的 tool→组件绑定干脆不让模型自由组合；OpenAI Intelligent UI 用低层原语（`box`/`text`）+ 全量 JSX 自由组合。**"允许一切嵌套 + 名称白名单 + props 校验"是当前业界默认路线** 🟡。
4. **设计系统侧正在为 LLM 补课**：shadcn/ui 于 2026-04 在官方文档中为每个组件新增 **Composition 结构树**（明说"帮助你和你的 agents 构建正确 UI、避免无效嵌套"），并发布官方 skill 规则（如 "Items always inside their Group component" 映射表）；社区出现机器可读的设计系统规范（DSS，`allowedContexts`/`antiPatterns`）🟢/🟡。
5. **运行时校验 + 回报纠错回路是标配**：OpenUI（`onError` 结构化错误码 + Gateway 流内修复 + Autofix API）、A2UI（渲染器校验 + `error` 消息回报 + Android 渲染器"AI 幻觉拦截"）、assistant-ui spec mode（"streams a flat spec … gets validation issues back to fix"）都实现了**校验失败 → 结构化反馈 → 模型自纠**的闭环 🟢。
6. **没有人做的事**（差距，详见第十一节）：没有"加权/语义亲和"（如"饼图与柱状图可互换"）、没有跨槽位的横向反亲和规则、没有"后到组件合并进已有布局"的通用机制（属命题二）、A2UI 式约束在各端渲染器的实现完备性参差（有真实 bug）。

---

## 二、判定标准：什么算"显式建模组件亲和性/反亲和性"

为避免夸大，本文采用如下判定：满足任一条即算"显式建模"：

- **F1 Schema/类型约束**：组件定义中存在可被机器读取的字段或类型，表达"本组件的槽位/父位允许哪些组件类型"（白名单或黑名单）；
- **F2 Prompt 规则**：面向模型的指令中存在成文的组合规则（哪类组件必须/禁止嵌套在哪类组件内）；
- **F3 运行时校验**：渲染/解析时对嵌套关系做校验，且结果可反馈给模型或开发者；
- **F4 编译期/构建期 lint**：在开发或 CI 阶段检查组件组合是否合法；
- **F5 设计系统规则**：设计系统文档/规范以结构化形式给出组件兼容关系（含机器可读格式）。

**不算**显式建模的相近机制（本文记 🟡）：
- 仅做"组件名 allowlist"（不约束谁嵌套谁）；
- 用沙箱把"整个 UI"作为一个资源交付（组合问题被推给服务端应用）；
- 仅在组件 description 里写一句自然语言提示（无结构、无校验）。

---

## 三、直接先例：A2UI v1.0 的 `allowedParents` / `allowedChildren` 🟢

**这是本次调研最重要的发现：一个 agentic UI 流式协议把组件亲和性/反亲和性作为 catalog 的一等公民。**

### 3.1 协议规范原文

A2UI（Agent-to-UI，Google 开源，2025-12 公开，v1.0 规范创建于 2026-06-08、最近更新 2026-12-15）的 v1.0 协议规范中有专节 "Composition validation rules"：

> "To validate component nesting hierarchies, A2UI component catalogs support composition constraints via `allowedParents` and `allowedChildren`. You define these constraints on component type definitions in the catalog JSON Schema, and the renderer evaluates them against …"

来源：[A2UI v1.0 Protocol Specification](https://a2ui.org/specification/v1.0-a2ui/)

合入 PR（2026-08-04 merge）明确语义：

> "This PR adds support for set-membership composition hierarchy constraints (`allowedParents` and `allowedChildren`) to A2UI v1.0 component catalogs, and defines `Surface` as a reserved component type representing the root of a surface. … Added optional `allowedParents` and `allowedChildren` arrays to component schema definitions (`#/$defs/ComponentDefinition`). **If omitted, all parent or child component types are permitted.**"

来源：[a2ui-project/a2ui PR #2155](https://github.com/a2ui-project/a2ui/pull/2155)

### 3.2 具体形式（五项判定全中）

| 判定 | A2UI 的做法 | 证据 |
| :--- | :--- | :--- |
| F1 schema | catalog 组件定义上的可选数组字段 `allowedParents: ["Column","List"]`、`allowedChildren: ["Button"]`；根组件用保留类型 `Surface` | [规范](https://a2ui.org/specification/v1.0-a2ui/)、[PR #2155](https://github.com/a2ui-project/a2ui/pull/2155)、[测试用例](https://github.com/a2ui-project/a2ui/blob/eaac0d2bc5781a676d9d6ef13f86116b3f487b5d/dart/a2ui_core/test/composition_constraints_test.dart)（`'ColumnHeader': {allowedParents: ['Column']}`、`'RestrictedBox': {allowedChildren: ['Text','Button']}`、`allowedParents: ['Surface']`） |
| F2 prompt | 组件描述中的自然语言引导（如 Basic Catalog 的 `Row`："To create a grid layout, nest Columns within this Row"） | [basic catalog JSON](https://a2ui.org/specification/v0_9_1/catalogs/basic/catalog.json) |
| F3 运行时校验 | Dart `web_core`/`a2ui_core` 提取 `CompositionRule`（`{allowedParents, allowedChildren}`），"Checks every parent-child edge"；Python agent 侧 validator 同步拒绝同样负载 | [component_graph.dart 源码](https://github.com/a2ui-project/a2ui/blob/2aab3e2a16b1c00327117a039710b96b1ee71972/dart/a2ui_core/lib/src/validation/component_graph.dart) |
| 流式兼容 | UI 用**邻接表模型**（flat 组件列表 + ID 引用，树在渲染时重建），任意顺序到达、`root` 先到即可渐进渲染；约束校验在图重建后逐边执行 | [规范 "UI composition: the adjacency list model"](https://a2ui.org/specification/v1.0-a2ui/) |
| 错误回报 | 校验失败产生 `UNALLOWED_PARENT` / `UNALLOWED_CHILD` 规则，经 `error` 消息回传 agent 自纠；Android Compose 渲染器文档："提供架构验证，以便在格式错误的内容到达状态模型之前将其拦截……自动向代理报告错误，以便进行自我修正" | [issue #3533 描述](https://github.com/a2ui-project/a2ui/issues/3533)、[Android A2UI 渲染器文档](https://developer.android.google.cn/develop/ui/compose/agentic) |

### 3.3 实现完备性（诚实提示）

该机制较新，落地并不完美——这本身就是重要情报：

- **[Issue #3533](https://github.com/a2ui-project/a2ui/issues/3533)**：React 的 `createComponentImplementation` 丢弃 `allowedParents`/`allowedChildren`，导致 React 自定义组件的组合约束"静默不生效"，而 Python agent validator 却会拒绝同样负载（agent 与渲染器不一致）；
- **[Issue #3514](https://github.com/a2ui-project/a2ui/issues/3514)**：`web_core` 校验比较裸组件名字符串，忽略 `catalogId` 命名空间，混合 catalog 同名组件时约束错判。

**结论**：业界**确有先例**——A2UI 把"哪些组件可以嵌套"做成协议级 schema 约束 + 渲染器运行时校验；但形式是**集合成员（白名单）约束**，且跨端实现尚有缺陷。

补充背景：A2UI 由 Google 开源并宣推（Lit/Angular/Compose 多端渲染器），入口见 [Google Developers Blog](https://developers.googleblog.com/introducing-a2ui-an-open-project-for-agent-driven-interfaces/)。

---

## 四、类型系统承载的嵌套约束：Thesys OpenUI（本仓库） 🟢

OpenUI（thesysdev/openui，openui.com，14777 stars）不叫"亲和性"，但其组件定义机制**事实上等价于嵌套白名单**，且同时覆盖 F1/F2/F3。

### 4.1 Schema 层：`.ref` 与 `z.union`（F1）

官方文档 "Defining Components" 给出两种嵌套模式：

```
// 模式一：单一子组件类型白名单
const List = defineComponent({
  props: z.object({ items: z.array(Item.ref) }),   // 只有 Item 能进 items 槽
});

// 模式二：多子组件类型白名单（容器）
const TabItemSchema = z.object({
  content: z.array(z.union([TextBlock.ref, CalloutBlock.ref])),  // 只允许这两种
});
```

> "Nesting pattern with `.ref` … Union multiple component types pattern … To define container components that accepts multiple child components, you can use the `z.union` function."

来源：[Defining Components | OpenUI](https://www.openui.com/docs/openui-lang/defining-components)

**本地源码验证**（工作目录为 openui 检出，2026-12-27 核对）：

- `packages/lang-core/src/library.ts` L37-97：`SubComponentOf<P>` 类型（`{type: "element", typeName, props, partial}`）；`DefinedComponent.ref: z.$ZodType<SubComponentOf<…>>`，注释即 "Use in parent schemas: `z.array(ChildComponent.ref)`"。见 [library.ts](../../../packages/lang-core/src/library.ts#L32-L97)。
- `packages/lang-core/src/parser/validation.ts` L391-408：`validateSchemaValue` 对 "component-only slot"（声明为 `.ref` 的槽位）中出现的纯数据报 `type-mismatch` 并置 `INVALID`（剪枝）："Data (an object, array, string, number or boolean) in a component-only slot is invalid." —— 这是**数据↔组件的反亲和**。见 [validation.ts](../../../packages/lang-core/src/parser/validation.ts#L391-L408)。

### 4.2 Prompt 层：签名 + 分组 + notes（F2）

- Zod key 顺序即位置参数契约；`buildSignature` 将 `z.array(Item.ref)` 打印为 `items: Item[]`、union 打印为 `(TextBlock | CalloutBlock)[]`，**嵌套白名单自动进入系统 prompt**（本地源码：`packages/lang-core/src/signature.ts` L235-246，见 [signature.ts](../../../packages/lang-core/src/signature.ts#L235-L246)）；
- `componentGroups` 把相关组件分组并附加 `notes`（"Groups also let you co-locate related components so the LLM understands which components work together (e.g., `Form` with `FormControl`, `Input`, `Select`)"）——**prompt 级的亲和提示**；
- `root` 字段约束模型必须以指定容器组件为入口（"Constrains the LLM: the model always wraps its output in a known top-level component"）。

来源：[Defining Components | OpenUI](https://www.openui.com/docs/openui-lang/defining-components)、[System Prompts | OpenUI](https://www.openui.com/docs/openui-lang/system-prompts)

### 4.3 运行时校验与纠错回路（F3）

- 结构化错误码体系：`unknown-component`（不在库中→组件被丢弃）、`type-mismatch`（含 component-only slot 数据混入）、`excess-args`（多余参数丢弃仍渲染）、`no-root` 等；`onError` 回调输出 "structured, LLM-friendly errors … Suitable for automated correction loops"，官方示例直接 `sendToLLM("Fix these errors: …")`。来源：[The Renderer | OpenUI](https://www.openui.com/docs/openui-lang/renderer)、[Specification 1.0 错误码表](https://www.openui.com/docs/openui-lang/specification)。
- 流式行为：前向引用（hoisting）允许 `root = Root([table])` 先行、`table = Table(rows)` 后到，未到达时渲染 skeleton/placeholder；"Unresolved references and invalid components are dropped from arrays (not left as null holes)"；`meta.orphaned` 列出定义了但不可达的语句。来源：[v0.1 Spec "Streaming & Hoisting"](https://www.openui.com/docs/openui-lang/specification/v0.1)、[Renderer "Streaming behavior"](https://www.openui.com/docs/openui-lang/renderer)。
- **Gateway**："Gateway validates generated OpenUI Lang against these component definitions and corrects schema violations in the stream."（流内修复）；另有 Autofix API 兜底。来源：[Defining Components](https://www.openui.com/docs/openui-lang/defining-components)、[Reliability](https://www.openui.com/docs/openui-lang/reliability)。
- 可靠性方法论（对方案组重要）：官方 Reliability 指南给出四层改进（简化组件 schema / 精修 system prompt / 模型选型 / 校验纠错），并披露 "a single rule improved one model's completion rate by 13 percentage points, while an incorrect example caused double-digit regressions"——**prompt 规则对组合正确性影响巨大且双向**。来源：[Reliability | OpenUI](https://www.openui.com/docs/openui-lang/reliability)。

### 4.4 基准数据（背景 ⚪）

OpenUI 官方基准（2026-08）：六模型 × 三格式（OpenUI Lang / A2UI / Vercel json-render）× 46 屏，"OpenUI Lang 84.1% average completion vs A2UI 82.5 and json-render 71.2"；结构有效性标准包含 "every reference resolves, nothing is orphaned or invented, required props and enums are valid"；后续修订（等价 worked examples + 复跑）后与 A2UI 打平（95.2 vs 96.2）。来源：[PR #1001](https://github.com/thesysdev/openui/pull/1001)、[benchmark 博客](https://github.com/thesysdev/openui/blob/10e7c709c56425341a3282514c44bc8997c6b161/docs/content/blog/generative-ui-benchmark.mdx)、[PR #1011](https://github.com/thesysdev/openui/pull/1011)。Thesys 官方博客亦披露 C1 两年生产经验中 "Brought down the error rates from 3% to <0.3%"。来源：[Thesys Blog: Why We're Open Sourcing OpenUI](https://www.thesys.dev/blogs/openui)

**小结**：OpenUI 的亲和模型 = **prop 类型白名单**（纵向：某槽位允许哪些子类型）+ **component-only slot**（数据反亲和）+ **root 约束**（顶层容器唯一）+ **prompt 分组 notes**（软亲和提示）+ **运行时校验剪枝/纠错**。缺：跨槽位横向规则（如"任何 Card 不得深于 N 层"）、全局兼容矩阵、语义级亲和。

---

## 五、"名称白名单 + 自由嵌套"的主流路线（不建模亲和性）🟡

### 5.1 assistant-ui（present 工具 / Generative UI primitive）

- 模型产出一棵 JSON 树：`{_type, _key, _action, …props}`，`children` 走 JSX 约定递归；工具 schema "is a flat object: `_type` is an enum of the component names, every component's props are merged into one optional bag, and `children` recurses via `$defs` so the tree can nest"——**任何组件都能有 children，无嵌套约束**。来源：[Generative UI (JSON spec)](https://www.assistant-ui.com/docs/tools/generative-ui.md)、[Generative UI Rendering API](https://www.assistant-ui.com/docs/api-reference/generative-ui/rendering.md)
- allowlist 语义（security boundary）："The allowlist controls **which** components the agent may render: any name not in it throws a typed `GenerativeUIRenderError` (no implicit fallback). It does not constrain the props passed to those components"。来源：[Generative UI primitive](https://www.assistant-ui.com/docs/tools/generative-ui-primitive.md)（另见 [官方 mdx 源文件](https://github.com/assistant-ui/assistant-ui/blob/e92e70580d2c53ba92ec972c3f65ae8c438841c7/apps/docs/content/docs/tools/generative-ui-primitive.mdx)）
- 例外中的"反亲和"：样式层有一句值得注意——"A card inside another card stays plain, so a module never nests a second panel"（卡片嵌卡片自动降级视觉，防"面板套面板"）——**用 CSS/样式规则实现视觉反亲和**，值得借鉴。来源：[Generative UI 文档 Styling 节](https://www.assistant-ui.com/docs/tools/generative-ui.md)
- spec mode："it streams a flat spec with state, bindings, and conditions, and gets validation issues back to fix"——校验回路 🟢，但校验对象是 props/绑定，不是嵌套关系。
- 流式亲和的细节：`streamProperties: true` 让组件接收部分 props 渐进渲染，内置组件中只有 `Text`/`Caption`/`Markdown` 开启，"so they grow as they stream at the root of the tree, but not inside a `Card` or `Col`"——**哪些组件支持部分流式渲染本身是一种流式亲和属性**。来源：[同上](https://www.assistant-ui.com/docs/tools/generative-ui.md)

### 5.2 Vercel AI SDK（tool→组件绑定，模型不自由组合）

- 官方模式：模型调用带 zod `inputSchema` 的 tool，返回数据，**应用侧**把数据渲染成预先绑定的 React 组件（"Now you can use the object returned by the `getWeather` function to conditionally render a React component"）。组合顺序 = 消息部件（tool parts）顺序，嵌套结构由开发者代码决定。来源：[Rendering UI with Language Models | AI SDK](https://ai-sdk.dev/docs/advanced/rendering-ui-with-language-models)
- RSC 路线 `streamUI` 允许 tool 返回 React Server Component 并流式传输（实验性，官方已建议生产用 AI SDK UI）。来源：[Streaming React Components | AI SDK](https://ai-sdk.dev/docs/ai-sdk-rsc/streaming-react-components)、[Migrating from RSC to UI](https://github.com/vercel/ai/blob/f4c3032cce263d949347549d5e4d0404d63e91c5/content/docs/05-ai-sdk-rsc/10-migrating-to-ui.mdx)

### 5.3 v0（prompt 级设计系统规则）

泄露的 v0 系统提示词（2025-03/04 多版本一致）以 MDX 组件块 + 成文规则约束模型："ALWAYS tries to use the shadcn/ui library"、"MUST use the builtin Tailwind CSS variable based colors"、"Provide default props for React Components"、"Generate responsive designs"、代码块必须完整可复制等——**"设计系统 as prompt"的最著名实例，纯 F2 形式，无机器校验**。来源：[jujumilk3/leaked-system-prompts v0_20250426](https://github.com/jujumilk3/leaked-system-prompts/blob/main/v0_20250426.md)、[YeeKal/leaked-system-prompts](https://github.com/YeeKal/leaked-system-prompts/blob/5b9992c9e05b9cfaa3f46f6b7076fec3e00d01bb/prompts/v0/v0_20250428.md)、[rmusser01 汇编版](https://github.com/rmusser01/tldw_server/blob/c786f6fdd819a506df6bc33389e2435c992fe2c7/Docs/Prompts/3rd-Party-Services/v0-System_Prompts.md)（注：泄露 prompt 属二手来源，规则内容多版本相互印证，采信度中等偏高）

### 5.4 OpenAI Intelligent UI（低层原语 + 自由 JSX + 流式编译器）

OpenAI 2026-12-18 工程博客（ChatGPT 回复栈最大更新之一，随 GPT-6 于 2026-10 上线）：

- 尝试过 Markdown、内联 HTML（慢、移动端 WebView 崩溃）、预制卡片（难覆盖长尾），最终选择**类 MDX 格式**（Markdown + JSX + JavaScript + 自带组件库）；原语刻意低层（如 `box`/`text` 对应 div/span）："必须足够低层，模型才能组合出他们没有预料到的界面；又要足够抽象，不必每次重做一整套 UI 系统的细节"。
- **流式渐进组合的实现**：编译器自动闭合 JSX 开始标签——"JSX 起始标签一写完，编译器就会补上一个隐式结束标签，这样即使模型还在编写子元素，客户端也能先显示该组件"；JavaScript 代码块用特殊分隔符包裹，使"每个控件出现之前，写好该控件运行所需的最少代码"，用户可在其余内容仍流式输出时操作已出现的部分。
- 渲染栈：服务端编译器（输出 JS 程序）+ 沙箱客户端运行时（保存组件状态）+ 各平台原生渲染器（移动端原生视图）；超出格式能力的（3D、Web Audio）回落内联 HTML。
- **嵌套约束**：未提及任何组件级亲和规则——自由组合 + 原语粒度控制 + 编译器兜底。

来源：[How we built Intelligent UI in ChatGPT | OpenAI](https://openai.com/index/how-we-built-intelligent-ui/)（[中文版](https://openai.com/zh-Hans-CN/index/how-we-built-intelligent-ui/)，[日文版](https://openai.com/ja-JP/index/how-we-built-intelligent-ui/)）、[The New Stack 报道（工程师访谈）](https://thenewstack.io/chatgpt-intelligent-ui-compiler/)、[QNA 上线新闻](https://qna.org.qa/en/news/news-details?date=8/10/2026&id=openai-rolls-out-intelligent-ui-in-chatgpt-alongside-gpt-6)。
历史脉络：ChatGPT Canvas（2024-10 推出，React/HTML 沙箱预览）已于 2026-05-28 从当前模型移除、并入常规回复（二手来源，供参考）：[AppyPie 对比测试](https://www.appypie.com/blog/chatgpt-canvas-vs-claude-artifacts)。

### 5.5 Very Good Ventures 的生产经验（跨端 GenUI）

> "The LLM decides which widget to show, what content to populate it with, and at what size — but the widget itself owns its internal layout … The LLM was actually quite good at choosing the right components. But it didn't produce better results than responsive design would."

即：**模型选组件/定尺寸，组件自负内部布局**的职责切分，是回避"模型排布局"的常用架构。来源：[GenUI Across Devices | VGV](https://verygood.ventures/blog/genui-across-devices/)

### 5.6 CrewAI/CopilotKit 的"生成式 UI 光谱"

CrewAI 文档按"谁决定 UI"分档：作者完全控制（`useRenderTool` 固定组件集）→ 中间态 → agent 自创（组装 surface），并明言"tiers compose freely; a single app usually mixes them"。这是对**组合自由度的分级**，而非亲和性建模。来源：[CrewAI Generative UI](https://docs.crewai.com/v1.15.20/en/guides/frontend/generative-ui)、[CopilotKit Generative UI Spectrum](https://www.copilotkit.ai/blog/generative-ui-explained-how-agents-now-ship-their-own-interfaces)

---

## 六、架构性规避：沙箱整体 UI 🟡

### 6.1 MCP-UI → MCP Apps（及 FastMCP Apps）

- MCP-UI 开创"UI as MCP resource"：服务端产出 `UIResource`（rawHtml / URL / RemoteDOM），客户端在**沙箱 iframe** 内渲染，动作经 postMessage 回流；现已标准化为 MCP Apps（`_meta.ui.resourceUri` 链接 tool 与 UI 资源）。来源：[mcpui.dev](https://mcpui.dev)、[MCP-UI-Org/mcp-ui](https://github.com/MCP-UI-Org/mcp-ui)、[modelcontextprotocol/ext-apps](https://github.com/modelcontextprotocol/ext-apps)、[标准化 PR](https://github.com/modelcontextprotocol/modelcontextprotocol/pull/1865)
- **组合约束完全被绕开**：模型只决定"调用哪个 tool"，UI 是服务端开发者的完整应用；组件如何嵌套由服务端框架决定。CSP 域名白名单（connect-src/img-src/frame-src…）承担"反亲和"（安全边界）。来源：[mcp-toolbox McpUiResourceCsp 结构](https://pkg.go.dev/github.com/googleapis/mcp-toolbox@v1.13.1/internal/server/mcp/v20260728)
- FastMCP Apps（Prefab）：Python 端写类型化 Prefab 组件 → 序列化为 JSON 组件树 → `structuredContent` → 沙箱 iframe 渲染器。"You write Prefab components in Python"——**组合发生在服务端类型系统里（F1 的一种），但不在模型输出侧**。来源：[FastMCP Apps Architecture](https://gofastmcp.com/docs/apps/architecture)
- CopilotKit 视角（MCP Apps 动机）："If the tool only returns JSON, every host ends up rebuilding the same UI logic for the same tools." 来源：[CopilotKit Blog](https://www.copilotkit.ai/blog/bring-mcp-apps-into-your-own-app-with-copilotkit-and-ag-ui)

### 6.2 Claude Artifacts

Artifacts = 会话旁的独立预览面板，AI 产出整页 HTML/CSS/JS（或 React）在面板中渲染；Claude Code 版 artifacts 直接把会话产物发布为 claude.ai 上的实时交互页面（随会话更新）。**同为"整体沙箱"路线，无组件级亲和**。来源：[Claude Code Docs: Artifacts](https://code.claude.com/docs/en/artifacts)、[assistant-ui 开源复刻（描述其机制）](https://github.com/assistant-ui/assistant-ui/blob/0b0e6875/apps/docs/content/examples/artifacts.mdx)

---

## 七、设计系统侧：为 LLM 而写的组合规则 🟢/🟡

### 7.1 shadcn/ui：Composition 文档 + 官方 skill 规则（F2/F5，明确面向 LLM）

- 2026-04 changelog《Component Composition》原文（关键证据，值得整段引用）：

  > "Composition sections across component pages—structured trees that help you and your agents build correct UI. We've added Composition sections across the component docs so you can see the correct structure at a glance: **what wraps what, which subcomponents belong together, and how to avoid invalid nesting** … We've found that **LLMs and coding agents compose elements more reliably when they can see the full structure: fewer missing wrappers, fewer wrong hierarchies, better matches to the examples.** You or your LLM can pull the same component documentation, including composition, usage, and examples, into context from the CLI."

  示例树：`CardHeader → {CardTitle, CardDescription, CardAction} / CardContent / CardFooter`。来源：[shadcn/ui Changelog 2026-04](https://ui.shadcn.com/docs/changelog/2026-04-component-composition)
- 官方 skill 规则 `composition.md`：成文的正误对照 + **Item→Group 强制映射表**（`SelectItem`/`SelectLabel`→`SelectGroup`、`DropdownMenuItem`/`DropdownMenuLabel`/`DropdownMenuSub`→`DropdownMenuGroup`、`MenubarItem`→`MenubarGroup`、`ContextMenuItem`→`ContextMenuGroup`、`CommandItem`→`CommandGroup` 等），"Items always inside their Group component. Never render items directly inside the content container."——**一份面向 agent 的亲和性规则清单**。来源：[shadcn-ui/ui skills/shadcn/rules/composition.md](https://github.com/shadcn-ui/ui/blob/3f0c4acdb926c227e3d39f500802815f8de261c3/skills/shadcn/rules/composition.md)

### 7.2 机器可读设计系统规范（DSS）

社区项目 design-system-spec（DSS）以声明式代码定义设计系统，`dss generate --llm` 产出供 AI 上下文的结构化文档，组件规格含 **`allowedContexts`** 与 **`antiPatterns`** 字段——机器可读的"允许上下文/反模式"，属 F1/F5 的轻量形式。来源：[design-system-spec (Go pkg 文档)](https://pkg.go.dev/github.com/plexusone/design-system-spec)、[systemspec-designsystem](https://pkg.go.dev/github.com/plexusone/systemspec-designsystem@v0.7.0)

### 7.3 国内实践（约束显化）

阿里云开发者社区文章提出"约束显化"分级：**不可变边界（Immutable Boundaries，违约动作 block）**与**推荐约束（LLM Constraints，违约动作 warn）**，主张把设计师的"绝对不能"翻译为可被机器读取、自动校验、版本管理的显式规则——思想方向一致，落地细节偏 token/语义层。来源：[设计师与产品经理的语义养成（阿里云开发者社区）](https://developer.aliyun.com/article/1772792)

### 7.4 Design tokens 方面的说明

W3C Design Tokens Community Group 格式（DTCG）定义 token 的分组/别名体系，**不涉及组件组合关系**；token 约束的是"长什么样"，不是"谁能和谁组合"。这是"仅有相近机制"的典型：约束视觉，不约束结构。（背景 ⚪，未发现 DTCG 层面的组合约束工作）

---

## 八、学术文献 ⚪/🟢

| 论文 | 与命题一的关系 | 来源 |
| :--- | :--- | :--- |
| **UICoder**（CMU+Apple, NAACL 2024） | 用编译器 + 视觉模型自动反馈微调 LLM 生成**可编译**的 UI 代码——校验目标是"能不能跑/像不像"，不是"组合是否合法" | [ACL Anthology](https://aclanthology.org/2024.naacl-long.417/)（[PDF](https://aclanthology.org/anthology-files/anthology-files/pdf/naacl/2024.naacl-long.417.pdf)） |
| **Design2Code**（Stanford 等, NAACL 2025） | 484 真实网页基准；结论"models mostly lag in recalling visual elements … and generating correct layout designs"——**布局是短板**（对命题二也重要） | [arXiv:2403.03163](https://arxiv.org/abs/2403.03163) |
| **ComUICoder**（2026） | UI-to-code 中"merges UI blocks sharing similar visual appearances and UI structures for component-based implementation, enabling component code reuse"——按视觉相似度做**组件归并** | [arXiv:2602.19276](http://arxiv.org/abs/2602.19276) |
| **CoGen**（2026） | Figma 中以文本命令生成**可复用** UI 组件 | [arXiv:2601.10536](http://arxiv.org/abs/2601.10536) |
| **CrowdGenUI**（2024） | 用众包偏好对齐 LLM 的 UI 生成（任务语境化） | [arXiv:2411.03477](http://arxiv.org/abs/2411.03477) |
| **Design System-Compliant UI Generation with LLM Agents**（ACM, 2026-04） | 对比三种设计系统注入策略：**instruction-based**（整本风格指南进 prompt）、**context-based**（按任务注入相关规则）、**registry-based**（组装预建组件 registry）；以二元 compliance checkpoints 量化。**registry-based 最接近"组件亲和"思想** | [ACM DL 10.1145/3772363.3798616](https://dl.acm.org/doi/10.1145/3772363.3798616) |
| **Bound the AI design space**（汽车 HMI, ACM 3828157.3828780） | 明确主张："both **permissible and non-permissible configurations** should be specified (e.g., as AI-readable part of the component library) to limit the possible interface states"——**把"允许/禁止组合"作为组件库的 AI 可读部分**，学术侧最直白的亲和性呼吁 | [ACM DL 10.1145/3828157.3828780](https://dl.acm.org/doi/pdf/10.1145/3828157.3828780) |
| **Constrained AI-Assembled GUI**（同会议, 10.1145/3828157 系列） | "uses an LLM to generate GUIs using components from a **pre-validated GUI library**, bridging manual design and open-ended generation" | [ACM DL 10.1145/3828157（论文集）](https://dl.acm.org/doi/pdf/10.1145/3828157) |
| **Towards Human–AI Synergy in UI Design**（TOCHI 2026） | 设计师痛点：AI 生成与公司设计系统对齐难，需把内部 guidelines 注入流程 | [ACM DL 10.1145/3773035](https://dl.acm.org/doi/full/10.1145/3773035) |

---

## 九、横向对比总表

| 方案 | 嵌套组合由谁决定 | 亲和性建模形式 | 违规处理 | 流式渐进组合 | 判级 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **A2UI v1.0** | 模型（受 catalog 约束） | **F1**：`allowedParents`/`allowedChildren`（schema 字段） | **F3**：渲染器逐边校验 + error 回报 + agent 侧预校验 | 邻接表 + root 先行渐进渲染 | 🟢 直接先例 |
| **OpenUI Lang**（Thesys） | 模型（受库 schema 约束） | **F1**：prop 类型 `.ref`/`z.union` 白名单 + component-only slot；**F2**：签名/分组 notes + root 约束 | **F3**：错误码 + onError 回报 + Gateway 流内修复 + Autofix | hoisting + skeleton 占位 + 剪枝 | 🟢 类型级先例 |
| **assistant-ui** | 模型（自由树） | 无（`_type` 枚举 + 通用 children 递归）；样式层 card-in-card 降级 | 名称 allowlist 抛 `GenerativeUIRenderError`；spec mode 校验回路 | `streamProperties` 白名单（仅 Text/Caption/Markdown） | 🟡 相近机制 |
| **Vercel AI SDK** | 开发者（tool→组件绑定） | 无（模型只产数据） | zod `inputSchema` 校验工具参数 | 消息部件流 | 🟡 相近机制 |
| **v0** | 模型（写代码） | **F2**：prompt 成文规则（shadcn/Tailwind 强制） | 无机器校验（沙箱执行兜底） | 无 | 🟡 相近机制 |
| **OpenAI Intelligent UI** | 模型（自由 JSX） | 无（低层原语 box/text + 组件库默认样式） | 编译器补全闭合标签；沙箱运行时 | **自动闭合标签实现部分先渲染** + JS 分隔符最小代码先行 | 🟡 相近机制 |
| **MCP Apps / FastMCP** | 服务端开发者 | 服务端类型系统（Prefab），模型不参与 | CSP 域名白名单；iframe 沙箱 | tool 生命周期流 | 🟡 架构规避 |
| **Claude Artifacts** | 模型（整页代码） | 无 | 沙箱 | 版本化更新 | 🟡 架构规避 |
| **shadcn/ui 文档+skill** | 模型/agent（写代码） | **F2/F5**：Composition 结构树 + Item→Group 规则表（明说为 LLM 而写） | 无强制（供 CLI 拉取进上下文） | 不适用 | 🟢/🟡 设计系统先例 |
| **DSS** | agent | **F1/F5**：`allowedContexts`/`antiPatterns`（机器可读） | lint/审查用 | 不适用 | 🟢/🟡 社区先例 |

---

## 十、"业界确有先例"与"仅有相近机制"的明确清单

**确有先例（显式建模组件亲和/反亲和）：**
1. A2UI v1.0 `allowedParents`/`allowedChildren`（协议级，2026-08 合入）：https://a2ui.org/specification/v1.0-a2ui/ 、https://github.com/a2ui-project/a2ui/pull/2155
2. OpenUI 的 `.ref`/`z.union` 嵌套白名单 + component-only slot（类型级，随组件定义机制存在）：https://www.openui.com/docs/openui-lang/defining-components
3. shadcn/ui 面向 LLM/agent 的 Composition 结构树与官方 skill 规则（文档/规则级，2026-04）：https://ui.shadcn.com/docs/changelog/2026-04-component-composition
4. 学术侧对"permissible/non-permissible configurations as AI-readable part of the component library"的明确主张（汽车 HMI）：https://dl.acm.org/doi/pdf/10.1145/3828157.3828780

**仅有相近机制（不建模亲和但处理同类问题）：**
1. 名称 allowlist + 自由嵌套（assistant-ui `present`/primitive）：https://www.assistant-ui.com/docs/tools/generative-ui.md
2. 低层原语 + 编译器兜底（OpenAI Intelligent UI）：https://openai.com/index/how-we-built-intelligent-ui/
3. 沙箱整体 UI（MCP Apps、FastMCP Apps、Claude Artifacts）：https://mcpui.dev 、https://gofastmcp.com/docs/apps/architecture 、https://code.claude.com/docs/en/artifacts
4. 模型只选不排（Vercel tool→组件；VGV"widget 自负内部布局"）：https://ai-sdk.dev/docs/advanced/rendering-ui-with-language-models 、https://verygood.ventures/blog/genui-across-devices/
5. 运行时校验-剪枝-回报（OpenUI/A2UI/assistant-ui 共有，但校验对象多为 props 与可达性，非组合关系本身）

---

## 十一、差距分析：业界没人做的事（供方案组参考）

1. **没有"全局兼容矩阵"作为一等数据结构**：A2UI 是 per-type 列表（行级），OpenUI 是 per-slot 类型（列级）；无人发布/维护一个 N×N 组件兼容矩阵并驱动 prompt+校验+文档三端。per-type 列表在数学上等价于矩阵，但**表达不了"对称亲和""传递闭包"这类关系语义**。
2. **没有语义/加权亲和**：所有现机制都是布尔白名单。没有"饼图与柱状图互换性好、地图与表格互斥"这类带语义或优先级的亲和描述（这正是团队命题中"后到饼图与前面占半屏柱状图合一"所缺的输入）。
3. **没有跨槽位/横向规则**：如"Card 嵌套深度 ≤2""Table 不得出现在 Modal 内""同类图表兄弟节点 ≥2 时自动并排"——OpenUI 只能靠把所有可能子类型枚举进 `z.union`（组合爆炸），A2UI 只能逐类型声明。
4. **校验≠重排**：业界违规处理 = 丢弃/降级/报错自纠（OpenUI "dropped from arrays"、A2UI error 回报、assistant-ui throw），**没有"违规时合并进既有布局"**（属命题二范畴，业界空白）。
5. **prompt 规则的效应只有单向经验**：OpenUI 官方数据（+13pp / 错误例子导致两位数回退）说明 F2 高杠杆也高风险；shadcn 用结构树而非散规则来降低这种风险——结构化组合知识优于散点规则，是可复用的经验。
6. **生态实现完备性参差**：A2UI 约束在 React 渲染器上"静默失效"（issue #3533）、命名空间忽略（#3514）——任何自研亲和机制都需要**跨端一致性测试**。
7. **流式亲和是空白地带**：assistant-ui 的 `streamProperties`（哪些组件能边流边渲）与 OpenUI 的 hoisting/skeleton、OpenAI 的自动闭合标签，是仅有的三个"流式组合"机制；**"后到组件如何并入已渲染布局"没有任何公开方案**。

---

## 十二、对本项目（OpenUI 流式渲染两大命题）的直接启示

1. **命题一（亲和性决定嵌套）有据可依**：A2UI 的 `allowedParents`/`allowedChildren` 证明了"协议级显式亲和"可行且已进入 v1.0 规范；OpenUI 自己的 `.ref`/`z.union` 已是"槽位级亲和"。方案组可考虑在 OpenUI 组件定义上叠加**独立、可选的亲和字段**（对标 A2UI，向后兼容：不声明即允许），或扩展 `componentGroups.notes` 为结构化规则。
2. **三端联动是业界共识**：schema（机器）→ prompt 签名/规则（模型）→ 运行时校验+回报（渲染器）应当由同一份组件定义生成（OpenUI 已这样做；shadcn 手工对齐文档与 skill）。任何亲和方案应保持"单一真相源 + 三处消费"。
3. **视觉降级优于硬拒绝**：assistant-ui 的 "card inside card stays plain" 提供了低成本反亲和实现（样式层）；对"图表不进深层 Card"这类规则，"降级展示"可能比"丢弃"体验更好。
4. **为 LLM 而非为人写文档**：shadcn 的 Composition 树与"fewer missing wrappers, fewer wrong hierarchies"的量化说法，支持把亲和知识以**结构树/表格**形式喂给模型，而不是散文规则。
5. **必须做跨端一致性测试**（A2UI #3533/#3514 的教训）。

---

## 附：本文件引用来源索引（去重）

**A2UI**：[v1.0 规范](https://a2ui.org/specification/v1.0-a2ui/) · [PR #2155](https://github.com/a2ui-project/a2ui/pull/2155) · [component_graph.dart](https://github.com/a2ui-project/a2ui/blob/2aab3e2a16b1c00327117a039710b96b1ee71972/dart/a2ui_core/lib/src/validation/component_graph.dart) · [composition_constraints_test.dart](https://github.com/a2ui-project/a2ui/blob/eaac0d2bc5781a676d9d6ef13f86116b3f487b5d/dart/a2ui_core/test/composition_constraints_test.dart) · [Issue #3533](https://github.com/a2ui-project/a2ui/issues/3533) · [Issue #3514](https://github.com/a2ui-project/a2ui/issues/3514) · [Google 发布博客](https://developers.googleblog.com/introducing-a2ui-an-open-project-for-agent-driven-interfaces/) · [Android Compose 渲染器](https://developer.android.google.cn/develop/ui/compose/agentic) · [basic catalog](https://a2ui.org/specification/v0_9_1/catalogs/basic/catalog.json)

**OpenUI**：[Defining Components](https://www.openui.com/docs/openui-lang/defining-components) · [Specification 1.0](https://www.openui.com/docs/openui-lang/specification) · [v0.1 Spec](https://www.openui.com/docs/openui-lang/specification/v0.1) · [The Renderer](https://www.openui.com/docs/openui-lang/renderer) · [Reliability](https://www.openui.com/docs/openui-lang/reliability) · [System Prompts](https://www.openui.com/docs/openui-lang/system-prompts) · [Patterns](https://www.openui.com/docs/openui-lang/patterns) · [react-lang API](https://www.openui.com/docs/api-reference/react-lang) · [Thesys 博客](https://www.thesys.dev/blogs/openui) · [基准博客](https://github.com/thesysdev/openui/blob/10e7c709c56425341a3282514c44bc8997c6b161/docs/content/blog/generative-ui-benchmark.mdx) · 本地源码：[library.ts](../../../packages/lang-core/src/library.ts)、[validation.ts](../../../packages/lang-core/src/parser/validation.ts)、[signature.ts](../../../packages/lang-core/src/signature.ts)

**assistant-ui**：[Generative UI](https://www.assistant-ui.com/docs/tools/generative-ui.md) · [Generative UI primitive](https://www.assistant-ui.com/docs/tools/generative-ui-primitive.md) · [Rendering API](https://www.assistant-ui.com/docs/api-reference/generative-ui/rendering.md) · [primitive mdx 源文件](https://github.com/assistant-ui/assistant-ui/blob/e92e70580d2c53ba92ec972c3f65ae8c438841c7/apps/docs/content/docs/tools/generative-ui-primitive.mdx) · [PR #7458（children 非数组容错）](https://github.com/assistant-ui/assistant-ui/pull/7458) · [PR #7618（递归节点）](https://github.com/assistant-ui/assistant-ui/pull/7618) · [Artifacts 复刻](https://github.com/assistant-ui/assistant-ui/blob/0b0e6875/apps/docs/content/examples/artifacts.mdx)

**Vercel / v0**：[Rendering UI with LMs](https://ai-sdk.dev/docs/advanced/rendering-ui-with-language-models) · [Streaming React Components](https://ai-sdk.dev/docs/ai-sdk-rsc/streaming-react-components) · [RSC→UI 迁移指南](https://github.com/vercel/ai/blob/f4c3032cce263d949347549d5e4d0404d63e91c5/content/docs/05-ai-sdk-rsc/10-migrating-to-ui.mdx) · [v0 prompt（jujumilk3）](https://github.com/jujumilk3/leaked-system-prompts/blob/main/v0_20250426.md) · [v0 prompt（YeeKal）](https://github.com/YeeKal/leaked-system-prompts/blob/5b9992c9e05b9cfaa3f46f6b7076fec3e00d01bb/prompts/v0/v0_20250428.md) · [v0 prompt 汇编（rmusser01）](https://github.com/rmusser01/tldw_server/blob/c786f6fdd819a506df6bc33389e2435c992fe2c7/Docs/Prompts/3rd-Party-Services/v0-System_Prompts.md)

**OpenAI / Anthropic**：[How we built Intelligent UI](https://openai.com/index/how-we-built-intelligent-ui/)（[中文](https://openai.com/zh-Hans-CN/index/how-we-built-intelligent-ui/)） · [The New Stack](https://thenewstack.io/chatgpt-intelligent-ui-compiler/) · [QNA](https://qna.org.qa/en/news/news-details?date=8/10/2026&id=openai-rolls-out-intelligent-ui-in-chatgpt-alongside-gpt-6) · [AppyPie（Canvas 移除）](https://www.appypie.com/blog/chatgpt-canvas-vs-claude-artifacts) · [Claude Code Artifacts](https://code.claude.com/docs/en/artifacts)

**MCP-UI / MCP Apps / FastMCP**：[mcpui.dev](https://mcpui.dev) · [MCP-UI-Org/mcp-ui](https://github.com/MCP-UI-Org/mcp-ui) · [ext-apps](https://github.com/modelcontextprotocol/ext-apps) · [标准化 PR 1865](https://github.com/modelcontextprotocol/modelcontextprotocol/pull/1865) · [FastMCP Apps Architecture](https://gofastmcp.com/docs/apps/architecture) · [mcp-toolbox CSP](https://pkg.go.dev/github.com/googleapis/mcp-toolbox@v1.13.1/internal/server/mcp/v20260728) · [CopilotKit MCP Apps 博客](https://www.copilotkit.ai/blog/bring-mcp-apps-into-your-own-app-with-copilotkit-and-ag-ui)

**设计系统**：[shadcn Composition changelog](https://ui.shadcn.com/docs/changelog/2026-04-component-composition) · [shadcn skill composition.md](https://github.com/shadcn-ui/ui/blob/3f0c4acdb926c227e3d39f500802815f8de261c3/skills/shadcn/rules/composition.md) · [DSS](https://pkg.go.dev/github.com/plexusone/design-system-spec) · [阿里云约束显化](https://developer.aliyun.com/article/1772792) · [CrewAI 谱系](https://docs.crewai.com/v1.15.20/en/guides/frontend/generative-ui) · [VGV](https://verygood.ventures/blog/genui-across-devices/)

**学术**：[UICoder](https://aclanthology.org/2024.naacl-long.417/) · [Design2Code](https://arxiv.org/abs/2403.03163) · [ComUICoder](http://arxiv.org/abs/2602.19276) · [CoGen](http://arxiv.org/abs/2601.10536) · [CrowdGenUI](http://arxiv.org/abs/2411.03477) · [Design System-Compliant UI Generation](https://dl.acm.org/doi/10.1145/3772363.3798616) · [Bound the AI design space](https://dl.acm.org/doi/pdf/10.1145/3828157.3828780) · [Constrained AI-Assembled GUI 论文集](https://dl.acm.org/doi/pdf/10.1145/3828157) · [Towards Human–AI Synergy](https://dl.acm.org/doi/full/10.1145/3773035)
