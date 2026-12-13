import { and, desc, eq, gte, inArray, lte, sql, type SQL } from "drizzle-orm";

import type { Db } from "@/server/db/client";

import { addressOf, type RangeMatcher } from "./identity";
import { type Range } from "./queries";
import { accessLogEntries, ENTRY_RETENTION_MS } from "./schema";
import { countryNameOf } from "@/lib/world-map/countries";

/*
 * Who called, from where. One address is one visitor: a scanner behind a
 * single IP makes thousands of requests, and counting them as thousands of
 * visitors would hide the shape of the traffic.
 *
 * The country comes from Cloudflare's header when the line carried one, else
 * from the local GeoIP database via `ip_geo`. The city only ever comes from
 * the city database: Cloudflare's header names a country, never a place.
 * Entries from before the visitor columns existed have no address at all, so
 * the panel reports how much of the range it could attribute instead of
 * pretending the map is complete.
 */

const DAY = 24 * 3600_000;
const SPANS: Record<Range, number> = {
  "24h": DAY,
  "7d": 7 * DAY,
  "30d": 30 * DAY,
};

/** Which grouping the page shows; the data for both is always loaded. */
export const VISITOR_VIEWS = ["countries", "cities"] as const;
export type VisitorView = (typeof VISITOR_VIEWS)[number];

export interface CountryRow {
  /** ISO 3166-1 alpha-2, or `""` for addresses whose country is unknown. */
  country: string;
  name: string;
  requests: number;
  ips: number;
  /** Responses ≥ 400. */
  rejected: number;
  bytes: number;
  /** `cloudflare` when every counted line carried the header. */
  sources: ("cloudflare" | "database")[];
}

export interface CityRow {
  /** Stable key: country, region and city name together. */
  key: string;
  city: string;
  /** State, province or region; null when the database names none. */
  region: string | null;
  /** ISO 3166-1 alpha-2 of the city's country, `""` when unknown. */
  country: string;
  countryName: string;
  requests: number;
  ips: number;
  rejected: number;
  /** Centroid of the city, for the map marker; null without coordinates. */
  latitude: number | null;
  longitude: number | null;
}

/** Columns of the address table that can be ordered. */
export const IP_SORTS = [
  "requests",
  "proxied",
  "rejected",
  "lastSeen",
  "address",
  "country",
] as const;
export type IpSort = (typeof IP_SORTS)[number];
export type SortDirection = "asc" | "desc";

/** One page of the address table: the filter, the order and where we are. */
export interface IpQuery {
  /** 1-based; clamped to the last page when the URL asks for too much. */
  page: number;
  pageSize: number;
  sort: IpSort;
  direction: SortDirection;
  /** Free text over address, country, city and identity names. */
  search: string;
}

/** A page of addresses is a screenful; more would only hide the sort control. */
export const IP_PAGE_SIZE = 50;
const MAX_IP_PAGE_SIZE = 200;
const MAX_SEARCH = 120;

/** Numbers read best biggest-first, names A–Z. */
export function defaultDirection(sort: IpSort): SortDirection {
  return sort === "address" || sort === "country" ? "asc" : "desc";
}

/**
 * Normalizes what the URL carried. Everything is optional and anything
 * unreadable falls back to the default, so a hand-edited query string can
 * never break the page.
 */
export interface IpQueryInput {
  page?: unknown;
  pageSize?: unknown;
  sort?: unknown;
  direction?: unknown;
  search?: unknown;
}

export function normalizeIpQuery(input: IpQueryInput = {}): IpQuery {
  const page = Number(input.page);
  const pageSize = Number(input.pageSize);
  const sort = IP_SORTS.find((value) => value === input.sort) ?? "requests";
  const direction =
    input.direction === "asc" || input.direction === "desc"
      ? input.direction
      : defaultDirection(sort);
  return {
    page: Number.isInteger(page) && page > 0 ? page : 1,
    pageSize:
      Number.isInteger(pageSize) && pageSize > 0
        ? Math.min(pageSize, MAX_IP_PAGE_SIZE)
        : IP_PAGE_SIZE,
    sort,
    direction,
    search:
      typeof input.search === "string"
        ? input.search.trim().slice(0, MAX_SEARCH)
        : "",
  };
}

/** One configured identity, ready to label addresses. */
export interface IdentityMatch {
  id: number;
  name: string;
  matcher: RangeMatcher;
}

/** A configured identity and what the range's visitors did under it. */
export interface IdentitySummary {
  id: number;
  name: string;
  /** Ranges the identity holds, manual and fetched together. */
  ranges: number;
  requests: number;
  ips: number;
  rejected: number;
}

export interface IpRow {
  ip: string;
  country: string | null;
  countryName: string | null;
  /** City of the address, when the city database knows one. */
  city: string | null;
  region: string | null;
  requests: number;
  rejected: number;
  lastSeen: number;
  hosts: string[];
  /** Requests of this address that arrived through a proxy edge. */
  proxied: number;
  /** Identities whose ranges hold this address, in configuration order. */
  identities: { id: number; name: string }[];
}

export interface VisitorsReport {
  range: Range;
  /** Start of the measured window (epoch ms): the range, clipped to retention. */
  from: number;
  to: number;
  /** Entries of the window without an address (written before this feature). */
  unattributed: number;
  totals: {
    requests: number;
    /** Distinct addresses. */
    ips: number;
    countries: number;
    /** Distinct cities, only the ones with coordinates or a name. */
    cities: number;
    rejected: number;
    /** Requests that arrived through a Cloudflare edge. */
    viaCloudflare: number;
    /**
     * Requests whose address has no city. Non-zero whenever the city database
     * is off or still downloading, so the page can say why the map is sparse.
     */
    withoutCity: number;
  };
  /** Countries with traffic, most requests first; the unknown bucket last. */
  countries: CountryRow[];
  /** Cities with traffic, most requests first. */
  cities: CityRow[];
  /** One page of the address table, in the requested order. */
  ips: IpRow[];
  /** Addresses that match the filter, across all pages. */
  ipsTotal: number;
  /** The query the page actually used, page number included. */
  ipsQuery: IpQuery;
  /** Every configured identity with its share of the range, most first. */
  identities: IdentitySummary[];
  /** Per country, per hour (24h) or per day: requests, for the map's trend. */
  series: { label: string; byCountry: Record<string, number> }[];
}

interface RawIpRow {
  ip: string;
  requests: number;
  rejected: number;
  lastSeen: number;
  viaCloudflare: number;
  headerCountry: string | null;
}

interface RawHostRow {
  ip: string;
  host: string;
}

/** One address before the page is picked: what the table filters and sorts. */
interface IpCandidate extends Omit<IpRow, "hosts"> {
  /** Lower-cased address, place and identity names, for the free-text filter. */
  haystack: string;
}

/** The place of one address, as far as the GeoIP database could tell. */
export interface PlaceLookup {
  country: string | null;
  city: string | null;
  region: string | null;
  latitude: number | null;
  longitude: number | null;
}

/** Aggregates for one range; `places` is the resolved place per address. */
export function loadVisitors(
  db: Db,
  {
    range,
    from,
    to,
    places,
    now = new Date(),
    hosts,
    ips,
    identities = [],
  }: {
    range: Range;
    from: number;
    to: number;
    places: Map<string, PlaceLookup>;
    now?: Date;
    /** Names to include; `null` or omitted for every host, `[]` for none. */
    hosts?: readonly string[] | null;
    /** Filter, order and page of the address table. */
    ips?: IpQueryInput;
    /** Label sources; empty when none is configured. */
    identities?: IdentityMatch[];
  },
): VisitorsReport {
  const windowStart = Math.max(from, now.getTime() - ENTRY_RETENTION_MS);
  const hostFilter = hostFragment(hosts);

  const rows = db.all<RawIpRow>(sql`
    select ${accessLogEntries.clientIp} as ip,
           count(*) as requests,
           sum(${accessLogEntries.status} >= 400) as rejected,
           max(${accessLogEntries.ts}) as lastSeen,
           sum(${accessLogEntries.viaCloudflare}) as viaCloudflare,
           max(${accessLogEntries.cloudflareCountry}) as headerCountry
      from ${accessLogEntries}
     where ${accessLogEntries.clientIp} is not null
       and ${accessLogEntries.ts} >= ${windowStart}
       and ${accessLogEntries.ts} <= ${to}${hostFilter}
     group by ${accessLogEntries.clientIp}
  `);
  const unattributed =
    db.all<{ count: number }>(sql`
      select count(*) as count from ${accessLogEntries}
       where ${accessLogEntries.clientIp} is null
         and ${accessLogEntries.ts} >= ${windowStart}
         and ${accessLogEntries.ts} <= ${to}${hostFilter}
    `)[0]?.count ?? 0;

  const countryOf = (row: RawIpRow): string =>
    row.headerCountry ?? places.get(row.ip)?.country ?? "";
  const byCountry = new Map<
    string,
    CountryRow & { cloudflare: number; database: number }
  >();
  const byCity = new Map<string, CityRow>();
  /** Every address of the window, before the table's filter and page. */
  const candidates: IpCandidate[] = [];
  const byIdentity = new Map<number, IdentitySummary>(
    identities.map((identity) => [
      identity.id,
      {
        id: identity.id,
        name: identity.name,
        ranges: identity.matcher.count,
        requests: 0,
        ips: 0,
        rejected: 0,
      },
    ]),
  );
  let totalIps = 0;
  let viaCloudflare = 0;
  let withoutCity = 0;

  for (const row of rows) {
    const country = countryOf(row);
    const place = places.get(row.ip);
    const fromHeader = row.headerCountry !== null;
    let entry = byCountry.get(country);
    if (!entry) {
      entry = {
        country,
        name: country === "" ? "" : countryNameOf(country),
        requests: 0,
        ips: 0,
        rejected: 0,
        bytes: 0,
        sources: [],
        cloudflare: 0,
        database: 0,
      };
      byCountry.set(country, entry);
    }
    entry.requests += row.requests;
    entry.ips += 1;
    entry.rejected += row.rejected;
    if (fromHeader) entry.cloudflare += row.requests;
    else entry.database += row.requests;
    totalIps += 1;
    // Counted per request, not per address: an address can be both proxied
    // (a link preview through the edge) and direct.
    viaCloudflare += row.viaCloudflare ?? 0;

    if (place?.city) {
      const cityCountry = place.country ?? country;
      const key = `${cityCountry}|${place.region ?? ""}|${place.city}`;
      let city = byCity.get(key);
      if (!city) {
        city = {
          key,
          city: place.city,
          region: place.region,
          country: cityCountry,
          countryName: cityCountry === "" ? "" : countryNameOf(cityCountry),
          requests: 0,
          ips: 0,
          rejected: 0,
          latitude: place.latitude,
          longitude: place.longitude,
        };
        byCity.set(key, city);
      }
      city.requests += row.requests;
      city.ips += 1;
      city.rejected += row.rejected;
    } else {
      withoutCity += row.requests;
    }

    const address = identities.length > 0 ? addressOf(row.ip) : null;
    const labels: { id: number; name: string }[] = [];
    for (const identity of identities) {
      if (!identity.matcher.matches(address)) continue;
      labels.push({ id: identity.id, name: identity.name });
      const summary = byIdentity.get(identity.id);
      if (summary) {
        summary.requests += row.requests;
        summary.ips += 1;
        summary.rejected += row.rejected;
      }
    }

    candidates.push({
      ip: row.ip,
      country: country === "" ? null : country,
      countryName: country === "" ? null : countryNameOf(country),
      city: place?.city ?? null,
      region: place?.region ?? null,
      requests: row.requests,
      proxied: row.viaCloudflare ?? 0,
      rejected: row.rejected,
      lastSeen: row.lastSeen,
      identities: labels,
      haystack: [
        row.ip,
        country,
        country === "" ? "" : countryNameOf(country),
        place?.city ?? "",
        place?.region ?? "",
        ...labels.map((label) => label.name),
      ]
        .join(" ")
        .toLowerCase(),
    });
  }

  // The table's view: filter, order, then only the page's hosts are read.
  const ipsQuery = normalizeIpQuery(ips);
  const needle = ipsQuery.search.toLowerCase();
  const matching =
    needle === ""
      ? candidates
      : candidates.filter((candidate) => candidate.haystack.includes(needle));
  const ordered = sortCandidates(matching, ipsQuery);
  const pageCount = Math.max(1, Math.ceil(ordered.length / ipsQuery.pageSize));
  const page = Math.min(ipsQuery.page, pageCount);
  const pageCandidates = ordered.slice(
    (page - 1) * ipsQuery.pageSize,
    page * ipsQuery.pageSize,
  );
  const hostsByIp = readHosts(
    db,
    pageCandidates.map((candidate) => candidate.ip),
    { windowStart, to, hosts },
  );

  const countryList = [...byCountry.values()]
    .map(({ cloudflare, database, ...row }) => ({
      ...row,
      sources: [
        ...(cloudflare > 0 ? (["cloudflare"] as const) : []),
        ...(database > 0 ? (["database"] as const) : []),
      ],
    }))
    .sort(
      (a, b) =>
        Number(a.country === "") - Number(b.country === "") ||
        b.requests - a.requests ||
        a.country.localeCompare(b.country),
    );

  const cityList = [...byCity.values()].sort(
    (a, b) =>
      b.requests - a.requests ||
      a.city.localeCompare(b.city) ||
      a.country.localeCompare(b.country),
  );

  return {
    range,
    from: windowStart,
    to,
    unattributed,
    totals: {
      requests: rows.reduce((sum, row) => sum + row.requests, 0),
      ips: totalIps,
      countries: countryList.filter((row) => row.country !== "").length,
      cities: cityList.length,
      rejected: rows.reduce((sum, row) => sum + row.rejected, 0),
      viaCloudflare,
      withoutCity,
    },
    countries: countryList,
    cities: cityList,
    ips: pageCandidates.map(({ haystack: _haystack, ...row }) => ({
      ...row,
      hosts: hostsByIp.get(row.ip) ?? [],
    })),
    ipsTotal: matching.length,
    ipsQuery: { ...ipsQuery, page },
    identities: [...byIdentity.values()].sort(
      (a, b) =>
        b.requests - a.requests ||
        b.ips - a.ips ||
        a.name.localeCompare(b.name),
    ),
    series: seriesOf(db, {
      from: windowStart,
      to,
      range,
      hosts,
      countryOf,
      rows,
    }),
  };
}

/** `and host in (…)` for the raw queries; empty list matches nothing. */
function hostFragment(hosts: readonly string[] | null | undefined): SQL {
  if (hosts === null || hosts === undefined) return sql``;
  if (hosts.length === 0) return sql` and 0`;
  return sql` and ${inArray(accessLogEntries.host, [...hosts])}`;
}

/** The same for the query-builder conditions. */
function hostEntries(
  hosts: readonly string[] | null | undefined,
): SQL | undefined {
  if (hosts === null || hosts === undefined) return undefined;
  if (hosts.length === 0) return sql`0`;
  return inArray(accessLogEntries.host, [...hosts]);
}

/** Hosts of the addresses on the page: three at most, busiest first. */
function readHosts(
  db: Db,
  addresses: string[],
  {
    windowStart,
    to,
    hosts,
  }: { windowStart: number; to: number; hosts?: readonly string[] | null },
): Map<string, string[]> {
  const hostsByIp = new Map<string, string[]>();
  if (addresses.length === 0) return hostsByIp;
  const rows = db
    .select({
      ip: accessLogEntries.clientIp,
      host: accessLogEntries.host,
      requests: sql<number>`count(*)`,
    })
    .from(accessLogEntries)
    .where(
      and(
        inArray(accessLogEntries.clientIp, addresses),
        gte(accessLogEntries.ts, windowStart),
        lte(accessLogEntries.ts, to),
        hostEntries(hosts),
      ),
    )
    .groupBy(accessLogEntries.clientIp, accessLogEntries.host)
    .orderBy(desc(sql`count(*)`))
    .all();
  for (const row of rows) {
    if (row.ip === null) continue;
    const list = hostsByIp.get(row.ip) ?? [];
    if (list.length < 3) list.push(row.host);
    hostsByIp.set(row.ip, list);
  }
  return hostsByIp;
}

/** Parsed addresses, so a sort over 20k rows parses each one once. */
type AddressParser = (ip: string) => ReturnType<typeof addressOf>;

/**
 * IPv4 orders by octet, IPv6 by value; two addresses of different families
 * are grouped rather than interleaved. Anything unparsable falls back to text.
 */
function compareAddresses(
  a: string,
  b: string,
  parse: AddressParser = addressOf,
): number {
  const left = parse(a);
  const right = parse(b);
  if (left?.family === 4 && right?.family === 4)
    return left.value - right.value;
  if (left?.family === 6 && right?.family === 6) {
    return left.value < right.value ? -1 : left.value > right.value ? 1 : 0;
  }
  if (left !== null && right !== null) return left.family - right.family;
  return a.localeCompare(b);
}

function sortCandidates(rows: IpCandidate[], query: IpQuery): IpCandidate[] {
  const sign = query.direction === "asc" ? 1 : -1;
  const parsed = new Map<string, ReturnType<typeof addressOf>>();
  const parse: AddressParser = (ip) => {
    if (!parsed.has(ip)) parsed.set(ip, addressOf(ip));
    return parsed.get(ip) ?? null;
  };
  const byAddress = (a: IpCandidate, b: IpCandidate) =>
    compareAddresses(a.ip, b.ip, parse);
  const compare = (a: IpCandidate, b: IpCandidate): number => {
    switch (query.sort) {
      case "address":
        return sign * byAddress(a, b);
      case "country":
        return (
          sign * (a.countryName ?? "").localeCompare(b.countryName ?? "") ||
          b.requests - a.requests ||
          byAddress(a, b)
        );
      case "proxied": {
        // The column shows a share, so order by share; a busy address with the
        // same share still comes first.
        const share = (row: IpCandidate) => row.proxied / row.requests;
        return (
          sign * (share(a) - share(b)) ||
          b.requests - a.requests ||
          byAddress(a, b)
        );
      }
      case "rejected":
        return sign * (a.rejected - b.rejected) || byAddress(a, b);
      case "lastSeen":
        return sign * (a.lastSeen - b.lastSeen) || byAddress(a, b);
      default:
        return sign * (a.requests - b.requests) || byAddress(a, b);
    }
  };
  return [...rows].sort(compare);
}

/** Requests per country in each bucket of the range, for the map's sparkline. */
function seriesOf(
  db: Db,
  {
    from,
    to,
    range,
    hosts,
    countryOf,
    rows,
  }: {
    from: number;
    to: number;
    range: Range;
    hosts?: readonly string[] | null;
    countryOf: (row: RawIpRow) => string;
    rows: RawIpRow[];
  },
): VisitorsReport["series"] {
  const hostFilter = hostFragment(hosts);
  const bucket = range === "24h" ? 3600_000 : DAY;
  const buckets = db.all<{
    bucket: number;
    ip: string;
    country: string | null;
    requests: number;
  }>(sql`
    select (${accessLogEntries.ts} / ${bucket}) * ${bucket} as bucket,
           ${accessLogEntries.clientIp} as ip,
           max(${accessLogEntries.cloudflareCountry}) as country,
           count(*) as requests
      from ${accessLogEntries}
     where ${accessLogEntries.clientIp} is not null
       and ${accessLogEntries.ts} >= ${from}
       and ${accessLogEntries.ts} <= ${to}${hostFilter}
     group by bucket, ${accessLogEntries.clientIp}
  `);
  const headerCountries = new Map(
    rows.map((row) => [row.ip, row.headerCountry]),
  );
  const label =
    range === "24h"
      ? (start: number) =>
          new Date(start).toISOString().slice(11, 13).padStart(2, "0")
      : (start: number) => new Date(start).toISOString().slice(0, 10);
  const series: VisitorsReport["series"] = [];
  const start = Math.floor(from / bucket) * bucket;
  for (let at = start; at <= to; at += bucket) {
    series.push({ label: label(at), byCountry: {} });
  }
  const index = new Map(series.map((point, i) => [start + i * bucket, point]));
  for (const row of buckets) {
    const point = index.get(row.bucket);
    if (!point) continue;
    const country = headerCountries.get(row.ip) ?? row.country ?? "";
    point.byCountry[country] = (point.byCountry[country] ?? 0) + row.requests;
  }
  return series;
}
