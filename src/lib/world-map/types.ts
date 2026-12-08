/** One country's centroid: latitude, longitude, English name. */
export type CountryCentroid = [lat: number, lon: number, name: string];

/**
 * One country's outline: `[ISO alpha-2, rings]`, each ring a closed list of
 * `[lon, lat]` pairs. Every state has one, so the map can draw all borders.
 */
export type CountryShape = [iso: string, rings: [number, number][][]];

/** The generated `data.json`: per-country outlines and centroids. */
export interface WorldMapData {
  source: string;
  /** Outlines of every state, keyed by ISO 3166-1 alpha-2. */
  shapes: CountryShape[];
  centroids: Record<string, CountryCentroid>;
}
