import clsx from "clsx";

import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../../../../Table";
import type { ChartData, ChartValue } from "../../../types";
import { MISSING_VALUE_LABEL } from "../../../utils/chartValue";
import { CHART_CLASS_PREFIX } from "../../../utils/constants";
import { getDataKeys } from "../../../utils/dataUtils";

export interface ChartFallbackTableProps<T extends ChartData> {
  data: T;
  categoryKey: keyof T[number];
  /** Why the chart didn't render — shown above the table. */
  reason: string;
  className?: string;
  /** Accessible name for the table region. */
  label?: string;
}

const cellText = (value: ChartValue): string =>
  value === null || value === undefined || value === "" ? MISSING_VALUE_LABEL : String(value);

/**
 * The table a chart degrades to instead of drawing: past its density limits
 * (BarChart), with nothing drawable (a pie whose value column has no number
 * in it), or when its render throws (behind ChartErrorBoundary). Composes
 * the shared Table primitives so the fallback inherits the design tokens
 * consumers already load, with the same muted reason line the empty state
 * uses — never a blank hole where a chart used to be.
 */
export function ChartFallbackTable<T extends ChartData>({
  data,
  categoryKey,
  reason,
  className,
  label = "Chart data",
}: ChartFallbackTableProps<T>) {
  const catKey = String(categoryKey);
  const seriesKeys = getDataKeys(data, catKey);

  return (
    <div
      className={clsx(`${CHART_CLASS_PREFIX}-chart-fallback`, className)}
      role="region"
      aria-label={label}
    >
      <span className={`${CHART_CLASS_PREFIX}-chart-fallback-reason`}>{reason}</span>
      <Table aria-label={label}>
        <TableHeader>
          <TableRow>
            <TableHead key={catKey}>{catKey}</TableHead>
            {seriesKeys.map((key) => (
              <TableHead key={key} align="right">
                {key}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.map((row, i) => (
            // Static fallback list — row order is fixed, so the index is a
            // stable key even with duplicate category labels.
            <TableRow key={i}>
              <TableCell>{cellText(row[catKey])}</TableCell>
              {seriesKeys.map((key) => (
                <TableCell key={key} align="right">
                  {cellText(row[key])}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
