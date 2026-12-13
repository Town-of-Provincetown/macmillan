import * as THREE from "three";
import { pierLocalToTown, townXZToLonLat } from "./coords";
import { percentile } from "./benchmark";
import type { SceneContext } from "./scene";

export type LandmarkId = "pier_head" | "pier_shore" | "waterfront_ref";

export type WorldBenchPhase =
  | "globe"
  | "approach"
  | "blend"
  | "local_zoom"
  | "local_pan"
  | "reverse";

export interface CanonicalLandmark {
  id: LandmarkId;
  label: string;
  townXYZ: [number, number, number];
  lngLat: [number, number];
}

const PIER_HEAD_XYZ = pierLocalToTown(130, 12, 1245);
const PIER_SHORE_XYZ = pierLocalToTown(0, 10, 291.05);
// Canonical Town Hall anchor from public/data/buildings/landmarks.json ("town_hall")
const WATERFRONT_REF_XYZ: [number, number, number] = [-895.49, 8.6, -95.09];

export const CANONICAL_LANDMARKS: readonly CanonicalLandmark[] = [
  {
    id: "pier_head",
    label: "MacMillan Pier T-Head",
    townXYZ: PIER_HEAD_XYZ,
    lngLat: townXZToLonLat(PIER_HEAD_XYZ[0], PIER_HEAD_XYZ[2]),
  },
  {
    id: "pier_shore",
    label: "MacMillan Pier Shore End",
    townXYZ: PIER_SHORE_XYZ,
    lngLat: townXZToLonLat(PIER_SHORE_XYZ[0], PIER_SHORE_XYZ[2]),
  },
  {
    id: "waterfront_ref",
    label: "Ryder Street / Town Hall Reference",
    townXYZ: WATERFRONT_REF_XYZ,
    lngLat: townXZToLonLat(WATERFRONT_REF_XYZ[0], WATERFRONT_REF_XYZ[2]),
  },
];

const CANONICAL_PHASES: readonly WorldBenchPhase[] = [
  "globe",
  "approach",
  "blend",
  "local_zoom",
  "local_pan",
  "reverse",
];

export interface PxPoint {
  x: number;
  y: number;
}

export interface LandmarkAlignment {
  beforePx: PxPoint | null;
  afterPx: PxPoint | null;
  driftPx: number | null;
  scaleRatio: number | null;
  bearingDiffDeg: number | null;
}

export interface WorldFrameSummary {
  count: number;
  medianFPS: number | null;
  p95IntervalMs: number | null;
  longestStallMs: number | null;
  calls?: number | null;
  triangles?: number | null;
}

export interface WorldBenchMarks {
  navigation: number;
  firstInteractiveGlobe: number | null;
  inputStart: number | null;
  lastMapFrame: number | null;
  firstControllableLocal: number | null;
  settledView: number | null;
}

export interface WorldTransfersReport {
  documentBytes: number;
  appBytes: number;
  localImageryBytes: number;
  externalBytes: number;
  initialGlobeBytes: number;
  totalBytes: number;
  resourceCount: number;
}

export interface WorldMemoryReport {
  jsHeapBytes: number | null;
  estimatedGpuTextureBytes: number;
  estimatedGpuBufferBytes: number;
  texturesCount: number | null;
  geometriesCount: number | null;
  unavailable: string[];
}

export interface WorldRunReport {
  marks: WorldBenchMarks;
  timingBreakdown: {
    intentionalAnimationMs: number;
    loadingAndStallMs: number | null;
  };
  frames: {
    count: number;
    medianFPS: number | null;
    p95IntervalMs: number | null;
    longestStallMs: number | null;
    early: WorldFrameSummary;
    late: WorldFrameSummary;
    byPhase: Record<string, WorldFrameSummary>;
  };
  alignment: Record<LandmarkId, LandmarkAlignment>;
  transfers: WorldTransfersReport;
  memory: WorldMemoryReport;
  resets: number;
  visited: { globe: boolean; local: boolean };
  gpu: string;
  software: boolean;
  viewport: [number, number];
  dpr: number;
  renderRatio: number;
  lodMode: "progressive" | "full";
  userAgent: string;
}

interface SampledFrame {
  phase: string;
  renderer: "globe" | "local";
  dt: number;
  calls?: number;
  triangles?: number;
}

export interface WorldBenchmarkMonitor {
  begin(phase: string): void;
  markFirstInteractiveGlobe(): void;
  markInputStart(): void;
  markLastMapFrame(): void;
  beginFlyTo(): void;
  endFlyTo(): void;
  onGlobeRender(
    isMoving: boolean,
    projectFn?: (lngLat: [number, number]) => PxPoint,
  ): void;
  onGlobeIdle(): void;
  attachGlobeCanvas(canvas: HTMLCanvasElement): void;
  detachGlobeCanvas(canvas: HTMLCanvasElement): void;
  registerExternalTexture(id: string, width: number, height: number): void;
  unregisterExternalTexture(id: string): void;
  unregisterExternalTexturesByPrefix(prefix: string): void;
  captureBeforeAlignment(projectFn: (lngLat: [number, number]) => PxPoint): void;
  attachScene(sceneCtx: SceneContext): void;
  onLocalFrame(
    sceneCtx: SceneContext,
    opts?: { approachActive?: boolean; behindWorld?: boolean },
  ): void;
  onLocalPaused(): void;
  report(): WorldRunReport;
}

let activeMonitor: WorldBenchmarkMonitor | undefined;

export function isWorldBenchmarkEnabled(): boolean {
  return new URLSearchParams(location.search).get("worldBenchmark") === "1";
}

export function getWorldBenchmark(): WorldBenchmarkMonitor | undefined {
  return activeMonitor;
}

export function resetWorldBenchmarkForTests(): void {
  activeMonitor = undefined;
}

function wrapDeg180(deg: number): number {
  let d = ((deg + 180) % 360 + 360) % 360 - 180;
  if (d === -180) d = 180;
  return d;
}

function summarizeFrames(rows: SampledFrame[]): WorldFrameSummary {
  const dts = rows.map((r) => r.dt);
  const med = percentile(dts, 0.5);
  const medianFPS = med && med > 0 ? 1000 / med : null;
  const p95IntervalMs = percentile(dts, 0.95);
  const longestStallMs = dts.length ? Math.max(...dts) : null;
  const callRows = rows.map((r) => r.calls).filter((v): v is number => typeof v === "number");
  const triRows = rows.map((r) => r.triangles).filter((v): v is number => typeof v === "number");
  const summary: WorldFrameSummary = {
    count: rows.length,
    medianFPS,
    p95IntervalMs,
    longestStallMs,
  };
  if (callRows.length > 0) summary.calls = percentile(callRows, 0.5);
  if (triRows.length > 0) summary.triangles = percentile(triRows, 0.5);
  return summary;
}

function computeTransfers(initialGlobeBytesSnapshot: number): WorldTransfersReport {
  let documentBytes = 0;
  for (const nav of performance.getEntriesByType("navigation")) {
    documentBytes += (nav as PerformanceNavigationTiming).transferSize || 0;
  }

  let appBytes = 0;
  let localImageryBytes = 0;
  let externalBytes = 0;
  const resources = performance.getEntriesByType("resource") as PerformanceResourceTiming[];

  for (const entry of resources) {
    const bytes = entry.transferSize || 0;
    let url: URL;
    try {
      url = new URL(entry.name, location.href);
    } catch {
      externalBytes += bytes;
      continue;
    }
    if (url.origin !== location.origin) {
      externalBytes += bytes;
    } else if (
      /\/data\/(earth|terrain|imagery)\//.test(url.pathname) ||
      (url.pathname.includes("/data/") && /\.(webp|jpg|jpeg|png)$/i.test(url.pathname))
    ) {
      localImageryBytes += bytes;
    } else {
      appBytes += bytes;
    }
  }

  const totalBytes = documentBytes + appBytes + localImageryBytes + externalBytes;
  return {
    documentBytes,
    appBytes,
    localImageryBytes,
    externalBytes,
    initialGlobeBytes: initialGlobeBytesSnapshot,
    totalBytes,
    resourceCount: resources.length,
  };
}

function estimateSceneGpuMemory(scene: THREE.Scene, csmLights?: THREE.Light[]): {
  textureBytes: number;
  bufferBytes: number;
} {
  const seenTextures = new Set<THREE.Texture>();
  const seenGeometries = new Set<THREE.BufferGeometry>();
  const seenRenderTargets = new Set<THREE.WebGLRenderTarget>();

  const collectTexture = (tex: unknown) => {
    if (tex instanceof THREE.Texture) seenTextures.add(tex);
  };

  collectTexture(scene.background);
  collectTexture(scene.environment);

  const texProps = [
    "map",
    "normalMap",
    "roughnessMap",
    "metalnessMap",
    "aoMap",
    "emissiveMap",
    "alphaMap",
    "bumpMap",
    "displacementMap",
    "lightMap",
    "envMap",
    "specularMap",
  ] as const;

  const inspectMaterial = (mat: THREE.Material) => {
    const rec = mat as unknown as Record<string, unknown>;
    for (const prop of texProps) {
      collectTexture(rec[prop]);
    }
    const uniforms = rec.uniforms as Record<string, { value?: unknown }> | undefined;
    if (uniforms && typeof uniforms === "object") {
      for (const u of Object.values(uniforms)) {
        if (u && u.value instanceof THREE.Texture) seenTextures.add(u.value);
      }
    }
  };

  scene.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry instanceof THREE.BufferGeometry) {
      seenGeometries.add(mesh.geometry);
    }
    if (mesh.material) {
      if (Array.isArray(mesh.material)) {
        for (const m of mesh.material) inspectMaterial(m);
      } else {
        inspectMaterial(mesh.material);
      }
    }
    const light = obj as THREE.Light;
    if (light.shadow?.map) {
      seenRenderTargets.add(light.shadow.map);
    }
  });

  if (csmLights) {
    for (const l of csmLights) {
      if (l.shadow?.map) seenRenderTargets.add(l.shadow.map);
    }
  }

  let textureBytes = 0;
  for (const tex of seenTextures) {
    const img = tex.image as { width?: number; height?: number; videoWidth?: number; videoHeight?: number } | undefined;
    const w = img?.width ?? img?.videoWidth ?? 0;
    const h = img?.height ?? img?.videoHeight ?? 0;
    if (w > 0 && h > 0) {
      const hasMips =
        tex.generateMipmaps &&
        tex.minFilter !== THREE.NearestFilter &&
        tex.minFilter !== THREE.LinearFilter;
      textureBytes += Math.round(w * h * 4 * (hasMips ? 1.333 : 1));
    }
  }
  for (const rt of seenRenderTargets) {
    if (rt.width > 0 && rt.height > 0) {
      textureBytes += rt.width * rt.height * 4;
    }
  }

  let bufferBytes = 0;
  for (const geo of seenGeometries) {
    for (const attr of Object.values(geo.attributes)) {
      const arr = (attr as THREE.BufferAttribute | THREE.InterleavedBufferAttribute)?.array as
        | { byteLength?: number }
        | undefined;
      if (arr && typeof arr.byteLength === "number") {
        bufferBytes += arr.byteLength;
      }
    }
    if (geo.index?.array && typeof geo.index.array.byteLength === "number") {
      bufferBytes += geo.index.array.byteLength;
    }
  }

  scene.traverse((obj) => {
    const inst = obj as THREE.InstancedMesh;
    if (inst.isInstancedMesh) {
      const matArr = inst.instanceMatrix?.array as { byteLength?: number } | undefined;
      if (matArr && typeof matArr.byteLength === "number") {
        bufferBytes += matArr.byteLength;
      }
      const colArr = inst.instanceColor?.array as { byteLength?: number } | undefined;
      if (colArr && typeof colArr.byteLength === "number") {
        bufferBytes += colArr.byteLength;
      }
    }
  });

  return { textureBytes, bufferBytes };
}

export function startWorldBenchmark(): WorldBenchmarkMonitor | undefined {
  if (!isWorldBenchmarkEnabled()) return undefined;
  if (activeMonitor) return activeMonitor;

  const marks: WorldBenchMarks = {
    navigation: 0,
    firstInteractiveGlobe: null,
    inputStart: null,
    lastMapFrame: null,
    firstControllableLocal: null,
    settledView: null,
  };

  let phase: string = "globe";
  const frames: SampledFrame[] = [];
  let prevGlobeMs = 0;
  let prevLocalMs = 0;
  let resets = 0;
  let visitedGlobe = false;
  let visitedLocal = false;
  let initialGlobeBytes = 0;

  // Animation vs stall accounting (SPEC §4.7)
  let flyToActive = false;
  let flyToLastFrameMs = 0;
  let intentionalAnimationMs = 0;
  let transitionStallExcessMs = 0;
  let sawLocalApproach = false;

  // Alignment state (primary globe -> local handoff)
  const beforePx: Partial<Record<LandmarkId, PxPoint>> = {};
  const afterPx: Partial<Record<LandmarkId, PxPoint>> = {};
  let alignmentCapturedAfter = false;

  // GPU / Scene state
  let attachedScene: SceneContext | null = null;
  let detectedGpu = "";
  let detectedSoftware = false;
  const watchedCanvases = new WeakSet<HTMLCanvasElement>();
  const ignoredLostCanvases = new WeakSet<HTMLCanvasElement>();
  const externalTextures = new Map<string, number>();

  const projVec = new THREE.Vector3();

  document.addEventListener("visibilitychange", () => {
    prevGlobeMs = 0;
    prevLocalMs = 0;
  });

  const monitor: WorldBenchmarkMonitor = {
    begin(nextPhase: string) {
      phase = nextPhase;
    },

    markFirstInteractiveGlobe() {
      if (marks.firstInteractiveGlobe !== null) return;
      marks.firstInteractiveGlobe = performance.now();
      initialGlobeBytes = computeTransfers(0).totalBytes;
    },

    markInputStart() {
      if (marks.inputStart !== null) return;
      marks.inputStart = performance.now();
    },

    markLastMapFrame() {
      if (marks.lastMapFrame === null) {
        marks.lastMapFrame = performance.now();
      }
      if (flyToActive) this.endFlyTo();
    },

    beginFlyTo() {
      this.markInputStart();
      if (phase === "globe") phase = "approach";
      flyToActive = true;
      flyToLastFrameMs = performance.now();
    },

    endFlyTo() {
      if (!flyToActive) return;
      const now = performance.now();
      const dt = now - flyToLastFrameMs;
      if (dt > 0 && dt <= 100) {
        intentionalAnimationMs += dt;
      }
      flyToActive = false;
      flyToLastFrameMs = 0;
    },

    onGlobeRender(isMoving: boolean, projectFn?: (lngLat: [number, number]) => PxPoint) {
      visitedGlobe = true;
      const now = performance.now();

      if (marks.lastMapFrame === null && projectFn) {
        this.captureBeforeAlignment(projectFn);
      }

      if (flyToActive) {
        const flyDt = now - flyToLastFrameMs;
        flyToLastFrameMs = now;
        if (flyDt > 0 && flyDt <= 100) {
          intentionalAnimationMs += flyDt;
        }
        if (flyDt > 50 && flyDt <= 100 && marks.inputStart !== null && marks.settledView === null) {
          transitionStallExcessMs += Math.max(0, flyDt - 16.67);
        }
      }

      if (prevGlobeMs > 0) {
        const dt = now - prevGlobeMs;
        if (isMoving || flyToActive || dt <= 250) {
          frames.push({ phase, renderer: "globe", dt });
        }
      }
      prevGlobeMs = now;
    },

    onGlobeIdle() {
      prevGlobeMs = 0;
    },

    attachGlobeCanvas(canvas: HTMLCanvasElement) {
      if (!watchedCanvases.has(canvas)) {
        watchedCanvases.add(canvas);
        canvas.addEventListener("webglcontextlost", () => {
          if (!ignoredLostCanvases.has(canvas)) resets++;
        });
      }
      if (!detectedGpu) {
        try {
          const gl =
            canvas.getContext("webgl2") ||
            canvas.getContext("webgl") ||
            (canvas.getContext("experimental-webgl") as WebGLRenderingContext | null);
          const dbg = gl?.getExtension("WEBGL_debug_renderer_info");
          if (gl && dbg) {
            detectedGpu = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || "");
            detectedSoftware = /swiftshader|llvmpipe|softpipe/i.test(detectedGpu);
          }
        } catch {
          // Context info unavailable
        }
      }
    },

    detachGlobeCanvas(canvas: HTMLCanvasElement) {
      ignoredLostCanvases.add(canvas);
    },

    registerExternalTexture(id: string, width: number, height: number) {
      if (width > 0 && height > 0) {
        externalTextures.set(id, width * height * 4);
      }
    },

    unregisterExternalTexture(id: string) {
      externalTextures.delete(id);
    },

    unregisterExternalTexturesByPrefix(prefix: string) {
      for (const key of externalTextures.keys()) {
        if (key.startsWith(prefix)) externalTextures.delete(key);
      }
    },

    captureBeforeAlignment(projectFn: (lngLat: [number, number]) => PxPoint) {
      if (alignmentCapturedAfter) return;
      for (const lm of CANONICAL_LANDMARKS) {
        const pt = projectFn(lm.lngLat);
        beforePx[lm.id] = { x: pt.x, y: pt.y };
      }
    },

    attachScene(sceneCtx: SceneContext) {
      attachedScene = sceneCtx;
      detectedGpu = sceneCtx.gpuRenderer || detectedGpu;
      detectedSoftware = sceneCtx.isSoftwareRenderer;
      const canvas = sceneCtx.renderer.domElement;
      if (!watchedCanvases.has(canvas)) {
        watchedCanvases.add(canvas);
        canvas.addEventListener("webglcontextlost", () => {
          resets++;
        });
      }
    },

    onLocalFrame(sceneCtx: SceneContext, opts?: { approachActive?: boolean; behindWorld?: boolean }) {
      attachedScene = sceneCtx;
      visitedLocal = true;
      const now = performance.now();
      const approachActive = Boolean(opts?.approachActive);
      const behindWorld = Boolean(opts?.behindWorld);
      if (approachActive) sawLocalApproach = true;

      if (marks.firstControllableLocal === null && !behindWorld) {
        marks.firstControllableLocal = now;
        if (phase === "approach" || phase === "globe") {
          phase = "blend";
        }
      }

      if (!alignmentCapturedAfter && !behindWorld) {
        alignmentCapturedAfter = true;
        sceneCtx.camera.updateMatrixWorld();
        for (const lm of CANONICAL_LANDMARKS) {
          projVec.set(lm.townXYZ[0], lm.townXYZ[1], lm.townXYZ[2]).project(sceneCtx.camera);
          afterPx[lm.id] = {
            x: ((projVec.x + 1) * 0.5) * innerWidth,
            y: ((1 - projVec.y) * 0.5) * innerHeight,
          };
        }
      }

      if (prevLocalMs > 0) {
        const dt = now - prevLocalMs;
        if (dt > 50 && marks.inputStart !== null && marks.settledView === null) {
          transitionStallExcessMs += Math.max(0, dt - 16.67);
        }
        const { calls, triangles } = sceneCtx.renderer.info.render;
        frames.push({
          phase,
          renderer: "local",
          dt,
          calls,
          triangles,
        });
      }
      prevLocalMs = now;

      if (
        marks.settledView === null &&
        marks.firstControllableLocal !== null &&
        !approachActive &&
        !sceneCtx.controls.isInteracting() &&
        (!sawLocalApproach || now > marks.firstControllableLocal)
      ) {
        marks.settledView = now;
        if (phase === "blend" || phase === "approach") {
          phase = "local_zoom";
        }
      }
    },

    onLocalPaused() {
      prevLocalMs = 0;
    },

    report(): WorldRunReport {
      const fifth = Math.ceil(frames.length / 5);
      const allSummary = summarizeFrames(frames);
      const early = summarizeFrames(frames.slice(0, fifth));
      const late = summarizeFrames(frames.length ? frames.slice(-fifth) : []);

      const phaseNames = new Set<string>(CANONICAL_PHASES);
      for (const f of frames) phaseNames.add(f.phase);
      const byPhase: Record<string, WorldFrameSummary> = {};
      for (const name of phaseNames) {
        byPhase[name] = summarizeFrames(frames.filter((f) => f.phase === name));
      }

      const bHead = beforePx.pier_head ?? null;
      const bShore = beforePx.pier_shore ?? null;
      const aHead = afterPx.pier_head ?? null;
      const aShore = afterPx.pier_shore ?? null;

      let scaleRatio: number | null = null;
      let bearingDiffDeg: number | null = null;
      if (bHead && bShore && aHead && aShore) {
        const distBefore = Math.hypot(bHead.x - bShore.x, bHead.y - bShore.y);
        const distAfter = Math.hypot(aHead.x - aShore.x, aHead.y - aShore.y);
        if (distBefore > 0) scaleRatio = distAfter / distBefore;
        const angBefore = (Math.atan2(bHead.y - bShore.y, bHead.x - bShore.x) * 180) / Math.PI;
        const angAfter = (Math.atan2(aHead.y - aShore.y, aHead.x - aShore.x) * 180) / Math.PI;
        bearingDiffDeg = wrapDeg180(angAfter - angBefore);
      }

      const alignment = {} as Record<LandmarkId, LandmarkAlignment>;
      for (const lm of CANONICAL_LANDMARKS) {
        const b = beforePx[lm.id] ?? null;
        const a = afterPx[lm.id] ?? null;
        alignment[lm.id] = {
          beforePx: b,
          afterPx: a,
          driftPx: b && a ? Math.hypot(a.x - b.x, a.y - b.y) : null,
          scaleRatio,
          bearingDiffDeg,
        };
      }

      const unavailable: string[] = [];
      const jsHeapBytes =
        (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ??
        null;
      if (jsHeapBytes === null) unavailable.push("jsHeapBytes");

      let externalGpuTextureBytes = 0;
      for (const bytes of externalTextures.values()) externalGpuTextureBytes += bytes;

      let estimatedGpuTextureBytes = externalGpuTextureBytes;
      let estimatedGpuBufferBytes = 0;
      let texturesCount: number | null = null;
      let geometriesCount: number | null = null;

      if (attachedScene) {
        texturesCount = attachedScene.renderer.info.memory.textures;
        geometriesCount = attachedScene.renderer.info.memory.geometries;
        const est = estimateSceneGpuMemory(attachedScene.scene, attachedScene.csm?.lights);
        estimatedGpuTextureBytes += est.textureBytes;
        estimatedGpuBufferBytes += est.bufferBytes;
      } else {
        unavailable.push("texturesCount", "geometriesCount");
      }

      const gpu = attachedScene?.gpuRenderer || detectedGpu || "unknown";
      if (gpu === "unknown") unavailable.push("gpuRenderer");

      let loadingAndStallMs: number | null = null;
      if (marks.firstControllableLocal !== null && marks.inputStart !== null) {
        const handoffGap = Math.max(0, marks.firstControllableLocal - marks.inputStart - intentionalAnimationMs);
        loadingAndStallMs = handoffGap + transitionStallExcessMs;
      }

      const lodParam = new URLSearchParams(location.search).get("lod")?.trim().toLowerCase();
      const lodMode: "progressive" | "full" = lodParam === "full" ? "full" : "progressive";

      return {
        marks: { ...marks },
        timingBreakdown: {
          intentionalAnimationMs,
          loadingAndStallMs,
        },
        frames: {
          count: allSummary.count,
          medianFPS: allSummary.medianFPS,
          p95IntervalMs: allSummary.p95IntervalMs,
          longestStallMs: allSummary.longestStallMs,
          early,
          late,
          byPhase,
        },
        alignment,
        transfers: computeTransfers(initialGlobeBytes),
        memory: {
          jsHeapBytes,
          estimatedGpuTextureBytes,
          estimatedGpuBufferBytes,
          texturesCount,
          geometriesCount,
          unavailable,
        },
        resets,
        visited: { globe: visitedGlobe, local: visitedLocal },
        gpu,
        software: attachedScene?.isSoftwareRenderer ?? detectedSoftware,
        viewport: [innerWidth, innerHeight],
        dpr: devicePixelRatio,
        renderRatio: attachedScene?.renderer.getPixelRatio() ?? devicePixelRatio,
        lodMode,
        userAgent: navigator.userAgent,
      };
    },
  };

  activeMonitor = monitor;
  Object.assign(window, { __WORLD_BENCH__: monitor });
  return monitor;
}
