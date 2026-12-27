# chat-debug-inline 验证记录（MOCK + 真实模式）

日期：2026-12-27 · 工作目录：仓库根 · dev：端口 3009（MOCK）/ 3010（真实，.env 网关，密钥未打印）

## 1. API 层两态断言（node 直打 /api/chat，MOCK_LLM=1，23/23 通过）

- 未传 debug / 显式全关：HTTP 200；无 📋/📄 消息；MOCK 事件骨架 = summary(START+CHUNKs+END) → 工具三事件 → generated-dsl(START+CHUNKs+END) → RUN_FINISHED（与现状一致）；全关两跑 generated-dsl 逐字节一致（确定性）。
- 两开关全开：消息顺序 = prompt-debug → dsl-debug → pipeline-summary → generated-dsl；prompt-debug 是本轮第一条 assistant 消息；两类调试消息均为 START + 1×CHUNK + END 整发。
- 内容形状：prompt-debug = `]]>openui:content\n` + `📋 本轮发送给 LLM 的提示词（实时）` + `=== system（47532 字符） ===`（含契约提示词 list_inventory/Stack）+ `=== user ===` 分节；dsl-debug = `📄 本轮生成的 DSL（实时终稿）` + ```openui 围栏。
- hasLangSyntax 防御：两消息剥标记后正文均不含行首 `root =`（`│ ` 前缀生效）。
- 画布一致性：全开 vs 全关 generated-dsl 逐字节相同。
- 混合态：仅 Prompt 开 = prompt-debug,summary,generated-dsl；仅 DSL 开 = dsl-debug,summary,generated-dsl。

## 2. 浏览器层（Playwright，http://localhost:3009，MOCK）

- **态 A（全关）**：库存看板生成 → 对话不出现 📋/📄；摘要行 + 工具卡 + 终稿 GenUI 同现状；画布渲染明细表格（3 行）。截图 `mock-off-inventory.png`。
- **态 B（全开）**：第二轮生成 → 文本步骤顺序 = 📋 → 📄 → ✅；📋 含 === system（/=== user（ 分节与 `│ ` 引用前缀（51,103 字符）；📄 含 ```openui 围栏与 `│ root =`（2,218 字符）；**画布序列化签名与态 A 完全一致**（防污染生效，表格同为 3 行）；终稿 GenUI 正常渲染。截图 `mock-on-prompt.png` / `mock-on-dsl.png` / `mock-on-final.png`。
- **LLM 历史不污染**：第三轮的 📋 快照 = [system, user₁, assistant(摘要), assistant(generated-dsl₁), user₂, assistant(摘要), assistant(generated-dsl₂), user₃] —— 前两轮的 📋/📄 调试消息与思考流均未回灌（]]>openui: 标记过滤生效）；（摘要行进历史是改造前既有行为，非本轮引入）。
- **持久化**：调试消息随线程存 localStorage；重载后从 Threads 点回线程，3 轮完整还原、画布照常由 generated-dsl 渲染；chip 复位为全关（模块默认，不持久化）。

## 3. 真实模式（http://localhost:3010，.env 网关，两开关全开）

- **请求瞬间时序（node 流式探针，同请求体）**：status=200 @ t=71ms；prompt-debug START @ +73ms；全文 CHUNK（≈50KB，网络分片）@ +73~74ms；prompt-debug END @ +74ms —— 在 openAICall 发出之前完成，**不等思考相位**。（浏览器首跑的 📋 延迟 ~20s 是 Turbopack 首次编译 /api/chat 路由所致，非流式延迟。）
- **完整序列（浏览器 DOM 断言）**：文本步骤顺序 = 📋 → 🧠（思考流标题行）→ generating-raw → 📄 → ✅ 摘要 → 工具卡 → 终稿 GenUI 渲染；画布由 generated-dsl 驱动渲染真实模型产出的看板。
- 真实模式思考流/程序正文流式期间的 `parser/null-required` 等 Rendered-with-errors 为官方流式解析器对半语句的已知瞬态（stream-fix 轮已有行为），非本轮引入。
- 截图 `real-on-prompt.png` / `real-on-dsl.png` / `real-on-final.png`。

## 4. e2e 全量（E2E_FRONTEND_PORT=3002 / BACKEND=4003 / PROXY=4004）

149/149 断言通过（与改造前基线一致；e2e 不带 debug 参数，SSE 形状不变）。

## 5. 生产构建

NEXT_DIST_DIR=.next-toggles 下 `pnpm --dir demo/frontend build` 通过（Next 16 内建 TS 检查；仓库另有 tsc --noEmit 辅助验证通过）。
