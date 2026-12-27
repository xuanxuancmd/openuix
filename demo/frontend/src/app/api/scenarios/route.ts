/**
 * GET /api/scenarios —— 契约自动发现（模拟数据自动识别体系的发现入口）。
 *
 * 每请求实时扫描 demo/frontend/contracts/*.contract.json（validateContract 校验，
 * 非法契约 console.warn 跳过；mtime 缓存复用编译产物）：人工把新契约文件
 * 放进目录后无需重启，下一个请求即可发现 —— 场景切换器挂载时 fetch 本接口
 * 渲染按钮组，新场景随之出现。
 *
 * 响应：{ scenarios: ScenarioInfo[] }（id=文件名、title、tool、描述、是否内置、
 * 轮询周期、契约版本指纹、字段清单、fixture）。
 */
import { NextResponse } from "next/server";
import { discoverScenarioInfos } from "@/lib/contract-registry";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  return NextResponse.json({ scenarios: await discoverScenarioInfos() });
}
