/**
 * POST /api/chat —— 宿主生成编排（设计文档 v1.1 §9.1 + §14.3）。
 *
 * 输入：AG-UI 形状 { messages, scenario }（fetchLLM identityMessageFormat 原样转发
 *       消息数组；scenario 由宿主前端注入 —— 契约文件名如 "tickets"/"revenue"/
 *       "inventory"，缺省回落内置工单场景）。
 * 输出：AG-UI SSE 事件流（agUIAdapter 按行解析）：
 *   - 分段 1（markdown 文本）：契约管线报告（剥离/修复/校验/重试）；
 *   - 分段 2：fullDsl（组件树 + 注入的契约数据层模板）→ 对话内 GenUI 静态渲染（§10.2 方案 A）。
 *
 * 场景切换零平行管线：scenario 参数按**发现列表**校验（每请求实时扫描
 * contracts/*.contract.json —— 人工补充的模拟数据场景免重启可用）；命中后
 * compileContract 产物 + 官方 generateSystemPrompt 组装对应系统提示词，
 * 生成闭环（stripDataLayer → repair → validateLang → 反思重试）与 MOCK 生成器
 * 为同一条代码路径。未知场景 400（不静默回落）。
 *
 * LLM 接入：
 *   - OPENAI_API_KEY（可选 OPENAI_BASE_URL/OPENAI_MODEL/OPENAI_TIMEOUT_MS）→ 真实 OpenAI 兼容接口；
 *   - 否则（或 MOCK_LLM=1 强制）→ 确定性 MOCK 生成：零依赖、无 Key 可运行。
 */
import { NextResponse } from "next/server";
import { generateWithRepair, type GenerateResult, type LlmCall } from "@/lib/chat-pipeline";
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

/** OpenAI 兼容 /chat/completions 调用器（非流式取全文；生成闭环在完整输出上运行）。 */
function openAICall(): LlmCall {
  const base = (process.env.OPENAI_BASE_URL ?? "https://api.openai.com/v1").replace(/\/+$/, "");
  const model = process.env.OPENAI_MODEL ?? "gpt-4o-mini";
  const timeoutMs = Number(process.env.OPENAI_TIMEOUT_MS ?? 60_000) || 60_000;
  const apiKey = process.env.OPENAI_API_KEY;
  return async (messages) => {
    const res = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ model, messages, temperature: 0, stream: false }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const data = (await res.json().catch(() => null)) as
      | { choices?: Array<{ message?: { content?: unknown } }>; error?: { message?: string } }
      | null;
    if (!res.ok) {
      throw new Error(
        `OpenAI 兼容接口 HTTP ${res.status}: ${data?.error?.message ?? res.statusText}`,
      );
    }
    const content = data?.choices?.[0]?.message?.content;
    if (typeof content !== "string" || content.length === 0) {
      throw new Error("OpenAI 兼容接口未返回文本内容");
    }
    return content;
  };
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
  const body = (await req.json().catch(() => ({}))) as { messages?: unknown; scenario?: unknown };
  const { userPrompt, history } = extractConversation(body.messages);
  const { mode, note } = resolveMode();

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

  return agUiStreamResponse(async (emit) => {
    const result = await generateWithRepair({
      systemPrompt: buildSystemPrompt(bundle),
      userPrompt,
      history,
      rules: compiled.rules,
      dataLayer: compiled.dataLayer,
      mode,
      // MOCK 恒定响应原始 userPrompt：反思轮返回同一输出（确定性），
      // 若模板本身非法则重试耗尽后如实阻断 —— 与 §9.1 语义一致。
      // 内置两场景走手写模板（含修复演示）；通用场景走 generateGenericDashboard。
      call: mode === "mock" ? async () => mockLLMGenerate(userPrompt, bundle) : openAICall(),
    });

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
