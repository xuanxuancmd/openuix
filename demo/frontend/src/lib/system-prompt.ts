/**
 * 系统提示词组装（server 侧，§6.2 官方管线投喂）。
 *
 *   system prompt = 官方 generateSystemPrompt({
 *     library,                                   // src/generated/spec.json（openuiLibrary.toSpec()）
 *     promptOptions: {
 *       tools: [契约派生 ToolSpec],                // toolSpecOf：inputSchema←states、outputSchema←projection
 *       toolExamples: [契约 toolExample],          // 与白名单同源
 *       additionalRules: [库官方规则…, 契约规则…],   // 契约规则置末（提示词尾部，约束最强）
 *       examples: [库官方静态示例…],               // 组件库自带 few-shot
 *       toolCalls: true, bindings: true,
 *     },
 *   })
 *
 * 其中契约侧 feed 全部来自 contractPromptOptions（源码版 lang-core 契约模块），
 * 与 buildContractSystemPrompt(c, artifacts, library) 单调用等价；这里额外叠加
 * 官方组件库自带的 examples/additionalRules（与官方 example 的组合方式一致）。
 *
 * 契约自动发现后提示词按场景对象组装（bundle 由 registry 扫描得到），缓存
 * 用 WeakMap 以 bundle 为键 —— 契约文件变更 → registry 重新编译出新 bundle
 * 对象 → 自动重建提示词；文件未变则复用（§6.2 注释：Call once server-side
 * and reuse per session）。
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  contractPromptOptions,
  generateSystemPrompt,
  type LibrarySpec,
  type SystemPromptOptions,
} from "@openuidev/lang-core";
import type { ScenarioBundle } from "./contract";

/** src/generated/spec.json 的形状（library 部分 + 可选 promptOptions）。 */
type GeneratedSpec = LibrarySpec & {
  promptOptions?: { examples?: string[]; additionalRules?: string[] };
};

const cached = new WeakMap<ScenarioBundle, string>();

/** 读取 esbuild 生成的组件库规格（gen:spec 产物；predev/prebuild 自动刷新）。 */
function loadLibrarySpec(): GeneratedSpec {
  const file = path.join(process.cwd(), "src", "generated", "spec.json");
  return JSON.parse(readFileSync(file, "utf8")) as GeneratedSpec;
}

/** 组装并按场景对象缓存系统提示词（官方 generateSystemPrompt + 契约投喂）。 */
export function buildSystemPrompt(bundle: ScenarioBundle): string {
  const hit = cached.get(bundle);
  if (hit) return hit;

  const { contract, compiled } = bundle;
  const { promptOptions: libOptions, ...library } = loadLibrarySpec();
  const contractOptions = contractPromptOptions(contract, compiled, library.root);

  const libExamples = libOptions?.examples ?? [];
  const libRules = libOptions?.additionalRules ?? [];

  const promptOptions: SystemPromptOptions = {
    ...contractOptions,
    ...(libExamples.length > 0 ? { examples: libExamples } : {}),
    additionalRules: [...libRules, ...(contractOptions.additionalRules ?? [])],
  };

  const prompt = generateSystemPrompt({ library, promptOptions });
  cached.set(bundle, prompt);
  return prompt;
}
