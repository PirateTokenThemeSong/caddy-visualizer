// Builds src/lib/world-map/data.json: one ring set per country, plus country
// centroids for the city dots. Coordinates stay in lon/lat; the client projects
// them once with d3-geo.
//
// Every state is drawn from its own outline, so the map shows all borders and
// no coastline is duplicated. Run after bumping the atlas:
//   npm run build-world-data
import { readFileSync, writeFileSync } from "node:fs";

import { geoArea } from "d3-geo";
import { feature } from "topojson-client";

/**
 * Thinning is adaptive, because a uniform stride destroys small states: the
 * 50m atlas carries ~99k points, most of them on a handful of huge coastlines,
 * while Andorra has 20 and must keep them. Rings longer than `LARGE_RING` lose
 * every `THIN_LARGE`th point and round coarser; shorter ones keep every point.
 */
const THIN_LARGE = 12;
const LARGE_RING = 100;
/** Rings smaller than this (in degrees) are specks; a country keeps its biggest. */
const MIN_EXTENT = 0.2;
const ROUND_LARGE = 1;
const ROUND_SMALL = 2;

const atlas = JSON.parse(
  readFileSync("scripts/vendor/countries-50m.json", "utf8"),
);
const countries = JSON.parse(
  readFileSync("scripts/vendor/countries.raw.json", "utf8"),
);

/** Longest side of a ring's bounding box, in degrees. */
function extent(ring) {
  let minLon = 180,
    maxLon = -180,
    minLat = 90,
    maxLat = -90;
  for (const [lon, lat] of ring) {
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }
  return Math.max(maxLon - minLon, maxLat - minLat);
}

/**
 * Rings are drawn one by one, so a ring wound as a hole (South Africa around
 * Lesotho, Kyrgyzstan's enclaves) would be read as "the rest of the globe" and
 * paint, and intercept, the whole map. Reverse those to their small side.
 */
function rewind(ring) {
  return geoArea({ type: "Polygon", coordinates: [ring] }) > 2 * Math.PI
    ? [...ring].reverse()
    : ring;
}

/** Rings of a geometry, thinned and rounded; never empty for a drawn state. */
function ringsOf(geometry) {
  const polygons =
    geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  const raw = [];
  for (const polygon of polygons) for (const ring of polygon) raw.push(ring);
  if (raw.length === 0) return [];

  let kept = raw.filter((ring) => extent(ring) >= MIN_EXTENT);
  // A microstate is all specks: keep its largest ring rather than lose it.
  if (kept.length === 0) {
    kept = [raw.reduce((a, b) => (b.length > a.length ? b : a))];
  }
  const rings = [];
  for (const ring of kept) {
    const big = ring.length > LARGE_RING;
    const thin = big ? THIN_LARGE : 1;
    const round = big ? ROUND_LARGE : ROUND_SMALL;
    const points = ring.filter(
      (_, i) => i === 0 || i === ring.length - 1 || i % thin === 0,
    );
    // Three corners plus the closing point are the least that encloses area.
    if (points.length < 4) continue;
    rings.push(
      rewind(
        points.map(([lon, lat]) => [+lon.toFixed(round), +lat.toFixed(round)]),
      ),
    );
  }
  return rings;
}

// The atlas identifies countries by numeric ISO code, zero-padded to three
// digits, which is what world-countries carries as `ccn3`. A few entries are
// de-facto states without a numeric code, and the atlas abbreviates some names.
const pad = (id) => String(id).padStart(3, "0");
const isoByNumber = new Map(
  countries.filter((c) => c.n > 0).map((c) => [pad(c.n), c.iso]),
);
const isoByName = new Map(countries.map((c) => [c.name, c.iso]));
const BY_NAME = {
  "N. Cyprus": "CY",
  Somaliland: "SO",
  Kosovo: "XK",
  "Solomon Is.": "SB",
  "Bosnia and Herz.": "BA",
  "Indian Ocean Ter.": "AU",
  "Siachen Glacier": "IN",
};

const shapes = [];
const unmatched = [];
// A few atlas entries share an ISO with a recognized state: Northern Cyprus is
// drawn separately from Cyprus, Somaliland from Somalia, and the atlas splits
// off some disputed slivers. Merge their rings into the owner's entry, so the
// island or border is drawn whole and no ISO code appears twice.
const ringsByIso = new Map();
for (const f of feature(atlas, atlas.objects.countries).features) {
  const name = f.properties?.name;
  const iso =
    isoByNumber.get(pad(f.id ?? "")) ?? isoByName.get(name) ?? BY_NAME[name];
  if (!iso) {
    unmatched.push(name ?? String(f.id));
    continue;
  }
  const rings = ringsOf(f.geometry);
  if (rings.length === 0) {
    unmatched.push(`${name} (no rings)`);
    continue;
  }
  ringsByIso.set(iso, [...(ringsByIso.get(iso) ?? []), ...rings]);
}
for (const [iso, rings] of ringsByIso) shapes.push([iso, rings]);
// Stable order, so the file only changes when the atlas does.
shapes.sort(([a], [b]) => a.localeCompare(b));

const centroids = {};
for (const country of countries) {
  centroids[country.iso] = [
    +country.lat.toFixed(2),
    +country.lon.toFixed(2),
    country.name,
  ];
}

const payload = {
  source: "natural earth 50m (world-atlas@2), world-countries@4",
  shapes,
  centroids,
};
const json = JSON.stringify(payload);
writeFileSync("src/lib/world-map/data.json", json);
const points = (list) => list.reduce((sum, ring) => sum + ring.length, 0);
console.log(
  `${shapes.length} countries, ` +
    `${shapes.reduce((s, [, r]) => s + points(r), 0)} points, ` +
    `${Math.round(new TextEncoder().encode(json).length / 1024)} KiB` +
    (unmatched.length > 0 ? `; not drawn: ${unmatched}` : ""),
);
