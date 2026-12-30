import * as THREE from "three";
import { toNavd88, azDegToTownXZ } from "../core/coords";
import type { SceneContext } from "../core/scene";
import type { PierTextures } from "../core/textures";
import type { EnvState } from "../core/types";
import type { MacMillanPierBuild } from "../pier/buildMacMillanPier";
import type { WaterSurfaceController } from "../town/waterShader";
import { isFreshTimestamp, resolveServiceUrl } from "../core/catalog";

export const PIER_LAT = 42.0497;
export const PIER_LON = -70.1822;

const PVHM3_STAGEFLOW_URL = resolveServiceUrl(
  "water.observed",
  "https://api.water.noaa.gov/nwps/v1/gauges/pvhm3/stageflow"
);
const PVHM3_URL = PVHM3_STAGEFLOW_URL.replace(/\/stageflow$/i, "");
const OPEN_METEO_URL =
  resolveServiceUrl("wind.model", "https://api.open-meteo.com/v1/forecast") +
  "?latitude=42.0497&longitude=-70.1822" +
  "&current=temperature_2m,apparent_temperature,relative_humidity_2m,is_day,precipitation,rain,showers,snowfall,weather_code,cloud_cover,wind_speed_10m,wind_direction_10m,wind_gusts_10m,visibility" +
  "&temperature_unit=fahrenheit&wind_speed_unit=kn&timezone=America%2FNew_York";
const KPVC_METAR_URL = resolveServiceUrl(
  "wind.observed",
  "https://api.weather.gov/stations/KPVC/observations/latest"
);
const OPEN_METEO_MARINE_URL =
  resolveServiceUrl("water.waves", "https://marine-api.open-meteo.com/v1/marine") +
  "?latitude=42.0497&longitude=-70.1822" +
  "&current=wave_height,wave_direction,wave_period,swell_wave_height,swell_wave_direction,swell_wave_period";

/** Wind when nothing else is chosen. */
export const CALM_WIND_KT = 6;

export interface SolarPosition {
  altDeg: number;
  azDeg: number;
  sunriseHr: number;
  sunsetHr: number;
  tzAbbr: string;
  doy: number;
}

export interface PtownTimeParts {
  year: number;
  month: number;
  day: number;
  hourFloat: number;
  isoDate: string;
  tzAbbr: string;
}

export function getPtownNowParts(): PtownTimeParts {
  const now = new Date();
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZoneName: "short",
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value || "";
  const y = parseInt(get("year"), 10);
  const m = parseInt(get("month"), 10);
  const d = parseInt(get("day"), 10);
  let hr = parseInt(get("hour"), 10);
  if (hr === 24) hr = 0;
  const min = parseInt(get("minute"), 10);
  const tzAbbr = get("timeZoneName") || "ET";
  return {
    year: y,
    month: m,
    day: d,
    hourFloat: hr + min / 60,
    isoDate: `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
    tzAbbr,
  };
}

function getEasternOffsetHours(
  y: number,
  m: number,
  d: number
): { offsetHrs: number; tzAbbr: string } {
  const probe = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hour: "2-digit",
    hour12: false,
    timeZoneName: "short",
  }).formatToParts(probe);
  const hrNy = parseInt(parts.find((p) => p.type === "hour")?.value || "7", 10);
  const tzAbbr = parts.find((p) => p.type === "timeZoneName")?.value || "EST";
  return { offsetHrs: hrNy - 12, tzAbbr };
}

export function dateToDoy(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  const t0 = Date.UTC(y, 0, 0);
  const t1 = Date.UTC(y, m - 1, d);
  return Math.max(1, Math.min(365, Math.round((t1 - t0) / 86400000)));
}

export function doyToIso(year: number, doy: number): string {
  const dt = new Date(Date.UTC(year, 0, doy));
  return dt.toISOString().slice(0, 10);
}

export function fmtClockHr(hrFloat: number): string {
  const wrapped = ((hrFloat % 24) + 24) % 24;
  let h = Math.floor(wrapped);
  let m = Math.round((wrapped - h) * 60);
  if (m === 60) {
    m = 0;
    h = (h + 1) % 24;
  }
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function degToCompass(deg: number): string {
  const dirs = [
    "N",
    "NNE",
    "NE",
    "ENE",
    "E",
    "ESE",
    "SE",
    "SSE",
    "S",
    "SSW",
    "SW",
    "WSW",
    "W",
    "WNW",
    "NW",
    "NNW",
  ];
  return dirs[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16];
}

export function computeSolarPosition(isoDate: string, clockHour: number): SolarPosition {
  const [y, m, d] = isoDate.split("-").map(Number);
  const doy = dateToDoy(isoDate);
  const { offsetHrs, tzAbbr } = getEasternOffsetHours(y, m, d);
  const gamma = ((2 * Math.PI) / 365) * (doy - 1 + (clockHour - 12) / 24);
  const eqTime =
    229.18 *
    (0.000075 +
      0.001868 * Math.cos(gamma) -
      0.032077 * Math.sin(gamma) -
      0.014615 * Math.cos(2 * gamma) -
      0.040849 * Math.sin(2 * gamma));
  const decl =
    0.006918 -
    0.399912 * Math.cos(gamma) +
    0.070257 * Math.sin(gamma) -
    0.006758 * Math.cos(2 * gamma) +
    0.000907 * Math.sin(2 * gamma) -
    0.002697 * Math.cos(3 * gamma) +
    0.00148 * Math.sin(3 * gamma);
  const lat = (PIER_LAT * Math.PI) / 180;
  const tst =
    (((clockHour * 60 + eqTime + 4 * PIER_LON - 60 * offsetHrs) % 1440) + 1440) %
    1440;
  const ha = ((tst / 4 - 180) * Math.PI) / 180;
  const cosZen = Math.max(
    -1,
    Math.min(
      1,
      Math.sin(lat) * Math.sin(decl) +
        Math.cos(lat) * Math.cos(decl) * Math.cos(ha)
    )
  );
  const zen = Math.acos(cosZen);
  const altDeg = 90 - (zen * 180) / Math.PI;
  const q =
    (Math.acos(
      Math.max(
        -1,
        Math.min(
          1,
          (Math.sin(lat) * cosZen - Math.sin(decl)) /
            (Math.cos(lat) * Math.sin(zen) + 1e-9)
        )
      )
    ) *
      180) /
    Math.PI;
  const azDeg = ha > 0 ? (180 + q) % 360 : (180 - q + 360) % 360;

  const cosHa0 = Math.max(
    -1,
    Math.min(
      1,
      Math.cos((90.833 * Math.PI) / 180) / (Math.cos(lat) * Math.cos(decl)) -
        Math.tan(lat) * Math.tan(decl)
    )
  );
  const ha0Deg = (Math.acos(cosHa0) * 180) / Math.PI;
  const noonMin = 720 - 4 * PIER_LON - eqTime + 60 * offsetHrs;
  const sunriseHr = (noonMin - 4 * ha0Deg) / 60;
  const sunsetHr = (noonMin + 4 * ha0Deg) / 60;

  return { altDeg, azDeg, sunriseHr, sunsetHr, tzAbbr, doy };
}

async function fetchJsonWithTimeout(url: string, ms = 12000): Promise<unknown> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), ms);
  try {
    const r = await fetch(url, { signal: ac.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json();
  } finally {
    clearTimeout(timer);
  }
}

function wmoDescription(code: number): string {
  const map: Record<number, string> = {
    0: "Clear",
    1: "Mainly Clear",
    2: "Partly Cloudy",
    3: "Overcast",
    45: "Fog",
    48: "Rime Fog",
    51: "Light Drizzle",
    53: "Drizzle",
    55: "Dense Drizzle",
    61: "Light Rain",
    63: "Rain",
    65: "Heavy Rain",
    71: "Light Snow",
    73: "Snow",
    75: "Heavy Snow",
    80: "Rain Showers",
    81: "Showers",
    85: "Snow Showers",
    95: "Thunderstorm",
  };
  return (
    map[code] || "Weather code " + code
  );
}

function fmtEasternStamp(isoStr: string): string {
  const t = Date.parse(isoStr);
  if (!Number.isFinite(t)) return "--";
  return new Date(t).toLocaleString("en-US", {
    timeZone: "America/New_York",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

export interface EnvironmentController {
  state: EnvState;
  applyEnvironment: () => void;
  applySun: (hour: number) => void;
  applyDateIso: (iso: string) => void;
  applyWind: (knots: number, fromDeg: number) => void;
  setLivePinned: (pin: boolean) => void;
  refreshLiveConditions: () => Promise<void>;
  syncLiveClockOnly: () => void;
  isLivePinned: () => boolean;
  getNightBoost: () => number;
  updateFrame: (dt: number, tSec: number) => void;
}

export interface EnvironmentCallbacks {
  onLiveTideNAVD88: (waterLevelNAVD88: number, labelName: string) => void;
  onWindChange?: (windDirDeg: number, windKt: number) => void;
}

const SKY_DOME_VERTEX = /* glsl */ `
varying vec3 vWorldDir;
void main() {
  vWorldDir = position;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const SKY_DOME_FRAGMENT = /* glsl */ `
uniform vec3 uZenithColor;
uniform vec3 uHorizonColor;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uDayFactor;

varying vec3 vWorldDir;

void main() {
  vec3 dir = normalize(vWorldDir);
  float h = clamp(dir.y, 0.0, 1.0);
  vec3 col = mix(uHorizonColor, uZenithColor, pow(h, 0.58));

  // Subtle solar aureole near sun direction
  float sunCos = max(dot(dir, normalize(uSunDir)), 0.0);
  float sunGlow = pow(sunCos, 14.0) * 0.28 + pow(sunCos, 96.0) * 0.55;
  float haze = exp(-10.0 * h) * smoothstep(-0.06, 0.14, uSunDir.y);
  col += uSunColor * (sunGlow * uDayFactor + haze * sunCos * 0.18);

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export function createEnvironment(
  sceneCtx: SceneContext,
  pier: MacMillanPierBuild,
  water: WaterSurfaceController,
  textures: PierTextures,
  callbacks: EnvironmentCallbacks
): EnvironmentController {
  const { scene, camera, hemiLight } = sceneCtx;
  // Derive emissive masks from the dark-blue panes of the two 16m facades.
  // No per-window meshes or additional point lights.
  const windows = new Set<THREE.MeshStandardMaterial>();
  pier.pierRoot.traverse(obj => {
    if (!(obj instanceof THREE.Mesh)) return;
    for (const mat of Array.isArray(obj.material) ? obj.material : [obj.material]) {
      if (!(mat instanceof THREE.MeshStandardMaterial) || windows.has(mat)) continue;
      if (mat.map !== textures.eastFacade16m && mat.map !== textures.cedarWindows16m) continue;
      const canvas = mat.map.image as HTMLCanvasElement;
      const pixels = canvas.getContext("2d")!.getImageData(0,0,canvas.width,canvas.height).data;
      const mask = new Uint8Array(pixels.length);
      for (let i=0; i<pixels.length; i+=4) {
        if (pixels[i] === 30 && pixels[i+1] === 41 && pixels[i+2] === 59) mask.fill(255,i,i+4);
      }
      mat.emissiveMap = new THREE.DataTexture(mask,canvas.width,canvas.height);
      mat.emissiveMap.flipY = mat.map.flipY;
      mat.emissiveMap.minFilter = mat.emissiveMap.magFilter = THREE.LinearFilter;
      mat.emissiveMap.needsUpdate = true;
      mat.emissive.setHex(0xffbc79);
      mat.emissiveIntensity = 0;
      mat.needsUpdate = true;
      windows.add(mat);
    }
  });
  const initPtown = getPtownNowParts();

  const state: EnvState = {
    hour: 10.5,
    isoDate: initPtown.isoDate,
    windKt: CALM_WIND_KT,
    windDirDeg: 225,
  };

  // Full-horizon camera-anchored sky dome (spans beyond 64,000' peninsula)
  const skyDomeUniforms = {
    uZenithColor: { value: new THREE.Color(0x2d8fd5) },
    uHorizonColor: { value: new THREE.Color(0x9bd0f5) },
    uSunDir: { value: new THREE.Vector3(0.4, 0.7, 0.5).normalize() },
    uSunColor: { value: new THREE.Color(0xfff7ed) },
    uDayFactor: { value: 1.0 },
  };
  const skyDomeMat = new THREE.ShaderMaterial({
    uniforms: skyDomeUniforms,
    vertexShader: SKY_DOME_VERTEX,
    fragmentShader: SKY_DOME_FRAGMENT,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    toneMapped: true,
  });
  const skyDomeMesh = new THREE.Mesh(new THREE.SphereGeometry(56000, 32, 18), skyDomeMat);
  skyDomeMesh.name = "camera-sky-dome";
  skyDomeMesh.frustumCulled = false;
  skyDomeMesh.renderOrder = -10;
  scene.add(skyDomeMesh);

  // Camera-anchored Sun / Moon sky disc at 44,000 ft horizon distance
  const skyDiscMat = new THREE.MeshBasicMaterial({ color: 0xfffbeb, fog: false });
  const skyDiscMesh = new THREE.Mesh(new THREE.SphereGeometry(480, 16, 12), skyDiscMat);
  skyDiscMesh.frustumCulled = false;
  scene.add(skyDiscMesh);

  const sunDirVec = new THREE.Vector3();
  const sunColor = new THREE.Color();
  const zenithColor = new THREE.Color();
  const waterTintColor = new THREE.Color();
  let discVisible = true;
  let currentNightBoost = 0;

  function applyEnvironment(): void {
    const sol = computeSolarPosition(state.isoDate, state.hour);
    const alt = sol.altDeg;
    const [dx, dz] = azDegToTownXZ(sol.azDeg);
    const altClampedRad = (Math.max(4, alt) * Math.PI) / 180;

    sunDirVec
      .set(
        Math.cos(altClampedRad) * dx,
        Math.sin(altClampedRad),
        Math.cos(altClampedRad) * dz
      )
      .normalize();

    const dayF = Math.max(0, Math.min(1, (alt + 5) / 35));
    const goldenF = Math.max(0, 1 - Math.abs(alt - 5) / 11);

    const sky = new THREE.Color(0x071120);
    const daySky = new THREE.Color(0x9bd0f5).lerp(
      new THREE.Color(0x52b6f5),
      dayF * 0.25
    );
    sky.lerp(daySky, dayF);

    zenithColor.setHex(0x030914).lerp(new THREE.Color(0x1d70b8), dayF);

    if (goldenF > 0) {
      sky.lerp(new THREE.Color(state.hour < 12 ? 0xf9a9a0 : 0xff9b4d), goldenF * 0.55);
      zenithColor.lerp(new THREE.Color(0x6b4c7a), goldenF * 0.28);
    }

    const fogDensity = 0.000021 + goldenF * 0.000013;

    if (scene.background instanceof THREE.Color) {
      scene.background.copy(sky);
    }
    if (scene.fog instanceof THREE.FogExp2) {
      scene.fog.color.copy(sky);
      scene.fog.density = fogDensity;
    }

    // Three r174 physically-based irradiance scaling (PI factor vs legacy r128)
    const baseSun = (0.22 + Math.pow(dayF, 0.75) * 1.28) * 2.4;
    const sunIntensity = baseSun;
    sunColor.setHex(0xfff7ed).lerp(new THREE.Color(0xfdba74), goldenF * 0.55);
    sceneCtx.setSun(sunDirVec, sunColor, sunIntensity, 1400);

    hemiLight.intensity = (0.34 + dayF * 0.46) * 2.2;

    waterTintColor.setHex(0xffffff).multiplyScalar(0.28 + 0.72 * dayF);
    water.setSun(sunDirVec, sunColor, sunIntensity);
    water.setEnvironment({
      zenithColor,
      horizonColor: sky,
      fogColor: sky,
      fogDensity,
      waterTint: waterTintColor,
      dayFactor: dayF,
    });

    skyDomeUniforms.uZenithColor.value.copy(zenithColor);
    skyDomeUniforms.uHorizonColor.value.copy(sky);
    skyDomeUniforms.uSunDir.value.copy(sunDirVec);
    skyDomeUniforms.uSunColor.value.copy(sunColor);
    skyDomeUniforms.uDayFactor.value = dayF;

    // Night high-mast floodlights
    const nightBoost = Math.max(0, Math.min(1, (2 - alt) / 6));
    currentNightBoost = nightBoost;
    const windowEmissive = scene.userData.analysis ? 0 : 0.72 * nightBoost;
    windows.forEach(mat => { mat.emissiveIntensity = windowEmissive; });
    pier.nightLights.forEach((l) => {
      l.intensity = nightBoost * 1400;
    });

    discVisible = alt > -1;
    skyDiscMesh.visible = discVisible;
    if (discVisible) {
      skyDiscMat.color
        .setHex(0xfffbeb)
        .lerp(new THREE.Color(0xfb923c), goldenF * 0.65);
    }
  }

  function applySun(hour: number): void {
    state.hour = Math.max(0, Math.min(23.75, hour));
    applyEnvironment();
  }

  function applyDateIso(iso: string): void {
    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return;
    state.isoDate = iso;
    applyEnvironment();
  }

  function applyWind(knots: number, fromDeg: number): void {
    state.windKt = knots;
    state.windDirDeg = fromDeg;
    callbacks.onWindChange?.(fromDeg, knots);
  }

  let livePinned = false;
  let liveRefreshTimer: number | null = null;
  let liveClockTimer: number | null = null;
  let liveFetchSeq = 0;

  function syncLiveClockOnly(): void {
    const pt = getPtownNowParts();
    const liveClock = document.getElementById("live-clock");
    if (liveClock) {
      liveClock.textContent = `${pt.isoDate} ${fmtClockHr(pt.hourFloat)} ${pt.tzAbbr}`;
    }
  }

  async function refreshLiveConditions(): Promise<void> {
    const seq = ++liveFetchSeq;
    const tideOut = document.getElementById("live-tide-readout");
    const wxOut = document.getElementById("live-wx-readout");
    const kpvcOut = document.getElementById("live-kpvc-readout");
    const swellOut = document.getElementById("live-swell-readout");
    if (tideOut) tideOut.textContent = "Querying PVHM3…";
    if (wxOut) wxOut.textContent = "Querying harbor wx…";
    if (kpvcOut) kpvcOut.textContent = "Querying KPVC…";
    if (swellOut) swellOut.textContent = "Querying swell…";

    const [gaugeRes, stageRes, wxRes, kpvcRes, marineRes] = await Promise.allSettled([
      fetchJsonWithTimeout(PVHM3_URL, 10000),
      fetchJsonWithTimeout(PVHM3_STAGEFLOW_URL, 7000),
      fetchJsonWithTimeout(OPEN_METEO_URL, 10000),
      fetchJsonWithTimeout(KPVC_METAR_URL, 8000),
      fetchJsonWithTimeout(OPEN_METEO_MARINE_URL, 10000),
    ]);
    if (!livePinned || seq !== liveFetchSeq) return;

    interface GaugeResponse {
      status?: { observed?: { primary?: unknown; validTime?: string } };
      datums?: { vertical?: { value?: Array<{ abbrev?: string; value?: unknown }> } };
    }
    interface StageResponse {
      observed?: { data?: Array<{ primary?: unknown }> };
    }
    interface OpenMeteoResponse {
      current?: {
        weather_code: number;
        rain: number;
        snowfall: number;
        cloud_cover: number;
        visibility: number;
        wind_speed_10m: number;
        wind_gusts_10m: number;
        wind_direction_10m: number;
        temperature_2m: number;
      };
    }
    interface KpvcQuantity {
      unitCode?: string;
      value?: number | null;
    }
    interface KpvcMetarResponse {
      properties?: {
        timestamp?: string;
        textDescription?: string;
        temperature?: KpvcQuantity;
        windDirection?: KpvcQuantity;
        windSpeed?: KpvcQuantity;
        windGust?: KpvcQuantity;
        barometricPressure?: KpvcQuantity;
        visibility?: KpvcQuantity;
      };
    }
    interface OpenMeteoMarineResponse {
      current?: {
        wave_height?: number;
        wave_direction?: number;
        wave_period?: number;
        swell_wave_height?: number;
        swell_wave_direction?: number;
        swell_wave_period?: number;
      };
    }

    if (
      gaugeRes.status === "fulfilled" &&
      (gaugeRes.value as GaugeResponse)?.status?.observed
    ) {
      const g = gaugeRes.value as GaugeResponse;
      const obs = g.status!.observed!;
      const mllwVal = Number(obs.primary);
      const validMs = Date.parse(obs.validTime || "");
      if (!isFreshTimestamp("water.observed", validMs) || !navigator.onLine) {
        if (tideOut) tideOut.textContent = "Stale or undated tide · level unchanged";
      } else if (obs.primary != null && Number.isFinite(mllwVal) && mllwVal > -50) {
        const valNAVD88 = toNavd88(mllwVal, "MLLW");
        let trendTxt = "";
        if (
          stageRes.status === "fulfilled" &&
          Array.isArray((stageRes.value as StageResponse)?.observed?.data)
        ) {
          const validPts = (stageRes.value as StageResponse).observed!.data!.filter(
            (p) => Number.isFinite(Number(p.primary)) && Number(p.primary) > -50
          );
          if (validPts.length >= 6) {
            const pLast = Number(validPts[validPts.length - 1].primary);
            const pPrev = Number(
              validPts[Math.max(0, validPts.length - 6)].primary
            );
            const diff = pLast - pPrev;
            trendTxt = diff > 0.06 ? " ↗" : diff < -0.06 ? " ↘" : " →";
          }
        }
        document
          .querySelectorAll("#tide-presets button")
          .forEach((b) => b.setAttribute("aria-pressed", "false"));
        callbacks.onLiveTideNAVD88(valNAVD88, "PVHM3 · " + fmtEasternStamp(obs.validTime!));
        if (tideOut) {
          tideOut.textContent = `${mllwVal >= 0 ? "+" : ""}${mllwVal.toFixed(2)}' MLLW${trendTxt} (${fmtEasternStamp(obs.validTime || "")})`;
        }
      } else if (tideOut) {
        tideOut.textContent = "PVHM3 value invalid";
      }
    } else if (tideOut) {
      tideOut.textContent = "PVHM3 unavailable";
    }

    let kpvcWindKt: number | null = null;
    let kpvcWindDir: number | null = null;
    if (
      kpvcRes.status === "fulfilled" &&
      (kpvcRes.value as KpvcMetarResponse)?.properties &&
      isFreshTimestamp(
        "wind.observed",
        Date.parse((kpvcRes.value as KpvcMetarResponse).properties?.timestamp ?? "")
      )
    ) {
      const p = (kpvcRes.value as KpvcMetarResponse).properties!;
      const parts: string[] = [];
      const tempC = p.temperature?.value;
      if (tempC !== null && tempC !== undefined && Number.isFinite(Number(tempC))) {
        parts.push(`${Math.round((Number(tempC) * 9) / 5 + 32)}°F`);
      }
      if (p.textDescription) {
        parts.push(p.textDescription);
      }
      const rawWs = p.windSpeed?.value;
      const rawWd = p.windDirection?.value;
      if (rawWs !== null && rawWs !== undefined && Number.isFinite(Number(rawWs))) {
        const unit = String(p.windSpeed?.unitCode || "");
        const mult = unit.includes("km_h")
          ? 0.539957
          : unit.includes("m_s")
          ? 1.94384
          : 1.0;
        kpvcWindKt = Number(rawWs) * mult;
        if (rawWd !== null && rawWd !== undefined && Number.isFinite(Number(rawWd))) {
          kpvcWindDir = Number(rawWd);
        }
        if (kpvcWindKt < 1.5) {
          parts.push("Calm");
        } else {
          parts.push(
            `${Math.round(kpvcWindKt)} kt${kpvcWindDir !== null ? ` ${degToCompass(kpvcWindDir)}` : ""}`
          );
        }
      } else {
        parts.push("Calm/VRB");
      }
      const baroPa = p.barometricPressure?.value;
      if (baroPa !== null && baroPa !== undefined && Number.isFinite(Number(baroPa))) {
        parts.push(`${Math.round(Number(baroPa) / 100)} mb`);
      }
      if (kpvcOut) {
        kpvcOut.textContent = parts.length ? parts.join(" · ") : "KPVC active";
      }
    } else if (kpvcOut) {
      kpvcOut.textContent = "KPVC METAR unavailable";
    }

    if (
      wxRes.status === "fulfilled" &&
      (wxRes.value as OpenMeteoResponse)?.current
    ) {
      const c = (wxRes.value as OpenMeteoResponse).current!;
      const wspd = Number(c.wind_speed_10m);
      const wgust = Number(c.wind_gusts_10m);
      const wdir = Number(c.wind_direction_10m);
      applyWind(
        Number.isFinite(wspd) ? wspd : kpvcWindKt ?? 6,
        Number.isFinite(wdir) ? wdir : kpvcWindDir ?? 225
      );
      const gustStr =
        Number.isFinite(wgust) && wgust > wspd + 3 ? ` G${Math.round(wgust)}` : "";
      const tempStr = Number.isFinite(Number(c.temperature_2m))
        ? `${Math.round(c.temperature_2m)}°F`
        : "";
      if (wxOut) {
        wxOut.textContent = `${wmoDescription(c.weather_code)} ${tempStr} · ${Math.round(wspd)} kt${gustStr} ${degToCompass(wdir)}`.trim();
      }
    } else {
      if (kpvcWindKt !== null && kpvcWindDir !== null) {
        applyWind(kpvcWindKt, kpvcWindDir);
      }
      if (wxOut) {
        wxOut.textContent = "Weather feed unavailable";
      }
    }

    if (
      marineRes.status === "fulfilled" &&
      (marineRes.value as OpenMeteoMarineResponse)?.current
    ) {
      const m = (marineRes.value as OpenMeteoMarineResponse).current!;
      const wH = Number(m.wave_height);
      const wD = Number(m.wave_direction);
      const wP = Number(m.wave_period);
      const sH = Number(m.swell_wave_height);
      const sD = Number(m.swell_wave_direction);
      const sP = Number(m.swell_wave_period);

      const segs: string[] = [];
      if (Number.isFinite(wH)) {
        const ft = wH * 3.28084;
        const dir = Number.isFinite(wD) ? ` ${degToCompass(wD)}` : "";
        const per = Number.isFinite(wP) ? ` @ ${wP.toFixed(0)}s` : "";
        segs.push(`Sea ${ft.toFixed(1)}'${per}${dir}`);
      }
      if (Number.isFinite(sH)) {
        const sft = sH * 3.28084;
        const sdir = Number.isFinite(sD) ? ` ${degToCompass(sD)}` : "";
        const sper = Number.isFinite(sP) ? ` @ ${sP.toFixed(0)}s` : "";
        segs.push(`Swell ${sft.toFixed(1)}'${sper}${sdir}`);
      }
      if (swellOut) {
        swellOut.textContent = segs.length ? segs.join(" · ") : "Open-Meteo Marine active";
      }
    } else if (swellOut) {
      swellOut.textContent = "Offshore swell unavailable";
    }
  }

  function setLivePinned(pin: boolean): void {
    livePinned = !!pin;
    const btn = document.getElementById("btn-live");
    const sub = document.getElementById("live-btn-sub");
    const pill = document.getElementById("live-pill");
    const statusBox = document.getElementById("live-status");

    btn?.setAttribute("aria-pressed", String(livePinned));
    if (statusBox) statusBox.hidden = !livePinned;
    if (pill) pill.textContent = livePinned ? "On" : "Off";
    if (sub) {
      sub.textContent = livePinned
        ? "Station clock · see observation times"
        : "Use conditions at the pier now";
    }

    if (liveRefreshTimer !== null) {
      clearInterval(liveRefreshTimer);
      liveRefreshTimer = null;
    }
    if (liveClockTimer !== null) {
      clearInterval(liveClockTimer);
      liveClockTimer = null;
    }

    if (livePinned) {
      syncLiveClockOnly();
      void refreshLiveConditions();
      liveClockTimer = window.setInterval(() => {
        if (livePinned && !document.hidden) syncLiveClockOnly();
      }, 30000);
      liveRefreshTimer = window.setInterval(() => {
        if (livePinned && !document.hidden) {
          syncLiveClockOnly();
          void refreshLiveConditions();
        }
      }, 300000);
    }
  }

  function updateFrame(_dt: number, tSec: number): void {
    const camPos = camera.position;
    const windowEmissive = scene.userData.analysis ? 0 : 0.72 * currentNightBoost;
    windows.forEach(mat => { mat.emissiveIntensity = windowEmissive; });

    // Anchor sky dome & sun disc around camera so atmospheric horizon holds across 64,000'
    skyDomeMesh.position.set(camPos.x, 0, camPos.z);
    if (discVisible) {
      skyDiscMesh.position.copy(camPos).addScaledVector(sunDirVec, 44000);
    }

    // Update GPU ocean waves & wind direction uniformly
    water.setWind(state.windDirDeg, state.windKt, tSec);
  }

  return {
    state,
    applyEnvironment,
    applySun,
    applyDateIso,
    applyWind,
    setLivePinned,
    refreshLiveConditions,
    syncLiveClockOnly,
    isLivePinned: () => livePinned,
    getNightBoost: () => currentNightBoost,
    updateFrame,
  };
}
