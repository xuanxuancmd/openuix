/**
 * 收藏页/大屏路由（/published/[id]）—— server component：
 * 从固化存储读取 DSL 文本（只存文本 + 指纹，§10.3），把 demo/backend 基址与
 * 契约轮询周期注入客户端组件（环境变量 TICKET_BACKEND 运行时读取，默认 3999）。
 * 轮询周期按 DSL 中 Query 工具名路由到对应契约（工单/营收均 30s）。
 */
import { notFound } from "next/navigation";
import { PublishedView } from "@/components/PublishedView";
import { DEFAULT_BACKEND_BASE, DEFAULT_REFRESH_INTERVAL_SECONDS, scenarioForDsl } from "@/lib/contract";
import { getPublished } from "@/lib/published-store";

export const dynamic = "force-dynamic";

export default async function PublishedPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const record = await getPublished(id);
  if (!record) notFound();

  // 按 DSL 工具名路由：工单 list_tickets / 营收 list_revenue（各自契约的轮询周期）
  const { contract } = scenarioForDsl(record.dsl);

  return (
    <PublishedView
      id={record.id}
      title={record.title}
      dsl={record.dsl}
      publishedAt={record.publishedAt}
      contractVersion={record.contractVersion}
      projectionHash={record.projectionHash}
      tool={contract.tool}
      backendBase={process.env.TICKET_BACKEND ?? DEFAULT_BACKEND_BASE}
      refreshInterval={contract.modelView.refreshInterval ?? DEFAULT_REFRESH_INTERVAL_SECONDS}
    />
  );
}
