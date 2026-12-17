import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { getMessages } from "@/messages/server";
import { formatCount, formatLogTime, formatPercent } from "@/lib/format";
import { countryFlagOf } from "@/lib/world-map/countries";
import type { Range } from "@/modules/access-log/queries";
import {
  defaultDirection,
  type IpQuery,
  type IpRow,
  type IpSort,
  type SortDirection,
  type VisitorView,
} from "@/modules/access-log/visitors";

/**
 * Every address of the range: one page at a time, filterable by address,
 * country, city or identity, and sorted by any of the numeric or name columns.
 * The order and the page live in the URL, so a view can be linked and the
 * back button does what it says.
 */
export async function IpTable({
  ips,
  total,
  all,
  proxied,
  query,
  range,
  view,
  host,
}: {
  ips: IpRow[];
  /** Addresses matching the filter, across all pages. */
  total: number;
  /** Distinct addresses of the range, for the "of N" part. */
  all: number;
  /** Requests that arrived through a proxy edge, and all requests. */
  proxied: { requests: number; total: number };
  query: IpQuery;
  range: Range;
  view: VisitorView;
  host: string | null;
}) {
  const { locale, t } = await getMessages();
  const v = t.visitors;
  const pageCount = Math.max(1, Math.ceil(total / query.pageSize));
  const from = total === 0 ? 0 : (query.page - 1) * query.pageSize + 1;
  const to = Math.min(total, query.page * query.pageSize);

  const href = (next: Partial<IpQuery>) => {
    const merged = { ...query, ...next };
    const params = new URLSearchParams({ range });
    if (view !== "countries") params.set("view", view);
    if (host) params.set("host", host);
    if (merged.search !== "") params.set("ips_q", merged.search);
    if (merged.sort !== "requests") params.set("ips_sort", merged.sort);
    const implicit = defaultDirection(merged.sort);
    if (merged.direction !== implicit) params.set("ips_dir", merged.direction);
    if (merged.page > 1) params.set("ips_page", String(merged.page));
    return `/visitors?${params.toString()}`;
  };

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
      <p className="text-xs text-muted-foreground">
        {v.proxiedSummary(
          formatPercent(proxied.requests, proxied.total, locale),
          formatCount(proxied.requests, locale),
          formatCount(proxied.total, locale),
        )}
      </p>
      <form
        method="get"
        action="/visitors"
        role="search"
        aria-label={v.ipsFilter}
        className="flex flex-wrap items-end gap-2"
      >
        <input type="hidden" name="range" value={range} />
        {view !== "countries" ? (
          <input type="hidden" name="view" value={view} />
        ) : null}
        {host ? <input type="hidden" name="host" value={host} /> : null}
        {query.sort !== "requests" ? (
          <input type="hidden" name="ips_sort" value={query.sort} />
        ) : null}
        {query.direction !== defaultDirection(query.sort) ? (
          <input type="hidden" name="ips_dir" value={query.direction} />
        ) : null}
        <label className="flex min-w-48 flex-1 flex-col gap-1 text-sm">
          <span className="text-xs font-medium text-muted-foreground">
            {v.ipsFilter}
          </span>
          <input
            name="ips_q"
            defaultValue={query.search}
            placeholder={v.ipsFilterPlaceholder}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            maxLength={120}
            className="field h-11 px-3.5 text-sm md:h-10"
          />
        </label>
        <Button type="submit" variant="outline" className="h-11 md:h-9">
          {v.ipsApply}
        </Button>
        {query.search !== "" ? (
          <Link
            href={href({ search: "", page: 1 })}
            className="inline-flex h-11 items-center px-2 text-sm text-muted-foreground hover:text-foreground md:h-9"
          >
            {v.ipsReset}
          </Link>
        ) : null}
      </form>

      {ips.length === 0 ? (
        <p className="text-sm text-muted-foreground">{v.ipsNoMatches}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm sm:min-w-[46rem]">
            <thead className="text-muted-foreground">
              <tr className="border-b border-line-control/60">
                <SortableHeader
                  label={v.address}
                  sort="address"
                  query={query}
                  href={href}
                  sortBy={v.ipsSortBy}
                />
                <SortableHeader
                  label={v.country}
                  sort="country"
                  query={query}
                  href={href}
                  sortBy={v.ipsSortBy}
                />
                <SortableHeader
                  label={v.requests}
                  sort="requests"
                  query={query}
                  href={href}
                  sortBy={v.ipsSortBy}
                  align="right"
                />
                <SortableHeader
                  label={v.proxied}
                  sort="proxied"
                  query={query}
                  href={href}
                  sortBy={v.ipsSortBy}
                  align="right"
                />
                <SortableHeader
                  label={v.rejected}
                  sort="rejected"
                  query={query}
                  href={href}
                  sortBy={v.ipsSortBy}
                  align="right"
                  className="hidden sm:table-cell"
                />
                <th className="hidden py-2 pr-4 font-normal md:table-cell">
                  {v.hosts}
                </th>
                <SortableHeader
                  label={v.lastSeen}
                  sort="lastSeen"
                  query={query}
                  href={href}
                  sortBy={v.ipsSortBy}
                  align="right"
                />
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {ips.map((row) => (
                <tr key={row.ip} className="border-t border-border/70">
                  <td className="mono py-2.5 pr-4 whitespace-nowrap">
                    {row.ip}
                    {row.identities.length > 0 ? (
                      <span className="mt-1 flex flex-wrap gap-1 font-sans">
                        {row.identities.map((identity) => (
                          <Badge
                            key={identity.id}
                            variant="outline"
                            asChild
                            className="h-5 px-1.5 text-[0.6875rem] hover:bg-accent"
                          >
                            <Link
                              href={href({ search: identity.name, page: 1 })}
                              title={`${v.ipsFilter}: ${identity.name}`}
                            >
                              {identity.name}
                            </Link>
                          </Badge>
                        ))}
                      </span>
                    ) : null}
                  </td>
                  <td className="py-2.5 pr-4 whitespace-nowrap">
                    {row.country ? (
                      <>
                        <span aria-hidden className="mr-1.5">
                          {countryFlagOf(row.country)}
                        </span>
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
                        {[row.city, row.region !== row.city ? row.region : null]
                          .filter(Boolean)
                          .join(", ")}
                      </span>
                    ) : null}
                  </td>
                  <td className="py-2.5 pr-4 text-right">
                    {formatCount(row.requests, locale)}
                  </td>
                  <td className="py-2.5 pr-4 text-right tabular-nums">
                    {row.proxied > 0 ? (
                      <span
                        title={v.ipProxied(
                          formatCount(row.proxied, locale),
                          formatCount(row.requests, locale),
                        )}
                      >
                        {formatPercent(row.proxied, row.requests, locale)}
                      </span>
                    ) : (
                      <span
                        className="text-muted-foreground"
                        title={v.ipProxied(
                          formatCount(0, locale),
                          formatCount(row.requests, locale),
                        )}
                      >
                        —
                      </span>
                    )}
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
      )}

      <nav
        aria-label={v.ipsPages}
        className="flex flex-wrap items-center justify-between gap-2"
      >
        <p className="text-xs text-muted-foreground">
          {query.search === ""
            ? v.ipsShown(
                formatCount(from, locale),
                formatCount(to, locale),
                formatCount(total, locale),
              )
            : v.ipsShownFiltered(
                formatCount(from, locale),
                formatCount(to, locale),
                formatCount(total, locale),
                formatCount(all, locale),
              )}
        </p>
        {pageCount > 1 ? (
          <div className="flex items-center gap-1">
            <PageStep
              href={href({ page: query.page - 1 })}
              label={v.ipsPrevious}
              disabled={query.page <= 1}
              direction="previous"
            />
            {pageItems(query.page, pageCount).map((item, index) =>
              item === "gap" ? (
                <span
                  key={`gap-${index}`}
                  aria-hidden
                  className="px-1 text-muted-foreground"
                >
                  …
                </span>
              ) : (
                <Link
                  key={item}
                  href={href({ page: item })}
                  aria-current={item === query.page ? "page" : undefined}
                  className="inline-flex size-9 items-center justify-center rounded-full text-sm text-muted-foreground tabular-nums transition-colors hover:bg-stone/70 hover:text-foreground aria-[current=page]:bg-card aria-[current=page]:font-medium aria-[current=page]:text-foreground aria-[current=page]:shadow-soft-sm schematic:rounded-md"
                >
                  {item}
                </Link>
              ),
            )}
            <PageStep
              href={href({ page: query.page + 1 })}
              label={v.ipsNext}
              disabled={query.page >= pageCount}
              direction="next"
            />
          </div>
        ) : null}
      </nav>
    </section>
  );
}

function SortableHeader({
  label,
  sort,
  query,
  href,
  sortBy,
  align = "left",
  className,
}: {
  label: string;
  sort: IpSort;
  query: IpQuery;
  href: (next: Partial<IpQuery>) => string;
  sortBy: (column: string) => string;
  align?: "left" | "right";
  className?: string;
}) {
  const active = query.sort === sort;
  const direction: SortDirection = active
    ? query.direction === "asc"
      ? "desc"
      : "asc"
    : defaultDirection(sort);
  const Icon = query.direction === "asc" ? ArrowUp : ArrowDown;
  return (
    <th
      aria-sort={
        active
          ? query.direction === "asc"
            ? "ascending"
            : "descending"
          : "none"
      }
      className={`py-2 pr-4 font-normal ${align === "right" ? "text-right" : ""} ${className ?? ""}`}
    >
      <Link
        href={href({ sort, direction, page: 1 })}
        title={sortBy(label)}
        className={`inline-flex items-center gap-1 underline-offset-4 hover:text-foreground hover:underline ${
          active ? "text-foreground" : ""
        }`}
      >
        {label}
        {active ? <Icon aria-hidden className="size-3.5" /> : null}
      </Link>
    </th>
  );
}

function PageStep({
  href,
  label,
  disabled,
  direction,
}: {
  href: string;
  label: string;
  disabled: boolean;
  direction: "previous" | "next";
}) {
  const Icon = direction === "previous" ? ChevronLeft : ChevronRight;
  const content = (
    <>
      {direction === "previous" ? (
        <Icon aria-hidden className="size-4" />
      ) : null}
      <span className="sr-only sm:not-sr-only sm:inline">{label}</span>
      {direction === "next" ? <Icon aria-hidden className="size-4" /> : null}
    </>
  );
  if (disabled) {
    return (
      <span
        aria-disabled
        className="inline-flex h-9 items-center gap-1 rounded-full px-2 text-sm text-muted-foreground/50 schematic:rounded-md"
      >
        {content}
      </span>
    );
  }
  return (
    <Link
      href={href}
      className="inline-flex h-9 items-center gap-1 rounded-full px-2 text-sm text-muted-foreground transition-colors hover:bg-stone/70 hover:text-foreground schematic:rounded-md"
    >
      {content}
    </Link>
  );
}

/** First, last and the pages around the current one, gaps elided. */
function pageItems(page: number, count: number): (number | "gap")[] {
  if (count <= 7) return Array.from({ length: count }, (_, i) => i + 1);
  const items: (number | "gap")[] = [1];
  const start = Math.max(2, page - 1);
  const end = Math.min(count - 1, page + 1);
  if (start > 2) items.push("gap");
  for (let item = start; item <= end; item += 1) items.push(item);
  if (end < count - 1) items.push("gap");
  items.push(count);
  return items;
}
