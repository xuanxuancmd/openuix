// real-timing.mjs — 真实 LLM 模式 /api/chat 流式实测
// 记录：首字节、首个事件、raw 各消息进度曲线（root= 时刻）、chunk 间隔、
// RUN_FINISHED/ERROR、总时长、最终分段。绝不触碰 API Key（只连本地端口）。
import { writeFileSync } from "node:fs";

const [, , base, scenario, prompt, outPrefix] = process.argv;

const t0 = Date.now();
const res = await fetch(`${base}/api/chat`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ scenario, messages: [{ role: "user", content: prompt }] }),
  signal: AbortSignal.timeout(600_000),
});

const reader = res.body.getReader();
const decoder = new TextDecoder();
let buf = "";
const metrics = {
  status: res.status,
  contentType: res.headers.get("content-type"),
  tFirstByteMs: null,
  tFirstEventMs: null,
  rawMessages: [], // { id, tStartMs, tEndMs, chunks, chars }
  reasonMessages: [], // { id, tStartMs, tEndMs, chunks, chars }
  events: { TEXT_MESSAGE_START: 0, TEXT_MESSAGE_CHUNK: 0, TEXT_MESSAGE_END: 0, TOOL_CALL_START: 0, TOOL_CALL_END: 0, TOOL_CALL_RESULT: 0, RUN_FINISHED: 0, RUN_ERROR: 0 },
  tRootLineMs: null, // 累积 raw 文本首次出现完整 root = 行
  tRunFinishedMs: null,
  tRunErrorMs: null,
  runErrorMessage: null,
  chunkGapMs: { min: null, max: null, avg: null, n: 0 },
  progressCurve: [], // [tMs, chars] 采样（每 ~2s 或每 20 chunk）
  segments: {},
  eventLog: [], // {t, type, id?}
};
let rawAcc = "";
let curSeg = null;
let lastChunkAt = null;
let gapSum = 0;
let curveMark = 0;
const ROOT_LINE = /(^|\n)[ \t]*root[ \t]*=/;
let rootSeen = false;

const stamp = () => Date.now() - t0;
const handleEvent = (ev) => {
  metrics.events[ev.type] = (metrics.events[ev.type] ?? 0) + 1;
  if (metrics.tFirstEventMs === null) metrics.tFirstEventMs = stamp();
  if (ev.type === "TEXT_MESSAGE_START") {
    curSeg = { id: ev.messageId, text: "" };
    if (/^generating-raw/.test(ev.messageId)) {
      metrics.rawMessages.push({ id: ev.messageId, tStartMs: stamp(), tEndMs: null, chunks: 0, chars: 0 });
      metrics.eventLog.push({ t: stamp(), type: "RAW_START", id: ev.messageId });
    }
    if (/^generating-reason/.test(ev.messageId)) {
      metrics.reasonMessages.push({ id: ev.messageId, tStartMs: stamp(), tEndMs: null, chunks: 0, chars: 0 });
      metrics.eventLog.push({ t: stamp(), type: "REASON_START", id: ev.messageId });
    }
  } else if (ev.type === "TEXT_MESSAGE_CHUNK") {
    if (curSeg) {
      curSeg.text += ev.delta;
      if (/^generating-raw/.test(ev.messageId)) {
        rawAcc += ev.delta;
        const m = metrics.rawMessages[metrics.rawMessages.length - 1];
        m.chunks++;
        m.chars += ev.delta.length;
        const now = stamp();
        if (lastChunkAt !== null) {
          const gap = now - lastChunkAt;
          gapSum += gap;
          metrics.chunkGapMs.n++;
          metrics.chunkGapMs.min = metrics.chunkGapMs.min === null ? gap : Math.min(metrics.chunkGapMs.min, gap);
          metrics.chunkGapMs.max = metrics.chunkGapMs.max === null ? gap : Math.max(metrics.chunkGapMs.max, gap);
        }
        lastChunkAt = now;
        if (!rootSeen && ROOT_LINE.test(rawAcc)) {
          rootSeen = true;
          metrics.tRootLineMs = now;
          metrics.eventLog.push({ t: now, type: "ROOT_LINE_SEEN", chars: rawAcc.length });
        }
        if (now - curveMark >= 2000 || metrics.rawMessages.length === 1) {
          if (now - curveMark >= 2000) {
            metrics.progressCurve.push([now, rawAcc.length]);
            curveMark = now;
          }
        }
      }
    }
  } else if (ev.type === "TEXT_MESSAGE_END") {
    if (curSeg) {
      metrics.segments[curSeg.id] = curSeg.text;
      curSeg = null;
    }
    if (/^generating-raw/.test(ev.messageId)) {
      metrics.rawMessages[metrics.rawMessages.length - 1].tEndMs = stamp();
      metrics.eventLog.push({ t: stamp(), type: "RAW_END", id: ev.messageId });
      lastChunkAt = null;
    }
    if (/^generating-reason/.test(ev.messageId)) {
      metrics.reasonMessages[metrics.reasonMessages.length - 1].tEndMs = stamp();
      metrics.eventLog.push({ t: stamp(), type: "REASON_END", id: ev.messageId });
    }
  } else if (ev.type === "RUN_FINISHED") {
    metrics.tRunFinishedMs = stamp();
  } else if (ev.type === "RUN_ERROR") {
    metrics.tRunErrorMs = stamp();
    metrics.runErrorMessage = ev.message;
  } else if (ev.type === "TOOL_CALL_RESULT") {
    metrics.segments[`tool:${ev.toolCallId}`] = ev.content;
  }
};

let rawSse = "";
let reasonAcc = "";
for (;;) {
  const { done, value } = await reader.read();
  if (done) break;
  if (metrics.tFirstByteMs === null) metrics.tFirstByteMs = stamp();
  const text = decoder.decode(value, { stream: true });
  rawSse += text;
  buf += text;
  let nl;
  while ((nl = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, nl).replace(/\r$/, "");
    buf = buf.slice(nl + 1);
    if (!line.startsWith("data:")) continue;
    const p = line.slice(5).trim();
    if (!p) continue;
    try {
      const ev = JSON.parse(p);
      handleEvent(ev);
      if (ev.type === "TEXT_MESSAGE_CHUNK" && /^generating-reason/.test(ev.messageId ?? "")) {
        reasonAcc += ev.delta ?? "";
        if (!metrics.tReasoningFirstMs) metrics.tReasoningFirstMs = stamp();
        metrics.reasoningChars = reasonAcc.length;
      }
    } catch {
      /* ignore */
    }
  }
}
if (metrics.chunkGapMs.n > 0) metrics.chunkGapMs.avg = Math.round(gapSum / metrics.chunkGapMs.n);
metrics.progressCurve.push([stamp(), rawAcc.length]);
metrics.totalMs = stamp();
if (curSeg) metrics.segments[curSeg.id] = curSeg.text; // 未闭合分段兜底

writeFileSync(`${outPrefix}.sse`, rawSse, "utf8");
const summary = {
  ...metrics,
  segments: Object.fromEntries(
    Object.entries(metrics.segments).map(([k, v]) => [
      k,
      k.startsWith("tool:") ? v.split("\n").slice(0, 3).join(" | ") : `${String(v).length} chars, head: ${String(v).slice(0, 80).replace(/\n/g, " ⏎ ")}`,
    ]),
  ),
};
writeFileSync(`${outPrefix}.metrics.json`, JSON.stringify(summary, null, 2), "utf8");
const fmt = (x) => (x === null || x === undefined ? "-" : `${(x / 1000).toFixed(2)}s`);
console.log(
  JSON.stringify(
    {
      status: metrics.status,
      firstByte: fmt(metrics.tFirstByteMs),
      firstEvent: fmt(metrics.tFirstEventMs),
      rootLineAt: fmt(metrics.tRootLineMs),
      runFinishedAt: fmt(metrics.tRunFinishedMs),
      runErrorAt: fmt(metrics.tRunErrorMs),
      total: fmt(metrics.totalMs),
      events: metrics.events,
      reasonMessages: metrics.reasonMessages,
      rawMessages: metrics.rawMessages,
      chunkGaps: metrics.chunkGapMs,
      curveEvery2s: metrics.progressCurve,
      runErrorMessage: metrics.runErrorMessage,
    },
    null,
    2,
  ),
);
