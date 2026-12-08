"use client";

import { geoNaturalEarth1, geoPath } from "d3-geo";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";

import { centroidOf, countryNameOf, SHAPES } from "@/lib/world-map/countries";
import { cn } from "@/lib/utils";

/**
 * Visitors on a world outline, in two modes.
 *
 * Countries: every state is outlined, and only the ones with traffic are
 * filled — a choropleth on top of a normal political map, so a reader keeps
 * the geography they already know instead of guessing what the blank space is.
 * Fill is one hue at varying opacity rather than a multi-step palette: it stays
 * legible in both themes and honest about a long tail (one request is faint,
 * still visible).
 *
 * Cities: dots, because a city is a point and there is no city shape to fill.
 * The radius follows the share of requests on a square-root scale, since a
 * scanner's throughput is not a linear quantity.
 *
 * Both modes zoom: wheel, pinch, double-click and the buttons, with drag to
 * pan. The drawing is one group with a transform, so a zoomed map never
 * re-projects and stays sharp.
 */

const WIDTH = 960;
const HEIGHT = 500;
const MAX_ZOOM = 8;

const SHAPE_BY_ISO = new Map(SHAPES.map(([iso, rings]) => [iso, rings]));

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
  x: number;
  y: number;
}

interface ViewBox {
  k: number;
  x: number;
  y: number;
}

const IDENTITY: ViewBox = { k: 1, x: 0, y: 0 };

export function WorldMap({
  mode = "countries",
  countries,
  cities,
  label,
  note,
  zoomHint,
  resetLabel,
  zoomInLabel,
  zoomOutLabel,
  className,
}: {
  mode?: MapMode;
  countries: MapCountry[];
  cities?: MapCity[];
  /** Accessible name of the graphic. */
  label: string;
  /** Line under the map, e.g. why some places are missing; already translated. */
  note?: string | null;
  /** Hint beside the zoom controls, already translated. */
  zoomHint?: string;
  resetLabel: string;
  zoomInLabel: string;
  zoomOutLabel: string;
  className?: string;
}) {
  const gradientId = useId();
  const svgRef = useRef<SVGSVGElement>(null);
  const [view, setView] = useState<ViewBox>(IDENTITY);
  /** Active pointers, for pinching. */
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinchStart = useRef<{ distance: number; k: number } | null>(null);

  // Every country path, once: the borders are mode-independent.
  const projection = useMemo(
    () =>
      geoNaturalEarth1().fitSize([WIDTH, HEIGHT], { type: "Sphere" } as never),
    [],
  );

  const geometries = useMemo(() => {
    const pathOf = geoPath(projection);
    const byIso = new Map<string, string>();
    for (const [iso, rings] of SHAPES) {
      const d = rings
        .map((ring) =>
          pathOf({ type: "Polygon", coordinates: [ring] } as never),
        )
        .filter((value): value is string => value !== null && value !== "")
        .join(" ");
      if (d !== "") byIso.set(iso, d);
    }
    return byIso;
  }, [projection]);

  const { filled, points, max } = useMemo(() => {
    // Cities: dots at their own coordinates, no fill anywhere.
    if (mode === "cities") {
      const placed: Point[] = [];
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
          x: projected[0],
          y: projected[1],
        });
      }
      placed.sort(
        (a, b) => b.requests - a.requests || a.key.localeCompare(b.key),
      );
      return {
        filled: [] as { iso: string; name: string; requests: number }[],
        points: placed,
        max: Math.max(1, ...placed.map((row) => row.requests)),
      };
    }

    // Countries: fill the ones with traffic. A state the atlas does not carry
    // (a handful of tiny territories) falls back to a dot, so it cannot vanish.
    const withTraffic = countries.filter(
      (row) => row.country !== "" && row.requests > 0,
    );
    const shaded = withTraffic
      .filter((row) => geometries.has(row.country))
      .map((row) => ({
        iso: row.country,
        name: countryNameOf(row.country),
        requests: row.requests,
      }));
    const dotted: Point[] = [];
    for (const row of withTraffic) {
      if (geometries.has(row.country)) continue;
      const centre = centroidOf(row.country);
      const projected = centre ? projection([centre[1], centre[0]]) : null;
      if (!projected) continue;
      dotted.push({
        key: row.country,
        label: countryNameOf(row.country),
        requests: row.requests,
        x: projected[0],
        y: projected[1],
      });
    }
    return {
      filled: shaded,
      points: dotted,
      max: Math.max(1, ...withTraffic.map((row) => row.requests)),
    };
  }, [countries, cities, geometries, mode, projection]);

  /** Pointer position in viewBox units, for zooming about the cursor. */
  const toViewBox = useCallback((clientX: number, clientY: number) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return null;
    return {
      x: ((clientX - rect.left) / rect.width) * WIDTH,
      y: ((clientY - rect.top) / rect.height) * HEIGHT,
      scale: rect.width / WIDTH,
    };
  }, []);

  /** Limits the view so the map always covers the frame: no empty gutters. */
  const clampView = useCallback((next: ViewBox): ViewBox => {
    const k = Math.min(MAX_ZOOM, Math.max(1, next.k));
    const maxX = (k - 1) * WIDTH;
    const maxY = (k - 1) * HEIGHT;
    return {
      k,
      x: Math.min(0, Math.max(-maxX, next.x)),
      y: Math.min(0, Math.max(-maxY, next.y)),
    };
  }, []);

  /** Buttons: zoom about the centre of the current view. */
  const zoomBy = useCallback(
    (factor: number) => {
      setView((current) => {
        const next = Math.min(MAX_ZOOM, Math.max(1, factor * current.k));
        const ratio = next / current.k;
        return clampView({
          k: next,
          x: WIDTH / 2 - (WIDTH / 2 - current.x) * ratio,
          y: HEIGHT / 2 - (HEIGHT / 2 - current.y) * ratio,
        });
      });
    },
    [clampView],
  );

  // Wheel must be a native listener with `passive: false`; React's synthetic
  // wheel handler cannot keep the page from scrolling underneath the map.
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (event: WheelEvent) => {
      const at = toViewBox(event.clientX, event.clientY);
      if (!at) return;
      event.preventDefault();
      const factor = Math.exp(-event.deltaY * 0.0015);
      setView((current) => {
        const next = Math.min(MAX_ZOOM, Math.max(1, current.k * factor));
        const ratio = next / current.k;
        return clampView({
          k: next,
          x: at.x - (at.x - current.x) * ratio,
          y: at.y - (at.y - current.y) * ratio,
        });
      });
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onWheel);
  }, [clampView, toViewBox]);

  const onPointerDown = (event: React.PointerEvent<SVGSVGElement>) => {
    pointers.current.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinchStart.current = {
        distance: Math.hypot(a!.x - b!.x, a!.y - b!.y),
        k: view.k,
      };
    }
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    const previous = pointers.current.get(event.pointerId);
    if (!previous) return;
    pointers.current.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    });
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return;
    const scale = rect.width / WIDTH;

    // Two fingers: zoom about their midpoint.
    if (pointers.current.size === 2 && pinchStart.current) {
      const [a, b] = [...pointers.current.values()];
      const distance = Math.hypot(a!.x - b!.x, a!.y - b!.y);
      if (pinchStart.current.distance > 0) {
        const k =
          (pinchStart.current.k * distance) / pinchStart.current.distance;
        const midX = ((a!.x + b!.x) / 2 - rect.left) / scale;
        const midY = ((a!.y + b!.y) / 2 - rect.top) / scale;
        setView((current) => {
          const next = Math.min(MAX_ZOOM, Math.max(1, k));
          const ratio = next / current.k;
          return clampView({
            k: next,
            x: midX - (midX - current.x) * ratio,
            y: midY - (midY - current.y) * ratio,
          });
        });
      }
      return;
    }

    if (view.k <= 1) return;
    const dx = (event.clientX - previous.x) / scale;
    const dy = (event.clientY - previous.y) / scale;
    setView((current) =>
      clampView({ k: current.k, x: current.x + dx, y: current.y + dy }),
    );
  };

  const onPointerUp = (event: React.PointerEvent<SVGSVGElement>) => {
    pointers.current.delete(event.pointerId);
    if (pointers.current.size < 2) pinchStart.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const onDoubleClick = (event: React.MouseEvent<SVGSVGElement>) => {
    const at = toViewBox(event.clientX, event.clientY);
    if (!at) return;
    const next = Math.min(MAX_ZOOM, view.k * 2);
    const ratio = next / view.k;
    setView(
      clampView({
        k: next,
        x: at.x - (at.x - view.x) * ratio,
        y: at.y - (at.y - view.y) * ratio,
      }),
    );
  };

  /**
   * Fill by rank in a few discrete steps, not by raw share. Traffic here is
   * extremely skewed — one address is ~82% of the window — so a continuous
   * value scale leaves every country at the same invisible wash while a
   * rank-shaped one saturates the map. Steps keep the comparison honest: the
   * reader sees "busiest / busy / some / little" and the countries with a
   * single request stay visibly pale instead of disappearing.
   */
  const rankOpacity = useMemo(() => {
    const ordered = [...filled].sort((a, b) => b.requests - a.requests);
    const byIso = new Map<string, number>();
    const count = ordered.length;
    ordered.forEach((row, index) => {
      const share = count <= 1 ? 0 : index / (count - 1);
      // Four steps, deliberately pale in the middle: a big country that merely
      // has "some" traffic should not tint half the map.
      const step =
        share < 0.08 ? 0.6 : share < 0.25 ? 0.34 : share < 0.55 ? 0.16 : 0.07;
      byIso.set(row.iso, step);
    });
    return byIso;
  }, [filled]);
  const fillOpacity = (iso: string) => rankOpacity.get(iso) ?? 0.12;
  const radius = (requests: number) => 3 + 14 * Math.sqrt(requests / max);
  const zoomed = view.k > 1;

  return (
    <div className={cn("relative flex flex-col gap-2", className)}>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        role="img"
        aria-label={label}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={onDoubleClick}
        className={cn(
          "h-auto w-full touch-none select-none",
          zoomed ? "cursor-grab active:cursor-grabbing" : "cursor-zoom-in",
        )}
      >
        <defs>
          <radialGradient id={gradientId}>
            <stop offset="0%" stopColor="var(--ember)" stopOpacity="0.55" />
            <stop offset="100%" stopColor="var(--ember)" stopOpacity="0.1" />
          </radialGradient>
        </defs>
        <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
          {/*
           * Every border first, unfilled: the map stays readable where there is
           * no traffic, and the filled countries sit on top of the same lines.
           */}
          <g aria-hidden className="fill-stone/60 dark:fill-stone/40">
            {SHAPES.map(([iso, rings]) => (
              <path
                key={iso}
                d={geometries.get(iso)}
                className="stroke-line-control/80"
                strokeWidth={0.4}
                vectorEffect="non-scaling-stroke"
              />
            ))}
          </g>
          <g>
            {filled.map((row) => (
              <path
                key={row.iso}
                d={geometries.get(row.iso)}
                role="img"
                aria-label={`${row.name}: ${row.requests}`}
                className="stroke-ember-ink/50"
                style={{
                  fill: "var(--ember)",
                  fillOpacity: fillOpacity(row.iso),
                }}
                strokeWidth={0.5}
                vectorEffect="non-scaling-stroke"
              >
                <title>{`${row.name}: ${row.requests}`}</title>
              </path>
            ))}
          </g>
          {points.map((point) => (
            <g key={point.key}>
              <title>{`${point.label}: ${point.requests}`}</title>
              <circle
                cx={point.x}
                cy={point.y}
                r={radius(point.requests)}
                fill={`url(#${gradientId})`}
                className="stroke-ember/70"
                strokeWidth={1}
                vectorEffect="non-scaling-stroke"
              />
              <circle
                cx={point.x}
                cy={point.y}
                r={2}
                className="fill-ember-ink"
                vectorEffect="non-scaling-stroke"
              />
            </g>
          ))}
        </g>
      </svg>

      <div className="absolute right-2 bottom-2 flex items-center gap-1 rounded-full bg-card/90 p-1 shadow-soft-sm backdrop-blur-sm">
        <button
          type="button"
          onClick={() => zoomBy(1 / 1.6)}
          disabled={!zoomed}
          aria-label={zoomOutLabel}
          title={zoomOutLabel}
          className="inline-flex size-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-stone/70 hover:text-foreground disabled:opacity-40"
        >
          <span aria-hidden className="text-lg leading-none">
            −
          </span>
        </button>
        <button
          type="button"
          onClick={() => setView(IDENTITY)}
          disabled={!zoomed}
          aria-label={resetLabel}
          title={resetLabel}
          className="inline-flex size-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-stone/70 hover:text-foreground disabled:opacity-40"
        >
          <span aria-hidden className="text-[11px] leading-none font-medium">
            {Math.round(view.k * 10) / 10}×
          </span>
        </button>
        <button
          type="button"
          onClick={() => zoomBy(1.6)}
          disabled={view.k >= MAX_ZOOM}
          aria-label={zoomInLabel}
          title={zoomInLabel}
          className="inline-flex size-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-stone/70 hover:text-foreground disabled:opacity-40"
        >
          <span aria-hidden className="text-lg leading-none">
            +
          </span>
        </button>
      </div>

      {note ? <p className="text-xs text-muted-foreground">{note}</p> : null}
      {zoomHint && !zoomed ? (
        <p className="text-xs text-muted-foreground">{zoomHint}</p>
      ) : null}
    </div>
  );
}
