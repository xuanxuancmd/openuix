"use client";

/**
 * 流式组合验证页共享测试基建（research/streaming-composition 统一验证页，BEFORE/AFTER 证据采集）。
 *
 * 移植自 Storybook stories 方案（已按用户指示删除），落在 demo/frontend 统一验证页：
 *   ① 流式回放器 —— 把 .oui 程序按语句逐段喂给 useOpenUIState（经公开 Renderer
 *      包装，等价于直接喂 hook 的 response/isStreaming 入参），间隔可调（默认
 *      300ms）；**每段以 \n 结尾**（亲和层实测的流式陷阱：无尾随换行的 chunk 会
 *      与下一段合并成垃圾 pending 语句）；全部语句送完置 isStreaming=false 收流。
 *      语句切分遵循 spec/language.md §1.4 续行规则（未闭合括号/未闭合字符串/
 *      开放三元），语句边界即 chunk 边界。
 *   ② 观测探针 —— window.__probe = { resizeLog, domOrder, errors }：
 *      - resizeLog：页面级 ResizeObserver 观测画布内图表节点（chart 容器 /
 *        svg wrapper / svg）的 {t, w, h, tag}；
 *      - domOrder：MutationObserver 记录结构容器（场景根 + 直接持有卡片/面板/
 *        图表的元素）的子节点顺序序列（变更才记录）；
 *      - errors：渲染层错误通道（Renderer onError 的结构化 OpenUIError，
 *        含 UNALLOWED_PARENT 等关系层错误码）+ console.error / window 错误兜底。
 *   ③ S3 测试组件 —— ChartPanel（allowedParents: ["Card"]，lang-core 关系层已
 *      合入）+ 基于 openuiLibrary 的扩展库 verifyLibrary。
 *   ④ mock toolProvider —— 布局验证场景的数据来自 demo/backend 通用 mock 端点
 *      （GET /api/v1/mock/<tool>，读 mock-data/<tool>.json），程序用同款 Query
 *      语句绑定（Query 在流式期间不执行、由 fallback 支撑，收流后真实取数）。
 */
import { Renderer, defineComponent, type ComponentRenderProps, type Library, type OpenUIError } from "@openuidev/react-lang";
import { openuiLibrary } from "@openuidev/react-ui";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { z } from "zod/v4";

// ─── 探针类型与全局 ──────────────────────────────────────────────────────────

export interface ProbeResizeEntry {
  /** 相对探针安装的 ms（performance.now 基）。 */
  t: number;
  /** 图表容器类名 / data-probe-tag 覆写 / "svg"。 */
  tag: string;
  w: number;
  h: number;
}

export interface ProbeDomOrderEntry {
  t: number;
  /** 容器索引路径（"scene"、"scene>0>1"…）。 */
  target: string;
  /** 子节点紧凑签名（保持 DOM 顺序）。 */
  order: string[];
}

export interface ProbeErrorEntry {
  t: number;
  source: string;
  code: string;
  message: string;
  component?: string;
  statementId?: string;
  severity?: string;
  parent?: string;
  rule?: readonly string[];
}

export interface StreamingProbe {
  resizeLog: ProbeResizeEntry[];
  domOrder: ProbeDomOrderEntry[];
  errors: ProbeErrorEntry[];
}

declare global {
  interface Window {
    __probe?: StreamingProbe;
  }
}

/** 取 window.__probe（fresh 时重建三个空数组）。 */
export function getProbe(fresh = false): StreamingProbe {
  if (typeof window === "undefined") return { resizeLog: [], domOrder: [], errors: [] };
  if (fresh || !window.__probe) window.__probe = { resizeLog: [], domOrder: [], errors: [] };
  return window.__probe;
}

// ─── DOM 辅助 ────────────────────────────────────────────────────────────────

/** 探针观测的图表节点：持久 chart 容器 + svg wrapper + svg 本体。 */
const CHART_NODE_SELECTOR = '[class*="chart-container"], [class*="chart-svg-wrapper"], svg';

/** 标记“结构容器”的子节点（卡片 / S3 测试面板 / 图表节点）。 */
const CONTAINER_CHILD_SELECTOR =
  ".openui-card, .openui-chartpanel, [class*='chart-container'], [class*='chart-svg-wrapper'], svg";

/** 紧凑、顺序敏感的节点签名（区分柱卡/饼卡靠小子树指纹）。 */
function nodeSig(node: Node, depth = 0): string {
  if (node.nodeType === Node.TEXT_NODE) {
    const t = (node.textContent || "").trim();
    return t ? `text(${t.slice(0, 24)})` : "";
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return `node${node.nodeType}`;
  const el = node as Element;
  const tag = el.tagName.toLowerCase();
  const custom = el.getAttribute("data-probe-tag");
  const cls = (el.getAttribute("class") || "").split(/\s+/).filter(Boolean).slice(0, 2).join(".");
  const base = `${tag}${cls ? `.${cls}` : ""}${custom ? `#${custom}` : ""}`;
  if (depth >= 2) return base;
  const kids = Array.from(el.childNodes)
    .map((k) => nodeSig(k, depth + 1))
    .filter(Boolean)
    .slice(0, 4);
  return kids.length ? `${base}(${kids.join("|")})` : base;
}

/** resize 条目的节点标签。 */
function tagFor(el: Element): string {
  const custom = el.getAttribute("data-probe-tag");
  if (custom) return custom;
  if (el.tagName.toLowerCase() === "svg") return "svg";
  const cls = (el.getAttribute("class") || "").split(/\s+/).filter(Boolean);
  return cls.find((c) => c.includes("chart")) ?? cls[0] ?? el.tagName.toLowerCase();
}

/** 元素相对场景根的索引路径。 */
function containerPath(scene: HTMLElement, el: Element): string {
  const path: string[] = [];
  let cur: Element | null = el;
  while (cur && cur !== scene) {
    const parent: Element | null = cur.parentElement;
    path.unshift(String(parent ? Array.prototype.indexOf.call(parent.children, cur) : 0));
    cur = parent;
  }
  return "scene" + (path.length ? ">" + path.join(">") : "");
}

/** 顺序容器 = 场景根 + 直接持有卡片/面板/图表节点的元素。 */
function collectOrderContainers(scene: HTMLElement): Element[] {
  const out: Element[] = [scene];
  const scoped = CONTAINER_CHILD_SELECTOR.split(",").map((s) => `:scope >${s}`).join(",");
  scene.querySelectorAll("*").forEach((el) => {
    if (el.querySelector(scoped)) out.push(el);
  });
  return out;
}

// ─── 探针挂载（ProbeScene） ───────────────────────────────────────────────────

export interface ProbeSceneProps {
  children: React.ReactNode;
  label?: string;
  width?: number | string;
}

/** 在子树周围安装 window.__probe 的场景容器（画布渲染根）。 */
export function ProbeScene({ children, label, width }: ProbeSceneProps) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const scene = ref.current;
    if (!scene) return;
    return installProbe(scene);
  }, []);
  return (
    <div
      ref={ref}
      data-probe-scene=""
      data-probe-label={label ?? ""}
      style={{ width: typeof width === "number" ? `${width}px` : width }}
    >
      {children}
    </div>
  );
}

/** 安装观测器与错误监听；返回清理函数。 */
function installProbe(scene: HTMLElement): () => void {
  const probe = getProbe(true); // 每次挂载重置三个数组（一个场景一轮证据）
  const t0 = performance.now();
  const now = () => Math.round(performance.now() - t0);

  // ① resizeLog —— 单个页面级 ResizeObserver 观测场景内图表节点。
  const ro = new ResizeObserver((entries) => {
    for (const entry of entries) {
      probe.resizeLog.push({
        t: now(),
        tag: tagFor(entry.target as Element),
        w: entry.contentRect.width,
        h: entry.contentRect.height,
      });
    }
  });
  const observed = new WeakSet<Element>();
  const attachCharts = () => {
    ro.observe(scene);
    scene.querySelectorAll(CHART_NODE_SELECTOR).forEach((n) => {
      if (!observed.has(n)) {
        observed.add(n);
        ro.observe(n);
      }
    });
  };

  // ② domOrder —— MutationObserver（rAF 合并批次）：变更时重挂图表节点并记录
  //    结构容器的子节点顺序（仅在顺序实际变化时落账）。
  const lastOrder = new Map<string, string>();
  const recordOrders = () => {
    for (const c of collectOrderContainers(scene)) {
      const path = containerPath(scene, c);
      const sigs = Array.from(c.children)
        .map((n) => nodeSig(n))
        .filter(Boolean);
      const joined = sigs.join(" ; ");
      if (lastOrder.get(path) !== joined) {
        lastOrder.set(path, joined);
        probe.domOrder.push({ t: now(), target: path, order: sigs });
      }
    }
  };
  let scheduled = false;
  const mo = new MutationObserver(() => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      attachCharts();
      recordOrders();
    });
  });
  mo.observe(scene, { childList: true, subtree: true });

  // ③ errors —— console.error / window 错误兜底（结构化通道由 StreamingPlayer
  //    挂 Renderer onError；此处覆盖该回调之外的一切）。
  const fmt = (a: unknown) =>
    typeof a === "string" ? a : a instanceof Error ? `${a.name}: ${a.message}` : JSON.stringify(a);
  const origError = console.error;
  console.error = (...args: unknown[]) => {
    probe.errors.push({ t: now(), source: "console.error", code: "console-error", message: args.map(fmt).join(" ") });
    origError.apply(console, args as Parameters<typeof console.error>);
  };
  const onErrorEvt = (ev: ErrorEvent) =>
    probe.errors.push({ t: now(), source: "window", code: "uncaught-error", message: ev.message });
  const onRejection = (ev: PromiseRejectionEvent) =>
    probe.errors.push({ t: now(), source: "window", code: "unhandled-rejection", message: fmt(ev.reason) });
  window.addEventListener("error", onErrorEvt);
  window.addEventListener("unhandledrejection", onRejection);

  attachCharts();
  recordOrders();

  return () => {
    ro.disconnect();
    mo.disconnect();
    console.error = origError;
    window.removeEventListener("error", onErrorEvt);
    window.removeEventListener("unhandledrejection", onRejection);
  };
}

/** Renderer onError 载荷 → 探针错误通道。 */
function recordRendererErrors(errors: OpenUIError[]): void {
  if (!errors.length) return;
  const probe = getProbe();
  const t = Math.round(performance.now());
  for (const e of errors) {
    probe.errors.push({
      t,
      source: e.source,
      code: e.code,
      message: e.message,
      component: e.component,
      statementId: e.statementId,
      severity: e.severity,
      parent: (e as { parent?: string }).parent,
      rule: (e as { rule?: readonly string[] }).rule,
    });
  }
}

// ─── 语句切分（spec/language.md §1.4） ───────────────────────────────────────

/**
 * 把 openui-lang 程序切成语句数组。换行在以下情况续行：(1) 括号未闭合；
 * (2) 字符串未闭合；(3) 深度 0 的三元开放（近似：? 开、首个同深度 : 关 ——
 * 验证场景程序不含跨行三元分支）。每段喂入时务必以 \n 结尾。
 */
export function splitStatements(program: string): string[] {
  const lines = program.split(/\r?\n/);
  const statements: string[] = [];
  let current: string[] = [];
  let depth = 0;
  let inString: string | null = null;
  let ternaryOpen = false;

  const flush = () => {
    if (current.length) {
      statements.push(current.join("\n"));
      current = [];
    }
  };

  for (const line of lines) {
    if (!line.trim() && current.length === 0) continue; // 语句间空行
    current.push(line);
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (inString) {
        if (ch === "\\") {
          i++; // 跳过转义字符
          continue;
        }
        if (ch === inString) inString = null;
        continue;
      }
      if (ch === '"' || ch === "'") {
        inString = ch;
        continue;
      }
      if (ch === "(" || ch === "[" || ch === "{") depth++;
      else if (ch === ")" || ch === "]" || ch === "}") depth = Math.max(0, depth - 1);
      else if (ch === "?" && depth === 0) ternaryOpen = true;
      else if (ch === ":" && depth === 0 && ternaryOpen) ternaryOpen = false;
    }
    if (depth === 0 && !inString && !ternaryOpen) flush();
  }
  flush();
  return statements;
}

// ─── S3 测试组件：ChartPanel（allowedParents: Card） ─────────────────────────

const ChartPanelSchema = z.object({
  title: z.string(),
  note: z.string().optional(),
  steps: z.array(z.object({ name: z.string(), value: z.number() })).optional(),
});

function renderChartPanel({ props }: ComponentRenderProps) {
  const { title, note, steps } = props as { title: string; note?: string; steps?: Array<{ name: string; value: number }> };
  const bars = (steps ?? []).map((s) => Math.max(6, Math.round(s.value)));
  return (
    <div
      className="openui-chartpanel"
      data-probe-component="ChartPanel"
      data-probe-tag="chartpanel"
      style={{
        border: "1px solid rgba(128,128,128,0.4)",
        borderRadius: 8,
        padding: 12,
        display: "flex",
        flexDirection: "column",
        gap: 8,
      }}
    >
      <div style={{ fontSize: 14, fontWeight: 600 }}>{title}</div>
      {note ? <div style={{ fontSize: 12, opacity: 0.75 }}>{note}</div> : null}
      <div style={{ display: "flex", alignItems: "flex-end", gap: 6, height: 56 }}>
        {bars.map((v, i) => (
          <div
            key={i}
            style={{ width: 14, height: `${v}%`, background: "#4a7dcc", borderRadius: 2 }}
          />
        ))}
      </div>
    </div>
  );
}

/**
 * ChartPanel —— 关系层 AFTER 演示组件：allowedParents: ["Card"]。
 *
 * 注 1：lang-core 的 defineComponent 已接受 allowedParents（关系层已合入），
 * 但 react-lang 薄包装（packages/react-lang/src/library.ts）的 config 类型
 * 尚未放宽该字段，运行时透传无碍 —— `as` 只为过类型。包装层放宽后可去。
 * 注 2：类型经 `as unknown as` 二跳：demo/frontend 自带 zod（4.6.x）与
 * react-lang 声明侧引用的 workspace catalog zod（4.3.x）是两套类型，minor
 * 标记不兼容；运行时 demo 打包内所有 "zod/v4" 导入都解析到 demo 自己的
 * node_modules（单一副本），跨副本仅是 TS 展示问题（tagPromptName 走 WeakMap、
 * assertV4Schema 只查 _zod 存在，均跨副本安全）。
 */
const ChartPanel = defineComponent({
  name: "ChartPanel",
  props: ChartPanelSchema,
  description:
    '测试专用图表面板（验证页 S3）：allowedParents: ["Card"] —— 出现在其它父组件下会被解析器剔除并回报 UNALLOWED_PARENT。',
  allowedParents: ["Card"],
  component: renderChartPanel,
} as unknown as Parameters<typeof defineComponent>[0]);

// 模块级创建（解析器按 library 身份记忆化）。
export const verifyLibrary: Library = openuiLibrary.extend({
  components: { add: [ChartPanel as any] },
});

// ─── mock toolProvider（布局场景数据来自 demo/backend） ──────────────────────

/**
 * 布局验证场景的 toolProvider：Query 工具名 → GET /api/v1/mock/<tool>。
 * 与既有契约适配器同型（Renderer 按 DSL 中 Query 工具名自动路由）；数据文件
 * 在 demo/backend/mock-data/<tool>.json（mtime 缓存，改文件即热更新）。
 */
export function mockToolProvider(
  backendBase: string,
  tools: string[],
): Record<string, (args: Record<string, unknown>) => Promise<unknown>> {
  const base = backendBase.replace(/\/+$/, "");
  return Object.fromEntries(
    tools.map((tool) => [
      tool,
      async (args: Record<string, unknown>) => {
        const qs = args && typeof args === "object" && Object.keys(args).length
          ? `?${new URLSearchParams(Object.entries(args).map(([k, v]) => [k, String(v)])).toString()}`
          : "";
        const res = await fetch(`${base}/api/v1/mock/${tool}${qs}`, { cache: "no-store" });
        if (!res.ok) throw new Error(`mock ${tool} HTTP ${res.status}`);
        return res.json();
      },
    ]),
  );
}

// ─── 流式回放器 ────────────────────────────────────────────────────────────────

export interface StreamingPlayerProps {
  /** 完整 .oui 程序文本（语句自上而下流式送入）。 */
  program: string;
  /** 每语句间隔（ms），默认 300。 */
  intervalMs?: number;
  /** 挂载即自动播放（证据采集依赖）。 */
  autoStart?: boolean;
  /** 画布宽度（px）——几何可复现。 */
  width?: number | string;
  /** 渲染用组件库（默认主库；S3 用 verifyLibrary）。 */
  library?: Library;
  /** Query 工具路由（契约适配器 + 布局 mock 工具的合并表）。 */
  toolProvider?: Record<string, (args: Record<string, unknown>) => Promise<unknown>>;
  label?: string;
}

/**
 * StreamingPlayer —— 流式回放器：按语句逐段喂给 useOpenUIState。
 * 驱动方式与主页面 SSE 链路一致（response 前缀增长 + isStreaming 收流置 false），
 * 每段以 \n 结尾；全部语句送达后隔一个 interval 置 isStreaming=false（收流，
 * Query 开始真实取数）。
 */
export function StreamingPlayer({
  program,
  intervalMs = 300,
  autoStart = true,
  width = "100%",
  library = openuiLibrary,
  toolProvider,
  label,
}: StreamingPlayerProps) {
  const statements = useMemo(() => splitStatements(program), [program]);
  const [runId, setRunId] = useState(0);
  const [sent, setSent] = useState(0);
  const [tick, setTick] = useState(intervalMs);
  const [phase, setPhase] = useState<"idle" | "streaming" | "done">(autoStart ? "streaming" : "idle");

  useEffect(() => {
    if (phase !== "streaming") return;
    const id = window.setInterval(() => setSent((s) => Math.min(s + 1, statements.length)), tick);
    return () => window.clearInterval(id);
  }, [phase, tick, statements.length]);

  useEffect(() => {
    if (phase !== "streaming" || sent < statements.length) return;
    const id = window.setTimeout(() => setPhase("done"), tick);
    return () => window.clearTimeout(id);
  }, [phase, sent, statements.length, tick]);

  const replay = useCallback(() => {
    setSent(0);
    setPhase("streaming");
    setRunId((r) => r + 1); // 重挂 Renderer → 全新流式解析器
  }, []);

  const response = useMemo(
    () => (sent > 0 ? statements.slice(0, sent).join("\n") + "\n" : ""),
    [statements, sent],
  );
  const isStreaming = phase !== "done";

  return (
    <div data-streaming-player="" data-player-label={label ?? ""}>
      <div
        data-stream-state={phase}
        data-stream-sent={sent}
        data-stream-total={statements.length}
        style={{ display: "flex", flexDirection: "column", gap: 8 }}
      >
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", fontSize: 12, fontFamily: "ui-monospace, monospace", color: "#555" }}>
          <span data-stream-state-badge={phase}>▶ {phase}</span>
          <span>语句 {sent}/{statements.length}</span>
          <label>
            间隔{" "}
            <input
              type="range"
              min={50}
              max={1000}
              step={50}
              value={tick}
              onChange={(e) => setTick(Number(e.target.value))}
            />{" "}
            {tick}ms
          </label>
          <button type="button" className="demo-btn" onClick={replay}>
            ↻ 重播
          </button>
        </div>
        <ProbeScene label={label} width={width}>
          {/* Playwright 等 [data-stream-state="done"]；探针读 window.__probe。 */}
          <Renderer
            key={runId}
            response={response}
            library={library}
            isStreaming={isStreaming}
            toolProvider={toolProvider}
            onError={recordRendererErrors}
          />
        </ProbeScene>
      </div>
    </div>
  );
}
