import { describe, expect, it } from "vitest";
import { stripDataLayer } from "../../index";

describe("stripDataLayer (§9.1)", () => {
  it("strips $ declarations, Query and Mutation statements, keeps the layout", () => {
    const raw = [
      "root = Stack([t])",
      '$days = "7"',
      'data = Query("list_tickets", {days: $days}, {"rows":[],"total":0}, 30)',
      'm = Mutation("close_ticket", {id: "1"})',
      't = TextContent("hi")',
    ].join("\n");
    expect(stripDataLayer(raw)).toBe('root = Stack([t])\nt = TextContent("hi")');
  });

  it("preserves multi-line statements with their original text", () => {
    const raw = ["root = Stack([", "  t,", "])", '$days = "7"', 't = TextContent("hi")'].join("\n");
    expect(stripDataLayer(raw)).toBe('root = Stack([\n  t,\n])\nt = TextContent("hi")');
  });

  it("auto-closes truncated input before splitting", () => {
    // autoClose can only append at the very end, so a truncated single statement round-trips
    expect(stripDataLayer("root = Stack([t]")).toBe("root = Stack([t])");
    expect(stripDataLayer('$days = "7')).toBe("");
  });

  it("returns empty for a data layer with no layout", () => {
    expect(stripDataLayer('$days = "7"\ndata = Query("list_tickets")')).toBe("");
  });
});
