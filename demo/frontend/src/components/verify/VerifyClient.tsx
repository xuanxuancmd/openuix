"use client";

/**
 * 统一验证页客户端主体（/verify）——「左侧 LUI + 右画布」复用主页面形态。
 *
 * 左 LUI：场景下拉框（分组：数据场景（既有）｜布局验证场景（新增））+ 场景卡
 *   （数据场景 = starters 快捷指令，走主页面同款 /api/chat 生成链路；布局
 *   场景 = 变体按钮，加载 crafted 程序）+ 播放控制（间隔/重播，在画布头部）
 *   + 探针与错误读数面板（window.__probe 实时投影）。
 * 右画布：StreamingPlayer —— 与主页面相同的渲染链路（Renderer + openuiLibrary/
 *   verifyLibrary + toolProvider），流式播放 .oui 程序；数据场景的 Query 走契约
 *   适配器（真实 REST），布局场景的 Query 走通用 mock 端点（demo/backend）。
 *
 * 数据场景（工单看板 / 企业营收 BI / 库存看板…）= GET /api/scenarios 实时发现
 * 的契约场景，原样接入：选场景 → 点快捷指令 → /api/chat（MOCK 或真实 LLM，
 * 契约管线：剥离/修复/校验）→ SSE 流 → 提取 fullDsl → 画布流式回放（数据来自
 * 后台 REST 轮询/筛选）。布局验证场景 = 本页 crafted 程序（数据仍来自后台
 * mock 端点，见 verifyTestkit.mockToolProvider）。
 */
import { useCallback, useEffect, useMemo, useState, type CSSProperties } from "react";
import {
  adaptersForBackend,
  scenarioLabel,
  type Contract,
  type ScenarioInfo,
} from "@/lib/contract";
import { starterList } from "@/lib/starters";
import {
  mockToolProvider,
  StreamingPlayer,
  verifyLibrary,
  type ProbeErrorEntry,
  type ProbeResizeEntry,
} from "./verifyTestkit";
import { openuiLibrary } from "@openuidev/react-ui";

// ─── 布局验证场景定义 ────────────────────────────────────────────────────────

const S1_PROGRAM = `root = Stack([barCard, pieCard], "row", "l")
layoutdata = Query("list_layout_bar_pie", {}, {months: [], revenues: [], channels: [], shares: []}, 30)
barCard = Card([barHeader, barChart], "card")
barHeader = CardHeader("月度营收", "2026 年 12 个月 · 万元")
barChart = BarChart(layoutdata.months, [barSeries], "grouped", "月份", "营收（万元）")
barSeries = Series("营收", layoutdata.revenues)
pieCard = Card([pieHeader, pieChart], "card")
pieHeader = CardHeader("渠道占比", "近 30 天新增客户来源")
pieChart = PieChart(layoutdata.channels, layoutdata.shares, "pie")`;

const S2_PROGRAM = `root = Stack([denseCard], "column")
densitydata = Query("list_layout_density", {}, {cities: [], signups: []}, 30)
denseCard = Card([denseHeader, denseBar], "card")
denseHeader = CardHeader("城市日注册量", "30 个城市 · 密度边界")
denseBar = BarChart(densitydata.cities, [densitySeries], "grouped", "城市", "注册量")
densitySeries = Series("注册量", densitydata.signups)`;

const S3_VIOLATION_PROGRAM = `root = Stack([intro, loosePanel], "column", "m")
affinitydata = Query("list_layout_affinity", {}, {title: "", note: "", steps: []}, 30)
intro = TextContent("违规嵌套：ChartPanel 裸挂在 root Stack 下（allowedParents: Card）", "small-heavy")
loosePanel = ChartPanel(affinitydata.title, affinitydata.note, affinitydata.steps)`;

const S3_COMPLIANT_PROGRAM = `root = Stack([wrapperCard], "column", "m")
affinitydata = Query("list_layout_affinity", {}, {title: "", note: "", steps: []}, 30)
wrapperCard = Card([cardHead, nestedPanel], "card")
cardHead = CardHeader("合规嵌套", "ChartPanel 在允许的父组件 Card 内")
nestedPanel = ChartPanel(affinitydata.title, affinitydata.note, affinitydata.steps)`;

interface LayoutVariant {
  label: string;
  program: string;
}

interface LayoutScenario {
  /** 下拉框值（"layout:<id>"）。 */
  id: string;
  /** 下拉框显示名（≤10 字，主名 + 括号备注验证点）。 */
  label: string;
  detail: string;
  tool: string;
  variants: LayoutVariant[];
  /** 占位场景（后续 Demo 落地后启用）。 */
  disabled?: boolean;
}

/** 布局验证场景清单（新增组；Demo 5/6/7/9 为禁用占位）。 */
const LAYOUT_SCENARIOS: LayoutScenario[] = [
  {
    id: "s1",
    label: "柱饼同行（留白治理）",
    detail:
      'root = Stack([barCard, pieCard], "row")：柱图 12 个月营收 + 饼图 8 渠道占比（数据 Query /api/v1/mock/list_layout_bar_pie）。验证半宽槽内方形饼的留白 —— Demo 4（饼图 aspect 契约）前置。',
    tool: "list_layout_bar_pie",
    variants: [{ label: "▶ 播放程序", program: S1_PROGRAM }],
  },
  {
    id: "s2",
    label: "30类目（密度降级）",
    detail:
      "BarChart 30 个城市类目（数据 Query /api/v1/mock/list_layout_density）。当前无密度守卫：30 类照常挤成柱、无表格回退 —— Demo 2（密度降级）前置。",
    tool: "list_layout_density",
    variants: [{ label: "▶ 播放程序", program: S2_PROGRAM }],
  },
  {
    id: "s3",
    label: "违规嵌套（关系校验）",
    detail:
      'ChartPanel（allowedParents: ["Card"]，verifyTestkit 扩展库）违规版裸挂 root Stack、对照版放进 Card。关系层已合入：违规版预期被剔除并在错误面板出现 UNALLOWED_PARENT —— Demo 1（亲和性拦截）。',
    tool: "list_layout_affinity",
    variants: [
      { label: "▶ 违规版：裸挂 Stack", program: S3_VIOLATION_PROGRAM },
      { label: "▶ 对照版：放进 Card", program: S3_COMPLIANT_PROGRAM },
    ],
  },
  {
    id: "demo5",
    label: "升格判定（双模式）",
    detail: "Demo 5 占位：flow→grid auto 升格判据（阶段 2 落地后启用）。",
    tool: "",
    variants: [],
    disabled: true,
  },
  {
    id: "demo6",
    label: "声明槽位（零跳动）",
    detail: "Demo 6 占位：声明槽位预留 + 原地升级（阶段 2 落地后启用）。",
    tool: "",
    variants: [],
    disabled: true,
  },
  {
    id: "demo7",
    label: "行平衡（补列）",
    detail: "Demo 7 占位：fillLines 行内补列 + autoplace（阶段 2 落地后启用）。",
    tool: "",
    variants: [],
    disabled: true,
  },
  {
    id: "demo9",
    label: "场景模板（填空）",
    detail: "Demo 9 占位：场景模板层洞填充（阶段 2 落地后启用）。",
    tool: "",
    variants: [],
    disabled: true,
  },
];

/** 布局场景的数据端点工具名集合（mockToolProvider 注册用）。 */
const LAYOUT_TOOLS = ["list_layout_bar_pie", "list_layout_density", "list_layout_affinity"];

// ─── 主组件 ──────────────────────────────────────────────────────────────────

export interface VerifyClientProps {
  /** /api/scenarios 实时发现的契约场景（SSR 注入；数据场景组）。 */
  initialScenarios: ScenarioInfo[];
  /** 全部已发现契约（契约适配器按 DSL 工具名路由，与主页面收藏页同源）。 */
  contracts: Contract[];
  /** demo/backend REST 基址（环境变量 TICKET_BACKEND，默认 http://localhost:3999）。 */
  backendBase: string;
}

interface ProbeView {
  resizeCount: number;
  domCount: number;
  errors: ProbeErrorEntry[];
  resizeTail: ProbeResizeEntry[];
  domTail: Array<{ t: number; target: string; order: string }>;
}

const EMPTY_PROBE_VIEW: ProbeView = { resizeCount: 0, domCount: 0, errors: [], resizeTail: [], domTail: [] };

export function VerifyClient({ initialScenarios, contracts, backendBase }: VerifyClientProps) {
  const [selection, setSelection] = useState<string>(
    initialScenarios[0] ? `data:${initialScenarios[0].id}` : "layout:s1",
  );
  const [program, setProgram] = useState<string | null>(null);
  const [programNote, setProgramNote] = useState<string>("");
  const [runKey, setRunKey] = useState(0);
  const [generating, setGenerating] = useState(false);
  const [probeView, setProbeView] = useState<ProbeView>(EMPTY_PROBE_VIEW);

  const isLayout = selection.startsWith("layout:");
  const layoutScenario = LAYOUT_SCENARIOS.find((s) => `layout:${s.id}` === selection) ?? null;
  const dataScenarioId = selection.startsWith("data:") ? selection.slice(5) : "";
  const dataScenario = initialScenarios.find((s) => s.id === dataScenarioId) ?? null;

  // 画布 toolProvider：契约适配器（数据场景，真实 REST + 失败回落 fixture）
  // + 布局 mock 工具（通用 mock 端点）—— Renderer 按 Query 工具名自动路由。
  const toolProvider = useMemo(() => {
    const wrapped: Record<string, (args: Record<string, unknown>) => Promise<unknown>> = {};
    for (const [name, adapter] of Object.entries(adaptersForBackend(backendBase, contracts))) {
      wrapped[name] = async (args) => adapter(args);
    }
    return { ...wrapped, ...mockToolProvider(backendBase, LAYOUT_TOOLS) };
  }, [backendBase, contracts]);

  // S3 用扩展库（ChartPanel），其余用主库。
  const activeLibrary = isLayout && layoutScenario?.id === "s3" ? verifyLibrary : openuiLibrary;

  // 数据场景的 starters（主页面同款生成）。
  const starters = useMemo(
    () => (dataScenario ? starterList(initialScenarios, dataScenario.id) : []),
    [initialScenarios, dataScenario],
  );

  // 探针读数面板：500ms 轮询 window.__probe。
  useEffect(() => {
    const id = window.setInterval(() => {
      const p = window.__probe;
      if (!p) return;
      setProbeView({
        resizeCount: p.resizeLog.length,
        domCount: p.domOrder.length,
        errors: p.errors.slice(-8),
        resizeTail: p.resizeLog.slice(-6),
        domTail: p.domOrder.slice(-4).map((e) => ({ t: e.t, target: e.target, order: e.order.join(" ; ") })),
      });
    }, 500);
    return () => window.clearInterval(id);
  }, []);

  /** 主页面同款生成链路：快捷指令 → POST /api/chat（契约管线 + MOCK/真实 LLM）
   *  → AG-UI SSE 流 → 提取 generated-dsl 分段全文 → 画布流式回放。 */
  const generateAndPlay = useCallback(
    async (prompt: string, scenarioId: string) => {
      setGenerating(true);
      setProgramNote("生成中…");
      try {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ messages: [{ role: "user", content: prompt }], scenario: scenarioId }),
        });
        if (!res.ok || !res.body) {
          const text = await res.text().catch(() => "");
          throw new Error(`HTTP ${res.status}${text ? `：${text.slice(0, 200)}` : ""}`);
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let dsl = "";
        let summary = "";
        let messageId: string | null = null;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let boundary: number;
          while ((boundary = buffer.indexOf("\n\n")) >= 0) {
            const raw = buffer.slice(0, boundary);
            buffer = buffer.slice(boundary + 2);
            if (!raw.startsWith("data: ")) continue;
            let event: Record<string, unknown>;
            try {
              event = JSON.parse(raw.slice(6));
            } catch {
              continue; // 非 JSON 行跳过
            }
            if (event["type"] === "TEXT_MESSAGE_START") messageId = String(event["messageId"] ?? "");
            else if (event["type"] === "TEXT_MESSAGE_CHUNK") {
              const delta = String(event["delta"] ?? "");
              if (messageId === "generated-dsl") dsl += delta;
              else if (messageId) summary += delta;
            } else if (event["type"] === "RUN_ERROR") {
              throw new Error(String(event["message"] ?? "生成失败"));
            }
          }
        }
        if (dsl.trim()) {
          setProgramNote(summary.trim() || "契约管线生成完成");
          setProgram(dsl.trim());
          setRunKey((k) => k + 1);
        } else {
          setProgramNote(`生成未产出 DSL：${summary.trim() || "（无 fullDsl 分段）"}`);
        }
      } catch (err) {
        setProgramNote(`生成失败：${err instanceof Error ? err.message : String(err)}`);
      } finally {
        setGenerating(false);
      }
    },
    [],
  );

  /** 布局场景变体：直接加载 crafted 程序到画布。 */
  const playLayoutVariant = useCallback((variant: LayoutVariant) => {
    setProgramNote(variant.label);
    setProgram(variant.program);
    setRunKey((k) => k + 1);
  }, []);

  const sectionTitleStyle: CSSProperties = {
    fontSize: 12,
    fontWeight: 600,
    letterSpacing: "0.02em",
    color: "#666",
    margin: 0,
  };

  return (
    <div style={{ display: "flex", height: "100vh", overflow: "hidden", fontSize: 14 }}>
      {/* ── 左 LUI：场景选择 + 场景卡 + 探针读数 ── */}
      <aside
        style={{
          width: 400,
          flexShrink: 0,
          borderRight: "1px solid #e2e2e2",
          padding: 16,
          overflowY: "auto",
          display: "flex",
          flexDirection: "column",
          gap: 14,
          background: "#fbfbfa",
        }}
      >
        <header>
          <h1 style={{ fontSize: 18, margin: "0 0 4px" }}>流式组合验证台</h1>
          <p style={{ fontSize: 12, color: "#777", margin: 0 }}>
            research/streaming-composition · 证据采集（BEFORE/AFTER 对照）· REST {backendBase}
          </p>
        </header>

        <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <span style={sectionTitleStyle}>场景（全部验证共用此页）</span>
          <select
            value={selection}
            onChange={(e) => {
              setSelection(e.target.value);
              setProgram(null);
              setProgramNote("");
            }}
            style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid #ccc", background: "#fff" }}
          >
            <optgroup label="数据场景（既有）">
              {initialScenarios.map((s) => (
                <option key={s.id} value={`data:${s.id}`}>
                  {scenarioLabel(s)}
                </option>
              ))}
            </optgroup>
            <optgroup label="布局验证场景（新增）">
              {LAYOUT_SCENARIOS.map((s) => (
                <option key={s.id} value={`layout:${s.id}`} disabled={s.disabled}>
                  {s.label}
                  {s.disabled ? "（占位）" : ""}
                </option>
              ))}
            </optgroup>
          </select>
        </label>

        {/* 场景卡（starters 风格） */}
        <section style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <h2 style={sectionTitleStyle}>
            {isLayout ? "场景说明 · 操作" : "快捷指令（主页面同款生成链路）"}
          </h2>
          {isLayout && layoutScenario ? (
            <div
              style={{
                border: "1px solid #ddd",
                borderRadius: 10,
                padding: 12,
                background: "#fff",
                display: "flex",
                flexDirection: "column",
                gap: 10,
              }}
            >
              <div style={{ fontWeight: 600 }}>{layoutScenario.label}</div>
              <p style={{ margin: 0, fontSize: 12, color: "#555", whiteSpace: "pre-wrap" }}>
                {layoutScenario.detail}
              </p>
              {layoutScenario.tool ? (
                <code style={{ fontSize: 11, color: "#2563eb" }}>GET {backendBase}/api/v1/mock/{layoutScenario.tool}</code>
              ) : null}
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {layoutScenario.variants.map((v) => (
                  <button key={v.label} type="button" className="demo-btn demo-btn--primary" onClick={() => playLayoutVariant(v)}>
                    {v.label}
                  </button>
                ))}
                {layoutScenario.disabled ? (
                  <span style={{ fontSize: 12, color: "#999" }}>后续 Demo 落地后启用</span>
                ) : null}
              </div>
            </div>
          ) : dataScenario ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {starters.map((starter) => (
                <button
                  key={starter.prompt}
                  type="button"
                  className="demo-btn"
                  disabled={generating}
                  title={starter.prompt}
                  onClick={() => void generateAndPlay(starter.prompt, dataScenario.id)}
                >
                  {starter.displayText}
                </button>
              ))}
            </div>
          ) : null}
          {programNote ? (
            <p
              role="status"
              style={{ margin: 0, fontSize: 12, color: generating ? "#92400e" : "#555", whiteSpace: "pre-wrap" }}
            >
              {generating ? "⏳ " : "ℹ️ "}
              {programNote}
            </p>
          ) : null}
        </section>

        {/* 探针与错误读数面板 */}
        <section style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <h2 style={sectionTitleStyle}>观测探针 window.__probe（实时）</h2>
          <div
            style={{
              border: "1px solid #ddd",
              borderRadius: 10,
              padding: 10,
              background: "#fff",
              fontFamily: "ui-monospace, monospace",
              fontSize: 11,
              display: "flex",
              flexDirection: "column",
              gap: 6,
            }}
          >
            <div data-probe-panel="">
              resizeLog {probeView.resizeCount} 条 · domOrder {probeView.domCount} 条 · errors {probeView.errors.length} 条
            </div>
            {probeView.errors.length > 0 ? (
              <div style={{ color: "#b91c1c", display: "flex", flexDirection: "column", gap: 2 }}>
                {probeView.errors.map((e, i) => (
                  <div key={i}>
                    [{e.source}/{e.code}] {e.message}
                    {e.component ? `（${e.component}${e.statementId ? ` · ${e.statementId}` : ""}）` : ""}
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ color: "#16a34a" }}>errors 空（无解析/渲染错误）</div>
            )}
            <div style={{ borderTop: "1px dashed #e5e5e5", paddingTop: 6 }}>
              <strong>resizeLog 尾部：</strong>
              {probeView.resizeTail.length === 0 ? "（暂无）" : ""}
              {probeView.resizeTail.map((e, i) => (
                <div key={i}>
                  t={e.t} {e.tag} {Math.round(e.w)}×{Math.round(e.h)}
                </div>
              ))}
            </div>
            <div>
              <strong>domOrder 尾部：</strong>
              {probeView.domTail.length === 0 ? "（暂无）" : ""}
              {probeView.domTail.map((e, i) => (
                <div key={i} style={{ overflowWrap: "anywhere" }}>
                  t={e.t} {e.target}: {e.order.slice(0, 160)}
                  {e.order.length > 160 ? "…" : ""}
                </div>
              ))}
            </div>
          </div>
        </section>
      </aside>

      {/* ── 右画布：与主页面相同的渲染链路，流式播放 .oui 程序 ── */}
      <main
        style={{
          flex: 1,
          overflow: "auto",
          padding: 18,
          background: "#f4f4f2",
        }}
      >
        {program ? (
          <StreamingPlayer
            key={runKey}
            program={program}
            library={activeLibrary}
            toolProvider={toolProvider}
            width={1200}
            label={selection}
            autoStart
          />
        ) : (
          <div style={{ color: "#888", maxWidth: 560, margin: "48px auto", textAlign: "center" }}>
            <p style={{ fontSize: 16, fontWeight: 600 }}>画布待选择</p>
            <p>
              左侧选择场景：数据场景点快捷指令（走主页面同款 /api/chat 生成链路）；布局验证场景点变体按钮，
              程序将按语句流式回放（间隔可调），探针读数实时更新。
            </p>
          </div>
        )}
      </main>
    </div>
  );
}
