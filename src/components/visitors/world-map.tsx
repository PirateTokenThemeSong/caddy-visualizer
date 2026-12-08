"use client";

import { geoNaturalEarth1, geoPath } from "d3-geo";
import { useId, useMemo } from "react";

import { centroidOf } from "@/lib/world-map/countries";
import data from "@/lib/world-map/data.json";
import { cn } from "@/lib/utils";

/**
 * Visitors on a world outline, one marker per country (default) or per city.
 *
 * Markers, not a choropleth: a small site has traffic in six countries and
 * shading four of them hides the rest, while a dot per country also shows the
 * single request from Brazil. The dot's radius follows the share of requests
 * on a square-root scale, because a scanner's throughput is not a linear
 * quantity. Countries the database cannot name are counted in the legend, not
 * drawn: a dot without a place would be a lie. A city without coordinates is
 * left out for the same reason, and the panel says how many those were.
 */

const WIDTH = 960;
const HEIGHT = 500;

interface Ring {
  /** `[lon, lat]` pairs, closed. */
  ring: [number, number][];
}

const { rings, centroids } = data as unknown as {
  rings: [number, number][][];
  centroids: Record<string, [number, number, string]>;
};

export interface MapCountry {
  /** ISO 3166-1 alpha-2, `""` for unknown. */
  country: string;
  requests: number;
  /** Requests ≥ 400 of that country. */
  rejected: number;
}

export interface MapCity {
  key: string;
  city: string;
  region: string | null;
  country: string;
  requests: number;
  rejected: number;
  latitude: number | null;
  longitude: number | null;
}

export type MapMode = "countries" | "cities";

/** One marker: where to draw it and how big. */
interface Point {
  key: string;
  label: string;
  requests: number;
  rejected: number;
  x: number;
  y: number;
}

export function WorldMap({
  mode = "countries",
  countries,
  cities,
  label,
  note,
  className,
}: {
  mode?: MapMode;
  countries: MapCountry[];
  cities?: MapCity[];
  /** Accessible name of the graphic. */
  label: string;
  /** Line under the map, e.g. why some places are missing; already translated. */
  note?: string | null;
  className?: string;
}) {
  const gradientId = useId();
  const { path, points, max } = useMemo(() => {
    const projection = geoNaturalEarth1().fitSize([WIDTH, HEIGHT], {
      type: "Sphere",
    } as never);
    const pathOf = geoPath(projection);
    const shapes = rings.map((ring) =>
      pathOf({ type: "Polygon", coordinates: [ring] } as never),
    );

    const placed: Point[] = [];
    if (mode === "cities") {
      for (const row of cities ?? []) {
        const projected =
          row.latitude !== null && row.longitude !== null
            ? projection([row.longitude, row.latitude])
            : null;
        if (!projected) continue;
        placed.push({
          key: row.key,
          label: [row.city, row.region].filter(Boolean).join(", "),
          requests: row.requests,
          rejected: row.rejected,
          x: projected[0],
          y: projected[1],
        });
      }
    } else {
      for (const row of countries) {
        const centre = centroidOf(row.country);
        const projected = centre ? projection([centre[1], centre[0]]) : null;
        if (!projected) continue;
        placed.push({
          key: row.country,
          label: centroids[row.country]?.[2] ?? row.country,
          requests: row.requests,
          rejected: row.rejected,
          x: projected[0],
          y: projected[1],
        });
      }
    }
    placed.sort(
      (a, b) => b.requests - a.requests || a.key.localeCompare(b.key),
    );
    return {
      path: shapes,
      points: placed,
      max: Math.max(1, ...placed.map((row) => row.requests)),
    };
  }, [countries, cities, mode]);

  const radius = (requests: number) =>
    (mode === "cities" ? 2.5 : 3) + 14 * Math.sqrt(requests / max);

  return (
    <div className="relative">
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        role="img"
        aria-label={label}
        className={cn("h-auto w-full", className)}
      >
        <defs>
          <radialGradient id={gradientId}>
            <stop offset="0%" stopColor="var(--ember)" stopOpacity="0.55" />
            <stop offset="100%" stopColor="var(--ember)" stopOpacity="0.1" />
          </radialGradient>
        </defs>
        <g aria-hidden>
          {path.map((d, i) =>
            d === null ? null : (
              <path
                key={i}
                d={d}
                className="fill-stone/70 stroke-line-control/70 dark:fill-stone/50"
                strokeWidth={0.5}
              />
            ),
          )}
        </g>
        {points.map((point) => (
          <g key={point.key} className="group">
            <title>{`${point.label}: ${point.requests}`}</title>
            <circle
              cx={point.x}
              cy={point.y}
              r={radius(point.requests)}
              fill={`url(#${gradientId})`}
              className="stroke-ember/70"
              strokeWidth={1}
            />
            <circle
              cx={point.x}
              cy={point.y}
              r={2}
              className="fill-ember-ink"
            />
          </g>
        ))}
      </svg>
      {note ? <p className="text-xs text-muted-foreground">{note}</p> : null}
    </div>
  );
}
