import { describe, expect, it } from "vitest";
import {
  ASPECT_HEIGHT_MAX,
  ASPECT_HEIGHT_MIN,
  POLAR_ASPECT_WITH_INLINE_LEGEND,
  POLAR_PURE_CIRCLE_ASPECT,
  POLAR_SEED_SIZE,
  resolveAspectBoxHeight,
  resolvePieBoxAspectRatio,
} from "../utils/polarAspect";

describe("resolvePieBoxAspectRatio", () => {
  it("stacked legend beside the circle: 1.5 (the default genui layout)", () => {
    expect(
      resolvePieBoxAspectRatio({
        legend: true,
        legendVariant: "stacked",
        hasRemoteLegendKey: false,
      }),
    ).toBe(POLAR_ASPECT_WITH_INLINE_LEGEND);
    expect(POLAR_ASPECT_WITH_INLINE_LEGEND).toBe(1.5);
  });

  it("legend disabled: a pure circle", () => {
    expect(
      resolvePieBoxAspectRatio({ legend: false, legendVariant: "stacked", hasRemoteLegendKey: false }),
    ).toBe(POLAR_PURE_CIRCLE_ASPECT);
  });

  it("remote legendKey: a pure circle, even for the stacked variant", () => {
    expect(
      resolvePieBoxAspectRatio({ legend: true, legendVariant: "stacked", hasRemoteLegendKey: true }),
    ).toBe(POLAR_PURE_CIRCLE_ASPECT);
    expect(POLAR_PURE_CIRCLE_ASPECT).toBe(1);
  });

  it("compact default-variant legend keeps the legacy content-sized box", () => {
    expect(
      resolvePieBoxAspectRatio({
        legend: true,
        legendVariant: "default",
        hasRemoteLegendKey: false,
      }),
    ).toBeUndefined();
  });
});

describe("resolveAspectBoxHeight (the CSS clamp, as a pure twin)", () => {
  it("half-width slot 589px at 1.5 → 393px", () => {
    expect(resolveAspectBoxHeight(589, 1.5)).toBeCloseTo(392.67, 1);
  });

  it("wide containers degrade the ratio at the 640px band maximum", () => {
    expect(resolveAspectBoxHeight(1198, 1.5)).toBe(ASPECT_HEIGHT_MAX);
    expect(ASPECT_HEIGHT_MAX).toBe(640);
  });

  it("narrow containers stop shrinking at the 240px band minimum", () => {
    expect(resolveAspectBoxHeight(300, 1.5)).toBe(ASPECT_HEIGHT_MIN);
    expect(resolveAspectBoxHeight(100, 1)).toBe(ASPECT_HEIGHT_MIN);
    expect(ASPECT_HEIGHT_MIN).toBe(240);
  });

  it("a pure circle keeps 1:1 within the band", () => {
    expect(resolveAspectBoxHeight(300, 1)).toBe(300);
    expect(resolveAspectBoxHeight(589, 1)).toBe(589);
  });

  it("the pre-layout seed is the a2ui 400px fallback", () => {
    expect(POLAR_SEED_SIZE).toBe(400);
  });
});
