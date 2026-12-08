import { Globe2 } from "lucide-react";
import type { Metadata } from "next";

import { EmptyState } from "@/components/empty-state";
import { VisitorsFilters } from "@/components/visitors/visitors-filters";
import { VisitorsTiles } from "@/components/visitors/visitors-tiles";
import { CountryTable } from "@/components/visitors/country-table";
import { IpTable } from "@/components/visitors/ip-table";
import { WorldMap } from "@/components/visitors/world-map";
import { getI18n } from "@/i18n/server";
import { normalizeHost } from "@/modules/access-log/parser";
import { RANGES } from "@/modules/access-log/queries";
import { loadVisitorsReport } from "@/server/access-log/visitors";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getI18n()).t.visitors.title };
}

export default async function VisitorsPage({
  searchParams,
}: PageProps<"/visitors">) {
  const params = await searchParams;
  const range = RANGES.find((r) => r === params.range) ?? "24h";
  const host =
    typeof params.host === "string" ? normalizeHost(params.host) : null;
  const [{ report, hosts, geo }, { t }] = await Promise.all([
    loadVisitorsReport({ range, host: host ?? undefined }),
    getI18n(),
  ]);
  const v = t.visitors;

  return (
    <div className="flex flex-col gap-5 md:gap-7">
      <VisitorsFilters range={range} host={host} hosts={hosts} geo={geo} />
      {report.totals.requests === 0 ? (
        <EmptyState
          icon={Globe2}
          title={v.emptyTitle}
          description={v.emptyText}
        />
      ) : (
        <>
          <VisitorsTiles report={report} />
          <section
            aria-labelledby="visitors-map-heading"
            className="surface flex flex-col gap-3 p-5 md:p-7"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="visitors-map-heading" className="heading">
                {v.mapHeading}
              </h2>
              <p className="text-xs text-muted-foreground">{v.mapHint}</p>
            </div>
            <WorldMap
              label={v.mapHeading}
              countries={report.countries.map((row) => ({
                country: row.country,
                requests: row.requests,
                rejected: row.rejected,
              }))}
            />
          </section>
          <CountryTable countries={report.countries} range={range} />
          <IpTable ips={report.ips} />
        </>
      )}
    </div>
  );
}
