import type { TrafficSegment } from "@/modules/access-log/queries";

/** Which number the chart under the tiles shows. */
export type ChartMetric = "requests" | "traffic";

/** How the page says it in the URL; absent means requests. */
export function chartMetricOf(value: unknown): ChartMetric {
  return value === "traffic" ? "traffic" : "requests";
}

/**
 * Layer colours of the traffic chart, busiest first. Fixed tokens, so the same
 * host keeps its hue across ranges; the summed remainder is always neutral.
 */
export const TRAFFIC_COLORS = [
  "var(--viz-layer-1)",
  "var(--viz-layer-2)",
  "var(--viz-layer-3)",
  "var(--viz-layer-4)",
  "var(--viz-layer-5)",
] as const;

export const TRAFFIC_REST_COLOR = "var(--viz-neutral)";

export function trafficColor(index: number, segment: TrafficSegment): string {
  return segment.host === null
    ? TRAFFIC_REST_COLOR
    : (TRAFFIC_COLORS[index] ?? TRAFFIC_REST_COLOR);
}

/**
 * Rounds a byte value up to 1, 2, 5, 10, 20, 25, 50, 100, 200, 250 or 500 of a
 * binary unit, so the axis says "20 GB" and not "21.3 GB".
 */
export function niceBytesMax(value: number): number {
  if (value <= 0) return 1024;
  const unit = 1024 ** Math.floor(Math.log(value) / Math.log(1024));
  const steps = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000];
  for (const step of steps) {
    if (value <= step * unit) return step * unit;
  }
  return 1024 * unit;
}
