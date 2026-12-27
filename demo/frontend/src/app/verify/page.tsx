/**
 * 统一验证页路由（/verify）—— server component。
 *
 * 与主页面（app/page.tsx）同一发现链路：每请求实时扫描 contracts/*.contract.json
 * （契约自动发现），注入 ScenarioInfo 列表 + 全部 Contract（画布契约适配器按 DSL
 * 工具名路由）+ demo/backend 基址（环境变量 TICKET_BACKEND，默认 3999）到
 * VerifyClient。布局验证场景（S1/S2/S3 + Demo 5/6/7/9 占位）由 VerifyClient 自带，
 * 数据仍经 demo/backend 通用 mock 端点（/api/v1/mock/<tool>）。
 */
import { VerifyClient } from "@/components/verify/VerifyClient";
import { DEFAULT_BACKEND_BASE, scenarioInfoOf } from "@/lib/contract";
import { discoverScenarios } from "@/lib/contract-registry";

export const dynamic = "force-dynamic";

export default async function VerifyPage() {
  const scenarios = await discoverScenarios();
  return (
    <VerifyClient
      initialScenarios={scenarios.map(scenarioInfoOf)}
      contracts={scenarios.map((s) => s.contract)}
      backendBase={process.env.TICKET_BACKEND ?? DEFAULT_BACKEND_BASE}
    />
  );
}
