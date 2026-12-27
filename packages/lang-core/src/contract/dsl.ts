// ─────────────────────────────────────────────────────────────────────────────
// Data-layer stripping — defensive removal of unauthorized statements (§9.1)
// ─────────────────────────────────────────────────────────────────────────────

import { parseExpression } from "../parser/expressions";
import { tokenize } from "../parser/lexer";
import { autoClose, split } from "../parser/statements";

/**
 * Strip `$` declarations and Query/Mutation statements from raw model output,
 * re-joining the surviving statements from their original source slices (the
 * merge.ts slicing convention). The host re-injects the contract's data layer
 * (§5 D) — this is the S1 safety net of the reflection loop (§9.1).
 */
export function stripDataLayer(raw: string): string {
  const { text } = autoClose(raw);
  const kept = split(tokenize(text))
    .filter((stmt) => !stmt.id.startsWith("$"))
    .filter((stmt) => {
      const expr = parseExpression(stmt.tokens);
      return !(expr.k === "Comp" && (expr.name === "Query" || expr.name === "Mutation"));
    })
    .map((stmt) => (stmt.start !== undefined ? text.slice(stmt.start, stmt.end).trimEnd() : ""));
  return kept.filter(Boolean).join("\n");
}
