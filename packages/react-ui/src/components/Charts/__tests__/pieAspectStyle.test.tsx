// @vitest-environment jsdom
// The aspect contract's style wiring: the 1.5 / 1.0 preferences land on the
// right DOM layer (the stacked-legend wrapper vs the chart's own container),
// and an explicit height opts out. jsdom cannot lay the boxes out — the
// measured geometry (589×393 etc.) is verified on the browser /verify page —
// but it does keep inline `aspect-ratio`, so the wiring is assertable here.
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { LegendStoreProvider, PieChart } from "..";

const data = [
  { category: "A", value: 3 },
  { category: "B", value: 5 },
];

beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  // jsdom has no canvas; the charts measure label widths with one.
  (HTMLCanvasElement.prototype as any).getContext = () => ({
    font: "",
    measureText: (t: string) => ({ width: String(t).length * 7 }),
  });
});

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const renderPie = (props: Record<string, unknown>) =>
  act(() => root.render(<PieChart data={data} categoryKey="category" dataKey="value" {...props} />));

// A numeric width makes ChartWithStackedLegend measure 500px without layout,
// so it takes its row mode (the only mode the aspect contract applies in).
const wrapperStyle = () =>
  container.querySelector<HTMLElement>(".openui-chart-with-stacked-legend")?.style;
const boxStyle = () =>
  container.querySelector<HTMLElement>(".openui-pie-chart-container")?.style;

describe("pie aspect contract wiring", () => {
  it("stacked legend (the default) carries 1.5 on the wrapper box", () => {
    renderPie({ width: 500 });

    expect(wrapperStyle()?.aspectRatio).toBe("1.5");
    expect(wrapperStyle()?.maxHeight).toBe("640px");
    // The chart inside keeps its own square clamp — no aspect on it.
    expect(boxStyle()?.aspectRatio).toBe("");
  });

  it("an explicit height wins over the aspect", () => {
    renderPie({ width: 500, height: 300 });

    expect(wrapperStyle()?.aspectRatio).toBe("");
  });

  it("legend disabled: the chart's own box is a pure 1:1 circle", () => {
    renderPie({ width: 500, legend: false });

    expect(wrapperStyle()).toBeUndefined(); // no stacked-legend wrapper at all
    expect(boxStyle()?.aspectRatio).toBe("1");
    expect(boxStyle()?.minHeight).toBe("240px");
    expect(boxStyle()?.maxHeight).toBe("640px");
  });

  it("a remote legendKey: same pure 1:1 circle on the chart's own box", () => {
    act(() =>
      root.render(
        <LegendStoreProvider legendKey="remote">
          <PieChart
            data={data}
            categoryKey="category"
            dataKey="value"
            width={500}
            legendKey="remote"
          />
        </LegendStoreProvider>,
      ),
    );

    expect(wrapperStyle()).toBeUndefined();
    expect(boxStyle()?.aspectRatio).toBe("1");
  });

  it("empty data keeps the compact empty-state box (no aspect reservation)", () => {
    renderPie({ data: null, width: 500 });

    expect(wrapperStyle()?.aspectRatio).toBe("");
  });
});
