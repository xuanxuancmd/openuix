/**
 * POST /api/debug/prompt —— LUI「Prompt」调试端点：返回"下一次 /api/chat 调用
 * 将发送给 LLM 的完整提示词"（system prompt + 实际消息数组）。
 *
 * 输入与 /api/chat 同形：{ messages, scenario }（AG-UI 消息数组 + 契约场景 id，
 * scenario 由前端注入）。输出：
 *
 *   { systemPrompt, llmMessages: [{ role, content }, ...] }
 *
 * 其中 llmMessages 复刻 chat-pipeline.ts 的 generateWithRepair **首轮**组装：
 * [system, ...history, 本轮 user]（后续反思轮按需追加，不在预演范围）。
 * 复用 discoverScenarios（契约自动发现，每请求实时扫描）+ buildSystemPrompt
 * （官方 generateSystemPrompt 管线 + 契约投喂，零平行提示词），与 /api/chat
 * 完全同一套组装代码 —— 调试看到的即真实发送的。
 *
 * 只读预演：不调用 LLM、不产生 SSE、不落任何状态。未知场景 400（与
 * /api/chat 同错误语义：缺省回落内置工单场景，未发现契约返回 400 空场景）。
 *
 * 注意：本文件的 extractConversation 是 src/app/api/chat/route.ts 同名函数的
 * **行为快照复制**（route.ts 正被并行任务修改，两者不可互相 import；语义
 * 漂移时以 route.ts 原版为准同步本快照）。
 */
import { NextResponse } from "next/server";
import { type ScenarioBundle } from "@/lib/contract";
import { discoverScenarios } from "@/lib/contract-registry";
import { buildSystemPrompt } from "@/lib/system-prompt";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * AG-UI 消息 → 本轮 userPrompt + 前置对话历史（仅 user/assistant 文本）。
 * 行为快照复制自 src/app/api/chat/route.ts 的 extractConversation（勿互相
 * import，见文件头注释）；两者逐行等价。
 */
function extractConversation(
  messages: unknown,
): { userPrompt: string; history: Array<{ role: "user" | "assistant"; content: string }> } {
  const list = Array.isArray(messages) ? messages : [];
  const turn: Array<{ role: "user" | "assistant"; content: string }> = [];
  for (const m of list) {
    const msg = m as { role?: unknown; content?: unknown };
    if ((msg.role === "user" || msg.role === "assistant") && typeof msg.content === "string") {
      // 与 route.ts 同步（行为快照）：含 ]]>openui: 协议标记的 assistant 消息是
      // 流式过程消息（思考流 / 程序原始输出），不进入 LLM 历史 —— 预演的
      // llmMessages 与真实调用保持同一形状。
      if (msg.role === "assistant" && msg.content.includes("]]>openui:")) continue;
      turn.push({ role: msg.role, content: msg.content });
    }
  }
  const lastUser = [...turn].reverse().find((m) => m.role === "user");
  const history = lastUser ? turn.slice(0, turn.lastIndexOf(lastUser)) : [];
  return { userPrompt: lastUser?.content ?? "", history };
}

export async function POST(req: Request): Promise<Response> {
  const body = (await req.json().catch(() => ({}))) as { messages?: unknown; scenario?: unknown };
  const { userPrompt, history } = extractConversation(body.messages);

  // 契约自动发现 + 场景校验：与 /api/chat 同一分支结构（缺省回落内置工单
  // 场景；未知场景 400 不静默回落）。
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

  const systemPrompt = buildSystemPrompt(bundle);
  return NextResponse.json({
    systemPrompt,
    // generateWithRepair 首轮组装形状：[system, ...history, 本轮 user]
    llmMessages: [{ role: "system", content: systemPrompt }, ...history, { role: "user", content: userPrompt }],
  });
}
