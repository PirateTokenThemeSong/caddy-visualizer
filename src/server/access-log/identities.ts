import "server-only";

import { eq } from "drizzle-orm";

import { formatDateTime } from "@/lib/format";
import type { Locale } from "@/i18n/locales";
import type { Db } from "@/server/db/client";

import {
  FETCH_TIMEOUT_MS,
  getIdentity,
  identityRangeCount,
  type IdentityRecord,
  type IdentityView,
  listIdentities,
  matcherOf,
  normalizeRanges,
  REFRESH_EVERY_MS,
  RETRY_AFTER_FAILURE_MS,
} from "@/modules/access-log/identities";
import { MAX_RANGES, MAX_SOURCE_BYTES } from "@/modules/access-log/identity";
import { identities } from "@/modules/access-log/identity-schema";

/*
 * Fetching the txt lists behind identities. A list is republished by the
 * service that owns the addresses, so it is fetched again a day later; a
 * failed fetch keeps the previous list and is retried sooner. The page load
 * refreshes only what is stale, and never blocks the first paint for long.
 */

const globalForIdentities = globalThis as unknown as {
  identityFetches?: Set<number>;
};
const inFlight = (globalForIdentities.identityFetches ??= new Set());

/**
 * Identities with their fetched lists brought up to date. Called by the
 * visitors page: a list that is a day old is fetched again, one that failed
 * after six hours. Never throws: a failing source only adds its error.
 */
export async function refreshedIdentities(
  db: Db,
  {
    now = new Date(),
    log = console,
  }: {
    now?: Date;
    log?: Pick<Console, "warn" | "info">;
  } = {},
): Promise<IdentityRecord[]> {
  // In parallel: one dead host must not wait out the next list's timeout.
  const stale = listIdentities(db).filter(
    (record) => record.sourceUrl !== null && isStale(record, now),
  );
  await Promise.all(stale.map((record) => fetchInto(db, record, { now, log })));
  return listIdentities(db);
}

/** Fetches one identity's list now; the outcome is stored, never thrown. */
export async function refreshIdentitySource(
  db: Db,
  id: number,
  { now = new Date(), log = console } = {},
): Promise<IdentityRecord | null> {
  const record = getIdentity(db, id);
  if (record === null || record.sourceUrl === null) return record;
  return fetchInto(db, record, { now, log });
}

/** True when the stored list is old enough to be fetched again. */
export function isStale(
  record: IdentityRecord,
  now: Date = new Date(),
): boolean {
  if (record.sourceUrl === null) return false;
  if (record.fetchedAt === null) return true;
  const age = now.getTime() - record.fetchedAt;
  return (
    age >=
    (record.fetchError === null ? REFRESH_EVERY_MS : RETRY_AFTER_FAILURE_MS)
  );
}

async function fetchInto(
  db: Db,
  record: IdentityRecord,
  { now, log }: { now: Date; log: Pick<Console, "warn" | "info"> },
): Promise<IdentityRecord> {
  const url = record.sourceUrl;
  if (url === null) return record;
  if (inFlight.has(record.id)) return record;
  inFlight.add(record.id);
  try {
    const result = await downloadList(url);
    const saved = result.ok
      ? { remoteRanges: result.ranges, fetchError: null }
      : { fetchError: result.error };
    if (result.ok) {
      log.info(
        `[identities] list of "${record.name}" fetched: ${result.count} ranges`,
      );
    } else {
      log.warn(
        `[identities] list of "${record.name}" could not be fetched: ${result.error}`,
      );
    }
    db.update(identities)
      .set({ ...saved, fetchedAt: now.getTime() })
      .where(eq(identities.id, record.id))
      .run();
  } catch (error) {
    // The update above is the only expected failure here (a removed row).
    log.warn(
      `[identities] list of "${record.name}" could not be stored: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  } finally {
    inFlight.delete(record.id);
  }
  return getIdentity(db, record.id) ?? record;
}

type DownloadResult =
  { ok: true; ranges: string; count: number } | { ok: false; error: string };

/** Reads a published txt list; ranges are normalized like a pasted one. */
async function downloadList(url: string): Promise<DownloadResult> {
  let response: Response;
  try {
    response = await fetch(url, {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: { accept: "text/plain, */*" },
      cache: "no-store",
      redirect: "follow",
    });
  } catch (error) {
    return { ok: false, error: describe(error) };
  }
  if (!response.ok) return { ok: false, error: `HTTP ${response.status}` };
  const length = Number(response.headers.get("content-length") ?? "0");
  if (length > MAX_SOURCE_BYTES) {
    return {
      ok: false,
      error: `list is larger than ${MAX_SOURCE_BYTES} bytes`,
    };
  }
  let text: string;
  try {
    text = await readLimited(response, MAX_SOURCE_BYTES);
  } catch (error) {
    return { ok: false, error: describe(error) };
  }
  const parsed = normalizeRanges(text);
  if (parsed.truncated) {
    return { ok: false, error: `list holds more than ${MAX_RANGES} ranges` };
  }
  if (parsed.ranges.length === 0) {
    return {
      ok: false,
      error:
        parsed.errors.length > 0
          ? `no address or range in the list (first: ${parsed.errors[0]})`
          : "the list is empty",
    };
  }
  return { ok: true, ranges: parsed.text, count: parsed.ranges.length };
}

/** Reads the body, stopping at `limit` bytes instead of buffering a huge file. */
async function readLimited(response: Response, limit: number): Promise<string> {
  if (response.body === null) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value === undefined) continue;
    chunks.push(value);
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel().catch(() => undefined);
      throw new Error(`list is larger than ${limit} bytes`);
    }
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

function describe(error: unknown): string {
  if (error instanceof Error) {
    return error.name === "TimeoutError"
      ? `no answer within ${FETCH_TIMEOUT_MS / 1000} s`
      : error.message;
  }
  return String(error);
}

/** One stored identity plus the counts the report measured for it. */
export function toIdentityView(
  record: IdentityRecord,
  counts: { requests: number; ips: number },
  locale: Locale,
): IdentityView {
  const ranges = identityRangeCount(record);
  return {
    id: record.id,
    name: record.name,
    ranges: record.ranges,
    manualRanges: ranges.manual,
    remoteRanges: ranges.remote,
    sourceUrl: record.sourceUrl,
    fetchedLabel:
      record.fetchedAt === null
        ? null
        : formatDateTime(record.fetchedAt, locale),
    fetchError: record.fetchError,
    requests: counts.requests,
    ips: counts.ips,
  };
}

/** The identity as the report labels addresses with. */
export function matcherFor(record: IdentityRecord) {
  return { id: record.id, name: record.name, matcher: matcherOf(record) };
}
