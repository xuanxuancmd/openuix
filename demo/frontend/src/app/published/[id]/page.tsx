/**
 * 收藏页/大屏路由（/published/[id]）—— server component：
 * 从固化存储读取 DSL 文本（只存文本 + 指纹，§10.3），把 demo/backend 基址与
 * 契约轮询周期注入客户端组件（环境变量 TICKET_BACKEND 运行时读取，默认 3999）。
 * 场景路由按 DSL 中 Query 工具名在**发现列表**中定位（契约自动发现：工单/
 * 营收/库存/人工补充场景同一条路径），全部已发现契约一并注入 PublishedView
 * 供适配器按工具名路由。
 */
import { notFound } from "next/navigation";
import { PublishedView } from "@/components/PublishedView";
import { DEFAULT_BACKEND_BASE, DEFAULT_REFRESH_INTERVAL_SECONDS, scenarioForDsl } from "@/lib/contract";
import { discoverScenarios } from "@/lib/contract-registry";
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

  // 每请求实时扫描契约目录（契约自动发现）；按 DSL 工具名路由到对应契约
  const scenarios = await discoverScenarios();
  if (scenarios.length === 0) notFound();
  const { contract } = scenarioForDsl(scenarios, record.dsl);

  return (
    <PublishedView
      id={record.id}
      title={record.title}
      dsl={record.dsl}
      publishedAt={record.publishedAt}
      contractVersion={record.contractVersion}
      projectionHash={record.projectionHash}
      tool={contract.tool}
      contracts={scenarios.map((s) => s.contract)}
      backendBase={process.env.TICKET_BACKEND ?? DEFAULT_BACKEND_BASE}
      refreshInterval={contract.modelView.refreshInterval ?? DEFAULT_REFRESH_INTERVAL_SECONDS}
    />
  );
}
