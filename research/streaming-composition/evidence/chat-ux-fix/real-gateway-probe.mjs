// 真实网关计时探针：对 /api/chat 发一次真实请求，记录首字节（首 SSE 事件）延迟与总耗时。
// 用法：node real-gateway-probe.mjs <apiChatUrl> [scenario] [prompt]
// 说明：只读取 demo/frontend/.env 的网关配置；绝不打印密钥本体。
const url = process.argv[2] ?? "http://localhost:3004/api/chat";
const scenario = process.argv[3] ?? "inventory";
const prompt = process.argv[4] ?? "生成库存看板";

const t0 = Date.now();
const res = await fetch(url, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ messages: [{ role: "user", content: prompt }], scenario }),
});
const headersMs = Date.now() - t0;
if (!res.ok || !res.body) {
  console.error(`HTTP ${res.status} at ${headersMs}ms:`, await res.text().catch(() => ""));
  process.exit(1);
}

const reader = res.body.getReader();
const decoder = new TextDecoder();
let firstChunkMs = null;
let lastMs = null;
let bytes = 0;
let full = "";
const marks = [];
for (;;) {
  const { done, value } = await reader.read();
  if (done) break;
  bytes += value.length;
  const now = Date.now() - t0;
  if (firstChunkMs === null) firstChunkMs = now;
  lastMs = now;
  const text = decoder.decode(value, { stream: true });
  full += text;
  if (marks.length < 60) marks.push({ atMs: now, bytes: value.length });
}
const totalMs = lastMs ?? headersMs;

// 解析 SSE 事件序列，定位 generated-dsl 分段的起点（画布开始生长的时刻）
const eventTypes = [];
for (const line of full.split("\n")) {
  if (!line.startsWith("data: ")) continue;
  try {
    const ev = JSON.parse(line.slice(6));
    eventTypes.push(ev.type);
  } catch {
    /* 忽略残行 */
  }
}
const dslStart = full.indexOf("generated-dsl");
const runError = /RUN_ERROR/.test(full) ? full.split("\n").find((l) => l.includes("RUN_ERROR")) : null;

console.log(
  JSON.stringify(
    {
      scenario,
      prompt,
      httpHeadersMs: headersMs,
      firstSseByteMs: firstChunkMs,
      totalMs,
      bytes,
      sseEventCount: eventTypes.length,
      eventTypesSummary: eventTypes.reduce((acc, t) => ((acc[t] = (acc[t] ?? 0) + 1), acc), {}),
      generatedDslSeen: dslStart >= 0,
      runErrorPreview: runError?.slice(0, 300) ?? null,
      marks,
    },
    null,
    2,
  ),
);
