// @vitest-environment jsdom
// The pie's failure contract: invalid data and render errors fall back to
// the data table instead of a blank block.
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PieChart } from "..";
import { ChartErrorBoundary } from "../shared/core/ChartErrorBoundary";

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

describe("PieChart failure fallback", () => {
  it("a value column with no number in it renders the table with the reason", () => {
    act(() =>
      root.render(
        <PieChart
          data={[
            { category: "A", value: "n/a" },
            { category: "B", value: null },
          ]}
          categoryKey="category"
          dataKey="value"
        />,
      ),
    );

    expect(container.textContent).toContain("Non-numeric values — showing table");
    expect(container.querySelector("table")).not.toBeNull();
    expect(container.textContent).toContain("n/a");
    expect(container.querySelector("svg")).toBeNull();
  });

  it("individually missing values stay a chart concern, not a fallback", () => {
    act(() =>
      root.render(
        <PieChart
          data={[
            { category: "A", value: 3 },
            { category: "B", value: null },
          ]}
          categoryKey="category"
          dataKey="value"
        />,
      ),
    );

    expect(container.querySelector("svg")).not.toBeNull();
    expect(container.textContent).not.toContain("showing table");
  });

  it("a render error swaps in the data table via the boundary", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    function Bomb(): React.ReactNode {
      throw new Error("boom");
    }

    act(() =>
      root.render(
        <ChartErrorBoundary fallback={<p>fallback table</p>}>
          <Bomb />
        </ChartErrorBoundary>,
      ),
    );

    expect(container.textContent).toContain("fallback table");
    spy.mockRestore();
  });
});
