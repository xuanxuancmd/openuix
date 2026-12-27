// ─────────────────────────────────────────────────────────────────────────────
// REST contract module — public surface
// ─────────────────────────────────────────────────────────────────────────────

export { adapterFactory, compileContract, projectResponse } from "./compile";
export type {
  CompileOptions,
  CompiledContract,
  RestAdapter,
  RestFetch,
  RestFetchResponse,
} from "./compile";
export { stripDataLayer } from "./dsl";
export {
  buildContractSystemPrompt,
  contractPromptOptions,
  contractRules,
  toolSpecOf,
} from "./prompt";
export { editDistance, repair } from "./repair";
export type { RepairResult } from "./repair";
export { CONTRACT_JSON_SCHEMA, contractPaths, validateContract } from "./schema";
export type {
  Aliases,
  BackendSchema,
  Contract,
  ContractValidation,
  ModelState,
  ModelView,
  Projection,
  RestSpec,
  Rules,
} from "./schema";
export { checkBinding, extractMemberPaths, validateLang } from "./validate";
export type { LangValidation } from "./validate";
