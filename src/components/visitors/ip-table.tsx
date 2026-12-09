import { Badge } from "@/components/ui/badge";
import { getI18n } from "@/i18n/server";
import { formatCount, formatLogTime } from "@/lib/format";
import type { IpRow } from "@/modules/access-log/visitors";

/** The busiest addresses: who, from where, on which hosts, and how recently. */
export async function IpTable({ ips }: { ips: IpRow[] }) {
  const { locale, t } = await getI18n();
  const v = t.visitors;
  return (
    <section
      aria-labelledby="ips-heading"
      className="surface flex flex-col gap-3 p-5 md:p-7"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="ips-heading" className="heading">
          {v.ipsHeading}
        </h2>
        <p className="text-xs text-muted-foreground">{v.ipsHint}</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm sm:min-w-[40rem]">
          <thead className="text-muted-foreground">
            <tr className="border-b border-line-control/60">
              <th className="py-2 pr-4 font-normal">{v.address}</th>
              <th className="py-2 pr-4 font-normal">{v.country}</th>
              <th className="py-2 pr-4 text-right font-normal">{v.requests}</th>
              <th className="hidden py-2 pr-4 text-right font-normal sm:table-cell">
                {v.rejected}
              </th>
              <th className="hidden py-2 pr-4 font-normal md:table-cell">
                {v.hosts}
              </th>
              <th className="py-2 text-right font-normal">{v.lastSeen}</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {ips.map((row) => (
              <tr key={row.ip} className="border-t border-border/70">
                <td className="mono py-2.5 pr-4 whitespace-nowrap">
                  {row.ip}
                  {row.viaCloudflare ? (
                    <span
                      className="ml-2 text-xs text-muted-foreground"
                      title={v.viaCloudflare}
                    >
                      CF
                    </span>
                  ) : null}
                  {row.identities.length > 0 ? (
                    <span className="mt-1 flex flex-wrap gap-1 font-sans">
                      {row.identities.map((identity) => (
                        <Badge
                          key={identity.id}
                          variant="outline"
                          className="h-5 px-1.5 text-[0.6875rem]"
                        >
                          {identity.name}
                        </Badge>
                      ))}
                    </span>
                  ) : null}
                </td>
                <td className="py-2.5 pr-4 whitespace-nowrap">
                  {row.country ? (
                    <>
                      {row.countryName}
                      <span className="mono ml-2 text-xs text-muted-foreground">
                        {row.country}
                      </span>
                    </>
                  ) : (
                    <span className="text-muted-foreground">{v.unknown}</span>
                  )}
                  {row.city ? (
                    <span className="block text-xs text-muted-foreground">
                      {[row.city, row.region].filter(Boolean).join(", ")}
                    </span>
                  ) : null}
                </td>
                <td className="py-2.5 pr-4 text-right">
                  {formatCount(row.requests, locale)}
                </td>
                <td className="hidden py-2.5 pr-4 text-right sm:table-cell">
                  <span
                    className={
                      row.rejected > 0 ? "text-(--viz-critical)" : undefined
                    }
                  >
                    {formatCount(row.rejected, locale)}
                  </span>
                </td>
                <td className="mono hidden py-2.5 pr-4 text-xs text-muted-foreground md:table-cell">
                  {row.hosts.join(", ")}
                </td>
                <td className="py-2.5 text-right whitespace-nowrap text-muted-foreground">
                  {formatLogTime(row.lastSeen, locale)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
