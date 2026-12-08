import { integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

/**
 * Place of an IP, so one lookup serves every request of that address (a
 * scanner makes thousands). Kept longer than the entries: it is small, and
 * the map of a range must not lose the place of yesterday's visitors.
 *
 * Only the city database fills city, region and the coordinates; with the
 * country database alone they stay null and the page says so.
 */
export const ipGeo = sqliteTable("ip_geo", {
  ip: text("ip").primaryKey(),
  /** ISO 3166-1 alpha-2, upper case; null when the database knows no country. */
  country: text("country"),
  /** English city name from DB-IP City Lite; null without the city database. */
  city: text("city"),
  /** State, province or region of the city. */
  region: text("region"),
  latitude: real("latitude"),
  longitude: real("longitude"),
  /** Which database answered: a `country` answer can be upgraded to `city`. */
  dbKind: text("db_kind").notNull().default("country"),
  /** Build of the database that answered, so a stale row is recognizable. */
  dbBuild: integer("db_build").notNull(),
  lookedUpAt: integer("looked_up_at").notNull(),
});

/**
 * State of one downloaded GeoIP database and of its last refresh attempt.
 * Two rows: `1` is the country database, `2` the city database.
 */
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
