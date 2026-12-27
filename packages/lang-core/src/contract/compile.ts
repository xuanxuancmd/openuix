// ─────────────────────────────────────────────────────────────────────────────
// Contract compiler — single source of truth → derived artifacts (§5)
//
// Every downstream artifact (prompt feed, adapter, fixture, rules, data-layer
// template) derives from one contract; a second hand-written copy is forbidden.
// ─────────────────────────────────────────────────────────────────────────────

import type { ToolSpec } from "../parser/prompt";
import { contractRules, toolSpecOf } from "./prompt";
import {
  contractPaths,
  resolveBackendSchema,
  scalarEntries,
  validateContract,
  type Contract,
  type ModelView,
  type Rules,
} from "./schema";

// ─── Adapter types (§5 A) ───────────────────────────────────────────────────

/** Minimal Response the adapter consumes from a fetch-like transport. */
export interface RestFetchResponse {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}

/** Fetch-like transport — injectable so the compiled adapter stays testable. */
export type RestFetch = (
  url: string,
  init: {
    method: string;
    headers?: Record<string, string>;
    signal?: AbortSignal;
  },
) => Promise<RestFetchResponse>;

/** Compiled y→x adapter: fetches the backend REST and projects to the modelView shape. */
export type RestAdapter = (
  args: Record<string, unknown>,
  token?: string,
) => Promise<Record<string, unknown>>;

/** Options for {@link compileContract}. */
export interface CompileOptions {
  /** Richer sample data for the draft fixture — must keep the adapter's return shape. */
  fixture?: Record<string, unknown>;
  /** Fetch implementation backing the compiled adapter; defaults to globalThis.fetch. */
  fetch?: RestFetch;
}

/** Everything a host needs, derived from one contract (§5 P/A/F/R/D). */
export interface CompiledContract {
  // (P) Official prompt-pipeline feed — consumed via contractPromptOptions (§6.2)
  toolSpec: ToolSpec;
  additionalRules: string[];
  toolExamples: string[];
  /** Member-access whitelist for validateLang / checkBinding / repair. */
  paths: Set<string>;
  /** The tool example snippet — the single source of toolExamples (§5). */
  toolExample: string;

  // (A) Runtime adapter — the only y→x translation point (§2.2)
  adapter: RestAdapter;
  /** Generated adapter source, for codegen into host apps (§14.2). */
  adapterSource: string;

  // (F) Draft fixture — same shape as the adapter's return value (§10.2 stub provider)
  fixture: Record<string, unknown>;

  // (R) Validation rules (§8)
  rules: Rules;

  // (D) Data-layer template: $declarations + Query with defaults and refreshInterval
  dataLayer: string;

  /** The model view the artifacts derive from. */
  modelView: ModelView;
}

// ─── Backend path walking (shared by adapter and codegen) ───────────────────

/** The array part of a row path, up to and including its `[*]` (e.g. "list[*]"). */
function rowArrayPrefix(yPath: string): string {
  const at = yPath.indexOf("[*]");
  return at === -1 ? "" : yPath.slice(0, at + 3);
}

/** Read a dot path off a plain value ("meta.total"); missing leaves read as null. */
function getPath(obj: unknown, path: string): unknown {
  let node: unknown = obj;
  for (const key of path.split(".")) {
    if (node === null || node === undefined) return null;
    node = (node as Record<string, unknown>)[key];
  }
  return node === undefined ? null : node;
}

/**
 * Project a backend response into the modelView shape — the y→x mapping the
 * adapter applies (§2.2). Row paths read per element of their shared array;
 * scalar paths read off the response root.
 */
export function projectResponse(c: Contract, response: unknown): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const rowEntries = Object.entries(c.projection.rows);

  if (rowEntries.length > 0) {
    const prefix = rowArrayPrefix(rowEntries[0][1]); // e.g. "list[*]"
    const subPathOffset = prefix.length + 1; // skip the separating "."
    const rows: unknown[] = [];
    const list = getPath(response, prefix.slice(0, -3)); // strip "[*]"
    if (Array.isArray(list)) {
      for (const item of list) {
        const row: Record<string, unknown> = {};
        for (const [x, yPath] of rowEntries) {
          row[x] = getPath(item, yPath.slice(subPathOffset));
        }
        rows.push(row);
      }
    }
    out.rows = rows;
  }
  for (const [x, yPath] of scalarEntries(c.projection)) {
    out[x] = getPath(response, yPath);
  }
  return out;
}

/** The fetch the compiled adapter uses when none was injected. */
function defaultFetch(): RestFetch {
  const fn = (globalThis as { fetch?: unknown }).fetch;
  if (typeof fn !== "function") {
    throw new Error("no fetch implementation available — pass one via CompileOptions.fetch");
  }
  return fn as RestFetch;
}

/**
 * Build the executable y→x adapter for a contract (§5 A). Filter states are
 * sent as query params for every method — only GET semantics are design-verified
 * (the demo contract is GET-only). Bearer auth adds the Authorization header
 * from the caller-supplied token.
 */
export function adapterFactory(c: Contract, fetchImpl?: RestFetch): RestAdapter {
  return async (args, token) => {
    const fetch = fetchImpl ?? defaultFetch();
    const qs = new URLSearchParams();
    for (const [key, value] of Object.entries(args)) {
      if (value !== null && value !== undefined && value !== "") qs.set(key, String(value));
    }
    const query = qs.toString();

    const init: { method: string; headers?: Record<string, string>; signal?: AbortSignal } = {
      method: c.rest.method,
    };
    if (c.rest.auth === "bearer" && token) init.headers = { Authorization: `Bearer ${token}` };
    if (c.rest.timeoutMs) init.signal = AbortSignal.timeout(c.rest.timeoutMs);

    const res = await fetch(`${c.rest.path}${query ? "?" + query : ""}`, init);
    if (!res.ok) throw new Error(`${c.tool} http ${res.status}`);
    return projectResponse(c, await res.json());
  };
}

// ─── Fixture derivation (§5 F) ──────────────────────────────────────────────

/** Deterministic date-time samples — fixed constants, never Date.now(). */
const DATE_TIME_SAMPLES = ["2026-01-01T00:00:00Z", "2026-01-02T00:00:00Z"];

/** A type-appropriate sample value for one projection field, numbered `i`. */
function sampleValue(node: Record<string, unknown> | undefined, key: string, i: number): unknown {
  const enumVals = node?.enum;
  if (Array.isArray(enumVals) && enumVals.length > 0) {
    return enumVals[(i - 1) % enumVals.length];
  }
  const type = node?.type;
  if (type === "number" || type === "integer") return i;
  if (type === "boolean") return i === 1;
  if (type === "string" && node?.format === "date-time") {
    return DATE_TIME_SAMPLES[(i - 1) % DATE_TIME_SAMPLES.length];
  }
  return `${key} ${i}`;
}

/**
 * Derive the draft fixture from the contract — same shape as the adapter's
 * return value: two sample rows typed through backendSchema, scalars matching
 * the row count. Pass {@link CompileOptions.fixture} for richer curated samples.
 */
function deriveFixture(c: Contract): Record<string, unknown> {
  const rowEntries = Object.entries(c.projection.rows);
  const rows = [1, 2].map((i) => {
    const row: Record<string, unknown> = {};
    for (const [x, yPath] of rowEntries) {
      row[x] = sampleValue(resolveBackendSchema(c.backendSchema, yPath), x, i);
    }
    return row;
  });
  const out: Record<string, unknown> = { rows };
  for (const [x, yPath] of scalarEntries(c.projection)) {
    out[x] = sampleValue(resolveBackendSchema(c.backendSchema, yPath), x, rows.length);
  }
  return out;
}

// ─── Source / template generation (§5 A and D) ──────────────────────────────

/** The Query call the data layer and tool example share (defaults + refresh). */
function queryCall(c: Contract): string {
  const mv = c.modelView;
  const argList = Object.keys(mv.states)
    .map((k) => `${k}: $${k}`)
    .join(", ");
  const refresh = mv.refreshInterval && mv.refreshInterval > 0 ? `, ${mv.refreshInterval}` : "";
  return `${mv.var} = Query("${c.tool}", {${argList}}, ${JSON.stringify(mv.defaults)}${refresh})`;
}

/** Generated adapter source (§5 A): the y→x mapping as host-app code. */
function generateAdapterSource(c: Contract): string {
  const rowEntries = Object.entries(c.projection.rows);
  const prefix = rowEntries.length ? rowArrayPrefix(rowEntries[0][1]) : ""; // "list[*]"
  const arrayBase = prefix.slice(0, -3); // "list" — the get() path of the row array
  const subPathOffset = prefix.length + 1; // skip "list[*]." — per-item subpaths start here

  const rowLines = rowEntries
    .map(([x, yPath]) => `      ${x}: get(t, "${yPath.slice(subPathOffset)}"), // ${yPath} -> ${x}`)
    .join("\n");
  const scalarLines = scalarEntries(c.projection)
    .map(([x, yPath]) => `    ${x}: get(j, "${yPath}"), // ${yPath} -> ${x}`)
    .join("\n");

  return [
    "// Generated by compileContract — do not edit. The contract is the source of truth.",
    'const get = (o, path) => path.split(".").reduce((acc, key) => (acc == null ? undefined : acc[key]), o);',
    "",
    `export async function ${c.tool}(args, token) {`,
    "  const qs = new URLSearchParams();",
    "  for (const [key, value] of Object.entries(args))",
    '    if (value != null && value !== "") qs.set(key, String(value));',
    "  const res = await fetch(",
    `    "${c.rest.path}" + (qs.toString() ? "?" + qs.toString() : ""),`,
    "    {",
    `      method: "${c.rest.method}",`,
    ...(c.rest.auth === "bearer" ? ['      headers: { Authorization: "Bearer " + token },'] : []),
    "    },",
    "  );",
    `  if (!res.ok) throw new Error("${c.tool} http " + res.status);`,
    "  const j = await res.json();",
    "  return {",
    ...(rowEntries.length
      ? [`    rows: (get(j, "${arrayBase}") ?? []).map((t) => ({`, rowLines, "    })),"]
      : []),
    ...(scalarLines ? [scalarLines] : []),
    "  };",
    "}",
  ].join("\n");
}

// ─── Rules (§5 R) ────────────────────────────────────────────────────────────

/** Derive the validation rules from a contract. */
function buildRules(c: Contract): Rules {
  const mv = c.modelView;
  return {
    tool: c.tool,
    varName: mv.var,
    paths: contractPaths(c),
    rowKeys: Object.keys(c.projection.rows),
    defaultsKeys: new Set(Object.keys(mv.defaults)),
    refreshInterval: mv.refreshInterval ?? 0,
    aliases: c.aliases ?? {},
    stateKeys: Object.keys(mv.states),
  };
}

// ─── The compiler ───────────────────────────────────────────────────────────

/**
 * Compile a contract into every derived artifact (§5): prompt feed (P), adapter
 * (A), fixture (F), rules (R) and the data-layer template (D). Throws on an
 * invalid contract — run {@link validateContract} first when the contract is
 * untrusted (e.g. user-supplied JSON).
 */
export function compileContract(c: Contract, options: CompileOptions = {}): CompiledContract {
  const validation = validateContract(c);
  if (!validation.ok) throw new Error(`Invalid contract: ${validation.errs.join("; ")}`);

  const mv = c.modelView;
  const rowKeys = Object.keys(c.projection.rows);
  const scalarPaths = scalarEntries(c.projection).map(([k]) => `${mv.var}.${k}`);
  const rules = buildRules(c);
  const additionalRules = contractRules(c, { paths: rules.paths });
  const query = queryCall(c);

  // (F) fixture — an override must keep the derived shape (rows + scalars)
  const derivedFixture = deriveFixture(c);
  const fixture = options.fixture ?? derivedFixture;
  if (options.fixture) {
    const expected = Object.keys(derivedFixture).sort().join(",");
    const actual = Object.keys(options.fixture).sort().join(",");
    if (actual !== expected) {
      throw new Error(
        `Invalid contract fixture: 键集合必须为 ${expected}（与派生 fixture 同源），实际为 ${actual}`,
      );
    }
  }

  const toolExample = [
    query,
    "// 合法字段引用：",
    `${mv.var}.rows.${rowKeys[0] ?? ""}`,
    ...scalarPaths,
  ].join("\n");
  const dataLayer = [
    ...Object.entries(mv.states).map(([k, s]) => `$${k} = ${JSON.stringify(s.default)}`),
    query,
  ].join("\n");

  const compiled: CompiledContract = {
    // (P) prompt-pipeline feed
    toolSpec: toolSpecOf(c),
    additionalRules,
    toolExamples: [toolExample],
    paths: rules.paths,
    toolExample,

    // (A) adapter
    adapter: adapterFactory(c, options.fetch),
    adapterSource: generateAdapterSource(c),

    // (F) fixture
    fixture,

    // (R) rules
    rules,

    // (D) data-layer template
    dataLayer,

    modelView: mv,
  };
  return compiled;
}
