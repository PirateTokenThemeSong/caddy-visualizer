import Link from "next/link";

import { getMessages } from "@/messages/server";
import { formatCount } from "@/lib/format";
import { countryFlagOf } from "@/lib/world-map/countries";
import type { CountryRow } from "@/modules/access-log/visitors";
import type { Range } from "@/modules/access-log/queries";

/** Countries with traffic: the bar is the share of the busiest one. */
export async function CountryTable({
  countries,
  range,
}: {
  countries: CountryRow[];
  range: Range;
}) {
  const { locale, t } = await getMessages();
  const v = t.visitors;
  const known = countries.filter((row) => row.country !== "");
  const unknown = countries.find((row) => row.country === "");
  const max = Math.max(1, ...known.map((row) => row.requests));
  return (
    <section
      aria-labelledby="countries-heading"
      className="surface flex flex-col gap-3 p-5 md:p-7"
    >
      <h2 id="countries-heading" className="heading">
        {v.countriesHeading}
      </h2>
      {known.length === 0 ? (
        <p className="text-sm text-muted-foreground">{v.countriesEmpty}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm sm:min-w-[34rem]">
            <thead className="text-muted-foreground">
              <tr className="border-b border-line-control/60">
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
              {known.map((row) => (
                <tr key={row.country} className="border-t border-border/70">
                  <td className="py-2.5 pr-4 whitespace-nowrap">
                    <span aria-hidden className="mr-1.5">
                      {countryFlagOf(row.country)}
                    </span>
                    <Link
                      href={{ pathname: "/visitors", query: { range } }}
                      className="font-medium underline-offset-4 hover:text-violet-ink hover:underline"
                    >
                      {row.name}
                    </Link>
                    <span className="mono ml-2 text-xs text-muted-foreground">
                      {row.country}
                    </span>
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
      {unknown ? (
        <p className="text-xs text-muted-foreground">
          {v.unknownCountries(
            formatCount(unknown.requests, locale),
            unknown.ips,
          )}
        </p>
      ) : null}
    </section>
  );
}
