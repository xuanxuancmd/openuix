# AFTER 证据汇总（Wave 1 图表容器契约 + 关系层）

> 采集环境：统一验证页 `demo/frontend` `/verify`（工作区 link: 栈），视口 1400×900、画布 1200px、语句间隔 300ms、`MOCK_LLM=1`、后端 REST `http://localhost:3999`；采集时间 2026-12-27 19:47–19:49（Playwright 驱动）。BEFORE 基线见 [before-summary.md](before-summary.md)（同一页面、同一数据、同一播放参数）。

## S1 柱饼同行（留白治理）— Demo 4 饼图 aspect 契约

| 测量对象 | BEFORE | AFTER | 判据 |
| --- | --- | --- | --- |
| `ChartWithStackedLegend` bbox | 589×296（宽高比 **1.991**） | **589.4×392.9（宽高比 1.500）** | ≈1.5±0.1 ✅ |
| 饼圆 svg | 285×285（内容自撑） | 284.7×284.7（方形钳制保持，盒子高度改由 CSS aspect 一次推导） | — |
| 饼卡死区 | ≈100–135px 空白 | ≈0–38px（内容 392.9+标题 ≈ 卡高） | 留白治理 ✅ |
| resize 时序 | 饼单体 6 次且经内容链两跳（骨架 200→0→284.7×300→284.7） | 种子 285×400→400×400→285×285 落定，**settle 后 0 次振荡** | settle 稳定 ✅ |
| errors | 0 | 0 | ✅ |

截图：[after/s1-bar-pie-row.png](after/s1-bar-pie-row.png)

## S2 30类目（密度降级）— Demo 2 渲染端硬规则

| 测量对象 | BEFORE | AFTER | 判据 |
| --- | --- | --- | --- |
| 渲染产物 | 30 柱照常挤渲染、15/30 标签隔一显示 | **回退表格（31 行 = 表头 + 30 城市）+ 理由行** | ✅ |
| 理由文本 | 无 | `Too many categories (30) — showing table` | ✅ |
| 画布 svg | 有（BarChart） | **无**（表格不挂 ResizeObserver） | ✅ |
| console/error | 无 | errors 0 | ✅ |

截图：[after/s2-30-categories.png](after/s2-30-categories.png)

## S3 违规嵌套（关系校验）— Demo 1 关系层（lang-core）

| 变体 | 行为 | 判据 |
| --- | --- | --- |
| 违规版（ChartPanel 裸挂 root Stack） | ChartPanel 被剔除；错误面板出现 `[parser/UNALLOWED_PARENT] component "ChartPanel" is only allowed inside: Card — it was nested under "Stack" and removed（ChartPanel · loosePanel）` | 结构化错误码上屏 ✅ |
| 对照版（ChartPanel 放进 Card） | 正常渲染（结算漏斗 4 步真实后台数据），errors 0 | 双向对照 ✅ |

结构化 payload（`code`/`component`/`parent`/`rule`/`statementId`）样本见 [before/s3-affinity.json](before/s3-affinity.json) 与 lang-core `affinity.validation.test.ts` 16 用例。

截图：[after/s3-violation-pruned.png](after/s3-violation-pruned.png) · [after/s3-compliant-in-card.png](after/s3-compliant-in-card.png)

## 附注

- legendKey 远程图例 1:1 分支：由 react-ui 单测覆盖（`pieAspectStyle.test.tsx` 5 条样式接线断言），未建独立页面场景（后续可加）。
- 既有失败说明：react-ui 全量 729 用例 = 720 通过 + 8 跳过 + 1 失败；该失败（`ArtifactRendererRoot.versionRecovery` "a late refusal…"）经**纯净 HEAD worktree 基线复跑**（git worktree 于 HEAD c294f32d）验证为今日改动之前即存在的失败（基线同样 1 failed | 2 passed），与亲和层/图表契约/依赖切换零因果链，记录待维护者跟进。
