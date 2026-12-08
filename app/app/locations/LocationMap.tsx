"use client";

import { useEffect, useRef } from "react";
import * as maplibregl from "maplibre-gl";
import type {
  ExpressionSpecification,
  FilterSpecification,
  GeoJSONSource,
  LayerSpecification,
  Map as MapLibreMap,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";

// maplibre-gl 6 looks for its worker next to its own module, which the Next
// bundle does not emit. scripts/copy-maplibre-worker.mjs copies the worker
// (and the shared module it imports) into public/maplibre/<version>/ at build
// time; without this the worker 404s and the map shows no tiles or pins.
maplibregl.setWorkerUrl(`/maplibre/${maplibregl.getVersion()}/maplibre-gl-worker.mjs`);

export interface LocationMapPoint {
  id: string;
  title: string;
  lat: number;
  lng: number;
  type: string;
  price: string;
  cityState: string;
}

// Dark basemap with no vendor API key. OpenFreeMap's hosted "dark" style is
// free for commercial use, needs no key or account, and is covered by the
// workspace CSP (connect-src and img-src allow https:). CARTO's public tiles,
// used before, began returning an "API KEY REQUIRED" watermark tile instead of
// the map. The style carries its own glyphs, so label fonts below must exist
// in OpenFreeMap's font set ("Noto Sans ...").
const BASEMAP_STYLE_URL = "https://tiles.openfreemap.org/styles/dark";

// MapLibre expression arrays don't narrow from literals; assert to the spec type.
const expr = (e: unknown) => e as ExpressionSpecification;
const filterExpr = (e: unknown) => e as FilterSpecification;

const CLUSTER_LAYERS: LayerSpecification[] = [
  {
    id: "clusters",
    type: "circle",
    source: "listings",
    filter: filterExpr(["has", "point_count"]),
    paint: {
      "circle-color": expr([
        "step",
        ["get", "point_count"],
        "#b45309",
        25,
        "#d97706",
        100,
        "#f59e0b",
      ]),
      "circle-radius": expr([
        "step",
        ["get", "point_count"],
        15,
        25,
        21,
        100,
        29,
      ]),
      "circle-opacity": 0.85,
      "circle-stroke-width": 1.5,
      "circle-stroke-color": "#0A0A0A",
    },
  },
  {
    id: "cluster-count",
    type: "symbol",
    source: "listings",
    filter: filterExpr(["has", "point_count"]),
    layout: {
      "text-field": expr(["get", "point_count_abbreviated"]),
      "text-font": ["Noto Sans Bold"],
      "text-size": 12,
    },
    paint: { "text-color": "#0A0A0A" },
  },
  {
    id: "unclustered",
    type: "circle",
    source: "listings",
    filter: filterExpr(["!", ["has", "point_count"]]),
    paint: {
      "circle-color": "#f59e0b",
      "circle-radius": 6,
      "circle-stroke-width": 1.5,
      "circle-stroke-color": "#0A0A0A",
    },
  },
];

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function toFeatureCollection(points: LocationMapPoint[]) {
  return {
    type: "FeatureCollection" as const,
    features: points.map((point) => ({
      type: "Feature" as const,
      geometry: { type: "Point" as const, coordinates: [point.lng, point.lat] },
      properties: {
        id: point.id,
        title: point.title,
        type: point.type,
        price: point.price,
        cityState: point.cityState,
      },
    })),
  };
}

function popupHtml(props: Record<string, string>): string {
  const detail = [props.type, props.cityState].filter(Boolean).map(escapeHtml).join(" · ");
  return `
    <div style="font-family: Inter, sans-serif; min-width: 180px; max-width: 240px;">
      <div style="font-weight: 600; font-size: 13px; color: #fff; line-height: 1.3;">${escapeHtml(props.title ?? "Location")}</div>
      ${detail ? `<div style="font-size: 10px; color: #999; margin-top: 3px; text-transform: uppercase; letter-spacing: 0.06em;">${detail}</div>` : ""}
      ${props.price ? `<div style="font-size: 12px; color: #E0E0E0; margin-top: 5px;">${escapeHtml(props.price)}</div>` : ""}
      <a href="/app/locations/${encodeURIComponent(props.id ?? "")}" style="display: inline-block; margin-top: 9px; font-size: 10px; color: #f59e0b; text-decoration: none; text-transform: uppercase; letter-spacing: 0.08em;">Open listing →</a>
    </div>
  `;
}

export default function LocationMap({ points }: { points: LocationMapPoint[] }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const readyRef = useRef(false);
  const pointsRef = useRef(points);

  // Keep a ref of the latest points for the async map "load" handler, which is
  // registered once and would otherwise close over the initial value.
  useEffect(() => {
    pointsRef.current = points;
  }, [points]);

  // Apply a point set to the map source and frame it.
  const sync = (map: MapLibreMap, current: LocationMapPoint[]) => {
    const source = map.getSource("listings") as GeoJSONSource | undefined;
    if (!source) return;
    source.setData(toFeatureCollection(current));
    if (current.length === 0) return;
    const bounds = new maplibregl.LngLatBounds();
    for (const point of current) bounds.extend([point.lng, point.lat]);
    map.fitBounds(bounds, { padding: 64, maxZoom: 12, duration: 500 });
  };

  // Initialize the map once.
  useEffect(() => {
    if (!containerRef.current) return;
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: BASEMAP_STYLE_URL,
      center: [0, 0], // Neutral until tenant listings frame the actual market
      zoom: 1,
      attributionControl: { compact: true },
    });
    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");

    map.on("load", () => {
      map.addSource("listings", {
        type: "geojson",
        data: toFeatureCollection(pointsRef.current),
        cluster: true,
        clusterRadius: 50,
        clusterMaxZoom: 12,
      });
      for (const layer of CLUSTER_LAYERS) map.addLayer(layer);

      map.on("click", "clusters", async (event) => {
        const feature = event.features?.[0];
        if (!feature) return;
        const clusterId = feature.properties?.cluster_id;
        if (clusterId == null) return;
        const source = map.getSource("listings") as GeoJSONSource;
        const zoom = await source.getClusterExpansionZoom(clusterId);
        const geometry = feature.geometry;
        if (geometry.type !== "Point") return;
        map.easeTo({ center: geometry.coordinates as [number, number], zoom });
      });

      map.on("click", "unclustered", (event) => {
        const feature = event.features?.[0];
        if (!feature || feature.geometry.type !== "Point") return;
        const coordinates = feature.geometry.coordinates.slice() as [number, number];
        new maplibregl.Popup({ closeButton: true, offset: 12, maxWidth: "260px" })
          .setLngLat(coordinates)
          .setHTML(popupHtml((feature.properties ?? {}) as Record<string, string>))
          .addTo(map);
      });

      for (const layerId of ["clusters", "unclustered"]) {
        map.on("mouseenter", layerId, () => {
          map.getCanvas().style.cursor = "pointer";
        });
        map.on("mouseleave", layerId, () => {
          map.getCanvas().style.cursor = "";
        });
      }

      readyRef.current = true;
      sync(map, pointsRef.current);
    });

    return () => {
      readyRef.current = false;
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Re-sync when the filtered point set changes.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !readyRef.current) return;
    sync(map, points);
  }, [points]);

  return (
    <div className="relative h-[70vh] min-h-[520px] w-full overflow-hidden rounded-sm border border-card-border/60 bg-card">
      {/* Explicit h-full, NOT absolute inset-0: maplibre-gl.css sets
          .maplibregl-map { position: relative }, which overrides Tailwind's
          `absolute` (same specificity, later in the cascade) and collapses an
          inset-0 map container to 0 height. Sizing via height:100% is immune. */}
      <div ref={containerRef} className="h-full w-full" />
      {points.length === 0 && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-black/60 p-6 text-center">
          <p className="max-w-sm text-sm leading-relaxed text-muted">
            No geocoded locations match this scout shape. Adjust the filters, or these matches may not have coordinates yet.
          </p>
        </div>
      )}
    </div>
  );
}
