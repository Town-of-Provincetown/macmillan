import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import {
  acceleratedRaycast,
  computeBoundsTree,
  disposeBoundsTree,
} from "three-mesh-bvh";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      !/\.[a-z0-9]+$/i.test(specifier) &&
      context.parentURL?.startsWith("file:")
    ) {
      const candidate = new URL(specifier + ".ts", context.parentURL);
      if (fs.existsSync(fileURLToPath(candidate))) {
        return nextResolve(candidate.href, context);
      }
    }
    return nextResolve(specifier, context);
  },
});

const { installPierDetail } = await import("../src/pier/detail.ts");
const { buildTownBuildings } = await import("../src/town/buildings.ts");
const { cullCanopy } = await import("../src/town/cullCanopy.ts");
const {
  installProgressiveLod,
  LOD_THRESHOLDS,
  parseLodMode,
  stepHysteresis,
} = await import("../src/town/progressiveLod.ts");
const { createViewshedAndMassing } = await import("../src/sim/viewshed.ts");

THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;
THREE.BufferGeometry.prototype.disposeBoundsTree = disposeBoundsTree;
THREE.Mesh.prototype.raycast = acceleratedRaycast;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");

function createMockSceneContext(initialPos = new THREE.Vector3(0, 2500, 0)) {
  const drawCallbacks = [];
  const camera = new THREE.PerspectiveCamera(46, 1366 / 768, 2, 115000);
  camera.position.copy(initialPos);
  const target = new THREE.Vector3(0, 0, 0);
  camera.lookAt(target);
  camera.updateMatrixWorld(true);

  const raycaster = new THREE.Raycaster();
  raycaster.firstHitOnly = true;

  const scene = new THREE.Scene();
  const visibleLayers = new Map([
    ["canopy", true],
    ["townBuildings", true],
    ["coastalStructures", true],
    ["townXray", false],
  ]);

  const ctx = {
    beforeDraw(cb) {
      drawCallbacks.push(cb);
    },
    runDraw(pressure = 0) {
      camera.lookAt(target);
      camera.updateMatrixWorld(true);
      for (const cb of drawCallbacks) cb(pressure);
    },
    camera,
    raycaster,
    scene,
    renderer: { clippingPlanes: [] },
    controls: {
      target,
      get radius() {
        return camera.position.distanceTo(target);
      },
    },
    layers: {
      registerLayer(_id, grp, visible = true) {
        grp.visible = visible;
        return grp;
      },
      isVisible(id) {
        return visibleLayers.get(id) ?? true;
      },
      setVisible(id, v) {
        visibleLayers.set(id, v);
      },
    },
    setupCsmObject() {},
    setupCsmMaterial() {},
    computeBvhForObject() {},
    visibleLayers,
  };

  return ctx;
}

async function runUnitChecks() {
  console.log("=== 1. URL Flag Parsing (?lod=progressive|full) ===");
  assert.equal(parseLodMode(""), "progressive");
  assert.equal(parseLodMode("?mode=desktop"), "progressive");
  assert.equal(parseLodMode("?lod=progressive"), "progressive");
  assert.equal(parseLodMode("?lod=full"), "full");
  assert.equal(parseLodMode("?worldBenchmark=1&lod=FULL"), "full");
  assert.equal(parseLodMode("?worldBenchmark=1&lod=invalid"), "progressive");
  console.log("  PASS: parseLodMode defaults to progressive and honors ?lod=full");

  console.log("=== 2. Hysteresis & Reversal Stability ===");
  // Buildings: enter < 9000, exit >= 11000
  assert.equal(stepHysteresis(false, 8999, 9000, 11000, true), false);
  assert.equal(stepHysteresis(false, 10999, 9000, 11000, true), false);
  assert.equal(stepHysteresis(false, 11000, 9000, 11000, true), true);
  assert.equal(stepHysteresis(true, 10999, 9000, 11000, true), true);
  assert.equal(stepHysteresis(true, 9000, 9000, 11000, true), true);
  assert.equal(stepHysteresis(true, 8999, 9000, 11000, true), false);

  let proxyState = false;
  let canopyCulled = false;
  let pilesCulled = false;
  const mockBuildings = {
    setUseProxy(v) {
      proxyState = v;
    },
    isUsingProxy: () => proxyState,
  };
  const mockCoastal = {
    setPilesCulled(v) {
      pilesCulled = v;
    },
    arePilesCulled: () => pilesCulled,
  };
  let canopyDistEnabled = false;
  const mockRoadsCanopy = {
    setCanopyDistanceCullingEnabled(v) {
      canopyDistEnabled = v;
    },
    setCanopyDistanceCulled(v) {
      canopyCulled = Boolean(v);
    },
    isCanopyDistanceCulled: () => canopyCulled,
  };

  const ctx = createMockSceneContext(new THREE.Vector3(0, 2500, 0));
  const lod = installProgressiveLod({
    sceneCtx: ctx,
    townBuildings: mockBuildings,
    coastalStructures: mockCoastal,
    roadsAndCanopy: mockRoadsCanopy,
    initialMode: "progressive",
  });
  assert.equal(canopyDistEnabled, true);
  assert.equal(lod.mode, "progressive");
  assert.equal(proxyState, false);
  assert.equal(canopyCulled, false);
  assert.equal(pilesCulled, false);

  // Sweep outward 2500 -> 13000
  lod.update(4800);
  assert.equal(pilesCulled, false);
  lod.update(4801);
  assert.equal(pilesCulled, true);
  // Oscillate inside coastal deadband [4000, 4800] -> zero transitions
  const tBeforeCoastOsc = lod.getMetrics().transitions;
  for (const d of [4799, 4100, 4650, 4000, 4750]) {
    lod.update(d);
    assert.equal(pilesCulled, true);
  }
  assert.equal(lod.getMetrics().transitions, tBeforeCoastOsc);

  lod.update(10999);
  assert.equal(proxyState, false);
  assert.equal(canopyCulled, false);

  lod.update(11000);
  assert.equal(proxyState, true);
  assert.equal(canopyCulled, false);

  lod.update(11500);
  assert.equal(canopyCulled, false);
  lod.update(11501);
  assert.equal(canopyCulled, true);

  // Slow oscillation inside buildings/canopy deadbands -> zero flicker
  const tBeforeBldgOsc = lod.getMetrics().transitions;
  for (const d of [10900, 9500, 10800, 9600, 10500]) {
    lod.update(d);
    assert.equal(proxyState, true);
    assert.equal(canopyCulled, true);
  }
  assert.equal(lod.getMetrics().transitions, tBeforeBldgOsc);

  // Sweep back inward
  lod.update(9499);
  assert.equal(canopyCulled, true ? false : true);
  assert.equal(canopyCulled, false);
  assert.equal(proxyState, true);
  lod.update(8999);
  assert.equal(proxyState, false);
  lod.update(3999);
  assert.equal(pilesCulled, false);

  // Stale transition cancellation on rapid reversal
  let staleFired = false;
  lod.update(12000);
  lod.scheduleTransition("zoom-out-extra", () => {
    staleFired = true;
  });
  lod.update(11000); // direction reversed (< 12000) -> cancels stale queued transition
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(staleFired, false);
  assert(lod.getMetrics().cancelledTransitions >= 1);

  // ?lod=full disables progressive proxy/culling at 13,000 ft
  lod.setMode("full");
  lod.update(13000);
  assert.equal(proxyState, false);
  assert.equal(canopyCulled, false);
  assert.equal(pilesCulled, false);
  assert.equal(canopyDistEnabled, false);
  console.log("  PASS: Hysteresis bands, reversal cancellation, and ?lod=full verified");

  console.log("=== 3. Pier Detail (Substructure >3800/<3000 + Furniture >4800/<4000) ===");
  const pierCtx = createMockSceneContext(new THREE.Vector3(100, 10 + 2500, 750));
  const deck = new THREE.Group();
  const supports = new THREE.Group();
  const utilities = new THREE.Group();
  const matDeck = new THREE.MeshBasicMaterial();
  const matCurb = new THREE.MeshBasicMaterial();
  const matPole = new THREE.MeshBasicMaterial();
  const matRail = new THREE.MeshBasicMaterial();

  for (let i = 0; i < 4; i++) deck.add(new THREE.Mesh(new THREE.BoxGeometry(), matDeck));
  const curbs = [];
  for (let i = 0; i < 4; i++) {
    const c = new THREE.Mesh(new THREE.BoxGeometry(), matCurb);
    curbs.push(c);
    deck.add(c);
  }
  const piles = new THREE.InstancedMesh(new THREE.BoxGeometry(), matDeck, 5);
  supports.add(piles);
  for (let i = 0; i < 5; i++) {
    utilities.add(new THREE.Mesh(new THREE.BoxGeometry(), matPole));
  }
  const rail = new THREE.Mesh(new THREE.BoxGeometry(), matRail);

  let pierProgressive = true;
  const detailCtrl = installPierDetail(pierCtx, deck, supports, {
    furnitureMeshes: [...curbs, rail],
    furnitureGroups: [utilities],
    progressiveEnabled: () => pierProgressive,
  });

  // At 2500 ft: everything visible on camera layers (0 or 2), originals on pick layer 1
  pierCtx.runDraw();
  assert.equal(detailCtrl.getState().farSubstructure, false);
  assert.equal(detailCtrl.getState().farFurniture, false);
  assert.equal(piles.layers.test(pierCtx.camera.layers), true);
  assert.equal(rail.layers.test(pierCtx.camera.layers), true);
  assert.equal(utilities.children.at(-1).userData.noExport, true);
  assert.equal(utilities.children.at(-1).visible, true);

  // At 4200 ft: substructure culled (>3800), furniture STILL visible (<=4800)
  pierCtx.camera.position.set(100, 10 + 4200, 750);
  pierCtx.runDraw();
  assert.equal(detailCtrl.getState().farSubstructure, true);
  assert.equal(detailCtrl.getState().farFurniture, false);
  assert.equal(piles.layers.test(pierCtx.camera.layers), false);
  assert.equal(piles.layers.test(pierCtx.raycaster.layers), true);
  assert.equal(rail.layers.test(pierCtx.camera.layers), true);

  // At 4900 ft: furniture ALSO culled (>4800), pick layer 1 & visible=true preserved
  pierCtx.camera.position.set(100, 10 + 4900, 750);
  pierCtx.runDraw();
  assert.equal(detailCtrl.getState().farFurniture, true);
  assert.equal(rail.layers.test(pierCtx.camera.layers), false);
  assert.equal(rail.layers.test(pierCtx.raycaster.layers), true);
  assert.equal(rail.visible, true);
  assert.equal(utilities.children.at(-1).visible, false); // batch hidden
  assert.equal(utilities.children[0].visible, true); // original stays visible for export
  assert.equal(utilities.children[0].layers.test(pierCtx.raycaster.layers), true);

  // Return to 4200 ft: furniture stays culled (>4000 hysteresis)
  pierCtx.camera.position.set(100, 10 + 4200, 750);
  pierCtx.runDraw();
  assert.equal(detailCtrl.getState().farFurniture, true);

  // Return to 3500 ft: furniture returns (<4000), substructure stays culled (>3000)
  pierCtx.camera.position.set(100, 10 + 3500, 750);
  pierCtx.runDraw();
  assert.equal(detailCtrl.getState().farFurniture, false);
  assert.equal(detailCtrl.getState().farSubstructure, true);
  assert.equal(rail.layers.test(pierCtx.camera.layers), true);

  // Section / X-ray keeps both visible even at 6000 ft
  pierCtx.camera.position.set(100, 10 + 6000, 750);
  pierCtx.layers.setVisible("townXray", true);
  pierCtx.runDraw();
  assert.equal(detailCtrl.getState().farSubstructure, false);
  assert.equal(detailCtrl.getState().farFurniture, false);
  pierCtx.layers.setVisible("townXray", false);

  // ?lod=full keeps furniture visible at 6000 ft
  pierProgressive = false;
  pierCtx.runDraw();
  assert.equal(detailCtrl.getState().farFurniture, false);
  console.log("  PASS: Pier detail substructure & furniture hysteresis + layer 1 picking + noExport verified");

  console.log("=== 4. Town Buildings Proxy Mesh, Raycast Picking & Flood Color Sync ===");
  const prevFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const rel = String(url).replace(/^\/+/, "");
    const abs = path.join(ROOT_DIR, "public", rel);
    const data = fs.readFileSync(abs, "utf-8");
    return {
      ok: true,
      status: 200,
      async json() {
        return JSON.parse(data);
      },
    };
  };
  let townBuildings;
  try {
    const bCtx = createMockSceneContext(new THREE.Vector3(0, 2500, 0));
    townBuildings = await buildTownBuildings(bCtx);
  } finally {
    globalThis.fetch = prevFetch;
  }

  assert.equal(townBuildings.buildings.length, 3282);
  let fullTris = 0;
  let proxyTris = 0;
  for (const ch of townBuildings.chunks) {
    const fullPos = ch.mesh.geometry.getAttribute("position");
    const proxyPos = ch.proxyMesh.geometry.getAttribute("position");
    fullTris += fullPos.count / 3;
    proxyTris += proxyPos.count / 3;
    assert.equal(ch.proxyMesh.userData.noExport, true);
    assert.equal(ch.proxyMesh.visible, false);
  }
  assert.equal(proxyTris, 3282 * 12);
  console.log(`  Town Buildings: full=${fullTris.toLocaleString()} tris vs proxy=${proxyTris.toLocaleString()} tris (${((1 - proxyTris / fullTris) * 100).toFixed(1)}% reduction)`);

  // Activate proxy (simulating > 11,000 ft)
  townBuildings.setUseProxy(true);
  assert.equal(townBuildings.isUsingProxy(), true);
  for (const ch of townBuildings.chunks) {
    assert.equal(ch.mesh.visible, true);
    assert.equal(ch.mesh.layers.mask, 1 << 1);
    assert.equal(ch.proxyMesh.visible, true);
    assert.equal(ch.proxyMesh.layers.mask, 1 << 2);
  }

  // Raycast pick while proxy is active -> must hit authoritative ch.mesh and resolve exact BuildingRecord
  const sampleBldg = townBuildings.buildings[0];
  const pickRay = new THREE.Raycaster(
    new THREE.Vector3(sampleBldg.cx, sampleBldg.groundNavd88Ft + sampleBldg.ridgeFt + 200, sampleBldg.cz),
    new THREE.Vector3(0, -1, 0)
  );
  pickRay.firstHitOnly = true;
  pickRay.layers.enable(1);
  const hits = pickRay.intersectObjects(townBuildings.clickableObjects, false);
  assert(hits.length > 0, "Raycaster on layer 1 must hit full-res building mesh when proxy is active");
  const picked = townBuildings.getBuildingFromHit(hits[0].object, hits[0].faceIndex);
  assert(picked !== null);
  assert.equal(picked.id, sampleBldg.id);
  assert.deepEqual(townBuildings.getById(sampleBldg.id), sampleBldg);

  // Flood color sync onto BOTH full-res and proxy meshes
  townBuildings.setBuildingColors((b) => (b.id === sampleBldg.id ? 0xef4444 : null), {
    shadeParts: true,
  });
  const firstChunk = townBuildings.chunks[0];
  const fullCol = firstChunk.mesh.geometry.getAttribute("color");
  const proxyCol = firstChunk.proxyMesh.geometry.getAttribute("color");
  const r0 = firstChunk.buildingVertRanges[0];
  const pr0 = firstChunk.proxyVertRanges[0];
  // Roof shade is 0.84 * red
  assert(Math.abs(fullCol.getX(r0.roofVStart) - proxyCol.getX(pr0.roofVStart)) < 1e-4);
  assert(proxyCol.getX(pr0.roofVStart) > 0.7 && proxyCol.getY(pr0.roofVStart) < 0.25);

  townBuildings.resetBuildingColors();
  assert(Math.abs(proxyCol.getX(pr0.roofVStart) - firstChunk.proxyBaseColors[pr0.roofVStart * 3]) < 1e-5);
  console.log("  PASS: Buildings proxy triangles, layer 1 picking, getById/getBuildingFromHit, and color sync verified");

  console.log("=== 5. Canopy Cull Distance Integration ===");
  const cCtx = createMockSceneContext(new THREE.Vector3(0, 2500, 0));
  const cMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 4);
  for (let i = 0; i < 4; i++) {
    cMesh.setMatrixAt(i, new THREE.Matrix4().makeTranslation(i * 10, 10, 0));
    cMesh.setColorAt(i, new THREE.Color(0x22c55e));
  }
  const cCtrl = cullCanopy(cCtx, [cMesh], {
    distanceCulling: true,
    enterBelowFt: LOD_THRESHOLDS.canopy.enterBelowFt,
    exitAboveFt: LOD_THRESHOLDS.canopy.exitAboveFt,
  });
  cCtx.runDraw();
  assert.equal(cMesh.visible, true);
  assert.equal(cCtrl.isDistanceCulled(), false);

  cCtx.camera.position.set(0, 12000, 0);
  cCtx.runDraw();
  assert.equal(cMesh.visible, false);
  assert.equal(cCtrl.isDistanceCulled(), true);

  cCtx.camera.position.set(0, 10000, 0);
  cCtx.runDraw();
  assert.equal(cMesh.visible, false);

  cCtx.camera.position.set(0, 9000, 0);
  cCtx.runDraw();
  assert.equal(cMesh.visible, true);
  assert.equal(cCtrl.isDistanceCulled(), false);
  console.log("  PASS: Canopy distance hysteresis verified");

  console.log("=== 6. Viewshed Occlusion Invariance (Layer 1 Building Proxy Active) ===");
  const prevDoc = globalThis.document;
  globalThis.document = {
    getElementById: () => null,
    querySelectorAll: () => [],
  };
  try {
    const vCtx = createMockSceneContext(new THREE.Vector3(0, 2500, 0));
    const vs = createViewshedAndMassing({
      sceneCtx: vCtx,
      terrain: { getRaycastTargets: () => [] },
      townBuildings,
      landmarks: { clickableObjects: [] },
      floodEngine: {
        onFloodChange() {},
        sampleDemElevationNAVD88: () => sampleBldg.groundNavd88Ft,
        samplePointExposure: () => ({
          groundNavd88Ft: sampleBldg.groundNavd88Ft,
          femaZone: null,
          femaBfe: null,
          femaAvailable: true,
          liveCoastalDepthFt: 0,
          livePondDepthFt: 0,
          mcfrmActiveDepthFt: 0,
          flooded: false,
          savedByBarrier: false,
          mitigatedMinReachFt: 10,
          baselineMinReachFt: 10,
          pitMaxFt: 0,
        }),
      },
      env: { state: { isoDate: "2026-06-21", hour: 10.5 } },
      inspector: { registerHandler() {} },
      getCtx: () => ({ datum: "NAVD88", waterLevelNAVD88: 4.35 }),
    });

    townBuildings.setUseProxy(false);
    const statsNear = vs.placeViewshedAt(
      sampleBldg.cx - 35,
      sampleBldg.groundNavd88Ft,
      sampleBldg.cz,
      "Near"
    );
    townBuildings.setUseProxy(true);
    const statsProxy = vs.placeViewshedAt(
      sampleBldg.cx - 35,
      sampleBldg.groundNavd88Ft,
      sampleBldg.cz,
      "Proxy"
    );
    assert(statsNear.occludedRays > 0, "Expected building occlusion in viewshed near mode");
    assert.equal(statsProxy.occludedRays, statsNear.occludedRays);
    assert.equal(statsProxy.visibleRays, statsNear.visibleRays);
    assert.equal(statsProxy.maxUnobstructedFt, statsNear.maxUnobstructedFt);
    vs.clearViewshed();
    townBuildings.setUseProxy(false);
    console.log(
      `  PASS: Viewshed occlusion invariant with building proxies active (${statsProxy.occludedRays}/${statsProxy.totalRays} occluded rays)`
    );
  } finally {
    globalThis.document = prevDoc;
  }
}

async function runBrowserAB(args) {
  const portArg = args.find((a) => a.startsWith("--port="))?.split("=")[1] ?? "4177";
  const urlArg = args.find((a) => a.startsWith("--url="))?.split("=")[1];
  const pyBin = process.env.PW_PYTHON || "/tmp/macmillan-pw-venv/bin/python";
  const chromeBin =
    process.env.CHROME_BIN || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

  let serverProc = null;
  const baseUrl = urlArg || `http://127.0.0.1:${portArg}/`;
  if (!urlArg) {
    serverProc = spawn("npx", ["vite", "preview", "--port", portArg, "--strictPort", "--host", "127.0.0.1"], {
      cwd: ROOT_DIR,
      stdio: ["ignore", "pipe", "pipe"],
    });
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("vite preview startup timeout")), 15000);
      serverProc.stdout.on("data", (chunk) => {
        if (String(chunk).includes(portArg)) {
          clearTimeout(timer);
          resolve();
        }
      });
      serverProc.stderr.on("data", (chunk) => {
        const s = String(chunk);
        if (s.toLowerCase().includes("error")) console.error(s);
      });
    });
  }

  const pyScript = `
import json, struct, sys, time
from playwright.sync_api import sync_playwright

base_url = sys.argv[1]
chrome_bin = sys.argv[2]
altitudes = [13000, 10000, 6000, 2500]

def verify_pier_glb(download):
    # Read the exported file itself. Matching counts alone cannot catch lost CRS metadata.
    with download.path().open("rb") as f:
        magic, version, size, length, chunk = struct.unpack("<4sIII4s", f.read(20))
        assert (magic, version, chunk) == (b"glTF", 2, b"JSON")
        assert size == download.path().stat().st_size
        doc = json.loads(f.read(length))
    refs = [n["extras"]["georeference"] for n in doc["nodes"]
            if "georeference" in n.get("extras", {})]
    assert refs == [dict(crs="EPSG:2249", originStatePlaneFtUS=dict(E0=1013485.78, N0=2846356.57),
                         verticalDatum="NAVD88", units="US_survey_feet",
                         axes="+X East, +Y Up (ft NAVD88), -Z North", scope="pier")], refs

def measure_session(p, lod_mode):
    browser = p.chromium.launch(executable_path=chrome_bin, args=["--enable-unsafe-swiftshader"])
    page = browser.new_page(viewport={"width": 1366, "height": 768}, device_scale_factor=1)
    page.set_default_timeout(180000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.route("https://**/*", lambda r: r.abort())

    url = f"{base_url}?mode=desktop&lod={lod_mode}"
    page.goto(url, wait_until="commit")
    page.click("#load-town")
    page.wait_for_function("() => Boolean(window.__PTOWN_APP__)", timeout=180000, polling=200)

    #Wait for terrain tiles & initial settle
    page.evaluate("""() => {
      const app = window.__PTOWN_APP__;
      app.terrain.startTownStream();
    }""")
    page.wait_for_timeout(1200)

    info = page.evaluate("""() => {
      const app = window.__PTOWN_APP__;
      return {
        lodMode: app.lodMode,
        metrics: app.getLodMetrics ? app.getLodMetrics() : null,
      };
    }""")
    assert info["lodMode"] == lod_mode, info

    by_alt = {}
    for alt in altitudes:
        res = page.evaluate("""async (alt) => {
          const app = window.__PTOWN_APP__;
          const { controls, renderer, scene, camera } = app.sceneCtx;
          controls.target.set(0, 0, 0);
          controls.tTarget.set(0, 0, 0);
          controls.radius = controls.tRadius = alt;
          controls.phi = controls.tPhi = 0.01;
          controls.theta = controls.tTheta = 0;
          controls.updateCamera(0);
          app.terrain.update(camera.position, controls.target);

          const intervals = [];
          let lastT = performance.now();
          for (let i = 0; i < 4; i++) {
            await new Promise(r => requestAnimationFrame(r));
            const now = performance.now();
            renderer.render(scene, camera);
            intervals.push(now - lastT);
            lastT = now;
          }
          intervals.sort((a, b) => a - b);
          return {
            calls: renderer.info.render.calls,
            triangles: renderer.info.render.triangles,
            medianFrameMs: intervals[Math.floor(intervals.length / 2)],
            lodMetrics: app.getLodMetrics(),
          };
        }""", alt)
        by_alt[str(alt)] = res

    downloads = []
    page.on("download", downloads.append)
    # Picking, zoom roundtrip, tide float height, Ryder flood, and ROI export invariance
    invariance = page.evaluate("""async () => {
      const app = window.__PTOWN_APP__;
      const { controls, raycaster, camera, renderer, scene } = app.sceneCtx;

      function setCam(tx, ty, tz, rad, phi = 1.02) {
        controls.target.set(tx, ty, tz);
        controls.tTarget.set(tx, ty, tz);
        controls.radius = controls.tRadius = rad;
        controls.phi = controls.tPhi = phi;
        controls.updateCamera(0);
        renderer.render(scene, camera);
      }

      // 1. Pick building at 2500 ft vs 13000 ft
      const b0 = app.townBuildings.buildings[0];
      setCam(b0.cx, b0.groundNavd88Ft + 10, b0.cz, 2500, 0.01);
      raycaster.set(
        { x: b0.cx, y: b0.groundNavd88Ft + b0.ridgeFt + 200, z: b0.cz, isVector3: true, clone() { return this; } },
        { x: 0, y: -1, z: 0, isVector3: true, clone() { return this; } }
      );
      // Use THREE.Raycaster via app.sceneCtx.camera screen projection
      const proj = app.sceneCtx.camera.position.clone().set(b0.cx, b0.groundNavd88Ft + b0.ridgeFt * 0.5, b0.cz).project(camera);
      raycaster.setFromCamera({ x: proj.x, y: proj.y }, camera);
      const hitsNear = raycaster.intersectObjects(app.townBuildings.clickableObjects, false);
      const hitNearId = hitsNear.length ? app.townBuildings.getBuildingFromHit(hitsNear[0].object, hitsNear[0].faceIndex)?.id : null;

      app.search.selectById(b0.id);
      const inspNearTitle = document.getElementById("insp-title")?.textContent || "";

      // Zoom out past 12000 ft (to 13000 ft)
      setCam(b0.cx, 0, b0.cz, 13000, 0.01);
      const farMetrics = app.getLodMetrics();
      const projFar = app.sceneCtx.camera.position.clone().set(b0.cx, b0.groundNavd88Ft + b0.ridgeFt * 0.5, b0.cz).project(camera);
      raycaster.setFromCamera({ x: projFar.x, y: projFar.y }, camera);
      const hitsFar = raycaster.intersectObjects(app.townBuildings.clickableObjects, false);
      const hitFarId = hitsFar.length ? app.townBuildings.getBuildingFromHit(hitsFar[0].object, hitsFar[0].faceIndex)?.id : null;

      // Zoom back to 2500 ft
      setCam(b0.cx, 0, b0.cz, 2500, 0.01);
      const backMetrics = app.getLodMetrics();
      const inspBackTitle = document.getElementById("insp-title")?.textContent || "";

      // 2. Pier component picking at 2500 ft and 13000 ft (T-head + substructure cap on layer 1)
      const pierTarget = app.pier.pierInner.localToWorld(app.sceneCtx.camera.position.clone().set(177, 16, 1252));
      setCam(pierTarget.x, pierTarget.y, pierTarget.z, 2500, 1.02);
      const pierProjNear = pierTarget.clone().project(camera);
      raycaster.setFromCamera({ x: pierProjNear.x, y: pierProjNear.y }, camera);
      const pierHitsNear = raycaster.intersectObjects(app.pier.clickableObjects, false);
      const pierNearKey = pierHitsNear[0]?.object?.userData?.inspKey || null;

      setCam(pierTarget.x, 0, pierTarget.z, 13000, 0.01);
      const pierProjFar = pierTarget.clone().project(camera);
      raycaster.setFromCamera({ x: pierProjFar.x, y: pierProjFar.y }, camera);
      const pierHitsFar = raycaster.intersectObjects(app.pier.clickableObjects, false);
      const pierFarKey = pierHitsFar[0]?.object?.userData?.inspKey || null;

      // Also verify a substructure object (layer 1 when >3800 ft) remains raycast-pickable at 13000 ft
      const supportObj = app.pier.clickableObjects.find(
        (o) => o.userData?.inspKey === "pierSupport" && !o.isInstancedMesh
      );
      let supportFarKey = null;
      if (supportObj) {
        const sw = supportObj.getWorldPosition(app.sceneCtx.camera.position.clone());
        const sp = sw.clone().project(camera);
        raycaster.setFromCamera({ x: sp.x, y: sp.y }, camera);
        const sHits = raycaster.intersectObjects([supportObj], false);
        supportFarKey = sHits[0]?.object?.userData?.inspKey || null;
      }

      // Sweep around the actual pier anchor. Each reversal inside a hysteresis
      // band must preserve the previous state, even while orbiting.
      const selected = pierHitsNear[0].object;
      if (selected.userData.inspKey !== "thead") throw Error("Expected T-Head deck pick");
      app.inspector.open(selected.userData, app.state);
      const panel = document.querySelector("#inspector");
      const title = document.querySelector("#insp-title").textContent;
      if (!title.includes("T-Head")) throw Error("Expected T-Head inspector: " + title);
      const center = app.pier.pierInner.localToWorld(pierTarget.clone().set(100, 10, 750));
      const sweep = [
        [2500, false, false], [3790, false, false], [3810, true, false],
        [3790, true, false], [4790, true, false], [4810, true, true],
        [4790, true, true], [13000, true, true], [4010, true, true],
        [3990, true, false], [4010, true, false], [3010, true, false],
        [2990, false, false], [3010, false, false], [2500, false, false],
      ];
      const realistic = selected.material;
      const originalDraw = selected.onBeforeRender;
      const originalShadow = selected.onBeforeShadow;
      let draws = 0, shadows = 0;
      selected.onBeforeRender = function(...args) { draws++; originalDraw.apply(this, args); };
      selected.onBeforeShadow = function(...args) { shadows++; originalShadow.apply(this, args); };
      app.applyMode("condition");
      for (const [distance, supports, furniture] of sweep) {
        controls.theta = controls.tTheta = controls.theta + 0.24;
        draws = 0;
        renderer.shadowMap.needsUpdate = true;
        setCam(center.x, center.y, center.z, distance);
        const metrics = app.getLodMetrics();
        if (Math.abs(metrics.pierDistanceFt - distance) > 0.1 ||
            metrics.pierSubstructureCulled !== supports ||
            metrics.pierFurnitureCulled !== (app.lodMode === "progressive" && furniture))
          throw Error("Unexpected pier state " + JSON.stringify(metrics));
        if (!draws || selected.material.color.getHex() !== 0xeab308)
          throw Error("Missing T-Head condition draw at " + distance);
        if (!panel.classList.contains("open") || document.querySelector("#insp-title").textContent !== title)
          throw Error("Lost T-Head inspection at " + distance);
      }
      if (!shadows || !selected.receiveShadow) throw Error("T-Head shadow pass missing");
      selected.onBeforeRender = originalDraw;
      selected.onBeforeShadow = originalShadow;
      app.applyMode("realistic");
      controls.theta = controls.tTheta = 0;
      setCam(pierTarget.x, pierTarget.y, pierTarget.z, 2500);
      raycaster.setFromCamera(pierTarget.clone().project(camera), camera);
      if (raycaster.intersectObjects(app.pier.clickableObjects, false)[0]?.object !== selected ||
          selected.material !== realistic) throw Error("Changed T-Head identity or material after zoom");

      // 3. Tide float height at 13000 ft
      setCam(pierTarget.x, 0, pierTarget.z, 13000, 0.01);
      app.applyTideNAVD88(4.5, "Test 4.5");
      const lowBarge = app.pier.floatGroups.ferry_barge.position.y;
      const lowMarina = app.pier.floatGroups.north_marina.position.y;
      app.applyTideNAVD88(9.5, "Test 9.5");
      const floatY = {
        ferryBarge: app.pier.floatGroups.ferry_barge.position.y,
        northMarina: app.pier.floatGroups.north_marina.position.y,
      };

      if (Math.abs(floatY.ferryBarge - lowBarge - 5) > 1e-6 ||
          Math.abs(floatY.northMarina - lowMarina - 5) > 1e-6)
        throw Error("Floating assemblies failed to follow the five-foot tide change");

      // 4. Ryder Street flood scorecard at 13000 ft
      app.setDatum("NAVD88");
      const scores = [];
      for (const tide of [9.5, 13.5, 14.0, 9.5]) {
        app.applyTideNAVD88(tide);
        await app.applyScenarios(["ryder_dune"]);
        const sc = app.floodEngine.getLastScorecard();
        scores.push([sc.baselineFloodedBuildings, sc.floodedBuildings, sc.baselineExposedValUsd, sc.exposedValUsd]);
      }

      // 5. Viewshed occlusion invariance at 13000 ft
      setCam(0, 0, 0, 13000, 0.01);
      const vsStats = app.viewshed.runViewshedPreset("commercial_harbor");
      app.viewshed.clearViewshed();

      // 6. ROI Export GLB & OBJ parity at 13000 ft vs 2500 ft
      setCam(0, 0, 0, 13000, 0.01);
      const roiCenterGlbFar = await app.roiExport.exportRoi("center", "glb", { includeTerrainRoads: false });
      const roiCenterObjFar = await app.roiExport.exportRoi("center", "obj", { includeTerrainRoads: false });
      const roiPierGlbFar = await app.roiExport.exportRoi("pier", "glb", { includeTerrainRoads: false });
      const roiPierObjFar = await app.roiExport.exportRoi("pier", "obj", { includeTerrainRoads: false });

      setCam(0, 0, 0, 2500, 0.01);
      const roiCenterGlbNear = await app.roiExport.exportRoi("center", "glb", { includeTerrainRoads: false });
      const roiCenterObjNear = await app.roiExport.exportRoi("center", "obj", { includeTerrainRoads: false });
      const roiPierGlbNear = await app.roiExport.exportRoi("pier", "glb", { includeTerrainRoads: false });
      const roiPierObjNear = await app.roiExport.exportRoi("pier", "obj", { includeTerrainRoads: false });

      return {
        b0Id: b0.id,
        hitNearId,
        hitFarId,
        inspNearTitle,
        inspBackTitle,
        farMetrics,
        backMetrics,
        pierNearKey,
        pierFarKey,
        supportFarKey,
        floatY,
        scores,
        vsStats: {
          occludedRays: vsStats.occludedRays,
          visibleRays: vsStats.visibleRays,
          maxUnobstructedFt: vsStats.maxUnobstructedFt,
          targetSightlineClear: vsStats.targetSightlineClear,
          targetOccluderName: vsStats.targetOccluderName,
        },
        roi: {
          centerGlbFar: roiCenterGlbFar,
          centerGlbNear: roiCenterGlbNear,
          centerObjFar: roiCenterObjFar,
          centerObjNear: roiCenterObjNear,
          pierGlbFar: roiPierGlbFar,
          pierGlbNear: roiPierGlbNear,
          pierObjFar: roiPierObjFar,
          pierObjNear: roiPierObjNear,
        },
      };
    }""")

    files = [d for d in downloads if d.suggested_filename == "Provincetown_MacMillan_Pier_Hero_ROI.glb"]
    assert len(files) == 2, [d.suggested_filename for d in downloads]
    for download in files:
        verify_pier_glb(download)
    browser.close()
    assert not errors, f"Page errors in {lod_mode}: {errors}"
    return {"byAlt": by_alt, "invariance": invariance}

with sync_playwright() as p:
    full_res = measure_session(p, "full")
    prog_res = measure_session(p, "progressive")

print("AB_RESULT_JSON=" + json.dumps({"full": full_res, "progressive": prog_res}))
`;

  try {
    const out = await new Promise((resolve, reject) => {
      const proc = spawn(pyBin, ["-c", pyScript, baseUrl, chromeBin], {
        cwd: ROOT_DIR,
        stdio: ["ignore", "pipe", "pipe"],
      });
      let stdout = "";
      let stderr = "";
      proc.stdout.on("data", (d) => (stdout += d));
      proc.stderr.on("data", (d) => (stderr += d));
      proc.on("close", (code) => {
        if (code !== 0) {
          reject(new Error(`Browser verification failed (${code}): ${stderr}\n${stdout}`));
        } else {
          resolve(stdout);
        }
      });
    });

    const line = out.split("\n").find((l) => l.startsWith("AB_RESULT_JSON="));
    if (!line) throw new Error(`Missing AB_RESULT_JSON in output:\n${out}`);
    const data = JSON.parse(line.slice("AB_RESULT_JSON=".length));

    console.log("\n=== Browser A/B Verification (?lod=full vs ?lod=progressive) ===");
    for (const alt of ["13000", "10000", "6000", "2500"]) {
      const f = data.full.byAlt[alt];
      const p = data.progressive.byAlt[alt];
      const callDiff = f.calls - p.calls;
      const triDiff = f.triangles - p.triangles;
      const triPct = f.triangles > 0 ? ((triDiff / f.triangles) * 100).toFixed(1) : "0.0";
      console.log(
        `  @${alt} ft | full: ${f.calls} calls, ${f.triangles.toLocaleString()} tris (${f.medianFrameMs.toFixed(1)} ms) | ` +
          `progressive: ${p.calls} calls, ${p.triangles.toLocaleString()} tris (${p.medianFrameMs.toFixed(1)} ms) | ` +
          `delta: -${callDiff} calls, -${triDiff.toLocaleString()} tris (-${triPct}%)`
      );
    }

    // Verify draw/triangle reduction at 13000, 10000, 6000 ft
    assert(
      data.progressive.byAlt["13000"].triangles < data.full.byAlt["13000"].triangles,
      "Expected progressive triangle reduction at 13000 ft"
    );
    assert(
      data.progressive.byAlt["13000"].calls < data.full.byAlt["13000"].calls,
      "Expected progressive draw-call reduction at 13000 ft"
    );
    assert(
      data.progressive.byAlt["10000"].triangles < data.full.byAlt["10000"].triangles,
      "Expected progressive triangle reduction at 10000 ft"
    );
    assert(
      data.progressive.byAlt["6000"].calls < data.full.byAlt["6000"].calls,
      "Expected progressive draw-call reduction at 6000 ft"
    );

    const invP = data.progressive.invariance;
    const invF = data.full.invariance;

    // Picking & zoom roundtrip
    assert.equal(invP.hitNearId, invP.b0Id);
    assert.equal(invP.hitFarId, invP.b0Id);
    assert.equal(invP.inspNearTitle, invP.inspBackTitle);
    assert.equal(invP.farMetrics.buildingsProxyActive, true);
    assert.equal(invP.backMetrics.buildingsProxyActive, false);
    assert(invP.pierNearKey !== null && invP.pierNearKey === invP.pierFarKey);
    assert.equal(invP.supportFarKey, "pierSupport");

    // Tide float invariance
    assert.equal(invP.floatY.ferryBarge, invF.floatY.ferryBarge);
    assert.equal(invP.floatY.northMarina, invF.floatY.northMarina);

    // Ryder Street scorecard invariance
    assert.deepEqual(invP.scores[0], [352, 255, 878131780, 618294780]);
    assert.deepEqual(invP.scores.slice(1).map((s) => s.slice(0, 2)), [
      [1051, 859],
      [1080, 1080],
      [352, 255],
    ]);

    // Viewshed occlusion invariance at 13000 ft (?lod=progressive vs ?lod=full)
    assert(invP.vsStats.occludedRays > 0, "Expected building-occluded rays in viewshed");
    assert.deepEqual(invP.vsStats, invF.vsStats, "Viewshed stats must match between progressive and full at 13000 ft");

    // ROI Export GLB & OBJ parity (far vs near, progressive vs full)
    for (const key of ["centerGlb", "centerObj", "pierGlb", "pierObj"]) {
      const pFar = invP.roi[`${key}Far`];
      const pNear = invP.roi[`${key}Near`];
      const fFar = invF.roi[`${key}Far`];
      assert.equal(pFar.triangleCount, pNear.triangleCount, `${key} far/near tri mismatch`);
      assert.equal(pFar.meshCount, pNear.meshCount, `${key} far/near mesh mismatch`);
      assert.equal(pFar.byteLength, pNear.byteLength, `${key} far/near byteLength mismatch`);
      assert.equal(pFar.triangleCount, fFar.triangleCount, `${key} prog/full tri mismatch`);
      assert.equal(pFar.byteLength, fFar.byteLength, `${key} prog/full byteLength mismatch`);
    }
    console.log(
      `  Invariance: building=${invP.b0Id} (insp="${invP.inspNearTitle}"), pier=${invP.pierFarKey}/${invP.supportFarKey}, ` +
        `ferryBargeY=${invP.floatY.ferryBarge.toFixed(2)}, ryder=${JSON.stringify(invP.scores.map((s) => s.slice(0, 2)))}, ` +
        `roiCenterGLB=${invP.roi.centerGlbFar.byteLength}B/${invP.roi.centerGlbFar.triangleCount}tris, ` +
        `roiPierGLB=${invP.roi.pierGlbFar.byteLength}B/${invP.roi.pierGlbFar.triangleCount}tris`
    );
    console.log("  PASS: Pier hysteresis, T-Head selection and condition color, shadow pass, float travel and GLB georeference verified.");
    console.log("  PASS: Browser A/B draw/triangle reduction, picking, tide float, Ryder flood scorecard, and ROI GLB/OBJ parity verified!");
  } finally {
    if (serverProc) {
      serverProc.kill("SIGTERM");
    }
  }
}

await runUnitChecks();
const args = process.argv.slice(2);
if (args.includes("--browser")) {
  await runBrowserAB(args);
}
console.log("All progressive LOD checks passed.");
