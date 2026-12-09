import { sql } from "drizzle-orm";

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
  viaCloudflare: boolean;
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
  /** Busiest addresses, most requests first. */
  ips: IpRow[];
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
    host,
    limit = 25,
    identities = [],
  }: {
    range: Range;
    from: number;
    to: number;
    places: Map<string, PlaceLookup>;
    now?: Date;
    host?: string;
    limit?: number;
    /** Label sources; empty when none is configured. */
    identities?: IdentityMatch[];
  },
): VisitorsReport {
  const windowStart = Math.max(from, now.getTime() - ENTRY_RETENTION_MS);
  const hostFilter = host
    ? sql` and ${accessLogEntries.host} = ${host}`
    : sql``;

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

  const hostsByIp = new Map<string, string[]>();
  for (const row of db.all<RawHostRow>(sql`
    select ${accessLogEntries.clientIp} as ip, ${accessLogEntries.host} as host,
           count(*) as requests
      from ${accessLogEntries}
     where ${accessLogEntries.clientIp} is not null
       and ${accessLogEntries.ts} >= ${windowStart}
       and ${accessLogEntries.ts} <= ${to}${hostFilter}
     group by ${accessLogEntries.clientIp}, ${accessLogEntries.host}
     order by requests desc
  `)) {
    const list = hostsByIp.get(row.ip) ?? [];
    if (list.length < 3) list.push(row.host);
    hostsByIp.set(row.ip, list);
  }

  const countryOf = (row: RawIpRow): string =>
    row.headerCountry ?? places.get(row.ip)?.country ?? "";
  const byCountry = new Map<
    string,
    CountryRow & { cloudflare: number; database: number }
  >();
  const byCity = new Map<string, CityRow>();
  const ips: IpRow[] = [];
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
    if (row.viaCloudflare > 0) viaCloudflare += row.requests;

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

    if (ips.length < 4000 || row.requests > (ips.at(-1)?.requests ?? 0)) {
      ips.push({
        ip: row.ip,
        country: country === "" ? null : country,
        countryName: country === "" ? null : countryNameOf(country),
        city: place?.city ?? null,
        region: place?.region ?? null,
        requests: row.requests,
        rejected: row.rejected,
        lastSeen: row.lastSeen,
        hosts: hostsByIp.get(row.ip) ?? [],
        viaCloudflare: row.viaCloudflare > 0,
        identities: labels,
      });
    }
  }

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
    ips: ips
      .sort((a, b) => b.requests - a.requests || b.lastSeen - a.lastSeen)
      .slice(0, limit),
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
      host,
      countryOf,
      rows,
    }),
  };
}

/** Requests per country in each bucket of the range, for the map's sparkline. */
function seriesOf(
  db: Db,
  {
    from,
    to,
    range,
    host,
    countryOf,
    rows,
  }: {
    from: number;
    to: number;
    range: Range;
    host?: string;
    countryOf: (row: RawIpRow) => string;
    rows: RawIpRow[];
  },
): VisitorsReport["series"] {
  const hostFilter = host
    ? sql` and ${accessLogEntries.host} = ${host}`
    : sql``;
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
