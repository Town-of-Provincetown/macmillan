import type { Datum, FloodMode, ScenarioId, VisualizationMode, WeatherKind } from "./types";

// Keep the order stable for v1. Only built-in, public layers can be shared.
export const layers = [
  "pierDeck", "substructure", "fingers", "marina", "westFloats", "watersheet",
  "buildings", "ferry", "utilities", "pierInfra", "vessels", "ccsBathy",
  "ccsVectors", "shore", "coastalStructures", "townBuildings", "landmarks",
  "roads", "canopy", "modernization", "femaZones", "adaptationBarriers",
  "emergencyRoutes", "townXray", "moorings", "eelgrass", "navAids", "vesselTraffic", "labels",
];

export interface PublicView {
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
  chapter?: number;
  captured?: string;
  comparison?: unknown;
  section?: unknown;
  replay?: unknown;
}

const finite = (v: unknown, min: number, max: number) =>
  typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;

function validate(v: PublicView): PublicView | null {
  if (!v || !Array.isArray(v.target) || v.target.length !== 3 ||
      !v.target.every(n => finite(n,-100000,100000)) || !finite(v.tide,-15,35) ||
      !Array.isArray(v.scenarios) || new Set(v.scenarios).size !== v.scenarios.length ||
      !v.scenarios.every(id => ["ryder_dune","west_end_barriers","long_point_dike","east_end_corridor"].includes(id))) return null;
  const {target,tide,scenarios,feature,rain,orbit,datum,mode,flood,visibility,sky,chapter,captured,comparison,section,replay} = v;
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
  if (chapter !== undefined && (!Number.isInteger(chapter) || !finite(chapter,0,4))) return null;
  if (captured !== undefined && (typeof captured !== "string" || new Date(captured).toISOString() !== captured)) return null;
  // Extension owners validate their own payload before applying it.
  return {target,tide,scenarios,feature,rain,orbit,datum,mode,flood,visibility,sky,chapter,captured,comparison,section,replay};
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
  const url = new URL(base.pathname,base.origin);
  const clean = validate(view);
  if (!clean) throw new Error("This view is outside the supported range.");
  const bytes = new TextEncoder().encode(JSON.stringify(clean));
  if (bytes.length > 3000) throw new Error("View is too large to share.");
  url.searchParams.set("view","1."+btoa(String.fromCharCode(...bytes)).replaceAll("+","-").replaceAll("/","_").replace(/=+$/,""));
  return url;
}
