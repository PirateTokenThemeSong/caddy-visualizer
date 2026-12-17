"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";

import { chartMetricOf, type ChartMetric } from "@/components/metrics/traffic";
import { useMessages } from "@/messages/client";

/**
 * Requests/Traffic toggle of the chart card. Two links, so the choice lives in
 * the URL (`?metric=traffic`) next to the range and the host: a view can be
 * linked, and the back button undoes the switch.
 */
export function MetricSwitch() {
  const { t } = useMessages();
  const pathname = usePathname();
  const search = useSearchParams();
  const current = chartMetricOf(search.get("metric"));
  const href = (metric: ChartMetric) => {
    const params = new URLSearchParams(search.toString());
    if (metric === "requests") params.delete("metric");
    else params.set("metric", metric);
    return `${pathname}?${params.toString()}`;
  };
  const modes: ChartMetric[] = ["requests", "traffic"];
  return (
    <nav
      aria-label={t.metrics.chart.metric.label}
      className="surface-pressed flex p-1 schematic:gap-1"
    >
      {modes.map((mode) => (
        <Link
          key={mode}
          href={href(mode)}
          aria-current={mode === current ? "page" : undefined}
          className="inline-flex h-7 items-center rounded-full px-3 text-xs font-medium text-muted-foreground transition-[color,background-color,box-shadow] duration-200 hover:text-foreground aria-[current=page]:bg-card aria-[current=page]:text-foreground aria-[current=page]:shadow-soft-sm schematic:rounded-md schematic:aria-[current=page]:font-semibold"
        >
          {t.metrics.chart.metric[mode]}
        </Link>
      ))}
    </nav>
  );
}
