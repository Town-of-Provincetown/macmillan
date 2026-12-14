import type { Map as Globe, StyleSpecification } from "maplibre-gl";
import approachImagery from "./approachImagery.json";
import {
  resolveCatalogPath,
  resolveServiceUrl,
} from "../core/catalog";
import { lonLatToTownXZ, townXZToLonLat } from "../core/coords";
import { normalizeGroundRadiusFt } from "../core/scene";
import { getWorldBenchmark } from "../core/worldBenchmark";
import {
  boundsLonLatFromCorners,
  loadApproachManifest,
  lonLatBoundsIntersect,
  selectApproachTiles,
  type ApproachManifest,
  type ApproachTileEntry,
} from "./approachLoader";
import "maplibre-gl/dist/maplibre-gl.css";
import "./world.css";

export type LocalView = { x: number; z: number; radius: number };
export type Destination = {
  view: LocalView | "pier";
  approachPier: boolean;
  reveal?: () => void;
};

export interface SharedGeoPose {
  lng: number;
  lat: number;
  groundRadiusFt: number;
  bearingDeg: number;
}

export interface WorldMountCallbacks {
  onApproachTown: () => void;
  onPoseChange?: (
    pose: SharedGeoPose,
    meta: { fromFlight: boolean; activePointers: number }
  ) => void;
  onGlobeFrame?: () => void;
  onPierShortcut?: (reducedMotion: boolean) => void;
  onFlightCancel?: () => void;
  onFallbackTo2D?: () => void;
}

export interface WorldController {
  element: HTMLElement;
  isReady: () => boolean;
  isMoving: () => boolean;
  isFlying: () => boolean;
  getPose: () => SharedGeoPose | null;
  getActivePointerCount: () => number;
  projectLngLat: (lngLat: [number, number]) => { x: number; y: number } | null;
  syncFromLocal: (pose: SharedGeoPose) => void;
  setBlendState: (opts: {
    alpha: number;
    owner: "globe" | "local";
    hidden: boolean;
  }) => void;
  stopFlight: () => void;
  flyHome: (immediate?: boolean) => void;
  resize?: () => void;
  getEstimatedTextureBytes?: () => number;
  destroy: () => void;
}

export const PIER_CENTER_XZ = { x: 325, z: 240 };
export const PIER_LON_LAT: [number, number] = townXZToLonLat(
  PIER_CENTER_XZ.x,
  PIER_CENTER_XZ.z
);
export const PIER_ARRIVAL_RADIUS_FT = 1300;
const INTRO_HOLD_MS = 1200;
const INTRO_FLIGHT_MS = 7500;

const HOME_CENTER: [number, number] = [-58, 32];
const BASE_DATA_URL = new URL(
  resolveCatalogPath("imagery.aerial", import.meta.env.BASE_URL, "data/earth/").replace(/earth\/?$/, ""),
  document.baseURI
).href;
const NASA_TILES = resolveServiceUrl(
  "imagery.satellite",
  "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_ShadedRelief_Bathymetry/default/GoogleMapsCompatible_Level8"
);
const SENTINEL_TILES =
  "https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g";
const MAX_APPROACH_CONCURRENT = 2;

// Exact NAD83 / MA Mainland (EPSG:2249) Lambert Conformal Conic meridian convergence
const LCC_DEG = Math.PI / 180;
const LCC_F = 1 / 298.257222101;
const LCC_E = Math.sqrt(2 * LCC_F - LCC_F * LCC_F);
const lccM = (phi: number) =>
  Math.cos(phi) / Math.sqrt(1 - LCC_E * LCC_E * Math.sin(phi) ** 2);
const lccT = (phi: number) =>
  Math.tan(Math.PI / 4 - phi / 2) /
  Math.pow((1 - LCC_E * Math.sin(phi)) / (1 + LCC_E * Math.sin(phi)), LCC_E / 2);
const LCC_PHI1 = (41 + 43 / 60) * LCC_DEG;
const LCC_PHI2 = (42 + 41 / 60) * LCC_DEG;
const LCC_N =
  (Math.log(lccM(LCC_PHI1)) - Math.log(lccM(LCC_PHI2))) /
  (Math.log(lccT(LCC_PHI1)) - Math.log(lccT(LCC_PHI2)));

export function gridConvergenceRad(lngDeg: number): number {
  return LCC_N * (lngDeg - -71.5) * LCC_DEG;
}

// Match the vertical field of view of the north-up town camera (46 deg) to Web Mercator.
export function radiusAtZero(lat: number): number {
  const feetPerPixel =
    (40075016.69 * Math.cos((lat * Math.PI) / 180)) / (512 * 0.3048);
  return (innerHeight * feetPerPixel) / (2 * Math.tan((23 * Math.PI) / 180));
}

export function inProvincetownHandoffBounds(lng: number, lat: number): boolean {
  if (
    Math.abs(lng - PIER_LON_LAT[0]) > 0.12 ||
    Math.abs(lat - PIER_LON_LAT[1]) > 0.07
  ) {
    return false;
  }
  const [x, z] = lonLatToTownXZ(lng, lat);
  return x >= -19500 && x <= 11500 && z >= -13500 && z <= 9500;
}

function homeZoom(): number {
  const diameter = Math.min(innerWidth * 0.89, innerHeight * 0.86);
  const radius = diameter / 2;
  const perspective = 1.5 * innerHeight;
  const globeRadius =
    radius * (Math.hypot(1, radius / perspective) + radius / perspective);
  return Math.log2((globeRadius * 2 * Math.PI) / 512);
}

function homeCamera() {
  return {
    center: HOME_CENTER,
    zoom: homeZoom() + Math.log2(Math.cos((HOME_CENTER[1] * Math.PI) / 180)),
    bearing: 0,
  };
}

function buildGlobeStyle(): StyleSpecification {
  return {
    version: 8,
    projection: { type: "globe" },
    sky: {
      "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 0, 0.65, 4, 0.3, 6, 0],
    },
    sources: {
      earth: {
        type: "raster",
        tiles: [BASE_DATA_URL + "earth/{z}-{x}-{y}.jpg"],
        tileSize: 256,
        maxzoom: 2,
      },
      relief: {
        type: "raster",
        tiles: [NASA_TILES + "/{z}/{y}/{x}.jpeg"],
        tileSize: 256,
        minzoom: 3,
        maxzoom: 8,
      },
      imagery: {
        type: "raster",
        tiles: [SENTINEL_TILES + "/{z}/{y}/{x}.jpg"],
        tileSize: 256,
        minzoom: 7,
        maxzoom: 13,
      },
    },
    layers: [
      { id: "earth", type: "raster", source: "earth" },
      { id: "relief", type: "raster", source: "relief", minzoom: 2 },
      {
        id: "imagery",
        type: "raster",
        source: "imagery",
        minzoom: 6,
        paint: {
          "raster-opacity": ["interpolate", ["linear"], ["zoom"], 6, 0, 7.5, 1],
        },
      },
    ],
  };
}

function addFeatheredRegionMosaic(
  map: Globe,
  id: string,
  ctx: CanvasRenderingContext2D,
  coordinates: [[number, number], [number, number], [number, number], [number, number]],
  zoom: number,
  before?: string
): void {
  const { canvas } = ctx;
  const r = canvas.width / 2;
  const mask = ctx.createRadialGradient(r, r, r * 0.45, r, r, r * 0.98);
  mask.addColorStop(0, "black");
  mask.addColorStop(1, "transparent");
  ctx.globalCompositeOperation = "destination-in";
  ctx.fillStyle = mask;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  map.addSource(id, { type: "canvas", canvas, animate: false, coordinates });
  getWorldBenchmark()?.registerExternalTexture(
    `globe:${id}`,
    canvas.width,
    canvas.height
  );
  map.addLayer(
    {
      id,
      type: "raster",
      source: id,
      paint: {
        "raster-opacity": [
          "interpolate",
          ["linear"],
          ["zoom"],
          zoom,
          0,
          zoom + 1.5,
          1,
        ],
      },
    },
    before
  );
}

async function addRegions(
  map: Globe,
  signal: AbortSignal,
  onBytes?: (deltaBytes: number) => void
): Promise<void> {
  for (const {
    id,
    bounds: [west, south, east, north],
    zoom,
  } of approachImagery) {
    if (signal.aborted) return;
    const photo = new Image();
    const onAbort = () => {
      photo.src = "";
    };
    signal.addEventListener("abort", onAbort, { once: true });
    photo.src = BASE_DATA_URL + "earth/" + id + ".jpg";
    try {
      await photo.decode();
    } finally {
      signal.removeEventListener("abort", onAbort);
    }
    if (signal.aborted) return;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = photo.naturalWidth;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(photo, 0, 0);
    addFeatheredRegionMosaic(
      map,
      id,
      ctx,
      [
        [west, north],
        [east, north],
        [east, south],
        [west, south],
      ],
      zoom,
      "imagery"
    );
    onBytes?.(canvas.width * canvas.height * 4);
  }
}

function createWorldDom(): HTMLDivElement {
  const root = document.createElement("div");
  root.id = "world-map";
  root.setAttribute("role", "region");
  root.setAttribute("aria-label", "Earth");
  root.innerHTML = `
    <div id="planet"></div>
    <button id="town-light" class="town-label" tabindex="-1" aria-hidden="true" style="visibility:hidden"><span>Provincetown</span></button>
    <div class="earth-actions">
      <button id="earth-home" title="Whole Earth" aria-label="Whole Earth">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
          <circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>
        </svg>
      </button>
      <button id="earth-in" aria-label="Zoom in">+</button>
      <button id="earth-out" aria-label="Zoom out">−</button>
    </div>
    <button id="earth-pier" title="Open MacMillan Pier"><i></i>MacMillan Pier</button>
    <div id="earth-credit">
      <a href="https://earthdata.nasa.gov/" target="_blank" rel="noopener">NASA Blue Marble</a> ·
      <a href="https://cloudless.eox.at/" target="_blank" rel="noopener">EOxCloudless</a> by
      <a href="https://eox.at/" target="_blank" rel="noopener">EOX IT Services GmbH</a>
      (modified Copernicus Sentinel data 2016 &amp; 2017) ·
      <a href="https://maps.eox.at/" target="_blank" rel="noopener">EOX::Maps</a> · MassGIS
    </div>
    <div id="earth-status" role="status">Loading Earth…</div>`;
  document.body.append(root);
  return root;
}

const TIER_RANK: Record<ApproachTileEntry["tier"], number> = {
  town: 0,
  waterfront: 1,
  pier: 2,
};

function createApproachLayerManager(
  getGlobe: () => Globe | undefined,
  signal: AbortSignal,
  onUnavailable: () => void
) {
  let manifest: ApproachManifest | null = null;
  let manifestPromise: Promise<ApproachManifest | null> | null = null;
  let manifestFailed = false;
  const loaded = new Map<string, { tile: ApproachTileEntry; objectUrl: string }>();
  const inflight = new Map<string, AbortController>();
  const queued = new Map<string, ApproachTileEntry>();
  let activeCount = 0;
  let lastZoom = 0;
  let lastCenter: [number, number] = [...PIER_LON_LAT];

  function tilePriorityScore(tile: ApproachTileEntry): number {
    const visibleInZoom = lastZoom >= tile.minZoom && lastZoom <= tile.maxZoom;
    const zoomDist = visibleInZoom
      ? 0
      : lastZoom < tile.minZoom
      ? tile.minZoom - lastZoom
      : lastZoom - tile.maxZoom;
    const [w, s, e, n] = boundsLonLatFromCorners(tile.cornersLonLat);
    const cx = 0.5 * (w + e);
    const cy = 0.5 * (s + n);
    const centerDist = Math.hypot(cx - lastCenter[0], cy - lastCenter[1]);
    return (visibleInZoom ? 0 : 1000) + zoomDist * 100 + centerDist * 10 + TIER_RANK[tile.tier];
  }

  function popHighestPriorityQueued(): ApproachTileEntry | undefined {
    let best: ApproachTileEntry | undefined;
    let bestScore = Infinity;
    for (const tile of queued.values()) {
      const score = tilePriorityScore(tile);
      if (score < bestScore) {
        bestScore = score;
        best = tile;
      }
    }
    if (best) queued.delete(best.id);
    return best;
  }

  function hasGlobeStyle(globe: Globe | undefined): globe is Globe {
    try {
      return Boolean(globe?.getStyle());
    } catch {
      return false;
    }
  }

  function findBeforeLayerId(tier: ApproachTileEntry["tier"]): string | undefined {
    const globe = getGlobe();
    if (!hasGlobeStyle(globe)) return undefined;
    const rank = TIER_RANK[tier];
    let styleLayers: ReturnType<Globe["getStyle"]>["layers"] | undefined;
    try {
      styleLayers = globe.getStyle()?.layers;
    } catch {
      styleLayers = undefined;
    }
    if (styleLayers) {
      for (const layer of styleLayers) {
        if (!layer.id.startsWith("approach:")) continue;
        const tileId = layer.id.slice("approach:".length);
        const entry = loaded.get(tileId);
        if (entry && TIER_RANK[entry.tile.tier] > rank) {
          return layer.id;
        }
      }
    }
    let bestId: string | undefined;
    let bestRank = Infinity;
    for (const entry of loaded.values()) {
      const r = TIER_RANK[entry.tile.tier];
      if (r > rank && r < bestRank) {
        const layerId = `approach:${entry.tile.id}`;
        try {
          if (globe.getLayer(layerId)) {
            bestRank = r;
            bestId = layerId;
          }
        } catch {
          // Style may have been torn down (e.g., webglcontextlost).
        }
      }
    }
    return bestId;
  }

  function addTileToGlobe(tile: ApproachTileEntry, objectUrl: string): void {
    const globe = getGlobe();
    if (!hasGlobeStyle(globe) || signal.aborted) {
      URL.revokeObjectURL(objectUrl);
      return;
    }
    const id = `approach:${tile.id}`;
    try {
      if (globe.getSource(id)) {
        URL.revokeObjectURL(objectUrl);
        return;
      }
      globe.addSource(id, {
        type: "image",
        url: objectUrl,
        coordinates: tile.cornersLonLat,
      });
      const beforeId = findBeforeLayerId(tile.tier);
      globe.addLayer(
        {
          id,
          type: "raster",
          source: id,
          minzoom: Math.max(0, tile.minZoom - 0.5),
          paint: {
            "raster-opacity": [
              "interpolate",
              ["linear"],
              ["zoom"],
              tile.fadeStartZoom,
              0,
              tile.fadeEndZoom,
              1,
            ],
            "raster-fade-duration": 0,
          },
        },
        beforeId
      );
    } catch {
      try {
        if (hasGlobeStyle(globe)) {
          if (globe.getLayer(id)) globe.removeLayer(id);
          if (globe.getSource(id)) globe.removeSource(id);
        }
      } catch {
        // Ignore cleanup errors when MapLibre's style is torn down.
      }
      URL.revokeObjectURL(objectUrl);
      return;
    }
    loaded.set(tile.id, { tile, objectUrl });
    getWorldBenchmark()?.registerExternalTexture(
      `globe:${id}`,
      tile.width,
      tile.height
    );
  }

  function pumpQueue(): void {
    if (signal.aborted) return;
    while (activeCount < MAX_APPROACH_CONCURRENT && queued.size > 0) {
      const next = popHighestPriorityQueued();
      if (!next) break;
      if (loaded.has(next.id) || inflight.has(next.id)) continue;

      const tileAc = new AbortController();
      const onOuterAbort = () => tileAc.abort();
      signal.addEventListener("abort", onOuterAbort, { once: true });
      inflight.set(next.id, tileAc);
      activeCount++;

      fetch(BASE_DATA_URL + next.file, { signal: tileAc.signal })
        .then(async (res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const blob = await res.blob();
          if (tileAc.signal.aborted || signal.aborted) return;
          const objectUrl = URL.createObjectURL(blob);
          addTileToGlobe(next, objectUrl);
        })
        .catch(() => {
          // Aborted or unavailable tile; keep globe usable.
        })
        .finally(() => {
          signal.removeEventListener("abort", onOuterAbort);
          if (inflight.get(next.id) === tileAc) {
            inflight.delete(next.id);
          }
          activeCount--;
          pumpQueue();
        });
    }
  }

  function ensureManifest(): void {
    if (manifest || manifestPromise || manifestFailed || signal.aborted) return;
    manifestPromise = loadApproachManifest(BASE_DATA_URL, signal)
      .then((m) => {
        manifest = m;
        sync();
        return m;
      })
      .catch(() => {
        manifestPromise = null;
        if (!signal.aborted) {
          manifestFailed = true;
          onUnavailable();
        }
        return null;
      });
  }

  function resetManifestRetry(): void {
    manifestFailed = false;
  }

  function sync(): void {
    const globe = getGlobe();
    if (!hasGlobeStyle(globe) || !manifest || signal.aborted) return;
    const zoom = globe.getZoom();
    const center = globe.getCenter();
    lastZoom = zoom;
    lastCenter = [center.lng, center.lat];
    const bounds = globe.getBounds();
    const west = bounds.getWest();
    const south = bounds.getSouth();
    const east = bounds.getEast();
    const north = bounds.getNorth();
    const viewBounds: [number, number, number, number] = [west, south, east, north];
    const padLng = Math.max(0.03, (east - west) * 0.6);
    const padLat = Math.max(0.02, (north - south) * 0.6);
    const paddedBounds: [number, number, number, number] = [
      west - padLng,
      south - padLat,
      east + padLng,
      north + padLat,
    ];

    const selected = selectApproachTiles(manifest, zoom, viewBounds, {
      includeAdjacent: true,
      zoomMargin: 1.5,
    });
    const wantedIds = new Set(selected.map((t) => t.id));

    for (const [id, ac] of inflight.entries()) {
      if (!wantedIds.has(id)) {
        ac.abort();
      }
    }
    for (const id of queued.keys()) {
      if (!wantedIds.has(id)) queued.delete(id);
    }

    // Prune out-of-range or off-screen approach layers beyond hysteresis margin
    for (const [id, entry] of loaded.entries()) {
      const outOfZoom = zoom < entry.tile.minZoom - 2.5 || zoom > entry.tile.maxZoom + 2.5;
      const offScreen =
        !wantedIds.has(id) &&
        !lonLatBoundsIntersect(paddedBounds, boundsLonLatFromCorners(entry.tile.cornersLonLat));
      if (outOfZoom || offScreen) {
        const layerId = `approach:${id}`;
        if (hasGlobeStyle(globe)) {
          try {
            if (globe.getLayer(layerId)) globe.removeLayer(layerId);
            if (globe.getSource(layerId)) globe.removeSource(layerId);
          } catch {
            // Style may have been torn down (e.g., webglcontextlost).
          }
        }
        URL.revokeObjectURL(entry.objectUrl);
        loaded.delete(id);
        getWorldBenchmark()?.unregisterExternalTexture(`globe:${layerId}`);
      }
    }

    for (const tile of selected) {
      if (!loaded.has(tile.id) && !inflight.has(tile.id) && !queued.has(tile.id)) {
        queued.set(tile.id, tile);
      }
    }
    pumpQueue();
  }

  function getEstimatedTextureBytes(): number {
    let bytes = 0;
    for (const entry of loaded.values()) {
      bytes += entry.tile.width * entry.tile.height * 4;
    }
    return bytes;
  }

  function disposeAll(): void {
    for (const ac of inflight.values()) ac.abort();
    inflight.clear();
    queued.clear();
    const globe = getGlobe();
    const canRemoveLayers = hasGlobeStyle(globe);
    try {
      for (const [id, entry] of loaded.entries()) {
        const layerId = `approach:${id}`;
        if (canRemoveLayers && hasGlobeStyle(globe)) {
          try {
            if (globe.getLayer(layerId)) globe.removeLayer(layerId);
            if (globe.getSource(layerId)) globe.removeSource(layerId);
          } catch {
            // MapLibre sets this.style = null on webglcontextlost before user listeners run.
          }
        }
        try {
          URL.revokeObjectURL(entry.objectUrl);
        } catch {
          // Ignore revoke failures during teardown.
        }
        getWorldBenchmark()?.unregisterExternalTexture(`globe:${layerId}`);
      }
    } finally {
      loaded.clear();
    }
  }

  return { ensureManifest, resetManifestRetry, sync, getEstimatedTextureBytes, disposeAll };
}

const BACKGROUND_HUD_SELECTORS = [
  "#canvas-wrap",
  "#labels-layer",
  "#local-actions",
  ".topbar",
  "#drawer",
  "#btn-expand",
  "#inspector",
  "#pick-banner",
  "#measure-hud",
  "#legend-bar",
  "#btn-compass",
  "#board-views-popover",
  "#board-nav-dock",
];

function setBackgroundHudInert(inert: boolean): void {
  for (const sel of BACKGROUND_HUD_SELECTORS) {
    const el = document.querySelector<HTMLElement>(sel);
    if (el) el.inert = inert;
  }
}

export async function mountWorld(
  callbacks: WorldMountCallbacks,
  from?: LocalView
): Promise<WorldController | null> {
  const root = createWorldDom();
  document.body.classList.add("world-globe-ui");
  setBackgroundHudInert(true);
  const button = (id: string) => root.querySelector<HTMLButtonElement>("#" + id)!;
  const light = button("town-light");
  const status = root.querySelector<HTMLElement>("#earth-status")!;
  const events = new AbortController();
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const wb = getWorldBenchmark();

  let map: Globe | undefined;
  let ready = false;
  let styleReady = false;
  let destroyed = false;
  let syncingFromLocal = false;
  let approachTriggered = false;
  let flying = false;
  let pierRequested = false;
  let currentLabelOpacity = 0;
  let owner: "globe" | "local" = "globe";
  let regionTextureBytes = 0;
  let farGlobeNotified = false;
  let introTimer: number | undefined;
  let introCancelled = Boolean(
    from ||
      wb ||
      reducedMotion.matches ||
      new URLSearchParams(location.search).get("intro") === "0"
  );

  function cancelIntroZoom(): void {
    introCancelled = true;
    if (introTimer !== undefined) {
      window.clearTimeout(introTimer);
      introTimer = undefined;
    }
  }

  const activePointers = new Set<number>();
  const planetEl = root.querySelector<HTMLElement>("#planet")!;
  planetEl.addEventListener(
    "pointerdown",
    (e) => {
      cancelIntroZoom();
      activePointers.add(e.pointerId);
      if (flying) stopFlightInternal(true);
    },
    { signal: events.signal, capture: true }
  );
  const releasePointer = (e: PointerEvent) => {
    activePointers.delete(e.pointerId);
  };
  window.addEventListener("pointerup", releasePointer, { signal: events.signal });
  window.addEventListener("pointercancel", releasePointer, {
    signal: events.signal,
  });
  window.addEventListener(
    "blur",
    () => {
      activePointers.clear();
    },
    { signal: events.signal }
  );
  planetEl.addEventListener(
    "wheel",
    () => {
      cancelIntroZoom();
      if (flying) stopFlightInternal(true);
    },
    { signal: events.signal, capture: true, passive: true }
  );
  root.addEventListener(
    "keydown",
    (e) => {
      if (
        e.key.startsWith("Arrow") ||
        e.key === "+" ||
        e.key === "=" ||
        e.key === "-" ||
        e.key === "Escape" ||
        e.key === "Enter" ||
        e.key === " "
      ) {
        cancelIntroZoom();
      }
      if (
        flying &&
        (e.key.startsWith("Arrow") ||
          e.key === "+" ||
          e.key === "=" ||
          e.key === "-" ||
          e.key === "Escape")
      ) {
        stopFlightInternal(true);
      }
      e.stopPropagation();
    },
    { signal: events.signal }
  );

  const approachMgr = createApproachLayerManager(
    () => map,
    events.signal,
    () => {
      if (!destroyed) status.textContent = "Local imagery unavailable";
    }
  );

  function stopFlightInternal(notifyCancel: boolean): void {
    cancelIntroZoom();
    const wasFlying = flying;
    flying = false;
    map?.stop();
    wb?.endFlyTo();
    if (wasFlying && notifyCancel) callbacks.onFlightCancel?.();
  }

  function readPose(globe: Globe): SharedGeoPose {
    const c = globe.getCenter().wrap();
    const groundRadiusFt = radiusAtZero(c.lat) / Math.pow(2, globe.getZoom());
    return {
      lng: c.lng,
      lat: c.lat,
      groundRadiusFt,
      bearingDeg: globe.getBearing(),
    };
  }

  function triggerApproachTown(): void {
    if (!approachTriggered) {
      approachTriggered = true;
      callbacks.onApproachTown();
    }
    if (styleReady) {
      approachMgr.ensureManifest();
    }
  }

  button("earth-pier").onclick = () => {
    cancelIntroZoom();
    pierRequested = true;
    wb?.markInputStart();
    triggerApproachTown();
    if (!styleReady) return;
    startPierFlight();
  };

  function destroyWorld(): void {
    if (destroyed) return;
    destroyed = true;
    styleReady = false;
    cancelIntroZoom();
    events.abort();
    try {
      approachMgr.disposeAll();
    } catch {
      // MapLibre style/GL state may already be torn down (e.g. webglcontextlost).
    }
    document.body.classList.remove("world-globe-ui");
    setBackgroundHudInert(false);
    const globe = map;
    map = undefined;
    if (globe) {
      try {
        wb?.detachGlobeCanvas(globe.getCanvas());
      } catch {
        // Ignore if canvas is already detached/destroyed.
      }
      wb?.unregisterExternalTexturesByPrefix("globe:");
      try {
        globe.remove();
      } catch {
        // MapLibre remove() may throw if style/GL state is already torn down.
      }
    }
    root.remove();
  }

  let startPierFlight = (_durationOverride?: number) => {};

  try {
    const { Map: GlobeMap, LngLat } = await import("maplibre-gl");
    if (destroyed) return null;

    const origin = from ? townXZToLonLat(from.x, from.z) : HOME_CENTER;
    const globe = (map = new GlobeMap({
      container: planetEl,
      style: buildGlobeStyle(),
      attributionControl: false,
      dragRotate: false,
      pitchWithRotate: false,
      maxPitch: 0,
      minZoom: Math.min(0, homeZoom() - 1),
      maxZoom: 18,
      ...(from
        ? {
            center: origin,
            zoom: Math.log2(radiusAtZero(origin[1]) / from.radius),
            bearing: 0,
          }
        : homeCamera()),
    }));
    globe.touchZoomRotate.disableRotation();
    wb?.attachGlobeCanvas(globe.getCanvas());

    const point = new LngLat(...PIER_LON_LAT);

    const isPierNearView = (): boolean => {
      const b = globe.getBounds();
      const lngPad = Math.max(0.2, (b.getEast() - b.getWest()) * 0.25);
      const latPad = Math.max(0.15, (b.getNorth() - b.getSouth()) * 0.25);
      return (
        PIER_LON_LAT[0] >= b.getWest() - lngPad &&
        PIER_LON_LAT[0] <= b.getEast() + lngPad &&
        PIER_LON_LAT[1] >= b.getSouth() - latPad &&
        PIER_LON_LAT[1] <= b.getNorth() + latPad
      );
    };

    const update = () => {
      if (destroyed) return;
      const zoom = globe.getZoom();
      const pos = globe.project(point);
      const occluded = globe.transform.isLocationOccluded(point);
      const offscreen =
        pos.x < 0 || pos.y < 0 || pos.x > innerWidth || pos.y > innerHeight;
      const labelOpacity =
        occluded || offscreen
          ? 0
          : Math.max(0, Math.min(1, (11.2 - zoom) / (11.2 - 9.5)));
      currentLabelOpacity = labelOpacity;
      light.style.transform = `translate(${pos.x}px,${pos.y}px) translate(-50%,-50%)`;
      light.style.opacity = labelOpacity.toFixed(3);
      const labelVisible = labelOpacity > 0.02;
      light.style.visibility = labelVisible ? "visible" : "hidden";
      light.tabIndex = labelVisible ? 0 : -1;
      light.setAttribute("aria-hidden", labelVisible ? "false" : "true");

      if (!syncingFromLocal && zoom >= 7.5 && isPierNearView()) {
        triggerApproachTown();
      }
      if (styleReady && approachTriggered) {
        approachMgr.sync();
      }
      const pose = readPose(globe);
      const normRadius = normalizeGroundRadiusFt(pose.groundRadiusFt);
      if (normRadius > 25000) {
        if (!farGlobeNotified) {
          farGlobeNotified = true;
          if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
            window.dispatchEvent(
              new CustomEvent("ptown-far-globe", {
                detail: { radiusFt: normRadius },
              })
            );
          }
        }
      } else if (normRadius < 23000) {
        farGlobeNotified = false;
      }
      if (!syncingFromLocal) {
        callbacks.onPoseChange?.(pose, {
          fromFlight: flying,
          activePointers: activePointers.size,
        });
      }
    };

    const flyToPoint = (targetZoom: number, durationOverride?: number) => {
      const clampedZoom = Math.min(globe.getMaxZoom(), targetZoom);
      if (reducedMotion.matches) {
        stopFlightInternal(false);
        globe.jumpTo({ center: PIER_LON_LAT, zoom: clampedZoom, bearing: 0 });
        update();
        return;
      }
      const scale = radiusAtZero(PIER_LON_LAT[1]);
      const travel = globe.getCenter().distanceTo(point) / 0.3048;
      const span = Math.max(scale / 2 ** clampedZoom, scale / 2 ** globe.getZoom());
      const levels = Math.abs(clampedZoom - globe.getZoom()) + 2 * Math.log2(1 + travel / span);
      const duration = durationOverride ?? Math.min(3300, 700 + 210 * levels);
      flying = true;
      wb?.beginFlyTo();
      globe.flyTo(
        {
          center: PIER_LON_LAT,
          zoom: clampedZoom,
          bearing: 0,
          duration,
          easing: (t) => t * t * (3 - 2 * t),
        },
        { pierFlight: clampedZoom }
      );
    };

    startPierFlight = (durationOverride?: number) => {
      triggerApproachTown();
      callbacks.onPierShortcut?.(reducedMotion.matches);
      const scale = radiusAtZero(PIER_LON_LAT[1]);
      const targetZoom = Math.min(
        globe.getMaxZoom(),
        Math.log2(scale / PIER_ARRIVAL_RADIUS_FT)
      );
      flyToPoint(targetZoom, durationOverride);
    };

    const centerTownOverview = () => {
      triggerApproachTown();
      flyToPoint(10);
    };

    const networkStatus = () => {
      status.textContent = navigator.onLine
        ? ""
        : "Offline · Globe and regional imagery";
      if (navigator.onLine) {
        approachMgr.resetManifestRetry();
        if (approachTriggered && styleReady) approachMgr.ensureManifest();
      }
    };
    window.addEventListener("online", networkStatus, { signal: events.signal });
    window.addEventListener("offline", networkStatus, { signal: events.signal });

    globe.on("style.load", () => {
      if (destroyed) return;
      styleReady = true;
      addRegions(globe, events.signal, (bytes) => {
        regionTextureBytes += bytes;
      }).catch(() => {
        if (!destroyed) status.textContent = "Regional imagery unavailable";
      });
      if (approachTriggered) approachMgr.ensureManifest();
      update();
      if (pierRequested) {
        pierRequested = false;
        startPierFlight();
      }
    });

    globe.on("load", () => {
      if (destroyed) return;
      // MapLibre has rendered its first visually complete map at load.
      const query = new URLSearchParams(location.search);
      if (query.get("benchmark") === "1" && query.get("entry") === "globe") {
        performance.mark("pier:firstMap");
      }
      ready = true;
      networkStatus();
      update();
      wb?.markFirstInteractiveGlobe();
      if (
        !introCancelled &&
        !flying &&
        !pierRequested &&
        owner === "globe" &&
        introTimer === undefined
      ) {
        introTimer = window.setTimeout(() => {
          introTimer = undefined;
          if (
            destroyed ||
            introCancelled ||
            flying ||
            pierRequested ||
            owner !== "globe" ||
            reducedMotion.matches
          ) {
            return;
          }
          introCancelled = true;
          if (query.get("benchmark") === "1" && query.get("entry") === "globe") {
            performance.mark("pier:introStart");
          }
          startPierFlight(INTRO_FLIGHT_MS);
        }, INTRO_HOLD_MS);
      }
    });

    globe.on("render", () => {
      if (destroyed) return;
      if (owner === "globe") {
        wb?.onGlobeRender(globe.isMoving() || flying, (lngLat) => {
          const p = globe.project(lngLat);
          return { x: p.x, y: p.y };
        });
        callbacks.onGlobeFrame?.();
      }
    });

    globe.on("idle", () => {
      if (destroyed) return;
      ready = true;
      update();
      if (owner === "globe") wb?.onGlobeIdle();
      wb?.markFirstInteractiveGlobe();
    });

    globe.on("move", update);
    globe.on("resize", update);
    globe.on("moveend", () => {
      if (destroyed) return;
      if (flying) {
        flying = false;
        wb?.endFlyTo();
      }
      update();
    });

    globe.on("error", (e) => {
      if (
        navigator.onLine &&
        "sourceId" in e &&
        (e.sourceId === "imagery" || e.sourceId === "relief")
      ) {
        status.textContent = "Some satellite tiles unavailable";
      }
    });

    button("earth-home").onclick = () => {
      cancelIntroZoom();
      stopFlightInternal(true);
      (globe.scrollZoom as unknown as { reset?: () => void }).reset?.();
      const wasMercator = globe.getZoom() > 11;
      const target = homeCamera();
      globe.jumpTo(target);
      update();
      if (wasMercator) {
        globe.once("render", () => {
          if (!destroyed && !flying) {
            globe.jumpTo(target);
            update();
          }
        });
      }
    };

    const zoomDuration = () => (reducedMotion.matches ? 0 : 220);
    button("earth-in").onclick = () => {
      cancelIntroZoom();
      stopFlightInternal(true);
      globe.zoomIn({ duration: zoomDuration() });
    };
    button("earth-out").onclick = () => {
      cancelIntroZoom();
      stopFlightInternal(true);
      globe.zoomOut({ duration: zoomDuration() });
    };

    light.onclick = () => {
      if (currentLabelOpacity <= 0.02) return;
      cancelIntroZoom();
      wb?.markInputStart();
      centerTownOverview();
    };

    const overLabel = (p: { x: number; y: number }): boolean => {
      if (currentLabelOpacity <= 0.02) return false;
      const span = light.querySelector("span");
      if (span) {
        const rect = span.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          return (
            p.x >= rect.left - 8 &&
            p.x <= rect.right + 8 &&
            p.y >= rect.top - 8 &&
            p.y <= rect.bottom + 8
          );
        }
      }
      const anchor = globe.project(point);
      return Math.hypot(p.x - anchor.x, p.y - anchor.y) <= 28;
    };

    globe.on("click", (event) => {
      if (overLabel(event.point)) light.click();
    });
    globe.on("mousemove", (event) => {
      globe.getCanvas().style.cursor = overLabel(event.point) ? "pointer" : "";
    });

    const globeCanvas = globe.getCanvas();
    globeCanvas.addEventListener(
      "webglcontextlost",
      (e) => {
        e.preventDefault();
        if (destroyed) return;
        try {
          destroyWorld();
        } finally {
          callbacks.onFallbackTo2D?.();
        }
      },
      { signal: events.signal }
    );
    globeCanvas.focus();

    if (destroyed) return null;

    return {
      element: root,
      isReady: () => ready,
      isMoving: () => globe.isMoving() || flying,
      isFlying: () => flying,
      getPose: () => (map ? readPose(map) : null),
      getActivePointerCount: () => activePointers.size,
      projectLngLat: (lngLat) => {
        if (!map) return null;
        const p = map.project(lngLat);
        return { x: p.x, y: p.y };
      },
      syncFromLocal(pose: SharedGeoPose) {
        if (!map || destroyed) return;
        cancelIntroZoom();
        const clampedZoom = Math.max(
          map.getMinZoom(),
          Math.min(map.getMaxZoom(), Math.log2(radiusAtZero(pose.lat) / Math.max(35, pose.groundRadiusFt)))
        );
        syncingFromLocal = true;
        try {
          map.jumpTo({
            center: [pose.lng, pose.lat],
            zoom: clampedZoom,
            bearing: pose.bearingDeg,
          });
          update();
        } finally {
          syncingFromLocal = false;
        }
      },
      setBlendState({ alpha, owner: nextOwner, hidden }) {
        if (nextOwner !== "globe" && owner === "globe") {
          wb?.onGlobeIdle();
        }
        owner = nextOwner;
        const clamped = Math.max(0, Math.min(1, alpha));
        root.style.opacity = String(1 - clamped);
        root.style.visibility = hidden ? "hidden" : "visible";
        root.style.pointerEvents = nextOwner === "globe" ? "auto" : "none";
        root.inert = nextOwner !== "globe";
        document.body.classList.toggle("world-globe-ui", nextOwner === "globe");
        setBackgroundHudInert(nextOwner === "globe");
      },
      resize() {
        if (!map || destroyed) return;
        map.resize();
        update();
      },
      stopFlight() {
        stopFlightInternal(false);
      },
      flyHome(immediate = false) {
        const g = map;
        if (!g || destroyed) return;
        cancelIntroZoom();
        stopFlightInternal(false);
        (g.scrollZoom as unknown as { reset?: () => void }).reset?.();
        const target = homeCamera();
        if (immediate || reducedMotion.matches) {
          const wasMercator = g.getZoom() > 11;
          g.jumpTo(target);
          update();
          if (wasMercator) {
            g.once("render", () => {
              if (!destroyed && !flying && map === g) {
                g.jumpTo(target);
                update();
              }
            });
          }
          return;
        }
        flying = true;
        g.flyTo({
          ...target,
          duration: 1500,
          easing: (t) => t * t * (3 - 2 * t),
        });
      },
      getEstimatedTextureBytes: () =>
        regionTextureBytes + approachMgr.getEstimatedTextureBytes(),
      destroy: destroyWorld,
    };
  } catch (error) {
    console.warn("Globe unavailable", error);
    try {
      destroyWorld();
    } finally {
      callbacks.onFallbackTo2D?.();
    }
    return null;
  }
}

// Legacy modal-style helper retained for the 2D fallback map's "World" button.
export async function openWorld(
  from?: LocalView,
  initial = false
): Promise<Destination | null> {
  let resolve!: (view: Destination | null) => void;
  const result = new Promise<Destination | null>((done) => {
    resolve = done;
  });
  let settled = false;
  let ctrl: WorldController | null = null;
  const escEvents = new AbortController();

  const finish = (dest: Destination | null) => {
    if (settled) return;
    settled = true;
    escEvents.abort();
    if (dest && ctrl) {
      const wb = getWorldBenchmark();
      if (wb) {
        wb.captureBeforeAlignment(
          (lngLat) => ctrl?.projectLngLat(lngLat) ?? { x: 0, y: 0 }
        );
        wb.markLastMapFrame();
      }
    }
    ctrl?.destroy();
    resolve(dest);
  };

  window.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Escape" && !initial) {
        e.preventDefault();
        finish(null);
      }
    },
    { signal: escEvents.signal }
  );

  let pierJump = false;
  ctrl = await mountWorld(
    {
      onApproachTown() {},
      onPierShortcut(reduced) {
        pierJump = true;
        if (reduced) finish({ view: "pier", approachPier: false });
      },
      onFlightCancel() {
        pierJump = false;
      },
      onPoseChange(pose, meta) {
        if (settled) return;
        if (
          pose.groundRadiusFt <= 14500 &&
          inProvincetownHandoffBounds(pose.lng, pose.lat)
        ) {
          if (pierJump && pose.groundRadiusFt > 9500) return;
          const [x, z] = lonLatToTownXZ(pose.lng, pose.lat);
          finish({
            view: { x, z, radius: pose.groundRadiusFt },
            approachPier: pierJump || !meta.fromFlight,
          });
        }
      },
      onFallbackTo2D() {
        finish(initial ? { view: "pier", approachPier: false } : null);
      },
    },
    from
  );

  if (!ctrl && !settled) {
    finish(initial ? { view: "pier", approachPier: false } : null);
  }
  return result;
}
