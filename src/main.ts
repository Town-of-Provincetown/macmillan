import "./styles/main.css";
import * as THREE from "three";
import { NAVD88_IN_MLW, pierLocalToTown } from "./core/coords";
import { initScene, TILT_THRESHOLD_PHI, type SceneContext } from "./core/scene";
import { createPierTextures } from "./core/textures";
import type { PierData } from "./core/types";
import { createEnvironment } from "./env/environment";
import { buildMacMillanPier } from "./pier/buildMacMillanPier";
import type { MarineOpsController } from "./sim/marineOps";
import type { ViewshedAndMassingController } from "./sim/viewshed";
import { readView } from "./core/viewState";
import { startup } from "./ui/startup";
import { handleGraphicsLoss, showGraphicsNotice, watchConnection } from "./ui/connection";
import { initTownTerrain, type LoadedTileInfo } from "./town/terrain";
import { createWaterSurface, type WaterSurfaceController } from "./town/waterShader";
import type { AppController } from "./ui/controls";
import { preDetectBoardConfig } from "./ui/boardMode";
import { createLabelManager } from "./ui/labels";
import { createInspector } from "./ui/inspector";
import { focusIsOpen, focusName, followAddress, openFocus } from "./focus";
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
  // A close-up link loads only that asset, not the town.
  const focus = new URLSearchParams(location.search).get("focus");
  if (focusName(focus)) return openFocus(focus!, true);
  const query = new URLSearchParams(location.search);
  const wrap = document.getElementById("canvas-wrap");
  const labelsEl = document.getElementById("labels-layer");
  if (!wrap || !labelsEl) {
    throw new Error("Missing #canvas-wrap or #labels-layer mount points");
  }

  const progress = startup();
  const preBoard = preDetectBoardConfig();
  let sceneCtx: SceneContext;
  try {
    sceneCtx = initScene(wrap, {
      initialBoardMode: preBoard.initialBoardMode,
      initialPerfPref: preBoard.urlPerfOverride ?? preBoard.perfPreference,
    });
  } catch (error) {
    console.error("3D graphics unavailable", error);
    progress.finish();
    return showGraphicsNotice("This device or browser can't show the 3D view.");
  }
  let app: AppController | undefined;
  handleGraphicsLoss(sceneCtx.renderer.domElement);
  watchConnection(() => {
    const running = app;
    if (!running?.state.livePinned) return;
    running.env.setLivePinned(false);
    running.state.livePinned = false;
  });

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
      app?.applyTideNAVD88(waterLevelNAVD88, labelName);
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

  const waterFog = water.getSeabedUniforms().uFogDensity;
  let nominalFog = waterFog.value;
  let writtenFog: number | null = null;

  let updateAnalysis: ((dt: number, time: number) => void) | undefined;
  let beforeRender: (() => void) | undefined;
  let lastFrameMs = -Infinity;
  const orbit = sceneCtx.controls;

  function animate(nowMs: number): void {
    if (document.hidden || focusIsOpen()) {
      requestAnimationFrame(animate);
      return;
    }
    const moving = orbit.isInteracting();
    const idleSoftware = sceneCtx.isSoftwareRenderer && !updateAnalysis && !moving;
    if (
      (idleSoftware && nowMs - lastFrameMs < 1000) ||
      (!moving && nowMs - lastFrameMs < 31)
    ) {
      requestAnimationFrame(animate);
      return;
    }
    const dt = lastFrameMs > 0
      ? Math.min(0.05, Math.max(0.001, (nowMs - lastFrameMs) * 0.001))
      : 1 / 60;
    lastFrameMs = nowMs;
    const t0 = performance.now();
    if (updateAnalysis) updateAnalysis(dt, nowMs * 0.001);
    else env.updateFrame(dt, nowMs * 0.001);
    orbit.updateCamera(dt);

    // Clear the water fog as the camera turns to look straight down.
    if (writtenFog === null || Math.abs(waterFog.value - writtenFog) > 1e-8) {
      nominalFog = waterFog.value;
    }
    const fogT = THREE.MathUtils.clamp((orbit.phi - 0.15) / (0.45 - 0.15), 0, 1);
    waterFog.value = orbit.phi < TILT_THRESHOLD_PHI ? 0 : nominalFog * fogT;
    writtenFog = waterFog.value;

    terrain.update(sceneCtx.camera.position, orbit.target);
    beforeRender?.();
    sceneCtx.renderer.render(sceneCtx.scene, sceneCtx.camera);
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

  // Show the pier before the town and the tools load.
  await new Promise<void>((resolve) =>
    requestAnimationFrame((now) => {
      animate(now);
      resolve();
    })
  );
  progress.useScene(sceneCtx);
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
    { createSearchBar },
    { createFloodEngine },
    { createMarineOps },
    { createPierInfraController },
    { createSolarAnalysis },
    { createViewshedAndMassing },
    { buildTownBuildings },
    { buildCoastalStructures },
    { buildLandmarks },
    { buildRoads },
    { initSection },
    { installFloodComparison },
    { installShare },
  ] = await load("Tools", () =>
    Promise.all([
      import("./ui/controls"),
      import("./ui/measure"),
      import("./ui/impactScorecard"),
      import("./ui/search"),
      import("./sim/floodEngine"),
      import("./sim/marineOps"),
      import("./sim/pierInfra"),
      import("./sim/solarAnalysis"),
      import("./sim/viewshed"),
      import("./town/buildings"),
      import("./town/coastalStructures"),
      import("./town/landmarks"),
      import("./town/roads"),
      import("./ui/section"),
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

  const [coastalStructures, townBuildings, landmarks, roads] =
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
      load("Roads", () => buildRoads(sceneCtx, labels)),
    ]);
  roads.conformToTerrain(terrain);
  const progressiveLod = installProgressiveLod({
    sceneCtx,
    pier,
    townBuildings,
    coastalStructures,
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
        roads,
        labels,
        inspector,
        initialWaterLevelNAVD88: 9.3 - NAVD88_IN_MLW,
        onScorecardUpdate(data) {
          impactScorecard.update(data, app ? app.state.datum : "MLW");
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

  terrain.onSurfaceChanged((dirtyBounds) => {
    roads.conformToTerrain(terrain, dirtyBounds);
  });

  const pierInfra = await load("Infrastructure", () =>
    createPierInfraController({
      sceneCtx,
      pier,
      floodEngine,
      inspector,
      getCtx: getAppCtx,
    })
  );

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
        onSelect: () => void pierInfra.openAsset(asset.assetId),
      };
    })
  );
  const ryder = roads.segments.find(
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

  app = wireUIAndInteractions({
    pierData,
    sceneCtx,
    pier,
    terrain,
    water,
    coastalStructures,
    townBuildings,
    landmarks,
    roads,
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
    pierInfra,
    preBoard,
  });

  impactScorecard.element.style.removeProperty("display");
  const section = initSection(sceneCtx, pierData, app, pierInfra, inspector);
  const comparison = installFloodComparison(app);
  beforeRender = () => section.update();
  updateAnalysis = (dt, tSec) => {
    solarAnalysis.update(dt);
    env.updateFrame(dt, tSec);
    const nightBoost = env.getNightBoost();
    landmarks.updateLandmarks(tSec, nightBoost);
    marineOps.updateMarineOps(tSec, nightBoost);
    search.update(tSec);
  };
  const queued = progress.finish();
  await installShare(app, { section, comparison });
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
  window.addEventListener("twin-address", e => {
    const params = new URLSearchParams(location.search);
    const asset = params.get("asset");
    if (asset) {
      if (pierInfra.openAsset(asset)) e.preventDefault();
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
}

// Earlier versions kept a relay address, a staff token and simulated alarms here.
try {
  localStorage.removeItem("ptown.pierRelayConfig.v1");
  localStorage.removeItem("ptown.pierInfraOverrides.v1");
  sessionStorage.removeItem("ptown.pierRelayStaffToken.v1");
} catch { /* Storage can be blocked. */ }

// Works before the town and tools finish loading.
document.addEventListener("click", (e) => {
  const id = (e.target as Element).closest<HTMLElement>("[data-focus-asset]")?.dataset.focusAsset;
  if (id) void openFocus(id);
});
window.addEventListener("twin-address", e => {
  // An asset needs the full scene, which adds its own listener when it is ready.
  if (followAddress() && !new URLSearchParams(location.search).has("asset")) e.preventDefault();
});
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
