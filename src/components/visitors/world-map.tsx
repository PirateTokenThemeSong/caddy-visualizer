"use client";

import { geoNaturalEarth1, geoPath } from "d3-geo";
import { useId, useMemo } from "react";

import { centroidOf } from "@/lib/world-map/countries";
import data from "@/lib/world-map/data.json";
import { cn } from "@/lib/utils";

/**
 * Visitors per country on a world outline.
 *
 * Markers, not a choropleth: a small site has traffic in six countries and
 * shading four of them hides the rest, while a dot per country also shows the
 * single request from Brazil. The dot's radius follows the share of requests
 * on a square-root scale, because a scanner's throughput is not a linear
 * quantity. Countries the database cannot name are counted in the legend, not
 * drawn: a dot without a place would be a lie.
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

export function WorldMap({
  countries,
  label,
}: {
  countries: MapCountry[];
  /** Accessible name of the graphic. */
  label: string;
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
    const placed = countries
      .map((row) => {
        const centre = centroidOf(row.country);
        const projected = centre ? projection([centre[1], centre[0]]) : null;
        return projected ? { ...row, x: projected[0], y: projected[1] } : null;
      })
      .filter(
        (row): row is MapCountry & { x: number; y: number } => row !== null,
      )
      .sort(
        (a, b) => b.requests - a.requests || a.country.localeCompare(b.country),
      );
    return {
      path: shapes,
      points: placed,
      max: Math.max(1, ...countries.map((row) => row.requests)),
    };
  }, [countries]);

  const radius = (requests: number) => 3 + 14 * Math.sqrt(requests / max);

  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      role="img"
      aria-label={label}
      className="h-auto w-full"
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
        <g key={point.country} className="group">
          <title>
            {centroids[point.country]?.[2] ?? point.country}: {point.requests}
          </title>
          <circle
            cx={point.x}
            cy={point.y}
            r={radius(point.requests)}
            fill={`url(#${gradientId})`}
            className="stroke-ember/70"
            strokeWidth={1}
          />
          <circle cx={point.x} cy={point.y} r={2} className="fill-ember-ink" />
        </g>
      ))}
    </svg>
  );
}
