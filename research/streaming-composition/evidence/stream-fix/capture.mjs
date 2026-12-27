// capture.mjs — POST /api/chat 采 SSE 全文（MOCK 基线 / 改后对比共用）
// 用法: node capture.mjs <base> <scenario|-> <prompt> <outFile>
import { writeFileSync } from "node:fs";

const [, , base, scenario, prompt, outFile] = process.argv;
const res = await fetch(`${base}/api/chat`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    ...(scenario && scenario !== "-" ? { scenario } : {}),
    messages: [{ role: "user", content: prompt }],
  }),
  signal: AbortSignal.timeout(240_000),
});
const raw = await res.text();
writeFileSync(outFile, raw, "utf8");
const count = (re) => (raw.match(re) || []).length;
console.log(
  JSON.stringify({
    status: res.status,
    contentType: res.headers.get("content-type"),
    bytes: Buffer.byteLength(raw),
    starts: count(/TEXT_MESSAGE_START/g),
    chunks: count(/TEXT_MESSAGE_CHUNK/g),
    ends: count(/TEXT_MESSAGE_END/g),
    runFinished: count(/RUN_FINISHED/g),
    runError: count(/RUN_ERROR/g),
  }),
);
