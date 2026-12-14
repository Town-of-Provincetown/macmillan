import type { Datum, FloodMode, ScenarioId, VisualizationMode, WeatherKind } from "./types";

// Reserve retired layer bits as null to keep v1 links aligned. Only built-in, public layers can be shared.
export const layers = [
  "pierDeck", "substructure", "fingers", "marina", "westFloats", "watersheet",
  "buildings", "ferry", "utilities", "pierInfra", null, "ccsBathy",
  "ccsVectors", "shore", "coastalStructures", "townBuildings", "landmarks",
  "roads", "canopy", "modernization", "femaZones", "adaptationBarriers",
  "emergencyRoutes", "townXray", "moorings", "eelgrass", "navAids", null, "labels",
];

export interface PublicView {
  dataset?: string;
  target: [number, number, number];
  tide: number;
  scenarios: ScenarioId[];
  feature?: string;
  rain?: number;
  orbit?: [number, number, number];
  datum?: Datum;
  mode?: VisualizationMode;
  flood?: FloodMode;
  visibility?: string;
  sky?: [string, number, WeatherKind, number, number];
  captured?: string;
  comparison?: unknown;
  section?: unknown;
  replay?: unknown;
}

const finite = (v: unknown, min: number, max: number) =>
  typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;

declare const __PUBLIC_DATASET__: string;
const dataset = typeof __PUBLIC_DATASET__ === "string" ? __PUBLIC_DATASET__ : undefined;

export function viewDatasetChanged(view: PublicView) {
  return !!view.dataset && view.dataset !== dataset;
}

// Never pass nested objects through to the URL, even when supplied by a plugin.
function extensions({comparison, section, replay}: PublicView) {
  for (const group of [comparison, section, replay]) {
    if (group != null && (typeof group !== "object" || Array.isArray(group))) return null;
  }
  if (comparison != null) {
    const {building, utc} = comparison as Record<string, unknown>;
    if (building !== undefined && (typeof building !== "string" || !/^[\w.:-]{1,100}$/.test(building))) return null;
    if (utc !== undefined && (!Number.isInteger(utc) || !finite(utc, 0, 4102444800000))) return null;
    if (utc === undefined && building === undefined) return null;
    comparison = {building, utc};
  }
  if (section != null) {
    const {bent, offset, longitudinal, reverse, proposed, station} = section as Record<string, unknown>;
    if (bent === undefined && finite(station, 0, 10000)) {
      section = {station}; // Legacy station-only link.
    } else {
      if (!Number.isInteger(bent) || !finite(bent, 1, 500) ||
          !Number.isInteger(offset) || !finite(offset, -50, 50) ||
          [longitudinal, reverse, proposed].some(x => typeof x !== "boolean")) return null;
      section = {bent, offset, longitudinal, reverse, proposed};
    }
  }
  if (replay != null) {
    const {day, second, shore} = replay as Record<string, unknown>;
    if (day !== undefined && (typeof day !== "string" || !/^20\d\d-\d\d-\d\d$/.test(day) ||
        new Date(day).toISOString().slice(0,10) !== day)) return null;
    if (shore == null && second === undefined) return null;
    if ((second !== undefined || day !== undefined) && !finite(second, 0, 86400)) return null;
    if (shore != null && (!Array.isArray(shore) || shore.length !== 3 ||
        !["1933","1994"].includes(shore[0]) || !["1994","2018"].includes(shore[1]) ||
        !finite(shore[2], 0, 100))) return null;
    replay = {day, second, shore};
  }
  return {comparison, section, replay};
}

function validate(v: PublicView): PublicView | null {
  if (!v || !Array.isArray(v.target) || v.target.length !== 3 ||
      !v.target.every(n => finite(n,-100000,100000)) || !finite(v.tide,-15,35) ||
      !Array.isArray(v.scenarios) || new Set(v.scenarios).size !== v.scenarios.length ||
      !v.scenarios.every(id => ["ryder_dune","west_end_barriers","long_point_dike","east_end_corridor"].includes(id))) return null;
  const {target,tide,scenarios,feature,rain,orbit,datum,mode,flood,visibility,sky,captured,dataset} = v;
  if (dataset !== undefined && (typeof dataset !== "string" || !/^[a-f0-9]{12}$/.test(dataset))) return null;
  if (feature !== undefined && (typeof feature !== "string" || !/^[\w.:-]{1,100}$/.test(feature))) return null;
  if (rain !== undefined && !finite(rain,0,6)) return null;
  if (orbit !== undefined && (!Array.isArray(orbit) || orbit.length !== 3 ||
      !finite(orbit[0],1,36000) || !finite(orbit[1],-7,7) || !finite(orbit[2],0,Math.PI))) return null;
  if (datum !== undefined && !["NAVD88","MLW","MLLW"].includes(datum)) return null;
  if (mode !== undefined && !["realistic","condition","xray","bathy"].includes(mode)) return null;
  if (flood !== undefined && !["connected","mcfrm2030","mcfrm2050","mcfrm2070"].includes(flood)) return null;
  if (visibility !== undefined && (typeof visibility !== "string" || visibility.length !== layers.length || /[^01]/.test(visibility))) return null;
  if (sky !== undefined && (!Array.isArray(sky) || sky.length !== 5 ||
      typeof sky[0] !== "string" || !/^20\d\d-\d\d-\d\d$/.test(sky[0]) ||
      new Date(sky[0]).toISOString().slice(0,10) !== sky[0] || !finite(sky[1],0,24) ||
      !["clear","partly_cloudy","overcast","fog","rain","snow"].includes(sky[2]) ||
      !finite(sky[3],0,200) || !finite(sky[4],0,360))) return null;
  if (captured !== undefined && (typeof captured !== "string" || new Date(captured).toISOString() !== captured)) return null;
  const extra = extensions(v);
  return extra && {target,tide,scenarios,feature,rain,orbit,datum,mode,flood,visibility,sky,captured,dataset,...extra};
}

export function readView(url = new URL(location.href)): PublicView | null {
  const params = url.searchParams;
  const values = params.getAll("view");
  if (params.has("asset") || values.length !== 1 || values[0].length > 4096 || !values[0].startsWith("1.")) return null;
  try {
    const raw = atob(values[0].slice(2).replaceAll("-","+").replaceAll("_","/"));
    return validate(JSON.parse(new TextDecoder().decode(Uint8Array.from(raw, c => c.charCodeAt(0)))));
  } catch { return null; }
}

export function viewUrl(view: PublicView, base = new URL(location.href)): URL {
  const url = new URL(base.origin);
  url.pathname = base.pathname;
  const clean = validate({...view, dataset: dataset ?? view.dataset});
  if (!clean) throw new Error("This view is outside the supported range.");
  const bytes = new TextEncoder().encode(JSON.stringify(clean));
  if (bytes.length > 3000) throw new Error("View is too large to share.");
  url.searchParams.set("view","1."+btoa(String.fromCharCode(...bytes)).replaceAll("+","-").replaceAll("/","_").replace(/=+$/,""));
  return url;
}
