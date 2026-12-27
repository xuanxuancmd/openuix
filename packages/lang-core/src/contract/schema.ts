// ─────────────────────────────────────────────────────────────────────────────
// REST contract types — the single source of truth for data-bound tools
// (spec/extend/OpenUI数据绑定与动态REST刷新实现设计方案.md, §4)
//
// Decision record: this module's runtime error messages are Chinese by design —
// they feed the S7 reflection prompt (§9.1) and the demo host's Chinese-facing
// UI — while JSDoc and comments stay English like the rest of lang-core. Flip
// both together if the design doc ever switches languages.
// ─────────────────────────────────────────────────────────────────────────────

/** REST endpoint description. `backendSchema` never enters the prompt (§4.1). */
export interface RestSpec {
  method: "GET" | "POST" | "PUT" | "DELETE";
  path: string;
  auth?: "none" | "bearer" | "cookie" | "apikey";
  timeoutMs?: number;
}

/** A JSON-Schema-shaped node describing part of the backend response (y side). */
export type BackendSchema = Record<string, unknown>;

/** A filter state the model may bind to a Select/Input value slot. */
export interface ModelState {
  type: "string" | "number" | "boolean";
  default: string | number | boolean;
  /** [value, label] pairs; the values become the enum in the tool signature (§6.2). */
  options?: [string, string][];
}

/** The model-visible view of the data — x names only, never y names. */
export interface ModelView {
  /** The variable the generated data layer binds the Query result to (e.g. "data"). */
  var: string;
  /** Row field names the model may reference — must equal projection.rows keys. */
  fields: string[];
  /** Filter states; each becomes an input on the derived tool. */
  states: Record<string, ModelState>;
  /** Query defaults — rendered while no toolProvider executes the Query (§2.3). */
  defaults: Record<string, unknown>;
  /** Auto-refresh interval in seconds; 0 or omitted disables polling. */
  refreshInterval?: number;
}

/** y→x mapping: backend path → DSL-visible name. `projection` is the only place
 *  the mapping is defined and the version fingerprint is computed over (§4.1). */
export interface Projection {
  /** Row fields: x name → backend path inside one array element (e.g. "title" → "list[*].subject"). */
  rows: Record<string, string>;
  /** Scalar outputs: x name → backend path (e.g. "total" → "meta.total"). */
  [scalar: string]: Record<string, string> | string;
}

/** Deterministic-repair knowledge: known wrong field variants → canonical x name (§8.2). */
export type Aliases = Record<string, string>;

/** The REST contract — single source of truth all artifacts derive from (§5). */
export interface Contract {
  contractVersion: number;
  /** Tool name used in Query()/Mutation() calls — snake_case. */
  tool: string;
  title: string;
  rest: RestSpec;
  backendSchema: BackendSchema;
  projection: Projection;
  modelView: ModelView;
  aliases?: Aliases;
}

/** Validation rules derived from a contract (§5 R) — consumed by validateLang,
 *  repair and checkBinding. */
export interface Rules {
  tool: string;
  varName: string;
  /** Member-access whitelist: `${var}.rows.${x}` and `${var}.${scalar}`. */
  paths: Set<string>;
  rowKeys: string[];
  defaultsKeys: Set<string>;
  refreshInterval: number;
  aliases: Record<string, string>;
  /** Declared state names; a $declaration is legal only for these (§8.1). */
  stateKeys: string[];
}

// ─── JSON Schema of a contract file (§4.3) ──────────────────────────────────

/**
 * JSON Schema (draft-07) describing a valid contract file — for hosts that validate
 * contract JSON with their own schema validator. The cross-field rules a JSON Schema
 * cannot express (fields ⇔ rows keys, shared row-array prefix, alias targets) live in
 * {@link validateContract}.
 */
export const CONTRACT_JSON_SCHEMA = {
  $schema: "http://json-schema.org/draft-07/schema#",
  title: "OpenUI Rest Contract",
  type: "object",
  required: ["contractVersion", "tool", "rest", "backendSchema", "projection", "modelView"],
  properties: {
    contractVersion: { type: "integer", minimum: 1 },
    tool: { type: "string", pattern: "^[a-z][a-z0-9_]*$" },
    rest: {
      type: "object",
      required: ["method", "path"],
      properties: {
        method: { enum: ["GET", "POST", "PUT", "DELETE"] },
        path: { type: "string", pattern: "^/" },
        auth: { enum: ["none", "bearer", "cookie", "apikey"] },
      },
    },
    projection: {
      type: "object",
      required: ["rows"],
      properties: {
        rows: { type: "object", additionalProperties: { type: "string" } },
      },
    },
    modelView: {
      type: "object",
      required: ["var", "fields", "states", "defaults"],
      properties: {
        var: { type: "string" },
        fields: { type: "array", items: { type: "string" }, minItems: 1 },
        refreshInterval: { type: "integer", minimum: 0 },
      },
    },
  },
} as const;

// ─── Shared projection helpers ──────────────────────────────────────────────

/** Projection entries other than `rows`: x name → backend path. */
export function scalarEntries(p: Projection): [string, string][] {
  return Object.entries(p).filter(
    (entry): entry is [string, string] => entry[0] !== "rows" && typeof entry[1] === "string",
  );
}

/**
 * The member-access whitelist derived from a projection (§5 P): `${var}.rows.${x}`
 * for every row field plus `${var}.${scalar}` for every scalar output. Iteration
 * order is deterministic (rows first, then scalars).
 */
export function contractPaths(c: Contract): Set<string> {
  const mv = c.modelView;
  return new Set<string>([
    ...Object.keys(c.projection.rows).map((k) => `${mv.var}.rows.${k}`),
    ...scalarEntries(c.projection).map(([k]) => `${mv.var}.${k}`),
  ]);
}

/**
 * Walk a backend path ("meta.total", "list[*].subject") through a JSON Schema node
 * tree: plain segments read `properties[key]`, a `[*]` suffix dereferences `items`.
 * Returns the resolved schema node, or undefined when the path does not resolve.
 */
export function resolveBackendSchema(
  schema: BackendSchema | undefined,
  yPath: string,
): BackendSchema | undefined {
  let node: BackendSchema | undefined = schema;
  for (const segment of yPath.split(".")) {
    const match = /^([A-Za-z_][A-Za-z0-9_]*)(\[\*\])?$/.exec(segment);
    if (!match) return undefined;
    const [, key, star] = match;
    const props = node?.properties as Record<string, BackendSchema> | undefined;
    node = props?.[key];
    if (star) node = node?.items as BackendSchema | undefined;
    if (!node) return undefined;
  }
  return node;
}

/** The JSON-Schema type of a backend path, normalized for prompt rendering
 *  ("integer" → "number"); undefined when the path does not resolve. */
export function resolveBackendType(
  schema: BackendSchema | undefined,
  yPath: string,
): "string" | "number" | "boolean" | "array" | "object" | undefined {
  const type = resolveBackendSchema(schema, yPath)?.type;
  if (type === "integer") return "number";
  if (
    type === "string" ||
    type === "number" ||
    type === "boolean" ||
    type === "array" ||
    type === "object"
  ) {
    return type;
  }
  return undefined;
}

/** The array part of a row path, up to and including its `[*]` (e.g. "list[*]"). */
function rowArrayPrefix(yPath: string): string {
  const at = yPath.indexOf("[*]");
  return at === -1 ? "" : yPath.slice(0, at + 3);
}

// ─── Contract validation (deterministic, dependency-free) ────────────────────

export interface ContractValidation {
  ok: boolean;
  errs: string[];
}

/**
 * Deterministic structural validation of a contract object — the hand-rolled
 * counterpart of {@link CONTRACT_JSON_SCHEMA} plus the cross-field rules a JSON
 * Schema cannot express. compileContract refuses to compile an invalid contract.
 */
export function validateContract(c: Contract): ContractValidation {
  const errs: string[] = [];
  const bad = (msg: string) => errs.push(msg);
  const isObj = (v: unknown): v is Record<string, unknown> =>
    !!v && typeof v === "object" && !Array.isArray(v);

  if (!isObj(c)) return { ok: false, errs: ["契约必须是对象"] };

  // ── top-level fields ──
  if (!Number.isInteger(c.contractVersion) || c.contractVersion < 1) {
    bad("contractVersion 必须为 ≥1 的整数");
  }
  if (typeof c.tool !== "string" || !/^[a-z][a-z0-9_]*$/.test(c.tool)) {
    bad("tool 必须匹配 ^[a-z][a-z0-9_]*$");
  }
  if (typeof c.title !== "string") bad("title 必须为字符串");
  if (!isObj(c.backendSchema)) bad("backendSchema 必须为对象");

  // ── rest ──
  if (!isObj(c.rest)) {
    bad("rest 必须为对象");
  } else {
    if (!["GET", "POST", "PUT", "DELETE"].includes(c.rest.method as string)) {
      bad("rest.method 必须为 GET/POST/PUT/DELETE 之一");
    }
    if (typeof c.rest.path !== "string" || !c.rest.path.startsWith("/")) {
      bad("rest.path 必须为以 / 开头的路径");
    }
    if (
      c.rest.auth !== undefined &&
      !["none", "bearer", "cookie", "apikey"].includes(c.rest.auth)
    ) {
      bad("rest.auth 必须为 none/bearer/cookie/apikey 之一");
    }
    if (
      c.rest.timeoutMs !== undefined &&
      (!Number.isInteger(c.rest.timeoutMs) || c.rest.timeoutMs <= 0)
    ) {
      bad("rest.timeoutMs 必须为正整数");
    }
  }

  // ── projection ──
  if (
    !isObj(c.projection) ||
    !isObj(c.projection.rows) ||
    Object.keys(c.projection.rows).length === 0
  ) {
    bad("projection.rows 必须为非空对象");
  } else {
    const rowPaths = Object.entries(c.projection.rows) as [string, string][];
    const prefixFor = (path: string) => rowArrayPrefix(path);
    let prefix: string | null = null;
    for (const [x, yPath] of rowPaths) {
      if (
        typeof yPath !== "string" ||
        !/^[A-Za-z_][A-Za-z0-9_]*(\[\*\])?(\.[A-Za-z_][A-Za-z0-9_]*(\[\*\])?)*$/.test(yPath)
      ) {
        bad(`projection.rows.${x} 的后端路径非法: ${String(yPath)}`);
        continue;
      }
      if (!yPath.includes("[*]")) {
        bad(`projection.rows.${x} 的后端路径必须包含数组段 [*]: ${yPath}`);
        continue;
      }
      const thisPrefix = prefixFor(yPath);
      if (prefix === null) prefix = thisPrefix;
      else if (thisPrefix !== prefix) {
        bad(`projection.rows 的行路径必须共享同一个数组前缀（${prefix} ≠ ${thisPrefix}）`);
      }
      // §4.2 models a flat row projection: one shared array, plain dot subpaths.
      // A [*] after the shared prefix is a nested array the adapter never traverses.
      if (yPath.slice(thisPrefix.length).includes("[*]")) {
        bad(
          `projection.rows.${x} 的后端路径在共享数组前缀之后不得再含数组段（平面行投影）: ${yPath}`,
        );
      }
      if (resolveBackendSchema(c.backendSchema, yPath) === undefined) {
        bad(`projection.rows.${x} 的后端路径在 backendSchema 中不可解析: ${yPath}`);
      }
    }
    for (const [x, yPath] of scalarEntries(c.projection)) {
      if (yPath.includes("[*]")) {
        bad(`标量输出 ${x} 的后端路径不得包含数组段: ${yPath}`);
      }
      if (resolveBackendSchema(c.backendSchema, yPath) === undefined) {
        bad(`标量输出 ${x} 的后端路径在 backendSchema 中不可解析: ${yPath}`);
      }
    }
  }

  // ── modelView ──
  if (!isObj(c.modelView)) {
    bad("modelView 必须为对象");
  } else {
    const mv = c.modelView as unknown as ModelView;
    if (typeof mv.var !== "string" || !/^[a-z_][a-z0-9_]*$/.test(mv.var)) {
      bad("modelView.var 必须为小写开头的标识符");
    }
    if (
      !Array.isArray(mv.fields) ||
      mv.fields.length === 0 ||
      mv.fields.some((f) => typeof f !== "string")
    ) {
      bad("modelView.fields 必须为非空字符串数组");
    } else if (isObj(c.projection) && isObj(c.projection.rows)) {
      const rowKeys = Object.keys(c.projection.rows).sort().join(",");
      if ([...mv.fields].sort().join(",") !== rowKeys) {
        bad("modelView.fields 必须与 projection.rows 的键一致");
      }
    }
    if (isObj(mv.states)) {
      for (const [name, s] of Object.entries(mv.states as Record<string, unknown>)) {
        if (!isObj(s)) {
          bad(`states.${name} 必须为对象`);
          continue;
        }
        const state = s as unknown as ModelState;
        if (!["string", "number", "boolean"].includes(state.type as string)) {
          bad(`states.${name}.type 必须为 string/number/boolean`);
        } else if (typeof state.default !== state.type) {
          bad(`states.${name}.default 的类型必须与 type 一致`);
        }
        if (state.options !== undefined) {
          if (
            !Array.isArray(state.options) ||
            state.options.some(
              (o) => !Array.isArray(o) || o.length !== 2 || o.some((v) => typeof v !== "string"),
            )
          ) {
            bad(`states.${name}.options 必须为 [value, label] 二元组数组`);
          } else if (!state.options.some((o) => o[0] === String(state.default))) {
            bad(`states.${name}.default 必须是 options 之一的值`);
          }
        }
      }
    } else {
      bad("modelView.states 必须为对象");
    }
    if (!isObj(mv.defaults)) {
      bad("modelView.defaults 必须为对象");
    } else if (isObj(c.projection)) {
      // defaults mirror the adapter's return shape: rows plus the scalar outputs
      const shapeKeys = ["rows", ...scalarEntries(c.projection).map(([k]) => k)].sort().join(",");
      if (Object.keys(mv.defaults).sort().join(",") !== shapeKeys) {
        bad("modelView.defaults 的键必须与投影形状（rows + 标量）一致");
      }
    }
    if (
      mv.refreshInterval !== undefined &&
      (!Number.isInteger(mv.refreshInterval) || mv.refreshInterval < 0)
    ) {
      bad("modelView.refreshInterval 必须为 ≥0 的整数");
    }
  }

  // ── aliases ──
  if (c.aliases !== undefined) {
    if (!isObj(c.aliases)) {
      bad("aliases 必须为对象");
    } else {
      const canonical = new Set<string>([
        ...Object.keys(isObj(c.projection) ? (c.projection.rows ?? {}) : {}),
        ...scalarEntries(isObj(c.projection) ? (c.projection as Projection) : { rows: {} }).map(
          ([k]) => k,
        ),
      ]);
      for (const [variant, target] of Object.entries(c.aliases)) {
        if (typeof target !== "string") bad(`aliases.${variant} 的目标必须是字符串`);
        else if (!canonical.has(target)) bad(`aliases.${variant} 的目标必须是契约字段: ${target}`);
        if (canonical.has(variant)) bad(`aliases 的键不得与契约字段同名: ${variant}`);
      }
    }
  }

  return { ok: errs.length === 0, errs };
}
