"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";

import { useI18n } from "@/i18n/client";
import { RANGES, type Range } from "@/modules/access-log/queries";

/** Range, host and the state of the country database, above the map. */
export function VisitorsFilters({
  range,
  host,
  hosts,
  geo,
}: {
  range: Range;
  host: string | null;
  hosts: string[];
  geo: {
    state: "off" | "missing" | "ready";
    build: string | null;
    lastError: string | null;
  };
}) {
  const router = useRouter();
  const { t } = useI18n();
  const v = t.visitors;
  const href = (next: { range?: Range; host?: string | null }) => {
    const params = new URLSearchParams();
    params.set("range", next.range ?? range);
    const h = next.host === undefined ? host : next.host;
    if (h) params.set("host", h);
    return `/visitors?${params.toString()}`;
  };
  return (
    <div className="flex flex-col gap-2">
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
        <label className="sr-only" htmlFor="visitors-host">
          {t.metrics.host}
        </label>
        <select
          id="visitors-host"
          value={host ?? ""}
          onChange={(event) =>
            router.push(href({ host: event.target.value || null }))
          }
          className="field h-11 max-w-full min-w-0 px-3.5 text-sm md:h-10"
        >
          <option value="">{t.metrics.allHosts}</option>
          {host && !hosts.includes(host) ? (
            <option value={host}>{host}</option>
          ) : null}
          {hosts.map((h) => (
            <option key={h} value={h}>
              {h}
            </option>
          ))}
        </select>
      </div>
      {geo.state === "ready" ? (
        <p className="text-xs text-muted-foreground">
          {v.geoReady(geo.build ?? "")}
        </p>
      ) : (
        <p className="text-xs text-(--viz-warning,var(--ember-ink))">
          {geo.state === "off"
            ? v.geoOff
            : geo.lastError !== null
              ? v.geoFailed(geo.lastError)
              : v.geoPending}
        </p>
      )}
    </div>
  );
}
