import { describe, expect, it } from "vitest";
import { compileContract, editDistance, repair, validateLang } from "../../index";
import { ticketsContract } from "./tickets";

const compiled = compileContract(ticketsContract);
const rules = compiled.rules;

describe("editDistance (§8.2)", () => {
  it("computes Levenshtein distance", () => {
    expect(editDistance("", "")).toBe(0);
    expect(editDistance("title", "title")).toBe(0);
    expect(editDistance("titel", "title")).toBe(2);
    expect(editDistance("kitten", "sitting")).toBe(3);
    expect(editDistance("day", "date")).toBe(2);
  });
});

describe("repair (§8.2 — deterministic, no model call)", () => {
  it("rewrites alias hits back to the canonical key", () => {
    const out = repair('tbl = Table([Col("标题", data.rows.subject)])', rules);
    expect(out.fixed).toEqual(["subject -> title"]);
    expect(out.unresolved).toEqual([]);
    expect(out.dsl).toBe('tbl = Table([Col("标题", data.rows.title)])');
  });

  it("rewrites near-misses within edit distance 2", () => {
    const out = repair('tbl = Table([Col("标题", data.rows.titel)])', rules);
    expect(out.fixed).toEqual(["titel -> title"]);
    expect(out.dsl).toBe('tbl = Table([Col("标题", data.rows.title)])');
  });

  it("records fields no rule can map as unresolved", () => {
    const dsl = 'tbl = Table([Col("优先级", data.rows.priority)])';
    expect(repair(dsl, rules)).toEqual({ dsl, fixed: [], unresolved: ["priority"] });
  });

  it("never rewrites string literals or comments (the reason §8.1 moved off regex)", () => {
    const dsl = 't = TextContent("data.rows.subject")\n// data.rows.subject';
    expect(repair(dsl, rules)).toEqual({ dsl, fixed: [], unresolved: [] });
  });

  it("keeps legal fields untouched", () => {
    const dsl =
      'tbl = Table([Col("标题", data.rows.title), Col("金额", data.rows.amount, "number")])';
    expect(repair(dsl, rules)).toEqual({ dsl, fixed: [], unresolved: [] });
  });

  it("applies several rewrites in one pass", () => {
    const out = repair(
      'tbl = Table([Col("标题", data.rows.subject), Col("状态", data.rows.state)])',
      rules,
    );
    expect(out.fixed).toEqual(["subject -> title", "state -> status"]);
    expect(out.dsl).toBe(
      'tbl = Table([Col("标题", data.rows.title), Col("状态", data.rows.status)])',
    );
  });

  it("feeds the reflection loop: repaired layout + data layer validates (§9.1)", () => {
    const layout = 'root = Stack([tbl])\ntbl = Table([Col("标题", data.rows.subject)])';
    const rep = repair(layout, rules);
    expect(rep.fixed).toEqual(["subject -> title"]);
    expect(validateLang(`${rep.dsl}\n${compiled.dataLayer}`, rules).ok).toBe(true);
  });
});
