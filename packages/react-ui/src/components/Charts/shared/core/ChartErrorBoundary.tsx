import React from "react";

interface ChartErrorBoundaryProps {
  /** Rendered instead of the chart when it throws — the data table fallback. */
  fallback: React.ReactNode;
  children: React.ReactNode;
}

/**
 * The chart-local error boundary behind the fallback-table contract: a
 * chart that throws renders its data as a table instead of leaving a blank
 * hole. The Renderer's ElementErrorBoundary keeps the last good sibling
 * around a failed component, but the failed chart itself would otherwise
 * vanish — this boundary swaps in its table. Intentionally silent: the
 * host's error channel reports upstream, and the fallback is the visible
 * contract.
 */
export class ChartErrorBoundary extends React.Component<
  ChartErrorBoundaryProps,
  { failed: boolean }
> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
