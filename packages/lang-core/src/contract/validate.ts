// ─────────────────────────────────────────────────────────────────────────────
// Contract validate — member-access whitelist + unauthorized data layer (§8.1)
//
// Extraction and validation are AST-level (official tokenize/split/parseExpression/
// walkAST): string literals and comments never produce false paths.
// ─────────────────────────────────────────────────────────────────────────────

import { literalValue, walkAST, type ASTNode } from "../parser/ast";
import { dataSources } from "../parser/data-sources";
import { parseExpression } from "../parser/expressions";
import { tokenize } from "../parser/lexer";
import { autoClose, split, type RawStmt } from "../parser/statements";
import type { ParseResult } from "../parser/types";
import type { Rules } from "./schema";

type MemberNode = Extract<ASTNode, { k: "Member" }>;
type CompNode = Extract<ASTNode, { k: "Comp" }>;

// ─── Member-path extraction (§8.1) ──────────────────────────────────────────

/** Serialize a Member chain as a dot path: Member(Member(Ref("data"),"rows"),"title") → "data.rows.title". */
function memberPath(node: MemberNode): string {
  return `${baseName(node.obj)}.${node.field}`;
}

/** The path of the node a Member reads through. Indexing a whitelisted array
 *  keeps the base path: `data.rows[0].title` reads "data.rows.title". */
function baseName(node: ASTNode): string {
  if (node.k === "Member") return memberPath(node);
  if (node.k === "Index") return baseName(node.obj);
  if (node.k === "Ref" || node.k === "RuntimeRef") return node.n;
  return "?";
}

/**
 * Extract every member-access path from a DSL snippet or a single expression
 * text (a dataSources prop expr). Shared by validateLang, checkBinding and CI
 * path cases (§12.2).
 */
export function extractMemberPaths(source: string): string[] {
  const { text } = autoClose(source);
  const stmts = split(tokenize(text));
  const out: string[] = [];
  const collect = (expr: ASTNode) =>
    walkAST(expr, (node) => {
      if (node.k === "Member") out.push(memberPath(node));
    });

  if (stmts.length === 0) collect(parseExpression(tokenize(text))); // bare expression text
  for (const stmt of stmts) collect(parseExpression(stmt.tokens));
  return [...new Set(out)];
}

// ─── Whitelist check ────────────────────────────────────────────────────────

/**
 * A path is legal when it is whitelisted or a prefix of a whitelisted path —
 * walking the declared structure on the way to a legal field is fine
 * (`data.rows` itself must be legal for @Filter/@Each).
 */
function isWhitelisted(path: string, paths: ReadonlySet<string>): boolean {
  if (paths.has(path)) return true;
  const prefix = `${path}.`;
  for (const allowed of paths) if (allowed.startsWith(prefix)) return true;
  return false;
}

// ─── validateLang (§8.1) ────────────────────────────────────────────────────

export interface LangValidation {
  ok: boolean;
  errs: string[];
}

/** Check one Query statement against the contract rules: tool name, args keys,
 *  defaults keys and refresh interval (§8.1 note — the degraded-chain checks). */
function validateQuery(stmt: RawStmt, expr: CompNode, r: Rules): string[] {
  const errs: string[] = [];
  const [toolNode, argsNode, defaultsNode, refreshNode] = expr.args;

  // tool name consistency — the injected template names the contract tool as a literal
  const toolLit = toolNode ? literalValue(toolNode) : undefined;
  if (!toolLit || typeof toolLit.v !== "string") {
    errs.push(`Query 工具名必须是字符串字面量 "${r.tool}": ${stmt.id}`);
  } else if (toolLit.v !== r.tool) {
    errs.push(`Query 工具名与契约不一致: ${toolLit.v} 应为 ${r.tool}`);
  }

  // args: exactly the contract's filter states
  if (argsNode?.k !== "Obj") {
    const expected = r.stateKeys.map((k) => `${k}: $${k}`).join(", ");
    errs.push(`Query 参数必须是对象字面量 {${expected}}: ${stmt.id}`);
  } else {
    const keys = argsNode.entries.map(([k]) => k);
    for (const key of keys)
      if (!r.stateKeys.includes(key)) errs.push(`Query 参数不在契约 states 中: ${key}`);
    for (const key of r.stateKeys) if (!keys.includes(key)) errs.push(`Query 缺少契约参数: ${key}`);
  }

  // defaults: the key set must match the model view's defaults
  if (defaultsNode?.k !== "Obj") {
    errs.push(`Query defaults 必须是对象字面量 ${JSON.stringify([...r.defaultsKeys])}: ${stmt.id}`);
  } else {
    const keys = defaultsNode.entries.map(([k]) => k);
    for (const key of keys)
      if (!r.defaultsKeys.has(key)) errs.push(`Query defaults 键不在契约中: ${key}`);
    for (const key of r.defaultsKeys)
      if (!keys.includes(key)) errs.push(`Query defaults 缺少键: ${key}`);
  }

  // refresh interval: must match the contract's refreshInterval
  const refreshLit = refreshNode ? literalValue(refreshNode) : undefined;
  if (r.refreshInterval > 0) {
    if (!refreshLit || typeof refreshLit.v !== "number") {
      errs.push(`Query 缺少轮询周期（应为 ${r.refreshInterval}）`);
    } else if (refreshLit.v !== r.refreshInterval) {
      errs.push(`轮询周期与契约不一致: ${refreshLit.v} 应为 ${r.refreshInterval}`);
    }
  } else if (refreshNode && refreshLit?.v !== 0) {
    errs.push("契约未启用轮询，Query 不应携带轮询周期");
  }

  return errs;
}

/**
 * Validate DSL against a contract's rules (§8.1):
 * 1. member accesses under the contract variable must be whitelisted;
 * 2. the data layer is host-injected — $ declarations must name contract states
 *    and Query/Mutation statements must not be model-written. A data layer that
 *    conforms to the contract (the injected template) passes, so the same check
 *    serves both the stripped-layout flow (§9.1) and the publish gate (§10.3).
 */
export function validateLang(dsl: string, r: Rules): LangValidation {
  const errs: string[] = [];
  const { text } = autoClose(dsl);
  const stmts = split(tokenize(text));

  for (const stmt of stmts) {
    const expr = parseExpression(stmt.tokens);

    // 1) member-access whitelist (AST-level — strings and comments never match)
    walkAST(expr, (node) => {
      if (node.k !== "Member") return;
      const path = memberPath(node);
      if (path.startsWith(`${r.varName}.`) && !isWhitelisted(path, r.paths)) {
        errs.push(`非法字段路径: ${path}`);
      }
    });

    // 2) unauthorized data layer
    if (stmt.id.startsWith("$") && !r.stateKeys.includes(stmt.id.slice(1))) {
      errs.push(`禁止自行声明状态变量: ${stmt.id}`);
    }
    if (expr.k === "Comp" && expr.name === "Mutation") {
      errs.push(`禁止自行编写 Mutation 数据层: ${stmt.id}`);
    }
    if (expr.k === "Comp" && expr.name === "Query") {
      errs.push(...validateQuery(stmt, expr, r));
    }
    walkAST(expr, (node) => {
      if (node === expr || node.k !== "Comp") return;
      if (node.name === "Query" || node.name === "Mutation") {
        errs.push(`禁止在表达式中嵌套 ${node.name} 调用: ${stmt.id}`);
      }
    });
  }

  return { ok: errs.length === 0, errs };
}

// ─── checkBinding (§12.1) ───────────────────────────────────────────────────

/**
 * Runtime binding check (§12.1): unresolved references from the parser's
 * `meta.unresolved` plus whitelist misses in every component prop expression,
 * read through the official `dataSources()` view.
 */
export function checkBinding(result: ParseResult, r: Rules): string[] {
  const errs: string[] = [];
  for (const name of result.meta.unresolved) errs.push(`未定义引用: ${name}`);

  const src = dataSources(result); // null when result is not one the parser returned
  for (const [id, comp] of Object.entries(src?.components ?? {})) {
    for (const [prop, p] of Object.entries(comp.props)) {
      for (const path of extractMemberPaths(p.expr)) {
        if (path.startsWith(`${r.varName}.`) && !isWhitelisted(path, r.paths)) {
          errs.push(`非法字段路径 ${path}（${id}.${prop}）`);
        }
      }
    }
  }
  return errs;
}
