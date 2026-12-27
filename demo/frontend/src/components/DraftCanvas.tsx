"use client";

/**
 * 右侧画布（AgentInterface.Workspace 槽 Mode C 自绘）—— 草稿静态预览 + 收藏固化入口。
 *
 * - 草稿渲染：§10.2 方案 B —— 把契约 fixture 作为 stub toolProvider 传入
 *   Renderer（同一份 DSL、无网络副作用；方案 A = 对话流内 GenUIAssistantMessage
 *   默认不传 toolProvider，两侧机制均出自修订版文档）。场景列表由 SSR 注入
 *   （契约自动发现），按 DSL 中 Query 的工具名自动路由到对应契约的 fixture；
 * - 收藏固化：POST /api/publish {dsl, contractVersion, projectionHash}（服务端
 *   按 DSL 工具名路由到对应契约过固化闸门：S12 指纹 + S8 复检）；
 * - 收藏列表：GET /api/published，点击进入独立大屏 /published/[id]。
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { parseMessage, Renderer } from "@openuidev/react-lang";
import { openuiLibrary, useThread, type Message } from "@openuidev/react-ui";
import { detectToolFromDsl, type ScenarioInfo } from "@/lib/contract";

interface PublishedItem {
  id: string;
  title: string;
  dsl: string;
  contractVersion: number;
  projectionHash: string;
  publishedAt: number;
}

const ROOT_LINE = /(^|\n)\s*root\s*=/;

/** 从线程消息里取最新一段"像 Lang"的 assistant 内容（跳过协议标记后仍含 root =）。 */
function extractLatestDsl(messages: Message[]): string | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    if (!message || message.role !== "assistant") continue;
    const raw = typeof message.content === "string" ? message.content : "";
    const content = parseMessage(raw).content;
    if (ROOT_LINE.test(content)) return content.trim();
  }
  return null;
}

function formatTime(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export interface DraftCanvasProps {
  /** SSR 注入的已发现场景（契约自动发现；fixture 与固化指纹均来自该列表）。 */
  scenarios: ScenarioInfo[];
}

/**
 * 生成中状态条（问题 A 修复）：由线程流式状态（useThread isRunning）驱动。
 *
 * /api/chat 的真实 LLM 模式先在服务端等模型完整输出（OPENAI 兼容接口非流式调用，
 * 单轮可达约 1~2 分钟）才开始向浏览器发首字节 —— 等待期间画布毫无反馈，用户
 * 以为"卡住"。此状态条挂在画布头部与渲染区之间，给出"生成中 + 已等待秒数"的
 * 持续反馈；MOCK 模式因几乎瞬时生成，只短暂闪现。
 */
function GeneratingStatus({ active }: { active: boolean }) {
  const [seconds, setSeconds] = useState(0);

  // 每次进入生成态从 0 重新计时；离开时卸掉定时器（不积累句柄）
  useEffect(() => {
    if (!active) return;
    setSeconds(0);
    const timer = setInterval(() => setSeconds((s) => s + 1), 1_000);
    return () => clearInterval(timer);
  }, [active]);

  if (!active) return null;
  return (
    <div className="demo-canvas-pane__generating" role="status" aria-live="polite">
      <span className="demo-canvas-pane__generating-dot" aria-hidden />
      生成中…已等待 {seconds} 秒（等待模型响应，完成后画布逐语句生长）
    </div>
  );
}

export function DraftCanvas({ scenarios }: DraftCanvasProps) {
  const messages = useThread((s) => s.messages);
  // 问题 A：等待期间画布侧的"生成中"反馈（真实网关实测：看板任务单轮可超 120s 触发超时，
  // 期间 /api/chat 不发任何首字节）
  const isRunning = useThread((s) => s.isRunning);

  const dsl = useMemo(() => extractLatestDsl(messages), [messages]);
  // 场景路由：按草稿里 Query 的工具名在发现列表中定位（摘要角标 / 固化指纹同源）
  const info = useMemo(
    () => (dsl ? scenarios.find((s) => s.tool === detectToolFromDsl(dsl)) ?? scenarios[0] : scenarios[0]),
    [dsl, scenarios],
  );
  const summary = useMemo(
    () => ({
      tool: info?.tool ?? "(未发现场景)",
      contractVersion: info?.contractVersion ?? 0,
      projectionHash: info?.projectionHash ?? "-",
    }),
    [info],
  );

  const [items, setItems] = useState<PublishedItem[]>([]);
  const [publishing, setPublishing] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);

  // §10.2 方案 B：全部已发现契约的 fixture 作 stub provider —— 草稿静态渲染
  // （按 DSL 工具名路由；契约自动发现的新场景无需改动本组件即可参与）
  const fixtureProvider = useMemo(
    () => Object.fromEntries(scenarios.map((s) => [s.tool, async () => s.fixture])),
    [scenarios],
  );

  const refreshList = useCallback(async () => {
    try {
      const res = await fetch("/api/published", { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as { items?: PublishedItem[] };
        setItems(Array.isArray(data.items) ? data.items : []);
      }
    } catch {
      /* 列表加载失败不阻塞画布 */
    }
  }, []);

  useEffect(() => {
    void refreshList();
  }, [refreshList]);

  const publish = useCallback(async () => {
    if (!dsl) return;
    setPublishing(true);
    setPublishError(null);
    try {
      const lastUser = [...messages].reverse().find((m) => m?.role === "user");
      const title =
        (typeof lastUser?.content === "string" ? lastUser.content.trim() : "").slice(0, 60) ||
        "契约看板";
      const res = await fetch("/api/publish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dsl,
          title,
          contractVersion: summary.contractVersion,
          projectionHash: summary.projectionHash,
        }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(err?.error ?? `HTTP ${res.status}`);
      }
      await refreshList();
    } catch (err) {
      setPublishError(err instanceof Error ? err.message : String(err));
    } finally {
      setPublishing(false);
    }
  }, [dsl, messages, refreshList, summary.contractVersion, summary.projectionHash]);

  return (
    <aside className="demo-canvas-pane" aria-label="草稿画布">
      <header className="demo-canvas-pane__header">
        <h2 className="demo-canvas-pane__title">画布 · 草稿静态预览</h2>
        <span className="demo-canvas-pane__meta">
          fixture provider（§10.2 方案 B）· 契约 v{summary.contractVersion} · {summary.projectionHash} · {summary.tool}
        </span>
        <div className="demo-canvas-pane__actions">
          <button
            type="button"
            className="demo-btn demo-btn--primary"
            disabled={!dsl || !info || publishing}
            onClick={publish}
            title={dsl ? "固化闸门：契约指纹 + validateLang 复检通过后持久化" : "先生成一份草稿"}
          >
            {publishing ? "固化中…" : "★ 收藏固化"}
          </button>
        </div>
        {publishError && (
          <span className="demo-canvas-pane__meta" role="alert" style={{ color: "#b91c1c" }}>
            固化失败：{publishError}
          </span>
        )}
      </header>

      <GeneratingStatus active={isRunning} />

      <div className="demo-canvas-pane__render">
        {dsl ? (
          <Renderer response={dsl} library={openuiLibrary} toolProvider={fixtureProvider} />
        ) : (
          <div className="demo-canvas-pane__empty">
            <p style={{ margin: 0, fontWeight: 600 }}>画布待生成</p>
            <p style={{ margin: 0 }}>
              在左侧对话选择场景（契约自动发现：工单看板 / 企业营收 BI / 库存看板…或你补充的场景）并描述你想要的看板（试试快捷指令），
              AI 生成通过契约校验的 DSL 后，这里会以契约 fixture 静态渲染；点击「收藏固化」进入动态刷新大屏。
            </p>
          </div>
        )}
      </div>

      <section className="demo-canvas-pane__published">
        <h3>收藏（{items.length}）· 点击进入动态大屏</h3>
        {items.length === 0 ? (
          <p className="demo-canvas-pane__meta" style={{ margin: 0, fontStyle: "italic" }}>
            还没有收藏。固化第一份草稿后，这里会出现带「最后刷新时间」角标的动态页入口。
          </p>
        ) : (
          <ul className="demo-published-list">
            {items.map((item) => (
              <li key={item.id}>
                <a href={`/published/${item.id}`}>
                  <span>{item.title}</span>
                  <time dateTime={new Date(item.publishedAt).toISOString()}>
                    {formatTime(item.publishedAt)}
                  </time>
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>
    </aside>
  );
}
