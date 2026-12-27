# 09 · Wave 1 实施日志：关系层亲和校验 + 图表容器契约 + 统一验证页

> **性质**：[08-final-report.md](08-final-report.md) 已批准路线图的 Wave 1 实施记录（阶段 0 图表契约 + Demo 1 关系层地基 + 验证基建）。
> **状态**：✅ 交付并全量验证（单测 + 四层阶梯 + 统一验证页 BEFORE/AFTER 证据）。
> **实施方式**：三个子代理（affinity-layer / chart-infra / chart-contracts）并行/接力 + 主代理集成复核与证据采集。

---

## 一、实施内容（对照 08 路线图）

### 1.1 Demo 1 关系层（决策 A，lang-core）✅

- **元数据**：`defineComponent` 组件定义新增可选 `allowedParents` / `allowedChildren`（`readonly string[]`，缺省 = 不限制；显式 `[]` = 全不允许——A2UI v1.0 同款语义）。这是**组件级元数据而非 props**：签名行与位置参数序不变，`buildJSONSchema` 在 `$defs[name]` 上合并（与 description 同一合并点，`properties` 之外）。
- **校验**：挂在既有 type-mismatch 的**同一执行路径**（`validateSchemaValue` 的 ElementNode 分支，先亲和后位置、一边最多一错）；违规处置与 type-mismatch 完全同构（数组项剔除 / 可选槽剪枝 / 必填单槽父组件级联剔除）。流式逐 chunk 生效且无跨 chunk 状态残留，"流结束 == 一次全量 parse"不变量由测试直接断言。
- **错误对象**（payload 结构化）：
  ```json
  { "code": "UNALLOWED_PARENT", "component": "PieChart", "path": "/children/1",
    "statementId": "bare", "parent": "Stack", "rule": ["Card"],
    "message": "component \"PieChart\" is only allowed inside: Card — it was nested under \"Stack\" and removed" }
  ```
- **Prompt 序列化**：声明约束的库生成 `### Composition` 小节（一行式 `组件 → 允许的父/子清单`，shadcn 风格）；未声明的组件逐字节不变。
- **落点**：`packages/lang-core/src/` 的 library.ts / parser/types.ts / parser/validation.ts / parser/parser.ts / parser/prompt.ts / telemetry/runtime.ts + 新增 `parser/__tests__/affinity.validation.test.ts`（16 用例）。
- **react-lang 配套**：`packages/react-lang/src/library.ts` 的 `defineComponent` 包装层 config 类型同步放宽（类型面；运行时本就透传）。

### 1.2 Demo 2 + Demo 4 图表容器契约（决策 B 最底层，react-ui Charts）✅

- **饼图 aspect 契约**（Demo 4）：
  - 语义：整体 bounding box 宽高比——内联图例（stacked 变体、无 legendKey）**1.5**；`legend=false` 或 legendKey 远程图例 **1.0**；显式 `height` prop 优先。
  - 机制：height 未设置时容器施加 CSS `aspect-ratio`（ChartWithStackedLegend 根容器 / impl 的 ChartShell），由既有 ResizeObserver 测量链自然生效，不旁路；`chartSize` 方形钳制（150–500）继续约束圆本身；aspect 推导高度落 [240, 640] 档位；0 宽种子 300→**400**（a2ui 先例）。
  - **失败回表**：数据非法（值列全部不可绘制）或渲染抛错（组件内 `ChartErrorBoundary`）→ 复用 `components/Table` 原语组合的回退表格 + 理由行，不留空白块。
- **密度降级**（Demo 2，渲染端硬规则）：`utils/density.ts` 阈值（类目 >18 / 系列 >6 / 柱 >24，AVA 先例）；BarChart 全组件分派器渲染前判定（覆盖 genui 路径 BarChartCondensed 与 HorizontalBarChart）→ 超阈值渲染回退表格 + 理由文案（如 `Too many categories (30) — showing table`）。
- **落点**：`packages/react-ui/src/components/Charts/**`：新建 `utils/polarAspect.ts`、`utils/density.ts`、`utils/pieDataGuard.ts`、`shared/core/ChartErrorBoundary.tsx`、`shared/core/ChartFallbackTable/` + 5 个测试文件（30 用例）；修改 ChartWithStackedLegend.tsx、useCategoricalChartOrchestrator.ts、PieChart.tsx、BarChart.tsx、chartBase.scss。

### 1.3 统一验证页 /verify（用户指示：所有场景验证共用一个大页面）✅

- **复用主应用形态**：demo/frontend 新增 `/verify` 路由——左 LUI（场景下拉框分组 + 播放控制 + 探针/错误实时面板）+ 右画布（与主页面同款渲染链路），**不另建平行 demo**（Storybook 方案已废弃并清理）。
- **场景下拉框**：「数据场景（既有）」（GET /api/scenarios 实时发现，老场景永不删除）+「布局验证场景（新增）」：柱饼同行（留白治理）/ 30类目（密度降级）/ 违规嵌套（关系校验）+ Demo 5/6/7/9 禁用占位。命名规范 ≤10 字含括号备注。
- **场景 ↔ 后台数据关联**：新场景数据在 `demo/backend/mock-data/`（list_layout_bar_pie / list_layout_density / list_layout_affinity），验证程序用官方 Query 数据层语句绑定 `/api/v1/mock/<tool>`（与主页面同构，零平行机制）。
- **流式回放器 + 探针**：语句切分（每段以 `\n` 结尾——流式陷阱：无尾随换行会与下一段合并成垃圾 pending 语句）；`window.__probe = { resizeLog, domOrder, errors }` 只观测不干预。
- **依赖切换**：demo/frontend 的 react-ui / react-lang / react-headless 从发布版改为工作区 `link:`（0.20.3 → 工作区版，画布才能渲染本地改动）；主页面与老场景冒烟零回归（e2e 149/149 佐证）。

### 1.4 AGENTS.md 同步

§2 能力清单第 5 行、§3 设计文档索引（本文与 08 终稿）、§6.1「统一验证页 /verify —— 新增验证点遵守的原则」、§8 变更记录。

---

## 二、验证结果（全绿）

| 层 | 结果 |
| --- | --- |
| lang-core 单测 | **514/514**（既有 498 + 新增 16）· typecheck ✓ · build ✓ |
| react-ui 单测 | 图表新增 30 用例全绿；全量 729 = 720 通过 + 8 跳过 + **1 既有失败**（见 §三）· typecheck ✓ · build ✓（dist 已重建） |
| 四层阶梯 | L1 lang-core ✓✓✓ · L2 backend **243/243** ✓ · L3 frontend build ✓（`/verify` 路由产出）· L4 e2e **149/149** ✓（端口 3002/4003/4004 隔离） |
| 统一验证页 AFTER 证据 | 详见 [evidence/after-summary.md](evidence/after-summary.md)，关键数值： |

| 场景 | BEFORE | AFTER | 判据 |
| --- | --- | --- | --- |
| 柱饼同行（留白治理） | 饼盒 589×296（宽高比 **1.991**）、饼单体 6 次 resize 且经内容链两跳 | 饼盒 589.4×392.9（宽高比 **1.500**）、settle 后 **0 次振荡**、errors 0 | ≈1.5±0.1 ✅ |
| 30类目（密度降级） | 30 柱照常挤渲染、15/30 标签、无回退 | **31 行表格 + "Too many categories (30) — showing table"**、画布无 svg、errors 0 | ✅ |
| 违规嵌套（关系校验） | （关系层合入前）违规照常渲染 | 违规版：ChartPanel 剔除 + `[parser/UNALLOWED_PARENT] … only allowed inside: Card` 上屏；对照版：正常渲染 errors 0 | ✅ |

截图：`evidence/after/s1-bar-pie-row.png`、`s2-30-categories.png`、`s3-violation-pruned.png`、`s3-compliant-in-card.png`；BEFORE 基线：`evidence/before-summary.md`（同页面同参数采集）。

## 三、既有失败的基线证明

react-ui 全量中 `src/cloud/CloudArtifact/__tests__/ArtifactRendererRoot.versionRecovery.test.tsx` 第 3 用例（"a late refusal…"）失败。**纯净基线证明**：`git worktree` 于 HEAD（c294f32d，今日全部改动之前）构建依赖链后复跑同一测试——**同样 1 failed | 2 passed**，失败签名完全一致；且该测试导入闭包（react-headless / react-lang / cloud 模块）不含 components/Charts 任何文件。结论：与亲和层 / 图表契约 / react-lang 类型放宽 / 依赖切换**零因果链**，为今日之前即存在的失败，待维护者跟进。

## 四、遗留项（不阻塞 Wave 1 验收）

1. **react-components 双胞胎同步**：react-ui 图表改动（9 处 + 4 新文件）未同步到 `packages/react-components/src/components/Charts/**`（两侧独立拷贝；scss → styles.ts 需翻译；`components/Table` 原语在彼侧的对应物需先确认）。
2. **RadialChart aspect 接线**：机制已参数化（wrapper `aspectRatio` prop + orchestrator `boxAspectRatio`），分派器接线约三行。
3. **LineChart 系列守卫**（>6 系列）：模式已备，加一行判定。
4. **legendKey 远程图例 1:1 的页面场景**：当前由单测（pieAspectStyle 5 条样式接线断言）覆盖，统一验证页可补一个变体。
5. **`legendVariant="default"` 的 aspect**：未测量先不启用（保守），参数化已就绪。
6. **阶段 0 剩余项**：Q1-D prompt 结构树（Composition 树 + limitations 负面知识进各组件组 notes）与粗模板 track（examples 升级）未做——列入 Wave 2。
7. **探针说明**：resizeLog 为页面级多元素聚合读数（含容器链），单体图表的 resize 计数需按元素名过滤（BEFORE/AFTER 汇总已按此口径表述）。
8. **demo/frontend 双 zod 副本类型冲突**（demo 4.6.x vs catalog 4.3.x，运行时单副本无碍）：verifyTestkit 以 cast 桥接并注释；根治需对齐 zod 版本，另行决策。

## 五、Wave 2 建议（按 08 路线图优先级）

1. **Demo 6 声明槽位（用户核心痛点"后到合一零跳动"）⭐**：parser buildResult 记录数组声明长度 → react-lang 透传 `declaredCount` → 主库 Stack/Card 流光槽（dashboard sheen 生产先例）→ 流结束空槽转 invalid 态。统一验证页占位场景已就绪（`LAYOUT_SCENARIOS` 加一项即启用）。
2. **Q2-A 语义宽度回移 + Demo 7 行平衡**：Width 枚举 + `fillLines` + orphans 从 dashboard 库回移主库 genui-lib；尺寸元数据四元组进 schema。
3. **Demo 5 升格判据（简化版）**：显式声明（Row/Stack("row")/Dashboard）即 grid，未声明一律 flow。
4. **阶段 0 补齐**：Q1-D prompt 结构树 + 粗模板 track（examples 升级为场景模板教学）。

## 六、人工验证指引

```powershell
# 终端 1：后台 REST（若 3999 已在运行则跳过）
node demo/backend/server.mjs
# 终端 2：前台（注意用 localhost 访问，Next 16 拦截 127.0.0.1 跨域）
pnpm --dir demo/frontend dev
```

浏览器打开 `http://localhost:3000/verify`：下拉框选「柱饼同行（留白治理）」→ ▶ 播放程序 → 右画布流式回放（柱图 12 月 + 饼图 8 渠道，半宽槽内饼盒高 = 宽/1.5，无右侧留白）；选「30类目（密度降级）」→ 30 城市自动降级为表格并显示理由；选「违规嵌套（关系校验）」→ 违规版 ChartPanel 被剔除、左下错误面板出现 `UNALLOWED_PARENT`，对照版正常渲染。左侧探针面板实时显示 resizeLog / domOrder / errors 读数。

---

## 七、后续修复轮（chat-ux，2026-12-27 晚）

用户在主页面报告三问题，chat-ux-fix 子代理在隔离环境（3003 MOCK / 3004 真实模式）诊断修复，**全部改动限于 demo/frontend，packages 零改动**：

| 问题 | 根因（实测） | 修复 |
| --- | --- | --- |
| A. 选"库存看板"提问后卡住 | MOCK 全链路 ~0.5s 健康；真凶 = `/api/chat` 的 `openAICall` 为 `stream:false` **非流式聚合**——直连网关实测首 token 仅 1.6s 但看板任务完整输出 92.5s/2.3 万字符，叠加契约系统提示词后两轮均 **120s 触顶超时（RUN_ERROR）**，首字节到达前画布零输出 | 画布新增"生成中…已等待 N 秒"状态条（[DraftCanvas.tsx](../../demo/frontend/src/components/DraftCanvas.tsx) `GeneratingStatus`，`useThread isRunning` 驱动，无障碍语义 role=status）+ globals.css 脉冲样式；实测 +25s/+66s/+104s 持续显示、超时后正确消失 |
| B. 当前是流式渲染吗 | 模板 root 均先行（假设排除，无需改模板）；Playwright 实测 MOCK 下画布 DOM **10→141 节点渐进增长**（约 250–300ms/语句）——**前端画布是流式渲染**；但真实 LLM 观感受 `stream:false` 拖累（首字节前 0 反馈） | 无需代码修复；准确回答见下 |
| C. LUI 内容覆盖顶部"库存看板"tab | ThreadHeader 为 `1fr auto 1fr` 三列网格：中央标题列（对话自动命名的长标题，max-width 360px）把 start 列压到 **6px**，标题 DOM 后绘制盖住 tab（elementFromPoint 命中标题文本而非按钮，相交 7149px²） | [HomeClient.tsx](../../demo/frontend/src/components/HomeClient.tsx) 加 `showChatTitle={false}` 官方 prop（附根因注释）；修复后 tab 可点、相交面积 **7149px² → 0**；副作用：header 不再显示聊天标题（线程标题仍在左侧 Threads 列表） |

**对"当前是流式渲染吗"的准确回答**：前端画布是流式的——SSE 分块下发 DSL，`root =` 一到即命中渲染，画布随语句到达逐条生长（MOCK 实测渐进）；真实 LLM 下观感不是流式，因为 `/api/chat` 在服务端非流式聚合完整输出（glm-5.3 看板任务 >120s）才开始发首字节。

**遗留决策点**：根治真实 LLM 体验需把 `openAICall` 改为 `stream:true` 透传（管线架构变更，涉及契约管线在流中逐块执行的方式），或调高 `OPENAI_TIMEOUT_MS`（≥240s）/演示用 `MOCK_LLM=1`。**验证**：隔离构建通过 + e2e 复跑 **149/149 全绿**；证据 `evidence/chat-ux-fix/`（9 截图 + 2 探针脚本 + 4 计时 JSON）。用户 3000 端口旧 dev server（16:45 依赖切换前启动）需重启以加载工作区依赖与本轮修复。
