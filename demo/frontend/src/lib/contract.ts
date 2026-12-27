/**
 * 契约加载与派生 —— demo/frontend 的宿主单一事实源接线（设计文档 v1.1 §5/§14.2）。
 *
 * contracts/*.contract.json 是唯一契约来源；本模块负责：
 *   - 类型化加载 + validateContract（server 与 client 共用，import 同一份 JSON）；
 *   - compileContract（源码版 @openuidev/lang-core link 依赖）；
 *   - 双场景注册表（工单 list_tickets + 企业营收 BI list_revenue）：
 *     同一 compileContract 管线零改动复用，仅多编译一份契约（§15 多契约共存）；
 *   - projectionHash（§4.1 版本指纹：对 projection 做稳定序列化后 FNV-1a）；
 *   - 按 DSL 中工具名自动路由（收藏固化 / 收藏列表 / 大屏流程两场景通用）；
 *   - 可选注入 fetch 传输（收藏页把契约相对路径拼到 demo/backend 绝对基址上）。
 */
import ticketsContractJson from "../../contracts/tickets.contract.json";
import revenueContractJson from "../../contracts/revenue.contract.json";
import {
  compileContract,
  validateContract,
  type CompiledContract,
  type Contract,
  type RestAdapter,
  type RestFetch,
} from "@openuidev/lang-core";

/** 仓库外 REST 基址默认值（demo/backend 的纯业务 REST 服务，工单与营收端点同进程）。 */
export const DEFAULT_BACKEND_BASE = "http://localhost:3999";

/** demo/backend 与契约的时变轮询周期兜底值（秒），仅用于界面展示文案。 */
export const DEFAULT_REFRESH_INTERVAL_SECONDS = 30;

/** 演示场景标识：工单看板 / 企业营收 BI。 */
export type ScenarioId = "tickets" | "revenue";

/** 一个场景的契约编译产物集合（契约 + compileContract 派生件）。 */
export interface ScenarioBundle {
  id: ScenarioId;
  contract: Contract;
  compiled: CompiledContract;
}

/** 契约对象（强类型视图；JSON 与 TS 类型由 CI/构建期校验保持一致）。 */
export const ticketContract = ticketsContractJson as unknown as Contract;
export const revenueContract = revenueContractJson as unknown as Contract;

/**
 * 营收场景草稿 fixture（§5 F 官方 CompileOptions.fixture 注入点）：
 * 比派生样本更贴近真实业务语义，键集合与派生形状（rows + 标量）严格一致。
 */
const REVENUE_FIXTURE = {
  rows: [
    { month: "2026-11", segment: "saas", region: "华东", revenue: 210.4, orders: 18 },
    { month: "2026-12", segment: "cloud", region: "华北", revenue: 168.2, orders: 9 },
  ],
  totalRevenue: 378.6,
  totalOrders: 27,
  arpu: 140.22,
};

/** 编译产物（无 fetch 注入：adapter 不指向任何后端，仅用 fixture/规则/模板）。 */
export const ticketCompiled: CompiledContract = compileContract(ticketContract);
export const revenueCompiled: CompiledContract = compileContract(revenueContract, {
  fixture: REVENUE_FIXTURE,
});

/** 双场景注册表：两份契约走同一条 compileContract 管线（零平行管线）。 */
export const SCENARIOS: Record<ScenarioId, ScenarioBundle> = {
  tickets: { id: "tickets", contract: ticketContract, compiled: ticketCompiled },
  revenue: { id: "revenue", contract: revenueContract, compiled: revenueCompiled },
};

export const SCENARIO_IDS: ScenarioId[] = ["tickets", "revenue"];

/** 解析请求里的场景参数（未知值一律回落工单场景，保持既有行为不变）。 */
export function scenarioOf(value: unknown): ScenarioId {
  return value === "revenue" ? "revenue" : "tickets";
}

/** 对一个值做稳定序列化（键全序排列），是 projectionHash 的序列化基础。 */
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`);
    return `{${entries.join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

/** FNV-1a 32 位哈希，hex 8 位。 */
function fnv1a(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/**
 * projectionHash —— 契约版本指纹（§4.1/§10.1/§10.3 S12）。
 * 只对 projection 计算：y→x 映射一变，历史 DSL 即视为过期，固化闸门拒绝。
 * client 与 server 用同一实现，保证两端算出的指纹可比较。
 */
export function projectionHash(c: Contract = ticketContract): string {
  return fnv1a(canonicalJson(c.projection));
}

// ---------------------------------------------------------------------------
// 按 DSL 中工具名自动路由（§15 多契约共存）
// ---------------------------------------------------------------------------

/** 从 DSL 文本里取第一个 Query("tool") 的工具名（数据层模板必然含此语句）。 */
const DSL_TOOL_RE = /Query\("([a-z][a-z0-9_]*)"/;

export function detectToolFromDsl(dsl: string): string {
  return DSL_TOOL_RE.exec(dsl)?.[1] ?? ticketContract.tool;
}

/** 工具名 → 场景（未注册工具回落工单场景）。 */
export function scenarioForTool(tool: string): ScenarioBundle {
  for (const bundle of Object.values(SCENARIOS)) {
    if (bundle.contract.tool === tool) return bundle;
  }
  return SCENARIOS.tickets;
}

/** DSL → 场景（收藏固化闸门 / 收藏页 refreshInterval / 画布摘要共用）。 */
export function scenarioForDsl(dsl: string): ScenarioBundle {
  return scenarioForTool(detectToolFromDsl(dsl));
}

/**
 * 构造指向真实 demo/backend 的适配器表（收藏页 toolProvider 用）。
 *
 * 两份契约的适配器都注册：Renderer 按 DSL 中 Query 的工具名自动路由到
 * 对应契约的 y→x 投影（同一 compileContract 产物，仅注入传输基址）。
 */
export function adaptersForBackend(backendBase: string): Record<string, RestAdapter> {
  const base = backendBase.replace(/\/+$/, "");
  const fetchImpl: RestFetch = (url, init) =>
    globalThis.fetch(`${base}${url}`, init as RequestInit) as unknown as Promise<{
      ok: boolean;
      status: number;
      json(): Promise<unknown>;
    }>;
  const out: Record<string, RestAdapter> = {};
  for (const { contract } of Object.values(SCENARIOS)) {
    out[contract.tool] = compileContract(contract, { fetch: fetchImpl }).adapter;
  }
  return out;
}

/** 校验（对导入的 JSON 做结构复核，构建期即暴露漂移）。 */
export const contractValidations: Record<ScenarioId, { ok: boolean; errs: string[] }> = {
  tickets: validateContract(ticketContract),
  revenue: validateContract(revenueContract),
};
for (const [id, v] of Object.entries(contractValidations)) {
  if (!v.ok) {
    throw new Error(`contracts/${id}.contract.json 无效: ${v.errs.join("; ")}`);
  }
}

/** 契约关键信息的展示摘要（界面角标 / 管线报告共用；按场景取契约）。 */
export function contractSummary(scenario: ScenarioId = "tickets") {
  const { contract } = SCENARIOS[scenario];
  return {
    tool: contract.tool,
    contractVersion: contract.contractVersion,
    projectionHash: projectionHash(contract),
    refreshInterval: contract.modelView.refreshInterval ?? 0,
    fields: contract.modelView.fields,
  };
}
