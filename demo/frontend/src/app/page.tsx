/**
 * 首页（server component）—— 契约自动发现入口（模拟数据自动识别体系）。
 *
 * 每次请求实时扫描 contracts/*.contract.json（validateContract 校验，非法契约
 * 跳过并 console.warn，不崩溃）：人工补充的模拟数据场景无需改代码、无需重启，
 * **刷新页面即出现在场景切换器**。发现的场景以可序列化的 ScenarioInfo 注入
 * HomeClient（客户端主体沿用既有 AgentInterface「左 1/3 对话 + 右画布」布局）。
 */
import { HomeClient } from "@/components/HomeClient";
import { scenarioInfoOf } from "@/lib/contract";
import { discoverScenarios } from "@/lib/contract-registry";

export const dynamic = "force-dynamic";

export default async function Page() {
  const scenarios = (await discoverScenarios()).map(scenarioInfoOf);
  return <HomeClient initialScenarios={scenarios} />;
}
