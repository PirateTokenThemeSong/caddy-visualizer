import "server-only";

import { sql } from "drizzle-orm";

import { requireAccess } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { getEnv } from "@/server/env";

import {
  accessLogEntries,
  ENTRY_RETENTION_MS,
} from "@/modules/access-log/schema";
import { loadVisitors } from "@/modules/access-log/visitors";
import { knownHosts, type Range } from "@/modules/access-log/queries";

import {
  geoFolder,
  geoStatus,
  refreshGeoDatabase,
  resolveCountries,
} from "./geo";

/*
 * Session-checked read access for the visitors view. Countries of addresses
 * written before the GeoIP database was installed are resolved here, on the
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
  host,
  now = new Date(),
}: {
  range: Range;
  host?: string;
  now?: Date;
}) {
  await requireAccess();
  const db = getDb();
  const env = getEnv();
  const folder = geoFolder(env.DATABASE_PATH, env.GEOIP_DIR);
  const status = geoStatus(db, folder);
  // A cold start with an empty data volume: fetch once so the page has data.
  if (status.state === "missing" && folder !== undefined) {
    await refreshGeoDatabase(db, folder, { log: console });
  }

  const from = now.getTime() - SPANS[range];
  const windowStart = Math.max(from, now.getTime() - ENTRY_RETENTION_MS);
  // Every address of the window, not only the new ones: `resolveCountries`
  // answers the cached ones from `ip_geo` and looks up the rest.
  const addresses = db.all<{ ip: string }>(sql`
    select distinct ${accessLogEntries.clientIp} as ip
      from ${accessLogEntries}
     where ${accessLogEntries.clientIp} is not null
       and ${accessLogEntries.ts} >= ${windowStart}
       ${host ? sql` and ${accessLogEntries.host} = ${host}` : sql``}
     limit ${MAX_ADDRESSES}
  `);
  const countries = await resolveCountries(
    db,
    folder,
    addresses.map((row) => row.ip),
  );

  return {
    report: loadVisitors(db, {
      range,
      from,
      to: now.getTime(),
      countries,
      now,
      host,
    }),
    hosts: knownHosts(db),
    geo: geoStatus(db, folder),
  };
}
