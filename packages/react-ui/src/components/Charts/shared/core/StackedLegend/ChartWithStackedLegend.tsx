import clsx from "clsx";
import { type ReactNode, useId, useRef } from "react";
import { useContainerSize } from "../../../hooks/core/useContainerSize";
import { CHART_CLASS_PREFIX } from "../../../utils/constants";
import { ASPECT_HEIGHT_MAX } from "../../../utils/polarAspect";
import { LegendStoreProvider } from "../legend/LegendStoreProvider";
import { StackedLegend } from "./StackedLegend";

/** Width from which the chart and its stacked legend sit side by side. */
export const STACKED_LEGEND_ROW_BREAKPOINT = 400;

const CLASS = `${CHART_CLASS_PREFIX}-chart-with-stacked-legend`;

const toCssSize = (value: number | string | undefined) =>
  typeof value === "number" ? `${value}px` : value;

/**
 * A polar chart with its built-in stacked legend — the `legendVariant="stacked"`
 * layout of the Pie and Radial charts: chart and legend side by side (half the
 * width each) from 400px up, the legend under the chart when narrower. Chart
 * and legend share a local legend store, so hovering or toggling a legend row
 * drives the chart and the reverse. `width`, `height` and `className` size and
 * style the whole layout.
 */
export function ChartWithStackedLegend({
  children,
  width,
  height,
  className,
  aspectRatio,
}: {
  children: ReactNode;
  width?: number | string;
  height?: number | string;
  className?: string;
  /**
   * Preferred width:height for the whole box when `height` is unset and the
   * legend sits beside the chart (the "circle + legend" aspect contract).
   * Sizing still goes through CSS + the measured layout — this only sets
   * `aspect-ratio` (clamped by the 240–640 band's `max-height`) on the
   * container; an explicit `height` always wins. Below the row breakpoint
   * the legend stacks under the chart, so the box keeps sizing to content.
   */
  aspectRatio?: number;
}) {
  const legendKey = useId();
  const ref = useRef<HTMLDivElement>(null);
  const { width: layoutWidth } = useContainerSize(ref, width);
  const isRow = layoutWidth >= STACKED_LEGEND_ROW_BREAKPOINT;
  // The `--row` min-height (296px, the legend column's height) floors this
  // box above the band's 240px minimum, so only the max clamp is set here.
  const boxAspectRatio = height === undefined && isRow ? aspectRatio : undefined;

  return (
    <LegendStoreProvider legendKey={legendKey}>
      <div
        ref={ref}
        className={clsx(CLASS, isRow ? `${CLASS}--row` : `${CLASS}--column`, className)}
        style={{
          width: toCssSize(width),
          height: toCssSize(height),
          ...(boxAspectRatio !== undefined && {
            aspectRatio: String(boxAspectRatio),
            maxHeight: ASPECT_HEIGHT_MAX,
          }),
        }}
      >
        <div className={`${CLASS}__chart`}>{children}</div>
        <div className={`${CLASS}__legend`}>
          {/* Side by side the list scrolls; stacked, the width drives show-more.
              Rows show each item's share. */}
          <StackedLegend format="percentage" containerWidth={isRow ? undefined : layoutWidth} />
        </div>
      </div>
    </LegendStoreProvider>
  );
}
