import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

/**
 * A named set of addresses: who a visitor is, when the address says it. Manual
 * ranges are normalized on save; `remoteRanges` holds the last list fetched
 * from `sourceUrl` and is kept when a fetch fails, so a stale list keeps
 * labelling visitors instead of losing the identity.
 */
export const identities = sqliteTable("identities", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  /** Addresses and ranges typed in the UI, one per line, normalized. */
  ranges: text("ranges").notNull().default(""),
  /** Addresses of the last successful fetch of `sourceUrl`, normalized. */
  remoteRanges: text("remote_ranges"),
  /** Text URL the list is fetched from; null for a manual-only identity. */
  sourceUrl: text("source_url"),
  /** Epoch milliseconds of the last fetch attempt (success or not). */
  fetchedAt: integer("fetched_at"),
  /** Why the last fetch failed; null after a success. */
  fetchError: text("fetch_error"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});
