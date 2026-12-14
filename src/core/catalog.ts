/**
 * Shared V1 Data Catalog contract (v1.0.0, canonical edition 2026-12-14.1).
 * Integration owner: #68
 */

export const CATALOG_SCHEMA_VERSION = 1 as const;
export const CATALOG_RELEASE_VERSION = "v1.0.0" as const;
export const CATALOG_CANONICAL_EDITION = "2026-12-14.1" as const;
export const CATALOG_COMMIT = "65961c843694383d19be2aac4217e8196acc9cbb" as const;

export type MacMillanConsumerId =
  | "world"
  | "terrain"
  | "built"
  | "flood"
  | "marine"
  | "weather"
  | "replay"
  | "pier"
  | "relay"
  | "pack";

export type CatalogAccessClass = "public" | "restricted" | "reference-only" | "mixed";

export interface CatalogRecordDescriptor {
  id: string;
  edition: string;
  title: string;
  status: "approved" | "candidate";
  synthetic: boolean;
  access: "public" | "restricted" | "reference-only";
  attribution: string;
  provider: string;
  metadataOnly: boolean;
  maxAgeSeconds?: number;
  serviceUrl?: string;
  localPath?: string;
}

export interface CatalogConsumerDescriptor {
  consumer: MacMillanConsumerId;
  v2Issue: string;
  accessClass: CatalogAccessClass;
  reads: readonly string[];
}

export interface CatalogPinManifest {
  schema_version: number;
  release_version: string;
  canonical_edition: string;
  catalog_commit: string;
  published_at: string;
  release_url: string;
  integration_issue: string;
  rollback: {
    prior_release: string;
    prior_commit: string;
    immutable_catalog_unchanged: boolean;
    strategy: string;
  };
  consumers: Record<string, { v2_issue: string; access_class: string; reads: Array<{ id: string; edition: string; sha256?: string }> }>;
  records: Record<string, unknown>;
}

const ED = CATALOG_CANONICAL_EDITION;

export const CATALOG_CONSUMERS: Record<MacMillanConsumerId, CatalogConsumerDescriptor> = {
  world: {
    consumer: "world",
    v2Issue: "#46",
    accessClass: "public",
    reads: ["imagery.satellite", "imagery.aerial"],
  },
  terrain: {
    consumer: "terrain",
    v2Issue: "#48",
    accessClass: "mixed",
    reads: ["terrain.elevation", "terrain.topobathy", "coast.structures", "imagery.aerial", "terrain.bathymetry-survey"],
  },
  built: {
    consumer: "built",
    v2Issue: "#50",
    accessClass: "mixed",
    reads: [
      "terrain.elevation",
      "coast.structures",
      "property.parcels",
      "property.assessments",
      "property.buildings",
      "property.landmarks",
      "infrastructure.roads",
      "environment.canopy",
    ],
  },
  flood: {
    consumer: "flood",
    v2Issue: "#52",
    accessClass: "public",
    reads: [
      "terrain.topobathy",
      "coast.structures",
      "property.buildings",
      "infrastructure.roads",
      "flood.reach",
      "flood.scenarios",
      "flood.exposure",
      "flood.reference",
    ],
  },
  marine: {
    consumer: "marine",
    v2Issue: "#53",
    accessClass: "mixed",
    reads: [
      "terrain.topobathy",
      "coast.structures",
      "property.landmarks",
      "terrain.bathymetry-survey",
      "coast.eelgrass-survey",
      "infrastructure.pier",
      "water.observed",
      "water.astronomical",
      "water.station-pvhm3",
      "marine.harbor-depth",
      "marine.navigation",
      "coast.eelgrass-state",
    ],
  },
  weather: {
    consumer: "weather",
    v2Issue: "#55",
    accessClass: "public",
    reads: ["water.observed", "water.forecast", "water.astronomical", "water.station-pvhm3"],
  },
  replay: {
    consumer: "replay",
    v2Issue: "#58",
    accessClass: "public",
    reads: ["water.astronomical", "wind.observed"],
  },
  pier: {
    consumer: "pier",
    v2Issue: "#62",
    accessClass: "public",
    reads: ["harbor.reconstruction", "harbor.float-layout"],
  },
  relay: {
    consumer: "relay",
    v2Issue: "#64",
    accessClass: "restricted",
    reads: ["infrastructure.asset-registry"],
  },
  pack: {
    consumer: "pack",
    v2Issue: "#66",
    accessClass: "mixed",
    reads: [
      "imagery.satellite",
      "imagery.aerial",
      "terrain.elevation",
      "terrain.topobathy",
      "coast.structures",
      "property.buildings",
      "property.landmarks",
      "infrastructure.roads",
      "environment.canopy",
      "flood.reach",
      "flood.scenarios",
      "flood.exposure",
      "flood.reference",
      "marine.harbor-depth",
      "marine.navigation",
      "coast.eelgrass-state",
      "weather.current",
      "coast.shoreline",
      "harbor.replay",
      "infrastructure.pier",
      "infrastructure.asset-registry",
      "operations.asset-status",
    ],
  },
};

export const CATALOG_RECORDS: Record<string, CatalogRecordDescriptor> = {
  "coast.eelgrass-state": {
    id: "coast.eelgrass-state",
    edition: ED,
    title: "MassDEP Statewide Eelgrass Beds",
    status: "approved",
    synthetic: false,
    access: "public",
    attribution: "MassDEP / MassGIS",
    provider: "MassDEP / MassGIS",
    metadataOnly: false,
    localPath: "data/marine/eelgrass.json",
  },
  "coast.eelgrass-survey": {
    id: "coast.eelgrass-survey",
    edition: ED,
    title: "Provincetown Harbor Eelgrass Survey (Metadata Only)",
    status: "candidate",
    synthetic: false,
    access: "restricted",
    attribution: "Center for Coastal Studies / Town of Provincetown",
    provider: "Center for Coastal Studies",
    metadataOnly: true,
  },
  "coast.shoreline": {
    id: "coast.shoreline",
    edition: ED,
    title: "Long Point & Harbor High Water Shoreline",
    status: "approved",
    synthetic: false,
    access: "public",
    attribution: "MassGIS / NOAA",
    provider: "MassGIS",
    metadataOnly: false,
    localPath: "data/replay/shore.json",
  },
  "coast.structures": {
    id: "coast.structures",
    edition: ED,
    title: "Provincetown Harbor Coastal Structures",
    status: "approved",
    synthetic: false,
    access: "public",
    attribution: "Town of Provincetown / USACE",
    provider: "Town of Provincetown",
    metadataOnly: false,
    localPath: "data/terrain/coastal_structures.json",
  },
  "environment.canopy": {
    id: "environment.canopy",
    edition: ED,
    title: "Town Tree Canopy Crowns",
    status: "approved",
    synthetic: false,
    access: "public",
    attribution: "MassGIS / Town of Provincetown",
    provider: "MassGIS",
    metadataOnly: false,
    localPath: "data/canopy/manifest.json",
  },
  "flood.exposure": {
    id: "flood.exposure",
    edition: ED,
    title: "Modeled Building & Road Flood Exposure",
    status: "approved",
    synthetic: false,
    access: "public",
    attribution: "Town of Provincetown MacMillan Digital Twin",
    provider: "Town of Provincetown",
    metadataOnly: false,
    localPath: "data/flood/asset_exposure.json",
  },
  "flood.reach": {
    id: "flood.reach",
    edition: ED,
    title: "Coastal Flood Reach & Compound Pits",
    status: "approved",
    synthetic: false,
    access: "public",
    attribution: "Town of Provincetown / MC-FRM",
    provider: "Town of Provincetown",
    metadataOnly: false,
    localPath: "data/flood/manifest.json",
  },
  "flood.reference": {
    id: "flood.reference",
    edition: ED,
    title: "FEMA National Flood Hazard Layer (NFHL) Zones",
    status: "approved",
    synthetic: false,
    access: "public",
    attribution: "FEMA NFHL",
    provider: "FEMA",
    metadataOnly: false,
    localPath: "data/flood/fema_zones.json",
  },
  "flood.scenarios": {
    id: "flood.scenarios",
    edition: ED,
    title: "Hypothetical Coastal Intervention Scenarios",
    status: "approved",
    synthetic: true,
    access: "public",
    attribution: "Town of Provincetown MacMillan Digital Twin (Hypothetical)",
    provider: "Town of Provincetown",
    metadataOnly: false,
    localPath: "data/flood/manifest.json",
  },
  "harbor.float-layout": {
    id: "harbor.float-layout",
    edition: ED,
    title: "MacMillan Pier Marina Float Layout",
    status: "approved",
    synthetic: false,
    access: "public",
    attribution: "Town of Provincetown Marine Department",
    provider: "Town of Provincetown",
    metadataOnly: false,
    localPath: "data/pier/macmillan_pier.json",
  },
  "harbor.reconstruction": {
    id: "harbor.reconstruction",
    edition: ED,
    title: "MacMillan Pier Structural Reconstruction Geometry",
    status: "approved",
    synthetic: false,
    access: "public",
    attribution: "Town of Provincetown / BCE",
    provider: "Town of Provincetown",
    metadataOnly: false,
    localPath: "data/pier/macmillan_pier.json",
  },
  "harbor.replay": {
    id: "harbor.replay",
    edition: ED,
    title: "Provincetown Harbor AIS Replay Days",
    status: "approved",
    synthetic: false,
    access: "public",
    attribution: "NOAA / MarineCadastre AIS",
    provider: "NOAA",
    metadataOnly: false,
    localPath: "data/replay/manifest.json",
  },
  "imagery.aerial": {
    id: "imagery.aerial",
    edition: ED,
    title: "MassGIS 2023 Aerial Orthophotos",
    status: "approved",
    synthetic: false,
    access: "public",
    attribution: "MassGIS",
    provider: "MassGIS",
    metadataOnly: false,
    serviceUrl: "https://tiles.arcgis.com/tiles/hGdibHYSPO59RG1h/arcgis/rest/services/orthos2023/MapServer",
    localPath: "data/earth/",
  },
  "imagery.satellite": {
    id: "imagery.satellite",
    edition: ED,
    title: "NASA Blue Marble & EOxCloudless Global Satellite Imagery",
    status: "approved",
    synthetic: false,
    access: "public",
    attribution: "NASA Blue Marble · EOxCloudless by EOX IT Services GmbH",
    provider: "NASA GIBS / EOX",
    metadataOnly: false,
    serviceUrl: "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_ShadedRelief_Bathymetry/default/GoogleMapsCompatible_Level8",
    localPath: "data/earth/",
  },
  "infrastructure.asset-registry": {
    id: "infrastructure.asset-registry",
    edition: ED,
    title: "MacMillan Pier Operational Utility & Equipment Registry (Metadata Only)",
    status: "candidate",
    synthetic: false,
    access: "restricted",
    attribution: "Town of Provincetown Marine Department",
    provider: "Town of Provincetown Marine Department",
    metadataOnly: true,
  },
  "infrastructure.pier": {
    id: "infrastructure.pier",
    edition: ED,
    title: "MacMillan Pier Public Reference Geometry",
    status: "approved",
    synthetic: false,
    access: "public",
    attribution: "Town of Provincetown Marine Department",
    provider: "Town of Provincetown",
    metadataOnly: false,
    localPath: "data/pier/macmillan_pier.json",
  },
  "infrastructure.roads": {
    id: "infrastructure.roads",
    edition: ED,
    title: "Provincetown Road Network",
    status: "approved",
    synthetic: false,
    access: "public",
    attribution: "MassDOT / MassGIS",
    provider: "MassDOT",
    metadataOnly: false,
    localPath: "data/roads/roads.json",
  },
  "marine.harbor-depth": {
    id: "marine.harbor-depth",
    edition: ED,
    title: "MacMillan Harbor Depth & Bathymetric Contours",
    status: "approved",
    synthetic: false,
    access: "public",
    attribution: "NOAA / Town of Provincetown",
    provider: "Town of Provincetown",
    metadataOnly: false,
    localPath: "data/marine/manifest.json",
  },
  "marine.navigation": {
    id: "marine.navigation",
    edition: ED,
    title: "Provincetown Harbor Aids to Navigation",
    status: "approved",
    synthetic: false,
    access: "public",
    attribution: "USCG / NOAA ENC",
    provider: "USCG / NOAA",
    metadataOnly: false,
    localPath: "data/marine/navigation.json",
  },
  "operations.asset-status": {
    id: "operations.asset-status",
    edition: ED,
    title: "MacMillan Pier Live Asset Status (Metadata Only)",
    status: "candidate",
    synthetic: false,
    access: "restricted",
    attribution: "Town of Provincetown Marine Department",
    provider: "Town of Provincetown Marine Department",
    metadataOnly: true,
  },
  "property.assessments": {
    id: "property.assessments",
    edition: ED,
    title: "Public Parcel Assessment Summary",
    status: "approved",
    synthetic: false,
    access: "public",
    attribution: "Town of Provincetown Assessor / MassGIS",
    provider: "Town of Provincetown",
    metadataOnly: false,
    localPath: "data/buildings/manifest.json",
  },
  "property.buildings": {
    id: "property.buildings",
    edition: ED,
    title: "Provincetown Building Footprints & Heights",
    status: "approved",
    synthetic: false,
    access: "public",
    attribution: "MassGIS / Town of Provincetown",
    provider: "MassGIS",
    metadataOnly: false,
    localPath: "data/buildings/manifest.json",
  },
  "property.landmarks": {
    id: "property.landmarks",
    edition: ED,
    title: "Provincetown Hero Landmarks",
    status: "approved",
    synthetic: false,
    access: "public",
    attribution: "Town of Provincetown MacMillan Digital Twin",
    provider: "Town of Provincetown",
    metadataOnly: false,
    localPath: "data/buildings/landmarks.json",
  },
  "property.parcels": {
    id: "property.parcels",
    edition: ED,
    title: "Provincetown Public Parcel Polygons",
    status: "approved",
    synthetic: false,
    access: "public",
    attribution: "MassGIS / Town of Provincetown",
    provider: "MassGIS",
    metadataOnly: false,
    localPath: "data/buildings/manifest.json",
  },
  "terrain.bathymetry-survey": {
    id: "terrain.bathymetry-survey",
    edition: ED,
    title: "Harbor Bathymetry Survey (Metadata Only)",
    status: "candidate",
    synthetic: false,
    access: "restricted",
    attribution: "Center for Coastal Studies / Town of Provincetown",
    provider: "Center for Coastal Studies",
    metadataOnly: true,
  },
  "terrain.elevation": {
    id: "terrain.elevation",
    edition: ED,
    title: "USGS 1m LiDAR Topographic DEM",
    status: "approved",
    synthetic: false,
    access: "public",
    attribution: "USGS 3DEP",
    provider: "USGS",
    metadataOnly: false,
    localPath: "data/terrain/",
  },
  "terrain.topobathy": {
    id: "terrain.topobathy",
    edition: ED,
    title: "Provincetown Topobathy Terrain LOD Tiles",
    status: "approved",
    synthetic: false,
    access: "public",
    attribution: "USGS / NOAA / Town of Provincetown",
    provider: "Town of Provincetown",
    metadataOnly: false,
    localPath: "data/terrain/",
  },
  "water.astronomical": {
    id: "water.astronomical",
    edition: ED,
    title: "NOAA CO-OPS Astronomical Tide Predictions",
    status: "approved",
    synthetic: false,
    access: "public",
    attribution: "NOAA CO-OPS",
    provider: "NOAA CO-OPS",
    metadataOnly: false,
    maxAgeSeconds: 864000,
    serviceUrl: "https://api.tidesandcurrents.noaa.gov/api/prod/datagetter",
  },
  "water.forecast": {
    id: "water.forecast",
    edition: ED,
    title: "NOAA NWPS Gauge PVHM3 Forecast Water Level",
    status: "approved",
    synthetic: false,
    access: "public",
    attribution: "NOAA National Water Prediction Service (NWPS)",
    provider: "NOAA NWPS",
    metadataOnly: false,
    maxAgeSeconds: 21600,
    serviceUrl: "https://api.water.noaa.gov/nwps/v1/gauges/pvhm3/stageflow",
  },
  "water.observed": {
    id: "water.observed",
    edition: ED,
    title: "NOAA NWPS Gauge PVHM3 Observed Water Level",
    status: "approved",
    synthetic: false,
    access: "public",
    attribution: "NOAA National Water Prediction Service (NWPS)",
    provider: "NOAA NWPS",
    metadataOnly: false,
    maxAgeSeconds: 1200,
    serviceUrl: "https://api.water.noaa.gov/nwps/v1/gauges/pvhm3/stageflow",
  },
  "water.station-pvhm3": {
    id: "water.station-pvhm3",
    edition: ED,
    title: "Provincetown Harbor Gauge PVHM3 Station Metadata",
    status: "approved",
    synthetic: false,
    access: "public",
    attribution: "NOAA NWPS",
    provider: "NOAA NWPS",
    metadataOnly: false,
  },
  "water.waves": {
    id: "water.waves",
    edition: ED,
    title: "Open-Meteo Marine Wave Forecast",
    status: "approved",
    synthetic: false,
    access: "public",
    attribution: "Open-Meteo Marine API",
    provider: "Open-Meteo",
    metadataOnly: false,
    maxAgeSeconds: 3600,
    serviceUrl: "https://marine-api.open-meteo.com/v1/marine",
  },
  "weather.current": {
    id: "weather.current",
    edition: ED,
    title: "MacMillan Pier Composite Live Conditions Interface (Reference Only)",
    status: "candidate",
    synthetic: false,
    access: "reference-only",
    attribution: "NOAA NWPS / NWS / Open-Meteo",
    provider: "Town of Provincetown",
    metadataOnly: true,
  },
  "wind.model": {
    id: "wind.model",
    edition: ED,
    title: "Open-Meteo Atmospheric Wind & Weather Forecast",
    status: "approved",
    synthetic: false,
    access: "public",
    attribution: "Open-Meteo Weather API",
    provider: "Open-Meteo",
    metadataOnly: false,
    maxAgeSeconds: 3600,
    serviceUrl: "https://api.open-meteo.com/v1/forecast",
  },
  "wind.observed": {
    id: "wind.observed",
    edition: ED,
    title: "NWS KPVC METAR Observed Wind",
    status: "approved",
    synthetic: false,
    access: "public",
    attribution: "NOAA / National Weather Service (NWS)",
    provider: "NOAA NWS",
    metadataOnly: false,
    maxAgeSeconds: 3600,
    serviceUrl: "https://api.weather.gov/stations/KPVC/observations/latest",
  },
};

export function getCatalogRecord(recordId: string): CatalogRecordDescriptor | undefined {
  return CATALOG_RECORDS[recordId];
}

export function getConsumerBinding(consumer: MacMillanConsumerId): CatalogConsumerDescriptor {
  return CATALOG_CONSUMERS[consumer];
}

export function resolveCatalogPath(
  recordId: string,
  baseUrl = "/",
  fallbackPath = ""
): string {
  const rec = CATALOG_RECORDS[recordId];
  if (rec && rec.metadataOnly) {
    return fallbackPath ? `${baseUrl}${fallbackPath.replace(/^\/+/, "")}` : "";
  }
  const rel = rec?.localPath ?? fallbackPath;
  if (!rel) return "";
  if (/^https?:\/\//i.test(rel)) return rel;
  const normalizedBase = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
  return `${normalizedBase}${rel.replace(/^\/+/, "")}`;
}

export function resolveServiceUrl(recordId: string, fallbackUrl = ""): string {
  const rec = CATALOG_RECORDS[recordId];
  if (!rec || rec.metadataOnly) return fallbackUrl;
  return rec.serviceUrl ?? fallbackUrl;
}

export function getMaxAgeSeconds(recordId: string, fallbackSeconds: number): number {
  return CATALOG_RECORDS[recordId]?.maxAgeSeconds ?? fallbackSeconds;
}

export function isFreshTimestamp(
  recordId: string,
  timestampMs: number,
  nowMs = Date.now(),
  fallbackMaxAgeSeconds = 3600
): boolean {
  if (!Number.isFinite(timestampMs)) return false;
  const maxAgeMs = getMaxAgeSeconds(recordId, fallbackMaxAgeSeconds) * 1000;
  const ageMs = nowMs - timestampMs;
  return ageMs >= -300_000 && ageMs <= maxAgeMs;
}

export function isSyntheticRecord(recordId: string): boolean {
  return Boolean(CATALOG_RECORDS[recordId]?.synthetic);
}

export function formatSyntheticLabel(recordId: string, label: string): string {
  if (!isSyntheticRecord(recordId)) return label;
  return /synthetic|hypothetical/i.test(label) ? label : `${label} (Hypothetical / Synthetic)`;
}

export function isMetadataOnlyRecord(recordId: string): boolean {
  return Boolean(CATALOG_RECORDS[recordId]?.metadataOnly);
}

export function getCatalogAttribution(recordIds: readonly string[]): string {
  const seen = new Set<string>();
  const parts: string[] = [];
  for (const id of recordIds) {
    const attr = CATALOG_RECORDS[id]?.attribution;
    if (attr && !seen.has(attr)) {
      seen.add(attr);
      parts.push(attr);
    }
  }
  return parts.join(" · ");
}

export function getCatalogPinBadge(): string {
  return `Catalog ${CATALOG_RELEASE_VERSION} (${CATALOG_CANONICAL_EDITION})`;
}

let cachedPinPromise: Promise<CatalogPinManifest | null> | null = null;

export function loadCatalogPin(baseUrl = "/"): Promise<CatalogPinManifest | null> {
  if (cachedPinPromise) return cachedPinPromise;
  const normalizedBase = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
  cachedPinPromise = fetch(`${normalizedBase}data/catalog-pin.json`)
    .then(async (res) => {
      if (!res.ok) return null;
      const data = (await res.json()) as CatalogPinManifest;
      if (
        data.release_version !== CATALOG_RELEASE_VERSION ||
        data.canonical_edition !== CATALOG_CANONICAL_EDITION
      ) {
        return null;
      }
      return data;
    })
    .catch(() => null);
  return cachedPinPromise;
}
