/**
 * POST /api/chat —— 宿主生成编排（设计文档 v1.1 §9.1 + §14.3）。
 *
 * 输入：AG-UI 形状 { messages, scenario, debug? }（fetchLLM identityMessageFormat 原样转发
 *       消息数组；scenario 由宿主前端注入 —— 契约文件名如 "tickets"/"revenue"/
 *       "inventory"，缺省回落内置工单场景；debug = { prompt, dsl } 两个布尔，
 *       由 DebugInspector 的「Prompt」「DSL」chip 经 lib/debug-flags.ts 注入，
 *       缺省全关 —— 关闭时 SSE 事件序列与未传该字段完全一致，e2e 依赖此形状）。
 * 输出：AG-UI SSE 事件流（agUIAdapter 按行解析）：
 *   - 调试消息（body.debug 门控，本轮新增，对话内实时穿插）：
 *     · prompt-debug(-N)：真实模式在 streamingCall 包装器内、调 openAICall 之前
 *       发出（请求发出的瞬间）—— 内容为该轮**真实**将发送的 messages 参数
 *       原文（反思轮含追加的错误反馈）；MOCK 模式 call 忽略 messages（恒定
 *       响应 userPrompt），故在调 generateWithRepair 之前按 chat-pipeline 首轮
 *       的组装方式发一次同形快照；
 *     · dsl-debug：generateWithRepair 返回且产出终稿时、摘要行之前发出 ——
 *       markdown 代码围栏包裹的 fullDsl（MOCK 与真实同点位）；
 *   - 分段 1（markdown 文本）：契约管线报告（剥离/修复/校验/重试）；
 *   - 分段 2：fullDsl（组件树 + 注入的契约数据层模板）→ 对话内 GenUI 静态渲染（§10.2 方案 A）。
 *
 * 调试消息的工程约束（见下方 PROMPT_DEBUG_TITLE / DSL_DEBUG_TITLE 附近注释）：
 *   - 正文带 `]]>openui:content` 标记 → 自动不进后续 LLM 历史（extractConversation
 *     既有过滤，无需新增）；
 *   - 正文**逐行加 `│ ` 前缀**（首行标题除外）→ Thread 的 hasLangSyntax 与画布的
 *     extractLatestDsl 都用 `(^|\n)\s*root\s*=/` 判"像 Lang"：契约提示词的 few-shot
 *     示例与 dsl-debug 围栏里的 fullDsl 都含行首 `root =`，不加前缀会把调试消息
 *     误判为程序正文 —— 生成期间它会短暂成为线程最后一条消息，被当成 GenUI
 *     答案槽内容去解析（渲染出示例碎片/闪烁）。加非空白前缀后两类判定都不命中，
 *     调试消息永远只是时间线文本步骤；
 *   - latest-dsl.ts 另按首行标题前缀跳过（双保险，防有人去掉前缀后画布被污染）。
 *
 * 场景切换零平行管线：scenario 参数按**发现列表**校验（每请求实时扫描
 * contracts/*.contract.json —— 人工补充的模拟数据场景免重启可用）；命中后
 * compileContract 产物 + 官方 generateSystemPrompt 组装对应系统提示词，
 * 生成闭环（stripDataLayer → repair → validateLang → 反思重试）与 MOCK 生成器
 * 为同一条代码路径。未知场景 400（不静默回落）。
 *
 * LLM 接入：
 *   - OPENAI_API_KEY（可选 OPENAI_BASE_URL/OPENAI_MODEL/OPENAI_TIMEOUT_MS）→ 真实 OpenAI 兼容
 *     接口（stream:true 真流式：思考流（reasoning_content）与程序正文（content）都经
 *     TEXT_MESSAGE_CHUNK 边生成边透出 —— 首字节秒级到达；正文带 root= 后画布逐语句生长。
 *     过程消息以 OpenUI 协议标记分节，且不进入后续 LLM 历史；完整输出到位后再跑契约
 *     管线，最终段保持摘要行 + 报告 + 终稿）；
 *   - 否则（或 MOCK_LLM=1 强制）→ 确定性 MOCK 生成：零依赖、无 Key 可运行（不发思考/正文
 *     过程消息，但支持 prompt-debug / dsl-debug 调试消息，SSE 事件序列在开关全关时不变，
 *     e2e 断言依赖此形状）。
 */
import { NextResponse } from "next/server";
import { generateWithRepair, type GenerateResult, type LlmCall, type LlmMessages } from "@/lib/chat-pipeline";
import { contractSummary, type ScenarioBundle } from "@/lib/contract";
import { discoverScenarios } from "@/lib/contract-registry";
import { mockLLMGenerate } from "@/lib/mock-llm";
import { agUiStreamResponse, chunkText, type ChatEvent } from "@/lib/sse";
import { buildSystemPrompt } from "@/lib/system-prompt";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 生成模式解析：MOCK_LLM=1 强制 mock；否则有 OPENAI_API_KEY 走真实接口；默认 mock。 */
function resolveMode(): { mode: "mock" | "openai"; note: string } {
  if (process.env.MOCK_LLM === "1") {
    return { mode: "mock", note: "MOCK_LLM=1（强制确定性生成）" };
  }
  if (process.env.OPENAI_API_KEY) {
    return { mode: "openai", note: "OPENAI_API_KEY 已配置（真实 OpenAI 兼容接口）" };
  }
  return { mode: "mock", note: "未配置 OPENAI_API_KEY（MOCK 默认启用）" };
}

/**
 * OpenAI 兼容 /chat/completions 调用器（真流式透传）。
 *
 * stream:true —— fetch 逐行解析 SSE（`data: {...}`），思考型模型的两个流各自
 * 回调：`reasoning_content`（思考流，先到、量大）→ onReasoning；`content`（程序
 * 正文）→ onDelta。onDelta 同时累积全文，流结束 resolve 完整文本 —— 对调用方
 * 仍是 `(messages) => Promise<string>` 契约，生成闭环（stripDataLayer → repair →
 * validateLang）继续在完整输出上运行，chat-pipeline 零改动。实测网关（glm-5.3）
 * 首个思考 delta ~1s、思考相位可长达数分钟、正文相位 ~6s——流式后首字节秒级
 * 到达（原先非流式聚合要等全部生成完才发首字节，120s 超时内一个字节都看不到）。
 *
 * 超时语义：AbortSignal.timeout 是**单次调用（= 管线单轮）的总超时**——信号
 * 从 fetch 发出起计时，思考相位与流式读体阶段同样计入预算，超时则整轮 abort
 * （已透出的思考/正文留在界面上，随后 RUN_ERROR）。反思重试每轮是一次新的
 * fetch，各自重置。思考流不属于程序文本：只经 onReasoning 透出展示，绝不
 * 混入返回给生成闭环的全文。
 */
interface StreamCallbacks {
  /** content（程序正文）片段：累积进返回值。 */
  onDelta?: (delta: string) => void;
  /** reasoning_content（思考流）片段：不进返回值、不进管线。 */
  onReasoning?: (delta: string) => void;
}

async function openAICall(
  messages: LlmMessages,
  cb?: StreamCallbacks,
): Promise<string> {
  const base = (process.env.OPENAI_BASE_URL ?? "https://api.openai.com/v1").replace(/\/+$/, "");
  const model = process.env.OPENAI_MODEL ?? "gpt-4o-mini";
  const timeoutMs = Number(process.env.OPENAI_TIMEOUT_MS ?? 60_000) || 60_000;
  const apiKey = process.env.OPENAI_API_KEY;
  const res = await fetch(`${base}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({ model, messages, temperature: 0, stream: true }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as
      | { error?: { message?: string } }
      | null;
    throw new Error(
      `OpenAI 兼容接口 HTTP ${res.status}: ${data?.error?.message ?? res.statusText}`,
    );
  }
  if (!res.body) {
    throw new Error("OpenAI 兼容接口未返回流式响应体");
  }

  // 逐行解析 SSE：跨 chunk 断行用 buffer 缝合；只认 data: 行，[DONE]/空行跳过；
  // 半行 JSON（理论不该出现）静默跳过不致命。
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let full = "";
  const handleLine = (line: string) => {
    if (!line.startsWith("data:")) return;
    const payload = line.slice(5).trim();
    if (!payload || payload === "[DONE]") return;
    let json: {
      choices?: Array<{ delta?: { content?: unknown; reasoning_content?: unknown } }>;
    };
    try {
      json = JSON.parse(payload);
    } catch {
      return;
    }
    const delta = json.choices?.[0]?.delta;
    const content = delta?.content;
    if (typeof content === "string" && content.length > 0) {
      full += content;
      cb?.onDelta?.(content);
      return;
    }
    const reasoning = delta?.reasoning_content;
    if (typeof reasoning === "string" && reasoning.length > 0) {
      cb?.onReasoning?.(reasoning);
    }
  };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let nl: number;
    while ((nl = buffer.indexOf("\n")) >= 0) {
      handleLine(buffer.slice(0, nl).replace(/\r$/, ""));
      buffer = buffer.slice(nl + 1);
    }
  }
  // 尾部无换行的最后一行 + decoder 冲刷
  for (const line of (buffer + decoder.decode()).split("\n")) {
    handleLine(line.replace(/\r$/, ""));
  }
  if (full.length === 0) {
    throw new Error("OpenAI 兼容接口未返回文本内容");
  }
  return full;
}

/**
 * 思考流消息的 content 节（首行说明文字；正文全部落在 ]]>openui:context 节）。
 *
 * 消息全文 = `REASONING_HEADER\n]]>openui:context\n<思考流>`：parseMessage 的
 * content 节只剩这一行说明（永不含 root =），因此右侧画布的 extractLatestDsl
 * 与对话列的 hasLangSyntax 都不会把思考流误当程序；Thread 时间线把它当普通
 * 文本步骤展示，思考正文本身不渲染（协议 context 节仅承载 form state）。
 */
const REASONING_HEADER = "🧠 模型思考中（思考流仅作过程展示，不参与画布渲染）";

/**
 * 调试消息（prompt-debug / dsl-debug）的协议形状 —— 与过程消息同一套约束：
 * 正文带 `]]>openui:content` 标记（①extractConversation 过滤使其不进后续 LLM 历史；
 * ②parseMessage 剥掉标记后 content 节即展示正文）。首行标题同时是画布防污染的
 * 识别前缀：src/lib/latest-dsl.ts 的 extractLatestDsl 按"以 📋/📄 标题开头"跳过
 * 本类消息 —— 两处字符串必须同步修改（见该文件注释）。
 */
const PROMPT_DEBUG_TITLE = "📋 本轮发送给 LLM 的提示词（实时）";
const DSL_DEBUG_TITLE = "📄 本轮生成的 DSL（实时终稿）";

/**
 * 调试正文逐行前缀：非空白行前加 `│ `（引用块观感）。
 *
 * 为什么必须加：Thread 的 hasLangSyntax 与画布的 extractLatestDsl 都用
 * `(^|\n)\s*root\s*=/` 判"像 Lang"（前缀 `\s*` 吃掉任意空白，缩进防御无效）。
 * 契约系统提示词内嵌官方 few-shot 示例（实测 tickets 场景 6 处行首 `root =`），
 * dsl-debug 围栏内的 fullDsl 首语句同样是 `root = ...` —— 不加非空白前缀，生成
 * 期间调试消息短暂成为线程最后一条消息时会被 hasLangSyntax 当成 Lang 抢占
 * GenUI 答案槽（解析出示例碎片/闪烁），也会短暂夺走 extractLatestDsl 的倒序
 * 命中。`│` 非 \s，前缀后两个判定都不命中，调试消息永远只是时间线文本步骤。
 */
const DEBUG_GUTTER = "│ ";

/** hasLangSyntax 的另一个判据是子串 ` ```openui-lang `（不限行首）：用户消息里
 * 可能粘贴这种围栏，插入零宽 WORD JOINER（U+2060）打断子串，展示不受影响、
 * 判定不误命中。 */
const FENCE_NEEDLE = "```openui-lang";
const FENCE_GUARD = "```openui\u2060-lang";

/** 调试正文逐行加引用前缀（空白行保持空白，分节之间不画竖线）。 */
function gutterLines(text: string): string {
  return text
    .split("\n")
    .map((line) => (line.trim() === "" ? "" : DEBUG_GUTTER + line))
    .join("\n");
}

/**
 * prompt-debug 消息正文：标题 + 按 role 分节逐条展示该轮将发送的 messages
 * （等宽友好的纯文本；system 节即可看完整契约提示词）。
 */
function promptDebugContent(messages: LlmMessages): string {
  const sections = messages.map((m) => {
    const header = `=== ${m.role}（${m.content.length} 字符） ===`;
    const body = gutterLines(m.content);
    return body ? `${header}\n${body}` : header;
  });
  return `${PROMPT_DEBUG_TITLE}\n\n${sections.join("\n\n")}`;
}

/** dsl-debug 消息正文：标题 + markdown 代码围栏包裹的终稿 DSL（```openui 开头）。 */
function dslDebugContent(fullDsl: string): string {
  return `${DSL_DEBUG_TITLE}\n\n\`\`\`openui\n${gutterLines(fullDsl)}\n\`\`\``;
}

/**
 * 调试消息一次性整发（START + 单个 CHUNK 全文 + END，无需逐字观感——
 * 内容本就是"已经发生的事实"：请求已发出 / 终稿已产出，逐字流式反而误导）。
 */
function emitDebugMessage(
  emit: (event: ChatEvent) => void,
  messageId: string,
  content: string,
): void {
  const text = content.replaceAll(FENCE_NEEDLE, FENCE_GUARD);
  emit({ type: "TEXT_MESSAGE_START", messageId, role: "assistant" });
  emit({ type: "TEXT_MESSAGE_CHUNK", messageId, delta: `]]>openui:content\n${text}` });
  emit({ type: "TEXT_MESSAGE_END", messageId });
}

/** AG-UI 消息 → 本轮 userPrompt + 前置对话历史（仅 user/assistant 文本）。 */
function extractConversation(
  messages: unknown,
): { userPrompt: string; history: Array<{ role: "user" | "assistant"; content: string }> } {
  const list = Array.isArray(messages) ? messages : [];
  const turn: Array<{ role: "user" | "assistant"; content: string }> = [];
  for (const m of list) {
    const msg = m as { role?: unknown; content?: unknown };
    if ((msg.role === "user" || msg.role === "assistant") && typeof msg.content === "string") {
      // 含 ]]>openui: 协议标记的 assistant 消息是流式过程消息（思考流 /
      // 程序原始输出 / prompt-debug·dsl-debug 调试消息），不进入 LLM 历史 ——
      // 每轮的正式产物是 generated-dsl 终稿分段（无标记），历史形状与改造前
      // 一致，思考流与调试内容不会被回灌给模型。
      if (msg.role === "assistant" && msg.content.includes("]]>openui:")) continue;
      turn.push({ role: msg.role, content: msg.content });
    }
  }
  const lastUser = [...turn].reverse().find((m) => m.role === "user");
  const history = lastUser ? turn.slice(0, turn.lastIndexOf(lastUser)) : [];
  return { userPrompt: lastUser?.content ?? "", history };
}

/** 契约管线报告（contract_pipeline 工具结果里的完整说明；按场景取契约指纹）。 */
function reportText(result: GenerateResult, bundle: ScenarioBundle): string {
  const s = contractSummary(bundle);
  const r = result.report;
  const lines = [
    `🔧 契约管线报告 · ${r.mode === "mock" ? "MOCK_LLM 确定性生成" : "真实 LLM 生成"}`,
    `- 越权数据层剥离：${r.stripped.length} 条${r.stripped.length ? `（${r.stripped.map((x) => x.split(" ")[0]).join("、")}）` : ""} —— 数据层由契约模板注入`,
    `- autoFixed 确定性修复：${r.autoFixed.length} 处${r.autoFixed.length ? `（${r.autoFixed.join("；")}）` : ""}`,
    `- 无法识别字段：${r.unresolved.length ? r.unresolved.join("、") : "无"}`,
    `- validateLang：${result.ok ? `通过（0 错误，共 ${r.rounds} 轮生成）` : `未通过（${r.validationErrors.length} 错误，已反思重试 ${r.rounds - 1} 次后阻断）`}`,
    `- 固化指纹：contractVersion ${s.contractVersion} · projectionHash ${s.projectionHash} · refreshInterval ${s.refreshInterval}s · tool ${s.tool}`,
  ];
  if (!result.ok) {
    lines.push("", "⛔ 生成被阻断（S8），未产出可渲染 DSL：", ...r.validationErrors.map((e) => `- ${e}`));
  }
  return lines.join("\n");
}

/** 契约管线摘要（时间线文本行，常驻可见的一行说明）。 */
function summaryLine(result: GenerateResult): string {
  const r = result.report;
  if (result.ok) {
    return [
      `✅ 契约管线：剥离 ${r.stripped.length} 条越权数据层`,
      `autoFixed 修复 ${r.autoFixed.length} 处${r.autoFixed.length ? `（${r.autoFixed.join("；")}）` : ""}`,
      `校验通过（${r.rounds} 轮）`,
    ].join(" · ");
  }
  return `⛔ 契约校验未通过：已反思重试 ${r.rounds - 1} 次后阻断（S8），详见 contract_pipeline 报告`;
}

/** 以小片段流式发出一段文本（观感用延迟，内容确定性）。 */
async function streamSegment(
  emit: (event: ChatEvent) => void,
  messageId: string,
  text: string,
  delayMs: number,
): Promise<void> {
  emit({ type: "TEXT_MESSAGE_START", messageId, role: "assistant" });
  for (const chunk of chunkText(text)) {
    if (!chunk) continue;
    emit({ type: "TEXT_MESSAGE_CHUNK", messageId, delta: chunk });
    if (delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));
  }
  emit({ type: "TEXT_MESSAGE_END", messageId });
}

export async function POST(req: Request): Promise<Response> {
  const body = (await req.json().catch(() => ({}))) as {
    messages?: unknown;
    scenario?: unknown;
    debug?: unknown;
  };
  const { userPrompt, history } = extractConversation(body.messages);
  const { mode, note } = resolveMode();

  // LUI 调试开关（body.debug，缺省全关）：仅门控 prompt-debug / dsl-debug 两类
  // 对话内调试消息的发出，不影响任何生成语义 —— 开关全关时事件序列与
  // 未传该字段时逐事件一致（e2e 断言的就是这条默认路径）。
  const debugRaw =
    body.debug && typeof body.debug === "object" ? (body.debug as { prompt?: unknown; dsl?: unknown }) : {};
  const debug = { prompt: debugRaw.prompt === true, dsl: debugRaw.dsl === true };

  // 契约自动发现：每请求实时扫描 contracts/*.contract.json（mtime 缓存复用编译产物）。
  // scenario 参数按发现列表校验：缺省回落内置工单场景；未知场景 400（不静默回落）。
  const scenarios = await discoverScenarios();
  const scenarioParam = typeof body.scenario === "string" && body.scenario !== "" ? body.scenario : null;
  let bundle: ScenarioBundle | null = null;
  if (scenarioParam === null) {
    bundle = scenarios.find((s) => s.id === "tickets") ?? scenarios[0] ?? null;
  } else {
    bundle = scenarios.find((s) => s.id === scenarioParam) ?? null;
  }
  if (!bundle) {
    return NextResponse.json(
      scenarioParam === null
        ? { error: "contracts/ 目录未发现任何有效契约场景" }
        : {
            error: `未知场景 ${scenarioParam}（可用场景：${
              scenarios.map((s) => s.id).join("、") || "无"
            }）`,
          },
      { status: 400 },
    );
  }
  const { contract, compiled } = bundle;
  // 系统提示词只组装一次（WeakMap 缓存），generateWithRepair 与 MOCK 的
  // prompt-debug 快照共用同一份（后者必须与 chat-pipeline 首轮组装一致）。
  const systemPrompt = buildSystemPrompt(bundle);

  return agUiStreamResponse(async (emit) => {
    // 真实模式：模型输出边生成边流出（思考流 + 程序正文），管线照旧在完整
    // 输出上跑；最终段（摘要行 / contract_pipeline 报告 / generated-dsl 终稿）
    // 保持原样。校验失败或超时 abort 时已流出的内容留在界面上是**接受的取舍**：
    // 用户能看到生成过程与反思重试的每一轮，RUN_ERROR 仍照发（END 兜底）。
    //
    // 每轮的消息序列（prompt-debug 开启时，本轮起每轮最前）：
    //   - prompt-debug(-N)：本轮真实发送的 messages 原文（请求发出的瞬间，
    //     先于一切过程消息 —— 用户消息后紧接着，不等思考相位）；
    //   - generating-reason(-N)：思考流，正文包进 ]]>openui:context 节（画布/
    //     答案槽都不会误当程序，Thread 时间线只展示 REASONING_HEADER 一行）；
    //   - generating-raw(-N)：程序正文，前缀 ]]>openui:content 标记（渲染语义
    //     与裸文本完全一致——parseMessage 的 content 节即程序本体；标记使
    //     下一轮 LLM 历史能可靠识别并剔除这类过程消息，只保留 generated-dsl
    //     终稿，与改造前的历史形状一致）。
    // 反思重试每轮用新 messageId（-2、-3…）：共用一个 id 会让同一条消息出现
    // 两份组件树（画布 extractLatestDsl 取"最新含 root= 的 assistant 消息"，
    // 历史含混；客户端 TEXT_MESSAGE_START 换 id 才开新分段）；分消息后轮次
    // 切换时画布自然切到正在增长的当前轮。MOCK 模式不发思考/正文过程消息
    // （SSE 事件序列不变，e2e 依赖的形状不受影响），但调试消息照发（见下）。
    let rawRound = 0;
    const streamingCall: LlmCall = async (messages) => {
      rawRound += 1;
      const suffix = rawRound === 1 ? "" : `-${rawRound}`;
      // 调试用：请求发出的瞬间展示该轮真实 messages（含反思轮追加的
      // assistant 原始输出 + 反思提示词）—— 在 openAICall 之前发出，
      // 保证它是该轮的第一条消息（用户消息后紧接着）。
      if (debug.prompt) {
        emitDebugMessage(emit, `prompt-debug${suffix}`, promptDebugContent(messages));
      }
      const reasonId = `generating-reason${suffix}`;
      const rawId = `generating-raw${suffix}`;
      let reasonOpen = false;
      let rawOpen = false;
      const endReason = () => {
        if (reasonOpen) {
          reasonOpen = false;
          emit({ type: "TEXT_MESSAGE_END", messageId: reasonId });
        }
      };
      const endRaw = () => {
        if (rawOpen) {
          rawOpen = false;
          emit({ type: "TEXT_MESSAGE_END", messageId: rawId });
        }
      };
      try {
        const text = await openAICall(messages, {
          onReasoning: (delta) => {
            if (rawOpen) return; // 正文已开始：迟到的思考流直接丢弃
            if (!reasonOpen) {
              reasonOpen = true;
              emit({ type: "TEXT_MESSAGE_START", messageId: reasonId, role: "assistant" });
              emit({
                type: "TEXT_MESSAGE_CHUNK",
                messageId: reasonId,
                delta: `${REASONING_HEADER}\n]]>openui:context\n`,
              });
            }
            emit({ type: "TEXT_MESSAGE_CHUNK", messageId: reasonId, delta });
          },
          onDelta: (delta) => {
            if (!rawOpen) {
              rawOpen = true;
              endReason();
              emit({ type: "TEXT_MESSAGE_START", messageId: rawId, role: "assistant" });
              emit({ type: "TEXT_MESSAGE_CHUNK", messageId: rawId, delta: "]]>openui:content\n" });
            }
            emit({ type: "TEXT_MESSAGE_CHUNK", messageId: rawId, delta });
          },
        });
        endRaw();
        endReason();
        return text;
      } catch (err) {
        // 超时/网络中断：已开的消息补 END 再上抛 —— 保证事件序列"每个 START
        // 必有 END"，RUN_ERROR 由 agUiStreamResponse 兜底发出。
        endRaw();
        endReason();
        throw err;
      }
    };

    // MOCK 模式的 prompt-debug：call 恒定响应 userPrompt（忽略 messages 参数），
    // 没有真实的发送瞬间可挂钩 —— 在调 generateWithRepair 之前按 chat-pipeline
    // 首轮的组装方式发一次同形快照（[system, ...history, 本轮 user]），只发一次
    // （反思轮 messages 组装对 MOCK 无意义：它根本不读）。
    if (mode === "mock" && debug.prompt) {
      emitDebugMessage(
        emit,
        "prompt-debug",
        promptDebugContent([
          { role: "system", content: systemPrompt },
          ...history,
          { role: "user", content: userPrompt },
        ]),
      );
    }

    const result = await generateWithRepair({
      systemPrompt,
      userPrompt,
      history,
      rules: compiled.rules,
      dataLayer: compiled.dataLayer,
      mode,
      // MOCK 恒定响应原始 userPrompt：反思轮返回同一输出（确定性），
      // 若模板本身非法则重试耗尽后如实阻断 —— 与 §9.1 语义一致。
      // 内置两场景走手写模板（含修复演示）；通用场景走 generateGenericDashboard。
      call: mode === "mock" ? async () => mockLLMGenerate(userPrompt, bundle) : streamingCall,
    });

    // 调试用：终稿产出后、摘要行之前展示（MOCK 与真实同点位）——生成失败被
    // 阻断（S8）时无终稿可展示，自然不发。
    if (debug.dsl && result.ok && result.fullDsl) {
      emitDebugMessage(emit, "dsl-debug", dslDebugContent(result.fullDsl));
    }

    // 分段 1（文本行）：autoFixed 摘要 —— 经自定义 ToolCallTimeline 常驻展示
    await streamSegment(emit, "pipeline-summary", summaryLine(result), 10);

    // contract_pipeline 工具调用：完整管线报告（时间线卡片可展开查看）
    emit({ type: "TOOL_CALL_START", toolCallId: "contract-pipeline", toolCallName: "contract_pipeline" });
    emit({ type: "TOOL_CALL_END", toolCallId: "contract-pipeline" });
    emit({
      type: "TOOL_CALL_RESULT",
      toolCallId: "contract-pipeline",
      content: reportText(result, bundle),
      ...(result.ok ? {} : { isError: true }),
    });

    if (result.ok && result.fullDsl) {
      // 分段 2（answer）：fullDsl → 对话内 GenUI 渲染（AgentInterface 默认不传 toolProvider，§10.2 方案 A）
      await streamSegment(emit, "generated-dsl", result.fullDsl, 10);
      emit({ type: "RUN_FINISHED" });
    } else {
      emit({
        type: "RUN_ERROR",
        message: `契约校验未通过，生成已阻断（${note}，场景 ${bundle.id}，工具 ${contract.tool}）。详见 contract_pipeline 报告。`,
      });
    }
  });
}
