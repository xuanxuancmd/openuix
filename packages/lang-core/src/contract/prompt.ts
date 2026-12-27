// ─────────────────────────────────────────────────────────────────────────────
// Contract → official prompt pipeline (§6.2)
//
// The contract feeds the official generateSystemPrompt pipeline — it never builds
// a parallel prompt system. lang-core is the bottom-most package: the component
// library is injected by the caller (dependency inversion — no react-ui import).
// ─────────────────────────────────────────────────────────────────────────────

import {
  generateSystemPrompt,
  type LibrarySpec,
  type SystemPromptOptions,
  type ToolSpec,
} from "../parser/prompt";
import type { CompiledContract } from "./compile";
import { contractPaths, resolveBackendType, scalarEntries, type Contract } from "./schema";

/**
 * Contract → ToolSpec: inputSchema derives from modelView.states (options become
 * the enum), outputSchema from the projection shape with backendSchema types
 * backfilled through the y paths. Only x names appear — never backend names (§6.1).
 */
export function toolSpecOf(c: Contract): ToolSpec {
  const mv = c.modelView;

  // inputSchema: one input per filter state
  const inputProps: Record<string, unknown> = {};
  for (const [key, state] of Object.entries(mv.states)) {
    const prop: Record<string, unknown> = { type: state.type };
    if (state.options?.length) prop.enum = state.options.map((o) => o[0]);
    inputProps[key] = prop;
  }

  // outputSchema: row fields typed by backfilling backendSchema through the projection
  const rowProps: Record<string, unknown> = {};
  for (const [x, yPath] of Object.entries(c.projection.rows)) {
    const type = resolveBackendType(c.backendSchema, yPath);
    rowProps[x] = type ? { type } : {};
  }
  const scalarProps: Record<string, unknown> = {};
  for (const [x, yPath] of scalarEntries(c.projection)) {
    const type = resolveBackendType(c.backendSchema, yPath);
    scalarProps[x] = type ? { type } : {};
  }

  return {
    name: c.tool,
    description: c.title,
    inputSchema: {
      type: "object",
      properties: inputProps,
      required: Object.keys(mv.states),
    },
    outputSchema: {
      type: "object",
      required: ["rows", ...Object.keys(scalarProps)],
      properties: {
        rows: {
          type: "array",
          items: { type: "object", required: mv.fields, properties: rowProps },
        },
        ...scalarProps,
      },
    },
    annotations: { readOnlyHint: true },
  };
}

/**
 * Contract → additionalRules (§6.2): the field whitelist and the data-layer ban.
 * The whitelist comes from the compiled `paths` — the same source validateLang
 * checks — so rules and whitelist can never drift (§6.1 同源).
 */
export function contractRules(
  c: Contract,
  artifacts?: Pick<CompiledContract, "paths">,
  rootName?: string,
): string[] {
  const mv = c.modelView;
  const fieldList = [...(artifacts?.paths ?? contractPaths(c))].join(" | ");
  const stateNames = Object.keys(mv.states)
    .map((k) => `$${k}`)
    .join("、");
  return [
    // S1 ban — overrides the official Data Workflow teaching that the model writes
    // its own Query statements; the validator strips and detects the rest (§8)
    stateNames
      ? `数据层已由系统注入：不要输出任何 Query(...)、Mutation(...) 语句，也不要声明 ${stateNames} 等 $变量；直接引用已注入的变量与字段`
      : `数据层已由系统注入：不要输出任何 Query(...)、Mutation(...) 语句，也不要声明任何 $变量；直接引用已注入的变量与字段`,
    `只允许引用这些字段路径，一字不差，不得增删改字母：${fieldList}`,
    `禁止使用后端字段名、近义词、缩写或复数变体；禁止编造工具名、接口地址、请求参数名`,
    rootName
      ? `root = ${rootName}(...) 必须是第一条语句（官方流式约定：UI 壳先出）`
      : `root 语句必须是第一条语句（官方流式约定：UI 壳先出）`,
  ];
}

/** Contract → official SystemPromptOptions (§6.2): the prompt feed. */
export function contractPromptOptions(
  c: Contract,
  artifacts: Pick<CompiledContract, "paths" | "toolExample">,
  rootName?: string,
): SystemPromptOptions {
  return {
    tools: [toolSpecOf(c)],
    toolCalls: true,
    bindings: true,
    additionalRules: contractRules(c, artifacts, rootName),
    toolExamples: [artifacts.toolExample], // same-source few-shot as the whitelist
    // editMode: true — for draft revision rounds (§9.2)
  };
}

/**
 * Assemble the system prompt: the official generateSystemPrompt fed with the
 * contract artifacts. Call once server-side and reuse per session. The library is
 * passed by the caller — e.g. `openuiLibrary.toSpec()` from @openuidev/react-ui —
 * so the contract module binds to no UI library.
 */
export function buildContractSystemPrompt(
  c: Contract,
  artifacts: CompiledContract,
  library: LibrarySpec,
): string {
  return generateSystemPrompt({
    library,
    promptOptions: contractPromptOptions(c, artifacts, library.root),
  });
}
