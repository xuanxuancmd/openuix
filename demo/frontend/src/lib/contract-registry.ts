/**
 * 契约自动发现（server 侧，模拟数据自动识别体系）—— 扫描契约目录。
 *
 *   demo/frontend/contracts/*.contract.json
 *     → 逐个 validateContract 校验（非法契约 console.warn 跳过，不崩溃）
 *     → compileScenario 走同一条 compileContract 管线（§15 多契约共存）
 *     → mtime 缓存复用编译产物（文件未变不重复编译）。
 *
 * 每请求实时扫描：人工把新契约文件放进目录后**不需要重启、不需要改代码**，
 * 下一个请求（/api/scenarios、首页 SSR、/api/chat）即可发现新场景。
 * 本模块只在 Node server 侧使用（node:fs）；client 侧通过 /api/scenarios
 * 或 SSR 注入的 ScenarioInfo 获得同一份发现结果。
 */
import { promises as fs } from "node:fs";
import path from "node:path";
import { validateContract, type Contract } from "@openuidev/lang-core";
import {
  BUILT_IN_SCENARIO_ORDER,
  compileScenario,
  scenarioInfoOf,
  type ScenarioBundle,
  type ScenarioId,
  type ScenarioInfo,
} from "./contract";

/** 契约目录：demo/frontend/contracts（Next server 的 process.cwd() 即 demo/frontend）。 */
const CONTRACTS_DIR = path.join(process.cwd(), "contracts");

/** 契约文件后缀（场景 id = 文件名去掉该后缀）。 */
const CONTRACT_SUFFIX = ".contract.json";

/** 单个契约文件的 mtime 缓存条目（文件未变则复用编译产物）。 */
interface CacheEntry {
  mtimeMs: number;
  size: number;
  bundle: ScenarioBundle;
}

const bundleCache = new Map<ScenarioId, CacheEntry>();

/** 场景排序：内置场景按 BUILT_IN_SCENARIO_ORDER 在前，其余按文件名序追加。 */
function scenarioRank(id: ScenarioId): number {
  const idx = BUILT_IN_SCENARIO_ORDER.indexOf(id);
  return idx === -1 ? BUILT_IN_SCENARIO_ORDER.length : idx;
}

/**
 * 扫描契约目录并编译全部场景（每请求实时调用；mtime 缓存复用编译产物）。
 * 目录不存在 / 单个契约非法都不会抛出 —— 前者返回空列表，后者 console.warn
 * 跳过（保证一个坏契约不影响其余场景与整个应用的可用性）。
 */
export async function discoverScenarios(): Promise<ScenarioBundle[]> {
  let files: string[] = [];
  try {
    files = await fs.readdir(CONTRACTS_DIR);
  } catch {
    return []; // 目录不存在 → 空场景列表（页面/接口各自兜底）
  }

  const out: ScenarioBundle[] = [];
  for (const file of files.filter((f) => f.endsWith(CONTRACT_SUFFIX)).sort()) {
    const full = path.join(CONTRACTS_DIR, file);
    const id = file.slice(0, -CONTRACT_SUFFIX.length);
    try {
      const stat = await fs.stat(full);
      if (!stat.isFile()) continue;

      const hit = bundleCache.get(id);
      if (hit && hit.mtimeMs === stat.mtimeMs && hit.size === stat.size) {
        out.push(hit.bundle); // 文件未变：复用编译产物
        continue;
      }

      const contract = JSON.parse(await fs.readFile(full, "utf8")) as Contract;
      const validation = validateContract(contract);
      if (!validation.ok) {
        console.warn(`[contracts] ${file} 未通过 validateContract，已跳过：${validation.errs.join("; ")}`);
        bundleCache.delete(id); // 失效缓存（可能是被改坏的既有契约）
        continue;
      }

      const bundle = compileScenario(id, contract);
      bundleCache.set(id, { mtimeMs: stat.mtimeMs, size: stat.size, bundle });
      out.push(bundle);
    } catch (err) {
      console.warn(`[contracts] ${file} 加载失败，已跳过：${err instanceof Error ? err.message : err}`);
    }
  }

  out.sort((a, b) => {
    const ra = scenarioRank(a.id);
    const rb = scenarioRank(b.id);
    return ra !== rb ? ra - rb : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
  return out;
}

/** 场景发现信息列表（/api/scenarios 响应与 SSR 注入共用的可序列化投影）。 */
export async function discoverScenarioInfos(): Promise<ScenarioInfo[]> {
  return (await discoverScenarios()).map(scenarioInfoOf);
}
