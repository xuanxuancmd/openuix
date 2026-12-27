/**
 * AG-UI SSE 事件流构造（server 侧）。
 *
 * 客户端 fetchLLM + agUIAdapter 按行读取 `data: {json}`；
 * processStreamedMessage 消费这些事件：
 *   - TEXT_MESSAGE_START(messageId)：body 已积累后换新 messageId → 新 assistant 分段；
 *   - TEXT_MESSAGE_CHUNK(delta)：追加当前分段文本；
 *   - RUN_ERROR(message)：抛错，Thread 界面显示 Callout（阻断路径）。
 */

export type ChatEvent =
  | { type: "TEXT_MESSAGE_START"; messageId: string; role: "assistant" }
  | { type: "TEXT_MESSAGE_CHUNK"; messageId: string; delta: string }
  | { type: "TEXT_MESSAGE_END"; messageId: string }
  | { type: "TOOL_CALL_START"; toolCallId: string; toolCallName: string }
  | { type: "TOOL_CALL_END"; toolCallId: string }
  | { type: "TOOL_CALL_RESULT"; toolCallId: string; content: string; isError?: boolean }
  | { type: "RUN_FINISHED" }
  | { type: "RUN_ERROR"; message: string };

export const sseLine = (event: ChatEvent): string => `data: ${JSON.stringify(event)}\n\n`;

/**
 * 把文本切成流式片段（输出确定性）。
 * 以"整行"为片段单位（超长行才截断）：流式解析器按语句增量解析，行对齐的
 * delta 保证每个中间状态都是完整语句行，避免半行语句触发必填参缺失的
 * 瞬态校验错误（官方 streaming parser 的 null/missing-required 报警）。
 */
export function chunkText(text: string, maxLen = 160): string[] {
  const lines = text.split("\n");
  const out: string[] = [];
  lines.forEach((line, idx) => {
    const suffix = idx < lines.length - 1 ? "\n" : "";
    if (line.length + suffix.length <= maxLen) {
      out.push(line + suffix);
      return;
    }
    for (let i = 0; i < line.length; i += maxLen) out.push(line.slice(i, i + maxLen));
    if (suffix) out.push(suffix);
  });
  return out.filter((chunk) => chunk.length > 0);
}

/**
 * 构造 AG-UI SSE Response：produce 内逐个 emit 事件；
 * produce 抛错时降级为 RUN_ERROR 事件（客户端以 ThreadError Callout 呈现）。
 */
export function agUiStreamResponse(
  produce: (emit: (event: ChatEvent) => void) => Promise<void>,
): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit = (event: ChatEvent) => controller.enqueue(encoder.encode(sseLine(event)));
      try {
        await produce(emit);
      } catch (err) {
        try {
          emit({ type: "RUN_ERROR", message: err instanceof Error ? err.message : String(err) });
        } catch {
          /* controller 已关闭则忽略 */
        }
      } finally {
        try {
          controller.close();
        } catch {
          /* 已关闭 */
        }
      }
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-store",
    },
  });
}
