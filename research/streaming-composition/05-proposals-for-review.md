# 05 · 方案审核稿：OpenUI 流式渲染两大命题的多套方案（供用户审核）

> **文档定位**：本文是审核稿，不是终稿。基于四份调研笔记综合（[01-openui-audit.md](01-openui-audit.md)、[02-a2ui-ava-audit.md](02-a2ui-ava-audit.md)、[03-industry-genui.md](03-industry-genui.md)、[04-adaptive-layout.md](04-adaptive-layout.md)），就两大命题各给出 4 套方案、对比矩阵与初步推荐。**最终选型由用户决定**；用户审核反馈后（由 captain 转达）再产出终稿。
> **证据约定**：本地仓库结论标注 `文件路径:行号`（已在 01/02 审计中逐条核对，本文另抽查了关键锚点）；业界结论标注 URL 或调研笔记章节。技术名词保留英文。
> **术语**：Q1 = 命题①（组件亲和性/反亲和性决定嵌套组合）；Q2 = 命题②（按业务与组件默认尺寸自适应布局，重点图表类）。G1–G10 = 01 审计的差距清单编号。

---

## 一、OpenUI 现状小结（含两命题的现状差距）

**架构事实：布局是 CSS 的副产品，OpenUI 没有布局协调器。** OpenUI Lang 是行导向语句流：语句完成即不可变（`spec/language.md` L330），`root = Stack([...])` 先声明、子组件名字引用后到（hoisting），unresolved 引用从数组中**剔除**而非占位（`spec/language.md` L334 "No placeholders"——本文已核对原文）。每个 chunk 到达后 `useOpenUIState` → `buildResult` 重建整棵 ElementNode 树 → `Renderer` 用 `rendersSame` 深比较 memo 跳过未变组件（`packages/react-lang/src/Renderer.tsx` L174–L236）。**但 memo 只跳过 React 重渲染，不阻止 CSS reflow**：父容器 children 数组一变，flex 重排、图表经 ResizeObserver 重绘（`packages/react-ui/src/components/Charts/hooks/core/useContainerSize.ts` L13–L39）。渲染层不做任何布局计算、测量或调度（01 §2.1）。

**Q1 现状：亲和性已是机器可读的类型约束，反亲和性只是 prompt 文本。** 亲和的载体是 Zod 槽位白名单——`.ref`/`z.union` 定义"这个槽位允许哪些子组件"（`packages/lang-core/src/library.ts` L37–L97），签名序列化进系统 prompt（`content: (Stat | TimeSeries | Donut | ...)[]`），并由 `validation.ts` 的 type-mismatch 剪枝强制（03 §四；01 §4.2）。反亲和（"NEVER nest Form inside Form"、"图表必须进 Card"）只存在于 description/notes 文本，解析层不强制（01 G1–G4）。**没有** `allowedParents`/`allowedChildren` 等独立声明、没有横向规则（深度上限、跨槽位互斥）、没有渲染期组合校验 hook；dashboard 库 23 组件的大 union 平铺打印，无分组语义（01 G2）。

**Q2 现状：语言层零尺寸语义，组件默认尺寸是渲染层私有知识。** 文法与保留名表无任何 width/span/columns（01 §1.2）；主库 Stack 只有 direction/gap/wrap，`Card` 是 `flex: 1; min-width: 0` 均分（`packages/react-ui/src/genui-lib/Card/index.tsx` L46，已核对）——行内多卡**只能均分**，表达不了 2/3+1/3。图表默认高 296px（`packages/react-ui/src/components/Charts/utils/constants.ts` L18，已核对）、宽度等于容器宽；**饼图没有 height prop 且自撑方形**（clamp 150–500px，`useCategoricalChartOrchestrator.ts` L86–L96），intelligent-ui 自己承认 "pie and donut ignore height and size themselves"（`packages/libraries/intelligent-ui/src/lib/Chart/index.tsx` L75）——"半屏柱状图 + 方形饼图 = 大片留白"的直接来源。仓库内唯一例外是 `packages/libraries/dashboard`：Width 枚举（quarter..full）映射 12 列 SPAN、`fillLines()` 不满行补列（`Row.tsx` L54/L69，已核对）、行高按内容推断、流式 sheen 占位、prompt 教学（`examples.ts` L13 的 `Card("Revenue", [TimeSeries...], "two-thirds")` + `Card("Revenue by channel", [Donut...], "third")` 同行——**就是"柱 2/3 + 饼 1/3 合一"的官方示范**）——但这套词汇**未回移主库**，两套并存不互通（01 §3–§4，G5–G10）。

**对标物一句话**：a2ui 把组合约束做成协议级一等公民（`allowedParents`/`allowedChildren` + `UNALLOWED_PARENT/CHILD` 错误码 + 占位符原地升级 + cascade 图搜索，02 §1.2–1.3；03 §三）；AVA 把尺寸全部交给容器 CSS（`.plot{height:clamp(285px,46vw,410px)}`、pie 专用 `aspect-ratio:1.5`、pair 两列 grid、密度超限降级表格、每图带 fallback 表，02 §2.3–2.5）；业界仪表盘有成熟的"插入即重排"机制（Grafana 24 列负重力/Auto grid、Metabase 按类型默认尺寸表 pie 12×8 + autoplace、react-grid-layout verticalCompactor、gridstack top gravity，04 §2、§4.1）；图表库有按类型默认宽高比的先例（Chart.js 径向图 aspectRatio=1、其余=2，04 §1.3）。

**一个需要先澄清的事实**：本仓库代码 grep 确认**无 ECharts**（唯一图表实现是 D3 自研 + dashboard 库的 recharts@^3.8.0，01 §0）。用户命题中的"ECharts 类图表"按"**容器驱动型图表**"理解——其尺寸模型（容器决定、手动 `resize()`、无内置宽高比）与 ECharts 完全同构（04 §1.1）。下文所有方案以图表库无关的容器契约设计，若未来真接 ECharts wrapper 同样适用；此理解是否正确**请用户确认**（见 §六 D10）。

---

## 二、Q1 方案：组件亲和性/反亲和性决定嵌套组合（4 套）

### 方案 Q1-A：组件库静态亲和元数据，三端联动（库声明 → prompt 序列化 → 运行时校验）

**核心思路**。在 `defineComponent`（LibrarySpec 层）新增**可选**声明字段：`allowedParents?: string[]`（含保留根名，对标 a2ui 的 `Surface`）、`allowedChildren?: string[]`（或按 OpenUI 习惯命名 `slotConstraints`/`compat`，命名待定）。`generatePrompt` 把约束序列化为**结构树/映射表**附加到 Component Signatures（不是散文本规则）；lang-core 的 streaming validation 在每个 chunk 逐边校验父子关系，违规产生结构化错误码（对标 `UNALLOWED_PARENT`/`UNALLOWED_CHILD`），进既有 `onError` → Gateway 流内修复 → Autofix 回路（03 §4.3）。缺省 = 允许（向后兼容，a2ui 同款默认）。

**业界依据**。
- A2UI v1.0 协议把 `allowedParents`/`allowedChildren` 做成 catalog JSON Schema 的正式字段（2026-08 合入 PR #2155），渲染器运行时逐边校验、错误回传 agent 自纠，agent 侧（Python validator）同步预校验（https://a2ui.org/specification/v1.0-a2ui/ ；https://github.com/a2ui-project/a2ui/pull/2155 ；本地源码 `D:\MyCode\OpenSource\a2ui` 的 `typescript/core/web_core/src/state/validation-helpers.ts:369-434`，见 02 §1.2）。
- a2ui 的设计动机直接适用：**扁平 ID 引用模型无法用 JSON Schema 表达嵌套约束，所以约束做成组件目录级元数据 + 运行时图校验**（`specification/v1_0/docs/evolution_guide.md:34,51-53`，02 §1.2）。OpenUI 虽是树形语法，但"独立于 prop 类型的父向约束"同样缺位。
- shadcn/ui 2026-04 Composition 结构树（"help you and your agents build correct UI … avoid invalid nesting"，LLM "fewer missing wrappers, fewer wrong hierarchies"，https://ui.shadcn.com/docs/changelog/2026-04-component-composition ）证明**结构树形式喂模型优于散规则**（03 §7.1）。
- 学术侧明确主张"permissible/non-permissible configurations 应作为组件库的 AI 可读部分"（https://dl.acm.org/doi/pdf/10.1145/3828157.3828780 ，03 §八）。
- OpenUI 自己的 `.ref`/`z.union` 已是"槽位级亲和"（03 §四）——本方案是它的补全：纵向已有，补**父向与横向**。

**在 OpenUI 的落地层次**：组件库（`packages/lang-core/src/library.ts` 的 defineComponent 扩展 + 各库声明）＋ prompt（`packages/lang-core/src/parser/prompt.ts` 签名区）＋ lang-core（`validation.ts` 新校验规则）。react-lang 无需改动（校验在 lang-core 层完成）。spec/prompt.md 需补文档。

**优点**：单一真相源、三处消费（schema→prompt→校验），这正是业界共识做法（03 §十二.2）；可选字段向后兼容，老库零迁移；错误码进既有纠错回路，闭环现成；声明式可测试（a2ui 有 conformance 测试可参照，02 §1.2）。
**缺点**：布尔集合成员，表达不了语义/加权亲和（"饼图与柱状图互换性好"这类知识放不下，03 §十一.2）；需要防 a2ui 踩过的两个坑——React 渲染器静默丢弃约束（issue #3533）、忽略 catalogId 命名空间（#3514）——**跨端一致性测试必须做**（03 §十一.6）；prompt token 有增量（可用 componentGroups 分组压缩）；写规则本身是内容工程。
**适用场景**：设计系统规则明确的官方库/业务库（"图表必须进 Card""KPI 不进 Tabs""Modal 禁全宽 Table"）；需要强保证的组合规则。
**工作量粗估**：10–20 人日（字段 + 序列化 + 校验 + 跨端测试）。
**覆盖 gap**：G1（反亲和机器可读）、G2（部分：分组化）、G3（部分：父向约束）。**短期可落地**。

### 方案 Q1-B：语言/规范层结构约束（横向规则与结构 schema）

**核心思路**。两个子路线：**B1 语法糖**——语言层增加"结构条件化属性"或 onlyIn 装饰语义（a2ui `Weight` 的先例：仅在直接父级为 Row/Column 时有效，`catalogs/basic/v1/catalog.json:1219-1223`，02 §1.4）；**B2 结构 schema**——LibrarySpec 增加 containment path / 结构规则对象（深度上限如 "Card 嵌套 ≤2"、跨槽位互斥如 "Table 不得出现在 Modal 内"、兄弟规则如 "同类图表 ≥2 时自动并排"），校验器在树级别执行。这解决 `z.union` 的组合爆炸：横向规则不可能靠枚举所有可能子类型表达（01 G3；03 §十一.3）。

**业界依据**。
- OpenUI 语言现状：文法只有值/表达式/组件调用，布局与组合语义全靠组件 props（01 §1.2）——横向规则在语言层**无处安放**，这正是 G3 的根因。
- a2ui cascade router 证明结构约束可以作为**生成搜索空间**：`_build_parent_to_children_edges` 按约束构建合法父子边、BFS 算到根的距离、剪枝后向上闭合 + "结构地板"保底（`python/a2ui_agent_experimental/.../cascade/router.py:455-494,675`，02 §1.3）——若 OpenUI 未来要做"组件未到齐就规划嵌套"，此图模型可直接借鉴。
- 学术"Bound the AI design space"（同上 URL）与 Design System-Compliant UI Generation 的 registry-based 策略对比（https://dl.acm.org/doi/10.1145/3772363.3798616 ，03 §八）。

**在 OpenUI 的落地层次**：spec（`spec/language.md` 语义/文法修订）+ lang-core（parser/validation）。侵入性最高，涉及 spec 版本演进（1.0/1.1 → 下一版）。

**优点**：唯一能表达**横向规则**（深度/跨槽位/兄弟关系）的层次；静态可分析、可 lint、可做组合合法性静态检查；为 Q2 的"布局意图"提供结构基础。
**缺点**：业界**无先例**（生成式 UI 语言做语法级组合约束，03 §十一.1——a2ui 是 per-type 列表、OpenUI 是 per-slot 类型，无人做语言层）；spec 演进成本高、有 breaking 风险、需生态同步；短期收益低于 Q1-A/D。
**适用场景**：**长期演进**；官方核心库需要强保证时；确要构建"生成前合法性搜索"时。
**工作量粗估**：20–40+ 人日（含 spec 流程与版本管理）。
**覆盖 gap**：G3（横向规则）、G4（渲染期校验的规范基础）。**长期演进**。

### 方案 Q1-C：流式渲染后处理 normalizer / 校验层（可插拔规则 + 修正/降级）

**核心思路**。不动语言与库定义，在 react-lang 的 `buildResult`/`evaluateRoot` 之后加一个**可插拔的结构 normalizer pass**：宿主或库注册规则（声明式或谓词函数），流式增量执行；动作不止"拒绝"，还有**移动**（把直接放 root 的 inline 块自动包进 Card）与**视觉降级**（不剪枝、降样式）。违规产生 onError 结构化事件，复用 Gateway/Autofix 让模型自纠。注意实现位置：改写发生在**渲染树**（ElementNode 之后）而非模型语句层，才不违反"completed 语句不可变"（`spec/language.md` L330）与"流式等于批解析"（L338）。

**业界依据**。
- assistant-ui 的样式层反亲和："A card inside another card stays plain, so a module never nests a second panel"——用 CSS 降级实现反亲和，低成本（https://www.assistant-ui.com/docs/tools/generative-ui.md ，03 §5.1）。
- OpenUI Gateway 已有官方位置："validates generated OpenUI Lang against these component definitions and **corrects schema violations in the stream**"（https://www.openui.com/docs/openui-lang/defining-components ，03 §4.3）——本方案是把"修正"从内置校验开放为可扩展层。
- a2ui 渲染器运行时校验 + error 消息回报（02 §1.2；03 §三）。
- 03 §十二.3 的判断："视觉降级优于硬拒绝"——对"图表不进深层 Card"这类规则，降级展示比丢弃体验更好。

**在 OpenUI 的落地层次**：renderer（`packages/react-lang` 新增 pass/hook）为主；库提供默认规则集。不改 spec、不改 lang-core 核心语义。

**优点**：侵入性最低（零语言改动）；可 opt-in 渐进启用；能"修正"而非仅拒绝；宿主可注入业务规则（正好承接 G9 的"业务语义→布局策略"宿主侧表达）；与 Q2-C 共用基建。
**缺点**：模型不知情——prompt 不变则违规持续发生，永远依赖兜底（token 浪费 + 修正瞬间的视觉跳动）；树改写必须在 `rendersSame` memo **之前**完成，否则 memo 命中旧树（01 §2.1 的 memo 机制是双刃剑）；规则若与 Q1-A 声明重复，有两处维护风险。
**适用场景**：快速落地（周级）；宿主业务规则多且不想动核心；作为 Q1-A 的过渡层或补充层。
**工作量粗估**：5–15 人日。
**覆盖 gap**：G1（运行时强制）、G4（渲染期干预）。**短期可落地**。

### 方案 Q1-D：prompt 结构化组合知识（Composition 树 + Item→Group 映射表）

**核心思路**。零机制改动，纯内容工程：为每个组件组写 **Composition 结构树**（shadcn 形式）与 Item→Group 强制映射表进系统 prompt；把现有散落的反亲和文本（"NEVER nest Form inside Form"、`packages/react-ui/src/genui-lib/openuiLibrary.tsx` L217 等）收编为结构树；图表类组件按 AVA 五字段（features/useCases/dataRequirements/limitations）补写**limitations 负面知识**（"饼图类别>5 不适用"这类）。

**业界依据**。
- shadcn/ui 官方 skill 的 `composition.md` 规则：`SelectItem`→`SelectGroup`、`DropdownMenuItem`→`DropdownMenuGroup` 等成文映射表，"Items always inside their Group component"（https://github.com/shadcn-ui/ui/blob/3f0c4acdb926c227e3d39f500802815f8de261c3/skills/shadcn/rules/composition.md ，03 §7.1）。
- OpenUI 官方 Reliability 数据：**单条 prompt 规则曾提升一个模型 completion rate 13 个百分点，而一个错误示例导致两位数回退**（https://www.openui.com/docs/openui-lang/reliability ，03 §4.3）——高杠杆高风险，所以要用结构树（shadcn 量化验证过）而非散规则（03 §十一.5）。
- AVA `chartDefinitions` 五字段喂 advisor prompt，limitations 即反亲和负面知识（`D:\MyCode\OpenSource\AVA` 的 `src/visualization/vis.ts:7-229`，02 §2.1）。
- OpenUI `componentGroups` 已有雏形："Form with FormControl, Input, Select"（01 §4.2）。

**在 OpenUI 的落地层次**：prompt（generatePrompt 内容）+ 组件库 description 改写。零代码机制改动。

**优点**：最快见效（天级）；对模型行为最直接；无兼容性风险。
**缺点**：**无保证**（不校验，违规照样能过）；prompt token 成本；规则写错直接回退（reliability 数据的反面）；需要纪律维护（散规则腐化风险）。
**适用场景**：短期快赢；与 Q1-A 组合成"**引导（D）+ 校验（A）**"双层——业界（shadcn + OpenUI 自身）的默认组合拳。
**工作量粗估**：2–5 人日。
**覆盖 gap**：G1（软约束）、G2（结构化分组）。**短期可落地**。

---

## 三、Q2 方案：自适应尺寸与后到合并（图表类重点，4 套）

> 四套方案按层次正交：**D 是组件层地基，A 是声明层，B 是引擎层，C 是修正层**。可单用、可组合。

### 方案 Q2-A：组件默认尺寸元数据 + 语义宽度声明（声明层）

**核心思路**。LibrarySpec 为每组件增加**尺寸元数据四元组**（04 §5.1 业界合成）：默认跨度（栅格列）、理想宽高比（径向图 1、其余 2——Chart.js 先例）、语义化最小宽（离散类目数 × 20px——Vega-Lite step 先例）、高度单位/档位（Grafana 30px/行 或 168/320/512 档位）。主库布局容器从 dashboard 库**回移** Width 枚举 + `fillLines()` 不满行补列 + orphans 响应式降级（或给 Stack 加 span 词汇，二选一待决策）；Card/图表组件携带默认 width；prompt 把尺寸规则写给模型（dashboard Row description 的教学式写法是仓库内现成范式，`packages/libraries/dashboard/src/lib/structure/Row/index.tsx` L13–L15）。

**业界依据**。
- **仓库内已有完整参照实现**（这是四套 Q2 方案中"现成度"最高的）：dashboard 的 Width 枚举 + SPAN 12 列映射 + `fillLines`（`packages/libraries/dashboard/src/components/structure/Row/Row.tsx` L54/L69，本文已核对）+ 行高按内容推断 + 流式 sheen（01 §3.2）。
- Metabase 24 列 + 按类型默认尺寸表（**pie 12×8**、scalar 6×3、table 12×9）+ autoplace + "每行填满"自检规则（https://github.com/metabase/metabase/blob/e2b9d08291bff806cfcf4f92e4d3e9a30ca37961/resources/mcp/v2/skills/dashboard-layout/SKILL.md ，04 §2.5）。
- Superset 12 列 + 默认图表 4 列 × 50 单位（=400px）+ AI 生成"每行 2 图"策略（https://github.com/apache/superset/blob/cdb6c8e0c90aacbe0f9c998a7f580d9daf00859b/superset/mcp_service/dashboard/tool/generate_dashboard.py ，04 §2.4）。
- Chart.js aspectRatio 按类型默认（https://www.chartjs.org/docs/latest/configuration/responsive.html ，04 §1.3）；Vega-Lite 离散宽度 = 类目数 × 20px（https://vega.github.io/vega-lite/docs/size.html ，04 §1.4）。
- a2ui `Weight` 的"结构条件化比例尺寸"（仅在 Row/Column 直接子级有效，02 §1.4）——宽度属性应绑定容器类型声明。

**在 OpenUI 的落地层次**：组件库（schema + Row/Grid 容器实现，主要是回移改造）+ prompt（教学文本）。renderer 基本不动。

**优点**：仓库内已有全套参照，**回移而非发明**，风险低；模型可预测、可教学（dashboard 示例已证明模型能学会 two-thirds+third）；edit 模式天然友好；元数据机制与 Q1-A 同构（一套声明设计两处用）。
**缺点**：**不解决"后到"**——模型若没把两图写进同一容器，声明再好也不合并（这正是需要 Q2-B/C 的原因）；依赖模型自觉 + prompt 质量；主库 Stack 与 dashboard Row 两套词汇需要统一决策；需先定 12 vs 24 列口径（§六 D5）。
**适用场景**：静态/批式生成、edit 模式、作为 Q2-B 的声明基础。**短期可落地**。
**工作量粗估**：10–15 人日。
**覆盖 gap**：G5（宽度语义）、G6（尺寸元数据）、G8（统一尺寸契约）、G9（部分）。

### 方案 Q2-B：流式栅格打包引擎（引擎层，renderer 端布局协调器）

**核心思路**。新增"流式布局协调器"（react-lang 层或库层高阶容器）：容器维护栅格状态（列数、行高档位），子元素语句完成时执行**五步决策**（04 §5.2 合成）：① 查当前行剩余跨度 → ② 剩余 ≥ 后到组件默认跨度则同行填充（autoplace 语义）→ ③ 不足则收缩"可缩组件"（已渲染宽 > 语义最小宽，Grafana repeat 自动调宽先例）或换行（Superset "宽度必须适配同行剩余空间，否则换行"规则）→ ④ compaction 消洞（**只动几何、不动 DOM 顺序**，CSS Grid 规范的可访问性警示）+ 行高对齐（取 max 或档位，Grafana Match row heights 默认开）→ ⑤ 统一触发图表 `resize()`（节流，防动画坑）。

**关键设计点（OpenUI 特有的机会）**：利用 root/Row 语句 children 数组的**声明长度**做槽位预留——`chartsRow = Stack([barCard, pieCard])` 这条语句完成时数组里两个名字还是 unresolved，目前 `buildResult` 直接剔除（01 §1.3.5）；若渲染器在剔除**前**记录"声明槽位数"，容器即可渲染 N 个 sheen 槽位（dashboard 的 `Card.tsx` L20–L72 streaming sheen 机制现成）——"先满宽后挤半宽"的跳动从根上消除。这不需要改 spec：L334 约束的是**语言层**不做占位，dashboard 已证明**库层**可以做（01 §3.2.6）。

**业界依据**。
- 仪表盘"插入即重排"五机制：Grafana 负重力/Auto grid/repeat+maxPerRow、Metabase autoplace、RGL verticalCompactor、gridstack top gravity + addNode repack（04 §2.1–2.3、§4.1，URL 见各节）。
- a2ui 占位符 + 原地升级 + `pendingParents` Map（"not-yet-arrived components appear as placeholder nodes and are upgraded in place"，`typescript/core/web_core/src/resolution/node-resolver.ts:84-88`，02 §1.1）——**"后到组件原地并入"的协议级先例**。
- 复杂度控制：RGL 经典压缩 O(n²)（3000 随机项 2.7s）→ 空间索引提升 10–43 倍（https://github.com/react-grid-layout/react-grid-layout/pull/2351 ，04 §2.1）；a2ui 增量校验 O(n²)→O(n)（02 §1.2）。
- 流式渲染稳定性：streamdown 块级 memoization + 稳定 key（每 token 成本≈常数）+ **PR #584 教训**（memo 等价判断不能用源位置代理）（https://streamdown.ai/docs/memoization ；https://github.com/vercel/streamdown/pull/584 ，04 §4.2）——引擎重排必须保持 OpenUI `rendersSame` 的结构比较语义。
- Grafana Assistant + Auto grid："AI 只产面板、布局交给 Auto grid"的官方分离范式（https://grafana.com/docs/grafana/latest/visualizations/dashboards/build-dashboards/create-dashboard/ ，04 §3.3）。

**在 OpenUI 的落地层次**：renderer（react-lang 新增协调 pass/组件）+ 组件库（高阶容器）。侵入 renderer 较深。

**优点**：**唯一正面解决"后到合并"的常驻机制**；模型少操心布局（Grafana Assistant 范式）；对模型漏写宽度的场景也能兜底；声明槽位预留让流式体验质变。
**缺点**：renderer 侵入最深；"重排-跳动-memo"三角需要精心设计（已读内容稳定性 vs 不留白的权衡，04 §5.3）；图表 resize 动画坑（vue-echarts 初次 0 尺把动画拉到最终帧，https://www.volcengine.com/article/3955151 ，04 §1.1）；槽位预留与 spec 的关系需明确定位（库层扩展 vs spec 修订，§六 D8）。
**适用场景**：**核心目标场景**——对话式流式 BI/看板生成，"柱图先到半屏、饼图后到"的真实流态。**中期落地**。
**工作量粗估**：20–40 人日。
**覆盖 gap**：G7（后到占位/再平衡）、G10（流式布局稳定性）。

### 方案 Q2-C：后处理合并 pass / 编辑重写回路（修正层）

**核心思路**。两个变体：**C1 树改写 pass**——在 buildResult 之后对 ElementNode 树做"布局意图推断"：识别"孤儿半宽图表卡"（某行只有一个 half 宽 chart 卡）+ 后到的半宽图表 → 自动挂进前一行的父容器（改 children 数组），行内重跑 `fillLines` 再平衡；与 Q1-C 的 normalizer 共用基建（同为渲染树 pass）。**C2 edit-loop**——检测到留白/孤儿时生成一条修复指令，通过**既有 edit merge** 重发 root/Row 语句（`mergeStatements` 同名替换，`packages/lang-core/src/parser/merge.ts` L91–L133），整行 children 一次到位——与 assistant-ui spec mode 的"校验问题回传修复"同构（03 §5.1）。

**业界依据**。
- OpenUI edit merge 机制现成（`spec/language.md` §7 L468–L479；01 §1.5）——**给 root 增加新兄弟本来就需要重发 root 语句**，C2 只是把这个动作自动化。
- AVA 的"复合原语化"：`pair`（两图并排是规格级 block）+ `companions`（主图语义配伴生）+ `dual-axes`（柱线合一在数据契约层有显式类型）（`skills/ava/scripts/report/report.mjs:712-747,965-968`，02 §2.3/2.5）——"合并"应是原语/规则动作，不是模型手写 CSS。
- streamdown remend：流式不完整语法的治愈预处理器（04 §4.2）——"后处理修复流"的思想先例。
- React Suspense 的原位替换（fallback → 内容，https://react.dev/reference/react/Suspense ，04 §4.2）。

**在 OpenUI 的落地层次**：renderer pass（C1）或宿主 agent 层（C2）。不动库语义。

**优点**：C1 不动库语义、可 opt-in、与 Q1-C 一套基建；C2 复用既有 edit 机制与模型纠错回路（OpenUI 独有的"编辑面"优势）；见效快。
**缺点**：C1 的启发式"何时该合并"难写对（**错误合并比不合并更糟**——语义无关的两图强行并排会误导阅读）；树改写与流式增量语义的交互要小心；C2 有额外一轮模型调用延迟与不可控性。
**适用场景**：不想引入常驻引擎的渐进路线；Q2-B 的前身或降级版；edit 模式增强。**短期（C2）到中期（C1）**。
**工作量粗估**：C1 10–15 人日；C2 5–10 人日。
**覆盖 gap**：G7（部分）、G10（edit 模式下）。

### 方案 Q2-D：图表组件容器契约（组件层，aspect 三分法）

**核心思路**。所有图表组件（含未来 ECharts wrapper）实现统一容器契约——**"高度走协议、宽度走容器、比例兜底、密度降级、失败回表"**：
1. 暴露 `height`（默认档位 296，或对齐 Grafana 168/320/512 档位）+ 可选 `aspectRatio`（类型默认：径向图 1、其余 2——Chart.js 先例）；
2. **宽度永不暴露给模型**；容器 ResizeObserver → `resize()`（ECharts 手动 resize / wrapper autoResize 默认 true 同构语义，04 §1.1）；
3. 0 宽兜底：容器测得 0（flex 流式插入瞬间）用 FALLBACK_WIDTH 400px 先渲染、测得后自动重渲染（a2ui VegaChart `vegaChart.ts:35,545-587`，02 §1.5）；
4. **饼图改造**：废弃"自撑方形"，改用 CSS `aspect-ratio` 预留空间（AVA pie `aspect-ratio:1.5` 或 Chart.js 语义 1:1，二选一待决策），从根上消除"半屏柱 + 方形饼"的留白；
5. 密度超限自动降级：类目 >18 / 系列 >6 / 柱 >24 根 → 渲染表格 + 理由（AVA `report.mjs:640-653`，"phone 宽度每列约 2px"校准，02 §2.4）；
6. 渲染失败 fallback 数据表（AVA `report.mjs:776-798`，02 §2.5）——图表库加载失败不留白块。

**业界依据**。
- a2ui VegaChart 三策略全套：Agent 只控 height（默认 290）、宽度 `width:'container'` + `autosize:fit`、facet 图按数据量自算（bar 每类目 25px / point 40px）（`catalogs/vegachart/v1/catalog.json:9-26` + `vegaChart.ts:190-314,366-411`，02 §1.5）。
- AVA 报告 CSS：`.plot{height:clamp(285px,46vw,410px)}` 流式高度、`[data-chart=pie]{aspect-ratio:1.5}` 类型化比例、pair 内统一 290px 对齐基线（`skills/ava/scripts/report/report.mjs:749-773`，02 §2.3）。
- Chart.js：`responsive`/`maintainAspectRatio` 默认 true，径向图 aspectRatio=1（https://www.chartjs.org/docs/latest/configuration/responsive.html ，04 §1.3）；"maintainAspectRatio:true + 饼图 → 底部大片空白"的坑及解法（https://www.volcengine.com/article/4493792 ，04 §1.3）。
- ECharts：尺寸完全由容器决定、resize 手动（https://echarts.apache.org/handbook/en/concepts/chart-size/ ，04 §1.1）；echarts-for-react autoResize 默认 true（https://github.com/hustcc/echarts-for-react/pull/490 ）；react-use-echarts ResizeObserver 每帧至多一次 + 节流（https://www.npmjs.com/package/react-use-echarts ）。
- VGV 生产经验："LLM 选组件定尺寸，widget 自负内部布局"（https://verygood.ventures/blog/genui-across-devices/ ，03 §5.5）。
- 反面教材就在本仓库：intelligent-ui "pie and donut ignore height"（`packages/libraries/intelligent-ui/src/lib/Chart/index.tsx` L75，注释 L85–L87 承认溢出问题，01 §3.3）。

**在 OpenUI 的落地层次**：组件库 only（`packages/react-ui/src/components/Charts/` 与 genui-lib 图表 schema）。renderer 零侵入。

**优点**：侵入最低、**立即可消两大痛点**（饼图方形留白、容器 0 尺塌陷）；对流式天然友好（组件自适应，无需协调）；图表库无关（ECharts wrapper 同样适用）；是其他三套方案的地基——容器契约不满足，A/B/C 的尺寸计算全部落空。
**缺点**：**不解决跨组件合并**（每张图各自好看，但仍可能各占一行留白）；ECharts 类需要容器有确定高度（其"容器决定尺寸"的特性决定了高度必须由外层给）；饼图 aspect 值（1 vs 1.5）需要视觉决策。
**适用场景**：**打底必做**，短期第一优先。**短期可落地**。
**工作量粗估**：5–10 人日/图表家族。
**覆盖 gap**：G6（尺寸元数据进组件）、G8（统一尺寸契约）。

---

## 四、必答题：『后到的饼图与前面占半屏的柱状图能否合一？』

**结论：能，且分三种模型行为情形、三条可行路径（按侵入性递增）。OpenUI 的名字引用 + hoisting 机制对此有天然优势——业界至今没有"后到组件并入已渲染布局"的公开方案（03 §十一.7），OpenUI 有机会做先例。**

### 情形一：模型"声明先行"（OpenUI prompt 已教 root 先行，`prompt.ts` L358）——低改动路径（短期）

模型写出 `chartsRow = Stack([barCard, pieCard], "row", ...)`：**容器语句先完成，数组里两个名字 unresolved**。现状是 `buildResult` 剔除 unresolved（`spec/language.md` L334）→ barCard 语句到达先渲染（flex:1 独占行宽）→ pieCard 到达后两卡 50/50 reflow。**合一其实"已经发生"**（`benchmarks/samples/dashboard.oui` L21–L29 的 BarChart 卡 + PieChart 卡并排正是当前默认形态），但有三个缺陷：无槽位预留（跳动）、比例只能均分（flex:1）、饼图方形（留白）。修复三件事，**都不需要改 spec**：
1. **槽位预留**：渲染器在剔除 unresolved 前记录"声明槽位数"（数组长度），容器渲染 N 个 sheen 槽位——dashboard 的 `Card.tsx` streaming sheen 机制直接复用（`packages/libraries/dashboard/src/components/structure/Card/Card.tsx` L20–L72，01 §3.2.6）。spec L334 约束语言层不做占位（"not shown as a hole or skeleton"），库层 sheen 已是既成事实的合理绕行；若要渲染器原生支持，则涉及 spec 讨论（§六 D8）。
2. **比例语义**：回移 Width 枚举（Q2-A），模型写 `Card("Revenue", [BarChart...], "two-thirds")` + `Card("Share", [PieChart...], "third")`——dashboard `examples.ts` L13 的官方示范原文（已核对：`Card("Revenue", [TimeSeries...], "two-thirds", "USD"), Card("Revenue by channel", [Donut...], "third", "USD")` 同一 Row）。
3. **饼图比例**：Q2-D 的 aspect 契约，饼图半宽槽内按比例预留，不再方形自撑。

依据：`spec/overview.md` L140（"A name with no statement yet is unresolved. That means 'not yet', not 'error'"——**语言语义上就预期了后到**）；01 §1.3.5、§3.2.6；02 §1.1（a2ui 占位原地升级先例）。

### 情形二：模型没写进同一容器（后到组件是独立新兄弟）——引擎/修正路径（中期）

后到饼图作为 root 的新兄弟或独立 Row 到达。**Q2-B 引擎**五步决策（04 §5.2，业界依据齐全）：
1. **触发**：后到组件语句完成 → 查当前行剩余跨度（半屏柱已占 12/24 列）；
2. **判定**：剩余 12 ≥ 饼图默认跨度 12（Metabase pie 12×8 先例）→ **同行填充**（Metabase autoplace "旁边"语义）；
3. **不足时**：已渲染柱是"可缩组件"（宽 > 语义最小宽 = 类目数×20px，Vega-Lite step）→ **收缩柱图再填**（Grafana repeat 自动调宽 + min-width 语义）；否则换行（Superset "宽度必须适配同行剩余空间，否则换行"规则）；
4. **重排**：compaction 只动几何不动 DOM 顺序（CSS Grid §4 可访问性警示）；行高对齐取 max 或档位（Grafana Match row heights 默认开）；
5. **刷新**：统一 `chart.resize()`（echarts-for-react autoResize / react-use-echarts 节流），警惕 0 尺动画坑。

**Q2-C 替代**：C1 normalizer 发现"孤儿半宽柱卡 + 后到饼卡"→ 树改写并排；C2 edit-loop 重发 Row 语句一次到位。轻量但启发式风险高。

### 情形三：流结束才发现（edit 模式追加）——复用现有机制

OpenUI edit merge 本来就支持"重发 root 语句合并新兄弟"（`merge.ts` L91–L133 同名替换；01 §1.5）——配 Q2-A 语义宽度一次到位。仪表盘世界的"插入即重排"五种机制（Grafana 负重力/Auto grid/repeat、Metabase autoplace、RGL verticalCompactor、gridstack top gravity，04 §4.1）证明这是**成熟模式**，OpenUI 的 edit 面是现成入口。

### 与 spec 的张力与风险（必须向用户明示）

- **"No placeholders"（L334）**：库层 sheen 不违反（dashboard 已上线此做法）；渲染器原生"声明槽位预留"需要 spec 层决策——这是本审核稿最重要的待决点之一。
- **"completed 语句永不改变"（L330）+"流式等于批解析"（L338）**：Q2-C C1 的树改写必须发生在渲染树（buildResult 之后），不得触碰语句层——方案设计已按此约束。
- **风险清单（业界已踩坑，04 §4.3 + 04 §5.3）**：① resize 动画拉到最终帧（vue-echarts 0 尺坑）→ 节流 + 容器高度种子（OpenUI `useContainerSize` 已有 clientWidth 种子先例）；② dense/compaction 打乱阅读顺序 → 只动几何不动 DOM；③ memo 等价误判（streamdown PR#584）→ 保持 rendersSame 结构比较语义，禁用位置代理；④ 12/24 列混用挤半屏（Metabase 翻倍规则提示）→ 全链路统一口径；⑤ 追加型（Metabase，保已读稳定）vs 压缩型（RGL/Grafana，保密度不留白）→ 体验权衡待用户拍板。

---

## 五、方案对比矩阵与初步推荐

### Q1 矩阵

| 方案 | 业界成熟度 | 仓库内现成度 | 侵入层次 | 流式友好度 | 工作量（粗估） | 覆盖 gap |
| --- | --- | --- | --- | --- | --- | --- |
| **Q1-A 元数据三端联动** | 高（A2UI v1.0 协议级先例） | 中（.ref/union 已半实现，补父向/横向） | 库+prompt+校验（additive，向后兼容） | 高（chunk 级增量校验，a2ui O(n) 优化先例） | 10–20 人日 | G1、G2、G3(部分) |
| **Q1-B 语言/规范层** | 低（无先例，仅学术呼吁） | 无 | spec（版本演进，breaking 风险） | 中 | 20–40+ 人日 | G3(横向)、G4 |
| **Q1-C 后处理 normalizer** | 中（assistant-ui 降级、Gateway 修正先例） | 中（Gateway/Autofix 位置现成） | renderer（additive，opt-in） | 高 | 5–15 人日 | G1、G4 |
| **Q1-D prompt 结构树** | 高（shadcn 量化效果） | 高（groups/notes 雏形在） | prompt/内容（零机制） | 高（无机制改动） | 2–5 人日 | G1(软)、G2 |

### Q2 矩阵

| 方案 | 业界成熟度 | 仓库内现成度 | 侵入层次 | 流式友好度 | 工作量（粗估） | 覆盖 gap |
| --- | --- | --- | --- | --- | --- | --- |
| **Q2-A 尺寸元数据+语义宽度** | 高（Metabase/Superset/Chart.js） | **高**（dashboard 全套可回移） | 库+prompt | 中（静态好；后到需 B/C 补） | 10–15 人日 | G5、G6、G8、G9(部分) |
| **Q2-B 流式栅格引擎** | 中（部件各自成熟，"流式+图表+栅格合并"三合一无现成系统，Grafana Assistant+Auto grid 最接近但非流式） | 中（sheen/memo/fillLines 部件齐） | renderer+库（深） | **高**（为流式设计） | 20–40 人日 | G7、G10 |
| **Q2-C 合并/重写 pass** | 中（AVA pair 原语、edit 现成） | 高（edit merge 现成） | renderer pass / 宿主 | 中（C1 高；C2 有延迟） | 10–20 人日 | G7(部分)、G10(edit) |
| **Q2-D 图表容器契约** | 高（a2ui/AVA/Chart.js/ECharts 全线一致） | 中（ResizeObserver 有；aspect/降级/fallback 无） | 库 only | 高 | 5–10 人日 | G6、G8 |

### 初步推荐组合（供审核，**不是决定**）

- **短期包（约 1–2 周，纯低侵入）**：Q1-D + Q2-D + Q2-A——prompt 结构树（引导）+ 图表容器契约（消饼图留白/0 尺塌陷）+ Width 词汇回移（比例语义）。**立即命中用户命题的最痛两点**：饼图方形留白与"合一只能 50/50"。
- **短期包增强（再 +1 周内）**：Q1-A（元数据校验，与 Q1-D 形成"引导+校验"闭环）。
- **中期包（约 1–2 月，正面解决后到合并）**：Q2-B 流式栅格引擎（含声明槽位预留 + autoplace/compaction）+ Q1-C（与 Q2-C C1 共用 normalizer 基建）。
- **长期演进**：Q1-B 视 spec 演进与社区反馈再定；Q2-C C2 作为模型自纠回路的增强。
- **替代路线（若不想动 renderer）**：Q2-A + Q2-D + Q2-C C2（纯"声明+组件+编辑纠错"路线，零渲染器侵入，代价是后到合并依赖模型/edit 一轮延迟）。
- **最小验证（若只要最快见效）**：Q1-D + Q2-D（约一周，纯内容+组件层）。

**gap 覆盖核对**：G1–G4（Q1 组合拳全覆盖，其中 G3 横向规则只有 Q1-B 完整覆盖）、G5–G9（Q2 组合覆盖，G9"业务密度→布局映射"仅部分覆盖——AVA 式"数据特征→图表类型/降级"知识可作后续增量）、G10（Q2-B/C）。**未覆盖项**：语义/加权亲和（03 §十一.2 业界空白，四套 Q1 方案均不覆盖，属研究性增量）。

---

## 六、待用户审核决策的问题清单

| # | 决策点 | 选项与业界参考 |
| --- | --- | --- |
| D1 | Q1 亲和约束缺省策略 | 缺省允许（a2ui 默认，向后兼容）vs 缺省拒绝（白名单库更严格） |
| D2 | Q1 违规处理优先级 | 剪枝（现状 type-mismatch 做法）/ 视觉降级（assistant-ui 先例，体验好）/ 回报模型自纠（Gateway/Autofix 现成）——三者可组合，需定顺序 |
| D3 | Q1 是否接受 spec 层改动（Q1-B）作为长期路线 | 侵入最高、无业界先例；还是停留在库+prompt+校验（Q1-A/C/D） |
| D4 | 亲和规则的维护方 | 库作者声明 vs 宿主注入 vs 数据驱动（共现统计自动生成——业界空白，可作研究项） |
| D5 | Q2 栅格口径 | 12 列（Superset/RGL，主库 dashboard 库已是 12）vs 24 列（Grafana/Metabase，半行合并更细：柱 12+饼 12）——**影响所有 Q2 方案，需最先定** |
| D6 | Q2 重排策略 | 追加型（Metabase autoplace，不动历史、已读稳定）vs 压缩型（RGL/Grafana 负重力，消洞不留白）vs dense 回填（CSS Grid，有可访问性代价） |
| D7 | Q2 高度来源 | 行高档位（Grafana 168/320/512）vs aspect-ratio 推导（Chart.js）vs 内容自适应（Grafana Auto fit 仅 table/text 支持——**图表高度不能等内容**，须档位化或按宽高比算） |
| D8 | spec "No placeholders" 的定位 | 库层 sheen 已是既成事实——是否正式化"声明槽位预留"进渲染器（需 spec 讨论）？还是维持库层扩展（零 spec 改动） |
| D9 | 饼图 aspect 值 | 1:1（Chart.js 径向图语义）vs 1.5（AVA pie 实测值，含图例空间）——视觉决策 |
| D10 | "ECharts 类"的含义确认 | 本仓库无 ECharts（D3 自研 + recharts）——按"容器驱动型图表"类比对标设计（本文立场），还是要真接 ECharts wrapper（设计不变，多一层适配工作量） |
| D11 | 推荐组合的取舍 | §五 给了 5 种组合（短期/增强/中期/长期/替代/最小）——用户偏好哪种起点 |

---

## 七、证据索引

**本地仓库（OpenUI，`D:\MyCode\OpenSource\openui`）**（详表见 [01-openui-audit.md](01-openui-audit.md) §7）：`spec/language.md` L330/L334/L338/L579（流式规则与 No placeholders）、`spec/overview.md` L140（unresolved 语义）、`packages/lang-core/src/library.ts` L37–L97（.ref 机制）、`packages/lang-core/src/parser/validation.ts`（type-mismatch 剪枝）、`packages/lang-core/src/parser/merge.ts` L91–L133（edit merge）、`packages/lang-core/src/parser/prompt.ts` L621–L728（prompt 组装）、`packages/react-lang/src/Renderer.tsx` L174–L236（rendersSame memo）、`packages/react-ui/src/components/Charts/utils/constants.ts` L18（DEFAULT_CHART_HEIGHT=296，本文核对）、`packages/react-ui/src/genui-lib/Charts/PieChart.ts` L10–L15（饼图无 height）、`packages/react-ui/src/components/Charts/hooks/core/useContainerSize.ts` L13–L39（ResizeObserver）、`packages/react-ui/src/genui-lib/Card/index.tsx` L46（flex:1，本文核对）、`packages/libraries/dashboard/src/components/structure/Row/Row.tsx` L54/L69（SPAN/fillLines，本文核对）、`packages/libraries/dashboard/src/components/structure/Card/Card.tsx` L20–L72（sheen）、`packages/libraries/dashboard/src/lib/structure/Row/index.tsx` L13–L15（高度教学）、`packages/libraries/dashboard/src/lib/prompt-options/examples.ts` L13（two-thirds+third 官方示范，本文核对）、`packages/libraries/intelligent-ui/src/lib/Chart/index.tsx` L75（pie 忽略 height）、`benchmarks/samples/dashboard.oui` L21–L29（柱+饼并排基线）。

**本地仓库（a2ui / AVA，`D:\MyCode\OpenSource\a2ui` / `D:\MyCode\OpenSource\AVA`）**（详表见 [02-a2ui-ava-audit.md](02-a2ui-ava-audit.md) §4）：a2ui `specification/v1_0/docs/a2ui_protocol.md:817-865`（组合约束规范）、`typescript/core/web_core/src/state/validation-helpers.ts:369-434`（运行时校验）、`src/resolution/node-resolver.ts:84-88`（占位原地升级）、`catalogs/vegachart/.../vegaChart.ts`（尺寸三策略）、`catalogs/basic/v1/catalog.json:1219-1223`（Weight 结构条件化）；AVA `src/visualization/vis.ts:7-229`（五字段图表知识）、`src/visualization/generator.ts:53`（省略尺寸）、`skills/ava/scripts/report/report.mjs:749-773`（布局 CSS）、`report.mjs:640-653`（密度降级）、`report.mjs:776-798`（fallback 表）。

**业界 URL**（详表见 [03-industry-genui.md](03-industry-genui.md) 附与 [04-adaptive-layout.md](04-adaptive-layout.md) §6）：
- A2UI 协议：https://a2ui.org/specification/v1.0-a2ui/ ；PR #2155：https://github.com/a2ui-project/a2ui/pull/2155 ；issue #3533/#3514（跨端失效教训）
- shadcn Composition：https://ui.shadcn.com/docs/changelog/2026-04-component-composition ；skill 规则：https://github.com/shadcn-ui/ui/blob/3f0c4acdb926c227e3d39f500802815f8de261c3/skills/shadcn/rules/composition.md
- OpenUI 官方文档：Defining Components（https://www.openui.com/docs/openui-lang/defining-components ）、Reliability（https://www.openui.com/docs/openui-lang/reliability ）、Renderer（https://www.openui.com/docs/openui-lang/renderer ）
- assistant-ui：https://www.assistant-ui.com/docs/tools/generative-ui.md
- ECharts：https://echarts.apache.org/handbook/en/concepts/chart-size/ ；echarts-for-react autoResize：https://github.com/hustcc/echarts-for-react/pull/490 ；react-use-echarts：https://www.npmjs.com/package/react-use-echarts
- Chart.js：https://www.chartjs.org/docs/latest/configuration/responsive.html ；Vega-Lite：https://vega.github.io/vega-lite/docs/size.html
- Grafana：JSON model（https://grafana.com/docs/grafana-cloud/learn-and-build/visualizations/dashboards/build-dashboards/view-dashboard-json-model/ ）、Create dashboards/Auto grid（https://grafana.com/docs/grafana/latest/visualizations/dashboards/build-dashboards/create-dashboard/ ）
- Metabase：https://github.com/metabase/metabase/blob/e2b9d08291bff806cfcf4f92e4d3e9a30ca37961/resources/mcp/v2/skills/dashboard-layout/SKILL.md
- Superset：https://github.com/apache/superset/blob/cdb6c8e0c90aacbe0f9c998a7f580d9daf00859b/superset/mcp_service/dashboard/tool/generate_dashboard.py
- react-grid-layout：https://www.npmjs.com/package/react-grid-layout/v/2.2.2 ；性能：https://github.com/react-grid-layout/react-grid-layout/pull/2351
- gridstack：https://gridstackjs.com/doc/html/classes/GridStackEngine.html
- CSS Grid 自动放置：https://www.w3.org/TR/css-grid-1/#auto-placement-algo ；可访问性：https://www.w3.org/TR/css-grid-1/#order-accessibility
- streamdown：https://streamdown.ai/docs/memoization ；PR #584：https://github.com/vercel/streamdown/pull/584
- React Suspense：https://react.dev/reference/react/Suspense
- VGV GenUI：https://verygood.ventures/blog/genui-across-devices/ ；学术"Bound the AI design space"：https://dl.acm.org/doi/pdf/10.1145/3828157.3828780

---

*本文为审核稿。§六 的 11 个决策点（尤其 D5 栅格口径、D8 占位符定位、D10 ECharts 含义、D11 组合取舍）等待用户反馈后，由 captain 安排终稿产出。*
