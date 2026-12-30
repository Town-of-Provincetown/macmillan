import {
  M_TO_FT,
  lonLatToTownXZ,
  statePlaneToTown,
  toNavd88,
} from "./coords";

export type GeoJsonCrsKind = "EPSG:4326" | "EPSG:2249" | "TOWN_LOCAL";

export type NormalizedCoord = {
  x: number;
  z: number;
  zElevMeters: number | null;
  crs: GeoJsonCrsKind;
};

export type GeoJsonFeatureLike = {
  type?: string;
  id?: string | number;
  properties?: Record<string, unknown> | null;
  geometry?: { type?: string; coordinates?: unknown } | null;
};

export type GeoJsonCollectionLike = {
  type?: string;
  crs?: { properties?: { name?: string } };
  features?: GeoJsonFeatureLike[];
  geometry?: { type?: string; coordinates?: unknown } | null;
  properties?: Record<string, unknown> | null;
  coordinates?: unknown;
};

function parseOptionalFinite(val: unknown): number | null {
  if (val === undefined || val === null || typeof val === "boolean") return null;
  if (typeof val === "string" && val.trim() === "") return null;
  const num = Number(val);
  return Number.isFinite(num) ? num : null;
}

/** Inspect optional legacy GeoJSON `crs.properties.name` header to force EPSG:4326 or EPSG:2249. */
export function detectCollectionCrs(parsed: GeoJsonCollectionLike): "4326" | "2249" | undefined {
  const crsName = String(parsed?.crs?.properties?.name ?? "").toUpperCase();
  if (!crsName) return undefined;
  if (crsName.includes("2249")) return "2249";
  if (
    crsName.includes("4326") ||
    crsName.includes("CRS84") ||
    crsName.includes("WGS84") ||
    crsName.includes("WGS 84")
  ) {
    return "4326";
  }
  return undefined;
}

/**
 * Normalize a GeoJSON coordinate `[x, y, z?]` from EPSG:4326, EPSG:2249 ftUS, or Town Local ft
 * into Town Canonical World `[x, z]` ft plus optional 3D Z elevation in meters.
 */
export function detectAndConvertGeoJsonCoord(
  coord: number[],
  forceCrs?: "4326" | "2249"
): NormalizedCoord {
  const xRaw = Number(coord[0]);
  const yRaw = Number(coord[1]);
  const zElevMeters = coord.length >= 3 ? parseOptionalFinite(coord[2]) : null;

  if (
    forceCrs === "4326" ||
    (!forceCrs && Math.abs(xRaw) <= 180 && Math.abs(yRaw) <= 90 && xRaw < 0 && yRaw > 0)
  ) {
    const [x, z] = lonLatToTownXZ(xRaw, yRaw);
    return { x, z, zElevMeters, crs: "EPSG:4326" };
  }

  if (forceCrs === "2249" || (!forceCrs && xRaw > 500000 && yRaw > 1500000)) {
    const [x, z] = statePlaneToTown(xRaw, yRaw);
    return { x, z, zElevMeters, crs: "EPSG:2249" };
  }

  return { x: xRaw, z: yRaw, zElevMeters, crs: "TOWN_LOCAL" };
}

/**
 * Parse a GeoJSON FeatureCollection, Feature, or bare Geometry string into normalized feature entries
 * along with any collection-level CRS hint.
 */
export function parseGeoJsonFeatures(text: string): {
  features: GeoJsonFeatureLike[];
  forceCrs?: "4326" | "2249";
} {
  const parsed = JSON.parse(text) as GeoJsonCollectionLike | null;
  if (!parsed || typeof parsed !== "object") {
    return { features: [], forceCrs: undefined };
  }

  const forceCrs = detectCollectionCrs(parsed);
  let features: GeoJsonFeatureLike[];

  if (parsed.type === "FeatureCollection" && Array.isArray(parsed.features)) {
    features = parsed.features.filter(
      (f): f is GeoJsonFeatureLike => Boolean(f && typeof f === "object")
    );
  } else if (parsed.type === "Feature") {
    const maybeId = (parsed as { id?: unknown }).id;
    const feat: GeoJsonFeatureLike = {
      type: "Feature",
      properties: parsed.properties ?? {},
      geometry: parsed.geometry ?? null,
    };
    if (typeof maybeId === "string" || typeof maybeId === "number") {
      feat.id = maybeId;
    }
    features = [feat];
  } else if (parsed.type && parsed.coordinates !== undefined) {
    features = [
      {
        type: "Feature",
        properties: {},
        geometry: { type: parsed.type, coordinates: parsed.coordinates },
      },
    ];
  } else {
    features = [];
  }

  return { features, forceCrs };
}

/**
 * Resolve canonical ft NAVD88 elevation from feature properties or GeoJSON Z coordinate.
 * Priority: elev_navd88_ft -> elev_mlw_ft -> elev_mllw_ft -> invert_ft -> zElevMeters * M_TO_FT -> fallbackNavd88Ft.
 */
export function resolveFeatureElevationNavd88(
  props: Record<string, unknown>,
  zElevMeters: number | null,
  fallbackNavd88Ft: number
): number {
  const elevNavd88 = parseOptionalFinite(props.elev_navd88_ft);
  if (elevNavd88 !== null) return elevNavd88;

  const elevMlw = parseOptionalFinite(props.elev_mlw_ft);
  if (elevMlw !== null) return toNavd88(elevMlw, "MLW");

  const elevMllw = parseOptionalFinite(props.elev_mllw_ft);
  if (elevMllw !== null) return toNavd88(elevMllw, "MLLW");

  const invertFt = parseOptionalFinite(props.invert_ft);
  if (invertFt !== null) return invertFt;

  if (zElevMeters !== null && Number.isFinite(zElevMeters)) {
    return zElevMeters * M_TO_FT;
  }

  return fallbackNavd88Ft;
}
