import { Globe2 } from "lucide-react";
import type { Metadata } from "next";

import { EmptyState } from "@/components/empty-state";
import { IdentitiesPanel } from "@/components/visitors/identities-panel";
import { VisitorsFilters } from "@/components/visitors/visitors-filters";
import { VisitorsTiles } from "@/components/visitors/visitors-tiles";
import { CityTable } from "@/components/visitors/city-table";
import { CountryTable } from "@/components/visitors/country-table";
import { IpTable } from "@/components/visitors/ip-table";
import { WorldMap } from "@/components/visitors/world-map";
import { getMessages } from "@/messages/server";
import { hostFilterValue, parseHostFilter } from "@/modules/access-log/hosts";
import { RANGES } from "@/modules/access-log/queries";
import { VISITOR_VIEWS, type VisitorView } from "@/modules/access-log/visitors";
import { loadVisitorsReport } from "@/server/access-log/visitors";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getMessages()).t.visitors.title };
}

export default async function VisitorsPage({
  searchParams,
}: PageProps<"/visitors">) {
  const params = await searchParams;
  const range = RANGES.find((r) => r === params.range) ?? "24h";
  const view =
    VISITOR_VIEWS.find((v) => v === params.view) ??
    ("countries" as VisitorView);
  const filter = parseHostFilter(params.host);
  const host = hostFilterValue(filter);
  const { locale, t } = await getMessages();
  const { report, hosts, geo, identities } = await loadVisitorsReport({
    range,
    filter,
    locale,
    ips: {
      page: params.ips_page,
      sort: params.ips_sort,
      direction: params.ips_dir,
      search: params.ips_q,
    },
  });
  const v = t.visitors;
  const cityPlaces = report.cities.filter(
    (row) => row.latitude !== null && row.longitude !== null,
  ).length;
  const cityNote =
    view === "cities"
      ? geo.city.state !== "ready"
        ? geo.city.state === "off"
          ? v.cityMapOff
          : v.cityMapPending
        : report.totals.withoutCity > 0
          ? v.cityMapGaps(report.totals.withoutCity)
          : null
      : null;

  return (
    <div className="flex flex-col gap-5 md:gap-7">
      <VisitorsFilters
        range={range}
        view={view}
        host={host}
        hosts={hosts}
        geo={geo}
      />
      {report.totals.requests === 0 ? (
        <EmptyState
          icon={Globe2}
          title={v.emptyTitle}
          description={v.emptyText}
        />
      ) : (
        <>
          <VisitorsTiles report={report} geo={geo} />
          <section
            aria-labelledby="visitors-map-heading"
            className="surface flex flex-col gap-3 p-5 md:p-7"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="visitors-map-heading" className="heading">
                {view === "cities" ? v.cityMapHeading : v.mapHeading}
              </h2>
              <p className="text-xs text-muted-foreground">
                {view === "cities" ? v.cityMapHint : v.mapHint}
              </p>
            </div>
            <WorldMap
              mode={view}
              label={view === "cities" ? v.cityMapHeading : v.mapHeading}
              countries={report.countries.map((row) => ({
                country: row.country,
                name: row.name,
                requests: row.requests,
                rejected: row.rejected,
                ips: row.ips,
              }))}
              cities={report.cities}
              zoomHint={v.zoomHint}
              resetLabel={v.zoomReset}
              zoomInLabel={v.zoomIn}
              zoomOutLabel={v.zoomOut}
              note={
                cityNote ??
                (view === "cities" && cityPlaces === 0 ? v.cityMapEmpty : null)
              }
            />
          </section>
          {view === "cities" ? (
            <CityTable
              cities={report.cities}
              range={range}
              host={host}
              emptyText={
                geo.city.state === "off" ? v.cityTableOff : v.cityTableEmpty
              }
            />
          ) : (
            <CountryTable countries={report.countries} range={range} />
          )}
          <IpTable
            ips={report.ips}
            total={report.ipsTotal}
            all={report.totals.ips}
            proxied={{
              requests: report.totals.viaCloudflare,
              total: report.totals.requests,
            }}
            query={report.ipsQuery}
            range={range}
            view={view}
            host={host}
          />
        </>
      )}
      <IdentitiesPanel items={identities} />
    </div>
  );
}
