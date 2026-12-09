import { asc, eq } from "drizzle-orm";

import type { Db } from "@/server/db/client";

import {
  compileMatcher,
  formatRangeList,
  parseRangeList,
  type RangeMatcher,
} from "./identity";
import { identities } from "./identity-schema";

/*
 * Identities: named sets of addresses, so a visitor the address of a service
 * can be labelled as that service. The repository holds the stored rows and
 * turns them into matchers; reaching the network is the server layer's job.
 */

/** A text list a service publishes is small; anything bigger is a mistake. */
export const FETCH_TIMEOUT_MS = 15_000;
/** A successful list is fetched again after this long. */
export const REFRESH_EVERY_MS = 24 * 3600_000;
/** A failed fetch is retried sooner, but not on every page load. */
export const RETRY_AFTER_FAILURE_MS = 6 * 3600_000;

export interface IdentityRecord {
  id: number;
  name: string;
  /** Manual list, normalized, one range per line. */
  ranges: string;
  /** Last fetched list, normalized; null before the first successful fetch. */
  remoteRanges: string | null;
  sourceUrl: string | null;
  /** Epoch milliseconds of the last fetch attempt (success or not). */
  fetchedAt: number | null;
  fetchError: string | null;
  createdAt: number;
  updatedAt: number;
}

/** An identity as the visitors page shows it: stored state plus its counts. */
export interface IdentityView {
  id: number;
  name: string;
  /** Manual ranges as stored, one per line; the edit form starts from it. */
  ranges: string;
  /** Ranges typed in the UI. */
  manualRanges: number;
  /** Ranges of the last fetched list. */
  remoteRanges: number;
  sourceUrl: string | null;
  /** Localized time of the last fetch; null when none happened yet. */
  fetchedLabel: string | null;
  fetchError: string | null;
  /** Requests of the visitors range from this identity's addresses. */
  requests: number;
  ips: number;
}

export interface IdentityInput {
  name: string;
  /** Normalized ranges, one per line (empty for a URL-only identity). */
  ranges: string;
  sourceUrl: string | null;
}

export function listIdentities(db: Db): IdentityRecord[] {
  return db.select().from(identities).orderBy(asc(identities.id)).all();
}

export function getIdentity(db: Db, id: number): IdentityRecord | null {
  return (
    db.select().from(identities).where(eq(identities.id, id)).get() ?? null
  );
}

export function createIdentity(db: Db, input: IdentityInput): IdentityRecord {
  const now = Date.now();
  const row = db
    .insert(identities)
    .values({
      name: input.name,
      ranges: input.ranges,
      sourceUrl: input.sourceUrl,
      createdAt: now,
      updatedAt: now,
    })
    .returning()
    .get();
  return row;
}

/**
 * Saves the edited identity. A changed URL drops the fetched list with it:
 * addresses of the old source must not keep labelling visitors. A failed fetch
 * keeps its list for the same reason, so only a URL change clears it.
 */
export function updateIdentity(
  db: Db,
  id: number,
  input: IdentityInput,
): IdentityRecord | null {
  const current = getIdentity(db, id);
  if (current === null) return null;
  const urlChanged = (current.sourceUrl ?? null) !== input.sourceUrl;
  return (
    db
      .update(identities)
      .set({
        name: input.name,
        ranges: input.ranges,
        sourceUrl: input.sourceUrl,
        updatedAt: Date.now(),
        ...(urlChanged
          ? { remoteRanges: null, fetchedAt: null, fetchError: null }
          : {}),
      })
      .where(eq(identities.id, id))
      .returning()
      .get() ?? null
  );
}

export function deleteIdentity(db: Db, id: number): boolean {
  const deleted = db
    .delete(identities)
    .where(eq(identities.id, id))
    .returning({ id: identities.id })
    .all();
  return deleted.length > 0;
}

/** Ranges the identity holds, split by where they came from. */
export function identityRangeCount(record: IdentityRecord): {
  manual: number;
  remote: number;
  total: number;
} {
  const manual = parseRangeList(record.ranges).ranges.length;
  const remote =
    record.remoteRanges === null
      ? 0
      : parseRangeList(record.remoteRanges).ranges.length;
  return { manual, remote, total: manual + remote };
}

/** The identity's manual and fetched lists as one matcher. */
export function matcherOf(record: IdentityRecord): RangeMatcher {
  return compileMatcher(record.ranges, record.remoteRanges);
}

/** Normalizes a pasted list for storage; invalid tokens are reported back. */
export function normalizeRanges(text: string) {
  const parsed = parseRangeList(text);
  return {
    ...parsed,
    text: formatRangeList(parsed.ranges),
  };
}

/** Outcome of a form or button in the identities panel, texts localized. */
export interface IdentityFormResult {
  ok: boolean;
  /** Localized outlook, shown under the form or beside the row. */
  message?: string;
  /** Localized reasons, one per invalid field. */
  fieldErrors?: { name?: string; ranges?: string; sourceUrl?: string };
}
