// Run with Node 22.18+ (built-in TypeScript stripping).
import assert from "node:assert/strict";
import fs from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import * as T from "three";
import { cullCanopy } from "../src/town/cullCanopy.ts";
import { QualityGovernor } from "../src/core/quality.ts";
import { pierPresetToTown } from "../src/core/coords.ts";
import { installPierDetail } from "../src/pier/detail.ts";
import { preDetectBoardConfig } from "../src/ui/boardMode.ts";
import { startBenchmark } from "../src/core/benchmark.ts";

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

const { startWorldBenchmark, resetWorldBenchmarkForTests } = await import(
  "../src/core/worldBenchmark.ts"
);
const { initTownTerrain } = await import("../src/town/terrain.ts");

const body = {classList:{contains:()=>false}};
globalThis.document = {addEventListener(){}, body};
globalThis.location = {search:""};
globalThis.window = {
  location, screen:{width:1366,height:768},
  matchMedia: query=>({matches:query.includes("coarse") || query.includes("fine")})
};
Object.defineProperty(navigator, "maxTouchPoints", {value:10});
Object.defineProperty(navigator, "userAgent", {value:"Chrome CrOS laptop"});
assert(!preDetectBoardConfig().initialBoardMode);
location.search="?mode=board&perf=high";
assert(preDetectBoardConfig().initialBoardMode);
assert.equal(preDetectBoardConfig().urlPerfOverride, "high");
window.matchMedia=()=>({matches:false});
Object.defineProperty(window, "ontouchstart", {value:null});
location.search="";
assert(!preDetectBoardConfig().initialBoardMode);
window.screen.width=3840;
window.matchMedia=query=>({matches:query.includes("coarse")});
assert(preDetectBoardConfig().initialBoardMode);
location.search="?mode=desktop";
assert(!preDetectBoardConfig().initialBoardMode);
assert(!startBenchmark());
location.search="?benchmark=1";
Object.assign(globalThis,{innerWidth:1366,innerHeight:768,devicePixelRatio:1});
const mock = {domElement:document,info:{render:{calls:11,triangles:444},memory:{textures:3}},getPixelRatio:()=>1};
const monitor = startBenchmark(mock, "software", true);
monitor.frame();
monitor.ready();
window.__PIER_BENCH__.begin("overview");
monitor.frame();
assert.equal(window.__PIER_BENCH__.report().route.calls, 11);

const quality = new QualityGovernor();
let now=100;
for (let i=0;i<120;i++) quality.sample(now+=50,true);
assert.equal(quality.level,3);
for (let i=0;i<300;i++) quality.sample(now+=17,i%5===0);
assert.equal(quality.level,3);
for (let i=0;i<1500;i++) quality.sample(now+=17,false);
assert.equal(quality.level,0);

const camera = new T.PerspectiveCamera(46,1366/768,2,115000);
const ctx = {camera,raycaster:new T.Raycaster(),renderer:{clippingPlanes:[]},
  beforeDraw:fn=>ctx.draw=fn,layers:{isVisible:key=>key==="canopy"}};
const trees = fs.readFileSync("public/data/canopy/trees.bin");
const mesh = new T.InstancedMesh(new T.SphereGeometry(.6),new T.MeshBasicMaterial(),trees.length/10);
const cellBounds=new Map();
for(let i=0; i<mesh.count; i++){
  const [x,y,z,h,sp]=[0,2,4,6,8].map(off=>trees.readInt16LE(i*10+off));
  mesh.setMatrixAt(i,new T.Matrix4().makeScale(h,h,h).setPosition(x,y+h/2,z));
  mesh.setColorAt(i,new T.Color(i));
  for(const kind of ["trunk",sp===1||sp===3?"deciduous":"evergreen"]){
    const key=[kind,Math.floor(x/1000),Math.floor(z/1000)].join();
    const entry=cellBounds.get(key)??{box:new T.Box3(),count:0};
    entry.box.expandByPoint(new T.Vector3(x,y+h/2,z));
    entry.count++;
    cellBounds.set(key,entry);
  }
}
cullCanopy(ctx,[mesh]);
const preset=pierPresetToTown({target:[140,12,790],radius:1120,theta:-.78,phi:1.02});
const target=new T.Vector3(...preset.target);
camera.position.setFromSphericalCoords(preset.radius,preset.phi,preset.theta).add(target);
camera.lookAt(target);
camera.updateMatrixWorld();
ctx.draw();
const count=mesh.count;
assert(count>0 && count<500);
const view=new T.Frustum().setFromProjectionMatrix(camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse));
const cells=[...cellBounds.values()].filter(c=>view.intersectsBox(c.box.expandByScalar(110)));
console.log("Overview, estimated crowns with conservative margin",count,"of",trees.length/10,
  "vs 1,000-ft cells",cells.length,"draws and",cells.reduce((a,c)=>a+c.count,0),"trunk/crown instances");
camera.position.set(0,100000,0);
camera.lookAt(0,0,0);
camera.updateMatrixWorld();
ctx.draw();
assert.equal(mesh.count,trees.length/10);

const deck=new T.Group(), supports=new T.Group(), mat=new T.MeshBasicMaterial();
for(let i=0;i<3;i++) deck.add(new T.Mesh(new T.BoxGeometry(),mat));
const piles=new T.InstancedMesh(new T.BoxGeometry(),mat,1);
supports.add(piles);
installPierDetail(ctx,deck,supports);
ctx.draw();
assert.equal(deck.children.length,4);
assert(deck.children[3].userData.noExport);
assert(!piles.layers.test(camera.layers));
assert(ctx.raycaster.layers.test(deck.children[0].layers));
for(const [d,visible] of [[3400,false],[2900,true],[3500,true],[4000,false]]){
  camera.position.set(100,10+d,750);
  ctx.draw();
  assert.equal(piles.layers.test(camera.layers),visible);
}
deck.children[1].material=new T.MeshBasicMaterial();
ctx.draw();
assert(!deck.children[3].visible);
assert(deck.children[1].layers.test(camera.layers));

// --- Motion-aware QualityGovernor step & settle restore ---
{
  const q = new QualityGovernor();
  let t = 1000;
  q.sample(t, false);
  // 34 ms (> 30 ms moving threshold, <= 42 ms settled threshold) steps up during motion
  for (let i = 0; i < 120; i++) q.sample((t += 34), true);
  assert.equal(q.level, 3, "Motion > 30 ms should step quality down to level 3");

  // Brief pause (< 6000 ms) must not prematurely restore
  for (let i = 0; i < 60; i++) q.sample((t += 17), false);
  assert.equal(q.level, 3, "Brief pause must not prematurely restore quality");

  // Sustained settle (< 36 ms) restores progressively back to level 0
  for (let i = 0; i < 1500; i++) q.sample((t += 17), false);
  assert.equal(q.level, 0, "Sustained settle must restore quality to level 0");

  // Settled at 34 ms (< 42 ms settled threshold) stays at level 0
  for (let i = 0; i < 90; i++) q.sample((t += 34), false);
  assert.equal(q.level, 0, "Settled 34 ms should not degrade quality");
}

// --- Memory separation (measured vs estimated + unavailable) ---
{
  resetWorldBenchmarkForTests();
  const prevSearch = location.search;
  const prevPerfMem = performance.memory;
  try {
    Object.defineProperty(performance, "memory", { value: undefined, configurable: true });
    location.search = "?worldBenchmark=1";
    const wb = startWorldBenchmark();
    assert(wb, "Expected worldBenchmark monitor with ?worldBenchmark=1");

    const beforeScene = wb.report();
    assert.equal(beforeScene.memory.jsHeapBytes, null);
    assert.equal(beforeScene.memory.texturesCount, null);
    assert.equal(beforeScene.memory.geometriesCount, null);
    assert(beforeScene.memory.unavailable.includes("jsHeapBytes"));
    assert(beforeScene.memory.unavailable.includes("texturesCount"));
    assert(beforeScene.memory.unavailable.includes("geometriesCount"));
    assert(beforeScene.memory.unavailable.includes("gpuRenderer"));

    wb.registerExternalTexture("globe:approach:town_r0_c0", 1024, 768);
    assert.equal(wb.report().memory.estimatedGpuTextureBytes, 1024 * 768 * 4);
    wb.unregisterExternalTexture("globe:approach:town_r0_c0");
    assert.equal(wb.report().memory.estimatedGpuTextureBytes, 0);

    const testScene = new T.Scene();
    const tex = new T.DataTexture(new Uint8Array(64 * 64 * 4), 64, 64);
    const mat = new T.MeshBasicMaterial({ map: tex });
    const geo = new T.BoxGeometry(10, 10, 10);
    testScene.add(new T.Mesh(geo, mat));
    wb.attachScene({
      scene: testScene,
      camera,
      csm: { lights: [] },
      gpuRenderer: "Mock GPU",
      isSoftwareRenderer: false,
      renderer: {
        domElement: document,
        info: { render: { calls: 1, triangles: 12 }, memory: { textures: 1, geometries: 1 } },
        getPixelRatio: () => 1,
      },
      controls: { isInteracting: () => false },
    });
    const afterScene = wb.report();
    assert.equal(afterScene.memory.texturesCount, 1);
    assert.equal(afterScene.memory.geometriesCount, 1);
    assert(afterScene.memory.estimatedGpuTextureBytes >= 64 * 64 * 4);
    assert(afterScene.memory.estimatedGpuBufferBytes > 0);
    assert(!afterScene.memory.unavailable.includes("texturesCount"));
    assert(!afterScene.memory.unavailable.includes("geometriesCount"));
    assert(afterScene.memory.unavailable.includes("jsHeapBytes"));
  } finally {
    location.search = prevSearch;
    if (prevPerfMem !== undefined) {
      Object.defineProperty(performance, "memory", { value: prevPerfMem, configurable: true });
    }
    resetWorldBenchmarkForTests();
  }
}

// --- Terrain releaseFarTiles() GPU disposal + elevFt retention + reload skip ---
{
  const nx = 4, nz = 4;
  const makeHeightBin = (baseElev) => {
    const buf = new ArrayBuffer(nx * nz * 2);
    const dv = new DataView(buf);
    for (let i = 0; i < nx * nz; i++) dv.setInt16(i * 2, Math.round((baseElev + i * 0.1) / 0.01), true);
    return buf;
  };
  const makeBounds = (xMin, xMax, zMin, zMax) => ({ xMin, xMax, zMin, zMax });
  const synthManifest = {
    version: 1,
    conventions: {
      crs: "EPSG:2249",
      originStatePlaneFtUS: { E0: 0, N0: 0 },
      navd88InMlwFt: 4.95,
      heightmapBinary: { scaleFt: 0.01, offsetFt: 0, nodata: -32768 },
    },
    waterDepthGrid: {
      file: "water_depth_grid.bin", dtype: "int16", endianness: "little",
      scaleFt: 0.01, offsetFt: 0, nodata: -32768, nx: 2, nz: 2,
      bounds: makeBounds(-1000, 1000, -1000, 1000), minFt: -10, maxFt: 10,
    },
    lods: {
      lod0: {
        bounds: makeBounds(-4000, 4000, -4000, 4000), cols: 1, rows: 1, tileWidthFt: 8000, tileHeightFt: 8000,
        nx, nz, dx: 8000 / (nx - 1), dz: 8000 / (nz - 1), texSize: 64,
        tiles: [{ row: 0, col: 0, bounds: makeBounds(-4000, 4000, -4000, 4000), heightmap: "lod0/lod0_r0_c0.bin", texture: "lod0/lod0_r0_c0.webp", minFt: -5, maxFt: 20 }],
      },
      lod1: {
        bounds: makeBounds(-2000, 2000, -2000, 2000), cols: 1, rows: 1, tileWidthFt: 4000, tileHeightFt: 4000,
        nx, nz, dx: 4000 / (nx - 1), dz: 4000 / (nz - 1), texSize: 64,
        tiles: [{ row: 0, col: 0, bounds: makeBounds(-2000, 2000, -2000, 2000), heightmap: "lod1/lod1_r0_c0.bin", texture: "lod1/lod1_r0_c0.webp", minFt: -5, maxFt: 20 }],
      },
      lod2: {
        bounds: makeBounds(-500, 1500, -500, 500), cols: 2, rows: 1, tileWidthFt: 1000, tileHeightFt: 1000,
        nx, nz, dx: 1000 / (nx - 1), dz: 1000 / (nz - 1), texSize: 64,
        tiles: [
          { row: 0, col: 0, bounds: makeBounds(-500, 500, -500, 500), heightmap: "lod2/lod2_r0_c0.bin", texture: "lod2/lod2_r0_c0.webp", minFt: -5, maxFt: 20 },
          { row: 0, col: 1, bounds: makeBounds(500, 1500, -500, 500), heightmap: "lod2/lod2_r0_c1.bin", texture: "lod2/lod2_r0_c1.webp", minFt: -5, maxFt: 20 },
        ],
      },
    },
  };

  const prevFetch = globalThis.fetch;
  const prevTexLoad = T.TextureLoader.prototype.load;
  const fetchedHeightmaps = [];
  let texDisposes = 0;
  let activeTexLoads = 0;
  let peakTransitionLoads = 0;
  let peakNormalLoads = 0;
  let trackTransition = true;

  globalThis.fetch = async (url, init) => {
    const s = String(url);
    if (init?.signal?.aborted) {
      throw new DOMException("Aborted", "AbortError");
    }
    if (s.endsWith("manifest.json")) {
      return { ok: true, status: 200, json: async () => synthManifest };
    }
    if (s.endsWith(".bin")) {
      fetchedHeightmaps.push(s);
      const base = s.includes("lod2") ? 12.5 : s.includes("lod1") ? 5.0 : 1.0;
      return { ok: true, status: 200, arrayBuffer: async () => makeHeightBin(base) };
    }
    if (s.endsWith(".webp")) {
      return { ok: true, status: 200, blob: async () => new Blob([]) };
    }
    throw new Error("Unexpected fetch: " + s);
  };
  T.TextureLoader.prototype.load = function (_url, onLoad) {
    activeTexLoads++;
    if (trackTransition) peakTransitionLoads = Math.max(peakTransitionLoads, activeTexLoads);
    else peakNormalLoads = Math.max(peakNormalLoads, activeTexLoads);
    setTimeout(() => {
      activeTexLoads--;
      const tex = new T.DataTexture(new Uint8Array(4 * 4 * 4), 4, 4);
      const origDispose = tex.dispose.bind(tex);
      tex.dispose = () => {
        texDisposes++;
        origDispose();
      };
      onLoad(tex);
    }, 5);
  };

  try {
    const parentGroup = new T.Group();
    const camPos = new T.Vector3(0, 1000, 0);
    const tgtPos = new T.Vector3(0, 0, 0);
    let csmSetupCalls = 0;
    const tCtx = {
      camera: { position: camPos },
      controls: { target: tgtPos, tTarget: tgtPos, radius: 1000, tRadius: 1000, phi: 0.01 },
      renderer: { capabilities: { getMaxAnisotropy: () => 4 } },
      setupCsmMaterial() { csmSetupCalls++; },
    };
    const terrain = await initTownTerrain(tCtx, { parentGroup });
    let surfaceConformCount = 0;
    terrain.onSurfaceChanged((dirty) => {
      if (dirty && dirty.length) surfaceConformCount++;
    });

    // Concurrency capped at 2 during transition, up to 4 after
    terrain.setTransitionActive(true);
    terrain.startTownStream();
    await new Promise((r) => setTimeout(r, 80));
    assert(peakTransitionLoads <= 2, `Expected <=2 concurrent loads during transition, got ${peakTransitionLoads}`);

    terrain.update(camPos, tgtPos);
    await new Promise((r) => setTimeout(r, 120));
    assert.equal(terrain.getStats().lod2Loaded, 2);
    const elevBefore = terrain.sampleElevationNAVD88(0, 0);
    assert(elevBefore !== null && elevBefore >= 12.0, `Expected LOD2 elev >= 12, got ${elevBefore}`);
    const conformsBeforeRelease = surfaceConformCount;

    // Count GPU geometry/BVH disposals when releasing far tiles (> 25,000 ft),
    // while verifying orthoMat is preserved (zero CSM.shaders leaks across reload cycles).
    const terrainGroup = terrain.group;
    let geoDisposes = 0;
    let bvhDisposes = 0;
    let matDisposes = 0;
    const origLod2Mats = new Map();
    for (const child of terrainGroup.children) {
      if (child.name.includes("lod2")) {
        const g = child.geometry;
        const m = child.material;
        origLod2Mats.set(child.name, m);
        const og = g.dispose.bind(g);
        const ob = g.disposeBoundsTree.bind(g);
        const om = m.dispose.bind(m);
        g.dispose = () => { geoDisposes++; og(); };
        g.disposeBoundsTree = () => { bvhDisposes++; ob(); };
        m.dispose = () => { matDisposes++; om(); };
      }
    }

    camPos.set(0, 26000, 0);
    tCtx.controls.radius = 26000;
    tCtx.controls.tRadius = 26000;
    terrain.update(camPos, tgtPos);
    await new Promise((r) => setTimeout(r, 100));

    assert.equal(terrain.getStats().lod2Loaded, 0, "Expected LOD2 GPU tiles released > 25,000 ft");
    assert.equal(terrain.getStats().retainedElevTiles, 4, "Expected all 4 tiles to retain CPU elevFt");
    assert.equal(texDisposes, 2);
    assert.equal(geoDisposes, 2);
    assert.equal(bvhDisposes, 2);
    assert.equal(matDisposes, 0, "releaseFarTiles must preserve orthoMat to avoid CSM.shaders leak");
    assert(!terrainGroup.children.some((c) => c.name.includes("lod2")), "LOD2 meshes must be removed from group");
    assert.equal(terrain.sampleElevationNAVD88(0, 0), elevBefore, "CPU elevFt must remain intact after GPU disposal");
    assert.equal(surfaceConformCount, conformsBeforeRelease, "releaseFarTiles must not trigger conformToTerrain");

    // Aborted in-flight loadTexture must dispose its texture and not mark tile loaded
    const texDisposesBeforeAbort = texDisposes;
    camPos.set(0, 1000, 0);
    tCtx.controls.radius = 1000;
    tCtx.controls.tRadius = 1000;
    terrain.update(camPos, tgtPos);
    await new Promise((r) => setTimeout(r, 1));
    assert(activeTexLoads > 0, "Expected in-flight texture load to abort");
    camPos.set(0, 26000, 0);
    tCtx.controls.radius = 26000;
    tCtx.controls.tRadius = 26000;
    terrain.update(camPos, tgtPos);
    await new Promise((r) => setTimeout(r, 40));
    assert(texDisposes > texDisposesBeforeAbort, "Aborted loadTexture onLoad must dispose leaked texture");
    assert.equal(terrain.getStats().lod2Loaded, 0, "Aborted tile load must remain unloaded");

    // Zoom back in -> reloads GPU textures reusing preserved orthoMat (zero new setupCsmMaterial calls)
    trackTransition = false;
    terrain.setTransitionActive(false);
    const hmCountBeforeReload = fetchedHeightmaps.length;
    const csmCallsBeforeReload = csmSetupCalls;
    camPos.set(0, 1000, 0);
    tCtx.controls.radius = 1000;
    tCtx.controls.tRadius = 1000;
    terrain.update(camPos, tgtPos);
    await new Promise((r) => setTimeout(r, 120));

    assert.equal(terrain.getStats().lod2Loaded, 2, "Expected LOD2 tiles to reload when zooming back in");
    assert.equal(fetchedHeightmaps.length, hmCountBeforeReload, "Cached elevFt must skip heightmap re-fetch");
    assert.equal(surfaceConformCount, conformsBeforeRelease, "Reloading cached elevFt must skip redundant conformToTerrain");
    assert.equal(csmSetupCalls, csmCallsBeforeReload, "Reloading preserved orthoMat must not call setupCsmMaterial again");
    for (const child of terrainGroup.children) {
      if (child.name.includes("lod2")) {
        assert.equal(child.material, origLod2Mats.get(child.name), "Reloaded tile must reuse preserved orthoMat instance");
      }
    }
  } finally {
    globalThis.fetch = prevFetch;
    T.TextureLoader.prototype.load = prevTexLoad;
  }
}

// A 20-minute synthetic trace checks repeated zooms with a fast mean but a
// >50 ms tail. This is deterministic governor coverage, not a device benchmark.
{
  const q = new QualityGovernor();
  let t = 1;
  q.sample(t, false);
  for (let frame = 1; t < 1_200_000; frame++) {
    const moving = frame % 100 < 60;
    q.sample(t += moving && frame % 6 === 0 ? 57 : 16, moving);
    if (t > 5000) assert.equal(q.level, 3, "Avoid oscillating between repeated gestures");
  }
  q.sample(t += 60000, false);
  assert.equal(q.level, 3, "Ignore hidden-tab gaps");
}

console.log("Performance instrumentation, profiles, batching, compaction and hysteresis passed.");
