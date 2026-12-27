import { describe, expect, it } from "vitest";
import {
  evaluateChartDensity,
  MAX_CHART_BARS,
  MAX_CHART_CATEGORIES,
  MAX_CHART_SERIES,
} from "../utils/density";

const rows = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ category: `C${i}`, value: i }));

const seriesRows = (categories: number, series: string[]) =>
  Array.from({ length: categories }, (_, i) => ({
    category: `C${i}`,
    ...Object.fromEntries(series.map((s, j) => [s, i * (j + 1)])),
  }));

describe("density thresholds", () => {
  it("exposes the AVA report.mjs limits", () => {
    expect(MAX_CHART_CATEGORIES).toBe(18);
    expect(MAX_CHART_SERIES).toBe(6);
    expect(MAX_CHART_BARS).toBe(24);
  });
});

describe("evaluateChartDensity", () => {
  it("at every limit still draws", () => {
    expect(evaluateChartDensity({ data: rows(18), categoryKey: "category", stacked: false }))
      .toBeUndefined();
    expect(
      evaluateChartDensity({
        data: seriesRows(4, ["s1", "s2", "s3", "s4", "s5", "s6"]),
        categoryKey: "category",
        stacked: false,
      }),
    ).toBeUndefined();
  });

  it("over the category limit says why", () => {
    expect(evaluateChartDensity({ data: rows(30), categoryKey: "category", stacked: false }))
      .toEqual({ reason: "Too many categories (30) — showing table" });
  });

  it("the category limit wins over series and bars (30 categories is the demo case)", () => {
    // 30 categories × 3 series would also break the bars limit, but the
    // category reason is the actionable one.
    expect(
      evaluateChartDensity({
        data: seriesRows(30, ["s1", "s2", "s3"]),
        categoryKey: "category",
        stacked: false,
      }),
    ).toEqual({ reason: "Too many categories (30) — showing table" });
  });

  it("over the series limit says why", () => {
    expect(
      evaluateChartDensity({
        data: seriesRows(5, ["s1", "s2", "s3", "s4", "s5", "s6", "s7"]),
        categoryKey: "category",
        stacked: true,
      }),
    ).toEqual({ reason: "Too many series (7) — showing table" });
  });

  it("grouped bars multiply: 6 categories × 5 series crosses the bars limit", () => {
    expect(
      evaluateChartDensity({
        data: seriesRows(6, ["s1", "s2", "s3", "s4", "s5"]),
        categoryKey: "category",
        stacked: false,
      }),
    ).toEqual({ reason: "Too many bars (30) — showing table" });
  });

  it("stacked bars share a band: 18 categories × any series stays drawable", () => {
    expect(
      evaluateChartDensity({
        data: seriesRows(18, ["s1", "s2"]),
        categoryKey: "category",
        stacked: true,
      }),
    ).toBeUndefined();
  });

  it("empty data stays a chart concern (the empty-state guard owns it)", () => {
    expect(evaluateChartDensity({ data: [], categoryKey: "category", stacked: false }))
      .toBeUndefined();
  });
});
