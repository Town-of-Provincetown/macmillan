import type { SceneContext } from "../core/scene";
import type { MacMillanPierBuild } from "../pier/buildMacMillanPier";
import type { TownBuildingsController } from "./buildings";
import type { CoastalStructuresController } from "./coastalStructures";
import type { RoadsAndCanopyController } from "./roadsAndCanopy";

export type LodMode = "progressive" | "full";

export interface HysteresisBand {
  enterBelowFt: number;
  exitAboveFt: number;
  exitInclusive?: boolean;
}

export const LOD_THRESHOLDS = {
  buildings: { enterBelowFt: 9000, exitAboveFt: 11000, exitInclusive: true },
  canopy: { enterBelowFt: 9500, exitAboveFt: 11500, exitInclusive: false },
  coastalPiles: { enterBelowFt: 4000, exitAboveFt: 4800, exitInclusive: false },
  pierSubstructure: { enterBelowFt: 3000, exitAboveFt: 3800, exitInclusive: false },
  pierFurniture: { enterBelowFt: 4000, exitAboveFt: 4800, exitInclusive: false },
} as const satisfies Record<string, HysteresisBand>;

export function parseLodMode(
  search: string = typeof location !== "undefined" ? location.search : ""
): LodMode {
  const raw = new URLSearchParams(search).get("lod")?.trim().toLowerCase();
  return raw === "full" ? "full" : "progressive";
}

/**
 * Evaluate a single hysteresis transition.
 * Returns `true` when detail should be culled / replaced by coarse proxy (far state),
 * and `false` when full detail should be shown (near state).
 */
export function stepHysteresis(
  currentlyFar: boolean,
  distanceFt: number,
  enterBelowFt: number,
  exitAboveFt: number,
  exitInclusive = false
): boolean {
  if (!Number.isFinite(distanceFt)) return currentlyFar;
  if (currentlyFar) {
    return distanceFt < enterBelowFt ? false : true;
  }
  return exitInclusive ? distanceFt >= exitAboveFt : distanceFt > exitAboveFt;
}

export interface ProgressiveLodMetrics {
  mode: LodMode;
  distanceFt: number;
  pierDistanceFt: number;
  buildingsProxyActive: boolean;
  canopyCulled: boolean;
  coastalPilesCulled: boolean;
  pierSubstructureCulled: boolean;
  pierFurnitureCulled: boolean;
  transitions: number;
  cancelledTransitions: number;
}

export interface ProgressiveLodController {
  readonly mode: LodMode;
  setMode: (nextMode: LodMode) => void;
  update: (distanceFtOverride?: number) => ProgressiveLodMetrics;
  scheduleTransition: (key: string, fn: () => void) => () => void;
  cancelPendingTransitions: () => number;
  getMetrics: () => ProgressiveLodMetrics;
}

export interface InstallProgressiveLodParams {
  sceneCtx: SceneContext;
  pier?: Pick<MacMillanPierBuild, "setLodMode" | "getDetailState">;
  townBuildings?: Pick<TownBuildingsController, "setUseProxy" | "isUsingProxy">;
  coastalStructures?: Pick<CoastalStructuresController, "setPilesCulled" | "arePilesCulled">;
  roadsAndCanopy?: Pick<
    RoadsAndCanopyController,
    "setCanopyDistanceCullingEnabled" | "setCanopyDistanceCulled" | "isCanopyDistanceCulled"
  >;
  initialMode?: LodMode;
  registerDrawHook?: boolean;
}

export function installProgressiveLod(
  params: InstallProgressiveLodParams
): ProgressiveLodController {
  const {
    sceneCtx,
    pier,
    townBuildings,
    coastalStructures,
    roadsAndCanopy,
    initialMode = parseLodMode(),
    registerDrawHook = true,
  } = params;

  sceneCtx.camera?.layers?.enable(2);
  sceneCtx.raycaster?.layers?.enable(1);

  let mode: LodMode = initialMode;
  let farBuildings = false;
  let farCanopy = false;
  let farCoastalPiles = false;
  let lastDistanceFt = 0;
  let prevDirection = 0;
  let transitions = 0;
  let cancelledTransitions = 0;

  // Track any queued transitions so rapid reversals cancel stale work immediately.
  const pendingTimers = new Map<string, ReturnType<typeof setTimeout>>();

  function cancelPendingTransitions(): number {
    let count = 0;
    for (const handle of pendingTimers.values()) {
      clearTimeout(handle);
      count++;
    }
    pendingTimers.clear();
    cancelledTransitions += count;
    return count;
  }

  function scheduleTransition(key: string, fn: () => void): () => void {
    const existing = pendingTimers.get(key);
    if (existing !== undefined) {
      clearTimeout(existing);
      pendingTimers.delete(key);
      cancelledTransitions++;
    }
    const handle = setTimeout(() => {
      pendingTimers.delete(key);
      fn();
    }, 0);
    pendingTimers.set(key, handle);
    return () => {
      if (pendingTimers.get(key) === handle) {
        clearTimeout(handle);
        pendingTimers.delete(key);
        cancelledTransitions++;
      }
    };
  }

  function measureDistanceFt(): number {
    const target = sceneCtx.controls?.target;
    if (target && sceneCtx.camera?.position) {
      return sceneCtx.camera.position.distanceTo(target);
    }
    if (typeof sceneCtx.controls?.radius === "number") {
      return sceneCtx.controls.radius;
    }
    if (sceneCtx.camera?.position) {
      return sceneCtx.camera.position.length();
    }
    return 0;
  }

  function applyState(distanceFt: number): ProgressiveLodMetrics {
    const delta = distanceFt - lastDistanceFt;
    const dir = Math.abs(delta) > 1e-3 ? (delta > 0 ? 1 : -1) : prevDirection;
    if (prevDirection !== 0 && dir !== 0 && dir !== prevDirection && pendingTimers.size > 0) {
      cancelPendingTransitions();
    }
    if (dir !== 0) prevDirection = dir;
    lastDistanceFt = distanceFt;

    const progressive = mode === "progressive";
    const nextBuildings = progressive
      ? stepHysteresis(
          farBuildings,
          distanceFt,
          LOD_THRESHOLDS.buildings.enterBelowFt,
          LOD_THRESHOLDS.buildings.exitAboveFt,
          LOD_THRESHOLDS.buildings.exitInclusive
        )
      : false;

    const nextCanopy = progressive
      ? stepHysteresis(
          farCanopy,
          distanceFt,
          LOD_THRESHOLDS.canopy.enterBelowFt,
          LOD_THRESHOLDS.canopy.exitAboveFt,
          LOD_THRESHOLDS.canopy.exitInclusive
        )
      : false;

    const nextCoastalPiles = progressive
      ? stepHysteresis(
          farCoastalPiles,
          distanceFt,
          LOD_THRESHOLDS.coastalPiles.enterBelowFt,
          LOD_THRESHOLDS.coastalPiles.exitAboveFt,
          LOD_THRESHOLDS.coastalPiles.exitInclusive
        )
      : false;

    if (nextBuildings !== farBuildings) {
      farBuildings = nextBuildings;
      transitions++;
    }
    if (nextCanopy !== farCanopy) {
      farCanopy = nextCanopy;
      transitions++;
    }
    if (nextCoastalPiles !== farCoastalPiles) {
      farCoastalPiles = nextCoastalPiles;
      transitions++;
    }

    townBuildings?.setUseProxy(farBuildings);
    roadsAndCanopy?.setCanopyDistanceCullingEnabled(progressive);
    roadsAndCanopy?.setCanopyDistanceCulled(farCanopy);
    coastalStructures?.setPilesCulled(farCoastalPiles);
    pier?.setLodMode(mode);

    return getMetrics();
  }

  function setMode(nextMode: LodMode): void {
    if (mode === nextMode) return;
    cancelPendingTransitions();
    mode = nextMode;
    applyState(measureDistanceFt());
  }

  function update(distanceFtOverride?: number): ProgressiveLodMetrics {
    const d =
      typeof distanceFtOverride === "number" && Number.isFinite(distanceFtOverride)
        ? distanceFtOverride
        : measureDistanceFt();
    return applyState(d);
  }

  function getMetrics(): ProgressiveLodMetrics {
    const pierState = pier?.getDetailState();
    return {
      mode,
      distanceFt: lastDistanceFt,
      pierDistanceFt: pierState?.distanceFt ?? lastDistanceFt,
      buildingsProxyActive: townBuildings ? townBuildings.isUsingProxy() : farBuildings,
      canopyCulled: roadsAndCanopy ? roadsAndCanopy.isCanopyDistanceCulled() : farCanopy,
      coastalPilesCulled: coastalStructures ? coastalStructures.arePilesCulled() : farCoastalPiles,
      pierSubstructureCulled: pierState?.farSubstructure ?? false,
      pierFurnitureCulled: pierState?.farFurniture ?? false,
      transitions,
      cancelledTransitions,
    };
  }

  if (registerDrawHook && sceneCtx.beforeDraw) {
    sceneCtx.beforeDraw(() => {
      update();
    });
  }

  update();

  return {
    get mode() {
      return mode;
    },
    setMode,
    update,
    scheduleTransition,
    cancelPendingTransitions,
    getMetrics,
  };
}
