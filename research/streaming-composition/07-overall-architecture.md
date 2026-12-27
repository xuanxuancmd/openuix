# 07 · 整体架构方案：Q1 组件亲和性与 Q2 自适应布局的架构层回答

> **文档定位**：本文与 [06-decision-guide.md](06-decision-guide.md) 构成上下两层——06 是"方案菜单 + 参数级决策"（下层），本文是**整体架构**（上层）：先回答"架构长什么样、为什么这样设计"，参数与代码只在主张之后作为证据锚点出现。面向决策者，基于 01–06 全部材料。**这不是终稿**；终稿在用户对本文第四部分的 4 组架构级决策拍板后产出，且终稿格式以第五部分的 demo 驱动预演为样板。
> **阅读约定**：结论标注 **【事实】**（有文件行号或 URL 证据）或 **【判断】**（基于事实的架构主张，欢迎挑战）。
> **本文回答的四个架构级疑问**（用户对 06 的反馈）：
> ① Q1 的亲和/反亲和，**是否通过 schema 定义**？（第一部分）
> ② Q2 的自适应，**是整体方案还是只能分情况优化**？（第二部分）
> ③ **不能为了不留白而随意组合**——有些内容有先后次序，流式槽位如何守卫语义？（第三部分）
> ④ **提示词越来越复杂怎么看**？（第三部分，架构级解法）
> 并按用户要求，把全部决策问题**重新整理**为 4 组架构级决策（第四部分）。

---

## 〇、开篇导览：一张架构总图

**【判断】OpenUI 流式布局问题的整体解 = 一个真相源、两条责任链、三层执行端：**

```
┌────────────────────────────────────────────────────────────────┐
│  单一真相源：组件定义（defineComponent，zod schema 扩展）        │
│    ├─ Q1 四层能力：类型层(已有) → 关系层(新增) → 语义层 → 次序层  │
│    └─ Q2 尺寸元数据：默认跨度 / aspect / 最小宽 / 高度档位        │
└────────────────────────────────────────────────────────────────┘
          │ 一份定义，三端消费（生成侧 / 校验侧 / 渲染侧）
          ▼
┌────────────────────────────────────────────────────────────────┐
│  Q2 尺寸责任链：视口 → 布局系统(flow/grid 双模式+auto 升格)       │
│                → 容器(栅格 span / flex / 流式全宽) → 组件契约      │
│  （LLM 不产像素，只产语义意图："这卡重要" = two-thirds）          │
└────────────────────────────────────────────────────────────────┘
          ▼
┌────────────────────────────────────────────────────────────────┐
│  流式执行层：声明槽位预留(原地升级) + autoplace(仅容器内)         │
│            + 行内 fillLines 再平衡 —— 五条语义守卫兜底            │
└────────────────────────────────────────────────────────────────┘
```

**【判断】一句话回答四问**：① 是，schema 定义，但分四层——只有类型/关系层是纯 schema，语义层是"喂 prompt 的知识 + 可校验的子集"，次序层是标记+守卫规则；② 是整体方案——"分情况"被吸收为"模式"，组件契约跨模式成立；③ 槽位与合并只发生在**模型显式声明的容器内**，有序内容豁免，宁可留白不破坏次序；④ prompt 复杂性的解法是**职责反向移动**——布局引擎自治越强，模型需要知道的越少，目标态 prompt 只剩两块教学内容。

---

## 第一部分：Q1 亲和/反亲和的整体架构

### 1.1 业界参考形态类型学（五种）【事实为主】

把 01–04 调研里散落的业界做法收拢成一张类型学表——**业界不是没有参考，而是参考分散在五个不同的层上**，这是"整体方案"必须先看清的地形：

| # | 形态 | 机制 | 优点 | 缺点 | 适用场景 | 代表证据 |
| --- | --- | --- | --- | --- | --- | --- |
| ① | **类型层**（slot typing） | prop 类型白名单：槽位声明为 `.ref`/`z.union`，只有列出的子类型能进 | 与语言/校验/签名天然一体；零额外机制 | 只管"谁能进这个槽"，管不了父向（"我不该被放进谁"）与横向规则（深度/互斥）；大 union 平铺无分组语义 | 库作者日常定义组件时 | **OpenUI 现状**：`packages/lang-core/src/library.ts` L37–L97（SubComponentOf/.ref）；签名打印 `content: (A \| B)[]`（`signature.ts` L145–L215）；type-mismatch 剪枝（`validation.ts`） |
| ② | **目录元数据层**（catalog metadata） | 组件定义上加可选字段 `allowedParents`/`allowedChildren`，渲染器运行时逐边校验，违规出独立错误码 | 表达父向+子向双向约束；缺省允许、向后兼容；声明式可测试 | 布尔集合，无语义权重；跨端实现易失效（需一致性测试） | 协议级、跨端渲染的框架 | **A2UI v1.0**（唯一协议级先例）：`allowedParents`/`allowedChildren` 进规范（2026-08，https://github.com/a2ui-project/a2ui/pull/2155 ）；运行时校验 `UNALLOWED_PARENT`/`UNALLOWED_CHILD`（`a2ui_protocol.md:817-865`；`validation-helpers.ts:369-434`） |
| ③ | **prompt 知识层** | 结构化组合知识进系统 prompt：结构树、映射表、负面知识 | 对模型行为最直接（shadcn 量化"fewer missing wrappers"）；零机制改动 | 无强制力；规则写错会回退（±两位数摆动） | 引导生成侧 | shadcn Composition 结构树（https://ui.shadcn.com/docs/changelog/2026-04-component-composition ）+ skill 映射表（https://github.com/shadcn-ui/ui/blob/3f0c4acdb926c227e3d39f500802815f8de261c3/skills/shadcn/rules/composition.md ）；AVA 五字段图表知识（`src/types.ts:294-310`：features/useCases/dataRequirements/limitations，limitations 即反亲和负面知识，02 §2.1） |
| ④ | **运行时修正层** | 渲染时刻干预：视觉降级 / 流内修正 / 错误回报自纠 | 能"修正"而非仅拒绝；宿主可注入业务规则 | 模型不知情则违规持续发生；启发式有误判风险 | 兜底与业务定制 | assistant-ui "card in card stays plain"（https://www.assistant-ui.com/docs/tools/generative-ui.md ）；OpenUI Gateway "corrects schema violations in the stream" + Autofix（https://www.openui.com/docs/openui-lang/defining-components ） |
| ⑤ | **语言/规范层** | 语法/规范内建组合约束（横向规则：深度、跨槽位互斥） | 能表达其他层表达不了的横向规则；静态可 lint | **业界无先例**（03 §十一.1）；侵入最高、breaking 风险 | 长期演进 | 仅学术呼吁："permissible and non-permissible configurations should be specified as AI-readable part of the component library"（https://dl.acm.org/doi/pdf/10.1145/3828157.3828780 ） |

**【判断】类型学的启示**：五种形态不是互斥选项，而是**可叠层的正交能力**——OpenUI 已有①与④（Gateway），业界证明②③可叠加且互补（A2UI 的 catalog 元数据 + 其组件 description 引导并存；shadcn 的结构树 + OpenUI 的 .ref 校验并存）。整体架构应该"一份数据、多层消费"，而不是在五种里挑一种。

### 1.2 整体方案：单一真相源 + 四层能力模型【判断，逐层附证据】

**核心主张：所有亲和/反亲和知识回到组件定义这一个真相源上，按能力分成四层，每层声明式表达、按各自适合的端执行。**

**第一层：类型层（已有，不动）**——管"哪些子组件能进这个槽位"。
- 现状即能力：`.ref`/`z.union` 槽位白名单，签名进 prompt、validation 剪枝【事实，见 1.1 ①】。这一层继续存在，是四层的地基。

**第二层：关系层（新增，本架构的主要增量）**——管"父向/子向约束"：本组件允许被谁包含（`allowedParents`）、本容器允许包含谁（`allowedChildren`），缺省 = 允许。
- 形式：`defineComponent` 上的**可选 schema 字段**（A2UI 同款语义："If omitted, all parent or child component types are permitted"，https://github.com/a2ui-project/a2ui/pull/2155 ）。
- 为什么需要：类型层管不了父向——"PieChart 只该进 Card"这句话，在 slot typing 里只能反向表达成"Card 的 content 槽白名单包含 PieChart"，而模型把 PieChart 放到 root 下时没有任何一层会拦截【事实：现状反亲和只存在于 description 文本，01 §4.2】。
- 执行端：**校验侧**（lang-core streaming validation 逐边校验，产出 `UNALLOWED_PARENT` 式结构化错误码进 Gateway/Autofix 回路）+ **生成侧**（prompt 序列化为关系清单）。

**第三层：语义层（新增，主要喂 prompt，部分可校验）**——管"业务/图表知识"：AVA 五字段模式（`features / useCases / dataRequirements / limitations`）。
- 为什么是"主要喂 prompt"：饼图适合"占比"、类别 >5 不适用——这类知识是给模型看的选型依据，不是渲染期约束【事实：AVA advisor 的用法就是把它压成目录行喂 LLM，`src/visualization/advisor.ts:100-101`，02 §2.1】。
- "部分可校验"的子集：**密度上限**——类目 >18 / 系列 >6 / 柱 >24 根时降级为表格，这在渲染端可以硬校验执行【事实：AVA `report.mjs:640-653` 正是渲染端硬规则，"Allow about two pixels per column at phone widths"，02 §2.4】。
- 执行端：**生成侧**（prompt 五字段目录）+ **渲染侧**（密度校验与降级）。

**第四层：次序层（新增，标记 + 守卫）**——管"内容顺序语义"：有序内容（步骤、论证链、时序叙事）豁免自动合并与重排。
- 为什么需要：用户架构疑问③的正面回答——"有些内容有先后次序"，合并/重排逻辑必须能识别"这段内容不可乱序"【判断】。
- 形式：组件/容器上的**顺序标记**（如 `ordered`/`sequence` 语义标记），或由组件类型推导（Steps、Accordion、编号列表天然有序——react-ui genui-lib 的布局容器清单里 Steps 在列【事实：01 §1.2】）。
- 依据：AVA 的布局判据正是"可独立阅读性"——"两个短的、**可独立阅读的**图用 pair 并排；长时序**纵向堆叠**且端点对齐"（`skills/ava/references/visualization.md:72-74`，02 §2.3）；CSS Grid dense 的教训：视觉顺序 ≠ 源顺序会伤害可访问性（https://www.w3.org/TR/css-grid-1/#order-accessibility ）。
- 执行端：**渲染侧**（守卫规则消费标记）+ **生成侧**（prompt 教模型给叙事内容选 flow 模式，见第二部分）。

### 1.3 架构级回答："是否通过 schema 定义？"——**是，且只有部分层适合 schema**【判断】

- **是**：四层中前三层都挂在 `defineComponent` 的 zod schema 上（类型层现状即 schema；关系层可选字段；语义层的五字段同样声明为可选元数据）——**机器可读、一份定义三端联动**（prompt 序列化 / 流式校验 / 文档生成），这是 OpenUI 已经证明过的架构路径【事实：`.ref` → 签名进 prompt → validation 剪枝，三端就是同一份组件定义驱动的，03 §四】。
- **边界**：次序层是"标记 + 渲染侧守卫规则"而非纯 schema 约束——顺序语义的可执行部分在守卫（第三部分 3.2），schema 只负责"打标"。
- **明确不做的**：语言/规范层（类型学⑤）不进本架构——业界无先例、其独有能力（横向规则）在关系层+次序层已覆盖当前需求（深度上限可作关系层字段 `maxDepth` 的附属表达，不必动文法）。

**四层 × 三执行端总表**【判断，证据见上文各层】：

| 能力层 | 声明形式（单一真相源） | 生成侧（prompt） | 校验侧（lang-core） | 渲染侧（react-lang/库） |
| --- | --- | --- | --- | --- |
| 类型层 | zod `.ref`/union（已有） | 签名行 | type-mismatch 剪枝（已有） | — |
| 关系层 | `allowedParents`/`allowedChildren` 可选字段 | 关系清单/结构树 | 逐边校验 + `UNALLOWED_*` 错误码 | — |
| 语义层 | 五字段元数据 | 图表目录行 | 密度上限（可校验子集） | 密度降级、fallback 表 |
| 次序层 | `ordered` 标记/类型推导 | 模式教学（flow 适合叙事） | — | 守卫规则 3.2 ④⑤ |

---

## 第二部分：Q2 自适应的整体架构（回答"是整体方案还是只能分情况优化"）

### 2.1 尺寸责任链：容器大小从何而来的正面回答【判断，每环附事实】

**【判断】"图表该多大"不是一个问题，是一条四级责任链——每一级只回答自己的那一段，LLM 只参与第一段：**

```
视口（用户浏览器/断点）
  → 布局系统（选模式：flow 或 grid；断点降级）
    → 容器（grid 模式：语义宽度→span；flow 模式：全宽块；flex：均分兜底）
      → 组件（aspect 预留 / 高度档位 / 密度规则 / 失败回表）
        → 图表库（ECharts 类：按容器绘制，resize 由容器触发）
```

- **LLM 不产像素，只产语义意图**："这卡重要" = `two-thirds`；"这是叙事" = flow 模式/不声明宽度。模型永远不写 `width: 640px`。
- **三家业界同构证据**（三家公司独立收敛到同一责任划分，这是"整体方案"而非 OpenUI 特殊发明的最强论据）：
  1. **AVA**：生成提示词**明令**"默认省略主题、样式和尺寸"（`src/visualization/generator.ts:53`）——LLM 产出零尺寸；尺寸全部由容器 CSS 决定：`.plot{height:clamp(285px,46vw,410px)}`、pie 专用 `aspect-ratio:1.5`（`skills/ava/scripts/report/report.mjs:765`）【事实，02 §2.2–2.3】。
  2. **a2ui**：Agent 侧接口只有 `height`（默认 290），**宽度永不暴露**——"Agent 控高、容器控宽"（`catalogs/vegachart/v1/catalog.json:9-26`；`vegaChart.ts:366-411` 的 `width:'container'` + `autosize:fit`）【事实，02 §1.5】。
  3. **Grafana Assistant + Auto grid**："用一句话描述需求即建看板"——**AI 只产面板，布局全交自动栅格**（https://grafana.com/docs/grafana/latest/visualizations/dashboards/build-dashboards/create-dashboard/ ）【事实，04 §3.3】。
- OpenUI 现状对照【事实】：模型确实不产像素（语言层无尺寸语义，01 §1.2），但**责任链在"容器"一级断裂**——主库容器只会 flex 均分（`Card/index.tsx` L46 `flex:1`），没有"语义宽度→几何"的换算层，所以意图（这卡重要）无处表达。**整体架构补的就是这一级，而不是给每个组件打补丁。**

### 2.2 多模式布局系统：是整体方案，"分情况"被吸收为"模式"【判断】

**架构主张：布局系统显式分成两种模式 + 一条自动升格判据。grid 不是默认，只是模式之一。**

**模式一：flow/stack 模式（叙事/文档/表单流）**
- 形态：全宽块顺序堆叠 + 组件级 aspect 高度；**无栅格、无合并、无重排**。
- 适用：报告、说明、表单、步骤（Steps）、聊天式内容——阅读顺序即生命线（次序层的天然主场）。
- 现状锚点：OpenUI chat 库本来就是单列 Card 流（"Every response is a single Card"，`genui-lib/prompt-options/index.ts` L379–L380）【事实，01 §3.1】。

**模式二：grid/dashboard 模式（图表/卡片簇）**
- 形态：语义宽度枚举 → 12 列 span → `fillLines` 行内再平衡 → orphans 窄屏降级——dashboard 库整套现成（`Row.tsx` L54–L118：SPAN 映射/补列/孤儿处理，本文前轮已逐行核对）【事实】。
- 适用：看板、多图对比、KPI 簇。

**auto 升格判据（模式选择的默认规则）**【判断，判据每条有业界依据】：
1. **显式声明优先**：模型写了 `Row(...)`/`Stack([a, b], "row")`/Dashboard 容器 → 直接 grid 模式（模型意图明确）。
2. **内容信号升格**：同一容器内**≥2 个并列图表卡** → 升格 grid。依据：AVA 的 pair 判据原文——"两个短的、可独立阅读的图用 pair 并排"（`visualization.md:72-74`）；Superset AI 生成看板默认"每行 2 图"（`superset/mcp_service/dashboard/tool/generate_dashboard.py`，04 §2.4）；Metabase 推荐版式"一排数字卡（各 6×3）→ 图表对半分（12×6）→ 全宽表格（24×9）"（SKILL.md，04 §2.5）。
3. **其余一律 flow**：文档型 UI **不被强行塞进网格**——这是对"是否默认网格、是否泛化"的正面回答：**不默认网格、不强行泛化**。

**组件级契约跨模式成立**【判断】：aspect 预留、高度档位、密度降级、失败回表（Q2-D 契约）在两种模式里同样生效——flow 模式的全宽块里饼图照样按 aspect 预留高度。这保证"整体方案"的一致性：模式只改变**容器几何分配**，不改变**组件自适配行为**。

**与升格判据配套的降格判据**【判断】：窄屏断点（<1100px/<720px）下 grid 自动向 flow 退化——dashboard orphans 机制现成（`Row.tsx` L103–L118）【事实】。

### 2.3 架构级回答："12/24 列到底解决什么？"【判断】

12 列**不是全局架构决策，是 grid 模式的内部参数**。它解决三件事：
1. **语义宽度→几何的换算底座**：`two-thirds` → 8 列（`Row.tsx` L54–L61）——没有它，模型的语义意图无法变成像素；
2. **行级再平衡的算术**：`fillLines` 用"行内 span 之和 vs 12"算出补多少列（L69–L95）——"避免留白"的执行机构；
3. **后到组件的 span 算术**：autoplace 判断"剩余列数 ≥ 后到组件默认跨度吗"（Metabase pie 12×8 先例，04 §2.5）——"后到合一"的判定依据。

因此 06 里的"12 vs 24 列"之争降级为：**grid 模式的默认参数取 12**（仓库 dashboard 库现成值，回移零成本）——将来要细粒度（1/6、1/12 档）时加枚举值即可，不影响架构。

---

## 第三部分：流式槽位的实现方案与语义守卫

### 3.1 槽位的三步实现（零 spec 改动）【判断，机制锚点全为事实】

架构主张：**占位是渲染组件的行为，不是语言语义**——语言产物仍然是"剔除后的树"（`spec/language.md` L334 "No placeholders" 不动），渲染器只在剔除前多看一眼：
1. `buildResult`（`packages/lang-core/src/parser/parser.ts` L302–L400）在剔除 unresolved 数组元素**之前**，把数组的**声明长度**记入元信息（一处小改，不触碰流式语义规则 L330/L338）；
2. 元信息随 ElementNode 传给容器组件（Stack/Row）；
3. 容器据此渲染 N 个流光槽位，组件语句到达后**原地升级**——机制即 dashboard 库已上生产的 streaming sheen（`Card.tsx` L20–L72：`streaming` prop + `useBeingWritten` MutationObserver + Sheen 组件；流结束仍无内容的槽转 invalid 态而非空白）。

为什么这是"整体方案"的一部分而非孤立 trick：它让**模型声明数组（`Stack([barCard, pieCard])`）这个已有的语言事实**变成布局系统的输入——模型不写像素、不写槽位，只声明"这里有两个东西"，渲染层负责让两个东西平滑出现。这正是 2.1 责任链在流式维度上的延伸。

### 3.2 语义守卫规则（五条，成条目）【判断，每条附依据】

回应架构疑问③："不能为了不留白而随意组合，有些内容有先后次序"。**守卫是架构的一等公民，不是事后补丁**：

- **守卫一：合并仅发生在模型显式声明的容器内。** `Stack([a, b], "row")` 的数组长度是模型给出的**确定性意图**——引擎只在该容器内部做槽位/合并，绝不在模型没声明关系的两个组件之间"发明"组合。（取代 05/06 里 Q2-C C1 的启发式合并：用确定性信息，不猜。）
- **守卫二：DOM 顺序永不重排。** 所有再平衡（fillLines/compaction）只改变**几何**（span/尺寸），不改变 DOM 顺序与阅读顺序。依据：CSS Grid dense 的规范级警示——视觉顺序 ≠ 源顺序伤害可访问性（https://www.w3.org/TR/css-grid-1/#order-accessibility ）。
- **守卫三：autoplace 仅限并列容器内部；root 级叙事流只追加不回填。** 后到组件没有声明容器时，最多做"追加到当前行/新起一行"，绝不回填历史空洞。依据：Metabase autoplace 的追加型语义（"自动放到既有卡片旁/下方"，SKILL.md，04 §2.5）；contrast 压缩型（RGL/Grafana 负重力）会移动已读内容，仅用于 edit 模式。
- **守卫四：有序内容豁免自动合并与重排。** 次序层标记（`ordered` 或 Steps/时序叙事类组件）出现时，该容器退出一切自动合并/升格逻辑。依据：AVA "长时序纵向堆叠"判据（`visualization.md:72-74`）；CSS Grid 可访问性警示（同守卫二）。
- **守卫五：绝不做跨语义段落的强行并排——宁可留白，也不破坏阅读次序。** 留白问题交给正确的机构解决：行内 `fillLines` 补列 + 组件 aspect 契约。这是本架构对"避免留白"与"语义完整"冲突时的**明确优先级**：语义 > 密度。

### 3.3 prompt 复杂性立场：职责反向移动【判断】

回应架构疑问④："提示词越来越复杂怎么看"——**承认这是真实风险**【事实：OpenUI 官方 Reliability 披露单条规则可让某模型 completion +13pp、错误示例造成两位数回退——规则是高杠杆双刃剑（https://www.openui.com/docs/openui-lang/reliability ）】。

**架构级解法不是"写更好的规则"，而是让每一条规则可以被引擎能力替代**——职责反向移动：

| 引擎能力（渲染侧自治） | 替代掉的 prompt 规则 | 依据 |
| --- | --- | --- |
| `fillLines` 行内自动补列 | "每行填满到 24，至少一张卡顶到行尾"的自检规则 | Metabase SKILL.md 要教这条规则【事实】；OpenUI 有 fillLines 就不用教 |
| 声明槽位预留 | "先写 root 再写内容"之外的流式顺序教学 | spec/prompt 已教 root 先行（`prompt.ts` L358）【事实】，槽位让顺序焦虑消失 |
| autoplace + 默认宽度元数据 | "这行放不放得下"的心算规则 | 模型不心算几何（2.1 责任链） |
| 密度降级（渲染端硬规则） | "类别多时别用饼图"的选型规则一部分 | AVA 渲染端硬规则先例（`report.mjs:640-653`）【事实】 |

**目标态：布局相关 prompt 收窄到两块教学内容**——①语义宽度词表（Width 枚举 + 何时声明）；②组件组结构树（Composition 树，喂 Q1 类型/关系层的可视化）。**参照系：Grafana Assistant 范式（AI 只产面板、布局全交 Auto grid）是"prompt 最窄"的极限形态**；OpenUI 因语言更表达丰富（模型可选宽度），保留两块是平衡点【判断】。

---

## 第四部分：基于以上重新整理的决策问题（4 组架构级）

**【判断】06 的 11 个决策点是参数级；本文把它们上提重组为 4 组架构级决策——参数（12/24 列、aspect 值、缺省策略…）降级为架构决策的附属默认值。**

### 决策 A：能力模型与 schema 形态（对应第一部分）

- **决策内容**：是否认可"单一真相源 + 四层能力模型（类型/关系/语义/次序）"？关系层以可选 zod 字段进 `defineComponent`、缺省允许（A2UI 同款）是否认可？
- **推荐立场**：认可四层模型与缺省允许。理由：四层各就各位（类型层已有、关系层是唯一协议级先例 A2UI 的复刻、语义层是 AVA 生产验证的知识形态、次序层是守卫的声明面）；缺省允许保证生态零迁移（A2UI PR #2155 原文语义）。**不推荐**把横向规则推到语言/规范层（类型学⑤无先例）。
- **附属默认值**（从 06 降级）：D1 缺省允许；D2 结构违规"回报自纠优先+剪枝兜底"、视觉规则降级；D4 库作者声明为主、宿主注入为辅；D3（spec 层）不进主线。

### 决策 B：尺寸责任链与 prompt 边界（对应 2.1、3.3）

- **决策内容**：是否认可"LLM 只产语义意图、布局层产尺寸"的责任链？prompt 教学内容收窄到"语义宽度词表 + 组件组结构树"两块是否认可？
- **推荐立场**：认可。理由：三家业界同构证据（AVA/a2ui/Grafana Assistant）独立收敛到同一责任划分，是本架构最硬的依据；prompt 收窄直接化解架构疑问④，且每块收窄都有对应引擎能力兜底（3.3 表），不是"少教了就变差"而是"不用教了"。
- **附属默认值**（从 06 降级）：D7 高度来源（aspect 推导落档位、行内 max、table/text 允许 fit）；D9 饼图 aspect 默认 1.5、图例远程化/禁用 1:1。

### 决策 C：布局模式与升格判据（对应 2.2）

- **决策内容**：是否认可"flow/grid 双模式 + auto 升格判据（显式声明优先；≥2 并列图表卡升格；其余 flow）"？grid 不做默认、组件契约跨模式是否认可？
- **推荐立场**：认可。理由：双模式把"分情况优化"吸收为架构内的模式选择；升格判据每条有业界依据（AVA pair 判据/Superset 每行 2 图/Metabase 版式）；文档型 UI 不被强行网格化，直接回应"是否泛化"的疑虑。
- **附属默认值**（从 06 降级）：D5 栅格口径——降为 **grid 模式内部参数取 12**（dashboard 现成值，回移零成本）；D6 重排——流式追加型 + 行内 fillLines，compaction 仅 edit/显式。

### 决策 D：槽位与语义守卫（对应 3.1、3.2）

- **决策内容**：是否认可"占位=渲染组件行为"的库层路线（零 spec 改动）？五条守卫规则（尤其守卫五"宁可留白不破坏次序"的优先级）是否认可？
- **推荐立场**：认可。理由：库层路线有 dashboard 生产先例且不触碰 spec L334/L338；五条守卫把用户的疑虑③变成可执行的架构约束——守卫一用确定性声明替代启发式猜测，守卫五给出语义>密度的明确优先级。
- **附属默认值**（从 06 降级）：D8 槽位预留=库层路线；D10 已重框为设计原则（容器驱动型图表契约，ECharts 接入=薄 wrapper，无需决策）。

### 06 → 07 映射关系（哪些不变、哪些重述）

| 06 分阶段路线 | 在本架构中的位置 | 变化 |
| --- | --- | --- |
| 阶段 0：Q2-D 图表契约 + Q1-D prompt 结构树 | 组件契约层（跨模式）+ 语义层/引导（决策 A/B） | **不变**；结构树重述为"目标态 prompt 两块"之一 |
| 阶段 1：Q2-A 宽度回移 + Q1-A 亲和元数据 | 关系层 schema 字段 + grid 模式容器层（决策 A/C） | **基本不变**；12 列从"全局口径"降为"grid 模式内部默认参数" |
| 阶段 2：Q2-B 引擎 + Q1-C pass | 第三部分整体（槽位+autoplace+守卫+pass 基建） | **重述并扩展**：新增次序层与五条守卫（06 未有）、新增双模式升格判据（06 未有） |
| 06 的 11 个决策点 | 降级为 4 组架构决策的附属默认值 | 收敛 |

---

## 第五部分：Demo 验证驱动预演（终稿格式的样板）

**【判断】每个架构主张配一个最小可演示验证场景。以下 8 个 demo 覆盖四组架构决策的全部关键主张，格式即终稿的 demo 驱动格式。**

| # | Demo 场景 | 验证的架构主张 | 预期可观测行为 | 涉及文件/改动点 | 成功判据（可测量） |
| --- | --- | --- | --- | --- | --- |
| 1 | **违规嵌套拦截**：定义测试组件 `allowedParents:["Card"]`，喂入把它挂在 root Stack 下的程序 | 关系层 + 校验侧（决策 A） | 流式 chunk 到达即剔除该组件，onError 收到 `UNALLOWED_PARENT` 式错误码；给模型纠错指令后重发正确嵌套 | `packages/lang-core/src/library.ts`（字段）、`parser/validation.ts`（逐边校验）、`parser/prompt.ts`（序列化） | 违规组件在语句完成后的下一帧内消失；错误码结构化可解析；单测覆盖父向/子向/双向三种违规 |
| 2 | **密度降级**：30 个类目的柱状图 | 语义层渲染端硬规则（决策 A/B） | 自动渲染为表格并显示"Too many categories"式理由 | Charts 组件 + 语义层五字段元数据 | 类目 >18 → 表格；理由文本出现在 UI；无 console error |
| 3 | **有序内容守卫**：Steps 流程后到一张图表卡 | 次序层 + 守卫四（决策 D） | 图表卡追加在 Steps 之后，绝不并排进 Steps 行 | 次序标记 + 渲染侧守卫 | DOM 顺序 == 语句顺序（MutationObserver 记录并断言） |
| 4 | **aspect 契约**：饼图放半宽槽 | 组件契约跨模式（决策 B/C） | 槽位按 1:1.5 预留"圆+图例"，无右侧留白；图例远程化时切 1:1 | `Charts/PieChart`（schema + orchestrator 改造） | 卡片 bounding box 宽高比 ≈1.5±0.1；settle 后 resize 调用 ≤1 次 |
| 5 | **模式升格**：先流式输出标题+段落（flow），再输出含 2 张图表卡的 Row | 双模式 + 升格判据（决策 C） | flow 段全宽堆叠不受影响；Row 到达即 grid 模式；前面的 flow 内容 DOM 节点不动 | 升格判据 + 容器组件 | 前段 React key 稳定（无重挂载）；仅该容器应用栅格 |
| 6 | **声明槽位**：流式输入 `chartsRow = Stack([barCard, pieCard], "row")` | 槽位三步实现（决策 D） | 语句完成即出 2 个半宽流光槽；barCard 到达原地填左槽（直接按半宽绘制）；pieCard 填右槽 | `parser.ts` buildResult（声明长度元信息）、主库 Stack/Card 加 streaming sheen（参照 dashboard `Card.tsx` L20–L72） | 柱图 resize 恰好 1 次（对照现状 2 次：满宽→挤半宽）；全程无 flex 重排（ResizeObserver entry 计数） |
| 7 | **行平衡与 autoplace**：模型漏写宽度，后到组件无声明 | fillLines + autoplace span 算术（决策 C/D） | 行内卡片自动补满 12 列无空洞；后到组件并入当前行或新起行 | grid 容器（`fillLines` 回移）+ autoplace | 行内卡片宽度和 == 容器宽；后到组件并入后同行卡片宽度变化 ≤1 次 |
| 8 | **prompt 收窄**：改造前后系统 prompt 对比 + benchmarks 样本回放 | 职责反向移动（决策 B） | 布局相关教学内容只剩"宽度词表 + 结构树"两块 | prompt 组装（`prompt.ts`）+ 各库 prompt-options | 布局规则条数与 token 数下降（diff 可展示）；46 屏基准 completion rate 不降（方法参照 OpenUI 官方 benchmark，https://github.com/thesysdev/openui/pull/1001 ） |

**【判断】Demo 优先级**：6（声明槽位，用户核心痛点）→ 1（关系层校验）→ 4（aspect）→ 7（行平衡）→ 5（升格）→ 2/3（语义/次序守卫）→ 8（prompt 收窄，须在引擎能力上线后测才有意义）。

---

## 附：证据锚点索引（本文引用的本地源码与 URL 汇总）

**本地源码（OpenUI）**：`packages/lang-core/src/library.ts` L37–L97（.ref/类型层）；`packages/lang-core/src/parser/parser.ts` L302–L400（buildResult/槽位改造点）；`packages/lang-core/src/parser/prompt.ts` L358（root 先行教学）；`packages/lang-ui/src/signature.ts` L145–L215（union 序列化）；`packages/react-ui/src/genui-lib/Card/index.tsx` L46（flex:1 均分）；`packages/react-ui/src/genui-lib/prompt-options/index.ts` L379–L380（chat 单列 Card）；`packages/libraries/dashboard/src/components/structure/Row/Row.tsx` L5/L20/L54–L61/L69–L95/L103–L118（档位/max/SPAN/fillLines/orphans）；`packages/libraries/dashboard/src/components/structure/Card/Card.tsx` L20–L72/L79–L95（sheen）；`packages/libraries/dashboard/src/lib/prompt-options/examples.ts` L13（two-thirds+third）；`spec/language.md` L330/L334/L338（流式三规则）；`spec/overview.md` L140（unresolved 语义）。
**本地源码（a2ui/AVA）**：a2ui `specification/v1_0/docs/a2ui_protocol.md:817-865`、`validation-helpers.ts:369-434`、`catalogs/vegachart/v1/catalog.json:9-26`、`vegaChart.ts:366-411`；AVA `src/types.ts:294-310`、`src/visualization/advisor.ts:100-101`、`src/visualization/generator.ts:53`、`skills/ava/references/visualization.md:72-74`、`skills/ava/scripts/report/report.mjs:640-653/749-773`。
**URL**：A2UI 规范 https://a2ui.org/specification/v1.0-a2ui/ ；PR #2155 https://github.com/a2ui-project/a2ui/pull/2155 ；shadcn Composition https://ui.shadcn.com/docs/changelog/2026-04-component-composition ；shadcn skill composition.md（github 同上）；assistant-ui https://www.assistant-ui.com/docs/tools/generative-ui.md ；OpenUI Reliability https://www.openui.com/docs/openui-lang/reliability ；OpenUI Defining Components（Gateway）https://www.openui.com/docs/openui-lang/defining-components ；Grafana Create dashboards（Auto grid/Assistant）https://grafana.com/docs/grafana/latest/visualizations/dashboards/build-dashboards/create-dashboard/ ；Metabase SKILL.md https://github.com/metabase/metabase/blob/e2b9d08291bff806cfcf4f92e4d3e9a30ca37961/resources/mcp/v2/skills/dashboard-layout/SKILL.md ；Superset generate_dashboard.py https://github.com/apache/superset/blob/cdb6c8e0c90aacbe0f9c998a7f580d9daf00859b/superset/mcp_service/dashboard/tool/generate_dashboard.py ；W3C css-grid-1 §4 https://www.w3.org/TR/css-grid-1/#order-accessibility ；学术 https://dl.acm.org/doi/pdf/10.1145/3828157.3828780 ；OpenUI benchmark https://github.com/thesysdev/openui/pull/1001 ；ECharts Handbook https://echarts.apache.org/handbook/en/concepts/chart-size/ 。

*本文为架构层文档，非终稿。用户对第四部分 4 组架构级决策（A 能力模型 / B 责任链与 prompt 边界 / C 模式与升格 / D 槽位与守卫）拍板后，终稿按第五部分 demo 驱动格式产出。*
