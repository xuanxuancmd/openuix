// probe-app-prompt.mjs — 用与 /api/chat 完全一致的系统提示词直探网关
// （lang-core dist + spec.json + 契约 JSON 现场组装），测量 reasoning/content 相位节奏。
// 绝不打印 API Key 与内容正文，只输出时延与统计。
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const ROOT = "D:/MyCode/OpenSource/openuix";
const dist = `${ROOT}/packages/lang-core/dist/index.mjs`;
const lc = await import(pathToFileURL(dist).href);

const env = Object.fromEntries(
  readFileSync(`${ROOT}/demo/frontend/.env`, "utf8")
    .split(/\r?\n/)
    .filter((l) => /^\s*[A-Z_]+\s*=/.test(l))
    .map((l) => {
      const i = l.indexOf("=");
      return [l.slice(0, i).trim(), l.slice(i + 1).trim()];
    }),
);

const scenario = process.argv[2] ?? "tickets";
const contract = JSON.parse(readFileSync(`${ROOT}/demo/frontend/contracts/${scenario}.contract.json`, "utf8"));
const compiled = lc.compileContract(contract);
const spec = JSON.parse(readFileSync(`${ROOT}/demo/frontend/src/generated/spec.json`, "utf8"));
const { promptOptions: libOptions, ...library } = spec;
const contractOptions = lc.contractPromptOptions(contract, compiled, library.root);
const promptOptions = {
  ...contractOptions,
  ...(libOptions?.examples ?? []),
  additionalRules: [...(libOptions?.additionalRules ?? []), ...(contractOptions.additionalRules ?? [])],
};
// 与 system-prompt.ts 完全同构
const promptOptionsFull = {
  ...contractOptions,
  ...(libOptions?.examples?.length ? { examples: libOptions.examples } : {}),
  additionalRules: [...(libOptions.additionalRules ?? []), ...(contractOptions.additionalRules ?? [])],
};
const systemPrompt = lc.generateSystemPrompt({ library, promptOptions: promptOptionsFull });
console.log("systemPrompt chars:", systemPrompt.length);

const userPrompt =
  scenario === "tickets"
    ? "做一个工单看板：按时间范围和状态筛选，展示工单总数、未处理数量、金额明细"
    : "生成库存看板：展示库存明细";

const t0 = Date.now();
const res = await fetch(`${env.OPENAI_BASE_URL.replace(/\/+$/, "")}/chat/completions`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.OPENAI_API_KEY}` },
  body: JSON.stringify({
    model: env.OPENAI_MODEL,
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ],
    temperature: 0,
    stream: true,
  }),
  signal: AbortSignal.timeout(300_000),
});
console.log("HTTP", res.status);
if (!res.ok) {
  console.log((await res.text()).slice(0, 300));
  process.exit(1);
}
const reader = res.body.getReader();
const decoder = new TextDecoder();
let buf = "";
let tFirstAny = null, tFirstReasoning = null, tFirstContent = null, tContentEnd = null, tDone = null;
let nReasoning = 0, nContent = 0, reasonChars = 0, contentChars = 0;
let reasoningHasRootLine = false, finish = null, usage = null;
let reasonAcc = "", contentAcc = "";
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
    if (!p) continue;
    if (p === "[DONE]") { tDone = Date.now() - t0; continue; }
    let j;
    try { j = JSON.parse(p); } catch { continue; }
    if (tFirstAny === null) tFirstAny = Date.now() - t0;
    if (j.usage) usage = j.usage;
    const d = j.choices?.[0]?.delta ?? {};
    if (typeof d.reasoning_content === "string" && d.reasoning_content) {
      if (tFirstReasoning === null) tFirstReasoning = Date.now() - t0;
      nReasoning++; reasonChars += d.reasoning_content.length;
      reasonAcc += d.reasoning_content;
      if (/(^|\n)[ \t]*root[ \t]*=/.test(reasonAcc)) reasoningHasRootLine = true;
    }
    if (typeof d.content === "string" && d.content) {
      if (tFirstContent === null) tFirstContent = Date.now() - t0;
      nContent++; contentChars += d.content.length;
      contentAcc += d.content;
      tContentEnd = Date.now() - t0;
    }
    if (j.choices?.[0]?.finish_reason) finish = j.choices[0].finish_reason;
  }
}
const sec = (x) => (x === null ? null : +(x / 1000).toFixed(2));
console.log(JSON.stringify({
  scenario,
  firstSSELine: sec(tFirstAny),
  firstReasoningDelta: sec(tFirstReasoning),
  firstContentDelta: sec(tFirstContent),
  lastContentDelta: sec(tContentEnd),
  doneMarker: sec(tDone),
  reasoningDeltas: nReasoning, reasoningChars: reasonChars,
  contentDeltas: nContent, contentChars,
  reasoningMentionsRootLine: reasoningHasRootLine,
  contentHasRootLine: /(^|\n)[ \t]*root[ \t]*=/.test(contentAcc),
  contentFirstLine: contentAcc.split("\n")[0]?.slice(0, 40),
  finish, usage,
}, null, 2));
