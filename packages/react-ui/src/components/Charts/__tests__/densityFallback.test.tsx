// @vitest-environment jsdom
// Demo 2: a BarChart past its density limits renders its data table with
// the reason, instead of 30 unreadable bars — and without console errors.
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { BarChart, BarChartCondensed, HorizontalBarChart } from "..";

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

const dense = Array.from({ length: 30 }, (_, i) => ({
  category: `City ${i + 1}`,
  value: (i * 37) % 100,
}));
const drawable = Array.from({ length: 18 }, (_, i) => ({ category: `C${i}`, value: i }));

const renderChart = (element: React.ReactElement) => act(() => root.render(element));

describe("BarChart density degradation", () => {
  it("30 categories renders the table with the reason, not bars", () => {
    const errors: unknown[][] = [];
    const spy = vi.spyOn(console, "error").mockImplementation((...args) => errors.push(args));

    renderChart(<BarChart data={dense} categoryKey="category" isAnimationActive={false} />);

    expect(container.textContent).toContain("Too many categories (30) — showing table");
    expect(container.querySelectorAll("table tr")).toHaveLength(31); // header + 30 rows
    expect(container.querySelector("svg")).toBeNull();
    expect(errors).toEqual([]);

    spy.mockRestore();
  });

  it("covers the condensed (genui) wrapper — the guard sits in the dispatcher", () => {
    renderChart(<BarChartCondensed data={dense} categoryKey="category" />);

    expect(container.textContent).toContain("Too many categories (30) — showing table");
    expect(container.querySelector("svg")).toBeNull();
  });

  it("covers the horizontal orientation", () => {
    renderChart(<HorizontalBarChart data={dense} categoryKey="category" />);

    expect(container.textContent).toContain("Too many categories (30) — showing table");
    expect(container.querySelector("svg")).toBeNull();
  });

  it("too many grouped bars degrades too", () => {
    const data = Array.from({ length: 6 }, (_, i) => ({
      category: `C${i}`,
      s1: 1,
      s2: 2,
      s3: 3,
      s4: 4,
      s5: 5,
    }));
    renderChart(<BarChart data={data} categoryKey="category" />);

    expect(container.textContent).toContain("Too many bars (30) — showing table");
    expect(container.querySelector("svg")).toBeNull();
  });

  it("18 categories still draws bars", () => {
    renderChart(<BarChart data={drawable} categoryKey="category" isAnimationActive={false} />);

    expect(container.querySelector("svg")).not.toBeNull();
    expect(container.textContent).not.toContain("showing table");
  });
});
