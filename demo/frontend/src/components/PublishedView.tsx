"use client";

/**
 * 收藏页/大屏（/published/[id]）—— 同一份 DSL 的动态渲染（设计文档 v1.1 §10.4）。
 *
 * - toolProvider = 契约适配器（compileContract 生成的 y→x 投影代码），
 *   真实调用 demo/backend（默认 http://localhost:3999）；全部已发现契约的工具
 *   同时注册（Renderer 按 DSL 中 Query 的工具名自动路由）；rest.path 请求失败
 *   （如 404/连接失败）时适配器回落契约 fixture —— 无后端数据大屏仍可渲染；
 * - refreshInterval 周期轮询来自数据层模板（Query 第 4 参，契约注入 30s），
 *   后端数据时变 → 相邻轮询肉眼可见变化；
 * - 「最后刷新时间」角标随每次成功取数更新（含首查，两场景同样生效）；
 * - onError：结构化错误上屏（§12.1 的宿主侧兜底展示，不清空已渲染内容）。
 */
import { useMemo, useState } from "react";
import { Renderer } from "@openuidev/react-lang";
import { openuiLibrary } from "@openuidev/react-ui";
import { adaptersForBackend, type Contract } from "@/lib/contract";

export interface PublishedViewProps {
  id: string;
  title: string;
  dsl: string;
  publishedAt: number;
  contractVersion: number;
  projectionHash: string;
  /** 该 DSL 数据层引用的契约工具名（服务端按 DSL 路由，用于徽标展示）。 */
  tool: string;
  /** 全部已发现契约（server 侧扫描注入；适配器按 DSL 工具名自动路由）。 */
  contracts: Contract[];
  /** demo/backend REST 基址（server 侧读取环境变量后注入）。 */
  backendBase: string;
  /** 契约注入的轮询周期（秒）。 */
  refreshInterval: number;
}

interface ErrorBadge {
  code: string;
  message: string;
}

export function PublishedView(props: PublishedViewProps) {
  const {
    title,
    dsl,
    backendBase,
    refreshInterval,
    contractVersion,
    projectionHash,
    publishedAt,
    tool,
    contracts,
  } = props;

  const [lastRefresh, setLastRefresh] = useState<Date | null>(null);
  const [errors, setErrors] = useState<ErrorBadge[]>([]);

  const adapters = useMemo(() => adaptersForBackend(backendBase, contracts), [backendBase, contracts]);

  // 契约适配器 toolProvider：Query 的每次执行（首查 / 筛选变化 / 周期轮询）都走这里；
  // 每个契约工具各自包装 —— 角标在任一工具取数成功后更新。
  const toolProvider = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(adapters).map(([name, adapter]) => [
          name,
          async (args: Record<string, unknown>) => {
            const result = await adapter(args);
            setLastRefresh(new Date()); // 角标更新 = 一次真实取数完成
            return result;
          },
        ]),
      ),
    [adapters],
  );

  return (
    <main className="demo-published-page">
      <header className="demo-published-page__header">
        <a className="demo-btn" href="/">
          ← 返回对话
        </a>
        <h1 className="demo-published-page__title">{title}</h1>
        <div className="demo-published-page__badges">
          <span className="demo-badge demo-badge--live">
            ● 最后刷新 {lastRefresh ? lastRefresh.toLocaleTimeString("zh-CN", { hour12: false }) : "…"}
          </span>
          <span className="demo-badge">轮询 {refreshInterval}s</span>
          <span className="demo-badge">REST {backendBase}</span>
          <span className="demo-badge">工具 {tool}</span>
          <span className="demo-badge">
            契约 v{contractVersion} · {projectionHash}
          </span>
          <span className="demo-badge">
            固化于 {new Date(publishedAt).toLocaleString("zh-CN", { hour12: false })}
          </span>
        </div>
      </header>

      {errors.length > 0 && (
        <div
          role="alert"
          style={{
            margin: "12px 16px",
            padding: "10px 14px",
            border: "1px solid #fca5a5",
            borderRadius: 8,
            background: "#fef2f2",
            color: "#991b1b",
            fontSize: 13,
          }}
        >
          <strong>渲染/取数错误（§12.1 结构化上报）：</strong>
          {errors.map((e) => (
            <div key={e.code + e.message}>
              {e.code}: {e.message}
            </div>
          ))}
        </div>
      )}

      <div className="demo-published-page__render">
        <Renderer
          response={dsl}
          library={openuiLibrary}
          toolProvider={toolProvider}
          queryLoader={<span style={{ fontSize: 13, color: "#737373" }}>正在从 demo/backend 拉取数据…</span>}
          onError={(openUiErrors) =>
            setErrors(
              openUiErrors.map((e) => ({
                code: String(e.code ?? "error"),
                message: String(e.message ?? e),
              })),
            )
          }
        />
      </div>
    </main>
  );
}
