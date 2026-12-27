// probe-gateway.mjs — 直连网关 stream:true 小样探测：SSE delta 字段形态与节奏
// 只打印字段名/时延统计，绝不打印 API Key 与完整内容。
import { readFileSync } from "node:fs";

const env = Object.fromEntries(
  readFileSync("D:/MyCode/OpenSource/openuix/demo/frontend/.env", "utf8")
    .split(/\r?\n/)
    .filter((l) => /^\s*[A-Z_]+\s*=/.test(l))
    .map((l) => {
      const i = l.indexOf("=");
      return [l.slice(0, i).trim(), l.slice(i + 1).trim()];
    }),
);
const base = (env.OPENAI_BASE_URL ?? "").replace(/\/+$/, "");
if (!base || !env.OPENAI_API_KEY) throw new Error("env missing base/key");

const t0 = Date.now();
const res = await fetch(`${base}/chat/completions`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.OPENAI_API_KEY}` },
  body: JSON.stringify({
    model: env.OPENAI_MODEL,
    messages: [{ role: "user", content: "只输出一行文字：openuix 流式探测 OK" }],
    temperature: 0,
    stream: true,
  }),
  signal: AbortSignal.timeout(120_000),
});
console.log("HTTP", res.status, `+${((Date.now() - t0) / 1000).toFixed(2)}s`);
if (!res.ok) {
  console.log(await res.text());
  process.exit(1);
}
const reader = res.body.getReader();
const decoder = new TextDecoder();
let buf = "";
let sawReasoning = false,
  sawContent = false;
let tFirstAny = null,
  tFirstContent = null,
  tFirstDone = null,
  nContent = 0,
  nReasoning = 0,
  contentLen = 0;
let finish = null;
for (;;) {
  const { done, value } = await reader.read();
  if (done) break;
  buf += decoder.decode(value, { stream: true });
  let nl;
  while ((nl = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, nl).replace(/\r$/, "");
    buf = buf.slice(nl + 1);
    if (!line.startsWith("data:")) continue;
    const p = line.slice(5).trim();
    if (!p || p === "[DONE]") {
      if (p === "[DONE]") tFirstDone = Date.now() - t0;
      continue;
    }
    let j;
    try {
      j = JSON.parse(p);
    } catch {
      continue;
    }
    if (tFirstAny === null) tFirstAny = Date.now() - t0;
    const d = j.choices?.[0]?.delta ?? {};
    if (typeof d.reasoning_content === "string" && d.reasoning_content) {
      sawReasoning = true;
      nReasoning++;
    }
    if (typeof d.content === "string" && d.content) {
      sawContent = true;
      nContent++;
      contentLen += d.content.length;
      if (tFirstContent === null) tFirstContent = Date.now() - t0;
    }
    if (j.choices?.[0]?.finish_reason) finish = j.choices[0].finish_reason;
  }
}
const sec = (x) => (x === null ? null : `${(x / 1000).toFixed(2)}s`);
console.log(
  JSON.stringify(
    {
      firstSSELineMs: sec(tFirstAny),
      firstContentDeltaMs: sec(tFirstContent),
      doneMarkerMs: sec(tFirstDone),
      sawReasoningField: sawReasoning,
      reasoningDeltas: nReasoning,
      contentDeltas: nContent,
      contentChars: contentLen,
      finishReason: finish,
    },
    null,
    2,
  ),
);
