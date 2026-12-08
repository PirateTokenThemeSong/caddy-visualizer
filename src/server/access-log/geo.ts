import "server-only";

import { createWriteStream } from "node:fs";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import { dirname } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGunzip } from "node:zlib";

import { inArray, sql } from "drizzle-orm";
import { type CountryResponse, type Reader, open } from "maxmind";

import type { Db } from "@/server/db/client";

import { geoState, ipGeo } from "@/modules/access-log/geo-schema";

/*
 * Country of an IP, from DB-IP's free "IP to Country Lite" database.
 *
 * The file is downloaded rather than bundled: it is republished monthly, and
 * the runtime image is a distroless arm64 build with no package manager. A
 * daily check replaces a file from an older month. Offline, the last file in
 * use keeps answering; with no file at all no country is stored, and the page
 * says so instead of drawing an empty map.
 */

const SOURCE = (month: string) =>
  `https://download.db-ip.com/free/dbip-country-lite-${month}.mmdb.gz`;
const CHECK_EVERY_MS = 24 * 3600_000;
const RETRY_AFTER_FAILURE_MS = 6 * 3600_000;
const DOWNLOAD_TIMEOUT_MS = 120_000;
const LOOKUP_BATCH = 500;
/** Same address, at most this many lookups per call. */
const LOOKUPS_PER_CALL = 10_000;

export type GeoSource = "cloudflare" | "database";

export interface GeoStatus {
  /** `off` without a folder, `missing` before the first successful download. */
  state: "off" | "missing" | "ready";
  /** Build month of the database in use (`YYYY-MM`). */
  build: string | null;
  /** Why the last check failed; null after a success. */
  lastError: string | null;
}

interface Loaded {
  path: string;
  mtimeMs: number;
  reader: Reader<CountryResponse>;
}

const globalForGeo = globalThis as unknown as {
  geo?: { loaded?: Loaded; running?: boolean; nextCheckAt?: number };
};
const runtime = (globalForGeo.geo ??= {});

/** `YYYY-MM` in UTC, the naming scheme of the source files. */
export function sourceMonth(now: Date = new Date()): string {
  return now.toISOString().slice(0, 7);
}

/**
 * Folder of the database: `GEOIP_DIR`, else `geoip/` beside the SQLite file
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

export function geoDatabasePath(folder: string): string {
  return `${folder.replace(/\/+$/, "")}/dbip-country-lite.mmdb`;
}

/**
 * Replaces the database when the one in use is from an earlier month, at most
 * once a day unless `force` is set (the Settings button forces).
 */
export async function refreshGeoDatabase(
  db: Db,
  folder: string | undefined,
  {
    now = new Date(),
    force = false,
    log = console,
  }: { now?: Date; force?: boolean; log?: Pick<Console, "warn" | "info"> } = {},
): Promise<GeoStatus> {
  if (!folder) return { ...emptyStatus("off"), state: "off" };
  if (runtime.running) return geoStatus(db, folder);
  if (!force && now.getTime() < (runtime.nextCheckAt ?? 0)) {
    return geoStatus(db, folder);
  }
  runtime.running = true;
  try {
    const path = geoDatabasePath(folder);
    const month = sourceMonth(now);
    const installed = await readBuild(path);
    if (installed !== null && monthOf(installed) === month) {
      recordState(db, {
        build: installed,
        size: await sizeOf(path),
        month,
        error: null,
        checkedAt: now,
      });
      runtime.nextCheckAt = now.getTime() + CHECK_EVERY_MS;
      return geoStatus(db, folder);
    }
    const result = await download(db, folder, month);
    if (result.ok) {
      log.info(
        `[geoip] database ${month} installed (${Math.round(result.size / 1024)} KiB)`,
      );
      recordState(db, {
        build: result.build,
        size: result.size,
        month,
        error: null,
        checkedAt: now,
      });
      runtime.nextCheckAt = now.getTime() + CHECK_EVERY_MS;
      return geoStatus(db, folder);
    }
    // A failed refresh keeps the working file: the map must not go blank.
    log.warn(
      installed !== null
        ? `[geoip] refresh failed, keeping the database from ${monthOf(installed)}: ${result.error}`
        : `[geoip] no database available, visitor countries stay unknown: ${result.error}`,
    );
    recordState(db, {
      build: installed,
      size: await sizeOf(path),
      month,
      error: result.error,
      checkedAt: now,
    });
    runtime.nextCheckAt = now.getTime() + RETRY_AFTER_FAILURE_MS;
    return geoStatus(db, folder);
  } finally {
    runtime.running = false;
  }
}

/** Current state, without touching the network. */
export function geoStatus(db: Db, folder: string | undefined): GeoStatus {
  if (!folder) return emptyStatus("off");
  const stored = readState(db);
  const loaded = runtime.loaded;
  return {
    state: loaded ? "ready" : "missing",
    build: loaded ? monthOf(loaded.reader.metadata.buildEpoch) : null,
    lastError: stored?.lastError ?? null,
  };
}

/**
 * Countries of `ips`, from the cache and then from the database. Unknown
 * addresses (private ranges, reserved space) are cached as null.
 */
export async function resolveCountries(
  db: Db,
  folder: string | undefined,
  ips: string[],
  now: Date = new Date(),
): Promise<Map<string, string | null>> {
  const countries = new Map<string, string | null>();
  if (ips.length === 0 || !folder) return countries;
  const unique = [...new Set(ips)];
  for (const row of db
    .select({ ip: ipGeo.ip, country: ipGeo.country })
    .from(ipGeo)
    .where(inArray(ipGeo.ip, unique))
    .all()) {
    countries.set(row.ip, row.country);
  }
  const missing = unique.filter((ip) => !countries.has(ip));
  if (missing.length === 0) return countries;
  const loaded = await currentDatabase(folder);
  if (loaded === null) return countries;

  const build = loaded.reader.metadata.buildEpoch;
  const rows: (typeof ipGeo.$inferInsert)[] = [];
  for (const ip of missing.slice(0, LOOKUPS_PER_CALL)) {
    const record = lookup(loaded, ip);
    countries.set(ip, record);
    rows.push({
      ip,
      country: record,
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
          dbBuild: sql`excluded.db_build`,
          lookedUpAt: sql`excluded.looked_up_at`,
        },
      })
      .run();
  }
  return countries;
}

function lookup(loaded: Loaded, ip: string): string | null {
  try {
    const code = loaded.reader.get(ip)?.country?.iso_code;
    return typeof code === "string" && /^[A-Z]{2}$/.test(code) ? code : null;
  } catch {
    return null;
  }
}

/** The reader for the file on disk, reopened when the file changed. */
async function currentDatabase(folder: string): Promise<Loaded | null> {
  const path = geoDatabasePath(folder);
  const info = await stat(path).catch(() => null);
  if (!info) return null;
  if (
    runtime.loaded?.path === path &&
    runtime.loaded.mtimeMs === info.mtimeMs
  ) {
    return runtime.loaded;
  }
  const reader = await openFile(path);
  if (reader === null) return runtime.loaded ?? null;
  runtime.loaded = { path, mtimeMs: info.mtimeMs, reader };
  return runtime.loaded;
}

async function openFile(path: string): Promise<Reader<CountryResponse> | null> {
  return open<CountryResponse>(path).catch(() => null);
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
  month: string,
): Promise<DownloadResult> {
  const target = geoDatabasePath(folder);
  const partial = `${target}.part`;
  const failed = (error: string): DownloadResult => ({
    ok: false,
    build: new Date(NaN),
    size: 0,
    error,
  });
  try {
    await mkdir(dirname(target), { recursive: true });
    const response = await fetch(SOURCE(month), {
      signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
    });
    if (!response.ok || response.body === null) {
      return failed(`HTTP ${response.status} for ${SOURCE(month)}`);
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
    runtime.loaded = { path: target, mtimeMs, reader };
    // Answers of the previous build are dropped, not patched: they are
    // re-resolved from the new file on the next ingest or page load.
    db.delete(ipGeo).run();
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

function recordState(db: Db, input: StateInput): void {
  const row = {
    id: 1,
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

function readState(db: Db) {
  return (
    db
      .select()
      .from(geoState)
      .where(sql`${geoState.id} = 1`)
      .get() ?? null
  );
}

function emptyStatus(state: GeoStatus["state"]): GeoStatus {
  return { state, build: null, lastError: null };
}

/** `YYYY-MM` of a database build; "" when the date is unusable. */
function monthOf(build: Date): string {
  return Number.isNaN(build.getTime()) ? "" : build.toISOString().slice(0, 7);
}
