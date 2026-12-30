import "./styles/main.css";
import * as THREE from "three";
import {
  gridConvergenceRad,
  inProvincetownHandoffBounds,
  mountWorld,
  PIER_ARRIVAL_RADIUS_FT,
  PIER_CENTER_XZ,
  PIER_LON_LAT,
  type SharedGeoPose,
  type WorldController,
} from "./ui/world";
import {
  lonLatToTownXZ,
  NAVD88_IN_MLW,
  pierLocalToTown,
  townXZToLonLat,
} from "./core/coords";
import {
  HANDOFF_ENTER_RADIUS_FT,
  HANDOFF_MIN_RADIUS_FT,
  initScene,
  normalizeGroundRadiusFt,
  PLAN_PHI,
  REFERENCE_VIEWPORT_HEIGHT_PX,
  TILT_THRESHOLD_PHI,
  type SceneContext,
} from "./core/scene";
import { createPierTextures } from "./core/textures";
import type { PierData } from "./core/types";
import { createEnvironment } from "./env/environment";
import { buildMacMillanPier } from "./pier/buildMacMillanPier";
import type { MarineOpsController } from "./sim/marineOps";
import type { ViewshedAndMassingController } from "./sim/viewshed";
import { readView } from "./core/viewState";
import { startup } from "./ui/startup";
import { setupMeeting, watchGraphics, showMap } from "./ui/meeting";
import { initTownTerrain, type LoadedTileInfo } from "./town/terrain";
import { createWaterSurface, type WaterSurfaceController } from "./town/waterShader";
import type { AppController } from "./ui/controls";
import { preDetectBoardConfig } from "./ui/boardMode";
import { createLabelManager } from "./ui/labels";
import { createInspector } from "./ui/inspector";
import { focusIsOpen, focusName, followAddress, openFocus } from "./focus";
import { startWorldBenchmark } from "./core/worldBenchmark";
import { installProgressiveLod } from "./town/progressiveLod";
import {
  CATALOG_CANONICAL_EDITION,
  CATALOG_RELEASE_VERSION,
  resolveCatalogPath,
} from "./core/catalog";

declare const __MHW_MASK__: [number[], number[]];

function expandMask(changes: number[]) {
  const grid = new Int16Array(512 * 384).fill(32767);
  for (let i = 0; i < changes.length; i += 2) {
    grid.fill(-32768, changes[i], changes[i + 1]);
  }
  return grid;
}

function wrapDeg180(deg: number): number {
  let d = (((deg + 180) % 360) + 360) % 360 - 180;
  if (d === -180) d = 180;
  return d;
}

async function loadPierData(): Promise<PierData> {
  const url = resolveCatalogPath(
    "infrastructure.pier",
    import.meta.env.BASE_URL,
    "data/pier/macmillan_pier.json"
  );
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to load MacMillan Pier fixture (${res.status}) from ${url}`);
  }
  return (await res.json()) as PierData;
}

async function bootstrap(): Promise<void> {
  document.documentElement.dataset.catalogRelease = CATALOG_RELEASE_VERSION;
  document.documentElement.dataset.catalogEdition = CATALOG_CANONICAL_EDITION;
  if (new URLSearchParams(location.search).get("map") === "2d") return showMap();
  // A close-up link loads only that asset, not the town.
  const focus = new URLSearchParams(location.search).get("focus");
  if (focusName(focus)) return openFocus(focus!, true);
  const worldBench = startWorldBenchmark();
  const query = new URLSearchParams(location.search);
  const benchmark = query.get("benchmark") === "1";
  const globeBenchmark = benchmark && query.get("entry") === "globe";
  // The benchmark profile sets the layout without skipping the public intro.
  const direct = ["asset", "view", "relay"].some(key => query.has(key)) ||
    (!globeBenchmark && (query.has("mode") || query.has("benchmark")));
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

  const wrap = document.getElementById("canvas-wrap");
  const labelsLayer = document.getElementById("labels-layer");
  if (!wrap || !labelsLayer) {
    throw new Error("Missing #canvas-wrap or #labels-layer mount points");
  }
  const wrapEl = wrap;
  const labelsEl = labelsLayer;

  document.body.classList.toggle("minimal-twin", !direct);

  let world: WorldController | null = null;
  let owner: "globe" | "local" = direct ? "local" : "globe";
  let alpha = direct ? 1 : 0;
  let localReady = false;
  let readyRevealStart: number | null = null;
  let pierShortcutRequested = false;
  let pierApproachActive = false;
  let returningToEarth = false;
  let returnFlyHome = false;
  let localStartPromise: Promise<void> | null = null;
  // A shortcut, drag or wheel can precede creation of the local scene.
  // The automatic opening flight also invokes onPierShortcut, without input.
  let interactedBeforeMount = false;
  let demandTownFn: (() => void) | null = null;
  let progressCtrl: ReturnType<typeof startup> | null = null;
  let sceneCtxRef: SceneContext | null = null;
  let app!: AppController;
  let inMap: () => boolean = () => false;

  const computeAlpha = (
    pose: SharedGeoPose,
    phi: number,
    nowMs: number
  ): number => {
    if (!localReady) return 0;
    if (phi >= TILT_THRESHOLD_PHI) return 1;
    if (!inProvincetownHandoffBounds(pose.lng, pose.lat)) return 0;
    const normRadius = normalizeGroundRadiusFt(pose.groundRadiusFt);
    const raw = THREE.MathUtils.clamp(
      (HANDOFF_ENTER_RADIUS_FT - normRadius) /
        (HANDOFF_ENTER_RADIUS_FT - HANDOFF_MIN_RADIUS_FT),
      0,
      1
    );
    if (raw <= 0) return 0;
    const ramp =
      readyRevealStart === null || reducedMotion.matches
        ? 1
        : Math.min(1, Math.max(0, (nowMs - readyRevealStart) / 220));
    return raw * ramp;
  };

  const applyPoseToOrbit = (sceneCtx: SceneContext, pose: SharedGeoPose): void => {
    const orbit = sceneCtx.controls;
    const [x, z] = lonLatToTownXZ(pose.lng, pose.lat);
    const theta =
      gridConvergenceRad(pose.lng) - THREE.MathUtils.degToRad(pose.bearingDeg);
    orbit.target.set(x, 0, z);
    orbit.tTarget.set(x, 0, z);
    orbit.radius = orbit.tRadius = pose.groundRadiusFt;
    orbit.theta = orbit.tTheta = theta;
    orbit.phi = orbit.tPhi = PLAN_PHI;
  };

  const readPoseFromOrbit = (sceneCtx: SceneContext): SharedGeoPose => {
    const orbit = sceneCtx.controls;
    const [lng, lat] = townXZToLonLat(orbit.target.x, orbit.target.z);
    const bearingDeg = wrapDeg180(
      THREE.MathUtils.radToDeg(gridConvergenceRad(lng) - orbit.theta)
    );
    return { lng, lat, groundRadiusFt: orbit.radius, bearingDeg };
  };

  const cancelAutoGlides = () => {
    pierShortcutRequested = false;
    if (pierApproachActive && sceneCtxRef) {
      const o = sceneCtxRef.controls;
      o.tRadius = o.radius;
      o.tTarget.copy(o.target);
      o.tTheta = o.theta;
      o.tPhi = o.phi;
    }
    pierApproachActive = false;
    if (returningToEarth && sceneCtxRef) {
      const o = sceneCtxRef.controls;
      o.tRadius = o.radius;
      o.tTarget.copy(o.target);
      o.tTheta = o.theta;
      o.tPhi = o.phi;
    }
    returningToEarth = false;
    returnFlyHome = false;
  };

  for (const ev of ["pointerdown", "wheel", "keydown"] as const) {
    document.addEventListener(
      ev,
      (e) => {
        if (ev === "keydown") {
          const k = (e as KeyboardEvent).key;
          if (k === "Shift" || k === "Control" || k === "Alt" || k === "Meta") return;
          if (k === "Escape" && world?.isFlying()) {
            world.stopFlight();
            cancelAutoGlides();
          }
        }
        if (!progressCtrl) interactedBeforeMount = true;
        if (pierApproachActive || returningToEarth) {
          cancelAutoGlides();
        }
      },
      { capture: true, passive: true }
    );
  }

  const mountCooperativeWorld = async (
    from?: { x: number; z: number; radius: number }
  ): Promise<WorldController | null> => {
    if (world) return world;
    const ctrl = await mountWorld(
      {
        onApproachTown() {
          void ensureLocalStarted();
        },
        onPierShortcut(isReduced) {
          pierShortcutRequested = true;
          returningToEarth = false;
          demandTownFn?.();
          void ensureLocalStarted();
          if (isReduced && localReady && sceneCtxRef) {
            const o = sceneCtxRef.controls;
            o.target.set(PIER_CENTER_XZ.x, 0, PIER_CENTER_XZ.z);
            o.tTarget.copy(o.target);
            o.radius = o.tRadius =
              PIER_ARRIVAL_RADIUS_FT *
              (Math.max(1, window.innerHeight) / REFERENCE_VIEWPORT_HEIGHT_PX);
            o.theta = o.tTheta = gridConvergenceRad(PIER_LON_LAT[0]);
            o.phi = o.tPhi = PLAN_PHI;
            owner = "local";
            alpha = 1;
            ctrl?.setBlendState({ alpha: 1, owner: "local", hidden: true });
            progressCtrl?.setSuppressed(false);
          }
        },
        onFlightCancel() {
          pierShortcutRequested = false;
          pierApproachActive = false;
        },
        onFallbackTo2D() {
          world = null;
          returningToEarth = false;
          returnFlyHome = false;
          progressCtrl?.setSuppressed(false);
          if (!sceneCtxRef || sceneCtxRef.renderer.getContext().isContextLost()) {
            document.body.classList.remove("world-globe-ui");
            progressCtrl?.finish();
            if (!inMap() && !document.getElementById("waterfront-map")) {
              void showMap();
            }
            return;
          }
          owner = "local";
          alpha = 1;
        },
      },
      from
    );
    world = ctrl;
    return ctrl;
  };

  async function returnToEarth(flyHomeAfter: boolean): Promise<void> {
    if (inMap()) return;
    pierShortcutRequested = false;
    pierApproachActive = false;

    if (!sceneCtxRef) {
      if (flyHomeAfter) world?.flyHome(reducedMotion.matches);
      return;
    }

    const orbit = sceneCtxRef.controls;
    document.querySelector<HTMLButtonElement>('#public-modes [data-workspace="explore"]')?.click();
    document.body.classList.add("minimal-twin");

    if (!world) {
      const mounted = await mountCooperativeWorld({
        x: orbit.target.x,
        z: orbit.target.z,
        radius: Math.max(orbit.radius, 1500),
      });
      if (!mounted) return;
      mounted.setBlendState({ alpha: 1, owner: "local", hidden: true });
    }
    const activeWorld = world;
    if (!activeWorld) return;

    const pose = readPoseFromOrbit(sceneCtxRef);
    activeWorld.syncFromLocal(pose);

    if (reducedMotion.matches) {
      const heightScale = Math.max(1, window.innerHeight) / REFERENCE_VIEWPORT_HEIGHT_PX;
      orbit.phi = orbit.tPhi = PLAN_PHI;
      orbit.theta = orbit.tTheta = gridConvergenceRad(pose.lng);
      orbit.target.y = orbit.tTarget.y = 0;
      orbit.radius = orbit.tRadius = Math.max(
        orbit.radius,
        (HANDOFF_ENTER_RADIUS_FT + 500) * heightScale
      );
      owner = "globe";
      alpha = 0;
      returningToEarth = false;
      returnFlyHome = false;
      activeWorld.setBlendState({ alpha: 0, owner: "globe", hidden: false });
      progressCtrl?.setSuppressed(true);
      if (flyHomeAfter) activeWorld.flyHome(true);
      return;
    }

    returningToEarth = true;
    returnFlyHome = flyHomeAfter;
    orbit.tPhi = PLAN_PHI;
    orbit.tTheta = gridConvergenceRad(pose.lng);
    orbit.tTarget.y = 0;
    if (orbit.phi < TILT_THRESHOLD_PHI) {
      const heightScale = Math.max(1, window.innerHeight) / REFERENCE_VIEWPORT_HEIGHT_PX;
      orbit.tRadius = Math.max(
        orbit.tRadius,
        (HANDOFF_ENTER_RADIUS_FT + 1000) * heightScale
      );
    }
  }

  async function ensureLocalStarted(): Promise<void> {
    if (localStartPromise) return localStartPromise;
    localStartPromise = (async () => {
      const progress = (progressCtrl = startup());
      progress.setSuppressed(!direct && alpha === 0);

      const preBoard = preDetectBoardConfig();
      let sceneCtx: SceneContext;
      try {
        sceneCtx = initScene(wrapEl, {
          initialBoardMode: preBoard.initialBoardMode,
          initialPerfPref: preBoard.urlPerfOverride ?? preBoard.perfPreference,
        });
        sceneCtxRef = sceneCtx;
        worldBench?.attachScene(sceneCtx);
      } catch {
        world?.destroy();
        world = null;
        document.body.classList.remove("world-globe-ui");
        progress.finish();
        return showMap();
      }

      inMap = watchGraphics(
        sceneCtx,
        () => app,
        () => app?.search
      );
      const orbit = sceneCtx.controls;

      let lastViewportW = Math.max(1, window.innerWidth);
      let lastViewportH = Math.max(1, window.innerHeight);
      const syncViewportResize = () => {
        const newW = Math.max(1, window.innerWidth);
        const newH = Math.max(1, window.innerHeight);
        if (
          newW === lastViewportW &&
          newH === lastViewportH &&
          Math.abs(sceneCtx.camera.aspect - newW / newH) < 1e-4
        ) {
          return;
        }
        const scaleH = newH / Math.max(1, lastViewportH);
        lastViewportW = newW;
        lastViewportH = newH;
        sceneCtx.handleResize();
        if (owner === "local" && orbit.phi < TILT_THRESHOLD_PHI) {
          orbit.radius *= scaleH;
          orbit.tRadius *= scaleH;
        }
        world?.resize?.();
        if (world && owner === "local" && alpha < 1) {
          world.syncFromLocal(readPoseFromOrbit(sceneCtx));
        }
      };
      window.addEventListener("resize", syncViewportResize);

      if (!direct) {
        const initPose = world?.getPose();
        if (initPose && inProvincetownHandoffBounds(initPose.lng, initPose.lat)) {
          applyPoseToOrbit(sceneCtx, initPose);
        } else {
          orbit.target.set(PIER_CENTER_XZ.x, 0, PIER_CENTER_XZ.z);
          orbit.tTarget.copy(orbit.target);
          orbit.radius = orbit.tRadius = PIER_ARRIVAL_RADIUS_FT;
          orbit.theta = orbit.tTheta = gridConvergenceRad(PIER_LON_LAT[0]);
          orbit.phi = orbit.tPhi = PLAN_PHI;
        }
      }

      function pierOverview() {
        sceneCtx.setCameraPreset("overview");
        // Look along the deck on narrow screens so both ends stay in frame.
        const portrait = Math.max(0, Math.min(1, 1.45 - innerWidth / innerHeight));
        orbit.tTheta += 0.85 * portrait;
        orbit.tRadius += 600 * portrait;
      }

      orbit.onZoomOut = () => {
        worldBench?.begin("reverse");
        if (orbit.tPhi >= TILT_THRESHOLD_PHI || !world) {
          void returnToEarth(false);
        }
      };

      document.getElementById("btn-world")!.onclick = () => {
        const pop = document.getElementById("board-views-popover");
        if (pop?.classList.contains("open")) {
          document.getElementById("btn-dock-views")?.click();
        }
        void returnToEarth(true);
      };
      document.getElementById("local-earth")!.onclick = () => {
        worldBench?.begin("reverse");
        void returnToEarth(true);
      };
      document.getElementById("local-pier")!.onclick = pierOverview;
      const tilt = document.getElementById("local-tilt")!;
      tilt.onclick = () => {
        if (orbit.tPhi >= TILT_THRESHOLD_PHI) orbit.resetNorth();
        orbit.togglePlanView();
      };
      document.getElementById("local-tools")!.onclick = () => {
        document.body.classList.remove("minimal-twin");
        window.dispatchEvent(new Event("resize"));
      };
      document.getElementById("hide-tools")!.onclick = () => {
        document
          .querySelector<HTMLButtonElement>('#public-modes [data-workspace="explore"]')!
          .click();
        document.body.classList.add("minimal-twin");
      };

      const pierData = await progress.load("Pier", loadPierData);
      const textures = createPierTextures();
      const labels = createLabelManager(labelsEl);
      const pier = buildMacMillanPier(sceneCtx, pierData, textures, labels);
      const inspector = createInspector(pierData, pier);
      let viewshedRef: ViewshedAndMassingController | null = null;
      let waterRef: WaterSurfaceController | null = null;
      const earlyLoadedTiles: LoadedTileInfo[] = [];

      const terrain = await progress.load("Terrain", () =>
        initTownTerrain(sceneCtx, {
          parentGroup: pier.shoreRoot,
          isSoftwareRenderer: sceneCtx.isSoftwareRenderer,
          onTileLoaded(info) {
            if (waterRef) {
              waterRef.ingestTerrainTile(info);
            } else {
              earlyLoadedTiles.push(info);
            }
          },
        })
      );

      const water = await progress.load("Shoreline", () =>
        createWaterSurface(sceneCtx, terrain.manifest)
      );
      const [town, core] = __MHW_MASK__;
      water.setMinReachGrids(expandMask(town), expandMask(core));
      waterRef = water;
      for (const info of earlyLoadedTiles) {
        water.ingestTerrainTile(info);
      }
      earlyLoadedTiles.length = 0;

      let marineOpsRef: MarineOpsController | null = null;
      const env = createEnvironment(sceneCtx, pier, water, textures, {
        onLiveTideNAVD88(waterLevelNAVD88, labelName) {
          app.applyTideNAVD88(waterLevelNAVD88, labelName);
        },
        onWindChange(windDirDeg, windKt) {
          if (marineOpsRef) {
            marineOpsRef.setEnvWind(windDirDeg, windKt);
            app?.refreshMarineOpsUI();
          }
        },
      });

      env.applyEnvironment();
      pier.updateWaterAndFloats(9.3 - NAVD88_IN_MLW);

      const waterFogUniforms = water.getSeabedUniforms();
      let nominalWaterFogDensity = waterFogUniforms.uFogDensity.value;
      let lastWrittenWaterFogDensity = nominalWaterFogDensity;
      let hasWrittenWaterFog = false;

      let updateAnalysis: ((dt: number, time: number) => void) | undefined;
      let beforeRender: (() => void) | undefined;
      let lastFrameMs = -Infinity;

      // Compile shaders off-screen before enabling blend if entering from globe
      if (!direct) {
        orbit.updateCamera(1 / 60);
        terrain.update(sceneCtx.camera.position, sceneCtx.controls.target);
        waterFogUniforms.uFogDensity.value = 0;
        lastWrittenWaterFogDensity = 0;
        hasWrittenWaterFog = true;
        sceneCtx.renderer.render(sceneCtx.scene, sceneCtx.camera);
        const curPose = world?.getPose();
        if (
          curPose &&
          inProvincetownHandoffBounds(curPose.lng, curPose.lat) &&
          normalizeGroundRadiusFt(curPose.groundRadiusFt) < HANDOFF_ENTER_RADIUS_FT
        ) {
          readyRevealStart = performance.now();
        }
      }
      localReady = true;

      const townDemandPromise = new Promise<void>((resolve) => {
        demandTownFn = resolve;
      });
      if (direct || pierShortcutRequested || alpha > 0) {
        demandTownFn?.();
      }

      function animate(nowMs: number): void {
        if (inMap() || document.hidden || focusIsOpen()) {
          worldBench?.onLocalPaused();
          requestAnimationFrame(animate);
          return;
        }

        syncViewportResize();

        const dt =
          lastFrameMs > 0
            ? Math.min(0.05, Math.max(0.001, (nowMs - lastFrameMs) * 0.001))
            : 1 / 60;

        const wasGlobeOwner = Boolean(world && owner === "globe");
        if (world) {
          if (owner === "globe") {
            const pose = world.getPose();
            if (pose) {
              alpha = computeAlpha(pose, PLAN_PHI, nowMs);
              applyPoseToOrbit(sceneCtx, pose);
              if (
                alpha >= 0.5 &&
                localReady &&
                world.getActivePointerCount() === 0 &&
                !returningToEarth
              ) {
                if (worldBench && worldBench.report().marks.lastMapFrame === null) {
                  worldBench.captureBeforeAlignment(
                    (lngLat) => world?.projectLngLat(lngLat) ?? { x: 0, y: 0 }
                  );
                  worldBench.markLastMapFrame();
                }
                const wasPierFlight = pierShortcutRequested || world.isFlying();
                world.stopFlight();
                if (wasPierFlight) {
                  pierShortcutRequested = false;
                  const arrivalRadius =
                    PIER_ARRIVAL_RADIUS_FT *
                    (Math.max(1, window.innerHeight) / REFERENCE_VIEWPORT_HEIGHT_PX);
                  if (reducedMotion.matches) {
                    orbit.target.set(PIER_CENTER_XZ.x, 0, PIER_CENTER_XZ.z);
                    orbit.tTarget.copy(orbit.target);
                    orbit.radius = orbit.tRadius = arrivalRadius;
                    orbit.theta = orbit.tTheta = gridConvergenceRad(PIER_LON_LAT[0]);
                    orbit.phi = orbit.tPhi = PLAN_PHI;
                    pierApproachActive = false;
                  } else {
                    orbit.tTarget.set(PIER_CENTER_XZ.x, 0, PIER_CENTER_XZ.z);
                    orbit.tRadius = arrivalRadius;
                    orbit.tTheta = gridConvergenceRad(PIER_LON_LAT[0]);
                    orbit.tPhi = PLAN_PHI;
                    pierApproachActive = true;
                  }
                }
                owner = "local";
              }
            }
          } else {
            if (returningToEarth) {
              if (orbit.phi < TILT_THRESHOLD_PHI) {
                const heightScale =
                  Math.max(1, window.innerHeight) / REFERENCE_VIEWPORT_HEIGHT_PX;
                orbit.tRadius = Math.max(
                  orbit.tRadius,
                  (HANDOFF_ENTER_RADIUS_FT + 1000) * heightScale
                );
              }
            }
            orbit.updateCamera(dt);
            if (pierApproachActive) {
              const dist = Math.hypot(
                orbit.target.x - PIER_CENTER_XZ.x,
                orbit.target.z - PIER_CENTER_XZ.z
              );
              if (
                dist < 1 &&
                Math.abs(orbit.radius - orbit.tRadius) < 2 &&
                !orbit.isInteracting()
              ) {
                pierApproachActive = false;
              }
            }
            const pose = readPoseFromOrbit(sceneCtx);
            alpha = computeAlpha(pose, orbit.phi, nowMs);
            if (
              orbit.phi < TILT_THRESHOLD_PHI &&
              alpha < 0.5 &&
              orbit.getActivePointerCount() === 0
            ) {
              world.syncFromLocal(pose);
              owner = "globe";
              if (returningToEarth) {
                const goHome = returnFlyHome;
                returningToEarth = false;
                returnFlyHome = false;
                if (goHome) world.flyHome(reducedMotion.matches);
              }
            } else if (alpha < 1) {
              world.syncFromLocal(pose);
            }
          }

          world.setBlendState({
            alpha,
            owner,
            hidden: owner === "local" && alpha >= 1,
          });
          progress.setSuppressed(alpha === 0);
          if (alpha > 0) demandTownFn?.();
        } else {
          alpha = 1;
          progress.setSuppressed(false);
        }

        if (alpha === 0) {
          worldBench?.onLocalPaused();
          lastFrameMs = nowMs;
          requestAnimationFrame(animate);
          return;
        }

        const moving = Boolean(
          pierApproachActive ||
            returningToEarth ||
            (alpha > 0 && alpha < 1) ||
            sceneCtx.controls.isInteracting() ||
            world?.isMoving()
        );
        const idleSoftware =
          sceneCtx.isSoftwareRenderer && !updateAnalysis && !moving;
        if (
          (idleSoftware && nowMs - lastFrameMs < 1000) ||
          (!benchmark && !moving && nowMs - lastFrameMs < 31)
        ) {
          requestAnimationFrame(animate);
          return;
        }

        lastFrameMs = nowMs;
        const t0 = performance.now();
        if (updateAnalysis) updateAnalysis(dt, nowMs * 0.001);
        else env.updateFrame(dt, nowMs * 0.001);

        if (!world) {
          orbit.updateCamera(dt);
        } else if (wasGlobeOwner) {
          // Ensure Three.js camera matrices match the pose synced from MapLibre
          orbit.updateCamera(0);
        }

        const nextTilt = orbit.tPhi < TILT_THRESHOLD_PHI ? "3D" : "2D";
        if (tilt.textContent !== nextTilt) tilt.textContent = nextTilt;

        if (
          !hasWrittenWaterFog ||
          Math.abs(waterFogUniforms.uFogDensity.value - lastWrittenWaterFogDensity) > 1e-8
        ) {
          nominalWaterFogDensity = waterFogUniforms.uFogDensity.value;
        }
        const fogT = THREE.MathUtils.clamp((orbit.phi - 0.15) / (0.45 - 0.15), 0, 1);
        waterFogUniforms.uFogDensity.value =
          orbit.phi < TILT_THRESHOLD_PHI ? 0 : nominalWaterFogDensity * fogT;
        lastWrittenWaterFogDensity = waterFogUniforms.uFogDensity.value;
        hasWrittenWaterFog = true;

        terrain.update(sceneCtx.camera.position, sceneCtx.controls.target);
        beforeRender?.();
        sceneCtx.renderer.render(sceneCtx.scene, sceneCtx.camera);
        worldBench?.onLocalFrame(sceneCtx, {
          approachActive: pierApproachActive || (owner === "globe" && alpha > 0),
          behindWorld: owner === "globe",
        });
        labels.update(
          sceneCtx.camera,
          app?.state.showLabels ?? true,
          (id) => sceneCtx.layers.isVisible(id)
        );
        const cost = performance.now() - t0;
        if (sceneCtx.isSoftwareRenderer && cost > 35) {
          setTimeout(
            () => requestAnimationFrame(animate),
            Math.min(220, Math.round(cost * 0.25) + 45)
          );
        } else {
          requestAnimationFrame(animate);
        }
      }

      await new Promise<void>((resolve) =>
        requestAnimationFrame((now) => {
          animate(now);
          resolve();
        })
      );

      await townDemandPromise;
      await progress.wait(sceneCtx, interactedBeforeMount);
      if (benchmark) performance.mark("pier:analysisDemand");
      const shared = readView();
      if (shared) terrain.prefetchView(shared.target[0], shared.target[2]);
      const { load } = progress;
      // Begin the linked data first. Reuse those requests when the dependent
      // controllers can be constructed against the loaded town geometry.
      if (query.has("asset")) {
        const infra = await load("Infrastructure tools", () => import("./sim/pierInfra"));
        infra.prefetchPierInfra();
      } else if (shared) {
        const flood = await load("Flood tools", () => import("./sim/floodEngine"));
        flood.prefetchFloodData(shared.scenarios);
      }
      const [
        { wireUIAndInteractions },
        { createMeasureTool },
        { createImpactScorecard },
        { createAlertsHud },
        { createRoiExporter },
        { createSearchBar },
        { createFloodEngine },
        { createInfraAlertsController },
        { createMarineOps },
        { createEmergencyRoutingEngine },
        { createPierInfraController },
        { createSolarAnalysis },
        { createTownXrayController },
        { createViewshedAndMassing },
        { buildTownBuildings },
        { buildCoastalStructures },
        { buildLandmarks },
        { buildRoadsAndCanopy },
        { initSection },
        { createHarborReplay },
        { installFloodComparison },
        { installShare },
      ] = await load("Tools", () =>
        Promise.all([
          import("./ui/controls"),
          import("./ui/measure"),
          import("./ui/impactScorecard"),
          import("./ui/alertsHud"),
          import("./ui/roiExport"),
          import("./ui/search"),
          import("./sim/floodEngine"),
          import("./sim/infraAlerts"),
          import("./sim/marineOps"),
          import("./sim/routing"),
          import("./sim/pierInfra"),
          import("./sim/solarAnalysis"),
          import("./sim/townXray"),
          import("./sim/viewshed"),
          import("./town/buildings"),
          import("./town/coastalStructures"),
          import("./town/landmarks"),
          import("./town/roadsAndCanopy"),
          import("./ui/section"),
          import("./sim/harborReplay"),
          import("./ui/floodComparison"),
          import("./ui/share"),
        ])
      );
      terrain.startTownStream();
      const measure = createMeasureTool(sceneCtx.scene, {
        onActiveChange(active) {
          if (active) viewshedRef?.setPickMode(null);
        },
      });

      const [coastalStructures, townBuildings, landmarks, roadsAndCanopy] =
        await Promise.all([
          load("Coast", () =>
            buildCoastalStructures(
              sceneCtx,
              pier.shoreRoot,
              terrain,
              inspector,
              labels
            )
          ),
          load("Buildings", () => buildTownBuildings(sceneCtx)),
          load("Landmarks", () => buildLandmarks(sceneCtx, labels)),
          load("Roads", () => buildRoadsAndCanopy(sceneCtx, labels)),
        ]);
      roadsAndCanopy.conformToTerrain(terrain);
      const progressiveLod = installProgressiveLod({
        sceneCtx,
        pier,
        townBuildings,
        coastalStructures,
        roadsAndCanopy,
      });
      const impactScorecard = createImpactScorecard();
      impactScorecard.element.style.display = "none";
      const [search, floodEngine, marineOps] = await Promise.all([
        load("Search", () =>
          createSearchBar({
            sceneCtx,
            townBuildings,
            landmarks,
            inspector,
            getInspectorCtx: () =>
              app
                ? {
                    datum: app.state.datum,
                    waterLevelNAVD88: app.state.waterLevelNAVD88,
                  }
                : {
                    datum: "MLW",
                    waterLevelNAVD88: 9.3 - NAVD88_IN_MLW,
                  },
          })
        ),
        load("Flood", () =>
          createFloodEngine({
            sceneCtx,
            terrain,
            water,
            townBuildings,
            roadsAndCanopy,
            labels,
            inspector,
            initialWaterLevelNAVD88: 9.3 - NAVD88_IN_MLW,
            onScorecardUpdate(data) {
              impactScorecard.update(data, app ? app.state.datum : "MLW");
              sceneCtx.markScorecard();
            },
          })
        ),
        load("Marine", () =>
          createMarineOps({
            sceneCtx,
            water,
            terrain,
            pierData,
            coastalStructures: coastalStructures.structures,
            labels,
            inspector,
            initialWaterLevelNAVD88: 9.3 - NAVD88_IN_MLW,
            initialWindDirDeg: env.state.windDirDeg,
            initialWindKt: env.state.windKt,
          })
        ),
      ]);
      marineOpsRef = marineOps;

      const getAppCtx = () =>
        app
          ? {
              datum: app.state.datum,
              waterLevelNAVD88: app.state.waterLevelNAVD88,
            }
          : {
              datum: "MLW" as const,
              waterLevelNAVD88: 9.3 - NAVD88_IN_MLW,
            };

      const solarAnalysis = createSolarAnalysis({
        env,
        onStopLive() {
          if (env.isLivePinned()) {
            if (app) app.state.livePinned = false;
            env.setLivePinned(false);
          }
        },
      });

      const viewshed = createViewshedAndMassing({
        sceneCtx,
        terrain,
        townBuildings,
        landmarks,
        floodEngine,
        env,
        inspector,
        getCtx: getAppCtx,
        onPickModeChange(mode) {
          if (mode !== null) measure.setActive(false);
        },
      });
      viewshedRef = viewshed;

      const routing = createEmergencyRoutingEngine({
        sceneCtx,
        terrain,
        roadsAndCanopy,
        floodEngine,
        inspector,
        labels,
      });

      terrain.onSurfaceChanged((dirtyBounds) => {
        roadsAndCanopy.conformToTerrain(terrain, dirtyBounds);
        routing.conformToTerrain();
      });

      const townXray = createTownXrayController({
        sceneCtx,
        roadsAndCanopy,
        floodEngine,
        landmarks,
        inspector,
        labels,
      });

      const pierInfra = await load("Infrastructure", () =>
        createPierInfraController({
          sceneCtx,
          pier,
          floodEngine,
          inspector,
        })
      );

      const infraAlerts = createInfraAlertsController({
        sceneCtx,
        pierInfra,
        inspector,
        getCtx: getAppCtx,
        onRequestXray: () => {
          app?.applyMode("xray");
        },
        initialWaterLevelNAVD88: 9.3 - NAVD88_IN_MLW,
      });

      createAlertsHud({
        alerts: infraAlerts,
        pierInfra,
        onToggleXray: () => {
          app?.applyMode("xray");
        },
      });

      const syncInfraSearch = () => {
        search.setDynamicEntries(
          "pierInfra",
          pierInfra.getAssets().map((asset) => {
            const pos = pierInfra.getAssetWorldPosition(asset.assetId);
            const x = pos ? pos.x : asset.centerTown[0];
            const y = pos ? pos.y : asset.centerTown[1];
            const z = pos ? pos.z : asset.centerTown[2];
            return {
              entry: [
                `infra:${asset.assetId}`,
                asset.name,
                `${asset.system.toUpperCase()} · ${asset.assetType.replace(/_/g, " ")} · ${asset.mount.replace(/_/g, " ")}`,
                x,
                y,
                z,
                "MacMillan Pier",
              ],
              onSelect: () => {
                const cur = pierInfra.getAssetById(asset.assetId);
                if (cur) {
                  inspector.open(
                    { inspKey: "pierInfra", customData: cur },
                    getAppCtx()
                  );
                }
              },
            };
          })
        );
      };
      const ryder = roadsAndCanopy.segments.find(
        (segment) => segment.name === "Ryder Street"
      );
      if (ryder) {
        const [x, z, y] = ryder.pts[Math.floor(ryder.pts.length / 2)];
        search.setDynamicEntries("waterfront", [
          {
            entry: [
              "road:ryder",
              "Ryder Street",
              "Waterfront comparison",
              x,
              y,
              z,
              "center",
            ],
            onSelect() {
              inspector.close();
              sceneCtx.controls.tRadius = 1150;
            },
          },
        ]);
      }
      const [bx, by, bz] = pierLocalToTown(-41, 4, 1253.5);
      search.setDynamicEntries("closeups", [{
        entry: ["focus:ferryBarge", "Steel Ferry Barge", "Close-up · six containers",
          bx, by, bz, "MacMillan Pier"],
        onSelect: () => void openFocus("ferryBarge"),
      }]);
      syncInfraSearch();
      pierInfra.onAssetsChanged(syncInfraSearch);

      const roiExport = createRoiExporter({
        sceneCtx,
        pier,
        terrain,
        townBuildings,
        landmarks,
        coastalStructures,
        roadsAndCanopy,
        viewshed,
        townXray,
        pierInfra,
      });

      app = wireUIAndInteractions({
        pierData,
        sceneCtx,
        pier,
        terrain,
        water,
        coastalStructures,
        townBuildings,
        landmarks,
        roadsAndCanopy,
        env,
        labels,
        inspector,
        measure,
        search,
        floodEngine,
        marineOps,
        impactScorecard,
        solarAnalysis,
        viewshed,
        routing,
        townXray,
        pierInfra,
        infraAlerts,
        roiExport,
        preBoard,
      });

      impactScorecard.element.style.removeProperty("display");
      const section = initSection(sceneCtx, pierData, app, pierInfra, inspector);
      const replay = createHarborReplay(app);
      const comparison = installFloodComparison(app);
      beforeRender = () => section.update();
      updateAnalysis = (dt, tSec) => {
        solarAnalysis.update(dt);
        const harborTime = replay.update(tSec);
        env.updateFrame(dt, harborTime);
        const nightBoost = env.getNightBoost();
        landmarks.updateLandmarks(harborTime, nightBoost);
        marineOps.updateMarineOps(harborTime, nightBoost);
        infraAlerts.update(tSec);
        search.update(tSec);
      };
      const queued = progress.finish();
      await installShare(app, { section, replay, comparison });
      if (queued.tide !== undefined) {
        app.applyTideNAVD88(queued.tide, "Custom Tide");
      }
      queued.camera?.click();
      queued.queuedButton?.click();
      const input =
        document.querySelector<HTMLInputElement>("#town-search-input");
      if (input?.value && document.activeElement === input) {
        input.dispatchEvent(new Event("input"));
      }
      sceneCtx.markReady();
      window.addEventListener("twin-address", e => {
        const params = new URLSearchParams(location.search);
        const asset = params.get("asset");
        if (asset) {
          if (infraAlerts.focusAndInspectAsset(asset)) e.preventDefault();
        } else if (!params.has("focus")) inspector.closeAsset();
      });
      Object.defineProperty(app, "lodMode", {
        get: () => progressiveLod.mode,
        enumerable: true,
        configurable: true,
      });
      Object.assign(app, {
        progressiveLod,
        getLodMetrics: () => progressiveLod.getMetrics(),
      });
      Object.assign(window, { __PTOWN_APP__: app });
    })();
    return localStartPromise;
  }

  if (direct) {
    await ensureLocalStarted();
  } else {
    await mountCooperativeWorld();
  }
}

// Works before the town and tools finish loading.
document.addEventListener("click", (e) => {
  const id = (e.target as Element).closest<HTMLElement>("[data-focus-asset]")?.dataset.focusAsset;
  if (id) void openFocus(id);
});
window.addEventListener("twin-address", e => {
  // An asset needs the full scene, which adds its own listener when it is ready.
  if (followAddress() && !new URLSearchParams(location.search).has("asset")) e.preventDefault();
});
setupMeeting();
bootstrap().catch((err) => {
  console.error("MacMillan Pier Digital Twin failed to initialize:", err);
  const readout =
    document.getElementById("startup") ??
    document.getElementById("hover-readout");
  if (readout) {
    readout.textContent = `Load error: ${
      err instanceof Error ? err.message : String(err)
    }`;
  }
});
