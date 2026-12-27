# OpenUI 生成式 UI：从首次渲染到收藏固化的动态 REST 绑定与周期刷新实现设计方案

> 版本：v1.1（依据《方案审查报告-数据绑定与REST刷新.md》修订）
> 适用对象：基于 OpenUI Lang（生成式 UI DSL）构建"AI 生成页面 → 草稿预览 → 收藏固化 → 动态数据"闭环的宿主应用
> 核心命题：如何用一份外部 REST 契约（Schema），保证 AI 首次生成的 DSL 中的数据引用（`data.x`）与真实接口响应字段（`y`）长期对得上，并支持固化后的动态刷新与周期轮询。

## v1.1 修订摘要

依据 `spec/extend/方案审查报告-数据绑定与REST刷新.md`（36 组声称逐条源码核对：正确 17 / 部分正确 8 / 错误 11）修订：

| # | 改动 | 涉及章节 |
|---|---|---|
| 1 | 新增一等设计原则"遵从原作者方案微调，不平行自造机制"，并给出全文章节落实对照 | §1.4（新增），全文 |
| 2 | **删除 `initialQueryResults`**（该 prop 全仓不存在）：静态草稿改为"不传 `toolProvider` + Query 第 3 参 defaults 呈现；需要丰富样例数据时以 fixture 充当工具实现（stub provider）"；预取改为缓存式 provider（对齐 react-ui `useQueryResultCache` 模式）；作用域一节改写为真实缓存行为 | §0/§2.3/§10.2/§10.5/§10.6/§11 |
| 3 | 提示词层整体重写为"官方 `generateSystemPrompt` + 契约派生产物投喂"：契约编译出 `ToolSpec`（inputSchema 来自 states、outputSchema 来自 modelView 投影形状）、`additionalRules`（字段白名单、禁止自写 Query/$声明、root 首行）、`toolExamples`；给出完整组装代码与渲染出的示例文本 | §6（重写） |
| 4 | 组件清单修正为实际库名（react-ui `openuiLibrary`），并明确 demo 采用 `@openuidev/react-ui` 的 `openuiLibrary`；Select 示例参数序修正为 `Select(name, items, placeholder, rules, value)`；"root 必须第一条语句"（官方为 root 首行，非末行） | §6.2/§6.3 |
| 5 | `binding_miss` 机制改为真实可行：`ParseResult.meta.unresolved` + 官方 `dataSources()` 表达式白名单比对 + `onError` 结构化错误；删除不存在的 `useBinding` | §12.1（重写） |
| 6 | `field("x")` 受控 token 定位为可选宿主前处理（parse 前文本展开），注明 parser 对未知函数调用的真实行为 | §6.3 扩展 2 |
| 7 | 新增"落地映射"章节：文档概念 → 实际包/文件（契约模块 `packages/lang-core/src/contract/`、demo/frontend、demo/backend） | §14（新增，原 §14/§15 顺延为 §15/§16） |
| 8 | 标识符规则修正：解析器接受 snake_case（`[A-Za-z_][A-Za-z0-9_]*`），真正的硬规则是"不得与组件名/内置调用同名"；校验器由正则改为官方 `tokenize/split/parseExpression/walkAST` | §4.4/§8.1 |
| 9 | 新增"对话式修订"机制（官方 `editMode` + `mergeStatements`）纳入草稿迭代闭环；工单契约 y 侧 REST 形状与过滤参数固化为 demo 后台规格 | §9.2（新增）/§14 |
| 10 | 布局事实澄清：AgentInterface 桌面端左聊天面板为固定 420px（可拖 420px~80%），非比例分栏 | §14 |

---

## 0. 摘要（TL;DR）

| 问题 | 结论 |
|---|---|
| 首次生成的 DSL 是否已含 `data.x` 数据绑定 | **是**。绑定从第一次生成就写在组件里，不是固化后才补 |
| `data.x` 与接口响应 `y` 的映射写在哪 | **只写在一处**：宿主 `toolProvider` 适配器的返回值（`title: t.subject`）。OpenUI 不做字段级映射、改名；MCP 客户端路径仅做协议信封解包（优先 `structuredContent`） |
| 首次渲染能否做成静态 | **能**。不传 `toolProvider` → Query 永不执行 → 渲染数据层模板里 `Query` 第 3 参 `defaults`；需要更丰富的样例数据时，把契约 fixture 作为该工具的实现传入（stub `toolProvider`），仍是同一份 DSL |
| 固化后如何变动态 + 周期刷新 | **同一份 DSL**，打开时传 `toolProvider`；`Query` 第 4 参数为轮询间隔（秒） |
| 如何保证 AI 生成的 key 与契约 Schema 一致 | **不能靠提示词保证**。要靠：契约作为单一事实源 → 官方提示词管线的契约化投喂（弱约束）→ 构造性注入/前处理（强约束）→ 确定性修复 → 反思重试 → 固化闸门阻断 → 运行时上报回灌 |
| 提示词是弱约束，还需要什么 | 6 类互补手段，见第 7 章"约束强度矩阵"。提示词只负责降低错误率，**正确性由代码与闸门保证** |
| 与 OpenUI 既有能力的关系 | **凡官方已有能力（提示词生成、解析/校验 API、查询缓存、artifact 收藏、REST 存储）一律复用微调，不平行自造机制**（见 §1.4） |

一句话总纲：**模型负责"意图理解与结构编排"，凡是有唯一正确答案的部分（字段路径、接口参数、默认值、轮询周期）全部交给确定性代码生成或校验。** 这就是"从概率输出到确定性交付"的标准范式。

---

## 1. 背景与问题定义

### 1.1 业务场景

产品形态：用户用自然语言描述需求（"做一个工单看板，能按天数和状态筛选"），AI 生成 OpenUI Lang 页面并即时预览（**草稿态**）。用户满意后点击"收藏/固化"，该页面成为可长期访问的资产（**固化态**），此时必须展示真实业务数据并周期性刷新。

### 1.2 三个核心技术矛盾

| 编号 | 矛盾 | 本质 |
|---|---|---|
| C1 | DSL 是 AI 概率生成的，字段名可能写错、写漏、写重 | 概率输出 vs 确定性契约 |
| C2 | 后端接口响应格式各异（嵌套、命名风格、字段冗余），且会演进 | 异构性 + 版本漂移 |
| C3 | 草稿要求静态（无副作用、可反复预览），固化要求动态（真打接口、周期轮询） | 同一 DSL 的两种数据源策略 |

### 1.3 设计目标

1. **单一事实源**：REST 契约只定义一次，提示词素材、适配器、静态样例、校验规则全部由它派生，杜绝两份手写文件的漂移。
2. **异构隔离**：后端响应差异被吸收在宿主适配层，DSL 永远只认一种规范化形状。
3. **静态/动态同 DSL**：草稿与固化共用同一份 DSL 文本，切换只靠渲染期参数（`toolProvider` 有无）。
4. **可验证、可拦截、可回滚**：错误在草稿期可见，不合法版本进不了固化。
5. **遵从原作者方案**：OpenUI 既有能力能满足的部分，遵从原作者方案做微调（详见 §1.4）。

### 1.4 设计原则：遵从原作者方案微调（一等原则）

> **凡 OpenUI 官方已有能力能满足的部分，尽量遵从原作者方案做微调，不平行自造机制。**

本方案的自造部分仅限于 OpenUI 生态中确实不存在的一层：**外部 REST 契约的编译与派生**（契约 → 提示词素材/适配器/校验规则）。其余一切（提示词生成、DSL 解析、校验抓手、静态/动态切换、查询缓存、收藏资产管理、线程持久化）均复用官方机制。全文落实对照：

| 本方案机制 | 复用的 OpenUI 既有能力（源码位置） | 本方案的微调 |
|---|---|---|
| 系统提示词生成 | `generateSystemPrompt({library, promptOptions})`、`library.prompt(options)`（lang-core `parser/prompt.ts:766-782`、`library.ts:311-320`） | 契约编译出 `ToolSpec`/`additionalRules`/`toolExamples` 投喂官方管线（§6） |
| 静态/动态切换 | `toolProvider` 有无：无 → Query 不执行、渲染第 3 参 defaults（`queryManager.ts:234-236、429-431、473-478`） | 数据层模板把契约 defaults 写进 Query 第 3 参（§5） |
| 静态校验抓手 | 官方 parser API：`tokenize/split/parseExpression/walkAST`（lang-core `index.ts:31-55` 公开导出）、`dataSources()`（`parser/data-sources.ts:50`） | 契约白名单比对逻辑（§8） |
| 绑定失败检测 | `ParseResult.meta.unresolved`、`onError` 结构化错误、`dataSources()` prop 表达式 | 上报与回灌管线（§12.1） |
| 首屏预取 | react-ui Cloud `useQueryResultCache` 缓存式 provider（`cloud/CloudArtifact/useQueryResultCache.ts`） | 简化为"打开时读已存结果"（§10.5） |
| 草稿修订 | 官方 `editMode` 提示段 + `mergeStatements` 补丁合并（`parser/prompt.ts:329-352`、`parser/merge.ts:91-134`） | 修订轮切 patch 模式（§9.2） |
| 收藏固化资产 | react-headless artifact 体系：`artifactRenderers`（parser/preview/actual）+ `ArtifactStorage`（含 `pin/unpin`）（`store/artifactRendererTypes.ts:62-119`、`adapters/types.ts:118-151`） | demo 以"存 DSL 文本"为最小实现对齐（§14） |
| 对话/线程持久化 | `restStorage({baseUrl})` REST 约定（`adapters/restStorage.ts:33-89`） | demo 后台对齐该约定（§14） |
| 组件库 | react-ui `openuiLibrary`（`genui-lib/openuiLibrary.tsx:281`） | demo 直接采用（§6.3） |

**反例（v1.0 已修正）**：自建 `buildSystemPrompt` 整体替换官方提示词（重叠且丢失官方教学段）、虚构 `initialQueryResults` prop、自造 `useBinding` hook——均违背本原则，v1.1 已全部改为复用。

---

## 2. 核心概念澄清

### 2.1 DSL 中不存在"两种绑定语法"

OpenUI Lang 中与绑定相关的语法标记只有 **`$`**（响应式状态声明 `\$name = default`；另有 `@` 前缀标记内置函数/动作调用，与数据绑定无关）。`data` 不是关键字，只是 Query 结果变量的常见命名（写成 `tickets`、`rows` 完全等价）。因此以下对照表描述的是"两种角色"，不是"两种语法"：

| | `\$days`、`\$status`（State ref） | `data`、`data.rows.title`（变量 + 成员访问） |
|---|---|---|
| 语法地位 | `$` 前缀是语言规范的一部分 | 普通标识符 + 成员访问表达式 |
| 承载内容 | 用户输入、选中项、开关等标量 | Query 返回的对象/数组 |
| 双向绑定 | 有（传给 Select/Input 的 value 槽，react-ui Select 末位位置参数） | 无（改数据走 `Mutation` + `@Run`） |
| 变化传播 | 变了 → 引用表达式重算、args 引用它的 Query 自动重查 | Query 重新取数后自然刷新下游 |
| 职责定位 | **输入侧**绑定 | **数据侧**绑定 |

真正的"参数绑定"发生在两者交汇处：`Query` 的 args 里引用 `$变量`（parse 期提取为 deps，随状态变化触发重查）。

### 2.2 同一个业务字段在系统里有三个名字

这是全篇最重要的心智模型：

| 位置 | 名字（示例） | 谁定义 | 出现位置 |
|---|---|---|---|
| 后端真实字段 | `subject` | 后端团队 | REST 响应 JSON |
| DSL 可见字段 | `title` | 你的契约 `projection` | `Col("标题", data.rows.title)` |
| 映射关系 | `title: t.subject` | 你的适配器 | `toolProvider` 函数体 |

**推论**：

- 后端把 `subject` 改名为 `summary`，**只改适配器，DSL 一个字都不用动**。
- DSL 里 `data.rows.subject` 是错的——因为 DSL 侧只允许出现 `projection` 的键。
- OpenUI 运行时不做字段映射：函数表形态的 `toolProvider` 返回什么对象，`data` 变量就是什么值（`queryManager.ts:258-267` 原样入库）；MCP 客户端形态仅解协议信封（优先 `structuredContent`，见 `runtime/mcp.ts:56-86`），同样不做字段改名。

### 2.3 静态 vs 动态的唯一开关

```text
不传 toolProvider  →  Query 无处执行（executeFetch 直接返回）→ 渲染 Query 第 3 参 defaults → 静态快照
传   toolProvider  →  Query 真实执行，$变量联动重查，refreshInterval 轮询 → 动态活页
```

源码依据：`packages/lang-core/src/runtime/queryManager.ts` —— 无 provider 时 `executeFetch` 首行即返回（:234-236）、`applyNodes` 仅在 provider 存在时发请求（:429-431），而 query 仍被注册，`getResult` 落到 defaults（:473-478）。react-lang 的 `Renderer` 用稳定包装器持有 provider（`Renderer.tsx:283-302`），因此"换一个函数表对象"不重建查询管理器，只有"有 ↔ 无"切换才会重建（丢缓存）。

这解释了"为什么首次生成看起来是静态的"：AgentInterface 默认的聊天内 GenUI 渲染（`GenUIAssistantMessage`）本就不传 `toolProvider`，Query 永不执行，画面即数据层模板里的 defaults。若保存的是渲染结果 HTML，则是死快照，永远救不回来——所以**只持久化 DSL 文本**。

---

## 3. 总体架构

```
                         ┌──────────────────────────────┐
                         │   REST Contract (单一事实源)   │
                         │  backendSchema / projection  │
                         │   modelView / aliases        │
                         └───────────────┬──────────────┘
                                         │ compileContract()
           ┌───────────────┬─────────────┼──────────────┬───────────────┐
           ▼               ▼             ▼              ▼               ▼
    (P) 官方管线投喂    (A) 适配器     (F) 草稿 fixture  (R) 校验规则   (D) 数据层模板
   ToolSpec/规则/示例   y→x 唯一映射    Query 返回值形状   白名单+别名表    Query 注入片段
           │               │             │              │               │
           ▼               │             │              │               │
    ┌─────────────┐        │             │              │               │
    │ 官方提示词组装 │        │             │              │               │
    │ (官方管线组装) │        │             │              │               │
    └──────┬──────┘        │             │              │               │
           ▼               │             │              │               │
    ┌─────────────┐        │             │              │               │
    │  LLM 生成    │        │             │              │               │
    │  仅组件树    │        │             │              │               │
    └──────┬──────┘        │             │              │               │
           ▼                                             │               │
    [S1 确定性修复] ──────────────────────────────────────┤               │
           ▼               ▼                                             ▼
    [S2 静态校验器] ──────────────────────────────────────┘               │
           ▼                                                             ▼
    不通过 → [S3 反思重试 x2] → 仍不通过 → [S4 阻断，仅留草稿错误记录]
           │
           ▼ 通过
    fullDsl = layout + dataLayer  ──→  草稿落库 {dsl, fixture, projectionHash, contractVersion}
           │
           ▼ 用户点击固化
    [S5 固化闸门：校验通过 + projectionHash 一致]
           │
           ▼
    published 落库（只存 DSL 文本，绝不存渲染 HTML）
           │
           ▼ 用户打开收藏页
    Renderer(response=published.dsl, toolProvider=A)  ←→ 真实 REST + 周期轮询
           │
           ▼
    [S6 运行时 unresolved/字段白名单上报 → 回灌改进 additionalRules 的示例与 R 的别名表]
```

三层职责划分：

| 层 | 负责 | 不做 |
|---|---|---|
| DSL / LLM | 组件选择、布局编排、样式、交互结构 | 不定义接口、不写后端字段名、（推荐）不写 `Query` |
| 契约 + 编译器 | 字段规范化、映射定义、产物派生、校验规则 | 不做渲染 |
| 宿主 Renderer | 执行 `Query`、鉴权、轮询、缓存、错误兜底 | 不做字段解释 |

---

## 4. 外部 REST 接口契约（Schema）定义

### 4.1 设计原则

1. **三段分离**：后端真实结构（`backendSchema`）/ 映射规则（`projection`）/ 模型可见视图（`modelView`）必须物理分开。**`backendSchema` 永不进入提示词**。
2. **`projection` 是映射的唯一定义处**，也是版本指纹的计算对象。
3. **`aliases` 是确定性修复的知识库**：把已知的错误变体沉淀进去，减少模型重试次数。

### 4.2 完整契约示例（工单列表接口）

> **demo 后台固定规格（v1.1 确认）**：y 侧 REST 形状为 `{list:[{id, subject, created_at, amount, status}], meta:{total}}`，过滤参数 `days`（`"7"|"30"`）与 `status`（`"open"|"closed"`），端点 `GET /api/v1/tickets?days=&status=`。demo 后台的数据随时间变化（每次调用对工单集合做微扰/新增），使 30 秒轮询的刷新肉眼可见。此规格即本契约的 `backendSchema`/`rest` 部分，实现见 §14。

```jsonc
// contracts/tickets.contract.json
{
  "contractVersion": 3,
  "tool": "list_tickets",
  "title": "工单列表",

  "rest": {
    "method": "GET",
    "path": "/api/v1/tickets",
    "auth": "bearer",
    "timeoutMs": 8000
  },

  // ---- 视图一：后端真实响应结构（仅用于 CI 校验 + 生成适配器，禁止进 prompt）----
  "backendSchema": {
    "type": "object",
    "required": ["list", "meta"],
    "properties": {
      "list": {
        "type": "array",
        "items": {
          "type": "object",
          "required": ["id", "subject", "created_at", "amount", "status"],
          "properties": {
            "id":         { "type": "string" },
            "subject":    { "type": "string" },
            "created_at": { "type": "string", "format": "date-time" },
            "amount":     { "type": "number" },
            "status":     { "type": "string", "enum": ["open", "closed"] }
          }
        }
      },
      "meta": {
        "type": "object",
        "properties": { "total": { "type": "number" } }
      }
    }
  },

  // ---- 视图二：映射规则（后端 y → DSL x），唯一映射定义处 ----
  "projection": {
    "rows": {
      "title":  "list[*].subject",
      "day":    "list[*].created_at",
      "amount": "list[*].amount",
      "status": "list[*].status"
    },
    "total": "meta.total"
  },

  // ---- 视图三：模型可见视图（只有 x，绝无 y）----
  "modelView": {
    "var": "data",
    "fields": ["title", "day", "amount", "status"],
    "states": {
      "days":   { "type": "string", "default": "7",
                  "options": [["7", "近7天"], ["30", "近30天"]] },
      "status": { "type": "string", "default": "open",
                  "options": [["open", "未处理"], ["closed", "已关闭"]] }
    },
    "defaults": { "rows": [], "total": 0 },
    "refreshInterval": 30
  },

  // ---- 确定性修复知识库：错误变体 → 规范键 ----
  "aliases": {
    "subject": "title", "name": "title", "ticket_title": "title", "caption": "title",
    "created_at": "day", "createdAt": "day", "time": "day", "date": "day", "gmtCreate": "day",
    "money": "amount", "price": "amount", "value": "amount",
    "state": "status", "ticket_status": "status"
  }
}
```

### 4.3 契约 Schema 的 JSON Schema 定义（用于校验契约文件本身）

```jsonc
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "title": "OpenUI Rest Contract",
  "type": "object",
  "required": ["contractVersion", "tool", "rest", "backendSchema", "projection", "modelView"],
  "properties": {
    "contractVersion": { "type": "integer", "minimum": 1 },
    "tool":            { "type": "string", "pattern": "^[a-z][a-z0-9_]*$" },
    "rest": {
      "type": "object",
      "required": ["method", "path"],
      "properties": {
        "method": { "enum": ["GET", "POST", "PUT", "DELETE"] },
        "path":   { "type": "string", "pattern": "^/" },
        "auth":   { "enum": ["none", "bearer", "cookie", "apikey"] }
      }
    },
    "projection": {
      "type": "object",
      "required": ["rows"],
      "properties": {
        "rows": { "type": "object", "additionalProperties": { "type": "string" } }
      }
    },
    "modelView": {
      "type": "object",
      "required": ["var", "fields", "states", "defaults"],
      "properties": {
        "var":            { "type": "string" },
        "fields":         { "type": "array", "items": { "type": "string" }, "minItems": 1 },
        "refreshInterval": { "type": "integer", "minimum": 0 }
      }
    }
  }
}
```

### 4.4 字段命名规范（直接影响模型一次通过率）

| 规则 | 理由 |
|---|---|
| **字段名不得与组件名同名、避免 PascalCase 开头** | 词法器把首字母大写的标识符切分为组件名 token（`T.Type`）；`Title` 这类名字易与组件调用混淆。标识符规则为 `[A-Za-z_][A-Za-z0-9_]*`——**snake_case 完全合法**，无需渲染前转换；真正的坑是 PascalCase 与组件名撞名 |
| **x 与 y 语义差异要明显，或干脆同名** | `subject`→`title` 这种"近义不同名"最容易让模型串台；要么差异大（`ticketTitle`），要么直接沿用后端规范名 |
| 字段数控制在 4-8 个 | 白名单越长，模型选错概率越高；超过 8 个考虑按视图拆分契约 |
| 禁止同义字段并存（`amount` 与 `price`） | 模型无法判断该用哪个 |

---

## 5. 契约编译：产物派生（禁止手写第二份）

`compileContract()` 是整个方案的一致性支点。所有下游产物必须同源。v1.1 起产物 (P) 从"自建提示词素材"改为**官方提示词管线的投喂素材**（ToolSpec / additionalRules / toolExamples，见 §6）。

```ts
// packages/lang-core/src/contract/compile.ts（落地映射见 §14）
export function compileContract(c: Contract) {
  const mv = c.modelView;
  const rowKeys = Object.keys(c.projection.rows);              // ["title","day","amount","status"]

  // (P) 成员访问白名单
  const paths = new Set<string>([
    ...rowKeys.map(k => `${mv.var}.rows.${k}`),
    `${mv.var}.total`
  ]);

  // (P) toolExamples 素材：路径由代码拼接，与 paths 严格一致，永不漂移
  const toolExample =
`${mv.var} = Query("${c.tool}", {days: $days, status: $status}, ${JSON.stringify(mv.defaults)}, ${mv.refreshInterval})
// 合法字段引用：
${mv.var}.rows.${rowKeys[0]}
${mv.var}.total`;

  // (A) 运行时适配器：y→x 的唯一翻译点
  const adapterSource = `
export async function ${c.tool}({ days, status }, token) {
  const qs = new URLSearchParams({ days: String(days) });
  if (status) qs.set("status", status);
  const res = await fetch("${c.rest.path}?" + qs, {
    headers: { Authorization: "Bearer " + token }
  });
  if (!res.ok) throw new Error("${c.tool} http " + res.status);
  const j = await res.json();
  return {
    rows: j.list.map(t => ({
      title: t.subject,          // y -> x
      day: t.created_at,         // y -> x
      amount: t.amount,
      status: t.status
    })),
    total: j.meta.total
  };
}`;

  // (F) 草稿 fixture：与适配器返回**同形状**（即 Query 的直接返回值，不再包变量名），
  //     兼作 stub toolProvider 的返回值（§10.2）与 CI 路径用例的数据源（§12.2）
  const fixture = {
    rows: [
      { title: "登录页白屏", day: "2026-12-25T09:12:00Z", amount: 1200, status: "open" },
      { title: "导出超时",   day: "2026-12-26T11:40:00Z", amount: 800,  status: "closed" }
    ],
    total: 2
  };

  // (R) 校验规则 + 别名表
  const rules: Rules = {
    tool: c.tool,
    varName: mv.var,
    paths,
    rowKeys,
    defaultsKeys: new Set(Object.keys(mv.defaults)),
    refreshInterval: mv.refreshInterval ?? 0,
    aliases: c.aliases ?? {}
  };

  // (D) 数据层模板：注入而非生成
  const dataLayer =
`$days = "${mv.states.days.default}"
$status = "${mv.states.status.default}"
${mv.var} = Query("${c.tool}", {days: $days, status: $status}, ${JSON.stringify(mv.defaults)}, ${mv.refreshInterval})`;

  return { paths, toolExample, adapterSource, fixture, rules, dataLayer, mv };
}
```

**要点强调**：草稿 fixture 必须由契约生成而非手编。若草稿期让模型随手编造 `defaults` 或假数据，固化接真实接口时字段必然对不上——这正是"草稿正常、固化空白"的经典成因。注意 OpenUI 官方提示词的 Data Workflow 段落**允许**模型在无匹配工具时使用"realistic mock data"（`prompt.ts:544-546`），本方案用 additionalRules 明确覆盖此行为（见 §6.2）。

---

## 6. 提示词层：官方管线投喂（v1.1 重写）

### 6.1 联动规则

v1.0 自建 `buildSystemPrompt` 与官方提示词生成系统重叠，违背 §1.4 原则。v1.1 改为**在官方 `generateSystemPrompt` 管线上投喂契约派生产物**：官方管线负责语法教学（语句形状、组件签名、内置函数、流式顺序、Important Rules），契约负责投喂三样东西——`tools`（ToolSpec）、`additionalRules`（字段白名单等铁律）、`toolExamples`（同源示例）。

| 铁律 | 做法 | 违反后果 |
|---|---|---|
| **只投喂 `modelView`，绝不投喂 `backendSchema`** | ToolSpec 的 `outputSchema` 是投影后的 x 形状；`additionalRules` 里只出现 `title/day/amount/status` | 一旦把 `subject/created_at` 塞进 prompt，模型极大概率直接抄后端名 |
| **白名单要显式、可枚举、逐字给出** | additionalRules："只允许引用这些路径，一字不差" + 竖线分隔清单 | 模糊描述（"使用规范字段名"）几乎无效 |
| **示例与白名单同源** | `toolExamples` 由 `compileContract` 拼出 | 示例与规则不一致会让模型无所适从 |

### 6.2 契约 → 官方管线的组装代码（可落地）

官方 API（均公开导出）：`generateSystemPrompt(spec: SystemPromptSpec)`、`ToolSpec`、`SystemPromptOptions`（lang-core `parser/prompt.ts:766-782`，react-lang `exports.ts:50-57` 再导出）；`library.toSpec()` / `library.prompt(options)`（lang-core `library.ts:311-329`）。

```ts
// packages/lang-core/src/contract/prompt.ts（落地映射见 §14）
// 注意：lang-core 是最底层包，不得 import react-ui/react-lang——组件库由调用方注入（依赖倒置）
import { generateSystemPrompt, type LibrarySpec, type SystemPromptOptions, type ToolSpec } from "@openuidev/lang-core";

/** 契约 → ToolSpec：inputSchema 来自 states，outputSchema 来自 modelView 投影形状 */
export function toolSpecOf(c: Contract): ToolSpec {
  const mv = c.modelView;
  // inputSchema：由 states 派生（枚举即筛选选项）
  const inputProps: Record<string, unknown> = {};
  for (const [k, s] of Object.entries(mv.states)) {
    inputProps[k] = { type: s.type, enum: s.options.map(o => o[0]) };
  }
  // outputSchema：由 projection.rows 的键 + backendSchema 对应路径的类型回填
  const rowProps: Record<string, unknown> = {};
  for (const [x, yPath] of Object.entries(c.projection.rows)) {
    rowProps[x] = resolveTypeFrom(c.backendSchema, yPath);   // "string" | "number" | ...
  }
  return {
    name: c.tool,
    description: c.title,
    inputSchema: {
      type: "object",
      properties: inputProps,
      required: Object.keys(mv.states),
    },
    outputSchema: {
      type: "object",
      required: ["rows", "total"],
      properties: {
        rows: { type: "array", items: { type: "object", required: mv.fields, properties: rowProps } },
        total: { type: "number" },
      },
    },
    annotations: { readOnlyHint: true },
  };
}

/** 契约 → additionalRules：字段白名单 + 数据层禁令（覆盖官方 Data Workflow 的自由生成教学） */
export function contractRules(c: Contract, artifacts: ReturnType<typeof compileContract>): string[] {
  const mv = c.modelView;
  const fieldList = mv.fields.map(f => `${mv.var}.rows.${f}`).join(" | ");
  return [
    // S1 禁令：官方 Data Workflow 教模型自己写 Query（"NEVER hardcode tool results"），
    // 本方案数据层由宿主注入，必须显式覆盖该教学，校验器兜底（§8）
    `数据层已由系统注入：不要输出任何 Query(...)、Mutation(...) 语句，也不要声明 $days、$status 等 $变量；直接引用已注入的变量与字段`,
    `只允许引用这些字段路径，一字不差，不得增删改字母：${fieldList} | ${mv.var}.total`,
    `禁止使用后端字段名、近义词、缩写或复数变体；禁止编造工具名、接口地址、请求参数名`,
    `root = Stack(...) 必须是第一条语句（官方流式约定：UI 壳先出）`,
  ];
}

/** 契约 → 官方 SystemPromptOptions */
export function contractPromptOptions(c: Contract, artifacts: ReturnType<typeof compileContract>): SystemPromptOptions {
  return {
    tools: [toolSpecOf(c)],
    toolCalls: true,
    bindings: true,
    additionalRules: contractRules(c, artifacts),
    toolExamples: [artifacts.toolExample],   // 与白名单同源的 few-shot
    // editMode: true —— 草稿修订轮开启（见 §9.2）
  };
}

/** 组装系统提示词（服务端调用一次，随会话复用）。library 由调用方传入：
 *  demo/frontend 传 openuiLibrary.toSpec()（react-ui 的 @openuidev/react-ui），
 *  其他宿主传自己的组件库 spec——契约模块不绑定任何 UI 库。 */
export function buildContractSystemPrompt(
  c: Contract,
  artifacts: ReturnType<typeof compileContract>,
  library: LibrarySpec,
): string {
  return generateSystemPrompt({
    library,                                             // 官方库 spec：组件签名/分组/函数
    promptOptions: contractPromptOptions(c, artifacts),  // 契约投喂：ToolSpec/规则/示例
  });
}
// 调用方（demo/frontend）：
//   import { openuiLibrary } from "@openuidev/react-ui";
//   const systemPrompt = buildContractSystemPrompt(contract, artifacts, openuiLibrary.toSpec());
//   等价简写：openuiLibrary.prompt(contractPromptOptions(contract, artifacts))
```

### 6.2.1 渲染出的提示词文本（关键片段示例）

以下为 `buildContractSystemPrompt` 产出的 system prompt **关键片段**（按官方模板确定性拼接推演，节选；以实际输出为准）。完整输出还包含官方的 Syntax Rules、Component Signatures（openuiLibrary 全量组件签名）、Built-in Functions、Interactive Filters、Data Workflow、Streaming 等标准段落——**这些正是复用官方管线（而非自建）的价值所在**。

```text
You are an AI assistant that responds using openui-lang, a declarative UI language. …（官方 PREAMBLE）

## Component Signatures
…（openuiLibrary 全量：Stack(children?: Component[], direction?: "row"|"column", gap?: …) — …
   Table(columns: Col[]) — Data table — column-oriented. Each Col holds its own data array.
   Col(label: string, data?: any, type?: "string"|"number"|"action") — Column definition — holds label + data array
   Select(name: string, items: SelectItem[], placeholder?: string, rules?: …, value?: $binding<string>, …) …）

## Query — Live Data Fetching
metrics = Query("tool_name", {arg1: value, arg2: $binding}, {defaultField: 0, defaultData: []}, refreshInterval?)
…（官方 Query 四参教学）

## Available Tools
Use these with Query() for read operations or Mutation() for write operations. …

- list_tickets(days: "7" | "30", status: "open" | "closed") → {rows: {title: string, day: string, amount: number, status: string}[], total: number}
  工单列表

### Default values for Query results

Use these shapes as minimal Query defaults:
- list_tickets: {"rows":[],"total":0}

CRITICAL: Use ONLY the tools listed above in Query() and Mutation() calls. …

## Examples

（toolExamples 注入的同源示例）
data = Query("list_tickets", {days: $days, status: $status}, {"rows":[],"total":0}, 30)
// 合法字段引用：
data.rows.title
data.total

## Final Verification
…（官方收尾检查清单）

- 数据层已由系统注入：不要输出任何 Query(...)、Mutation(...) 语句，也不要声明 $days、$status 等 $变量；直接引用已注入的变量与字段
- 只允许引用这些字段路径，一字不差，不得增删改字母：data.rows.title | data.rows.day | data.rows.amount | data.rows.status | data.total
- 禁止使用后端字段名、近义词、缩写或复数变体；禁止编造工具名、接口地址、请求参数名
- root = Stack(...) 必须是第一条语句（官方流式约定：UI 壳先出）
```

**说明**：`additionalRules` 追加在官方 Important Rules / Final Verification 之后，其中"数据层禁令"与官方 Data Workflow 段的"自写 Query"教学存在**已知张力**——这是 S1（模型不写 Query）原则的代价，靠两层兜底：规则置于提示词末尾（近因效应更强）+ 校验器对越权数据层的确定性剥离（§8.1 第 2 条）。若实测冲突率高，可退化为"允许模型写 Query、仅约束字段名"（S1 弃用，白名单机制不变）。

### 6.3 与 OpenUI 官方语法的一致性说明

生成结果严格沿用 OpenUI Lang 的语句形状（`identifier = Expression`）。示例均为 OpenUI 原生写法（**组件名以 demo 选定库 react-ui `openuiLibrary` 的实际注册名为准**）：

```text
root = Stack([title, filterRow, tbl], "column", "l")
title = TextContent("工单看板", "large-heavy")
filterRow = Select("days", [SelectItem("7", "近7天"), SelectItem("30", "近30天")], null, null, $days)
chart = LineChart(data.rows.day, [Series("工单量", data.rows.amount)])
tbl = Table([Col("标题", data.rows.title), Col("金额", data.rows.amount, "number")])
```

注意两个易错点（v1.1 修正）：①`Select` 的位置参数为 `(name, items, placeholder?, rules?, value?)`，双向绑定槽 `$days` 在**末位**（`Select/schema.ts:12-20`；官方教学示例 `prompt.ts:291` 一致），不是第二参；②`root = Stack(...)` 必须是**第一条语句**而非最后一条（官方 Important Rules："root is the FIRST line (for optimal streaming)"，`prompt.ts:450`）。

**本方案在官方语法基础上的扩展（仅两条，均为宿主侧工程约定，不改动语言本身）**：

1. **职责裁剪约定**：官方默认允许模型自由生成 `$声明 + Query + 组件` 全部内容；本方案通过 `additionalRules` **禁止模型生成 `$声明` 与 `Query`**，改由宿主注入数据层。这是纯提示词层约定，生成结果仍是合法 OpenUI Lang（与官方 Data Workflow 教学的张力及兜底见 §6.2.1）。
2. **受控 token 协议（可选强化，宿主前处理）**：引入宿主自定义的 `field("title")` 写法，模型输出 token 而非完整路径，由宿主在 **parse 之前**的文本展开器改写为 `data.rows.title` 再喂给 Renderer。**必须注明 parser 的真实行为**（否则该写法静默失效）：小写 `field("title")` 会被表达式解析器当作普通引用 `Ref("field")`，调用后缀 `("title")` 被静默丢弃（`expressions.ts:150-154`，LParen 无中缀优先级），`field` 落入 `meta.unresolved`、值为 null；PascalCase `Field(...)` 报 unknown-component；`@Field(...)` 报 unknown-function（`materialize.ts:215-218、235-240`）。因此展开器必须**词法感知**（用 `tokenize` 找 token 边界，而非正则替换，避免改写字符串字面量内的同形文本），且注册为 library function 也无法访问外层作用域（函数是纯的），文本展开是唯一可行路径。若不接受前处理复杂度，可退化为"模型输出 JSON 描述、本地编译为 Lang"。

> 说明：`Query` 的第 4 参数（刷新间隔秒数）与 `toolProvider` 形态均已按源码核实（`parser/types.ts:257-274`、`Renderer.tsx:62-63`）；v1.0 所称 `initialQueryResults` prop 在 OpenUI 各版本均不存在，相关机制已按 §10 重写。

### 6.4 更强的替代：约束解码（若可用则优先）

如果模型调用支持 constrained decoding / function-calling enum，把字段参数直接约束成枚举：

```json
{
  "name": "bind_column",
  "parameters": {
    "type": "object",
    "properties": {
      "label": { "type": "string" },
      "key":   { "type": "string", "enum": ["title", "day", "amount", "status"] }
    },
    "required": ["label", "key"]
  }
}
```

这是唯一称得上**物理保证**的一层：非法名字在解码阶段即被采样器排除，而非事后检查。**能用则必用**，提示词白名单是其降级替代。注意：该 enum 约束的是 tool-call 参数而非自由文本 DSL 字段——要求"模型经 tool-call 出草稿"或"本地二次编译"才能生效（与 vercel-ai-sdk `tool()` + zod `inputSchema` 模式天然对齐，参考 `examples/agent-frameworks/vercel-ai-sdk/src/lib/tools.ts`）。

---

## 7. 约束强度矩阵：提示词是弱约束，还需要哪些手段

**关键认知**：提示词只能把错误率从"高"压到"低"，永远压不到零。产品必须假设模型会出错，并让机器发现、修复或拦截。

| 强度 | 手段 | 类型 | 作用点 | 能否保证正确 | 成本 |
|---|---|---|---|---|---|
| **S0** | 契约单一事实源 + 产物派生 | 构造性 | 消除"两份文件对齐"问题 | 保证产物间一致 | 低 |
| **S1** | 数据层模板注入（模型不写 Query） | 构造性 | 消除最易错的整段 | **强保证** | 低 |
| **S2** | 受控 token 协议 `field("x")`（宿主 parse 前文本展开） | 构造性 | 路径拼接由代码完成 | **强保证** | 中 |
| **S3** | 约束解码 / tool-call enum | 物理 | 非法值无法被采样 | **物理保证** | 中（依赖模型能力） |
| **S4** | 官方 `generateSystemPrompt` 的契约化投喂（ToolSpec + additionalRules + toolExamples） | 弱约束 | 降低错误率 | 概率 | 低 |
| **S5** | 静态校验器（官方 parser API 提取路径 + 白名单） | 检测 | 必现错误可见 | 保证可发现 | 低 |
| **S6** | 确定性修复（别名表 + 编辑距离） | 修复 | 可推断错误自动纠正 | 保证已覆盖变体 | 低 |
| **S7** | 反思重试（回灌错误 + 白名单，≤2 次；修订轮可用官方 editMode patch 模式） | 修复 | 机器改不了的交回模型 | 概率收敛 | 中（token） |
| **S8** | 固化闸门（校验通过 + projectionHash 一致） | 阻断 | 不合法版本进不了生产 | **硬保证** | 低 |
| **S9** | 草稿 fixture 同形状渲染 | 检测 | 字段错误在草稿期肉眼可见 | 保证早暴露 | 低 |
| **S10** | 运行时 unresolved / 字段白名单上报 | 兜底 | 漏网问题的唯一发现口 | 保证可观测 | 低 |
| **S11** | CI 双用例（路径可解析 + 真实响应过 schema） | 检测 | 发布前拦截契约漂移 | 保证契约有效 | 中 |
| **S12** | 版本指纹 + 漂移告警 | 兜底 | 后端演进不静默失效 | 保证可追溯 | 低 |

**推荐组合**：`S0 + S1 + S4 + S5 + S6 + S7 + S8 + S12` 为最小完备集；能上 `S3` 就上 `S3`（替代 S4 的大部分职责）；有渲染前处理能力则加 `S2`。

**降级链**（模型自由生成整段 DSL 的场景）：

```
LLM 自由输出 → S6 确定性修复 → S5 校验 → 不通过则 S7 反思(≤2) → 仍不通过则 S8 阻断
```

---

## 8. 静态校验器与确定性修复

### 8.1 校验器（v1.1：官方 parser API 重写）

v1.0 用正则提取成员路径，会误伤字符串字面量与注释里的同形文本（如 `TextContent("data.rows.title")`）。v1.1 改用官方公开导出的解析 API（`tokenize/split/autoClose/parseExpression/walkAST`，lang-core `index.ts:31-55`；react-lang 再导出 `createParser/createStreamingParser`），做 AST 级校验：

```ts
// packages/lang-core/src/contract/validate.ts（落地映射见 §14）
import { autoClose, parseExpression, split, tokenize, walkAST, type ASTNode } from "@openuidev/lang-core";

/** 序列化 Member 节点为点路径：Member(Member(Ref("data"),"rows"),"title") → "data.rows.title" */
function memberPath(node: Extract<ASTNode, { k: "Member" }>): string {
  const obj = node.obj;
  return (obj.k === "Member" ? memberPath(obj) : obj.k === "Ref" || obj.k === "RuntimeRef" ? obj.n : "?") + "." + node.field;
}

/** 从一段 DSL（或单个表达式文本）提取全部成员访问路径。
 *  供 validateLang、checkBinding（§12.1）与 CI 路径用例（§12.2）复用。 */
export function extractMemberPaths(source: string): string[] {
  const { text } = autoClose(source);
  const stmts = split(tokenize(text));
  const out: string[] = [];
  for (const stmt of stmts) {
    walkAST(parseExpression(stmt.tokens), (node) => {
      if (node.k === "Member") out.push(memberPath(node));
    });
  }
  return [...new Set(out)];
}

export function validateLang(dsl: string, r: Rules) {
  const errs: string[] = [];
  const { text } = autoClose(dsl);
  const stmts = split(tokenize(text));

  for (const stmt of stmts) {
    const expr = parseExpression(stmt.tokens);

    // 1) 成员访问必须落在白名单内（AST 级，天然跳过字符串与注释）
    walkAST(expr, (node) => {
      if (node.k === "Member") {
        const p = memberPath(node);
        if (p.startsWith(`${r.varName}.`) && !r.paths.has(p)) errs.push(`非法字段路径: ${p}`);
      }
    });

    // 2) 禁止模型自行编写数据层（若采用 S1 模板注入）
    //    $ 声明：split 返回的语句 id 以 "$" 开头（StateVar）；Query/Mutation：Comp 节点名
    if (stmt.id.startsWith("$")) errs.push(`禁止自行声明状态变量: ${stmt.id}`);
    if (expr.k === "Comp" && (expr.name === "Query" || expr.name === "Mutation"))
      errs.push(`禁止自行编写 ${expr.name} 数据层: ${stmt.id}`);

    // 3) 组件树必须可达（root 首 statement，官方 no-root 校验兜底）
  }

  return { ok: errs.length === 0, errs };
}
```

> 说明：`defaults` 键集合与轮询周期一致性属于**数据层**检查——数据层由模板注入，正确性由构造保证（S1），无需逐字校验；若采用降级链（模型自写 Query），再对 `expr.args[2]/args[3]` 做键集合与数值比对。

### 8.2 确定性修复（能代码改的，绝不消耗模型调用）

```ts
function editDistance(a: string, b: string) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) =>
    Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1,
                          dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length];
}

export function repair(dsl: string, r: Rules) {
  const fixed: string[] = [], unresolved: string[] = [];
  const out = dsl.replace(/\b(data)\.rows\.([A-Za-z_]\w*)/g, (m, v, k) => {
    if (r.paths.has(`${v}.rows.${k}`)) return m;                       // 合法，原样
    const hit = r.aliases[k] ??
      r.rowKeys.find(cand => editDistance(k, cand) <= 2);               // 近似匹配
    if (hit) { fixed.push(`${k} -> ${hit}`); return `${v}.rows.${hit}`; }
    unresolved.push(k);
    return m;
  });
  return { dsl: out, fixed, unresolved };
}
```

> repair 的路径改写只作用于已知变量前缀（`data.rows.`），词法歧义面小，正则可用；若需更稳，同样可用 §8.1 的 AST 提取结果驱动改写。

### 8.3 三类典型错误的处置归属

| 错误样本 | 成因 | 处置层 |
|---|---|---|
| `Col("标题", data.rows.subject)` | 模型抄了后端字段名 | S6 别名表自动改写为 `title` |
| `Col("优先级", data.rows.priority)` | 模型臆造不存在的字段 | S6 无法命中 → S7 反思；若契约确无该字段且业务需要，走契约演进流程 |
| `data = Query("get_orders", {}, {})` | 模型越权写数据层 | S1 已避免；若出现则 S6 剥离 + S5 记录，S7 重生成（剥离实现见 §9.1 stripDataLayer） |

---

## 9. 反思重试闭环

### 9.1 全量重生成模式（初次生成）

```ts
// packages/lang-core/src/contract/generate.ts（示意）
import { autoClose, parseExpression, split, tokenize } from "@openuidev/lang-core";

/** 防御性剥离越权数据层：官方 tokenize/split 重组，正则不再（v1.1） */
function stripDataLayer(raw: string): string {
  const { text } = autoClose(raw);
  const kept = split(tokenize(text))
    .filter(s => !s.id.startsWith("$"))                       // 去 $ 声明
    .filter(s => {
      const expr = parseExpression(s.tokens);
      return !(expr.k === "Comp" && (expr.name === "Query" || expr.name === "Mutation"));
    })
    .map(s => (s.start !== undefined ? text.slice(s.start, s.end).trimEnd() : ""));  // 按官方 merge.ts 的原文切片法
  return kept.filter(Boolean).join("\n");
}

async function generateWithRepair(
  userIntent: string,
  ctx: { prompt: string; rules: Rules; maxRetry?: number }
) {
  const max = ctx.maxRetry ?? 2;
  let messages = [
    { role: "system", content: ctx.prompt },
    { role: "user", content: userIntent }
  ];

  for (let round = 0; round <= max; round++) {
    const raw = await llm.chat(messages);
    const layoutOnly = stripDataLayer(raw);              // 防御性剥离越权数据层
    const rep = repair(layoutOnly, ctx.rules);           // S6 先修
    const v = validateLang(rep.dsl, ctx.rules);          // S5 再验

    if (v.ok) return { status: "ok", dsl: rep.dsl, fixed: rep.fixed, round };

    // S7 回灌：只带错误描述 + 白名单，绝不回带后端字段名
    messages = [
      ...messages,
      { role: "assistant", content: raw },
      { role: "user", content:
`上次输出存在以下问题，请只修正这些问题后重新输出完整组件树：
${v.errs.map(e => "- " + e).join("\n")}
已自动修正：${rep.fixed.join(", ") || "无"}
无法识别的字段：${rep.unresolved.join(", ") || "无"}
允许的字段路径只有：${[...ctx.rules.paths].join(" | ")}
不要输出 Query、Mutation 或 $变量声明。root = Stack(...) 必须是第一条语句。` }
    ];
  }
  return { status: "blocked", errs: ["反思重试后仍不通过"], round: max };
}
```

**三条纪律**：

1. 回灌内容**只含白名单与错误描述**，不回带后端字段名（否则等于教模型抄 `y`）。
2. **上限 2 次**，超过即阻断，避免无限 token 消耗。
3. 每轮**先跑确定性修复**，让模型只处理机器修不了的部分，收敛更快。

### 9.2 草稿修订模式（v1.1 新增：官方 editMode + mergeStatements）

用户对草稿说"把标题改成 XX / 加一列优先级"时，不必整树重生成。**官方已有对话式修订机制**，遵从 §1.4 原则直接复用：

- 提示词侧：`promptOptions.editMode: true` 时官方追加 "Edit Mode" 教学段——"runtime merges by statement name: same name = replace, new name = append. Output ONLY statements that changed or are new"（`prompt.ts:329-352`）。
- 宿主侧：`mergeStatements(existing, patch, rootId = "root")`——patch 语句按名覆盖、`name = null` 即删除、不可达语句自动 GC（`parser/merge.ts:91-134`，lang-core 与 react-lang 均导出）。

```ts
const revised = mergeStatements(currentDsl, patchDsl);   // patch 只含变更语句（1-10 条）
const v = validateLang(revised, rules);                  // 复用同一校验器
```

适用范围：草稿迭代与固化后的微调（statementId 稳定，与校验器/projectionHash 都更友好）。初次生成仍走 §9.1 全量模式；修订轮的反思重试可要求模型只输出补丁。

---

## 10. 生命周期实现：静态草稿 → 固化 → 动态刷新

### 10.1 生成与草稿落库

```ts
import { openuiLibrary } from "@openuidev/react-ui";   // demo/frontend 侧注入组件库（§6.2 依赖倒置）

const c = compileContract(contract);
const prompt = buildContractSystemPrompt(contract, c, openuiLibrary.toSpec());  // §6.2：官方管线 + 契约投喂

const result = await generateWithRepair(
  "做一个工单看板，可按天数和状态筛选，展示总数",
  { prompt, rules: c.rules }
);

if (result.status === "ok") {
  // S1：数据层模板注入。root 保持首行（官方流式约定），数据层紧随其后，
  // 语句顺序在完整解析下无关（语言支持 hoisting），但推荐 root 在前。
  const fullDsl = result.dsl + "\n" + c.dataLayer;
  await db.drafts.insert({
    id,
    dsl: fullDsl,
    fixture: c.fixture,                                        // Query 返回值形状（§5）
    projectionHash: hash(contract.projection),                // S12：版本指纹
    contractVersion: contract.contractVersion,
    autoFixed: result.fixed,
    createdAt: Date.now()
  });
} else {
  await db.drafts.insert({ id, dsl: null, blocked: result.errs });   // S8：阻断，仅留错误记录
}
```

### 10.2 草稿渲染（静态）

**方案 A（默认，零配置）**：不传 `toolProvider`，Query 永不执行，画面即数据层模板里 `Query` 第 3 参 `defaults`：

```tsx
<Renderer response={draft.dsl} library={openuiLibrary} />
```

**方案 B（需要更丰富的样例数据）**：把契约 fixture 作为该工具的实现传入（stub provider），同一份 DSL、无网络副作用：

```tsx
<Renderer
  response={draft.dsl}
  library={openuiLibrary}
  toolProvider={{ list_tickets: async () => draft.fixture }}   // fixture 即 Query 返回值
/>
```

**额外收益**：若字段路径漏网写错（如 `priority`），成员访问取不到值、该列直接空白（evaluator 数组 pluck 缺字段 → null，`evaluator.ts:252-261`）——错误在草稿期就肉眼可见，不必等固化接真实接口。AgentInterface 聊天流内的 GenUI 消息（`GenUIAssistantMessage`）默认不传 `toolProvider`，草稿在对话内天然即方案 A。

### 10.3 固化闸门

```ts
export async function publish(draftId: string) {
  const d = await db.drafts.get(draftId);
  if (!d?.dsl) throw new Error("草稿未通过校验，不能固化");                    // S8

  const c = compileContract(loadContract(d.tool));
  const v = validateLang(d.dsl, c.rules);
  if (!v.ok) throw new Error("固化前复检未通过: " + v.errs.join("; "));        // S8

  if (d.projectionHash !== hash(loadContract(d.tool).projection))
    throw new Error("接口契约已变更，请重新生成后再固化");                      // S12

  await db.published.insert({ ...d, publishedAt: Date.now() });
}
```

**只存 DSL 文本，绝不存渲染 HTML**——HTML 是死快照，没有 `Query` 可执行，永远无法刷新。OpenUI 官方消息协议（`buildMessage`/`parseMessage`）即以"DSL 文本 + context 状态快照"持久化，与此一致。

### 10.4 收藏页渲染（动态 + 周期刷新）

```tsx
// 同一份 DSL，这次传入 toolProvider → 活页
<Renderer
  response={published.dsl}
  library={openuiLibrary}
  toolProvider={{
    list_tickets: (args) => adapters.list_tickets(args, session.token)
  }}
  onStateUpdate={(snap) => saveViewState(published.id, snap)}
  initialState={restoreViewState(published.id)}       // v1.1 补：打开时回放已存状态快照
/>
```

动态行为来源：

| 行为 | 触发机制（源码依据） |
|---|---|
| 首次加载取真实数据 | `Query` 注册即执行（`queryManager.ts:427-431`）；加载期渲染 defaults 占位，react-ui 的 Table 在 `isQueryLoading` 且 0 行时显示骨架（`Table/index.tsx:54-57`） |
| 筛选联动重查 | `$days`/`$status` 变化 → deps 变 → cacheKey 变 → 未取过的键必然重新请求。**注**：回到历史参数组合（7→30→7）会命中缓存快照、不重发请求（§10.6） |
| 周期刷新 | `Query` 第 4 参数 = 30 秒轮询（值由契约 `refreshInterval` 注入，`setInterval(newInterval*1000)`，`queryManager.ts:440-446`） |
| 手动刷新 | `Action([@Run(data)])` → `invalidate` 强制重取，无视缓存（`useOpenUIState.ts:357-369`） |
| 状态持久化 | `onStateUpdate` 在用户变更时触发（声明默认值不触发）；`initialState` 恢复时 `$` 前缀键作 binding 默认值、其余为表单状态（`useOpenUIState.ts:168-183`）——两者构成回放闭环 |

### 10.5 可选：预取消除首屏空态（缓存式 provider）

OpenUI 官方无 `initialQueryResults` 类 prop；仓库内的真实对应物是 react-ui Cloud 的 `useQueryResultCache`（`cloud/CloudArtifact/useQueryResultCache.ts`）：**包装 toolProvider**，按 `<tool>::<args JSON>` 键从 `ArtifactStorage.getQueryResults(id)` 读取历史结果，仅覆盖打开后的第一批调用——预取值先上屏，真实结果到达后触发查询重跑并替换。demo 可按此模式做简化实现：

```tsx
// 打开收藏页：服务端先调一次适配器取数，把结果放进预取缓存
const prefetched = await adapters.list_tickets({ days: "7", status: "open" }, token);
let replayed = false;
const prefetchingProvider = {
  list_tickets: async (args) => {
    if (!replayed && sameArgs(args, { days: "7", status: "open" })) {
      replayed = true;                 // 只对首批同参调用回放一次
      return prefetched;              // 预取值优先于 defaults 上屏
    }
    return adapters.list_tickets(args, token);   // 其余调用走真实接口（含轮询）
  },
};
```

**若预取的是不应被刷新的不可变快照，则不要传 `toolProvider`**（纯静态）。动态页其实不强制需要预取：首查本来就是 defaults→骨架→真数据，预取只是首屏体验优化。

### 10.6 作用域与缓存注意（v1.1：按真实行为重写）

- **Query 结果随 Renderer 实例存活，不随 response 切换重置**：react-lang 的查询管理器只按 `toolProvider` 身份记忆（`useOpenUIState.ts:147-150`），且稳定包装器使"换函数表对象"也不重建（`Renderer.tsx:283-302`）。同一 Renderer 实例内更换 response 文本：流式解析器对"替换式"新文本整树重解析（`parser.ts:736-743`），但**相同 tool+args（同 cacheKey）的缓存数据被复用、不重发请求**；不同语句名/参数则重取。跨 Renderer 实例（不同消息、不同页面）天然各自独立。
- **provider 有 ↔ 无切换会重建查询管理器**（丢缓存）——草稿（无）与收藏页（有）是两个组件实例，天然规避此问题。
- **缓存键**由 `buildCacheKey(toolName, args, deps)` 生成（`queryManager.ts:138-141`，`tool::args::deps` 稳定序列化），命中即返回缓存快照。若排查"数据没刷新"，先确认是否命中缓存（历史参数复访不发请求），而非断言接口未被调用；确需强制刷新用 `@Run` 手动刷新。

---

## 11. 时序图

### 11.1 主流程端到端时序

```mermaid
sequenceDiagram
    autonumber
    actor U as 用户
    participant FE as 宿主前端
    participant API as 宿主服务
    participant CT as 契约编译层<br/>compileContract
    participant SP as generateSystemPrompt<br/>(官方管线)
    participant LLM as 大模型
    participant VL as 校验器+修复器
    participant DB as 存储
    participant RT as OpenUI Renderer
    participant AD as toolProvider 适配器
    participant RS as 真实 REST 接口

    Note over CT,DB: 前置：契约已定义并编译产物（ToolSpec/规则/示例/适配器/fixture/数据层模板）

    U->>FE: 输入自然语言需求
    FE->>API: POST /dsl/generate
    API->>CT: 取投喂素材 + 校验规则
    CT-->>API: ToolSpec / additionalRules / toolExamples / rules / dataLayer
    API->>SP: generateSystemPrompt(library=openuiLibrary.toSpec(), promptOptions=契约投喂)
    SP-->>API: system prompt（官方教学段 + 契约白名单）
    API->>LLM: system(prompt 仅含投影后字段) + user(需求)
    LLM-->>API: 组件树（仅布局，含 data.rows.title 引用）
    API->>VL: S6 确定性修复（别名表/编辑距离）
    VL->>VL: S5 静态校验（官方 parser API 提取路径/白名单/数据层越权）
    alt 校验不通过
        VL->>LLM: S7 反思重试（错误清单+白名单，最多2次）
        LLM-->>VL: 修正后的组件树
    end
    alt 仍不通过
        VL-->>DB: S8 阻断：仅存 blocked 记录，不产出 DSL
        VL-->>FE: 生成失败提示
    else 校验通过
        VL-->>API: 合法组件树 + 自动修正清单
        API->>CT: 拼接数据层模板
        CT-->>API: fullDsl = layout + dataLayer（root 保持首行）
        API->>DB: 存草稿 {dsl, fixture, projectionHash, contractVersion}
        API-->>FE: fullDsl + fixture
        FE->>RT: render(response=dsl)（不传 toolProvider → 静态）
        Note over RT: Query 不执行，渲染 defaults<br/>字段写错此处即空白可见(S9)
        RT-->>U: 草稿预览（静态）
    end

    U->>FE: 点击"收藏/固化"
    FE->>API: POST /dsl/publish
    API->>VL: S8 复检 validateLang(fullDsl)
    API->>DB: 校验通过 + projectionHash 一致 → 存 published（仅 DSL 文本）
    API-->>FE: 固化成功

    U->>FE: 之后某日打开收藏页
    FE->>API: GET /published/{id}
    API->>DB: 取 DSL + projectionHash
    API->>CT: 比对当前契约哈希
    alt 哈希不一致
        API-->>FE: 契约漂移告警：需重新固化(S12)
    else 一致
        API-->>FE: dsl + initialState(状态快照)
        FE->>RT: render(response=dsl, toolProvider=adapters, initialState=snap)
        RT->>AD: callTool("list_tickets", {days:"7", status:"open"})
        AD->>RS: GET /api/v1/tickets?days=7&status=open (Bearer)
        RS-->>AD: 后端响应 {list:[{subject,created_at,...}], meta:{total}}
        AD-->>RT: 规范化 {rows:[{title,day,amount,status}], total}
        Note over RT: y→x 映射仅发生在适配器一处
        RT-->>U: 展示真实数据
        loop 每 30 秒（refreshInterval）
            RT->>AD: 重新执行 Query
            AD->>RS: GET /api/v1/tickets?...
            RS-->>AD: 最新响应（demo 后台数据随时间变化）
            AD-->>RT: 新数据
        end
    end
```

### 11.2 生成期约束链（局部放大）

```mermaid
flowchart TD
    A[LLM 原始输出] --> B{是否含 Query/Mutation 或 状态声明?}
    B -- 是 --> B1[剥离越权数据层并记录<br/>官方 tokenize/split 重组]
    B -- 否 --> C
    B1 --> C[S6 确定性修复<br/>别名表命中? 编辑距离<=2?]
    C -->|可修| D[改写并记录 autoFixed]
    C -->|不可修| E[记入 unresolved]
    D --> F[S5 静态校验器<br/>官方 parser API / 白名单]
    E --> F
    F -->|通过| G[S1 拼接数据层模板<br/>root 保持首行]
    F -->|不通过 且 round<2| H[S7 反思重试<br/>回灌 错误清单+白名单]
    H --> A
    F -->|不通过 且 round>=2| I[S8 阻断<br/>仅存错误记录，禁止固化]
    G --> J[存草稿 dsl+fixture+projectionHash]
    J --> K[S9 草稿静态渲染<br/>字段错误即刻可见]
    K --> L{用户点击固化?}
    L -- 是 --> M[S8 复检 + 哈希一致校验]
    M --> N[存 published 仅 DSL 文本]
```

### 11.3 刷新期状态联动时序

```mermaid
sequenceDiagram
    autonumber
    actor U as 用户
    participant RT as Renderer
    participant ST as 状态层($days)
    participant QM as QueryManager<br/>(缓存/去重/polling)
    participant AD as 适配器
    participant RS as REST 接口

    U->>RT: 在 Select 中选择"近30天"
    RT->>ST: 双向绑定写入 $days = "30"
    ST->>QM: deps 变化触发重评估（cacheKey 重建）
    QM->>QM: buildCacheKey("list_tickets",{days:"30"})
    alt 命中缓存（历史参数复访）
        QM-->>RT: 返回缓存快照（不发请求）
    else 未命中
        QM->>AD: callTool(args)
        AD->>RS: GET /api/v1/tickets?days=30
        RS-->>AD: 响应
        AD-->>QM: 规范化数据
        QM-->>RT: 更新 data → Table/Chart 重渲染
    end
    loop 每 refreshInterval 秒
        QM->>AD: 轮询 callTool(args)
        AD->>RS: GET 请求
        RS-->>AD: 最新数据
        AD-->>QM: 规范化结果
        QM-->>RT: 增量刷新
    end
    U->>RT: 点击"手动刷新"按钮
    RT->>QM: Action([@Run(data)]) → invalidate
    QM->>AD: 强制重新执行（无视缓存）
```

---

## 12. 运行时兜底与可观测

### 12.1 绑定失败上报（v1.1：真实机制重写）

OpenUI 不存在 `useBinding` hook；且**成员访问缺字段在运行时无任何信号**（obj 为 null → null、数组 pluck 缺字段 → null，`evaluator.ts:252-261`）。真实可行的检测抓手是三层：

```tsx
// ① parse 层：官方 onParseResult 的 meta.unresolved（未定义引用，含被静默降级的 field(...) 之类）
<Renderer
  response={published.dsl}
  library={openuiLibrary}
  toolProvider={adapters}
  onParseResult={(result) => {
    if (!result || result.meta.unresolved.length === 0) return;
    report({ type: "unresolved_refs", names: result.meta.unresolved, dslId, contractVersion });
  }}
  onError={(errors) => {
    // ② 结构化错误（LLM 友好，含 hint）：parser 校验 + 运行时 + 查询失败（tool-not-found 等）
    if (errors.length) report({ type: "openui_errors", errors, dslId, contractVersion });
  }}
/>
```

```ts
// ③ 字段白名单层：官方 dataSources() 给出每个组件每个 prop 的原始表达式文本（expr: "data.rows.title"），
//    与白名单比对即批量发现非法路径（lang-core 导出 data-sources.ts:50；react-lang useDataSources 包装）
import { dataSources } from "@openuidev/lang-core";

export function checkBinding(result: ParseResult, r: Rules): string[] {
  const errs: string[] = [];
  for (const name of result.meta.unresolved) errs.push(`未定义引用: ${name}`);
  const src = dataSources(result);           // null 当 result 非 parser 产出
  for (const [id, comp] of Object.entries(src?.components ?? {})) {
    for (const [prop, p] of Object.entries(comp.props)) {
      for (const path of extractMemberPaths(p.expr)) {   // §8.1 的 AST 提取复用
        if (path.startsWith(`${r.varName}.`) && !r.paths.has(path))
          errs.push(`非法字段路径 ${path}（${id}.${prop}）`);
      }
    }
  }
  return errs;   // 上报 binding_miss：回灌 aliases 与 toolExamples，一次通过率持续上升
}
```

这批失败样本是最有价值的 few-shot 与别名表素材：**回灌进契约 `aliases` 与 additionalRules/toolExamples，一次通过率会持续上升。**

### 12.2 CI 双用例

```ts
test("DSL 绑定路径都能在 fixture 上解析", () => {
  const { fixture } = compileContract(contract);
  for (const p of extractMemberPaths(readDsl("published"))) {
    expect(getByPath(fixture, p)).toBeDefined();      // 路径写错在此即红
  }
});

test("真实接口响应符合 backendSchema", async () => {
  const res = await fetch("/api/v1/tickets?days=7&status=open");
  expect(validateSchema(await res.json(), contract.backendSchema)).toBe(true);
});
```

第二条是**契约漂移的主动探测**：CI 每日跑，后端改字段在 CI 就报警，而不是等用户打开收藏页看到空白。

### 12.3 度量指标

| 指标 | 定义 | 健康线 | 不达标说明什么 |
|---|---|---|---|
| 一次通过率 | `round==0` 即通过的比例 | >= 90% | prompt 与字段命名有问题（字段名太近、示例不足），**不是校验器的问题** |
| 自动修复率 | S6 命中并改写的比例 | 观察趋势 | 高则说明别名表有效；某变体高频出现应补进 `aliases` |
| 阻断率 | S8 拦截比例 | <= 3% | 高则需扩充契约字段或改进提示词 |
| binding_miss 率 | 运行时上报（unresolved/非法路径）/ 渲染次数 | 接近 0 | 有值说明有漏网路径或契约漂移 |

---

## 13. 落地清单

| # | 事项 | 对应强度 |
|---|---|---|
| 1 | 契约拆 `backendSchema` / `projection` / `modelView` / `aliases` 四块 | S0 |
| 2 | 后端字段名**绝不进入提示词**，只投喂 `modelView`（经 ToolSpec/additionalRules） | S4 |
| 3 | 提示词素材（ToolSpec/规则/示例）、适配器、fixture、校验规则**全部由契约代码生成**，禁止手写第二份 | S0 |
| 4 | 数据层（`$声明` + `Query`）**模板注入**，模型只写组件树；与官方 Data Workflow 教学的冲突由 additionalRules 覆盖 + 校验器兜底 | S1 |
| 5 | 能上约束解码 / enum 就别只依赖提示词白名单 | S3 |
| 6 | 有渲染前处理能力时引入 `field("x")` token 协议（**parse 前**词法感知文本展开） | S2 |
| 7 | 校验后先确定性修复，修不了才反思重试（上限 2 次）；草稿修订轮用官方 editMode + mergeStatements | S5/S6/S7 |
| 8 | 固化设双闸门：校验通过 + `projectionHash` 一致 | S8 |
| 9 | 草稿静态渲染（方案 A：defaults；方案 B：fixture 作 stub provider），兼作早期错误暴露 | S9 |
| 10 | 草稿不传 `toolProvider`（静态）；固化传 `toolProvider` + `initialState`（动态轮询 + 状态回放） | 生命周期 |
| 11 | 只持久化 DSL 文本 + 状态快照（对齐官方 buildMessage/parseMessage 协议），绝不持久化渲染 HTML | 生命周期 |
| 12 | CI 跑双用例（路径可解析 + 真实响应过 schema） | S11 |
| 13 | 运行时 unresolved/非法路径上报并回灌别名表 | S10 |
| 14 | 埋四个指标，按一次通过率反推 prompt 质量 | S12/度量 |

---

## 14. 落地映射（v1.1 新增）

文档概念 → 实际包/文件。契约模块为 **openui 源码内新增**（后续任务实现），demo 前后台对齐该模块。

### 14.1 契约模块（packages/lang-core/src/contract/）

| 文档概念 | 落地处 |
|---|---|
| 契约类型 `Contract` / `Rules` 与契约 JSON Schema（§4.3） | `packages/lang-core/src/contract/schema.ts` |
| `compileContract`（§5：ToolSpec 素材/适配器/fixture/规则/数据层） | `packages/lang-core/src/contract/compile.ts` |
| `toolSpecOf` / `contractRules` / `contractPromptOptions` / `buildContractSystemPrompt`（§6.2） | `packages/lang-core/src/contract/prompt.ts` |
| `validateLang` / `memberPath` / `extractMemberPaths`（§8.1，基于官方 tokenize/split/parseExpression/walkAST） | `packages/lang-core/src/contract/validate.ts` |
| `repair` / `editDistance`（§8.2） | `packages/lang-core/src/contract/repair.ts` |
| `stripDataLayer`（§9.1，官方 API 重组） | `packages/lang-core/src/contract/dsl.ts` |
| `checkBinding`（§12.1，官方 dataSources） | `packages/lang-core/src/contract/validate.ts`（复用） |
| 导出面 | `packages/lang-core/src/contract/index.ts` + `packages/lang-core/src/index.ts` 追加 re-export |

实现约束：仅依赖 lang-core 既有公开导出（parser/runtime API、`generateSystemPrompt`、`ToolSpec` 类型），不改动 OpenUI 既有文件（除 index.ts 追加导出）；不引入新的运行时依赖。

### 14.2 demo/frontend（前台）

| 文档概念 | 落地处 |
|---|---|
| 前台应用 | `demo/frontend/`（Next.js；workspace `link:` 依赖源码版 `@openuidev/lang-core` / `@openuidev/react-lang` / `@openuidev/react-ui`，验证源码内契约模块的真实可用性） |
| 左对话 + 右画布 | react-ui `AgentInterface`（`packages/react-ui/src/components/AgentInterface/`）：桌面端 `ThreadContainer` 内 chat-panel + `ResizableSeparator` + `detailed-view-panel`（`Thread.tsx:98-138`）。**左聊天面板为固定 420px**（`useDetailedViewResize.ts:29-31`，可拖 420px~容器 80%；1280px 视口下 ≈ 1/3，满足"左约 1/3"）；无 CSS 变量，精确比例需打开后经 ref 改 inline width 或用 slot 自绘 |
| 组件库 | `@openuidev/react-ui` 的 `openuiLibrary`（`genui-lib/openuiLibrary.tsx:281`；root=Stack，列式 `Table([Col(label,data,type?)])`，`Select(name,items,placeholder,rules,value)`，图表 BarChart/LineChart/PieChart+Series/Slice） |
| 草稿（对话内） | AgentInterface `componentLibrary={openuiLibrary}`，默认 GenUI 渲染不传 `toolProvider` → 静态（§10.2 方案 A） |
| 收藏页（固化态） | 独立 `<Renderer response={dsl} library toolProvider={adapters} initialState={snap}/>`（§10.4）；持久化对齐官方"DSL 文本 + 状态快照" |
| LLM/流式 | `fetchLLM` + 官方 stream adapters（或直连 demo/backend 的自定义 endpoint） |
| 线程/草稿存储 | demo 期 localStorage/内存起步；接后端时对齐 `restStorage({baseUrl})` 约定（`/get /create /get/:id /update/:id /delete/:id`，`adapters/restStorage.ts:33-89`） |
| 收藏资产管理（可选进阶） | react-headless artifact 体系：`artifactRenderers`（parser/preview/actual，`artifactRendererTypes.ts:62-119`）+ `ArtifactStorage.pin/unpin`（`adapters/types.ts:118-151`）——"pin"即"收藏"，固化资产=artifact（content 存 DSL 文本） |

### 14.3 demo/backend（后台：时变工单 REST）

固定接口规格（即 §4.2 契约的 `rest` + `backendSchema`）：

- `GET /api/v1/tickets?days={7|30}&status={open|closed}`（Bearer 鉴权，demo 可免）
- 响应 200：`{ "list": [ { "id": "...", "subject": "...", "created_at": "ISO-8601", "amount": number, "status": "open"|"closed" } ], "meta": { "total": number } }`
- **时变性**：后台数据随时间变化（每次调用对工单集合微扰/新增/关闭），使收藏页 30 秒轮询的刷新肉眼可见
- 落地处：`demo/backend/`（已交付 t3：零依赖 Node `node:http` 服务，仅工单 REST，保持纯"业务系统"角色，不再加端点）
- **宿主服务端点归前台**：`POST /api/chat`（组装 §6.2 系统提示词 + §9 反思闭环）、`POST /api/publish`（固化闸门）、收藏列表与草稿存储，全部由 **demo/frontend 的 Next.js API routes** 承担——宿主即前台应用的服务端，demo 保持"前台（宿主）+ 后台（业务系统）"两进程拓扑（与 §11.1 中 FE/宿主服务/业务后端的分工一致）

---

## 15. 风险与未决项

| 风险 | 影响 | 缓解 |
|---|---|---|
| S1 数据层禁令与官方 Data Workflow 教学的张力（官方教模型自写 Query） | 模型偶尔输出 Query 语句 | additionalRules 末位追加 + stripDataLayer 确定性剥离 + S5 记录；实测冲突率高则弃 S1（白名单机制不变） |
| 多契约共存时的变量名冲突 | 同页多数据源时相互覆盖 | 由编译器生成唯一化变量名（`dataTickets` / `dataOrders`），并把冲突检查纳入校验器 |
| 轮询对后端的压力 | 收藏页并发打开时 QPS 放大 | 轮询间隔按契约分级；接入缓存与 `If-None-Match`；收藏页不可见时暂停轮询（`dispose` 已清理 timer） |
| 大模型输出多语言字段名（中英混杂） | 白名单不命中 | 别名表覆盖中文拼音变体；或在展开层做归一化 |
| 后端字段演进 | 历史 DSL 静默空白 | `projectionHash` 漂移告警 + 别名表迁移 + CI 主动探测 |
| 三套组件库签名并存（react-ui openuiLibrary / intelligent-ui / benchmarks system-prompt） | 组件名/签名混淆、示例抄错 | demo 固定 react-ui `openuiLibrary`，提示词组件段由 `library.toSpec()` 生成而非手写（§6.2） |

---

## 16. 术语速查

| 术语 | 含义 |
|---|---|
| DSL / Lang | OpenUI Lang，生成式 UI 的声明式文本，形状统一为 `identifier = Expression` |
| State ref | `$name` 形式，响应式状态，支持双向绑定（Select/Input 的 value 槽）与依赖重查 |
| Query | `Query(tool, args, defaults, refreshInterval?)`，加载即执行的声明式取数；无 toolProvider 时仅呈现 defaults |
| Mutation | `Mutation(tool, args)`，仅由 `@Run` 触发的写操作 |
| toolProvider | 宿主注入的工具执行器（异步函数表或 MCP 客户端），是 DSL 与真实后端的唯一接缝；MCP 形态做信封解包（structuredContent 优先） |
| projection | 契约中"后端字段 y → DSL 字段 x"的映射定义，版本指纹的计算对象 |
| 静态渲染 | 不传 `toolProvider`，渲染 Query defaults（或 fixture 充当工具实现），无网络副作用 |
| 固化 | 草稿通过校验闸门后持久化为可长期访问资产的动作（只存 DSL 文本 + 状态快照） |
| 约束解码 | 在采样阶段用语法/枚举约束输出，使非法值物理不可生成 |
| mergeStatements | 官方补丁合并：patch 语句按名覆盖、`name = null` 删除、不可达 GC——草稿修订的官方机制 |

---

## 附录 A：最小可运行参考实现骨架

```
openui/                                  # monorepo 根
├─ packages/lang-core/src/contract/      # 契约模块（源码内新增，§14.1）
│  ├─ schema.ts                          # 契约类型 + 契约 JSON Schema
│  ├─ compile.ts                         # compileContract（P/A/F/R/D 派生）
│  ├─ prompt.ts                          # toolSpecOf/contractRules/buildContractSystemPrompt
│  ├─ validate.ts                        # validateLang/checkBinding（官方 parser API + dataSources）
│  ├─ repair.ts                          # 别名表 + 编辑距离
│  ├─ dsl.ts                             # stripDataLayer（官方 API 重组）
│  └─ index.ts                           # 导出面
├─ contracts/
│  └─ tickets.contract.json              # 单一事实源（demo 固定规格，§4.2）
├─ demo/
│  ├─ frontend/                          # 前台（§14.2：AgentInterface + openuiLibrary，link 源码）
│  │  ├─ src/lib/adapters.ts             # 由契约生成的 y→x 适配器
│  │  ├─ src/app/                        # 草稿对话页 + 收藏页（Renderer + toolProvider）
│  │  ├─ src/app/api/chat/route.ts       # POST /api/chat（宿主服务：§6.2 系统提示词 + §9 反思闭环）
│  │  ├─ src/app/api/publish/route.ts   # POST /api/publish（固化闸门 + 收藏存储）
│  │  └─ …
│  └─ backend/                           # 后台（§14.3：纯业务系统，仅时变工单 REST，t3 已交付）
│     ├─ server.mjs                      # GET /api/v1/tickets?days=&status=（时变数据）
│     └─ test.mjs                        # 自测（node demo/backend/test.mjs，106 项断言）
└─ tests/
   ├─ dsl-paths.spec.ts                   # 路径可解析（fixture）
   └─ backend-schema.spec.ts             # 真实响应过 schema
```

## 附录 B：一句话回答三个原始疑问

1. **首次生成的 DSL 是否已含 `data.x`？** 是，从第一次生成就写在组件里；变的是"数据从哪来"（defaults/stub/真实接口），不是"绑定写没写"。
2. **`x` 与接口 `y` 如何对应？** 只对应在一处：适配器返回值的 `title: t.subject`。后端改名只改这里，DSL 不动。
3. **如何保证 AI 生成的是 `x`？** 不靠提示词保证——靠"契约派生 + 官方管线投喂（generateSystemPrompt + ToolSpec/additionalRules/toolExamples）+ 数据层模板注入（模型不写路径）+ 约束解码 + 官方 parser API 校验修复阻断"。提示词只负责把错误率压低，**正确性由代码和固化闸门保证**。
