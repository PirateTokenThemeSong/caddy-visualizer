import data from "./data.json";

import type { CountryShape, WorldMapData } from "./types";

/**
 * Country names from Natural Earth's centroids (the map's own data), so a code
 * that the map can point at always has a label. Both source files are fixed at
 * build time: no lookup can fail at runtime.
 */
const NAMES: Record<string, string> = Object.fromEntries(
  Object.entries((data as unknown as WorldMapData).centroids).map(
    ([code, [, , name]]) => [code, name],
  ),
);

/** Outlines of every state, for the borders and the country view's shading. */
export const SHAPES: CountryShape[] = (data as unknown as WorldMapData).shapes;

/** English name of an ISO 3166-1 alpha-2 code; the code itself when unknown. */
export function countryNameOf(code: string): string {
  return NAMES[code] ?? code;
}

/** Latitude and longitude of a country's centroid, for the map marker. */
export function centroidOf(code: string): [number, number] | null {
  const entry = (data as unknown as WorldMapData).centroids[code];
  return entry ? [entry[0], entry[1]] : null;
}

/** Every country the map can draw a marker for. */
export const knownCountries = NAMES;
