// Copies the world atlas land outline and the world-countries centroids into
// src/lib/world-map/data.json. Run after bumping world-countries or the atlas:
//   npm run build-world-data && npx prettier --write src/lib/world-map/data.json
import { readFileSync, writeFileSync } from "node:fs";

import { feature } from "topojson-client";

const atlas = JSON.parse(readFileSync("scripts/vendor/land-110m.json", "utf8"));
const countries = JSON.parse(
  readFileSync("scripts/vendor/countries.raw.json", "utf8"),
);

const ROUND = 2;
const land = feature(atlas, atlas.objects.land);

const rings = [];
for (const geometry of [land].flatMap((f) =>
  f.type === "FeatureCollection"
    ? f.features.map((x) => x.geometry)
    : [f.geometry],
)) {
  const polygons =
    geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  for (const polygon of polygons) {
    for (const ring of polygon) {
      rings.push(
        ring
          .filter((_, i) => i % 2 === 0 || i === ring.length - 1)
          .map(([lon, lat]) => [+lon.toFixed(ROUND), +lat.toFixed(ROUND)]),
      );
    }
  }
}

const centroids = {};
for (const country of countries) {
  centroids[country.iso] = [
    +country.lat.toFixed(2),
    +country.lon.toFixed(2),
    country.name,
  ];
}

const payload = {
  source: "natural earth 110m (world-atlas@2), world-countries@4",
  rings,
  centroids,
};
writeFileSync("src/lib/world-map/data.json", JSON.stringify(payload));
const points = rings.reduce((sum, ring) => sum + ring.length, 0);
console.log(
  `${rings.length} rings, ${points} points, ${Object.keys(centroids).length} countries`,
);
