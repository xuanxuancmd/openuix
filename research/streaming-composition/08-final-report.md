# 08 · 终稿：OpenUI 流式渲染两大命题——最终架构与 Demo 验证驱动文档

> **文档性质**：本文为**终稿**，基于用户四轮审核反馈（2026-12-27）产出：①05 审核稿决策点追问 → 06 决策指南；②四大架构级疑问 → 07 整体架构；③四组架构决策拍板：**A 四层能力模型 ✓、B 尺寸责任链与 prompt 收窄 ✓、C 双模式布局 ✓（追加"场景模板层"）、D 库层槽位 + 五条守卫 ✓**；④终稿要求"能够驱动后续完成 demo 验证"。
> **读者**：能直接开工做 demo 的工程读者。自包含：不需要回读 01–07 即可理解全部结论与执行要点；细节推导见各中间文档（[01](01-openui-audit.md)–[07](07-overall-architecture.md)）。
> **标注约定**：**【事实】** = 有文件行号或 URL 直接证据；**【判断】** = 基于事实的架构主张（已经用户批准的标注 ✓）。关键源码锚点在 01–07 撰写期间已逐一复核（复核方法见各文档附注）。

---

## 一、执行摘要：两大命题的最终答案

### 1.1 命题①：组件亲和性/反亲和性决定嵌套组合——业界有参考吗？

**有，且恰好分布在五个层次上，但没有一家做全。**【事实】业界参考形态类型学五种：类型层（OpenUI 自己的 zod `.ref`/union 槽位白名单，`packages/lang-core/src/library.ts` L37–L97）、目录元数据层（Google A2UI v1.0 的 `allowedParents`/`allowedChildren`——**唯一协议级先例**，https://github.com/a2ui-project/a2ui/pull/2155 ）、prompt 知识层（shadcn Composition 结构树与 skill 映射表、AVA 五字段图表知识）、运行时修正层（assistant-ui 视觉降级、OpenUI Gateway 流内修正）、语言/规范层（**无业界先例**，仅学术呼吁）。OpenUI 现状只有第一层（类型层）加第四层的一角（Gateway），反亲和规则散落在组件 description 的散文里，解析层不强制。

**最终答案 = 单一真相源 + 四层能力模型**（决策 A ✓）：所有亲和知识回到组件定义（`defineComponent` 的 zod schema 扩展），分四层声明、各按合适的端执行——**类型层**（已有，管"哪些子组件能进这个槽位"）、**关系层**（新增可选字段 `allowedParents`/`allowedChildren`，缺省允许，A2UI 同款，管父向/子向约束）、**语义层**（AVA 五字段模式：features/useCases/dataRequirements/limitations，主要喂 prompt，密度上限等子集可校验）、**次序层**（内容顺序语义标记，有序内容豁免自动合并与重排）。是否通过 schema 定义？**是**——机器可读，一份定义三端联动（prompt 序列化 / 流式校验 / 文档生成），这是 OpenUI 已被自身实践证明的架构路径（`.ref` → 签名 → 剪枝即三端同源）。

**违规处理闭环**：结构类违规（图表裸奔、Form 套 Form）回报自纠优先（onError → Gateway 流内修复 → Autofix）+ 流结束剪枝兜底；视觉类规则（卡片套卡片）降级不剪枝。依据：OpenUI 纠错回路现成 + assistant-ui 降级先例 + a2ui `UNALLOWED_PARENT/CHILD` 错误码同构设计。

**排除了什么**：语言/规范层（类型学⑤）不进主线——业界无先例、其独有能力（横向规则）已被关系层+次序层覆盖当前需求；语义/加权亲和（"饼图与柱状图互换性好"）属业界空白，列为研究项。

### 1.2 命题②：按业务与组件默认尺寸自适应布局（图表类重点）——是整体方案还是分情况优化？

**是整体方案。** 最终答案 = **尺寸责任链 + 多模式布局系统 + 组件级契约**（决策 B/C ✓）：容器大小沿四级责任链产生——**视口 → 布局系统（flow/grid 双模式 + auto 升格判据 + 断点降级）→ 容器（grid 模式：语义宽度→12 列 span；flow 模式：全宽块）→ 组件（aspect 预留/高度档位/密度规则/失败回表）**。LLM 不产像素、只产语义意图（"这卡重要" = `two-thirds`）。三家业界同构证据：AVA 生成侧明令"默认省略主题、样式和尺寸"（`src/visualization/generator.ts:53`）、a2ui Agent 只控 height 默认 290 宽度永远容器（`catalogs/vegachart/v1/catalog.json:9-26`）、Grafana Assistant "AI 只产面板、布局全交 Auto grid"。

**布局系统双模式**（决策 C ✓）：flow/stack 模式（叙事/文档/表单流：全宽块顺序堆叠 + aspect 高度，无栅格无合并）与 grid/dashboard 模式（图表/卡片簇：语义宽度 + 栅格 + `fillLines` 行内再平衡 + orphans 窄屏降级——dashboard 库整套现成，`Row.tsx` L54–L118）。auto 升格判据：显式声明优先；同一容器 ≥2 并列图表卡升格 grid（AVA pair 判据/Superset 每行 2 图/Metabase 推荐版式三依据）；**其余一律 flow——grid 不是默认、文档型 UI 不被强行塞网格**。组件级契约（aspect/密度降级/失败回表）跨模式成立。12/24 列不是全局架构决策，是 grid 模式的内部参数（默认 12，仓库现成值）。

**"后到的饼图与前面占半屏的柱状图能否合一？"——能**（用户核心场景，决策 D ✓）：`chartsRow = Stack([barCard, pieCard], "row")` 语句先完成 → 渲染器记录数组声明长度 → 容器渲染 2 个半宽流光槽（dashboard `Card.tsx` L20–L72 streaming sheen 生产先例）→ 组件到达**原地升级**，零重排零重绘；比例由语义宽度表达（two-thirds + third，dashboard `examples.ts` L13 官方示范）；饼图按 aspect 1:1.5 预留"圆+图例"。对未写进同容器的后到组件，autoplace 仅限并列容器内部（Metabase 追加型先例）。

**语义守卫**（决策 D ✓，回应"不能为了不留白随意组合"）：五条规则成条目——合并仅限模型显式声明的容器、DOM 顺序永不重排、autoplace 仅限并列容器内部（root 叙事流只追加）、有序内容豁免自动合并、**宁可留白不破坏阅读次序**（语义 > 密度）。

**prompt 复杂性的解法**（决策 B ✓）：职责反向移动——布局引擎自治越强（fillLines 补列/槽位预留/autoplace/密度降级），模型需要知道的越少；目标态布局教学只剩两块：语义宽度词表 + 组件组结构树。Grafana Assistant 是"prompt 最窄"的极限参照。

### 1.3 最终架构一句话图

```
单一真相源（组件定义，zod 扩展：类型层→关系层→语义层→次序层 + 尺寸元数据四元组）
   │ 一份定义三端消费（生成侧 prompt / 校验侧 lang-core / 渲染侧 react-lang+库）
   ▼
场景模板层（新增）：场景识别 → 模板选择（缺省无模板走 auto 升格）→ 洞填充
   ▼
尺寸责任链：视口 → 布局系统（flow/grid 双模式） → 容器（span/flex/全宽） → 组件契约
   ▼
流式执行层：声明槽位预留（原地升级）+ autoplace（仅容器内）+ fillLines 行平衡
   ▼
语义守卫五条兜底（语义 > 密度）+ 四层校验闭环（回报自纠优先）
```

---

## 二、OpenUI 现状要点（浓缩 01）

### 2.1 架构事实【事实】

1. OpenUI Lang 是行导向语句流：语句完成即不可变（`spec/language.md` L330）；`root = Stack([...])` 先声明、子组件名字引用后到（hoisting），unresolved 引用从数组**剔除**而非占位（L334 "No placeholders … not shown as a hole or skeleton"）；流结束结果必须等于一次全量 parse（L338）。
2. 每 chunk：`useOpenUIState` → `buildResult` 重建整棵 ElementNode 树 → `Renderer` 用 `rendersSame` 深比较 memo 跳过未变组件（`packages/react-lang/src/Renderer.tsx` L174–L236）。**memo 只跳过 React 重渲染，不阻止 CSS reflow**：父容器 children 数组一变，flex 重排、图表经 ResizeObserver 重绘（`packages/react-ui/src/components/Charts/hooks/core/useContainerSize.ts` L13–L39）。
3. **渲染层无布局协调器**：`Renderer.tsx` 只做递归 + memo，无布局计算、测量、调度（01 §2.1）。
4. 图表体系：全仓库 **无 ECharts**（D3 自研 + dashboard 库 recharts@^3.8.0）；2D 图默认高 296px（`constants.ts` L18）、宽度等于容器；**饼图无 height prop 且自撑方形** clamp 150–500px（`useCategoricalChartOrchestrator.ts` L86–L96）——"半屏柱 + 方形饼"留白的直接来源。
5. 主库布局：Stack 只有 direction/gap/wrap；`Card` 是 `flex: 1` 均分（`Card/index.tsx` L46）——行内多卡**只能 50/50**。
6. dashboard 库是仓库内唯一例外：Width 枚举 → 12 列 SPAN（`Row.tsx` L54–L61）、`fillLines` 不满行补列（L69–L95）、orphans 窄屏降级（L103–L118）、行高档位 240–640/80 步进取 max（L5、L20）、流式 sheen（`Card.tsx` L20–L72）、prompt 教学（`Row/index.tsx` L13–L15；`examples.ts` L13 的 two-thirds+third 即"柱 2/3 + 饼 1/3 合一"官方示范）——**未回移主库**。
7. edit merge 现成：同名替换、`name = null` 删除、BFS 回收不可达（`packages/lang-core/src/parser/merge.ts` L91–L133）。

### 2.2 G1–G10 差距基线终版【事实，逐条见 01 §6】

| # | 命题 | 差距 | 终稿方案覆盖 |
| --- | --- | --- | --- |
| G1 | ① | 反亲和无机器可读表达（只有 description 散文） | 关系层 schema 字段（A ✓） |
| G2 | ① | 大 union 平铺无分组语义 | 语义层/结构树 prompt（A/B ✓） |
| G3 | ① | 层级结构靠 prompt 文本而非 schema | 关系层 + 模板层预校验 |
| G4 | ① | 渲染层不参与组合决策 | 校验侧逐边校验 + 渲染侧守卫（A/D ✓） |
| G5 | ② | 主库无宽度语义，行内只能均分 | grid 模式语义宽度回移（C ✓） |
| G6 | ② | 组件默认尺寸是渲染层私有知识（模型看不到） | 尺寸元数据四元组进 schema（A/B ✓） |
| G7 | ② | 后到组件无占位无再平衡 | 槽位三步实现 + autoplace（D ✓） |
| G8 | ② | 图表尺寸语义碎片化（饼图忽略 height 等） | 组件级容器契约（B ✓） |
| G9 | ② | 无业务密度→布局映射语言 | 语义层五字段 + 场景模板层（新增） |
| G10 | ② | 流式与编辑的布局稳定性无保障 | 槽位预留 + 守卫 + memo 保持（D ✓） |

---

## 三、业界对标结论（浓缩 02/03/04，每条带证据）

1. **A2UI v1.0 是唯一协议级亲和先例**：`allowedParents`/`allowedChildren` 进 catalog JSON Schema（2026-08 PR #2155 合入），渲染器运行时逐边校验 + `UNALLOWED_PARENT`/`UNALLOWED_CHILD` 错误码回报 + agent 侧预校验（https://a2ui.org/specification/v1.0-a2ui/ ；本地 `D:\MyCode\OpenSource\a2ui` 的 `validation-helpers.ts:369-434`）。设计动机适用 OpenUI：扁平 ID 引用模型无法用 JSON Schema 表达嵌套约束 → catalog 级元数据（`evolution_guide.md:34,51-53`）。**教训**：React 渲染器曾静默丢弃约束（issue #3533）、忽略命名空间（#3514）——自研必须做跨端一致性测试。
2. **AVA 五字段知识 + 渲染端硬规则**：图表知识库（28 种图表的 features/useCases/dataRequirements/limitations，limitations 即反亲和负面知识）喂 LLM advisor（`src/types.ts:294-310`、`vis.ts:7-229`）；密度超限在渲染端硬降级为表格（类目 >18/系列 >6/柱 >24，"phone 宽度每列约 2px"校准，`report.mjs:640-653`）；每图带 fallback 表（`report.mjs:776-798`）；布局全由容器 CSS（pie `aspect-ratio:1.5`、`.plot{height:clamp(285px,46vw,410px)}`、pair ≥850px 才并排，`report.mjs:749-773`）。
3. **a2ui 三大机制可整体借鉴**：占位符 + 原地升级（"not-yet-arrived components appear as placeholder nodes and are upgraded in place"，`node-resolver.ts:84-88`）；VegaChart 尺寸三分法（Agent 只控 height 默认 290、宽度 `width:'container'`、0 宽 FALLBACK 400px、facet 按数据量自算，`vegaChart.ts:27,35,190-314,366-411`）；cascade router 把约束做成生成搜索空间（合法父子边 + 剪枝 + 结构地板，`router.py:455-494,675`）。
4. **五形态类型学**（03）：类型层/目录元数据层/prompt 知识层/运行时修正层/语言规范层——业界参考分散在五层，无人做全；"允许一切嵌套 + 名称白名单"是商业主流（assistant-ui/Vercel/OpenAI Intelligent UI），shadcn 2026-04 为 LLM 补 Composition 结构树（"fewer missing wrappers, fewer wrong hierarchies"，https://ui.shadcn.com/docs/changelog/2026-04-component-composition ）。
5. **尺寸责任链三家同构**：AVA（生成侧明令省略尺寸，`generator.ts:53`）、a2ui（高度协议/宽度容器）、Grafana Assistant + Auto grid（AI 只产面板；Auto grid 行高档位 168/320/512px、Match row heights 默认开、负重力消洞，https://grafana.com/docs/grafana/latest/visualizations/dashboards/build-dashboards/create-dashboard/ ）——三家独立收敛到"LLM 产意图、布局层产尺寸"。
6. **仪表盘栅格与默认尺寸先例**：Metabase 24 列 + 按类型默认尺寸表（**pie 12×8**、scalar 6×3、table 12×9）+ autoplace 追加型 + "每行填满"自检（SKILL.md）；Superset 12 列 + 默认 4 列×50 单位=400px + AI 每行 2 图（`generate_dashboard.py`）；react-grid-layout 12 列/rowHeight 150/verticalCompactor/O(n²)→空间索引 10–43 倍（PR #2351）；gridstack top gravity；Chart.js 按类型默认 aspectRatio（径向 1、其余 2）；Vega-Lite 离散宽度 = 类目数 × 20px；ECharts 容器决定尺寸 + 手动 resize（https://echarts.apache.org/handbook/en/concepts/chart-size/ ）。
7. **"流式 + 图表 + 栅格合并"三者叠加无现成系统**（业界空白）：流式侧只有 streamdown（块级 memoization + 稳定 key，每 token 成本≈常数；PR #584 memo 等价误判教训，https://streamdown.ai/docs/memoization ）与 React Suspense 原位替换；仪表盘侧的插入即重排不覆盖流式；Grafana Assistant + Auto grid 最接近但非流式增量场景——**这是 OpenUI 的差异化空间**。

---

## 四、最终架构（用户已批准 A/B/C/D）

### 4.1 决策 A ✓：单一真相源 + 四层能力模型

**【判断，已批准】** 所有亲和/反亲和知识回到组件定义（`defineComponent` zod 扩展），四层声明、三端消费：

| 能力层 | 声明形式 | 生成侧 | 校验侧 | 渲染侧 |
| --- | --- | --- | --- | --- |
| 类型层（已有） | `.ref`/union 槽位白名单 | 签名行 | type-mismatch 剪枝（已有） | — |
| 关系层（新增） | `allowedParents`/`allowedChildren` 可选字段，**缺省允许**（A2UI 同款） | 关系清单/结构树 | 逐边校验 + `UNALLOWED_*` 错误码 → Gateway/Autofix 回路 | — |
| 语义层（新增） | 五字段元数据（features/useCases/dataRequirements/limitations）+ 密度上限 | 图表目录行 | 密度上限（可校验子集） | 密度降级、fallback 表 |
| 次序层（新增） | `ordered` 标记或类型推导（Steps/时序叙事） | flow 模式教学 | — | 守卫规则 4.4④⑤ |

**边界**：次序层是"标记 + 守卫"，不是纯 schema；横向规则以 `maxDepth` 类字段作关系层附属表达，不动文法。

### 4.2 决策 B ✓：尺寸责任链与 prompt 收窄到两块

**责任链**（LLM 只产语义意图）：视口 → 布局系统（模式+断点）→ 容器（栅格 span / flex / 流式全宽）→ 组件（aspect / 高度档位 / 密度规则 / 失败回表）→ 图表库（容器驱动，resize 由容器触发）。**目标态 prompt 只保留两块布局教学**：语义宽度词表（Width 枚举 + 何时声明）+ 组件组结构树。每块收窄都有引擎能力兜底：`fillLines` 替代"每行填满"规则、槽位预留替代流式顺序焦虑、autoplace+默认宽度替代"放不放得下"心算、密度降级替代部分选型规则【判断，对照表见 07 §3.3】。

### 4.3 决策 C ✓：flow/grid 双模式 + auto 升格判据

- **flow/stack 模式**：全宽块顺序堆叠 + aspect 高度；无栅格、无合并、无重排；叙事/文档/表单/Steps 的主场（chat 库即单列 Card 流现状，`prompt-options/index.ts` L379–L380）。
- **grid/dashboard 模式**：语义宽度 → 12 列 span → `fillLines` 行内再平衡 → orphans 窄屏降级（dashboard 库现成回移）。
- **升格判据**：① 显式声明优先（模型写 Row/Stack("row")/Dashboard）；② 同容器 ≥2 并列图表卡升格 grid（AVA pair 判据"两个短的、可独立阅读的图并排"，`visualization.md:72-74`；Superset 每行 2 图；Metabase 版式）；③ 其余 flow。**grid 非默认**；组件级契约跨模式成立。12 列为 grid 模式内部默认参数。
- **降格**：窄屏断点 grid→flow 自动退化（orphans 现成）。

### 4.4 决策 D ✓：库层槽位三步实现 + 五条语义守卫（语义 > 密度）

**槽位三步**（零 spec 改动）：`buildResult` 剔除 unresolved 前记录数组**声明长度**（`parser.ts` L302–L400 内一处小改）→ 元信息传容器 → 容器渲染 N 个流光槽、组件到达**原地升级**（dashboard `Card.tsx` L20–L72 + `useBeingWritten` L79–L95 生产先例；流结束空槽转 invalid 态非空白，L39–L40）。占位是**渲染组件行为不是语言语义**，spec L334 不动——仓库自身实践已背书。

**五条守卫**（逐条）：
1. **合并仅发生在模型显式声明的容器内**：`Stack([a, b], "row")` 的数组长度是模型给出的确定性意图——引擎只在该容器内部做槽位/合并，绝不在模型没声明关系的两个组件之间"发明"组合（取代启发式合并：用确定性信息，不猜）。
2. **DOM 顺序永不重排**：所有再平衡（fillLines/compaction）只改变几何（span/尺寸），不改变 DOM 顺序与阅读顺序。依据：CSS Grid dense 的规范级警示——视觉顺序 ≠ 源顺序伤害可访问性（https://www.w3.org/TR/css-grid-1/#order-accessibility ）。
3. **autoplace 仅限并列容器内部；root 级叙事流只追加不回填**：后到组件没有声明容器时，最多"追加到当前行/新起一行"，绝不回填历史空洞（Metabase autoplace 追加型语义；压缩型仅 edit 模式）。
4. **有序内容豁免自动合并与重排**：次序层标记（`ordered` 或 Steps/时序叙事类组件）出现时，该容器退出一切自动合并/升格逻辑（AVA "长时序纵向堆叠"判据）。
5. **绝不做跨语义段落的强行并排——宁可留白，也不破坏阅读次序**：留白问题交给正确的机构解决（行内 fillLines 补列 + 组件 aspect 契约）。本架构对"避免留白"与"语义完整"冲突时的明确优先级：**语义 > 密度**。

---

## 五、场景模板层（决策 C 追加的新正式层，用户已批准设计）

### 5.1 定位与核心机制

**定位**：模式层（flow/grid）之上的**场景结构层**——把"什么场景用什么版面"的知识从模型侧（每次现想）移到系统侧（预先定义）。【判断，已批准】

**核心机制 = 元循环：模板即程序，洞是待填变量**。一个模板就是一段**预置的 OpenUI DSL 骨架**——它本身是合法的 OpenUI 程序，只是其中部分位置是"洞"（待模型填充的变量）。例（企业年度总结模板，示意）：

```
title = Heading(§title)
kpis = Row([Card(§kpi1_title, [Stat(§kpi1)], "quarter"), …×4])
trend = Row([Card(§trend_title, [Chart(§main_chart)], "two-thirds"),
             Card(§share_title, [Chart(§share_chart)], "third")])
detail = Row([Card(§table_title, [Table(§rows)], "full")])
root = Dashboard(§page_title, [title, kpis, trend, detail])
```

模型的任务从"发明整个版面"退化为**完形填空**：只产 §变量（数据、文案、图表配置）。

**洞的两种粒度**（与 5.2 粗细旋钮对应）：**数据洞**（§rows、§kpi1——模型只产数据/文案，版面与图表类型都由模板定死，即细模板形态）与**配置洞**（§main_chart——模型产一段完整的图表组件调用，模板只定它在版面中的位置与槽宽，即粗模板形态）。洞的类型在模板里声明，prompt 按洞类型给模型不同的填空指令：数据洞给"字段与格式约定"，配置洞给"组件签名 + 语义宽度词表"。

**为什么这是元循环**：模板复用语言的全部既有机制——洞在未填充时就是 unresolved 名字引用，与流式 hoisting 是同一语义（`spec/overview.md` L140 "not yet, not error"）；模板的洞直接落进槽位机制（5.3 第 3 整合点）。**无需发明新机制**，这是该层成本极低的根本原因。【判断】

### 5.2 粗细旋钮（自由度 vs 一致性的连续谱）

- **粗模板**：只定 section 序列与容器类型（"标题 → KPI 行 → 图表区 → 明细表"），模型保留宽度/图表类型决策，配语义宽度词表自由发挥。**粗 = 自由度**（长尾场景友好）。
- **细模板**：连宽度（two-thirds/third）、行布局、图表类型都定死，模型只填数据与文案。**细 = 一致性与可控性**（企业场景标准化交付）。
- 旋钮由模板作者按场景选用；同一场景可同时提供粗细两档。【判断，已批准】

### 5.3 五个整合点（与四层能力模型/双模式/槽位/守卫的咬合）

1. **模板 = 预校验的合法结构**：骨架本身作为程序一次过四层校验（类型/关系/语义/次序）——从源头消灭违规嵌套，模型只在洞里填内容，违规面收窄到"填错洞"，而填错洞由四层校验照常拦截。
2. **一个模板跨模式组织版面**：模板行（kpis/trend/detail）= grid Row；模板的叙事段（总结段落）= flow。双模式不是二选一，模板是跨模式组织者——正是决策 C 双模式的上层消费者。
3. **模板的洞 = 流式槽位**：模板选中即全部洞先出流光槽（声明长度语义的批量应用），模型填哪个洞、哪个洞原地升级——与守卫规则③④无缝衔接（槽位只出现在模板声明的位置，天然满足"合并仅限显式声明的容器"）。
4. **模板替代大部分布局教学**（职责反向移动的极致）：场景 → 模板一句指令，取代"版式怎么排"的长篇 prompt 教学；目标态 prompt 的"宽度词表 + 结构树"两块之上，再加一行"可用场景模板目录"。
5. **执行流（六步）**：场景识别 → 模板选择（**缺省无模板**，走 4.3 auto 升格，模板永远可选非强制）→ 洞填充 → 四层校验 → 模式层几何（span/fillLines/aspect）→ 守卫兜底。

### 5.4 业界对应与 OpenUI 机会【事实 + 判断】

| 业界做法 | 形态 | 与模板层的关系 |
| --- | --- | --- |
| Metabase SKILL.md 推荐版式（"一排数字卡各 6×3 → 图表对半分 12×6 → 全宽表格 24×9"） | **prompt 教的粗模板** | 证明版式知识有效，但停留在 prompt 文本 |
| Superset AI generate_dashboard "每行 2 图" | **硬编码模板** | 单一场景写死，无场景选择机制 |
| AVA report.mjs（blocks 体系 + pair + companions + highlights） | **代码级模板** | 版式在渲染代码里，模型零参与布局 |
| Grafana Auto grid | **单模板特例** | 一种版面全自动，无场景多模板概念 |
| （无人做） | **数据级 DSL 模板 + 完形填空** | 模板是数据（DSL 骨架）而非代码/prompt 文本、洞复用语言 unresolved 语义、槽位复用渲染层机制——**"数据级 DSL 模板 + 完形填空"的统一形式业界无人做，是 OpenUI 的机会**【判断】 |

### 5.5 排期嵌入（模板层双轨道）

| 轨道 | 形态 | 交付时点 | 依赖 |
| --- | --- | --- | --- |
| **粗模板** | prompt/示例库形态：`examples.ts` 的示例升级为"场景模板教学"（每模板 = 骨架示例 + 洞说明 + 适用场景一句话），模型按 few-shot 完形填空 | **与阶段 0/1 并行**（第 1–3 周），随阶段 1 扩充到看板/报告/表单 3–5 个粗模板 | 无新机制依赖；宽度词表（阶段 1 的 Q2-A）配合 |
| **细模板** | 一等数据形态：模板注册表（库/prompt 侧）+ DSL 骨架 + 洞类型声明（数据洞/配置洞）+ 场景识别与缺省路径 | **随阶段 2 交付**（第 4–8 周） | 槽位基建（Demo 6 同源）+ 四层校验（Demo 1）+ 双模式判据（Demo 5） |
| **里程碑关系** | 粗模板先行验证"场景 → 版式"知识的模型接受度；细模板把验证过的版式固化为一等数据 | 阶段 2 末 Demo 9 终验 | — |

---

## 六、分阶段路线图（终版：06 阶段 0/1/2 + 07 重述 + 模板层轨道）

| 阶段 | 交付物 | 解决的痛点 | 验收标准（可演示） |
| --- | --- | --- | --- |
| **阶段 0（第 1 周）** | ① 图表容器契约（Q2-D）：aspect 预留（饼图 1:1.5/条件 1:1）、高度档位、0 宽兜底、密度降级、失败回表；② prompt 结构树（Q1-D：Composition 树 + limitations 负面知识）；③ **模板轨道（粗）**：examples 升级为场景模板教学 | 饼图方形留白、0 尺塌陷、嵌套错误率 | "半宽柱+半宽饼"并排无留白（前后截图对比）；30 类目柱图自动降级表格；违规嵌套频次下降（benchmarks 样本回放） |
| **阶段 1（第 2–3 周）** | ① 语义宽度回移（Q2-A）：Width 枚举 + fillLines + orphans 进主库，组件默认尺寸四元组进 schema；② 亲和元数据（Q1-A）：allowedParents/Children 字段 + prompt 序列化 + 逐边校验 + `UNALLOWED_*` 错误码进 Gateway/Autofix；③ **模板轨道（粗）**：模板目录扩充（看板/报告/表单 3–5 个粗模板） | 50/50 均分无比例；违规嵌套无机器强制 | 模型输出 two-thirds+third 同行（复现 examples.ts L13 场景）；诱导违规 → 错误码 → 自纠演示；窄屏半卡自动全宽 |
| **阶段 2（第 4–8 周）** | ① 流式栅格引擎（Q2-B）：声明槽位预留（buildResult 记录声明长度 → sheen 槽）+ autoplace（仅容器内）+ 行内 compaction（edit 模式）+ resize 协调；② pass 基建（Q1-C：可插拔规则框架）；③ 双模式 + 升格判据；④ 五条守卫 + 次序层标记；⑤ **模板轨道（细）**：模板 DSL 化 + 洞机制 + 场景识别/选择/缺省路径 | **核心痛点**：后到合并跳动；prompt 收窄 | Demo 6（2 流光槽原地升级零跳动，柱图 resize=1 次）；Demo 5（flow→grid 升格前面内容不动）；Demo 3（Steps 后到图表不并排）；Demo 9（模板全流程）；prompt 布局规则收窄到两块 + 一行模板目录，基准 completion 不降 |
| **长期（触发条件挂起）** | 语言/规范层（类型学⑤）、语义/加权亲和研究、edit 模式"整理布局"按钮（compaction 显式触发） | 横向规则强保证、编辑体验 | — |

**里程碑与回退点**：每个阶段独立可回退——阶段 0 全部为组件库/prompt 改动（revert 即回退）；阶段 1 的 parser meta 为 additive（缺省不声明即无行为变化）；阶段 2 的槽位/引擎挂在容器组件 props 上（`streaming=false` 或未传 `declaredCount` 时退化为现状行为）。**阶段 0 完成即已解决用户最痛的"饼图留白"**，后续阶段失败不回退已交付价值。【判断】

---

## 七、Demo 验证驱动（主体章节：直接开工清单）

> 每个 demo 固定五要素：场景 / 验证主张 / 预期可观测行为 / 涉及文件与改动点 / 可测量成功判据。【可测量 = 可用脚本或 DevTools 断言】
>
> **公共测试基建（所有 demo 复用，先搭一次）**：
> ① **流式回放器**：一个把既有 `.oui` 程序按 chunk 切片（按语句行）喂给 `useOpenUIState` 的测试组件——复用 `benchmarks/samples/dashboard.oui` 的现成样本与切分逻辑（语句边界即 chunk 边界，`spec/language.md` L95–L107 续行规则），所有"流式行为"类 demo（5/6/7/9）共用；
> ② **观测探针**：两个全局工具——`window.__probe.resizeLog`（包装图表组件的 ResizeObserver 回调记录时间戳与尺寸）与 `window.__probe.domOrder`（MutationObserver 记录目标容器的子节点顺序序列），成功判据全部从这两个探针读数断言；
> ③ **错误采集**：`onError` 回调把错误码写入 `window.__probe.errors`（现有 API，https://www.openui.com/docs/openui-lang/renderer ）。
> 落点建议 `packages/react-ui/src/genui-lib/` 旁建 dev-only 测试页或 Storybook story（Stories 基建已存在，`Charts/PieChart/stories/PieChart.stories.tsx`）。

### Demo 1：违规嵌套拦截（关系层）
- **场景**：定义测试组件 `allowedParents:["Card"]`，喂入把它直接挂在 root Stack 下的程序。
- **验证主张**：四层能力模型的关系层 + 校验侧（决策 A）。
- **预期行为**：流式 chunk 到达即剔除该组件，onError 收到 `UNALLOWED_PARENT` 式结构化错误码；给模型纠错指令后重发正确嵌套。
- **涉及文件**：`packages/lang-core/src/library.ts`（字段）、`packages/lang-core/src/parser/validation.ts`（逐边校验）、`packages/lang-core/src/parser/prompt.ts`（序列化）。
- **最小实现步骤**：① `defineComponent` 选项加 `allowedParents`/`allowedChildren`（可选数组，缺省不限制）；② validation：buildResult 时对每条父子边查双向表，违规 → 新错误码（含 `component`、`parent`、`rule` 字段）并剔除该子节点；③ prompt：把非空约束序列化为组件组 notes 的结构树（参照 shadcn composition.md 的映射表形式）；④ 单测三向（父违规/子违规/双向合法）+ 一个"缺省允许"回归（老库零迁移）。
- **成功判据**：违规组件在语句完成后 ≤1 帧内消失；错误码结构化可解析；单测覆盖父向/子向/双向三种违规。依赖：阶段 1。

### Demo 2：密度降级（语义层渲染端硬规则）
- **场景**：30 个类目的柱状图。
- **验证主张**：语义层"可校验子集"+组件契约（决策 A/B）。
- **预期行为**：自动渲染为表格并显示"Too many categories"式理由。
- **涉及文件**：`packages/react-ui/src/components/Charts/` + 五字段元数据。
- **成功判据**：类目 >18 → 表格；理由文本出现；无 console error。依赖：阶段 0。

### Demo 3：有序内容守卫（次序层 + 守卫④）
- **场景**：Steps 流程后到一张图表卡。
- **验证主张**：次序层豁免 + 守卫四（决策 D）。
- **预期行为**：图表卡追加在 Steps 之后，绝不并排进 Steps 行。
- **涉及文件**：次序标记 + 渲染侧守卫。
- **成功判据**：DOM 顺序 == 语句顺序（MutationObserver 记录并断言）。依赖：阶段 2。

### Demo 4：饼图 aspect 契约（组件层）
- **场景**：饼图放半宽槽。
- **验证主张**：尺寸责任链最底层（决策 B）。
- **预期行为**：槽位按 1:1.5 预留"圆+图例"，无右侧留白；图例远程化（legendKey）时切 1:1。
- **涉及文件**：`Charts/PieChart`（schema + `useCategoricalChartOrchestrator.ts` 改造）。
- **成功判据**：卡片 bounding box 宽高比 ≈1.5±0.1；settle 后 resize 调用 ≤1 次。依赖：阶段 0。

### Demo 5：模式升格（双模式 + 判据）
- **场景**：先流式输出标题+段落（flow），再输出含 2 张图表卡的 Row。
- **验证主张**：flow/grid 双模式 + auto 升格判据（决策 C）。
- **预期行为**：flow 段全宽堆叠不受影响；Row 到达即 grid 模式；前面 flow 内容 DOM 节点不动。
- **涉及文件**：升格判据 + 容器组件。
- **最小实现步骤**：① 判据先做简化版（阶段 1 可验）：显式声明即 grid（写了 Row/Stack("row")/Dashboard 的容器走栅格），未声明一律 flow；② 阶段 2 完整版：容器组件维护"同类图表卡计数"，≥2 时对该容器启用栅格（模板与显式声明优先级更高）；③ 升格只影响该容器的 className/布局属性，不动 children 树。
- **成功判据**：前段 React key 稳定（无重挂载，可用 DOM 节点引用相等断言）；仅该容器应用栅格。依赖：阶段 2（简化版阶段 1）。

### Demo 6：声明槽位（核心痛点）⭐ 最高优先
- **场景**：流式输入 `chartsRow = Stack([barCard, pieCard], "row")`，两卡语句后到。
- **验证主张**：槽位三步实现（决策 D）。
- **预期行为**：语句完成即出 2 个半宽流光槽；barCard 到达原地填左槽（直接按半宽绘制）；pieCard 填右槽；全程无 flex 重排。
- **涉及文件**：`packages/lang-core/src/parser/parser.ts` buildResult（声明长度元信息）、主库 Stack/Card 加 streaming sheen（参照 dashboard `Card.tsx` L20–L72）。
- **最小实现步骤**：① parser：在 buildResult 剔除 unresolved 数组元素的分支处，把数组原始长度写入元素 meta（不改变产物树，只加元信息——保持 L338"流式等于批解析"不变）；② react-lang：把 meta 透传给容器组件 props（如 `declaredCount`）；③ 主库 Stack：`declaredCount > children.length` 时渲染 `declaredCount - children.length` 个 Sheen 占位（Sheen 从 dashboard `components/shared/States` 提取）；④ 流结束信号把空槽转 invalid 态（参照 `Card.tsx` L39–L40）。
- **成功判据**：柱图 resize 恰好 1 次（`__probe.resizeLog` 断言：现状对照组 2 次——满宽→挤半宽）；`__probe.domOrder` 证明无重排；录屏对比。依赖：阶段 2。

### Demo 7：行平衡与 autoplace
- **场景**：模型漏写宽度；后到组件无声明。
- **验证主张**：fillLines + autoplace span 算术（决策 C/D）。
- **预期行为**：行内卡片自动补满 12 列无空洞；后到组件并入当前行或新起行（不回填历史）。
- **涉及文件**：grid 容器（`fillLines` 回移）+ autoplace。
- **最小实现步骤**：① fillLines 从 dashboard `Row.tsx` L69–L95 移植进主库 grid 容器（纯函数，测试用例可一并搬）；② autoplace：容器在收到新子节点且无显式宽度时，取其尺寸元数据默认跨度，与当前行剩余列比较——够则入行、不够则新起行；③ 守卫三的断言：`__probe.domOrder` 确认历史行不被改写。
- **成功判据**：行内卡片宽度和 == 容器宽（getBoundingClientRect 求和断言）；后到组件并入后同行卡片宽度变化 ≤1 次。依赖：阶段 2（fillLines 部分依赖阶段 1）。

### Demo 8：prompt 收窄（职责反向移动）
- **场景**：改造前后系统 prompt 对比 + benchmarks 样本回放。
- **验证主张**：决策 B 的 prompt 边界。
- **预期行为**：布局教学只剩"宽度词表 + 结构树"两块（+一行模板目录）。
- **涉及文件**：`prompt.ts` 组装 + 各库 prompt-options。
- **成功判据**：布局规则条数与 token 数下降（diff 可展示）；46 屏基准 completion 不降（方法参照 https://github.com/thesysdev/openui/pull/1001 ）。依赖：阶段 2（引擎能力上线后测才有意义）。

### Demo 9：企业年度总结报表（场景模板层全流程）⭐
- **场景**：用户输入"生成 2026 年度经营总结报表"→ 场景识别命中"年度报表"模板 → 页面先出现模板骨架的 **3–4 个洞的流光槽**（KPI 行 4 槽、趋势区 2 槽、明细表 1 槽——演示取其中 3–4 个关键槽）→ 模型完形填空（§变量逐个到达）→ 全部槽原地升级为真实内容。
- **验证主张**：场景模板层全链（5.1–5.3 机制 + 五个整合点：预校验合法结构、跨模式组织、洞=槽位、替代布局教学、六步执行流）。
- **预期行为（执行时间线，逐步）**：T0 场景识别（prompt 侧返回模板 id + 洞清单）→ T1 模板骨架程序注入（含 unresolved 洞引用）→ T2 全部洞同时出现流光槽（fillLines 已把 KPI 行 4 槽排满 12 列、趋势区 two-thirds+third 就位）→ T3 模型逐个回填（每个 §变量一条语句，先到先升级、其余槽保持流光）→ T4 全部升级完成，版面 == 模板声明版面；叙事段落（如有总结文本）保持 flow 模式不被并入栅格。
- **涉及文件**：模板注册表（库/prompt 侧，阶段 2 细模板形态）、`examples.ts` 升级的粗模板（阶段 0/1 形态）、槽位基建（同 Demo 6）、四层校验（同 Demo 1）。
- **成功判据（全部可测量）**：① **模板洞数 == 流光槽出现数**（`__probe.domOrder` 在 T2 时刻计数断言）；② 填充完成后亲和校验（四层）**零违规**（`__probe.errors` 空载断言）；③ **DOM 顺序 == 模板声明顺序**（`__probe.domOrder` 序列与模板骨架语句序逐一比对）；④ 每洞 resize/重排次数：图表槽 resize 各 ≤1 次（`__probe.resizeLog`）、无跨槽 reflow；⑤ 对比组：同 prompt 无模板路径（auto 升格）的布局差异与违规率对照。依赖：阶段 2（细模板）/ 粗模板版可提前到阶段 1（prompt few-shot 形态，判据 ③⑤ 可测，①② 以"示例遵循度"替代）。

### Demo 优先级与依赖关系

```
并行组 A（阶段 0 即可开工）：Demo 2、Demo 4  —— 纯组件层，互不依赖
并行组 B（阶段 1）：Demo 1（校验层）、Demo 7 的 fillLines 部分 —— 互不依赖，A/B 两组可全并行
串行主线（阶段 2）：Demo 6（槽位）→ Demo 5（升格）、Demo 3（守卫）、Demo 7 autoplace、Demo 9 细模板
收尾（阶段 2 末）：Demo 8（prompt 收窄，须在引擎能力齐后测）、Demo 9 终版
```

**最高优先**：Demo 6（用户核心痛点"后到合一零跳动"）→ Demo 9（模板层终验）→ Demo 1（关系层是其余校验的地基）。

---

## 八、附录

### 8.1 参数级默认值总表（终版）

> **架构决策 A–D 已由用户批准（2026-12-27）；下表为附属默认值，可后调，不影响架构。**

| 参数 | 默认值 | 依据 |
| --- | --- | --- |
| 栅格口径 | **12 列**（grid 模式内部参数；quarter=3/third=4/half=6/two-thirds=8/three-quarters=9/full=12） | dashboard `Row.tsx` L54–L61 现成【事实】+ 回移零成本【判断】 |
| 槽位预留路线 | **库层**（buildResult 记声明长度 → 容器 sheen；spec L334 不动） | dashboard `Card.tsx` L20–L72 生产先例【事实】 |
| 饼图 aspect | **默认 1:1.5；图例远程化（legendKey）/禁用时 1:1**（组件内部条件处理，模型无感知） | AVA `report.mjs:765` 实测【事实】+ Chart.js 径向语义【事实】+ 与 ROW_HEIGHTS 320/400 档位对齐【判断】 |
| 高度来源 | 图表 aspect 推导落档位（ROW_HEIGHTS 240–640/80 步进）；行内 max 对齐；table/text 允许 fit | `Row.tsx` L5/L20 + Grafana Auto fit 仅 table/text【事实】 |
| 缺省策略 | **缺省允许**（未声明 = 不限制） | A2UI PR #2155 原文【事实】 |
| 违规处理 | 结构类：回报自纠优先（Gateway/Autofix）+ 流结束剪枝兜底；视觉类：降级不剪枝 | OpenUI 回路现成【事实】+ assistant-ui 先例【事实】+ 顺序【判断】 |
| 重排策略 | 流式追加型 + 行内 fillLines；compaction 仅 edit/显式触发；不用 dense | Metabase 追加型【事实】+ CSS 规范警示【事实】 |
| 规则维护方 | 库作者声明为主、宿主注入为辅（pass）、数据驱动研究项 | 三端联动共识【判断】 |
| spec 层 | 不进主线（触发条件挂起） | 业界无先例【事实】 |
| 图表契约 | 容器驱动型（与 ECharts 尺寸模型同构；接入 = 薄 wrapper，无需决策） | ECharts Handbook【事实】+ 用户指示 |
| 模板粗细 | 场景提供粗/细两档，缺省无模板走 auto 升格 | 用户批准设计【判断】 |

### 8.2 风险清单（终版）

1. **resize 动画坑**：容器初次 0 尺时 resize 会把动画拉到最终帧（vue-echarts 教训，https://www.volcengine.com/article/3955151 ）→ 对策：节流 + 容器高度种子（`useContainerSize` clientWidth 种子先例）+ 0 宽 FALLBACK 400 先渲染（a2ui 先例）。
2. **memo 等价误判**：streamdown PR #584——等价判断不能用源位置代理 → 对策：保持 OpenUI `rendersSame` 结构比较语义，重排只动几何不动树结构。
3. **列口径不统一**：12/24 混用会把内容挤到半屏（Metabase 翻倍规则提示）→ 对策：全链路单一 12 列口径（grid 模式参数集中声明）。
4. **追加 vs 压缩的体验权衡**：追加型保已读稳定但可能积累空洞 → 对策：行内 fillLines 即时补列 + edit 模式提供 compaction"整理布局"。
5. **模板过拟合场景**（模板层新风险）：模板僵化导致场景不匹配时强行套用 → 对策：**缺省无模板路径**（auto 升格兜底）+ 模板永远可选非强制 + 粗细两档提供自由度；模板作者侧防"模板腐化"（模板即程序，走同一套四层校验与 lint）。
6. **A2UI 跨端失效教训**（issue #3533/#3514）：亲和约束在某端静默不生效 → 对策：跨端一致性测试进验收（Demo 1 单测三向覆盖）。
7. **prompt 规则双向摆动**：单条规则 ±13pp/两位数回退（Reliability）→ 对策：结构树优于散规则 + 每次规则变更跑 benchmarks 回放（Demo 8 判据）。
8. **流结束空槽残留**：模型截断导致流光槽永不填充 → 对策：`isStreaming=false` 时空槽转 invalid 提示或收起（dashboard `Card.tsx` L39–L40 先例）。

### 8.3 证据索引

**本地源码（OpenUI，`D:\MyCode\OpenSource\openui`）**：`spec/language.md` L330/L334/L338（流式三规则）；`spec/overview.md` L140（unresolved 语义）；`packages/lang-core/src/library.ts` L37–L97（.ref/类型层）；`packages/lang-core/src/parser/parser.ts` L302–L400（buildResult/槽位改造点）；`packages/lang-core/src/parser/prompt.ts` L358（root 先行教学）、L621–L728（组装）；`packages/lang-core/src/parser/merge.ts` L91–L133（edit merge）；`packages/lang-core/src/signature.ts` L145–L215（union 序列化）；`packages/react-lang/src/Renderer.tsx` L174–L236（rendersSame memo）；`packages/react-ui/src/genui-lib/Card/index.tsx` L46（flex:1）；`packages/react-ui/src/genui-lib/prompt-options/index.ts` L379–L380（chat 单列）；`packages/react-ui/src/components/Charts/utils/constants.ts` L18（默认高 296）；`packages/react-ui/src/components/Charts/hooks/core/useContainerSize.ts` L13–L39（ResizeObserver）；`packages/react-ui/src/components/Charts/hooks/polar/useCategoricalChartOrchestrator.ts` L86–L96（饼图方形自撑）；`packages/react-ui/src/components/Charts/PieChart/types.ts` L16–L24（图例变体/legendKey）；`packages/libraries/dashboard/src/components/structure/Row/Row.tsx` L5/L20/L54–L61/L69–L95/L103–L118（档位/SPAN/fillLines/orphans）；`packages/libraries/dashboard/src/components/structure/Card/Card.tsx` L20–L72/L79–L95（sheen）；`packages/libraries/dashboard/src/lib/structure/Row/index.tsx` L13–L15（高度教学）；`packages/libraries/dashboard/src/lib/prompt-options/examples.ts` L13（two-thirds+third 示范）；`packages/libraries/intelligent-ui/src/lib/Chart/index.tsx` L75（pie 忽略 height 反面教材）；`benchmarks/samples/dashboard.oui` L21–L29（柱+饼并排基线）。

**本地源码（a2ui/AVA）**：a2ui `specification/v1_0/docs/a2ui_protocol.md:817-865/784-793/1044-1050`、`typescript/core/web_core/src/state/validation-helpers.ts:369-434`、`src/resolution/node-resolver.ts:84-88`、`catalogs/vegachart/v1/catalog.json:9-26`、`typescript/catalogs/vegachart/src/components/vegaChart.ts:27,35,190-314,366-411`、`catalogs/basic/v1/catalog.json:1219-1223`（Weight）、`python/a2ui_agent_experimental/.../cascade/router.py:455-494,675`；AVA `src/types.ts:294-310`、`src/visualization/vis.ts:7-229`、`src/visualization/advisor.ts:100-101`、`src/visualization/generator.ts:53`、`skills/ava/references/visualization.md:72-74`、`skills/ava/scripts/report/report.mjs:640-653/749-773/776-798`。

**URL**：A2UI 规范 https://a2ui.org/specification/v1.0-a2ui/ ；A2UI PR #2155 https://github.com/a2ui-project/a2ui/pull/2155 ；issue #3533 https://github.com/a2ui-project/a2ui/issues/3533 ；#3514 https://github.com/a2ui-project/a2ui/issues/3514 ；shadcn Composition https://ui.shadcn.com/docs/changelog/2026-04-component-composition ；shadcn skill composition.md https://github.com/shadcn-ui/ui/blob/3f0c4acdb926c227e3d39f500802815f8de261c3/skills/shadcn/rules/composition.md ；assistant-ui https://www.assistant-ui.com/docs/tools/generative-ui.md ；OpenUI Reliability https://www.openui.com/docs/openui-lang/reliability ；OpenUI Defining Components（Gateway）https://www.openui.com/docs/openui-lang/defining-components ；OpenUI Renderer https://www.openui.com/docs/openui-lang/renderer ；OpenUI benchmark https://github.com/thesysdev/openui/pull/1001 ；Grafana JSON model https://grafana.com/docs/grafana-cloud/learn-and-build/visualizations/dashboards/build-dashboards/view-dashboard-json-model/ ；Grafana Create dashboards（Auto grid/Assistant/repeat）https://grafana.com/docs/grafana/latest/visualizations/dashboards/build-dashboards/create-dashboard/ ；Metabase SKILL.md https://github.com/metabase/metabase/blob/e2b9d08291bff806cfcf4f92e4d3e9a30ca37961/resources/mcp/v2/skills/dashboard-layout/SKILL.md ；Superset generate_dashboard.py https://github.com/apache/superset/blob/cdb6c8e0c90aacbe0f9c998a7f580d9daf00859b/superset/mcp_service/dashboard/tool/generate_dashboard.py ；Superset 布局常量 https://gitlab.com/gitlab-oss-package-research/source/pypi/ap/apache-superset-0a31d8da/-/blob/6.1.0rc2/superset/mcp_service/dashboard/constants.py?ref_type=tags#L31 ；react-grid-layout https://www.npmjs.com/package/react-grid-layout/v/2.2.2 、PR #2351 https://github.com/react-grid-layout/react-grid-layout/pull/2351 ；gridstack https://gridstackjs.com/doc/html/classes/GridStackEngine.html ；Chart.js https://www.chartjs.org/docs/latest/configuration/responsive.html ；Vega-Lite https://vega.github.io/vega-lite/docs/size.html ；ECharts Handbook https://echarts.apache.org/handbook/en/concepts/chart-size/ ；echarts-for-react autoResize https://github.com/hustcc/echarts-for-react/pull/490 ；react-use-echarts https://www.npmjs.com/package/react-use-echarts ；W3C css-grid-1 §4 https://www.w3.org/TR/css-grid-1/#order-accessibility 、§8.5 https://www.w3.org/TR/css-grid-1/#auto-placement-algo ；streamdown https://streamdown.ai/docs/memoization 、PR #584 https://github.com/vercel/streamdown/pull/584 ；React Suspense https://react.dev/reference/react/Suspense ；VGV https://verygood.ventures/blog/genui-across-devices/ ；学术 Bound the AI design space https://dl.acm.org/doi/pdf/10.1145/3828157.3828780 ；Design System-Compliant UI Generation https://dl.acm.org/doi/10.1145/3772363.3798616 ；volcengine resize 动画坑 https://www.volcengine.com/article/3955151 。

---

*终稿，基于用户四轮审核反馈（2026-12-27）：A（四层能力模型）/ B（尺寸责任链与 prompt 收窄）/ C（双模式布局 + 场景模板层）/ D（库层槽位 + 五条守卫）已批准。第七部分 Demo 清单可直接作为开工任务分解。*
