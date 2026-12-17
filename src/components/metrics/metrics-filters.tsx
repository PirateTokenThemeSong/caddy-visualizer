"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";

import { HostSelect } from "@/components/host-select";
import type { ChartMetric } from "@/components/metrics/traffic";
import { useMessages } from "@/messages/client";
import type { HostOption } from "@/modules/access-log/hosts";
import { RANGES, type Range } from "@/modules/access-log/queries";

/** One row above everything it scopes: time range first, then host. */
export function MetricsFilters({
  range,
  metric,
  host,
  hosts,
}: {
  range: Range;
  /** Carried through the links, so the chart keeps its mode. */
  metric: ChartMetric;
  host: string | null;
  hosts: HostOption[];
}) {
  const router = useRouter();
  const { t } = useMessages();
  const href = (next: { range?: Range; host?: string | null }) => {
    const params = new URLSearchParams();
    params.set("range", next.range ?? range);
    const h = next.host === undefined ? host : next.host;
    if (h) params.set("host", h);
    if (metric === "traffic") params.set("metric", metric);
    return `/metrics?${params.toString()}`;
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <nav
        aria-label={t.metrics.range}
        className="surface-pressed flex p-1 schematic:gap-1"
      >
        {RANGES.map((r) => (
          <Link
            key={r}
            href={href({ range: r })}
            aria-current={r === range ? "page" : undefined}
            className="inline-flex min-h-10 items-center rounded-full px-4 text-sm font-medium text-muted-foreground transition-[color,background-color,box-shadow] duration-200 hover:text-foreground aria-[current=page]:bg-card aria-[current=page]:text-foreground aria-[current=page]:shadow-soft-sm md:min-h-8 schematic:rounded-md schematic:px-3.5 schematic:aria-[current=page]:font-semibold"
          >
            {t.metrics.ranges[r]}
          </Link>
        ))}
      </nav>
      <HostSelect
        id="metrics-host"
        value={host}
        options={hosts}
        onChange={(next) => router.push(href({ host: next }))}
      />
    </div>
  );
}
