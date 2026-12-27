# 《OpenUI 数据绑定与动态 REST 刷新实现设计方案》审查报告

> 审查对象：`spec/extend/OpenUI数据绑定与动态REST刷新实现设计方案.md`（v1.0，974 行）
> 审查方法：逐条与 openui monorepo 源码核对，全部结论附 `文件:行号` 证据；行号以当前工作区版本为准。
> 审查日期：2026-12-27
> 结论速览：**共核对 36 组 API/机制声称：正确 17、部分正确 8、错误 11**（另有 2 项为设计项/事实澄清不计入判定）。最严重的系统性错误是 `initialQueryResults` prop 全仓不存在，贯穿文档 §0/§2.3/§10.2/§10.5/§10.6/§11.1/§14/§15；其次是组件名清单混用了仓库内三套互不兼容的组件库签名，且 `§6.2` 模板与官方提示词管线的"root 首行"约定相反。

---

## 一、逐条审查表

### A. `initialQueryResults` 相关声称（最高优先级，全部需重写）

| # | 文档位置 | 原声称 | 源码实际情况 | 结论 | 修订建议 |
|---|---|---|---|---|---|
| A1 | §0 摘要表 | "不传 `toolProvider`、只喂 `initialQueryResults`，即为静态" | react-lang `RendererProps` 仅有 response/library/isStreaming/onAction/onStateUpdate/initialState/onParseResult/toolProvider/queryLoader/children/onError/publishObservability（packages/react-lang/src/Renderer.tsx:35-78）。**全仓 grep `initialQueryResults` 零命中** | **错误** | 改为："不传 `toolProvider` → Query 永不执行 → 渲染 `Query` 第 3 参 `defaults`（queryManager.getResult，packages/lang-core/src/runtime/queryManager.ts:473-478）。静态草稿的替代注入通道见 A3" |
| A2 | §2.3、§15 术语表 | "不传 toolProvider → 仅用 initialQueryResults / defaults → 静态快照" | `executeFetch` 首行 `if (!toolProvider) return`（queryManager.ts:234-236）；`applyNodes` 仅在 `toolProvider` 存在时发请求（queryManager.ts:429-431）。无 provider 时 query 仍被注册（useOpenUIState.ts:216-232 无条件调 evaluateStatements），`getResult` 落到 `q.defaults` | **部分正确**（"不传 toolProvider 即静态"对；"initialQueryResults"不存在） | 删除 `initialQueryResults`，保留 defaults 机制描述 |
| A3 | §10.2 草稿渲染代码块 | `<OpenUiRenderer response library initialQueryResults={draft.fixture} />` | 该 prop 不存在。真实可选方案：①数据层模板的第 3 参 `defaults` 直接承载契约 fixture（同一份 DSL，静态期即显示样例数据）；②草稿期传 stub provider：`toolProvider={{ list_tickets: async () => fixture }}`（函数表形式，Renderer.tsx:62-63）。AgentInterface 默认聊天渲染（GenUIAssistantMessage）本就不传 toolProvider（packages/react-ui/src/components/OpenUIChat/GenUIAssistantMessage.tsx:66-77），天然即静态 | **错误** | 草稿渲染改为上述 ①/② 任一；推荐 ②（保住"静态/动态同一份 DSL"原则，且字段写错时 Member 取值为 null，"草稿期肉眼可见"的收益保留——evaluator.ts:252-261） |
| A4 | §10.5 预取 | "initialQueryResults 优先于 defaults；存在 toolProvider 时 runtime 会在 commit 后重新校验并替换该 fallback" | 无此机制。仓库内唯一"打开时先显示历史数据、真结果到达后替换"的对应物是 react-ui Cloud 的 `useQueryResultCache`：包装 toolProvider，从 `ArtifactStorage.getQueryResults(id)` 按 `<tool>::<args JSON>` 键读取已存结果，仅覆盖打开后的第一批调用，真实结果到达后触发重跑（packages/react-ui/src/cloud/CloudArtifact/useQueryResultCache.ts:1-15、47-53、79-138）。vue-lang 的 `onServerPrefetch` 只补发 onParseResult/onError，不预取查询数据（packages/vue-lang/src/useRendererRuntime.ts:87-91） | **错误** | 预取一节改写为：SSR 预取=宿主在服务端自行调用适配器，将结果作为 `Query` defaults 写入 DSL，或仿 `useQueryResultCache` 实现缓存式 provider；删除"commit 后重新校验替换"的虚构语义 |
| A5 | §10.6 | "Query 数据作用域限定在单 raw response；换 response 必须配套 initialQueryResults" | 同一 Renderer 实例内换 response 时 queryManager **不重建**（useOpenUIState.ts:147-150 仅按 `toolProvider` 身份 memo；react-lang 用 stable wrapper 使函数表换对象也不重建，Renderer.tsx:283-302）。同名 statementId 且同 cacheKey 时**复用缓存数据不重取**（queryManager.ts:427-431 settled 分支）；流式解析器 `set()` 对"替换式"新文本会整树重解析（parser.ts:736-743）。跨消息才天然隔离（每条消息各自 Renderer 实例） | **错误** | 改为："Query 结果随 Renderer 实例存活；同一实例内换 response，相同 tool+args 的缓存会被复用（不重发请求），不同实例（如不同消息）各自独立。不存在跨 response 注入初始结果的 prop" |
| A6 | §11.1 mermaid | `render(response=dsl, initialQueryResults=fixture)` | 同 A1 | **错误** | 时序图该行改为 `render(response=dsl)`（草稿静态）与 `render(response=dsl, toolProvider=adapters)`（固化动态） |
| A7 | §14 风险表 | "initialQueryResults 支持度"列为版本差异风险 | 该 prop 在任何版本都不存在（当前源码零命中） | **错误** | 从风险表中删除，或改为"该 prop 不存在，已按 defaults/stub-provider 方案重写" |
| A8 | §0 摘要表第 2 行 | "OpenUI 不做任何 schema 转换、解包、改名" | 函数表路径成立（callTool 返回值原样入库，queryManager.ts:258-267）；MCP 客户端路径会做**信封解包**：优先 `structuredContent`，回退解析 text 为 JSON（packages/lang-core/src/runtime/mcp.ts:56-86） | **部分正确** | 措辞改为"不做字段级映射/改名；MCP 信封（content/structuredContent）由 runtime 解包" |

### B. Query 语义与轮询

| # | 文档位置 | 原声称 | 源码实际情况 | 结论 | 修订建议 |
|---|---|---|---|---|---|
| B1 | §0/§10.4/§15 | `Query("tool",{args},{defaults},refreshIntervalSeconds)` 四参形式，第 4 参为轮询间隔（秒） | `QueryStatementInfo` 含 toolAST/argsAST/defaultsAST/refreshAST（packages/lang-core/src/parser/types.ts:257-274）；轮询 `setInterval(..., newInterval*1000)`（queryManager.ts:433-449）；官方 prompt 也教学四参（prompt.ts:197-207） | **正确** | 无 |
| B2 | §10.4 | "首次加载取真实数据：Query 在渲染时自动执行" | `applyNodes` 注册后即 `executeFetch`（queryManager.ts:427-431）；加载期 `getResult` 返回 defaults 占位（:473-478）；react-ui 的 Table 在 `isQueryLoading` 且 0 行时显示骨架（packages/react-ui/src/genui-lib/Table/index.tsx:54-57） | **正确** | 无 |
| B3 | §10.4 | "筛选联动重查：$days 变化 → args 变 → cacheKey 变 → 必然重新请求" | `$` 引用在 args 中被 parse 期提取为 deps（parser.ts:189-205 collectQueryDeps），deps 进 cacheKey（queryManager.ts:138-141）；store 快照变化触发 effect 重跑（useOpenUIState.ts:216-232）。**注意**："必然请求"仅对未取过的 cacheKey 成立；回到历史 args（7→30→7）会命中缓存不发请求（settled 分支） | **部分正确** | 加注："回到历史参数组合命中缓存快照、不重发请求（与 §10.6 缓存键描述一致）" |
| B4 | §10.4/§11.3 | "手动刷新 `Action([@Run(data)])` 重新触发 Query" | `@Run(refType:"query")` → `queryManager.invalidate([statementId])` 强制重取（useOpenUIState.ts:357-369；queryManager.ts:496-514）；官方 prompt 同款教学（prompt.ts:206） | **正确** | 无 |
| B5 | §2.1 | "变化传播：$变量变了 → 引用表达式重算、Query 自动重查" | store/QuerySnapshot 变化驱动重渲染（useOpenUIState.ts:457-477 依赖 storeSnapshot/querySnapshot）；deps 变化驱动重查（B3） | **正确** | 无 |
| B6 | §10.6 | "缓存键由 buildCacheKey(toolName, args, deps) 生成，命中即返回缓存快照" | `buildCacheKey`（queryManager.ts:138-141），命中（settled）即不重取（:427-431） | **正确** | 无 |
| B7 | §2.1 | "Query 结果变量无双向绑定；改数据走 Mutation + @Run" | `Mutation(...)` 仅按钮触发：classifyStatement 分流（parser.ts:141-149），`fireMutation` 由 `@Run(mutation)` 调用（useOpenUIState.ts:363-366） | **正确** | 无 |
| B8 | §2.1 | "OpenUI Lang 中只有一个语法标记 `$`" | `$` 之外还有 `@`（内置函数/步骤调用前缀，lexer.ts:359-379；builtins） | **部分正确** | 措辞改为"绑定相关标记只有 `$`；函数/动作另有 `@` 前缀" |

### C. toolProvider

| # | 文档位置 | 原声称 | 源码实际情况 | 结论 | 修订建议 |
|---|---|---|---|---|---|
| C1 | §0/§3/§10.4/§15 | toolProvider 接受异步函数映射表或 MCP 客户端，是 DSL 与后端唯一接缝 | `Record<string, (args)=>Promise<unknown>> | McpClientLike | null`（Renderer.tsx:62-63）；MCP 检测 `callTool({name,arguments})` 并解包（Renderer.tsx:288-294；mcp.ts:56-86）；函数表找不到工具抛 `ToolNotFoundError`（含可用工具列表 hint，Renderer.tsx:298） | **正确** | 可补充：错误经 `onError` 以结构化 `OpenUIError`（code: tool-not-found/tool-error/mcp-error）上报（types.ts:188-207） |
| C2 | §10.4 | `<OpenUiRenderer ... toolProvider={{list_tickets: (args)=>...}} onStateUpdate={...}/>` | prop 形状正确；provider 有↔无切换会重建 queryManager（丢缓存），有→有换对象不重建（Renderer.tsx:283-302 注释明示；useOpenUIState.ts:147-150） | **正确** | 可补充：动态页换 token 不必换 provider 身份，读闭包即可 |
| C3 | §3 架构图 | `Renderer(response=published.dsl, toolProvider=A)` | 与真实 API 一致 | **正确** | 无 |

### D. 提示词层

| # | 文档位置 | 原声称 | 源码实际情况 | 结论 | 修订建议 |
|---|---|---|---|---|---|
| D1 | §6.2 | 自建 `buildSystemPrompt(contract, toolExample)` 整体生成系统提示词 | 官方已有完整管线：`generateSystemPrompt({library, promptOptions})`（packages/lang-core/src/parser/prompt.ts:766-782）、`library.prompt(options)`（packages/lang-core/src/library.ts:311-320）。`PromptOptions` 支持 `tools: ToolDescriptor[]`（string 或 ToolSpec，含 inputSchema/outputSchema）、`additionalRules`、`examples`/`toolExamples`、`editMode`、`inlineMode`、`toolCalls`、`bindings`、`preamble`（library.ts:108-129）。ToolSpec.outputSchema 自动渲染为工具返回类型 + "Default values for Query results" 默认值提示（prompt.ts:475-501、531-548）。react-lang 直接再导出这些 API（exports.ts:50-57） | **部分正确**（自建可行，但违背"既有能力优先"原则且丢失官方大量教学段） | 按用户新原则改为投喂式：契约编译产物映射为 `ToolSpec`（inputSchema=参数 schema、outputSchema=modelView 投影形状）+ `additionalRules`（白名单铁律）+ `toolExamples`（同源 few-shot），传给 `library.prompt(options)` / `generateSystemPrompt` |
| D2 | §6.2 硬性禁止 3 | "只能使用已注册组件（Table / Col / Stat / Select / SelectItem / Row / Stack / Text / Button 等）" | 仓库存在**三套**互不兼容的组件库：① react-ui `openuiLibrary`（packages/react-ui/src/genui-lib/openuiLibrary.tsx:281-381）：root=Stack，含 Table（列式 `Table([Col(label,data,type?)])`，Table/index.tsx:31-36、Table/schema.ts:3-9）、Select(name, items, placeholder?, rules?, value?, size?)（Select/schema.ts:12-20）、SelectItem、Form、FormControl、TextContent、Card、Tabs、Modal、EditableTable、全部卡块/图表组件；**无 Stat、无 Row**。② intelligent-ui（packages/libraries/intelligent-ui，npm `@openuidev/intelligent-ui-library`，examples/templates 全用它）：root=Col，含 Row/Box/Grid/Title/Badge/Chart/Table/Col(label,type)/Select(value,options,label,...)（lib/library.ts:5-88；lib/Select/schema.ts:6-12），签名与①完全不同。③ benchmarks/system-prompt.txt:46-47 的 `Table(columns, rows)` + `Col(label, type)` 又一套。文档清单把①的 Stack/SelectItem 与②的 Row 混在一起，Stat 两边都不存在 | **错误** | demo 明确选定一套库并从该库真实导出（`library.toJSONSchema()` 或官方 promptOptions）生成组件清单；工单看板场景推荐 react-ui `openuiLibrary`（图表/表格/KPI 卡丰富、与 AgentInterface 同包、文档 §2.2 的 `Col("标题", data.rows.title)` 正是其列式签名），并修正示例（见 D3/F1） |
| D3 | §6.2 输出格式 | "必须以 root = ... 结束" | 官方规则相反："`root = ${rootName}(...)` is the FIRST line (for optimal streaming)"（prompt.ts:450；streamingRules :358-383）。语言支持 hoisting（顺序无关），但流式预览必须 root 首行才能先出 UI 壳 | **错误** | 改为"root = ... 必须是第一条语句"；若草稿要流式进画布，此条是硬要求 |
| D4 | §6.3 扩展 1 | "通过提示词禁止模型生成 $声明 与 Query，改由宿主注入；纯提示词层约定" | 语法上可行（生成结果仍合法）。但官方 prompt 的 Data Workflow 段**主动教模型写 Query** 且"NEVER hardcode tool results"（prompt.ts:413-443）——与 S1 直接冲突；用官方管线时需以 `additionalRules` 显式覆盖该教学段 | **部分正确** | 修订为：采用 D1 投喂式后，additionalRules 需包含"数据层已注入，勿输出 Query/$声明"的覆盖规则；或评估放弃 S1（让模型在 ToolSpec 约束下自写 Query，校验器只管字段名） |
| D5 | §6.3 扩展 2 | "受控 token 协议 `field("title")`，模型输出 token 由宿主展开器展开" | 解析器对小写 `field("title")` 的真实处理：`field` → `Ref` 节点（expressions.ts:150-154），`("title")` 因 LParen 无中缀优先级被**静默丢弃**；`field` 未定义 → 进 `meta.unresolved`、值为 null（materialize.ts:61-64）。写 `Field(...)`（PascalCase）→ 未知组件错误（materialize.ts:235-240）；`@Field(...)` → 未知函数错误（:215-218）。注册为 library function 也无法读取外层作用域（函数是纯的） | **部分正确**（文档自注"需与自研渲染前处理配套"属实） | 明确唯一可行路径：**parse 之前的文本级展开器**（宿主把 `field("x")` 重写为 `data.rows.x` 再喂 Renderer），且替换器必须词法感知（tokenize 而非正则，避免改写字符串字面量内的同形文本）；或退到"模型输出 JSON、本地编译为 Lang" |
| D6 | §6.3 官方语法示例 | `filter = Select("days", $days, [SelectItem("7","7 days"),...])` | react-ui Select 位置参数为 (name, items, placeholder?, rules?, value?, size?)（Select/schema.ts:12-20）；官方示例 `Select("dateRange", [SelectItem(...)], null, null, $dateRange)`（prompt.ts:291）。文档示例把 $days 放在第 2 位、items 放第 3 位，绑定槽错位 | **错误** | 示例改为 `Select("days", [SelectItem("7","近7天"), SelectItem("30","近30天")], null, null, $days)`（选 react-ui 库时）；`chart = LineChart(...)` 与 `data = Query(...)` 两行本身合法 |
| D7 | §4.4 | "OpenUI 解析器只接受 camelCase 标识符，snake_case 需在渲染前转换" | 词法器标识符规则为 `[A-Za-z_][A-Za-z0-9_]*`（lexer.ts:328-357）——**snake_case 完全合法**。真正的规则：首字母大写 → `T.Type`（组件名 token），小写/下划线开头 → `T.Ident`。成员访问字段接受 Ident/Type/Str/Num/StateVar（expressions.ts:258-272），`data.rows.created_at` 甚至 `data.rows."任意键名"` 均可 | **错误** | 该行改为："标识符不得与组件名同名（大写开头会被当作组件调用 token）；snake_case 字段可直接绑定，无需转换。真正的坑是 PascalCase 字段名" |

### E. 运行时与生命周期

| # | 文档位置 | 原声称 | 源码实际情况 | 结论 | 修订建议 |
|---|---|---|---|---|---|
| E1 | §2.2 | "OpenUI 运行时不做字段映射：toolProvider 返回什么，data 变量就是什么值" | 函数表路径：callTool 结果原样写入缓存（queryManager.ts:258-267），无字段操作 | **正确** | 无（与 A8 的 MCP 信封解包一并措辞） |
| E2 | §2.1 | "`$` 前缀是语言规范的一部分；data 不是关键字，只是常见命名" | `$name` 为 StateVar token（lexer.ts:306-326）；`data` 为普通 Ident 引用；query 声明必须是普通标识符（官方规则"Query results must use regular identifiers"，prompt.ts:205） | **正确** | 无 |
| E3 | §2.1 | "双向绑定：传给 Select/Input 的 value 槽" | react-ui Select/Input 的 value 槽标记 `reactive()`（Select/schema.ts:18；prompt 教学值参为末位位置参数）；`@Set/@Reset` 写回（builtins.ts:312-328） | **正确** | 无 |
| E4 | §12.1 | `useBinding(path)` hook 检测绑定失败并上报 | react-lang 全部导出核对（exports.ts）：useOpenUI/useRenderNode/useTriggerAction/useIsStreaming/useIsQueryLoading/useGetFieldValue/useSetFieldValue/useFormName/useSetDefaultValue/useStateField/useDataSources/useRendererQuery/useRendererPreview——**无 useBinding**。且成员访问缺字段**无任何运行时信号**：obj 为 null → null，数组 pluck 缺字段 → null，对象缺键 → undefined（evaluator.ts:252-261） | **错误** | §12.1 改为真实可行机制：① parse 期：`onParseResult` 的 `meta.unresolved`（引用名级）+ `meta.errors`；② 静态期：官方 `dataSources(parseResult)` 逐组件逐 prop 给出原始表达式文本（`expr: "now.revenue"`，packages/lang-core/src/parser/data-sources.ts:50-53，react-lang 的 useDataSources 包装，exports.ts:90）——对 expr 做白名单比对即可批量发现非法路径；③ 渲染期：正则无信号，只能靠 ①② 与 CI 用例兜底 |
| E5 | §8.1 | 校验器用正则 `/\b([A-Za-z_]\w*)\.([A-Za-z_][\w.]*)/g` 提取成员路径 | 正则会误伤字符串字面量与注释里的同形文本（如 `TextContent("data.rows.title")`）。官方 parser API 公开可做 AST 级校验：`tokenize`/`split`/`autoClose`/`parseExpression`/`walkAST`（lang-core index.ts:31-41、55；react-lang 再导出 createParser/createStreamingParser，exports.ts:43）；Member 节点含精确字段名 | **部分正确**（可用但低质量） | validateLang 改为：`split(tokenize(dsl))` → `parseExpression(stmt.tokens)` → `walkAST` 收集 `Member`/`Ref` 节点做白名单；或直接用 `dataSources()` 的 expr 文本 |
| E6 | §10.3 | "只存 DSL 文本，绝不存渲染 HTML；HTML 是死快照" | 与官方消息协议一致：buildMessage/parseMessage 持久化 DSL 文本 + context 状态快照（GenUIAssistantMessage.tsx:47-58 用 buildMessage 回写状态） | **正确** | 无 |
| E7 | §10.4 | `onStateUpdate={(snap)=>saveViewState(...)}` 保存视图状态 | onStateUpdate 在用户变更时触发（声明默认值不触发，useOpenUIState.ts:256-266；state.ts:155-163）；恢复需配对传 `initialState`（$ 前缀键入 bindingDefaults、其余为表单状态，useOpenUIState.ts:168-183） | **正确** | 文档应补充"打开收藏页时以 `initialState` 回放保存的快照"这半个闭环 |

### F. 语法/机制杂项

| # | 文档位置 | 原声称 | 源码实际情况 | 结论 | 修订建议 |
|---|---|---|---|---|---|
| F1 | §6.3 | `chart = LineChart(data.rows.day, [Series("Revenue", data.rows.revenue)])` 为"OpenUI 原生写法" | react-ui 库中 `LineChart` 为合法注册名（文件名 LineChartCondensed.ts，`defineComponent({name: "LineChart"})`，packages/react-ui/src/genui-lib/Charts/LineChartCondensed.ts:20；BarChart/AreaChart 同理）；签名 LineChart(labels, series, variant?, xLabel?, yLabel?, height?)；数组 pluck `data.rows.day` 合法（evaluator.ts:255-259） | **正确**（限 react-ui 库） | 保留，但注明库选择（见 D2） |
| F2 | §5 | 数据层模板/工具示例的 DSL 语法（4 参 Query、$声明、JSON defaults） | 全部合法：语句 `Ident|Type|StateVar = expr`（statements.ts:84-89）；`$name = "7"` 声明（parser.ts:150-153）；refreshAST 求值为数字 | **正确** | 无 |
| F3 | §11.3 mermaid | buildCacheKey / callTool / Action([@Run(data)]) / invalidate 语义 | 全部存在且语义相符（queryManager.ts:138-141、Renderer.tsx:283-302、useOpenUIState.ts:357-369） | **正确** | 无 |
| F4 | §4.4（表外）/§7 | 约束矩阵 S0–S12、CI 双用例、度量指标 | 属宿主侧设计，无 OpenUI API 声称；与官方能力不冲突（S3 约束解码与 vercel-ai-sdk `tool()`+zod 的 inputSchema 模式天然对齐，examples/agent-frameworks/vercel-ai-sdk/src/lib/tools.ts:4-38） | （设计项） | S3 的 `bind_column` enum 约束的是 tool-call 参数而非自由文本 DSL 字段，建议在文中说明这要求"模型经 tool-call 出草稿"或"本地二次编译"才能生效 |

### G. 布局（AgentInterface）

| # | 文档位置 | 原声称 | 源码实际情况 | 结论 | 修订建议 |
|---|---|---|---|---|---|
| G1 | 任务背景（demo 要求"左约 1/3 对话+右画布"） | （文档未直接声称布局 API，此处审计 demo 可行性） | 桌面端结构：`Container`(flex) → `SidebarContainer`（左栏 rail，默认 272px，CSS 变量 `--openui-agent-sidebar-width` 可覆盖+可拖，sidebar.scss:3、34；SidebarResizeEdge.tsx:16）+ `ThreadContainer`(flex:1)（内含 thread-wrapper：chat-panel + ResizableSeparator + detailed-view-panel，Thread.tsx:98-138；thread.scss:56-80）+ `Workspace`（右栏 artifact 列表，280px，workspaceSidebar.scss:3）。画布（DetailedView）激活时侧栏自动收起，**聊天面板被 JS 设为固定 420px**（INITIAL_CHAT_WIDTH=420 / MIN=420 / MAX=80% 容器宽，useDetailedViewResize.ts:29-31、64-70；宽度走 inline style，无 CSS 变量）。移动端(<768px)画布为全屏 overlay（Container.tsx:22-24） | （事实澄清） | "左约 1/3"：1280px 视口下 420px≈33%，默认即约 1/3，可直接采用；要精确比例需打开后经 ref 改 inline width，或用 slot 自绘布局（Workspace children 模式 C / Route）。方案若引用布局应写明"420px 固定 + 可拖 420px~80%"而非"1/3 比例" |

---

## 二、对队长预核对结论的独立复核（纠错与确认）

| 队长条目 | 复核结论 |
|---|---|
| 1. initialQueryResults 不存在 | **确认**。且补充：§10.6 的"作用域"表述同样错误（见 A5）——同实例换 response 会**复用**同 cacheKey 的缓存数据，非"不暴露遗留数据" |
| 2. Query 四参形式 | **确认**（B1） |
| 3. toolProvider 两形态 | **确认**（C1），补充 MCP 信封解包细节（A8） |
| 4. 官方提示词系统重叠 | **确认**（D1），并新发现 D3：文档"root 结束"与官方"root 首行"相反；D4：S1 与官方 Data Workflow 教学冲突需 additionalRules 覆盖 |
| 5. 组件名 | **部分纠正**：`LineChart`/`BarChart`/`AreaChart` **裸名是合法注册名**（defineComponent 的 name 字段，LineChartCondensed.ts:20），队长"无裸名 LineChart"结论有误；"无 Stat、无 Row"对 react-ui 库成立（但 Row 存在于 intelligent-ui）。根因是仓库三套库并存（D2），examples 确用 npm 包 `@openuidev/intelligent-ui-library`，但该包就在本仓库 `packages/libraries/intelligent-ui` |
| 6. 预取对应物 | **确认**：useQueryResultCache 是"预取/首屏复用历史结果"的真实对应物（A4）；另确认 vue-lang onServerPrefetch 不做数据预取 |
| 7. §10.6 作用域 | **纠正为错误**（A5）：真实行为是同实例缓存复用、跨实例隔离 |
| 8. useBinding | **确认不存在**（E4），并给出 dataSources/meta.unresolved 两条真实抓手 |
| 9. §4.4 camelCase | **确认错误**（D7）：snake_case 合法，真规则是大写开头=组件名 token |
| 10. field("title") | **确认不可行**（D5），补充三种写法的具体失败形态（静默 Ref/未知组件/未知函数） |
| 11. onStateUpdate/initialState | **确认正确**（E7），补充"恢复需 initialState"的缺口 |
| 12. builtin 清单 | **确认正确**（B7；builtins.ts:51-213、221-227） |
| 13. AgentInterface 布局 | **确认存在可拖分栏**（G1），关键补充：默认是 420px 固定而非比例，无 CSS 变量 |
| 14. mermaid API 名 | **确认**（F3），唯 initialQueryResults 错（A6） |
| 15. editMode 评估 | **建议纳入**（见下节） |

**editMode 专项评估（队长条目 15）**：官方已有完整"对话式修订"机制——`PromptOptions.editMode` 生成"只输出变更语句、按语句名合并"的教学段（prompt.ts:329-352、707-710），运行时配套 `mergeStatements(existing, patch, rootId)`：patch 语句按名覆盖、`name = null` 即删除、不可达语句自动 GC（packages/lang-core/src/parser/merge.ts:91-134；lang-core/react-lang 均导出）。对"AI 草稿→收藏固化"闭环价值：草稿期用户说"把标题改成 X"时，模型输出 1-10 条 patch 而非整树重生成，省 token 且 statementId 稳定（与校验器、projectionHash 都更友好）。**建议方案纳入**：初次生成走全量+校验修复，修订走 editMode+mergeStatements（对固化后的资产同理，Cloud 的 artifact 编辑流即此模式）。这与 S7 反思重试也兼容：重试轮可要求模型只输出补丁。

---

## 三、审查中发现的文档遗漏（队长未列出的新发现汇总）

1. **root 顺序错误**（D3）：§6.2"必须以 root = ... 结束"与官方流式约定相反，流式预览场景必须 root 首行。
2. **Select 参数序错误**（D6）：§6.3 示例绑定槽错位。
3. **正则校验器质量缺陷**（E5）：应换官方 tokenize/split/parseExpression/walkAST 或 dataSources。
4. **binding_miss 真实机制**（E4）：meta.unresolved + dataSources，运行时成员缺字段无信号。
5. **恢复视图状态的半个闭环缺失**（E7）：只写了 onStateUpdate 保存，没写 initialState 回放。
6. **"必然重新请求"的缓存注记**（B3）。
7. **三套组件库并存的事实**（D2）与 demo 选型建议。
8. **收藏固化的官方基础设施**：AgentInterface 的 artifact 体系（artifactRenderers 按 toolName/type 匹配 + parser/preview/actual，packages/react-headless/src/store/artifactRendererTypes.ts:62-119；ArtifactStorage 含 list/get/update/**pin/unpin**/delete/getQueryResults/putQueryResult，adapters/types.ts:118-151；Workspace 右栏 + ArtifactBrowserPage + ArtifactViewPage 的完整 UI）。"pin"字面就是"收藏"——demo 的收藏固化应优先复用该体系而非自建 db.published。
9. **官方 prompt 已含字段白名单雏形**：`renderToolsSection` 的 "CRITICAL: Use ONLY the tools listed above... Do NOT invent or guess tool names"（prompt.ts:544-546）与方案 §6.2 硬性禁止 2 同源，投喂式改造可直接借力。
10. **REST 持久化既有约定**：`restStorage({baseUrl})`（packages/react-headless/src/adapters/restStorage.ts:33-89：/get /create /get/:id /update/:id /delete/:id），demo 后端的线程/草稿存储可对齐该约定直接接入 AgentInterface。

---

## 四、OpenUI 既有可复用能力清单（按"既有能力优先"原则编制）

> 用户新原则：既有能力能满足的部分应遵从原作者方案微调，不平行自造。以下均为当前源码已验证存在且公开导出的能力，方案对应章节应改为"消费"而非"重造"。

| 能力 | 源码位置 | 对应方案章节 | 微调建议 |
|---|---|---|---|
| Query 四参（含 refreshInterval 轮询、缓存、去重、prevCacheKey 平滑换参、waitFor 查询链） | queryManager.ts 全文件；types.ts:257-274 | §10.4 动态行为表 | 直接使用；周期值由契约注入第 4 参 |
| toolProvider（函数表/MCP，稳定包装器） | Renderer.tsx:62-63、283-302；tools.ts:20-40 | §2.3/§10.4 | 动态页适配器装进函数表即可 |
| 静态渲染（无 provider → defaults） | queryManager.ts:234-236、429-431、473-478 | §10.2 草稿 | 草稿静态=不传 provider；fixture 可作 defaults 或 stub provider |
| 预取/历史结果复用 | useQueryResultCache.ts（react-ui cloud） | §10.5 | 若需"打开即有数"，仿其 ArtifactStorage.getQueryResults/putQueryResult 模式 |
| $绑定 + reactive 槽 + @Set/@Reset | builtins.ts:312-328；Select/Input schema | §2.1、§6.2 状态清单 | 直接使用 |
| @内置函数（Count/Sum/Avg/Min/Max/Sort/Filter/Round/Each/First/Last/Abs/Floor/Ceil） | builtins.ts:51-213 | KPI/图表派生列 | prompt 官方已教学（prompt.ts:175-189） |
| Mutation + @Run 刷新清单（halt-on-failure） | useOpenUIState.ts:353-369 | 写操作/手动刷新 | 直接使用 |
| 官方提示词管线 generateSystemPrompt/library.prompt + ToolSpec(inputSchema/outputSchema→默认值提示) + additionalRules/examples/toolExamples | prompt.ts:766-782；library.ts:108-129、311-320 | §6.2（替换 buildSystemPrompt） | 契约产物映射为 ToolSpec+additionalRules+toolExamples 投喂 |
| editMode + mergeStatements（对话式修订/补丁合并/GC） | prompt.ts:329-352；merge.ts:91-134 | （文档缺失） | 纳入草稿修订与固化后微调 |
| 消息协议 buildMessage/parseMessage（DSL 文本+状态快照持久化） | lang-core message；GenUIAssistantMessage.tsx:47-58 | §10.1/§10.3/§13#11 | 收藏资产可直接复用该形态 |
| onStateUpdate/initialState（$ 前缀拆分） | useOpenUIState.ts:162-183；state.ts:132-153 | §10.4 | 补"initialState 回放" |
| onParseResult（meta.unresolved/orphaned/errors + queryStatements AST） | types.ts:295-321 | S5/S10 | 校验器输入源 |
| onError（结构化 LLM 友好错误 + hint） | types.ts:188-207 | S7 反思重试素材 | 错误清单直接回灌 |
| dataSources（每组件每 prop 的表达式文本与来源） | data-sources.ts:50；exports.ts:90 | S5 校验/S10 binding_miss | 白名单比对 expr |
| 公开 parser API（tokenize/split/parseExpression/walkAST/createParser） | lang-core index.ts:31-55 | §8.1 校验器 | 替换正则 |
| AgentInterface（左聊天+右画布可拖、Workspace、artifact 浏览/查看页、slot 体系） | AgentInterface 目录；Thread.tsx:98-138；useDetailedViewResize.ts | demo frontend | 左≈420px 固定（≈1/3@1280px），右画布占余量 |
| artifactRenderers + ArtifactStorage（pin/unpin/getQueryResults…） | artifactRendererTypes.ts:62-119；adapters/types.ts:118-151 | "收藏固化"数据层 | 收藏=pin；固化资产=artifact（content 存 DSL） |
| restStorage REST 线程约定 | restStorage.ts:33-89 | demo backend | 后端端点对齐该约定 |
| 组件库×2 + 官方 promptOptions | openuiLibrary.tsx:281；intelligent-ui lib/library.ts:84；两套 prompt-options | demo 组件层 | 看板场景推荐 react-ui openuiLibrary |
| 流式解析器（增量、替换自动重置、容错 autoClose） | parser.ts:543-746 | 草稿流式预览 | root 首行约定 |

---

## 五、修订要点汇总（供文档改版执行）

**必须修改（错误项）**：A1/A3/A4/A5/A6/A7（initialQueryResults 全链路重写）、D2（组件清单按选定库重生成）、D3（root 首行）、D6（Select 示例参数序）、D7（标识符规则）、E4（useBinding → dataSources/meta.unresolved）、§10.6 作用域表述。
**应当修改（部分正确项）**：A2/A8（措辞）、B3（缓存注记）、B8（@ 标记）、D1/D4（官方管线投喂式改造 + S1 冲突的 additionalRules 覆盖）、D5（field 协议限定为 parse 前文本展开）、E5（校验器换官方 parser API）、E7（补 initialState 回放）。
**建议增补**：editMode+mergeStatements 修订闭环；artifact 体系（pin/unpin）作为收藏固化底座；restStorage 对齐；G1 布局事实（420px 固定，非比例）。

**审查声明**：本报告仅核对设计方案与源码的一致性并给出修订建议，未修改设计文档本身。全部行号可在当前工作区复核；如后续源码演进，请以最新 `文件:行号` 为准重新抽样验证。
