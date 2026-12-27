# 06 · 决策者指南：OpenUI 流式渲染两大命题——方案详解、最优方案追究与 11 个决策点

> **文档定位**：本文面向**未读过调研笔记的决策者**，完全自包含。基于 01–05 全部材料（[01-openui-audit.md](01-openui-audit.md)、[02-a2ui-ava-audit.md](02-a2ui-ava-audit.md)、[03-industry-genui.md](03-industry-genui.md)、[04-adaptive-layout.md](04-adaptive-layout.md)、[05-proposals-for-review.md](05-proposals-for-review.md)）产出。**这不是终稿**——终稿等用户最终拍板后另做。
> **阅读约定**：结论统一标注 **【事实】**（有文件行号或 URL 直接证据）或 **【判断】**（基于事实的推理与推荐，欢迎挑战）。所有行号以当前工作区为准，关键锚点本文已逐一复核（复核清单见文末）。
> **背景一句话**：OpenUI（thesysdev/openui）是"模型流式生成 OpenUI Lang 语句 → 浏览器边流边渲染"的生成式 UI 框架。用户要解决两大痛点：**Q1** 模型生成的组件嵌套组合经常违规（图表不进卡片、表单套表单）；**Q2** 图表布局不自适应（"后到的饼图与前面占半屏的柱状图合一"做不好、留白多）。

---

## 一、8 套方案决策者速览

### Q1-A：组件库静态亲和元数据，三端联动（库声明 → prompt 序列化 → 运行时校验）

解决什么：模型写出违规嵌套（如 `Text("hi")` 直接挂在 root 下、`PieChart` 裸放在 `Section` 里不进 `Card`）时，**当前没有任何机器强制**——反亲和规则只写在组件 description 的散文里（如 `openuiLibrary.tsx` L217 "NEVER nest Form inside Form"），违规照样渲染，用户看到布局散乱的界面，模型也不知道自己错了。怎么做：在组件定义上新增可选字段 `allowedParents`/`allowedChildren`（对标 Google A2UI v1.0 协议的同名机制，https://a2ui.org/specification/v1.0-a2ui/ ），prompt 自动打印成结构树给模型看，解析器在每个流式 chunk 逐边校验，违规产生结构化错误码（对标 a2ui 的 `UNALLOWED_PARENT`/`UNALLOWED_CHILD`）进 OpenUI 现成的 Gateway 流内修复 + Autofix 自纠回路。做完后的变化：模型把 `PieChart` 放 `Section` 下 → 流式瞬间即被剔除并回报"PieChart 只能进 Card"，模型下一轮自动改正；prompt 里模型看到每个组件的合法父/子清单而不是散文。不选会怎样：违规嵌套继续渲染，组合质量完全依赖模型自觉和 description 文案质量。改动位置：`packages/lang-core/src/library.ts`（字段）、`prompt.ts`（序列化）、`validation.ts`（校验）。工作量 10–20 人日。

### Q1-B：语言/规范层结构约束（横向规则）

解决什么：某些规则用类型白名单表达不了——"Card 嵌套深度 ≤2""Table 不得出现在 Modal 内""同类图表 ≥2 时自动并排"这类**横向/跨槽位规则**，目前只能靠把所有可能子类型枚举进 union（组合爆炸）或写 prompt 散文。怎么做：修订语言规范（`spec/language.md`），给 LibrarySpec 增加结构规则对象（深度上限、跨槽位互斥、兄弟约束），解析器在树级别执行。做完后的变化：写错嵌套深度的语句在解析层直接报错，且可做静态 lint。不选会怎样：这类规则永远停留在 prompt 文本，无强制力。改动位置：spec + `packages/lang-core`（parser/validation），涉及 spec 版本演进。工作量 20–40+ 人日。**【判断】业界无先例**（03 §十一.1：a2ui 是 per-type 列表、OpenUI 是 per-slot 类型，无人做语言层），是 8 套中侵入最高、风险最大的一套。

### Q1-C：流式渲染后处理 normalizer（可插拔规则 + 修正/降级）

解决什么：不想改语言、不想改组件定义，但需要在渲染时刻干预组合。怎么做：在 react-lang 的渲染树构建后加一个可插拔 pass：宿主注册规则，动作不止"拒绝"，还能**移动**（模型把 `Text` 放 root → 自动包进 `Card` 再渲染，模型语句不动）和**视觉降级**（卡片套卡片自动去掉内层卡片样式——assistant-ui 官方做法 "A card inside another card stays plain"，https://www.assistant-ui.com/docs/tools/generative-ui.md ）。做完后的变化：违规结构被悄悄修正或降级，用户看到的是合规 UI；模型收到结构化错误事件可自纠。不选会怎样：要么违规放行，要么必须走 Q1-A/B 的机制改动。改动位置：`packages/react-lang`（新增 pass），零语言改动。工作量 5–15 人日。

### Q1-D：prompt 结构化组合知识（Composition 树 + Item→Group 映射表）

解决什么：模型**看不到**组件的组合结构——现在 prompt 里只有一行行签名和散文 notes，模型全靠猜"谁包谁"。怎么做：为每个组件组写 shadcn 式 Composition 结构图（如 `CardHeader → {CardTitle, CardAction} / CardContent / CardFooter`）和成文映射表（"Items always inside their Group component"），替换现在的散装提示；图表组件补写 limitations 负面知识（"饼图类别 >5 不适用"——AVA 五字段先例）。做完后的变化：shadcn 官方量化结论是 LLM "fewer missing wrappers, fewer wrong hierarchies"（https://ui.shadcn.com/docs/changelog/2026-04-component-composition ）；OpenUI 官方 Reliability 数据是**单条规则曾让某模型完成率 +13 个百分点**（https://www.openui.com/docs/openui-lang/reliability ）。不选会怎样：组合正确率继续依赖散文质量，且写错的规则会造成两位数回退（同一来源的双向证据）。改动位置：各库 prompt-options/description 文本，**零代码机制改动**。工作量 2–5 人日。

### Q2-A：组件默认尺寸元数据 + 语义宽度声明

解决什么：主库里行内多卡**只能 50/50 均分**（`Card` 是 `flex: 1`，`packages/react-ui/src/genui-lib/Card/index.tsx` L46）——"柱状图 2/3 + 饼图 1/3"这类业务诉求表达不了；模型也不知道每张卡占多宽、"这行还放不放得下"。怎么做：把仓库内 dashboard 库**已实现**的一套搬回主库——Width 枚举（quarter/third/half/two-thirds/three-quarters/full 映射 12 列栅格，`packages/libraries/dashboard/src/components/structure/Row/Row.tsx` L54–L61）、`fillLines()` 不满一行自动把剩余列均摊给行内各卡（L69–L95，直接命中"避免留白"）、窄屏孤儿降级（L103–L118）。做完后的变化：模型写 `Card("Revenue", [BarChart…], "two-thirds")` + `Card("Share", [PieChart…], "third")` → 一行 2/3+1/3；模型漏写宽度时行自动补满不留洞。不选会怎样：柱图+饼图永远均分或各占一行；这个"two-thirds+third"官方示范在 dashboard 库已存在（`packages/libraries/dashboard/src/lib/prompt-options/examples.ts` L13）但主库用不上。改动位置：主库组件 schema + Row/Grid 实现（回移为主）。工作量 10–15 人日。

### Q2-B：流式栅格打包引擎（renderer 端布局协调器 + 槽位预留）

解决什么：**"后到组件"的跳动**——这是用户核心场景"后到饼图与占半屏柱状图合一"的直接痛点（全过程演示见 D8）。怎么做：①利用 OpenUI 独有的机会——`row = Stack([barCard, pieCard])` 这条语句**先于**两个子组件到达，数组里的名字是"已声明未到达"，渲染器据此渲染 **N 个流光槽位**（dashboard 库 `Card.tsx` L20–L72 的 streaming sheen 机制现成，本文已核对源码）；组件到达后**原地升级**进槽位，零重排。②对没写进同一容器的后到组件，执行仪表盘界成熟的"插入即重排"五步（查剩余跨度 → 能填则填 → 不足则收缩或换行 → 消洞 → 图表 resize，Grafana/Metabase/react-grid-layout/gridstack 四家先例，04 §2、§4.1）。做完后的变化：流式过程中用户先看到 2 个半宽流光槽 → 柱图原地填入第一个槽 → 饼图原地填入第二个槽，全程无"满宽→被挤扁"的跳动。不选会怎样：跳动持续存在（见 D8 的逐步演示），且模型漏写宽度时无兜底。改动位置：`packages/react-lang`（协调 pass）+ 主库容器组件。工作量 20–40 人日。

### Q2-C：后处理合并 pass / 编辑重写回路

解决什么：同 Q2-B 的后到合并，但**不想引入常驻引擎**时的轻量替代。怎么做：C1 在渲染树层面做"布局意图推断"——发现"孤儿半宽卡 + 后到的半宽卡"自动合并进同一行（复用 `fillLines` 逻辑）；C2 检测到留白时走 OpenUI 现成的 edit merge 机制重发 Row 语句（`packages/lang-core/src/parser/merge.ts` L91–L133 同名替换）。做完后的变化：流结束或发现留白时修正一次。不选会怎样：后到合并完全靠模型自己写对容器。改动位置：renderer pass（C1）或宿主 agent 层（C2）。工作量 C1 10–15 人日、C2 5–10 人日。**【判断】C1 的启发式"何时该合并"难写对**——把语义无关的两张图强行并排比不合并更糟；C2 多一轮模型调用延迟。

### Q2-D：图表组件容器契约（aspect 三分法 + 密度降级 + 失败回表）

解决什么：三个图表层硬伤——①饼图**自撑方形**（clamp 150–500px，`packages/react-ui/src/components/Charts/hooks/polar/useCategoricalChartOrchestrator.ts` L90–L96），放进半宽槽就产生右侧/下方留白；②容器测得 0 宽时图表塌陷或拉错动画；③数据过密时图表不可读。怎么做：每个图表组件实现统一契约——高度走协议（模型可设，默认档位）+ 宽度走容器（ResizeObserver → resize）+ 按 aspect 预留空间（防布局跳动）+ 0 宽兜底 400px 先渲染（a2ui VegaChart 先例）+ 类目 >18/系列 >6 自动降级成表格并说明原因（AVA 先例）+ 渲染失败显示数据表不留白块。做完后的变化：饼图在半宽槽里按 1:1.5 预留"圆+图例"空间贴合槽位；30 个类目的"柱状图"自动变表格并写明"Too many categories"。不选会怎样：留白与不可读持续；**且这是其他三套 Q2 方案的地基**——容器契约不满足，A/B/C 的尺寸计算全部落空。改动位置：`packages/react-ui/src/components/Charts/`（组件库 only）。工作量 5–10 人日/图表家族。

---

## 二、最优方案追究（用户核心诉求：给出明确主张，不是菜单）

### 2.1 终局架构【判断】

**主张的最优终局架构 = Q2 三层主线（D → A → B）+ Q1 两层主线（D → A）+ 一个共用基建（Q1-C 与 Q2-C C1 合并为同一套渲染树 pass 框架），分三个阶段落地。**

```
组件层（地基）   Q2-D 图表容器契约：aspect/档位/0宽兜底/密度降级/失败回表
     ↓
声明层          Q2-A 尺寸元数据+Width 枚举回移：模型可说 two-thirds/third，行自动补满
     ↓
引擎层          Q2-B 流式栅格引擎：声明槽位预留 + autoplace + compaction + resize 协调
     ↘ 共用基建：Q1-C/Q2-C C1 渲染树 pass 框架（宿主可插拔规则）

引导层          Q1-D prompt 结构树（模型看得见组合结构）
     ↓
校验层          Q1-A 亲和元数据三端联动（机器强制 + 错误自纠回路）
```

### 2.2 为什么这套是"业界先例 × 仓库现成度 × 痛点命中率"的交集最优【判断，依据如下】

| 方案 | 业界先例强度【事实为主】 | 仓库现成度【事实】 | 用户痛点命中率【判断】 |
| --- | --- | --- | --- |
| **Q2-D** | **强**：a2ui VegaChart（Agent 只控高、宽度容器、0 宽兜底，02 §1.5）、AVA（pie aspect-ratio:1.5、密度降级、fallback 表，02 §2.3–2.5）、Chart.js（径向图 aspectRatio=1，https://www.chartjs.org/docs/latest/configuration/responsive.html ）三家各自独立收敛到同一契约 | ResizeObserver 已有（`useContainerSize.ts` L13–L39）；aspect/降级/fallback 无 | 命中"避免大量留白"的直接根源 |
| **Q2-A** | **强**：Metabase 按类型默认尺寸表（pie 12×8）+ autoplace、Superset 默认 4 列×50 单位、Grafana repeat 自动调宽（04 §2） | **最高**：dashboard 库全套现成（Width 枚举+SPAN 12 列+fillLines+orphans+行高推断，Row.tsx 本文已逐行核对），回移而非发明 | 命中"合一只能 50/50"痛点 |
| **Q2-B** | **中**：部件全有先例（Grafana 负重力/Auto grid、Metabase autoplace、RGL compactor、gridstack top gravity、a2ui 占位原地升级），但"流式+图表+栅格合并"三合一无单一现成系统（04 §4.3；03 §十一.7 明确这是业界空白） | **中**：sheen（Card.tsx L20–L72 现成）、rendersSame memo（Renderer.tsx L174–L236 现成）、fillLines（现成）——部件齐、组合需自研 | **唯一**命中"后到合并/消跳动"痛点 |
| **Q1-D** | **强**：shadcn 2026-04 官方 Composition（量化"fewer missing wrappers"） | componentGroups/notes 雏形已在（01 §4.2） | 命中"嵌套违规"的生成侧 |
| **Q1-A** | **强**：A2UI v1.0 协议级（allowedParents/allowedChildren + 运行时校验 + 错误码，03 §三） | .ref/z.union 已是半个实现（03 §四） | 命中"嵌套违规"的强制侧 |

**交集逻辑**：用户两大痛点各自需要"三件套缺一不可"——
- 痛点"后到饼图与半屏柱合一"：没有 Q2-B 没有槽位（跳动依旧）；没有 Q2-A 比例只有均分；没有 Q2-D 饼图还是方形自撑（合一了也留白）。**三套必须全上，缺任何一套用户都能感知到缺陷。**
- 痛点"嵌套组合违规"：没有 Q1-D 模型看不到结构（错误持续产生）；没有 Q1-A 没有强制（看到了也可能不守）。**引导+校验双层是业界默认组合拳**（shadcn 文档+规则 与 OpenUI 自身 .ref 校验并存即是此理，03 §十二.2）。

### 2.3 排除了什么、为什么排除【判断】

- **Q1-B（语言/规范层）排除出主线**：业界无先例（03 §十一.1）；侵入最高（spec 版本演进、breaking 风险）；其独有覆盖（横向规则）与用户当前两大痛点不直接相交——G1–G3 差距已被 Q1-A+D 覆盖。保留为长期选项，触发条件：未来要做"生成前合法性搜索"（a2ui cascade router 图模型可借鉴，02 §1.3）或官方核心库需要强保证时。
- **Q2-C C1（启发式树改写合并）排除出主线**：它试图**猜**"哪两卡该合并"，而 Q2-B 的声明槽位是模型**明确给出**的确定性信息（`Stack([barCard, pieCard])` 数组长度）——用确定性信息替代启发式猜测，工程上严格更优。C1 的 pass 框架保留（与 Q1-C 共用基建），但其"自动合并"规则不启用。
- **Q2-C C2（edit-loop）降级为 edit 模式增强**：多一轮模型调用延迟，不适合流式主线；但 OpenUI edit 面本来就支持重发 root 语句（merge.ts L91–L133），作为"流结束后的布局修正"按钮保留价值。

### 2.4 分阶段路线图【判断，含可感知验收标准】

**阶段 0（第 1 周）——打底：Q2-D + Q1-D**
- 交付物：饼图 aspect 改造（废弃方形自撑）、图表 height 档位化、0 宽兜底、密度降级、失败回表；各组件组 Composition 结构树 prompt。
- 解决用户哪个痛点：饼图方形留白（立即可见）；模型嵌套错误率。
- 验收标准（可演示）：①同一"半宽柱+半宽饼"并排场景，改造前后截图对比，右侧无留白；②构造 30 类目柱状图 → 自动降级为表格并显示理由；③benchmarks 样本回放，`Text` 裸放 root 等违规频次对比（shadcn 经验预期下降，03 §7.1）。

**阶段 1（第 2–3 周）——声明：Q2-A 回移 + Q1-A 元数据**
- 交付物：主库 Width 枚举 + `fillLines` + orphans（从 dashboard 移植）；`defineComponent` 增加 allowedParents/allowedChildren + prompt 序列化 + 校验错误码。
- 解决：50/50 均分无比例；违规嵌套无机器强制。
- 验收标准：①模型在主库输出 `two-thirds`+`third` 同行组合（复现 dashboard examples.ts L13 官方示范场景）；②故意诱导模型写 `PieChart` 裸进 `Section` → 收到结构化错误码 → 模型自纠后正确进 Card（演示 onError→Gateway 回路）；③窄屏（<1100px）半卡自动变全宽（orphans 行为）。

**阶段 2（第 4–8 周）——引擎：Q2-B 流式栅格引擎 + Q1-C pass 框架**
- 交付物：声明槽位预留（渲染器记录数组声明长度 → 容器渲染 N 个流光槽）、autoplace 后到合并、行内 compaction、图表 resize 协调；Q1-C 可插拔规则框架（与 pass 共用）。
- 解决：**用户核心场景**——后到合并的跳动。
- 验收标准（核心演示）：流式输入 `chartsRow = Stack([barCard, pieCard], "row")` → 屏幕立即出现 2 个半宽流光槽 → `barCard` 语句到达原地填入左槽（柱图按半宽绘制，**不再先满宽**）→ `pieCard` 到达原地填入右槽 → 全程无 flex 重排、无图表重绘闪烁（对照当前行为的 D8 演示录屏）；②模型漏写宽度的后到组件自动并入当前行（autoplace）。

**长期（不排期，触发条件见 2.3）**：Q1-B spec 层、Q2-C C2 edit 修正按钮、语义/加权亲和（业界空白研究项）。

---

## 三、11 个决策点逐一详解

> 每个决策点固定四段：①解决什么问题（当前真实行为场景演示）；②选项具体含义（选/不选的差异、要改哪些文件）；③后果与风险；④推荐+理由。D5、D8、D9、D10、D11 按用户要求重点展开；D1–D4、D6–D7 篇幅略短。

### D5：栅格口径——12 列还是 24 列？（重点展开）

**① 解决什么问题**。所有 Q2 方案（宽度枚举、槽位预留、autoplace、compaction）都要先回答"一行分成几格"。不定口径，后续每一层的实现和 prompt 教学都无法开始。

**② 选项具体含义（用两个用户场景演示）**【事实：排布数学】：
- **场景 A：半屏柱 + 半屏饼**。12 列：柱占 6 列、饼占 6 列；24 列：柱占 12 列、饼占 12 列。**屏幕上的实际像素排布完全相同**。
- **场景 B：2/3 柱 + 1/3 饼**（dashboard 官方示范 `examples.ts` L13 的场景）。12 列：`two-thirds`=8 列 + `third`=4 列（`Row.tsx` L54–L61 的 SPAN 映射，本文已核对）；24 列：16 列 + 8 列。**实际排布仍然完全相同**。
- **结论：对语义枚举档位（quarter/third/half/two-thirds/three-quarters/full），12 列与 24 列表达力等价**。差异只出现在细粒度档：1/6 宽的卡（一行 6 张 KPI）在 12 列下没有现成枚举（quarter=3 列是 1/4，最小档），要加枚举值；1/12 宽（一行 12 张迷你卡）只有 24 列能表达（2 列宽）。

**③ 仓库现状与业界事实**：
- 【事实】dashboard 库**已是 12 列**：SPAN 表（`Row.tsx` L54–L61）与 `fillLines` 的硬编码（L76 `spare = 12 - used`、L86 `used + span > 12`）均为 12。
- 【事实】业界分裂：Metabase/Grafana 用 24 列（Metabase SKILL.md，04 §2.5；Grafana JSON model，04 §2.3），Superset/react-grid-layout 用 12 列（04 §2.1/2.4）。
- 【判断】Metabase/Grafana 选 24 是服务**人工拖拽任意跨度**的自由编辑场景；OpenUI 是**模型生成语义档位**（模型写 "two-thirds" 而非 "span 17"），不需要连续跨度精度。

**选 12 会怎样**：Q2-A 从 dashboard 回移**零代码改动**（SPAN/fillLines/orphans/widthClass/CSS 原样搬）；prompt 教学文本现成。缺点：将来要 1/6 档时需加一个枚举值（quarter 已是 3 列=1/4，加 "sixth"=2 列即可，渐进无损）。
**选 24 会怎样**：回移时要同步改 SPAN 表（全部×2）、fillLines 常量、widthClass 及其 CSS、prompt 文本——现成实现也要动；换来的是 1/12 细档能力（当前无业务场景需要）。改动文件：`packages/libraries/dashboard/src/components/structure/Row/Row.tsx`、`src/shared/schema.ts`（widthClass）、相关 SCSS。

**④ 推荐**【判断】：**12 列**。理由：回移零成本 + 语义枚举表达力已证明够用（dashboard 生产在用）+ 细档需求出现时加枚举值渐进演进即可。风险提示：若未来产品方向转向"用户拖拽编辑面板"（对齐 Grafana/Metabase 交互），届时 24 列更细——但那是另一个产品决策，不应现在预支成本。

### D8：槽位预留——库层还是 spec 层？（重点展开）

**① 解决什么问题：先看"无预留"时用户看到的跳动全过程**【事实，基于源码逐步推演】：
1. 模型流式输出 `chartsRow = Stack([barCard, pieCard], "row")`。这条语句完成时，`barCard`/`pieCard` 两个名字还是 **unresolved**（"not yet, not error"，`spec/overview.md` L140）。
2. `buildResult` 把 unresolved 引用**从数组中剔除**（`spec/language.md` L334 "No placeholders … not shown as a hole or skeleton"，本文已核对原文）→ 屏幕上这一行渲染 0 张卡。
3. `barCard` 语句到达 → 行内渲染 1 张卡，Stack 是 flex 容器、Card 是 `flex: 1`（`Card/index.tsx` L46）→ **柱状图卡独占整行宽**（如 1200px），D3 图表按 1200px 宽绘制完成。
4. `pieCard` 语句到达 → children 数组从 1 变 2 → flex 重排，柱图卡**瞬间缩到 600px** → ResizeObserver 触发（`useContainerSize.ts` L13–L39）→ 柱状图**整图重绘**（每根柱的位置、坐标轴、标签全部重算）。
5. **用户视角**：一张满宽图表"咔一下"被挤扁半宽、闪一帧重绘——这就是"先满宽后挤半宽"。仓库自己的基线样本就是这样（`benchmarks/samples/dashboard.oui` L21–L29 的 BarChart 卡+PieChart 卡并排）。

**"预留后"的同一场流**【事实：dashboard 库已有实现 + 设计】：
1. 渲染器在剔除 unresolved **之前**记录数组的声明长度 = 2。
2. 容器据此渲染 **2 个流光槽位**（sheen 机制：dashboard `Card.tsx` 接收 `streaming` prop；正在写的卡 = DOM 里最后一张、内容未到的卡显示 loading shimmer，`useBeingWritten` 用 MutationObserver 判定，`Card.tsx` L20–L72 + L79–L95，本文已逐行核对——**这套代码已经在仓库里生产运行**）。
3. `barCard` 到达 → **原地升级**第一个槽：槽位本来就是半宽，柱图直接按 600px 绘制，**没有"先满宽"阶段**。
4. `pieCard` 到达 → 原地升级第二个槽。**零 flex 重排、零图表重绘。**

**② 两条路线的选项含义**：
- **库层路线（推荐方向）**：占位是**渲染组件自己的行为**。语言产物（解析树）仍然是"剔除后的树"（spec L334 不动）；渲染器在 `buildResult` 剔除前把"声明长度"作为元信息传给容器组件，容器自行渲染流光槽。要改的文件：`packages/lang-core/src/parser/parser.ts`（buildResult L302–L400 内记录声明长度进 meta，一处小改，不动流式语义）或 `packages/react-lang`（evaluateRoot 前截获）；主库 `Stack`/`Card` 加 streaming prop + Sheen（参照 dashboard `Card.tsx`）；Sheen 组件从 dashboard `components/shared/States` 提取到共享位置。**不改 spec、不改既有测试语义。**
- **spec 层路线**：把"unresolved 引用以占位节点形式传给渲染器"写进语言规范——即修订 `spec/language.md` L334 条款，同步改 L590 的 benchmarks 基线描述（"no errors and no placeholders"）、`spec/overview.md` L152–L154 的示例语义、`packages/lang-core` parser 实现、全部既有测试。**所有库**获得一致的占位语义，但这是一次规范级 breaking 变更。

**③ 后果与风险**：
- 张力本质【事实】：L334 的原文约束的是**语言产物**（树里不留 hole）；而 dashboard 库**已经**在库层做占位（流式中内容未到的卡显示 loading，`Card.tsx` L32–L38 注释明说 "any whose content hasn't arrived … loads"）且 spec 未改——即**仓库自身实践已背书库层路线的合法性**。
- 库层路线的风险：①"声明长度"截获点要小心不能破坏"流式等于批解析"（L338）——预留是渲染期行为，最终树必须等价（可实现，声明长度只是元信息）；②模型若不先写数组（edit 模式追加/重发 root）→ 声明长度变化，仍有一次 reflow（但比无预留好）；③模型截断、内容永不到达 → 残留流光槽需要处理：流结束信号（`isStreaming=false`）把空槽转为 invalid 提示或收起（dashboard `Card.tsx` L39–L40 的 invalid 态先例："a card left with no content … say so instead of drawing a blank card"）。
- spec 层路线的风险：规范变更周期、生态同步成本、与既有基准/测试的全量回归。

**④ 推荐**【判断】：**库层路线**。理由：①dashboard 生产已验证（代码现成，阶段 2 主要是"回移+接上声明长度"）；②零 spec 改动、可渐进、可回退；③与 03 §十二.7 的判断一致——"后到组件并入已渲染布局"业界空白，OpenUI 用库层机制做先例的阻力最小。spec 层修订留作长期议题（触发条件：社区多库需要一致占位语义时）。

### D9：饼图 aspect 取值——1:1 还是 1:1.5？（重点展开）

**① 解决什么问题**。Q2-D 给饼图定了"按 aspect 预留空间"的契约，但取值影响行高对齐：饼图槽的高度决定整行高度（行高对齐取 max），值不对会重新制造留白——只是从"饼图旁边留白"变成"柱图下面留白"。

**② 先看仓库事实**【事实，本文已核对】：
- OpenUI 饼图**默认带 stacked 图例**：`legendVariant = "stacked"` 是默认值（`packages/react-ui/src/components/Charts/PieChart/types.ts` L16–L20："stacked" (the default) … "default": the compact legend under the chart）；大容器（>600px）下**图例与圆并排**布局（stories 文档 L644）；orchestrator 从可用高度里**扣除图例高度**再算圆的尺寸（`useCategoricalChartOrchestrator.ts` L86–L87 `legendDeduction`）。
- 当前行为：圆 = clamp(150, 500, min(容器宽, 容器高||300))（L90–L96）——**图例+圆的合计形状不是正方形**，却按方形自撑，这就是留白来源之一。

**两个取值的实际效果**（设半宽槽 600px 宽）：
- **1:1（Chart.js 径向图语义，https://www.chartjs.org/docs/latest/configuration/responsive.html ）**：槽高 600px = 纯圆 600×600。若图例在下方再占 80–120px → 卡总高 680–720px；若图例并排（当前默认大容器行为），600 宽要塞下"圆+图例"→ 圆被压到 ~450px，剩余空间反而浪费。**纯圆语义，但与"圆+图例"的真实内容形状不匹配**。
- **1:1.5（AVA 报告场景实测值：`.plot[data-chart=pie]{aspect-ratio:1.5}`，`D:\MyCode\OpenSource\AVA` 的 `skills/ava/scripts/report/report.mjs:765`，02 §2.3）**：600px 宽 → 高 400px，正好容纳"圆 ~300px + 图例 ~100px"或"圆 ~360px + 紧凑图例"。400px 与柱状图默认高 296px、行高档位 320/400（dashboard `ROW_HEIGHTS` L5：240/320/400/480/560/640，本文已核对）**高度接近**，行高对齐代价最小。

**③ 后果与风险**：1:1 在"图例远程化"（PieChart 支持 `legendKey` 把图例分离到外部 `StackedLegend`，types.ts L21–L24【事实】）或 `legend:false` 时才是正确值；带图例时用 1:1 会把行高拉高 200–300px，同行柱图卡下方出现大片留白——**用错了等于把留白从右边挪到下面**。1.5 的风险：具体数值（1.4–1.6）受卡片内边距影响，AVA 的 1.5 来自其报告容器，OpenUI 卡片 padding 不同，需要一次视觉校准。

**④ 推荐**【判断】：**默认 1:1.5，条件切换 1:1**。规则内置于 Q2-D 组件契约、模型无感知：`legendVariant="stacked"|"default"`（图例在图内/下方）→ aspect 1.5；图例远程化（legendKey）或 legend:false（纯圆）→ aspect 1.0。依据：①匹配仓库默认 stacked 图例的真实内容形状；②与行高档位对齐代价最小（AVA 同款理由）；③Chart.js 的 1:1 语义保留给"真纯圆"场景。

### D10：ECharts 问题——重新框定为设计原则说明（无需决策，已按用户指示降级）

**用户已明确**：ECharts 是业界组件、可随时下载接入，不是方案好坏的重点。因此本点不再是决策点，改为记录一条贯穿全部 Q2 方案的设计原则：

> **设计原则（图表契约按"容器驱动型"设计）**：所有图表组件的尺寸契约与 ECharts 的尺寸模型同构——**容器决定宽度、resize 由外部触发、组件自身无内置宽高比**（【事实】ECharts Handbook：初始化不传 width/height 则取容器大小、建议监听 resize 手动调用 `echartsInstance.resize()`，https://echarts.apache.org/handbook/en/concepts/chart-size/ ）。因此未来任何时候接入 ECharts = 写一层薄 wrapper（容器挂载 + ResizeObserver → `resize()` + 0 宽兜底），工作量在组件层、与 Q2-A/B 的布局方案完全正交。【事实】echarts-for-react 的 `autoResize` 默认即 true（https://github.com/hustcc/echarts-for-react/pull/490 ），react-use-echarts 提供 ResizeObserver + 每帧至多一次的节流（https://www.npmjs.com/package/react-use-echarts ）——wrapper 甚至有现成开源件可参考。

（原 D10 的"含义确认"问题就此关闭：本仓库现状无 ECharts——D3 自研图表 + dashboard 用 recharts，01 §0——但这不影响任何方案的适用性。）

### D11：最优路线与分阶段——明确主张（对应第二节）

**① 解决什么问题**：用户不想在 8 套方案 × 11 个决策点的菜单里自己拼装，要求给出"追究到底"的最优路线。

**② 主张**（详见 §2.1–2.4，此处为决策摘要）【判断】：
- **主线**：Q2-D（第 1 周）→ Q2-A（第 2–3 周）→ Q2-B（第 4–8 周）；Q1-D（第 1 周，与 Q2-D 并行）→ Q1-A（第 2–3 周，与 Q2-A 并行）；Q1-C 作为 Q2-B 的 pass 基建顺带交付。
- **不排期**：Q1-B（语言层，无业界先例+高侵入）、Q2-C C1 的自动合并规则（被声明槽位的确定性信息取代）、Q2-C C2（留作 edit 模式增强）。
- **每一步的取舍理由**：见 §2.2 交集表与 §2.3 排除逻辑；每阶段的可演示验收标准见 §2.4。

**③ 风险与对冲**：最大不确定性在 Q2-B（业界无三合一先例，03 §十一.7）——对冲方式是其每个部件都有仓库内/业界现成实现（sheen/memo/fillLines/autoplace/compaction），阶段 2 拆分为"先做声明槽位预留（低风险、dashboard 已验证）→ 再做 autoplace/compaction（中等风险）"两步走，第一步单独交付即已消除用户最痛的跳动。

**④ 推荐**：即上述主张本身。用户若部分采纳（例如砍掉阶段 2），痛点"后到合并跳动"将保留——这是三件套缺一即漏的（§2.2）。

---

### D1：亲和约束缺省策略——缺省允许还是缺省拒绝？

**① 解决什么问题**：给组件声明 `allowedParents/allowedChildren` 后，**没声明的组件**怎么处理。
**② 选项含义**（场景：业务库 80 个组件只给 3 个声明了约束）：**缺省允许** → 其余 77 个行为完全不变，升级库零迁移；**缺省拒绝** → 77 个组件全部违规（要剪枝/报错），必须全量补声明才能恢复。
【事实】A2UI v1.0 的默认即缺省允许："If omitted, all parent or child component types are permitted"（https://github.com/a2ui-project/a2ui/pull/2155 ）。
**③ 风险**：缺省允许的代价是"约束覆盖不全时违规漏网"（靠 Q1-D prompt 树与后续补声明渐进收紧）；缺省拒绝的代价是迁移断裂，业务库作者会直接不升级。
**④ 推荐**【判断】：**缺省允许**。与 a2ui 一致、与 OpenUI "库是渐进扩展"的生态姿态一致（`library.extend` 机制本就面向渐进扩展，`spec/prompt.md` §2.8）。

### D2：违规处理优先级——剪枝 / 视觉降级 / 回报自纠？

**① 解决什么问题**：校验发现违规嵌套时（如模型把 `PieChart` 裸放进 `Section`），第一步做什么。
**② 选项含义**：**回报自纠**：错误码 → Gateway 流内修复/Autofix → 模型重发正确语句（OpenUI 现成闭环，https://www.openui.com/docs/openui-lang/defining-components ；a2ui 同款设计：`UNALLOWED_PARENT` 错误回传 agent）；**剪枝**：流式中即剔除（现状 type-mismatch 的做法）→ 用户看到少一张图但界面不坏；**视觉降级**：保留渲染但降样式（assistant-ui "card in card stays plain"，https://www.assistant-ui.com/docs/tools/generative-ui.md ）→ 体验最平滑但语义违规仍存在。
**③ 风险**：只回报不剪枝 → 自纠失败时违规终态留存；只剪枝不回报 → 模型不知道错、下次还犯。
**④ 推荐**【判断】：**结构类违规（图表裸奔、Form 套 Form）：回报自纠优先 + 流结束仍失败则剪枝兜底**；**视觉类规则（卡片套卡片）：降级不剪枝**。依据：OpenUI 纠错回路现成、a2ui 同构先例、assistant-ui 降级先例（03 §十二.3"视觉降级优于硬拒绝"）。

### D3：是否接受 spec 层改动（Q1-B）进路线？

**① 解决什么问题**：横向规则（深度/跨槽位互斥）是否值得为此修改语言规范。
**② 选项含义**：进路线 = spec 版本演进 + parser 改动（20–40+ 人日）；不进 = 这类规则停留在 prompt+校验层。
**③ 风险**：见 §2.3——无业界先例、breaking 风险、与用户痛点不直接相交。
**④ 推荐**【判断】：**不进主线**，触发条件挂起（要做生成前合法性搜索时）。依据：a2ui 的等价能力全部在 catalog 元数据层实现（03 §三），证明 spec 层不是必要条件。

### D4：亲和规则的维护方——库作者 / 宿主 / 数据驱动？

**① 解决什么问题**：`allowedParents/allowedChildren` 这份"真相"由谁写、谁改。
**② 选项含义**：**库作者声明**（单一真相源，prompt/校验/文档三端自动联动——03 §十二.2 业界共识）；**宿主注入**（走 Q1-C pass，业务定制灵活但脱离真相源）；**数据驱动**（共现统计自动生成亲和度——业界空白，03 §十一.2）。
**③ 风险**：数据驱动无先例、且统计出的"常见共现"不等于"合法嵌套"，误报风险高。
**④ 推荐**【判断】：**库作者为主，宿主注入为辅（Q1-C），数据驱动列为研究项不进路线**。

### D6：重排策略——追加型还是压缩型？

**① 解决什么问题**：后到组件合并时，**已渲染内容**动不动。
**② 选项含义**（场景：用户已读完页面顶部的 KPI 行，此时饼图后到）：**追加型**（Metabase autoplace：新卡放既有卡旁边/下方，不动历史，https://github.com/metabase/metabase/blob/e2b9d08291bff806cfcf4f92e4d3e9a30ca37961/resources/mcp/v2/skills/dashboard-layout/SKILL.md ）→ 已读内容零跳动；**压缩型**（react-grid-layout verticalCompactor / Grafana 负重力：消洞优先，04 §2.1/2.3）→ 布局更紧凑但已渲染卡可能上移，用户阅读位置跳；**dense 回填**（CSS Grid）→ 会打乱视觉顺序 ≠ 源顺序，W3C 规范明确警示可访问性（https://www.w3.org/TR/css-grid-1/#order-accessibility ）。
**③ 风险**：追加型的代价是长期可能积累空洞（后到组件只往下长）；压缩型的代价是流式阅读稳定性差。
**④ 推荐**【判断】：**流式默认追加型 + 行内 fillLines 再平衡**（fillLines 只影响同一行内、且是"补满"不是"移动"，dashboard 现成行为）；**compaction 仅在 edit 模式或用户显式"整理布局"时启用**；dense 回填不采用（可访问性代价）。

### D7：高度来源——档位 / aspect 推导 / 内容自适应？

**① 解决什么问题**：一行的行高从哪来（场景：2/3 柱 + 1/3 饼同一行，行高多少？）。
**② 选项含义**：**行高档位**（dashboard `ROW_HEIGHTS` 240–640、80px 步进，`Row.tsx` L5 本文已核对；Grafana Auto grid 168/320/512，04 §2.3）→ 行高可预测、对齐简单；**aspect 推导**（Chart.js 语义：径向 1、其余 2）→ 高度随宽度走，半宽图自动半高；**内容自适应**（等内容的真实高度）→ 【事实】Grafana Auto fit 仅 table/text 支持（04 §2.3），图表高度**不能**等内容（数据没到就是无限高）。
**③ 风险**：纯档位对"窄槽里的小图"浪费高度；纯 aspect 在数据量悬殊时（3 根柱 vs 30 根柱）不反映内容需求。
**④ 推荐**【判断】：**混合**：图表类 = aspect 推导期望高 → 落到最近的行高档位（两全）；行高对齐 = 行内取 max（dashboard 现成：`Math.max(...items.map(height), 240)`，`Row.tsx` L20）；table/text 允许 fit 内容自撑（dashboard `fit` 标记现成，`Row.tsx` L8–L9/L23）。

---

## 四、最省心默认套餐（不想逐项决策时的整体采纳方案）

> 以下默认值与 §二/§三 的推荐一致，每项标依据；整体采纳即等于接受了 D11 的主张路线。

| 项 | 默认值 | 依据 |
| --- | --- | --- |
| 总路线 | Q2-D → Q2-A → Q2-B 三阶段 + Q1-D → Q1-A 并行；Q1-C 作 pass 基建；Q1-B/Q2-C 不进主线 | §2.1–2.4【判断】 |
| 栅格口径（D5） | **12 列**（Width 枚举 quarter..full） | dashboard Row.tsx L54–L61 现成【事实】+ 回移零成本【判断】 |
| 槽位预留（D8） | **库层路线**：渲染器传声明长度 → 容器渲染 N 个流光槽，spec 不动 | Card.tsx L20–L72 生产先例【事实】+ spec L334 不改【判断】 |
| 饼图 aspect（D9） | **默认 1:1.5；图例远程化/禁用时 1:1**（组件内部处理，模型无感知） | AVA report.mjs:765 实测值【事实】+ Chart.js 径向语义【事实】+ 行高档位对齐【判断】 |
| 缺省策略（D1） | **缺省允许**（未声明 = 不限制） | A2UI PR#2155 原文【事实】 |
| 违规处理（D2） | **结构违规：回报自纠优先 + 流结束剪枝兜底；视觉规则：降级不剪枝** | OpenUI Gateway/Autofix 现成【事实】+ assistant-ui 先例【事实】+ 组合顺序【判断】 |
| spec 层（D3） | **不进主线**，触发条件挂起 | §2.3【判断】 |
| 规则维护（D4） | **库作者声明为主，宿主注入为辅** | 三端联动共识（03 §十二.2）【事实→判断】 |
| 重排（D6） | **流式追加型 + 行内 fillLines；compaction 仅 edit/显式触发；不用 dense** | Metabase autoplace【事实】+ CSS 规范警示【事实】+ 组合【判断】 |
| 高度（D7） | **图表 aspect 推导落档位；行内 max 对齐；table/text 允许 fit** | Row.tsx L5/L20 + Grafana Auto fit 限制【事实】 |
| ECharts（D10） | **设计原则：容器驱动型契约，与 ECharts 尺寸模型同构；接入= 薄 wrapper，无需决策** | ECharts Handbook【事实】+ 用户指示 |
| 阶段排期（D11） | 第 1 周 D 层；第 2–3 周 A 层；第 4–8 周 B 层 | §2.4【判断】 |

**采纳本套餐后，用户两大痛点的可感知终点**：①模型流式写 `Stack([柱图卡, 饼图卡])` → 屏幕立即出 2 个半宽流光槽 → 两图原地升级、比例 2/3+1/3 可表达、饼图"圆+图例"贴合槽位、全程零跳动零留白；②模型写违规嵌套 → 结构图先教会它正确组合（错误率降）→ 仍写错则结构化错误自纠（兜底）。

---

## 附：本文关键事实复核清单（写作时逐一核对过源码）

| 事实 | 位置 |
| --- | --- |
| No placeholders 原文（"not shown as a hole or skeleton"） | `spec/language.md` L334 |
| SPAN 12 列映射（quarter=3/third=4/half=6/two-thirds=8/three-quarters=9/full=12） | `packages/libraries/dashboard/src/components/structure/Row/Row.tsx` L54–L61 |
| fillLines 不满行补列 + 12 硬编码 | 同上 L69–L95（L76/L86） |
| ROW_HEIGHTS 240–640（80 步进）+ 行高取 max | 同上 L5、L20 |
| 流式 sheen：streaming prop + useBeingWritten（MutationObserver）+ 内容未到的卡 loading + 流结束 invalid 态 | `packages/libraries/dashboard/src/components/structure/Card/Card.tsx` L20–L72、L79–L95 |
| two-thirds + third 同行官方示范 | `packages/libraries/dashboard/src/lib/prompt-options/examples.ts` L13 |
| Card `flex: 1`（均分根源） | `packages/react-ui/src/genui-lib/Card/index.tsx` L46 |
| 饼图默认 stacked 图例 / 图例下方变体 / legendKey 远程图例 | `packages/react-ui/src/components/Charts/PieChart/types.ts` L16–L24 |
| 饼图方形自撑 + 图例高度扣除 | `packages/react-ui/src/components/Charts/hooks/polar/useCategoricalChartOrchestrator.ts` L86–L96 |
| 图表默认高 296 | `packages/react-ui/src/components/Charts/utils/constants.ts` L18 |

其余业界证据（a2ui/AVA/Grafana/Metabase/Superset/Chart.js/Vega-Lite/streamdown 等）的文件与 URL 索引见 [05-proposals-for-review.md](05-proposals-for-review.md) §七。

*本文为决策支持文档，非终稿。用户对 §三 各决策点拍板（或直接采纳 §四 默认套餐）后，由 captain 安排终稿产出。*
