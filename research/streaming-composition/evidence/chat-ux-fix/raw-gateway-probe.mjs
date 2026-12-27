// 网关直连探针（与 /api/chat 路由无关）：对 OPENAI_BASE_URL 发一次 stream:true 的
// chat/completions，记录首 token（首 SSE data 行）延迟、总耗时与收到的事件数。
// 用法：node raw-gateway-probe.mjs "<prompt>"
// 安全：从 demo/frontend/.env 读配置；密钥只用于请求，绝不打印。
import { readFileSync } from "node:fs";

const env = Object.fromEntries(
  readFileSync(new URL("../../../../demo/frontend/.env", import.meta.url), "utf8")
    .split(/\r?\n/)
    .filter((l) => /^[A-Z_]+=.+/.test(l))
    .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
);
const base = (env.OPENAI_BASE_URL ?? "https://api.openai.com/v1").replace(/\/+$/, "");
const model = env.OPENAI_MODEL ?? "gpt-4o-mini";
const timeoutMs = Number(env.OPENAI_TIMEOUT_MS ?? 60000);
if (!env.OPENAI_API_KEY) {
  console.error("no OPENAI_API_KEY in .env");
  process.exit(1);
}

const prompt = process.argv[2] ?? "生成库存看板";
const t0 = Date.now();
const res = await fetch(`${base}/chat/completions`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.OPENAI_API_KEY}` },
  body: JSON.stringify({ model, messages: [{ role: "user", content: prompt }], temperature: 0, stream: true }),
  signal: AbortSignal.timeout(timeoutMs + 5_000),
});
const headersMs = Date.now() - t0;
console.log(`status=${res.status} headersAtMs=${headersMs}`);
if (!res.ok || !res.body) {
  console.error(await res.text().catch(() => ""));
  process.exit(1);
}
const reader = res.body.getReader();
const decoder = new TextDecoder();
let firstDataMs = null;
let lastMs = null;
let dataLines = 0;
let contentChars = 0;
let finishReason = null;
for (;;) {
  const { done, value } = await reader.read();
  if (done) break;
  const chunk = decoder.decode(value, { stream: true });
  const now = Date.now() - t0;
  lastMs = now;
  for (const line of chunk.split("\n")) {
    if (!line.startsWith("data: ")) continue;
    if (line.includes("[DONE]")) continue;
    dataLines++;
    if (firstDataMs === null) firstDataMs = now;
    try {
      const ev = JSON.parse(line.slice(6));
      const delta = ev.choices?.[0]?.delta?.content ?? ev.choices?.[0]?.text ?? "";
      contentChars += delta.length;
      if (ev.choices?.[0]?.finish_reason) finishReason = ev.choices[0].finish_reason;
    } catch {
      /* 残行忽略 */
    }
  }
}
console.log(
  JSON.stringify(
    {
      model,
      promptChars: prompt.length,
      headersMs,
      firstTokenMs: firstDataMs,
      totalMs: lastMs,
      streamMs: firstDataMs !== null ? lastMs - firstDataMs : null,
      sseDataLines: dataLines,
      contentChars,
      finishReason,
    },
    null,
    2,
  ),
);
