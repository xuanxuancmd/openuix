import { describe, expect, it } from "vitest";
import type { Contract, ModelView } from "../../index";
import { CONTRACT_JSON_SCHEMA, validateContract } from "../../index";
import { ticketsContract } from "./tickets";

describe("validateContract (§4.3)", () => {
  it("accepts the demo contract", () => {
    expect(validateContract(ticketsContract)).toEqual({ ok: true, errs: [] });
  });

  it("flags an invalid tool name", () => {
    expect(validateContract({ ...ticketsContract, tool: "List-Tickets" }).errs.join()).toContain(
      "tool",
    );
  });

  it("flags fields that drift from projection.rows keys", () => {
    const modelView: ModelView = {
      ...ticketsContract.modelView,
      fields: ["title", "day", "amount", "priority"],
    };
    expect(validateContract({ ...ticketsContract, modelView }).errs.join()).toContain("fields");
  });

  it("flags defaults keys that drift from projection keys", () => {
    const modelView: ModelView = { ...ticketsContract.modelView, defaults: { rows: [] } };
    expect(validateContract({ ...ticketsContract, modelView }).errs.join()).toContain("defaults");
  });

  it("flags alias targets that are not contract fields", () => {
    const c = { ...ticketsContract, aliases: { ...ticketsContract.aliases, weight: "mass" } };
    expect(validateContract(c).errs.join()).toContain("mass");
  });

  it("flags alias keys that collide with canonical fields", () => {
    const c = { ...ticketsContract, aliases: { ...ticketsContract.aliases, title: "day" } };
    expect(validateContract(c).errs.join()).toContain("title");
  });

  it("flags a negative refreshInterval", () => {
    const modelView: ModelView = { ...ticketsContract.modelView, refreshInterval: -1 };
    expect(validateContract({ ...ticketsContract, modelView }).errs.join()).toContain(
      "refreshInterval",
    );
  });

  it("flags a state default whose type mismatches", () => {
    const modelView: ModelView = {
      ...ticketsContract.modelView,
      states: { ...ticketsContract.modelView.states, days: { type: "string", default: 7 } },
    };
    expect(validateContract({ ...ticketsContract, modelView }).errs.join()).toContain("default");
  });

  it("flags a state default outside its options", () => {
    const modelView: ModelView = {
      ...ticketsContract.modelView,
      states: {
        ...ticketsContract.modelView.states,
        days: {
          type: "string",
          default: "14",
          options: [
            ["7", "近7天"],
            ["30", "近30天"],
          ],
        },
      },
    };
    expect(validateContract({ ...ticketsContract, modelView }).errs.join()).toContain(
      "default 必须是 options",
    );
  });

  it("flags row paths from different arrays", () => {
    const c: Contract = {
      ...ticketsContract,
      projection: {
        rows: {
          title: "list[*].subject",
          day: "rows[*].created_at",
          amount: "list[*].amount",
          status: "list[*].status",
        },
        total: "meta.total",
      },
    };
    expect(validateContract(c).errs.join()).toContain("数组前缀");
  });

  it("flags a row path without an array segment", () => {
    const c: Contract = {
      ...ticketsContract,
      projection: {
        rows: { ...ticketsContract.projection.rows, title: "meta.subject" },
        total: "meta.total",
      },
    };
    expect(validateContract(c).errs.join()).toContain("[*]");
  });

  it("flags a nested array segment after the shared prefix (flat row projection, §4.2)", () => {
    const c: Contract = {
      ...ticketsContract,
      projection: {
        rows: { ...ticketsContract.projection.rows, title: "list[*].tags[*].name" },
        total: "meta.total",
      },
    };
    expect(validateContract(c).errs.join()).toContain("不得再含数组段");
    // the demo contract's flat paths stay accepted
    expect(validateContract(ticketsContract).ok).toBe(true);
  });

  it("flags projection paths that do not resolve in backendSchema", () => {
    const c: Contract = {
      ...ticketsContract,
      projection: {
        rows: { ...ticketsContract.projection.rows, title: "list[*].summary" },
        total: "meta.total",
      },
    };
    expect(validateContract(c).errs.join()).toContain("不可解析");
  });

  it("flags a scalar path carrying an array segment", () => {
    const c: Contract = {
      ...ticketsContract,
      projection: { ...ticketsContract.projection, total: "list[*].amount" },
    };
    expect(validateContract(c).errs.join()).toContain("不得包含数组段");
  });
});

describe("CONTRACT_JSON_SCHEMA (§4.3)", () => {
  it("requires the six core blocks", () => {
    expect(CONTRACT_JSON_SCHEMA.required).toEqual([
      "contractVersion",
      "tool",
      "rest",
      "backendSchema",
      "projection",
      "modelView",
    ]);
  });

  it("constrains the tool name and REST method", () => {
    const properties = CONTRACT_JSON_SCHEMA.properties as Record<
      string,
      { properties?: Record<string, unknown> }
    >;
    expect(properties.tool).toEqual({ type: "string", pattern: "^[a-z][a-z0-9_]*$" });
    expect(properties.rest?.properties).toMatchObject({
      method: { enum: ["GET", "POST", "PUT", "DELETE"] },
    });
  });
});
