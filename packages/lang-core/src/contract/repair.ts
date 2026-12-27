// ─────────────────────────────────────────────────────────────────────────────
// Contract repair — alias table + edit distance (§8.2)
//
// Deterministic repair: what code can fix never costs a model call (S6). The
// rewrite scans the token stream, so string literals and comments never match
// (the reason §8.1 moved off regex).
// ─────────────────────────────────────────────────────────────────────────────

import { tokenize } from "../parser/lexer";
import { autoClose } from "../parser/statements";
import { T } from "../parser/tokens";
import type { Rules } from "./schema";

/** Maximum edit distance for an approximate field match. */
const MAX_FIELD_DISTANCE = 2;

/** Levenshtein edit distance (§8.2, hand-rolled — no new dependencies). */
export function editDistance(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) =>
    Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)),
  );
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
  return dp[a.length][b.length];
}

export interface RepairResult {
  dsl: string;
  /** Applied rewrites, as "wrong -> canonical". */
  fixed: string[];
  /** Field names no rule could map — candidates for the reflection retry (§9.1). */
  unresolved: string[];
}

/**
 * Deterministic repair (§8.2): alias hits first, then row keys within edit
 * distance 2. Rewrites `${var}.rows.${field}` occurrences — the field token
 * after a `varName . rows .` triple — back to the canonical row key.
 */
export function repair(dsl: string, r: Rules): RepairResult {
  const fixed: string[] = [];
  const unresolved: string[] = [];
  const { text } = autoClose(dsl);
  const tokens = tokenize(text);

  const edits: Array<[start: number, end: number, hit: string]> = [];
  for (let i = 0; i + 4 < tokens.length; i++) {
    if (tokens[i].t !== T.Ident || tokens[i].v !== r.varName) continue;
    if (tokens[i + 1].t !== T.Dot || tokens[i + 2].t !== T.Ident || tokens[i + 2].v !== "rows")
      continue;
    if (tokens[i + 3].t !== T.Dot) continue;
    const field = tokens[i + 4];
    if (field.t !== T.Ident && field.t !== T.Type) continue;

    const key = String(field.v);
    if (r.paths.has(`${r.varName}.rows.${key}`)) continue; // legal, keep

    const hit =
      r.aliases[key] ?? r.rowKeys.find((cand) => editDistance(key, cand) <= MAX_FIELD_DISTANCE);
    if (hit === undefined || !r.rowKeys.includes(hit)) {
      unresolved.push(key); // not a row field we can rewrite to
      continue;
    }
    if (field.start === undefined) continue; // no source offset — cannot rewrite
    edits.push([field.start, field.start + key.length, hit]);
    fixed.push(`${key} -> ${hit}`);
  }

  // Apply right-to-left so earlier edits never shift later offsets.
  let out = text;
  for (const [start, end, hit] of edits.sort((a, b) => b[0] - a[0])) {
    out = out.slice(0, start) + hit + out.slice(end);
  }
  return { dsl: out, fixed, unresolved };
}
