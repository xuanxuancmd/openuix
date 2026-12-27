/**
 * The polar charts' container contract (Q2-D, the pie "aspect 1:1.5" Wave 1
 * change): a heightless pie reserves its slot by a preferred width:height
 * instead of self-sizing to a square, so a half-width card doesn't carry a
 * square of dead space around the circle. All values are width / height —
 * the same direction CSS `aspect-ratio` and Chart.js `aspectRatio` use.
 */

/** Overall box with the built-in stacked legend beside the circle. */
export const POLAR_ASPECT_WITH_INLINE_LEGEND = 1.5;

/** Pure circle: legend disabled or published to a remote `legendKey`. */
export const POLAR_PURE_CIRCLE_ASPECT = 1;

/**
 * Aspect-derived heights clamp into the dashboard ROW_HEIGHTS band (240–640):
 * narrow boxes stop shrinking and very wide ones let the ratio degrade
 * instead of leaving a huge empty box below the (size-clamped) circle.
 */
export const ASPECT_HEIGHT_MIN = 240;
export const ASPECT_HEIGHT_MAX = 640;

/**
 * Size assumed before the container's ResizeObserver reports (or when there
 * is none, e.g. jsdom): a 0-width container would collapse the chart to the
 * min clamp and yank its entrance animation to the final frame. The a2ui
 * VegaChart uses the same 400px pre-layout FALLBACK.
 */
export const POLAR_SEED_SIZE = 400;

/**
 * The aspect a pie's outermost box prefers when no explicit height is set.
 *
 * - Legend beside the circle (`legendVariant="stacked"`, no `legendKey`):
 *   1.5 — "circle + legend" (AVA's pie `aspect-ratio: 1.5`).
 * - Legend disabled or remote (`legendKey`): 1 — a pure circle (Chart.js
 *   radial aspectRatio semantics).
 * - `legendVariant="default"`: undefined — the compact legend stacks under
 *   the circle, a layout this contract was not measured for, so it keeps
 *   the legacy content-sized box.
 */
export function resolvePieBoxAspectRatio({
  legend,
  legendVariant,
  hasRemoteLegendKey,
}: {
  legend: boolean;
  legendVariant: "default" | "stacked";
  hasRemoteLegendKey: boolean;
}): number | undefined {
  if (!legend || hasRemoteLegendKey) return POLAR_PURE_CIRCLE_ASPECT;
  if (legendVariant === "stacked") return POLAR_ASPECT_WITH_INLINE_LEGEND;
  return undefined;
}

/**
 * The height a `width × ratio` box resolves to under the CSS
 * `aspect-ratio; min-height; max-height` clamp. Pure twin of the inline
 * styles the pie applies, so tests can pin the band without a layout
 * engine (jsdom measures nothing).
 */
export function resolveAspectBoxHeight(width: number, ratio: number): number {
  return Math.max(ASPECT_HEIGHT_MIN, Math.min(ASPECT_HEIGHT_MAX, width / ratio));
}
