"use client";

import { useState } from "react";

import { MetricSwitch } from "@/components/metrics/metric-switch";
import { niceBytesMax, trafficColor } from "@/components/metrics/traffic";
import { useMessages } from "@/messages/client";
import { formatBytes, formatCount, formatPercent } from "@/lib/format";
import type { TrafficSegment } from "@/modules/access-log/queries";

/** The parts of a `ChartBucket` this chart needs. */
export interface TrafficBucket {
  key: string;
  /** Axis label; empty for buckets without a tick. */
  tick: string;
  /** Full label for tooltip and table. */
  label: string;
  /** Bytes of the bucket, as the tiles count them. */
  bytes: number;
  errors: number;
}

/**
 * Bytes per bucket as stacked columns: the five busiest hosts, each with its
 * own colour, and the rest summed into one grey layer. Same card and switch as
 * the requests chart, so the toggle only swaps what the heights mean.
 */
export function TrafficChart({
  title,
  buckets,
  segments,
}: {
  title: string;
  buckets: TrafficBucket[];
  /** Busiest first; the last one has `host: null` when it sums several hosts. */
  segments: TrafficSegment[];
}) {
  const [active, setActive] = useState<number | null>(null);
  const { locale, t } = useMessages();
  const c = t.metrics.chart;
  const tr = t.metrics.traffic;
  const size = (n: number) => formatBytes(n, locale);
  const label = (segment: TrafficSegment) =>
    segment.host ?? tr.other(segment.hosts);
  const valueOf = (segment: TrafficSegment, index: number) =>
    segment.series[index] ?? 0;
  const all = segments.reduce((sum, segment) => sum + segment.bytes, 0);
  const max = niceBytesMax(Math.max(0, ...buckets.map(({ bytes }) => bytes)));
  const ticks = [max, max / 2, 0];
  const current = active === null ? null : buckets[active];
  const activeTotal = current?.bytes ?? 0;

  return (
    <section
      aria-labelledby="traffic-heading"
      className="surface flex flex-col gap-3 p-5 md:p-7"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h2 id="traffic-heading" className="heading">
          {title}
        </h2>
        <MetricSwitch />
      </div>
      {all === 0 ? (
        <p className="text-sm text-muted-foreground">{tr.empty}</p>
      ) : (
        <>
          <div className="flex gap-2">
            <div
              aria-hidden
              className="flex h-48 flex-col justify-between text-right text-xs text-muted-foreground tabular-nums"
            >
              {ticks.map((tick) => (
                <span key={tick} className="-my-1.5 leading-3">
                  {size(tick)}
                </span>
              ))}
            </div>
            <div className="relative min-w-0 flex-1">
              <div
                aria-hidden
                className="absolute inset-0 flex flex-col justify-between"
              >
                {ticks.map((tick) => (
                  <span
                    key={tick}
                    className="block h-px"
                    style={{ background: "var(--viz-grid)" }}
                  />
                ))}
              </div>
              <div
                className="relative flex h-48 items-end gap-[2px]"
                onPointerLeave={() => setActive(null)}
              >
                {buckets.map((bucket, index) => {
                  const stack = segments.map((segment, layer) => ({
                    layer,
                    value: valueOf(segment, index),
                    color: trafficColor(layer, segment),
                  }));
                  // The topmost layer carries the rounded cap.
                  let topLayer = -1;
                  for (const { layer, value } of stack) {
                    if (value > 0) topLayer = layer;
                  }
                  return (
                    <button
                      key={bucket.key}
                      type="button"
                      aria-label={tr.bucket(bucket.label, size(bucket.bytes))}
                      onPointerEnter={() => setActive(index)}
                      onFocus={() => setActive(index)}
                      onBlur={() => setActive(null)}
                      className="group flex h-full min-w-0 flex-1 cursor-default flex-col-reverse justify-start rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                    >
                      {stack.map(({ layer, value, color }) =>
                        value > 0 ? (
                          <span
                            key={layer}
                            className={
                              layer === topLayer
                                ? "block w-full rounded-t-[4px] transition-opacity group-hover:opacity-80 group-focus-visible:opacity-80"
                                : "block w-full transition-opacity group-hover:opacity-80 group-focus-visible:opacity-80"
                            }
                            style={{
                              height: `${(value / max) * 100}%`,
                              // Keep a busy hour visible when the range is long.
                              minHeight: value > 0 ? 1 : 0,
                              background: color,
                            }}
                          />
                        ) : null,
                      )}
                    </button>
                  );
                })}
              </div>
              {current && active !== null ? (
                <div
                  role="status"
                  className="pointer-events-none absolute top-0 z-10 flex w-max max-w-80 min-w-60 -translate-x-1/2 flex-col gap-0.5 rounded-2xl bg-popover px-3.5 py-2.5 text-xs shadow-soft-lg"
                  style={{
                    left: `clamp(5.5rem, ${((active + 0.5) / buckets.length) * 100}%, calc(100% - 5.5rem))`,
                  }}
                >
                  <span className="text-sm font-semibold tabular-nums">
                    {size(activeTotal)}
                  </span>
                  <span className="mb-0.5 text-muted-foreground">
                    {current.label}
                  </span>
                  {segments.map((segment, layer) => {
                    const value = valueOf(segment, active);
                    if (value === 0) return null;
                    return (
                      <span
                        key={segment.host ?? "rest"}
                        className="flex items-center gap-1.5 tabular-nums"
                      >
                        <span
                          className="size-2 shrink-0 rounded-sm"
                          style={{ background: trafficColor(layer, segment) }}
                        />
                        <span className="mono min-w-0 max-w-44 truncate">
                          {label(segment)}
                        </span>
                        <span className="ml-auto shrink-0 pl-2 whitespace-nowrap text-muted-foreground">
                          {size(value)} ·{" "}
                          {formatPercent(value, activeTotal, locale)}
                        </span>
                      </span>
                    );
                  })}
                  {current.errors > 0 ? (
                    <span className="mt-0.5 text-muted-foreground tabular-nums">
                      {c.errors(formatCount(current.errors, locale))}
                    </span>
                  ) : null}
                </div>
              ) : null}
              <div
                aria-hidden
                className="mt-1 flex gap-[2px] text-xs text-muted-foreground"
              >
                {buckets.map((bucket, index) => (
                  <span
                    key={bucket.key}
                    className="relative h-4 min-w-0 flex-1"
                  >
                    {bucket.tick ? (
                      <span
                        className={`absolute whitespace-nowrap ${
                          index === buckets.length - 1
                            ? "right-0"
                            : index === 0
                              ? "left-0"
                              : "left-1/2 -translate-x-1/2"
                        }`}
                      >
                        {bucket.tick}
                      </span>
                    ) : null}
                  </span>
                ))}
              </div>
            </div>
          </div>
          <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs">
            {segments.map((segment, layer) => (
              <li
                key={segment.host ?? "rest"}
                className="flex min-w-0 items-center gap-1.5"
              >
                <span
                  aria-hidden
                  className="size-2 shrink-0 rounded-sm"
                  style={{ background: trafficColor(layer, segment) }}
                />
                <span className="mono max-w-56 truncate">{label(segment)}</span>
                <span className="text-muted-foreground tabular-nums">
                  {size(segment.bytes)} ·{" "}
                  {formatPercent(segment.bytes, all, locale)}
                </span>
              </li>
            ))}
          </ul>
          <details className="text-sm">
            <summary className="min-h-11 cursor-pointer py-2 text-muted-foreground md:min-h-0">
              {c.asTable}
            </summary>
            <div className="max-h-72 overflow-auto">
              <table className="w-full text-left tabular-nums">
                <thead className="text-muted-foreground">
                  <tr>
                    <th className="py-1 pr-4 font-normal">{c.period}</th>
                    {segments.map((segment) => (
                      <th
                        key={segment.host ?? "rest"}
                        className="py-1 pr-4 text-right font-normal whitespace-nowrap"
                      >
                        {label(segment)}
                      </th>
                    ))}
                    <th className="py-1 text-right font-normal">
                      {tr.totalColumn}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {buckets.map((bucket, index) => (
                    <tr key={bucket.key} className="border-t">
                      <td className="py-1 pr-4 whitespace-nowrap">
                        {bucket.label}
                      </td>
                      {segments.map((segment) => (
                        <td
                          key={segment.host ?? "rest"}
                          className="py-1 pr-4 text-right whitespace-nowrap"
                        >
                          {valueOf(segment, index) === 0
                            ? "–"
                            : size(valueOf(segment, index))}
                        </td>
                      ))}
                      <td className="py-1 text-right whitespace-nowrap">
                        {size(bucket.bytes)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </section>
  );
}
