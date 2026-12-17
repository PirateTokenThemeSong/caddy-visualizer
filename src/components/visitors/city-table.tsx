import Link from "next/link";

import { getMessages } from "@/messages/server";
import { formatCount } from "@/lib/format";
import { countryFlagOf } from "@/lib/world-map/countries";
import type { CityRow } from "@/modules/access-log/visitors";
import type { Range } from "@/modules/access-log/queries";

/** Cities with traffic: the bar is the share of the busiest one. */
export async function CityTable({
  cities,
  range,
  host,
  emptyText,
}: {
  cities: CityRow[];
  range: Range;
  host: string | null;
  /** Explains an empty table, e.g. that the city database is off. */
  emptyText: string;
}) {
  const { locale, t } = await getMessages();
  const v = t.visitors;
  const max = Math.max(1, ...cities.map((row) => row.requests));
  return (
    <section
      aria-labelledby="cities-heading"
      className="surface flex flex-col gap-3 p-5 md:p-7"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="cities-heading" className="heading">
          {v.citiesHeading}
        </h2>
        <p className="text-xs text-muted-foreground">{v.citiesHint}</p>
      </div>
      {cities.length === 0 ? (
        <p className="text-sm text-muted-foreground">{emptyText}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm sm:min-w-[38rem]">
            <thead className="text-muted-foreground">
              <tr className="border-b border-line-control/60">
                <th className="py-2 pr-4 font-normal">{v.city}</th>
                <th className="py-2 pr-4 font-normal">{v.country}</th>
                <th className="py-2 pr-4 text-right font-normal">
                  {v.requests}
                </th>
                <th className="hidden py-2 pr-4 text-right font-normal sm:table-cell">
                  {v.addresses}
                </th>
                <th className="py-2 pr-4 text-right font-normal">
                  {v.rejected}
                </th>
                <th className="hidden w-32 py-2 font-normal sm:table-cell">
                  {v.share}
                </th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {cities.map((row) => (
                <tr key={row.key} className="border-t border-border/70">
                  <td className="py-2.5 pr-4">
                    <span className="font-medium">{row.city}</span>
                    {row.region && row.region !== row.city ? (
                      <span className="ml-2 text-xs text-muted-foreground">
                        {row.region}
                      </span>
                    ) : null}
                  </td>
                  <td className="py-2.5 pr-4 whitespace-nowrap">
                    {row.country ? (
                      <Link
                        href={{
                          pathname: "/visitors",
                          query: {
                            range,
                            ...(host ? { host } : {}),
                          },
                        }}
                        className="underline-offset-4 hover:text-violet-ink hover:underline"
                      >
                        <span aria-hidden className="mr-1.5">
                          {countryFlagOf(row.country)}
                        </span>
                        {row.countryName}
                      </Link>
                    ) : (
                      <span className="text-muted-foreground">{v.unknown}</span>
                    )}
                  </td>
                  <td className="py-2.5 pr-4 text-right">
                    {formatCount(row.requests, locale)}
                  </td>
                  <td className="hidden py-2 pr-4 text-right sm:table-cell">
                    {formatCount(row.ips, locale)}
                  </td>
                  <td className="py-2.5 pr-4 text-right">
                    <span
                      className={
                        row.rejected > 0 ? "text-(--viz-critical)" : undefined
                      }
                    >
                      {formatCount(row.rejected, locale)}
                    </span>
                  </td>
                  <td className="hidden py-2.5 sm:table-cell">
                    <span className="flex h-1.5 w-full overflow-hidden rounded-full bg-stone">
                      <span
                        className="h-full rounded-full bg-violet"
                        style={{
                          width: `${Math.max(2, (row.requests / max) * 100)}%`,
                        }}
                      />
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
