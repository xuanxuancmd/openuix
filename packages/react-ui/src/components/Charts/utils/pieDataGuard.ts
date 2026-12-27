import type { ChartData } from "../types";
import { toChartNumber } from "./chartValue";

/**
 * Whether a pie has anything to draw: at least one row whose value column
 * resolves to a number. Data with no drawable value at all would render a
 * blank ring of "No data" wedges — an empty block — so the pie falls back
 * to its data table instead. Rows whose value is individually missing stay
 * supported (the pie shows them as missing wedges); only all-missing data
 * is invalid.
 */
export function hasDrawablePieValues(data: ChartData, dataKey: string): boolean {
  for (const row of data) {
    if (toChartNumber(row[dataKey]) !== null) return true;
  }
  return false;
}
