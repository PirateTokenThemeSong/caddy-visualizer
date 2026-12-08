/** One country's centroid: latitude, longitude, English name. */
export type CountryCentroid = [lat: number, lon: number, name: string];

/** The generated `data.json`: land outline rings and country centroids. */
export interface WorldMapData {
  source: string;
  /** Closed `[lon, lat]` rings of the land outline. */
  rings: [number, number][][];
  centroids: Record<string, CountryCentroid>;
}
