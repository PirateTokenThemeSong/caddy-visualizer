"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";

import { useI18n } from "@/i18n/client";
import { RANGES, type Range } from "@/modules/access-log/queries";
import { VISITOR_VIEWS, type VisitorView } from "@/modules/access-log/visitors";

/**
 * Range, grouping (country or city), host and the state of the GeoIP
 * databases, above the map.
 */
export function VisitorsFilters({
  range,
  view,
  host,
  hosts,
  geo,
}: {
  range: Range;
  view: VisitorView;
  host: string | null;
  hosts: string[];
  geo: {
    country: {
      state: "off" | "missing" | "ready";
      build: string | null;
      lastError: string | null;
    };
    city: {
      state: "off" | "missing" | "ready";
      build: string | null;
      lastError: string | null;
    };
  };
}) {
  const router = useRouter();
  const { t } = useI18n();
  const v = t.visitors;
  const href = (next: {
    range?: Range;
    view?: VisitorView;
    host?: string | null;
  }) => {
    const params = new URLSearchParams();
    params.set("range", next.range ?? range);
    const grouped = next.view ?? view;
    if (grouped !== "countries") params.set("view", grouped);
    const h = next.host === undefined ? host : next.host;
    if (h) params.set("host", h);
    return `/visitors?${params.toString()}`;
  };
  const groups: Record<VisitorView, string> = {
    countries: v.byCountry,
    cities: v.byCity,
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
        <nav
          aria-label={v.grouping}
          className="surface-pressed flex p-1 schematic:gap-1"
        >
          {VISITOR_VIEWS.map((group) => (
            <Link
              key={group}
              href={href({ view: group })}
              aria-current={group === view ? "page" : undefined}
              className="inline-flex min-h-10 items-center rounded-full px-4 text-sm font-medium text-muted-foreground transition-[color,background-color,box-shadow] duration-200 hover:text-foreground aria-[current=page]:bg-card aria-[current=page]:text-foreground aria-[current=page]:shadow-soft-sm md:min-h-8 schematic:rounded-md schematic:px-3.5 schematic:aria-[current=page]:font-semibold"
            >
              {groups[group]}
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
      {geo.country.state === "ready" ? (
        <p className="text-xs text-muted-foreground">
          {geo.city.state === "ready"
            ? v.geoCityReady(geo.city.build ?? "")
            : geo.city.state === "missing"
              ? v.geoCityPending
              : v.geoCityOff}
        </p>
      ) : (
        <p className="text-xs text-(--viz-warning,var(--ember-ink))">
          {geo.country.state === "off"
            ? v.geoOff
            : geo.country.lastError !== null
              ? v.geoFailed(geo.country.lastError)
              : v.geoPending}
        </p>
      )}
    </div>
  );
}
