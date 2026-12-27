/**
 * 契约类型与派生 —— demo/frontend 的宿主单一事实源接线（设计文档 v1.1 §5/§14.2）。
 *
 * contracts/*.contract.json 是唯一契约来源；场景注册表不再硬编码 —— 由
 * src/lib/contract-registry.ts（server 侧）扫描契约目录自动发现（模拟数据
 * 自动识别体系：人工只放契约 + mock 数据文件，不改代码、不重启，刷新页面
 * 即生效）。本模块是 client/server 共享的纯函数层（零 node:fs），负责：
 *   - 类型化编译：compileScenario 把一份契约走同一条 compileContract 管线（§15 多契约共存）；
 *   - curated fixture 覆盖：内置工单/营收场景保留精选样本（§5 F 注入点）；
 *   - projectionHash（§4.1 版本指纹：对 projection 做稳定序列化后 FNV-1a）；
 *   - 按 DSL 中工具名自动路由（收藏固化 / 收藏列表 / 大屏流程全场景通用）；
 *   - adaptersForBackend：指向真实后端的适配器表 + 请求失败回落契约 fixture；
 *   - ScenarioInfo：可序列化的场景发现投影（/api/scenarios 响应与 SSR 注入共用）。
 */
import {
  compileContract,
  type CompiledContract,
  type Contract,
  type RestAdapter,
  type RestFetch,
} from "@openuidev/lang-core";

export type { CompiledContract, Contract, RestAdapter, RestFetch };

/** 仓库外 REST 基址默认值（demo/backend 的纯业务 REST 服务，工单与营收端点同进程）。 */
export const DEFAULT_BACKEND_BASE = "http://localhost:3999";

/** demo/backend 与契约的时变轮询周期兜底值（秒），仅用于界面展示文案。 */
export const DEFAULT_REFRESH_INTERVAL_SECONDS = 30;

/**
 * 演示场景标识 = 契约文件名去掉 .contract.json（历史上曾硬编码为
 * "tickets" | "revenue"；契约自动发现后为任意合法文件名，如 "inventory"）。
 */
export type ScenarioId = string;

/** 一个场景的契约编译产物集合（契约 + compileContract 派生件）。 */
export interface ScenarioBundle {
  id: ScenarioId;
  contract: Contract;
  compiled: CompiledContract;
}

/**
 * 场景发现的可序列化投影：/api/scenarios 响应与 app/page.tsx SSR 注入
 * client 的同一形状（不含编译产物，可跨网络/组件边界传递）。
 */
export interface ScenarioInfo {
  id: ScenarioId;
  title: string;
  tool: string;
  description: string;
  builtIn: boolean;
  refreshInterval: number;
  contractVersion: number;
  projectionHash: string;
  /** 契约字段（x 侧，提问模板生成等展示用途）。 */
  fields: string[];
  /** 契约 fixture（草稿静态渲染的 stub 数据，§10.2 方案 B）。 */
  fixture: Record<string, unknown>;
}

/** 内置场景（随仓库发布的契约）与其排列顺序；其余发现的场景按文件名序追加。 */
export const BUILT_IN_SCENARIO_ORDER: ScenarioId[] = ["tickets", "revenue", "inventory"];

/** 内置场景的界面文案（切换器按钮标签；通用场景回落契约 title）。 */
export const BUILT_IN_SCENARIO_LABELS: Record<ScenarioId, string> = {
  tickets: "工单看板",
  revenue: "企业营收 BI",
  inventory: "库存看板",
};

/** 场景的界面标签：内置场景用精选文案，通用场景回落契约 title。 */
export function scenarioLabel(info: Pick<ScenarioInfo, "id" | "title">): string {
  return BUILT_IN_SCENARIO_LABELS[info.id] ?? info.title;
}

/**
 * 内置场景的精选草稿 fixture（§5 F 官方 CompileOptions.fixture 注入点）：
 * 比派生样本更贴近真实业务语义，键集合与派生形状（rows + 标量）严格一致。
 * 键为场景 id（契约文件名）——自动发现的内置场景仍走同一条 compileContract
 * 管线拿到精选样本，通用场景（人工补充）走派生 fixture。
 */
const CURATED_FIXTURES: Record<ScenarioId, Record<string, unknown>> = {
  revenue: {
    rows: [
      { month: "2026-11", segment: "saas", region: "华东", revenue: 210.4, orders: 18 },
      { month: "2026-12", segment: "cloud", region: "华北", revenue: 168.2, orders: 9 },
    ],
    totalRevenue: 378.6,
    totalOrders: 27,
    arpu: 140.22,
  },
};

/** 编译一份已通过 validateContract 的契约（内置场景可选 curated fixture 覆盖）。 */
export function compileScenario(id: ScenarioId, contract: Contract): ScenarioBundle {
  return {
    id,
    contract,
    compiled: compileContract(contract, { fixture: CURATED_FIXTURES[id] }),
  };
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
export function projectionHash(c: Contract): string {
  return fnv1a(canonicalJson(c.projection));
}

// ---------------------------------------------------------------------------
// 按 DSL 中工具名自动路由（§15 多契约共存，场景列表由调用方传入）
// ---------------------------------------------------------------------------

/** 从 DSL 文本里取第一个 Query("tool") 的工具名（无 Query 语句返回 null）。 */
const DSL_TOOL_RE = /Query\("([a-z][a-z0-9_]*)"/;

export function detectToolFromDsl(dsl: string): string | null {
  return DSL_TOOL_RE.exec(dsl)?.[1] ?? null;
}

/** 工具名 → 场景（按发现列表路由；未注册工具回落内置工单场景）。 */
export function scenarioForTool(list: ScenarioBundle[], tool: string | null): ScenarioBundle {
  const hit = list.find((bundle) => bundle.contract.tool === tool);
  if (hit) return hit;
  return list.find((bundle) => bundle.id === "tickets") ?? list[0];
}

/** DSL → 场景（收藏固化闸门 / 收藏页 refreshInterval / 画布摘要共用）。 */
export function scenarioForDsl(list: ScenarioBundle[], dsl: string): ScenarioBundle {
  return scenarioForTool(list, detectToolFromDsl(dsl));
}

/** 场景发现信息（ScenarioBundle → 可序列化投影，/api/scenarios 与 SSR 注入共用）。 */
export function scenarioInfoOf(bundle: ScenarioBundle): ScenarioInfo {
  const { contract, compiled } = bundle;
  return {
    id: bundle.id,
    title: contract.title,
    tool: contract.tool,
    description: `契约工具 ${contract.tool} · GET ${contract.rest.path} · 轮询 ${
      contract.modelView.refreshInterval ?? 0
    }s`,
    builtIn: BUILT_IN_SCENARIO_ORDER.includes(bundle.id),
    refreshInterval: contract.modelView.refreshInterval ?? 0,
    contractVersion: contract.contractVersion,
    projectionHash: projectionHash(contract),
    fields: contract.modelView.fields,
    fixture: compiled.fixture,
  };
}

/**
 * 构造指向真实后端的适配器表（收藏页 toolProvider 用）。
 *
 * 每份契约的适配器都注册：Renderer 按 DSL 中 Query 的工具名自动路由到
 * 对应契约的 y→x 投影（同一 compileContract 产物，仅注入传输基址）。
 * rest.path 请求失败（如 404/连接失败）时返回契约 fixture 并 console.warn
 * —— 保证无后端数据时大屏仍可渲染（§12.1 宿主侧兜底展示）。
 */
export function adaptersForBackend(backendBase: string, contracts: Contract[]): Record<string, RestAdapter> {
  const base = backendBase.replace(/\/+$/, "");
  const fetchImpl: RestFetch = (url, init) =>
    globalThis.fetch(`${base}${url}`, init as RequestInit) as unknown as Promise<{
      ok: boolean;
      status: number;
      json(): Promise<unknown>;
    }>;
  const out: Record<string, RestAdapter> = {};
  for (const contract of contracts) {
    const compiled = compileContract(contract, { fetch: fetchImpl });
    out[contract.tool] = async (args, token) => {
      try {
        return await compiled.adapter(args, token);
      } catch (err) {
        console.warn(
          `[contract] 工具 ${contract.tool} 的 REST 请求失败（${contract.rest.path}），回落契约 fixture 渲染：`,
          err instanceof Error ? err.message : err,
        );
        return compiled.fixture;
      }
    };
  }
  return out;
}

/** 契约关键信息的展示摘要（界面角标 / 管线报告共用；按场景取契约）。 */
export function contractSummary(bundle: ScenarioBundle) {
  const { contract } = bundle;
  return {
    tool: contract.tool,
    contractVersion: contract.contractVersion,
    projectionHash: projectionHash(contract),
    refreshInterval: contract.modelView.refreshInterval ?? 0,
    fields: contract.modelView.fields,
  };
}
