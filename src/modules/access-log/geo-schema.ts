import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

/**
 * Country per IP, so one lookup serves every request of that address (a
 * scanner makes thousands). Kept longer than the entries: it is small, and
 * the map of a range must not lose the country of yesterday's visitors.
 */
export const ipGeo = sqliteTable("ip_geo", {
  ip: text("ip").primaryKey(),
  /** ISO 3166-1 alpha-2, upper case; null when the database knows no country. */
  country: text("country"),
  /** Build of the database that answered, so a stale row is recognizable. */
  dbBuild: integer("db_build").notNull(),
  lookedUpAt: integer("looked_up_at").notNull(),
});

/** State of the downloaded GeoIP database and of the last refresh attempt. */
export const geoState = sqliteTable("geo_state", {
  id: integer("id").primaryKey(),
  /** Build epoch (seconds) of the file in use. */
  build: integer("build").notNull(),
  size: integer("size").notNull(),
  /** Date of the source file, e.g. `2026-12`. */
  month: text("month").notNull(),
  checkedAt: integer("checked_at").notNull(),
  lastError: text("last_error"),
});
