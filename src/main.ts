import "./styles/main.css";
import { openWorld, type Destination, type LocalView } from "./ui/world";
import { NAVD88_IN_MLW } from "./core/coords";
import { initScene } from "./core/scene";
import { createPierTextures } from "./core/textures";
import type { PierData } from "./core/types";
import { createEnvironment } from "./env/environment";
import { buildMacMillanPier } from "./pier/buildMacMillanPier";
import type { MarineOpsController } from "./sim/marineOps";
import type { ViewshedAndMassingController } from "./sim/viewshed";
import { startup } from "./ui/startup";
import { setupMeeting, watchGraphics, showMap } from "./ui/meeting";
import { initTownTerrain, type LoadedTileInfo } from "./town/terrain";
import { createWaterSurface, type WaterSurfaceController } from "./town/waterShader";
import type { AppController } from "./ui/controls";
import { preDetectBoardConfig } from "./ui/boardMode";
import { createLabelManager } from "./ui/labels";
import { createInspector } from "./ui/inspector";

declare const __MHW_MASK__: [number[], number[]];

function expandMask(changes: number[]) {
  const grid = new Int16Array(512 * 384).fill(32767);
  for (let i = 0; i < changes.length; i += 2) grid.fill(-32768, changes[i], changes[i + 1]);
  return grid;
}

async function loadPierData(): Promise<PierData> {
  const url = `${import.meta.env.BASE_URL}data/pier/macmillan_pier.json`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to load MacMillan Pier fixture (${res.status}) from ${url}`);
  }
  return (await res.json()) as PierData;
}

async function bootstrap(): Promise<void> {
  if (new URLSearchParams(location.search).get("map") === "2d") return showMap();
  const query = new URLSearchParams(location.search);
  const direct = ["asset","view","relay","mode","benchmark"].some(key => query.has(key));
  const entry = direct ? null : await openWorld(undefined, true);
  document.body.classList.toggle("minimal-twin", !!entry);
  const progress = startup();
  const wrap = document.getElementById("canvas-wrap");
  const labelsLayer = document.getElementById("labels-layer");
  if (!wrap || !labelsLayer) {
    throw new Error("Missing #canvas-wrap or #labels-layer mount points");
  }

  const preBoard = preDetectBoardConfig();
  let sceneCtx: ReturnType<typeof initScene>;
  try {
    sceneCtx = initScene(wrap, {
      initialBoardMode: preBoard.initialBoardMode,
      initialPerfPref: preBoard.urlPerfOverride ?? preBoard.perfPreference,
    });
  } catch {
    entry?.reveal?.();
    progress.finish();
    return showMap();
  }
  let app!: AppController;
  const inMap = watchGraphics(sceneCtx, () => app, () => app?.search);
  const orbit = sceneCtx.controls;
  let reveal: Destination["reveal"];
  let approach: ((now: number) => void) | undefined;
  function pierOverview() {
    sceneCtx.setCameraPreset("overview");
    // Look along the deck on narrow screens so both ends stay in frame.
    const portrait = Math.max(0,Math.min(1,1.45-innerWidth/innerHeight));
    orbit.tTheta += .85*portrait;
    orbit.tRadius += 600*portrait;
  }
  function enterTown(destination: Destination | null) {
    if (!destination) return;
    const {view,approachPier} = destination;
    reveal = destination.reveal;
    if (view === "pier" || approachPier) pierOverview();
    if (view === "pier") {
      orbit.target.copy(orbit.tTarget);
      orbit.theta = orbit.tTheta;
      orbit.phi = orbit.tPhi;
      orbit.radius = orbit.tRadius;
      return;
    }
    const target = orbit.tTarget.clone();
    const {tRadius,tTheta,tPhi} = orbit;
    // Start north-up at exactly the scale and position of the aerial view.
    // Zoom in equal ratios, then introduce the tilt as the pier fills the frame.
    const sample = (t: number) => {
      const zoom = t*t*(3-2*t);
      const tilt = zoom*zoom;
      orbit.tTarget.set(view.x,0,view.z).lerp(target,zoom);
      orbit.target.copy(orbit.tTarget);
      orbit.radius = orbit.tRadius = view.radius * (tRadius/view.radius)**zoom;
      orbit.theta = orbit.tTheta = tTheta*tilt;
      orbit.phi = orbit.tPhi = .01 + (tPhi-.01)*tilt;
    };
    sample(0);
    if (!approachPier) return;
    const events = new AbortController();
    const stop = () => {
      approach = undefined;
      events.abort();
    };
    for (const event of ["pointerdown","wheel","keydown"]) {
      document.addEventListener(event,stop,{capture:true,passive:true,signal:events.signal});
    }
    let start: number | undefined;
    approach = now => {
      start ??= now;
      const t = Math.min(1,(now-start)/1450);
      sample(t);
      if (t === 1) stop();
    };
  }
  enterTown(entry);
  async function world(from?: LocalView) {
    if (document.getElementById("world-map") || inMap()) return;
    const destination = await openWorld(from);
    if (destination) {
      document.querySelector<HTMLButtonElement>('#public-modes [data-workspace="explore"]')?.click();
      document.body.classList.add("minimal-twin");
      enterTown(destination);
    }
  }
  orbit.onZoomOut = () => void world({x:orbit.tTarget.x,z:orbit.tTarget.z,radius:orbit.tRadius});
  document.getElementById("btn-world")!.onclick = () => {
    document.getElementById("btn-dock-views")!.click();
    void world();
  };
  document.getElementById("local-earth")!.onclick = () => void world();
  document.getElementById("local-pier")!.onclick = pierOverview;
  const tilt = document.getElementById("local-tilt")!;
  tilt.onclick = () => {
    if (orbit.tPhi >= .25) orbit.resetNorth();
    orbit.togglePlanView();
  };
  document.getElementById("local-tools")!.onclick = () => {
    document.body.classList.remove("minimal-twin");
    window.dispatchEvent(new Event("resize"));
  };
  document.getElementById("hide-tools")!.onclick = () => {
    document.querySelector<HTMLButtonElement>('#public-modes [data-workspace="explore"]')!.click();
    document.body.classList.add("minimal-twin");
  };
  const pierData = await progress.load("Pier", loadPierData);
  const textures = createPierTextures();
  const labels = createLabelManager(labelsLayer);
  const pier = buildMacMillanPier(sceneCtx, pierData, textures, labels);
  const inspector = createInspector(pierData, pier);
  let viewshedRef: ViewshedAndMassingController | null = null;
  let waterRef: WaterSurfaceController | null = null;
  const earlyLoadedTiles: LoadedTileInfo[] = [];

  const terrain = await progress.load("Terrain", () => initTownTerrain(sceneCtx, {
    parentGroup: pier.shoreRoot,
    isSoftwareRenderer: sceneCtx.isSoftwareRenderer,
    onTileLoaded(info) {
      if (waterRef) {
        waterRef.ingestTerrainTile(info);
      } else {
        earlyLoadedTiles.push(info);
      }
    },
  }));

  const water = await progress.load("Shoreline", () => createWaterSurface(sceneCtx, terrain.manifest));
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
  let updateAnalysis: ((dt: number, time: number) => void) | undefined;
  let beforeRender: (() => void) | undefined;
  let lastFrameMs = -Infinity;
  const benchmark = new URLSearchParams(location.search).get("benchmark") === "1";
  function animate(nowMs: number): void {
    // Let network callbacks and controls run while software rendering is slow.
    const moving = approach || sceneCtx.controls.isInteracting();
    const idleSoftware = sceneCtx.isSoftwareRenderer && !updateAnalysis && !moving;
    const behindWorld = document.getElementById("world-map");
    if (inMap() || behindWorld || document.hidden || (idleSoftware && nowMs - lastFrameMs < 1000) || (!benchmark && !moving && nowMs-lastFrameMs < 31)) {
      requestAnimationFrame(animate);
      return;
    }
    const dt = Math.min(0.05, Math.max(0.001, (nowMs-lastFrameMs)*0.001));
    lastFrameMs = nowMs;
    const t0 = performance.now();
    if (updateAnalysis) updateAnalysis(dt, nowMs * 0.001);
    else env.updateFrame(dt, nowMs * 0.001);
    // Exclude the cost of compiling the first frame from the flight time.
    if (!reveal) approach?.(nowMs);
    sceneCtx.controls.updateCamera(dt);
    const nextTilt = orbit.tPhi < .25 ? "3D" : "2D";
    if (tilt.textContent !== nextTilt) tilt.textContent = nextTilt;
    terrain.update(sceneCtx.camera.position, sceneCtx.controls.target);
    beforeRender?.();
    sceneCtx.renderer.render(sceneCtx.scene, sceneCtx.camera);
    reveal?.();
    reveal = undefined;
    labels.update(sceneCtx.camera, app?.state.showLabels ?? true, id => sceneCtx.layers.isVisible(id));
    const cost = performance.now() - t0;
    if (sceneCtx.isSoftwareRenderer && cost > 35) {
      setTimeout(() => requestAnimationFrame(animate), Math.min(220, Math.round(cost * 0.25) + 45));
    } else requestAnimationFrame(animate);
  }
  await new Promise<void>(resolve => requestAnimationFrame(now => {
    animate(now);
    resolve();
  }));
  await progress.wait(sceneCtx, !!entry);
  const {load} = progress;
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
  ] = await load("Tools", () => Promise.all([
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
  ]));
  terrain.startTownStream();
  const measure = createMeasureTool(sceneCtx.scene, {
    onActiveChange(active) {
      if (active) viewshedRef?.setPickMode(null);
    },
  });

  const [coastalStructures, townBuildings, landmarks, roadsAndCanopy] = await Promise.all([
    load("Coast", () => buildCoastalStructures(sceneCtx, pier.shoreRoot, terrain, inspector, labels)),
    load("Buildings", () => buildTownBuildings(sceneCtx)),
    load("Landmarks", () => buildLandmarks(sceneCtx, labels)),
    load("Roads", () => buildRoadsAndCanopy(sceneCtx, labels)),
  ]);
  roadsAndCanopy.conformToTerrain(terrain);
  const impactScorecard = createImpactScorecard();
  impactScorecard.element.style.display = "none";
  const [search, floodEngine, marineOps] = await Promise.all([
    load("Search", () => createSearchBar({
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
    })),
    load("Flood", () => createFloodEngine({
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
    })),
    load("Marine", () => createMarineOps({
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
    })),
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

  const pierInfra = await load("Infrastructure", () => createPierInfraController({
    sceneCtx,
    pier,
    floodEngine,
    inspector,
  }));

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
              inspector.open({ inspKey: "pierInfra", customData: cur }, getAppCtx());
            }
          },
        };
      })
    );
  };
  const ryder = roadsAndCanopy.segments.find(segment => segment.name === "Ryder Street");
  if (ryder) {
    const [x,z,y] = ryder.pts[Math.floor(ryder.pts.length / 2)];
    search.setDynamicEntries("waterfront", [{
      entry: ["road:ryder", "Ryder Street", "Waterfront comparison", x, y, z, "center"],
      onSelect() {
        inspector.close();
        sceneCtx.controls.tRadius = 1150;
      },
    }]);
  }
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
  updateAnalysis = (dt,tSec) => {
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
  await installShare(app, {section, replay, comparison});
  if (queued.tide !== undefined) app.applyTideNAVD88(queued.tide, "Custom Tide");
  queued.queuedButton?.click();
  const input = document.querySelector<HTMLInputElement>("#town-search-input");
  if (input?.value && document.activeElement === input) input.dispatchEvent(new Event("input"));
  sceneCtx.markReady();
  Object.assign(window, { __PTOWN_APP__: app });
}

setupMeeting();
bootstrap().catch((err) => {
  console.error("MacMillan Pier Digital Twin failed to initialize:", err);
  const readout = document.getElementById("startup") ?? document.getElementById("hover-readout");
  if (readout) {
    readout.textContent = `Load error: ${err instanceof Error ? err.message : String(err)}`;
  }
});
