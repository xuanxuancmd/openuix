/**
 * POST /api/publish —— 固化闸门（设计文档 v1.1 §10.3）：
 *
 *   1. 按 DSL 中 Query 工具名在**发现列表**中自动路由到对应契约（每请求实时
 *      扫描 contracts/*.contract.json —— 工单/营收/库存/人工补充场景同一条路径）；
 *   2. contractVersion 必须与该契约当前版本一致；
 *   3. projectionHash 必须与该契约当前重算值一致（S12 契约漂移拦截）；
 *   4. validateLang 复检 fullDsl（S8：含注入数据层模板后的完整校验）；
 *   5. 全部通过 → 持久化为收藏（只存 DSL 文本 + 指纹，绝不存渲染 HTML）。
 */
import { NextResponse } from "next/server";
import { validateLang } from "@openuidev/lang-core";
import { projectionHash, scenarioForDsl } from "@/lib/contract";
import { discoverScenarios } from "@/lib/contract-registry";
import { addPublished } from "@/lib/published-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request): Promise<Response> {
  const body = (await req.json().catch(() => null)) as
    | { dsl?: unknown; contractVersion?: unknown; projectionHash?: unknown; title?: unknown }
    | null;

  if (!body || typeof body.dsl !== "string" || body.dsl.trim().length === 0) {
    return NextResponse.json({ error: "缺少 dsl（fullDsl 文本）" }, { status: 400 });
  }
  const title =
    typeof body.title === "string" && body.title.trim().length > 0
      ? body.title.trim().slice(0, 80)
      : "未命名看板";

  // 场景路由：按 DSL 中 Query 工具名在发现列表中选契约（契约自动发现）。
  // 发现列表为空（contracts/ 目录无有效契约）→ 503；未注册工具回落内置工单
  // 契约，仍然会被第 4 步 validateLang 拦下非法字段。
  const scenarios = await discoverScenarios();
  if (scenarios.length === 0) {
    return NextResponse.json(
      { error: "contracts/ 目录未发现任何有效契约场景，无法固化" },
      { status: 503 },
    );
  }
  const { contract, compiled } = scenarioForDsl(scenarios, body.dsl);

  // S12：契约版本与投影指纹必须与该场景当前契约一致
  if (body.contractVersion !== contract.contractVersion) {
    return NextResponse.json(
      {
        error: `契约版本不一致（工具 ${contract.tool}）：收到 ${String(body.contractVersion)}，当前 ${contract.contractVersion}，请重新生成后再固化`,
      },
      { status: 409 },
    );
  }
  if (body.projectionHash !== projectionHash(contract)) {
    return NextResponse.json(
      {
        error: `接口契约已变更（工具 ${contract.tool}，projectionHash ${String(body.projectionHash)} ≠ ${projectionHash(contract)}），请重新生成后再固化`,
      },
      { status: 409 },
    );
  }

  // S8：固化前复检（同一白名单校验器，校验含数据层模板的完整 DSL）
  const validation = validateLang(body.dsl, compiled.rules);
  if (!validation.ok) {
    return NextResponse.json(
      { error: "固化前复检未通过", errs: validation.errs },
      { status: 422 },
    );
  }

  const record = await addPublished({
    title,
    dsl: body.dsl,
    contractVersion: contract.contractVersion,
    projectionHash: projectionHash(contract),
  });
  return NextResponse.json(record, { status: 201 });
}
