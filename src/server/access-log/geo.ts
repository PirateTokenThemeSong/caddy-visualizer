import "server-only";

import { createWriteStream } from "node:fs";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import { dirname } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGunzip } from "node:zlib";

import { eq, inArray, sql } from "drizzle-orm";
import { type CityResponse, type Reader, open } from "maxmind";

import type { Db } from "@/server/db/client";

import { geoState, ipGeo } from "@/modules/access-log/geo-schema";

/*
 * Where an IP is, from DB-IP's free "IP to Country Lite" and "IP to City
 * Lite" databases. The city file carries the country too; the country file is
 * kept because it is fifteen times smaller and answers the country view
 * without the city download.
 *
 * The files are downloaded rather than bundled: they are republished monthly,
 * and the runtime image is a distroless arm64 build with no package manager. A
 * daily check replaces a file from an older month. Offline, the last file in
 * use keeps answering; with no file at all no place is stored, and the page
 * says so instead of drawing an empty map.
 */

export type GeoKind = "country" | "city";

interface Spec {
  /** Row of `geo_state` holding this file's status. */
  stateId: number;
  /** File name inside the GeoIP folder. */
  file: string;
  source: (month: string) => string;
}

const SPECS: Record<GeoKind, Spec> = {
  country: {
    stateId: 1,
    file: "dbip-country-lite.mmdb",
    source: (month) =>
      `https://download.db-ip.com/free/dbip-country-lite-${month}.mmdb.gz`,
  },
  city: {
    stateId: 2,
    file: "dbip-city-lite.mmdb",
    source: (month) =>
      `https://download.db-ip.com/free/dbip-city-lite-${month}.mmdb.gz`,
  },
};

const KINDS: GeoKind[] = ["country", "city"];
const CHECK_EVERY_MS = 24 * 3600_000;
const RETRY_AFTER_FAILURE_MS = 6 * 3600_000;
/** The city archive is 59 MiB compressed; slow uplinks still need to finish. */
const DOWNLOAD_TIMEOUT_MS = 300_000;
const LOOKUP_BATCH = 500;
/** Addresses looked up in one call; the rest follows on the next one. */
const LOOKUPS_PER_CALL = 10_000;
/** Longer names are not city names; they would only bloat the cache. */
const MAX_NAME = 120;

/** One database file: on disk and open. */
interface Loaded {
  path: string;
  mtimeMs: number;
  kind: GeoKind;
  reader: Reader<CityResponse>;
}

export interface DatabaseStatus {
  /** `off` without a folder or with the feature disabled, else `missing`/`ready`. */
  state: "off" | "missing" | "ready";
  /** Build month of the database in use (`YYYY-MM`). */
  build: string | null;
  /** Why the last check failed; null after a success. */
  lastError: string | null;
}

export interface GeoStatus {
  country: DatabaseStatus;
  /** `off` when the city database is disabled by configuration. */
  city: DatabaseStatus;
}

/** One address's place, as far as the database could tell. */
export interface Place {
  /** ISO 3166-1 alpha-2, upper case; null when unknown. */
  country: string | null;
  /** English city name; null without the city database or without a city. */
  city: string | null;
  region: string | null;
  latitude: number | null;
  longitude: number | null;
  /** Database that answered, so a country-only answer can be upgraded. */
  kind: GeoKind;
}

const globalForGeo = globalThis as unknown as {
  geo?: {
    loaded?: Partial<Record<GeoKind, Loaded>>;
    running?: boolean;
    nextCheck?: Partial<Record<GeoKind, number>>;
  };
};
const runtime = (globalForGeo.geo ??= {});

/** `YYYY-MM` in UTC, the naming scheme of the source files. */
export function sourceMonth(now: Date = new Date()): string {
  return now.toISOString().slice(0, 7);
}

/**
 * Folder of the databases: `GEOIP_DIR`, else `geoip/` beside the SQLite file
 * (the /data volume). `none` switches the feature off.
 */
export function geoFolder(
  databasePath: string,
  configured?: string,
): string | undefined {
  const folder = configured?.trim();
  if (folder !== undefined && folder !== "") {
    return folder === "none" ? undefined : folder.replace(/\/+$/, "");
  }
  return `${dirname(databasePath).replace(/\\/g, "/").replace(/\/+$/, "")}/geoip`;
}

export function geoDatabasePath(folder: string, kind: GeoKind): string {
  return `${folder.replace(/\/+$/, "")}/${SPECS[kind].file}`;
}

/**
 * Replaces a database when the one in use is from an earlier month, at most
 * once a day per file unless `force` is set (the Settings button forces).
 * A failed download keeps the working file: a stale map beats no map.
 */
export async function refreshGeoDatabases(
  db: Db,
  folder: string | undefined,
  {
    now = new Date(),
    force = false,
    city = true,
    log = console,
  }: {
    now?: Date;
    force?: boolean;
    city?: boolean;
    log?: Pick<Console, "warn" | "info">;
  } = {},
): Promise<GeoStatus> {
  if (!folder) return geoStatus(db, folder, city);
  if (runtime.running) return geoStatus(db, folder, city);
  runtime.running = true;
  try {
    for (const kind of KINDS) {
      if (kind === "city" && !city) continue;
      await refreshOne(db, folder, kind, { now, force, log });
    }
    return geoStatus(db, folder, city);
  } finally {
    runtime.running = false;
  }
}

async function refreshOne(
  db: Db,
  folder: string,
  kind: GeoKind,
  {
    now,
    force,
    log,
  }: {
    now: Date;
    force: boolean;
    log: Pick<Console, "warn" | "info">;
  },
): Promise<void> {
  if (!force && now.getTime() < (runtime.nextCheck?.[kind] ?? 0)) return;
  const path = geoDatabasePath(folder, kind);
  const month = sourceMonth(now);
  const installed = await readBuild(path);
  if (installed !== null && monthOf(installed) === month) {
    recordState(db, kind, {
      build: installed,
      size: await sizeOf(path),
      month,
      error: null,
      checkedAt: now,
    });
    setNextCheck(kind, now.getTime() + CHECK_EVERY_MS);
    return;
  }
  const result = await download(db, folder, kind, month);
  if (result.ok) {
    log.info(
      `[geoip] ${kind} database ${month} installed (${Math.round(result.size / 1024)} KiB)`,
    );
    recordState(db, kind, {
      build: result.build,
      size: result.size,
      month,
      error: null,
      checkedAt: now,
    });
    setNextCheck(kind, now.getTime() + CHECK_EVERY_MS);
    return;
  }
  log.warn(
    installed !== null
      ? `[geoip] ${kind} refresh failed, keeping the database from ${monthOf(installed)}: ${result.error}`
      : `[geoip] no ${kind} database available, visitor places stay unknown: ${result.error}`,
  );
  recordState(db, kind, {
    build: installed,
    size: await sizeOf(path),
    month,
    error: result.error,
    checkedAt: now,
  });
  setNextCheck(kind, now.getTime() + RETRY_AFTER_FAILURE_MS);
}

function setNextCheck(kind: GeoKind, at: number): void {
  runtime.nextCheck ??= {};
  runtime.nextCheck[kind] = at;
}

/** Current state, without touching the network or the disk. */
export function geoStatus(
  db: Db,
  folder: string | undefined,
  cityEnabled = true,
): GeoStatus {
  const status = (kind: GeoKind): DatabaseStatus => {
    if (!folder || (kind === "city" && !cityEnabled)) {
      return { state: "off", build: null, lastError: null };
    }
    const stored = readState(db, kind);
    const loaded = runtime.loaded?.[kind];
    // Either answer means the file is usable: the ingest loop may have opened
    // it, or the last refresh recorded a build. A page load only touches the
    // city database, and that must not make the country row look broken.
    const build =
      loaded?.reader.metadata.buildEpoch ??
      (stored !== null && stored.build > 0
        ? new Date(stored.build * 1000)
        : null);
    return {
      state: build === null ? "missing" : "ready",
      build: build === null ? null : monthOf(build),
      lastError: stored?.lastError ?? null,
    };
  };
  return { country: status("country"), city: status("city") };
}

/**
 * Places of `ips`, from the cache and then from the database: the city one
 * when it is on disk, else the country one. Answers of the country database
 * are replaced once a city answer exists, so a cache filled before the city
 * download completes upgrades itself. Unknown addresses (private ranges,
 * reserved space) are cached as an empty place.
 */
export async function resolvePlaces(
  db: Db,
  folder: string | undefined,
  ips: string[],
  {
    city: cityAllowed = true,
    now = new Date(),
  }: { city?: boolean; now?: Date } = {},
): Promise<Map<string, Place>> {
  const places = new Map<string, Place>();
  if (ips.length === 0 || !folder) return places;
  const unique = [...new Set(ips)];

  const cityDb = cityAllowed ? await currentDatabase(folder, "city") : null;
  const preferred: GeoKind = cityDb ? "city" : "country";
  const loaded = cityDb ?? (await currentDatabase(folder, "country"));
  if (loaded === null) return places;
  const reader = loaded.reader;

  for (const row of db
    .select({
      ip: ipGeo.ip,
      country: ipGeo.country,
      city: ipGeo.city,
      region: ipGeo.region,
      latitude: ipGeo.latitude,
      longitude: ipGeo.longitude,
      kind: ipGeo.dbKind,
    })
    .from(ipGeo)
    .where(inArray(ipGeo.ip, unique))
    .all()) {
    const kind: GeoKind = row.kind === "city" ? "city" : "country";
    // Without the city database only the country half of a cached answer is
    // forwarded; with it, a city answer serves both views and a country answer
    // cannot serve cities.
    if (kind === "city") {
      places.set(row.ip, {
        country: row.country,
        city: cityAllowed ? row.city : null,
        region: cityAllowed ? row.region : null,
        latitude: cityAllowed ? row.latitude : null,
        longitude: cityAllowed ? row.longitude : null,
        kind,
      });
    } else if (preferred === "country") {
      places.set(row.ip, {
        country: row.country,
        city: null,
        region: null,
        latitude: null,
        longitude: null,
        kind,
      });
    }
  }
  const missing = unique.filter((ip) => !places.has(ip));
  if (missing.length === 0) return places;

  const build = reader.metadata.buildEpoch;
  const rows: (typeof ipGeo.$inferInsert)[] = [];
  for (const ip of missing.slice(0, LOOKUPS_PER_CALL)) {
    const place = lookup(reader, preferred, ip);
    places.set(ip, place);
    rows.push({
      ip,
      country: place.country,
      city: place.city,
      region: place.region,
      latitude: place.latitude,
      longitude: place.longitude,
      dbKind: place.kind,
      dbBuild: build.getTime() / 1000,
      lookedUpAt: now.getTime(),
    });
  }
  for (let i = 0; i < rows.length; i += LOOKUP_BATCH) {
    db.insert(ipGeo)
      .values(rows.slice(i, i + LOOKUP_BATCH))
      .onConflictDoUpdate({
        target: ipGeo.ip,
        set: {
          country: sql`excluded.country`,
          city: sql`excluded.city`,
          region: sql`excluded.region`,
          latitude: sql`excluded.latitude`,
          longitude: sql`excluded.longitude`,
          dbKind: sql`excluded.db_kind`,
          dbBuild: sql`excluded.db_build`,
          lookedUpAt: sql`excluded.looked_up_at`,
        },
      })
      .run();
  }
  return places;
}

function lookup(
  reader: Reader<CityResponse>,
  kind: GeoKind,
  ip: string,
): Place {
  const empty: Place = {
    country: null,
    city: null,
    region: null,
    latitude: null,
    longitude: null,
    kind,
  };
  let response: CityResponse | null;
  try {
    response = reader.get(ip);
  } catch {
    return empty;
  }
  if (!response) return empty;
  const code = response.country?.iso_code;
  const country =
    typeof code === "string" && /^[A-Z]{2}$/.test(code) ? code : null;
  if (kind === "country") return { ...empty, country };
  const location = response.location;
  const latitude =
    typeof location?.latitude === "number" && Math.abs(location.latitude) <= 90
      ? location.latitude
      : null;
  const longitude =
    typeof location?.longitude === "number" &&
    Math.abs(location.longitude) <= 180
      ? location.longitude
      : null;
  const city = nameOf(response.city?.names);
  const region = nameOf(response.subdivisions?.[0]?.names);
  return {
    country,
    city,
    region,
    // A point needs both halves, and only within the city answer.
    latitude: city !== null ? latitude : null,
    longitude: city !== null ? longitude : null,
    kind,
  };
}

/** English name of a record, trimmed and length-limited; null when absent. */
function nameOf(names: { readonly en?: string } | undefined): string | null {
  const name = names?.en?.replace(/\s+/g, " ").trim();
  return name === undefined || name === "" ? null : name.slice(0, MAX_NAME);
}

/** The reader for the file on disk, reopened when the file changed. */
async function currentDatabase(
  folder: string,
  kind: GeoKind,
): Promise<Loaded | null> {
  const path = geoDatabasePath(folder, kind);
  const info = await stat(path).catch(() => null);
  if (!info) return null;
  const cached = runtime.loaded?.[kind];
  if (cached?.path === path && cached.mtimeMs === info.mtimeMs) return cached;
  const reader = await openFile(path);
  if (reader === null) return cached ?? null;
  runtime.loaded ??= {};
  const loaded: Loaded = { path, mtimeMs: info.mtimeMs, kind, reader };
  runtime.loaded[kind] = loaded;
  return loaded;
}

async function openFile(path: string): Promise<Reader<CityResponse> | null> {
  return open<CityResponse>(path).catch(() => null);
}

async function readBuild(path: string): Promise<Date | null> {
  const reader = await openFile(path);
  return reader?.metadata.buildEpoch ?? null;
}

async function sizeOf(path: string): Promise<number | null> {
  return (await stat(path).catch(() => null))?.size ?? null;
}

interface DownloadResult {
  ok: boolean;
  build: Date;
  size: number;
  error: string | null;
}

async function download(
  db: Db,
  folder: string,
  kind: GeoKind,
  month: string,
): Promise<DownloadResult> {
  const target = geoDatabasePath(folder, kind);
  const partial = `${target}.part`;
  const failed = (error: string): DownloadResult => ({
    ok: false,
    build: new Date(NaN),
    size: 0,
    error,
  });
  try {
    await mkdir(dirname(target), { recursive: true });
    const response = await fetch(SPECS[kind].source(month), {
      signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
    });
    if (!response.ok || response.body === null) {
      return failed(`HTTP ${response.status} for ${SPECS[kind].source(month)}`);
    }
    await pipeline(
      Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]),
      createGunzip(),
      createWriteStream(partial),
    );
    const reader = await openFile(partial);
    if (reader === null) {
      await rm(partial, { force: true });
      return failed("downloaded file is not a readable GeoIP database");
    }
    const size = (await stat(partial)).size;
    await rename(partial, target);
    const mtimeMs = (await stat(target)).mtimeMs;
    runtime.loaded ??= {};
    runtime.loaded[kind] = { path: target, mtimeMs, kind, reader };
    // Answers of this database are dropped, not patched: they are re-resolved
    // from the new file on the next ingest or page load. Answers of the other
    // database stay, which is why the delete names the kind.
    db.delete(ipGeo).where(eq(ipGeo.dbKind, kind)).run();
    return { ok: true, build: reader.metadata.buildEpoch, size, error: null };
  } catch (error) {
    await rm(partial, { force: true });
    return failed(error instanceof Error ? error.message : String(error));
  }
}

interface StateInput {
  build: Date | null;
  size: number | null;
  month: string;
  error: string | null;
  checkedAt: Date;
}

function recordState(db: Db, kind: GeoKind, input: StateInput): void {
  const row = {
    id: SPECS[kind].stateId,
    build: input.build === null ? 0 : Math.floor(input.build.getTime() / 1000),
    size: input.size ?? 0,
    month: input.month,
    checkedAt: input.checkedAt.getTime(),
    lastError: input.error,
  };
  db.insert(geoState)
    .values(row)
    .onConflictDoUpdate({ target: geoState.id, set: row })
    .run();
}

function readState(db: Db, kind: GeoKind) {
  return (
    db
      .select()
      .from(geoState)
      .where(sql`${geoState.id} = ${SPECS[kind].stateId}`)
      .get() ?? null
  );
}

/** `YYYY-MM` of a database build; "" when the date is unusable. */
function monthOf(build: Date): string {
  return Number.isNaN(build.getTime()) ? "" : build.toISOString().slice(0, 7);
}
