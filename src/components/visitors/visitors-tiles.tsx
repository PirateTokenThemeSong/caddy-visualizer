import { getMessages } from "@/messages/server";
import { formatCount, formatPercent } from "@/lib/format";
import type { VisitorsReport } from "@/modules/access-log/visitors";

/**
 * The headline numbers of the range. Addresses and countries, not requests:
 * the point of the page is how many distinct senders there are. The third
 * tile follows the grouping: countries, or cities when that view is chosen.
 */
export async function VisitorsTiles({
  report,
  geo,
}: {
  report: VisitorsReport;
  geo: {
    country: { state: "off" | "missing" | "ready" };
    city: { state: "off" | "missing" | "ready" };
  };
}) {
  const { locale, t } = await getMessages();
  const v = t.visitors;
  const cityReady = geo.city.state === "ready";
  const tiles = [
    {
      label: v.tiles.visitors,
      value: formatCount(report.totals.ips, locale),
      detail: v.tiles.visitorsDetail,
    },
    {
      label: cityReady ? v.tiles.cities : v.tiles.countries,
      value: formatCount(
        cityReady ? report.totals.cities : report.totals.countries,
        locale,
      ),
      detail: cityReady ? v.tiles.citiesDetail : v.tiles.countriesDetail,
    },
    {
      label: v.tiles.requests,
      value: formatCount(report.totals.requests, locale),
      detail: v.proxiedShare(
        formatPercent(
          report.totals.viaCloudflare,
          report.totals.requests,
          locale,
        ),
      ),
    },
    {
      label: v.tiles.rejected,
      value: formatCount(report.totals.rejected, locale),
      detail: v.tiles.rejectedDetail,
    },
  ];
  return (
    <section className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4">
      {tiles.map((tile) => (
        <div key={tile.label} className="surface flex flex-col gap-1 p-4">
          <span className="eyebrow">{tile.label}</span>
          <span className="font-display text-2xl font-light tabular-nums schematic:font-bold">
            {tile.value}
          </span>
          <span className="text-xs text-muted-foreground">{tile.detail}</span>
        </div>
      ))}
    </section>
  );
}
