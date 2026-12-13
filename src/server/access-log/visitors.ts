import "server-only";

import { sql } from "drizzle-orm";

import type { Locale } from "@/i18n/locales";
import { requireAccess } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { getEnv } from "@/server/env";

import {
  accessLogEntries,
  ENTRY_RETENTION_MS,
} from "@/modules/access-log/schema";
import { type HostFilter, hostNamesFor } from "@/modules/access-log/hosts";
import {
  type IpQueryInput,
  loadVisitors,
  type PlaceLookup,
} from "@/modules/access-log/visitors";
import { knownHosts, type Range } from "@/modules/access-log/queries";

import {
  geoFolder,
  geoStatus,
  refreshGeoDatabases,
  resolvePlaces,
} from "./geo";
import { loadHostOptions } from "./hosts";
import { matcherFor, refreshedIdentities, toIdentityView } from "./identities";

/*
 * Session-checked read access for the visitors view. Places of addresses
 * written before the GeoIP databases were installed are resolved here, on the
 * first visit: the ingestion loop cannot know about them.
 */

const DAY = 24 * 3600_000;
/** A cap on the addresses one page load resolves, so a flood cannot stall it. */
const MAX_ADDRESSES = 20_000;
const SPANS: Record<Range, number> = {
  "24h": DAY,
  "7d": 7 * DAY,
  "30d": 30 * DAY,
};

export async function loadVisitorsReport({
  range,
  filter,
  locale,
  ips,
  now = new Date(),
}: {
  range: Range;
  filter: HostFilter;
  /** Locale of the page, for the panel's fetch times. */
  locale: Locale;
  /** Filter, order and page of the address table. */
  ips?: IpQueryInput;
  now?: Date;
}) {
  await requireAccess();
  const db = getDb();
  const env = getEnv();
  const folder = geoFolder(env.DATABASE_PATH, env.GEOIP_DIR);
  const city = env.GEOIP_CITY;
  const status = geoStatus(db, folder, city);
  // A cold start with an empty data volume: fetch the small country file now so
  // the page has data. The city file is 59 MiB and would stall the first
  // request, so it is only fetched by the ingestion loop in the background.
  if (folder !== undefined && status.country.state === "missing") {
    await refreshGeoDatabases(db, folder, { city: false, log: console });
  }

  // Lists a service publishes are fetched again when old; the page shows the
  // addresses labelled with whatever is on disk, fetching never blocks a page.
  const identityRecords = await refreshedIdentities(db, { log: console });
  // The filter's groups are the picker's own split, so resolve them first.
  const hosts = await loadHostOptions(knownHosts(db));
  const hostNames = hostNamesFor(filter, hosts);
  const hostFilter =
    hostNames === null
      ? sql``
      : hostNames.length === 0
        ? sql` and 0`
        : sql` and ${accessLogEntries.host} in (${sql.join(
            hostNames.map((host) => sql`${host}`),
            sql`, `,
          )})`;
  const from = now.getTime() - SPANS[range];
  const windowStart = Math.max(from, now.getTime() - ENTRY_RETENTION_MS);
  // Every address of the window, not only the new ones: `resolvePlaces`
  // answers the cached ones from `ip_geo` and looks up the rest.
  const addresses = db.all<{ ip: string }>(sql`
    select distinct ${accessLogEntries.clientIp} as ip
      from ${accessLogEntries}
     where ${accessLogEntries.clientIp} is not null
       and ${accessLogEntries.ts} >= ${windowStart}
       ${hostFilter}
     limit ${MAX_ADDRESSES}
  `);
  const places = await resolvePlaces(
    db,
    folder,
    addresses.map((row) => row.ip),
    { city },
  );
  const report = loadVisitors(db, {
    range,
    from,
    to: now.getTime(),
    places: places as Map<string, PlaceLookup>,
    now,
    hosts: hostNames,
    ips,
    identities: identityRecords.map(matcherFor),
  });
  const measured = new Map(report.identities.map((row) => [row.id, row]));
  return {
    report,
    hosts,
    geo: geoStatus(db, folder, city),
    identities: identityRecords.map((record) =>
      toIdentityView(
        record,
        {
          requests: measured.get(record.id)?.requests ?? 0,
          ips: measured.get(record.id)?.ips ?? 0,
        },
        locale,
      ),
    ),
  };
}
