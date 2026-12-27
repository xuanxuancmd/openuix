import type { ChartData } from "../types";
import { getDataKeys } from "./dataUtils";

/**
 * Density past which a chart is unreadable and renders as its data table
 * instead (AVA's report.mjs hard-render rules: bars shrink toward ~2px each
 * on a phone width). The thresholds are inclusive limits — a chart AT the
 * limit still draws.
 */
export const MAX_CHART_CATEGORIES = 18;
export const MAX_CHART_SERIES = 6;
export const MAX_CHART_BARS = 24;

export interface ChartDensityVerdict {
  /** Why the chart degraded, in the tone of "No data available" — e.g.
   * "Too many categories (30) — showing table". */
  reason: string;
}

/**
 * Which density limit a chart's data breaks, if any. Pure: the same data and
 * keys always give the same verdict, so the guard is unit-testable without
 * rendering.
 */
export function evaluateChartDensity({
  data,
  categoryKey,
  stacked,
}: {
  data: ChartData;
  categoryKey: string;
  /** Stacked bars share one band per category, so they count once per row. */
  stacked: boolean;
}): ChartDensityVerdict | undefined {
  const categories = data.length;
  if (categories > MAX_CHART_CATEGORIES) {
    return { reason: `Too many categories (${categories}) — showing table` };
  }
  const series = getDataKeys(data, categoryKey).length;
  if (series > MAX_CHART_SERIES) {
    return { reason: `Too many series (${series}) — showing table` };
  }
  const bars = stacked ? categories : categories * series;
  if (bars > MAX_CHART_BARS) {
    return { reason: `Too many bars (${bars}) — showing table` };
  }
  return undefined;
}
