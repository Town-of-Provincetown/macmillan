export type ApproachTier = "town" | "waterfront" | "pier";

export interface ApproachTownBounds {
  xMin: number;
  xMax: number;
  zMin: number;
  zMax: number;
}

export type LonLatCoord = [number, number];

export type ApproachCornersLonLat = [
  LonLatCoord, // NW [west, north]
  LonLatCoord, // NE [east, north]
  LonLatCoord, // SE [east, south]
  LonLatCoord, // SW [west, south]
];

export interface ApproachTileEntry {
  id: string;
  tier: ApproachTier;
  file: string;
  width: number;
  height: number;
  townBounds: ApproachTownBounds;
  cornersLonLat: ApproachCornersLonLat;
  /** [top, right, bottom, left] — true only on outer tier perimeter edges. */
  featherEdges: [boolean, boolean, boolean, boolean];
  minZoom: number;
  fadeStartZoom: number;
  fadeEndZoom: number;
  maxZoom: number;
  bytes: number;
  decodedBytes: number;
}

export interface ApproachManifest {
  version: string;
  generatedAt: string;
  crs: string;
  waterLevelNAVD88: number;
  attribution: string;
  levels: ApproachTileEntry[];
}

export type LonLatBoundsInput =
  | [number, number, number, number]
  | { west: number; south: number; east: number; north: number };

const TIER_ORDER: Record<ApproachTier, number> = {
  town: 0,
  waterfront: 1,
  pier: 2,
};

export function normalizeLonLatBounds(
  bounds: LonLatBoundsInput
): [number, number, number, number] {
  if (Array.isArray(bounds)) return bounds;
  return [bounds.west, bounds.south, bounds.east, bounds.north];
}

export function boundsLonLatFromCorners(
  corners: ApproachCornersLonLat
): [number, number, number, number] {
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  for (const [lon, lat] of corners) {
    if (lon < west) west = lon;
    if (lon > east) east = lon;
    if (lat < south) south = lat;
    if (lat > north) north = lat;
  }
  return [west, south, east, north];
}

export function lonLatBoundsIntersect(
  a: [number, number, number, number],
  b: [number, number, number, number]
): boolean {
  return a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
}

export async function loadApproachManifest(
  baseDataUrl: string,
  signal?: AbortSignal
): Promise<ApproachManifest> {
  const root = baseDataUrl.endsWith("/") ? baseDataUrl : `${baseDataUrl}/`;
  const res = await fetch(`${root}earth/approach/manifest.json`, { signal });
  if (!res.ok) {
    throw new Error(`Failed to fetch approach manifest (${res.status})`);
  }
  const manifest = (await res.json()) as ApproachManifest;
  if (!manifest || !Array.isArray(manifest.levels)) {
    throw new Error("Invalid approach imagery manifest");
  }
  return manifest;
}

export function selectApproachTiles(
  manifest: ApproachManifest,
  zoom: number,
  boundsLonLat: LonLatBoundsInput,
  options?: { includeAdjacent?: boolean; zoomMargin?: number }
): ApproachTileEntry[] {
  const viewBounds = normalizeLonLatBounds(boundsLonLat);
  const margin = options?.zoomMargin ?? 0;
  const includeAdjacent = options?.includeAdjacent ?? false;

  const activeTiers = new Set<ApproachTier>();
  const intersecting = manifest.levels.filter((tile) =>
    lonLatBoundsIntersect(viewBounds, boundsLonLatFromCorners(tile.cornersLonLat))
  );

  for (const tile of intersecting) {
    if (zoom >= tile.minZoom - margin && zoom <= tile.maxZoom + margin) {
      activeTiers.add(tile.tier);
    }
  }

  if (includeAdjacent) {
    if (activeTiers.has("town")) activeTiers.add("waterfront");
    if (activeTiers.has("waterfront")) {
      activeTiers.add("town");
      activeTiers.add("pier");
    }
    if (activeTiers.has("pier")) activeTiers.add("waterfront");
  }

  return intersecting
    .filter((tile) => {
      const inRange =
        zoom >= tile.minZoom - margin && zoom <= tile.maxZoom + margin;
      if (inRange) return true;
      if (includeAdjacent && activeTiers.has(tile.tier)) {
        return zoom >= tile.minZoom - 1.5 && zoom <= tile.maxZoom + 1.5;
      }
      return false;
    })
    .sort((a, b) => {
      const tierDiff = TIER_ORDER[a.tier] - TIER_ORDER[b.tier];
      if (tierDiff !== 0) return tierDiff;
      return a.id.localeCompare(b.id);
    });
}

export function computeApproachTileOpacity(
  tile: ApproachTileEntry,
  zoom: number
): number {
  if (zoom < tile.minZoom || zoom > tile.maxZoom) return 0;
  if (zoom <= tile.fadeStartZoom) return 0;
  if (zoom >= tile.fadeEndZoom) return 1;
  const span = Math.max(1e-6, tile.fadeEndZoom - tile.fadeStartZoom);
  return Math.max(0, Math.min(1, (zoom - tile.fadeStartZoom) / span));
}
