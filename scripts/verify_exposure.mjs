// Node 22.18+ can run these pure TypeScript modules directly.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { build } from "esbuild";
import { buildingThreshold, summarizeExposure } from "../src/sim/exposure.ts";
import { exercise, exerciseAt } from "../src/sim/stormExercise.ts";
import { coastalPath } from "../src/sim/coastalPath.ts";
import { convertElevation, toNavd88 } from "../src/core/coords.ts";

const data = JSON.parse(readFileSync("public/data/flood/asset_exposure.json", "utf8"));
const dune = ["ryder_dune"];
for (const [level, base, after] of [[9.5,352,255],[13.5,1051,859],[14,1080,1080]]) {
  for (const datum of ["MLW", "MLLW", "NAVD88"]) {
    const tide = Number(toNavd88(Number(convertElevation(level,datum).toFixed(2)),datum).toFixed(2));
    const { baseline, project, changed } = summarizeExposure(data,tide,dune);
    assert.deepEqual([baseline.buildings, project.buildings, changed.size],[base,after,base-after]);
    if (level === 9.5) {
      assert.deepEqual([baseline.parcels,baseline.unmatched,baseline.value,project.value],
        [247,9,878131780,618294780]);
    }
  }
}
const buildings = ["west_end","center","east_end","upland","seashore"].flatMap(name =>
  JSON.parse(readFileSync("public/data/buildings/" + name + ".json","utf8")).buildings);
const byId = new Map(buildings.map(b => [b.id,b]));
const manifest = JSON.parse(readFileSync("public/data/flood/manifest.json","utf8"));
const grid = name => {
  const bytes = readFileSync("public/data/flood/" + name + ".bin");
  return new Int16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 2);
};
const core = manifest.grids.core;
const waterfront = data.buildings.find(b => b.minReach <= 9.5 && b.scenarios.ryder_dune > 9.5);
const chosen = byId.get(waterfront.id);
const trace = (name,level) => coastalPath(core,grid("dem_core"),grid(name),
  manifest.conventions.int16Binary.scaleFt,chosen.cx,chosen.cz,level);
assert.ok(trace("reach_baseline_core",9.5).length > 1);
assert.deepEqual(trace("scenarios/ryder_dune_core",9.5),[]);
const inland = data.buildings.find(b => b.minReach > 20);
const multi = data.buildings.find(b => b.locId && buildings.some(other =>
  other.id !== b.id && other.locId === b.locId));
const missing = data.buildings.find(b => !b.locId);
for (const b of [waterfront, inland, multi, missing]) {
  assert.ok(!summarizeExposure(data,b.minReach - 0.01,[]).flooded.has(b.id));
  assert.ok(summarizeExposure(data,b.minReach,[]).flooded.has(b.id));
}
const fixture = {roads:[], buildings:[]};
function add(locId,totalVal,reach) {
  fixture.buildings.push({id:String(fixture.buildings.length),locId,totalVal,minReach:2,
    scenarios:{ryder_dune:reach},pitFt:4,mcfrm:[1,2,3]});
}
add("condo",300+700,2);
add("condo",1000,4);
add(null,500,4);
add("exempt",0,4);
add("conflict",400,4);
add("conflict",450,4);
assert.equal(summarizeExposure(fixture,1.99,dune).baseline.buildings,0);
const at = summarizeExposure(fixture,2,dune);
assert.deepEqual(at.baseline, {buildings:6,roads:0,parcels:2,unmatched:3,value:1000});
assert.deepEqual(at.project, {buildings:1,roads:0,parcels:1,unmatched:0,value:1000});
for (const [mode,rain] of [["connected",6],["mcfrm2030",0],["mcfrm2050",0],["mcfrm2070",0]]) {
  const summary = summarizeExposure(fixture,0,dune,rain,mode);
  assert.deepEqual(summary.project,at.baseline);
}
const spec = {nx:3,nz:2,dx:1,dz:1,xMin:0,zMin:0};
const dem = Int16Array.of(-4,0,0,0,0,0);
const reach = Int16Array.of(-4,8,1,0,8,1);
assert.deepEqual(coastalPath(spec,dem,reach,1,2,0,7.99),[]);
assert.equal(coastalPath(spec,dem,reach,1,2,0,8).length,3);
assert.deepEqual([0,30,60,30].map(i=>exerciseAt(i).tide),[4,13.5,4,13.5]);
assert.equal(exerciseAt(1,{...exercise,samples:[1,null,3]}),null);
assert.equal(exerciseAt(1,{...exercise,datum:"unknown"}),null);
const spring = {...exercise,startUTC:"2026-03-08T06:54:00Z"};
assert.match(exerciseAt(0,spring).label,/1:54 AM EST/);
assert.match(exerciseAt(1,spring).label,/3:00 AM EDT/);

// Additional resilience scenarios: west_end_barriers, long_point_dike, east_end_corridor, all, and 2-3 project max approximation
const expected95 = {
  west_end_barriers: { buildings: 276, roads: 99, parcels: 187, unmatched: 9, value: 663797680 },
  long_point_dike: { buildings: 333, roads: 126, parcels: 240, unmatched: 9, value: 819421000 },
  east_end_corridor: { buildings: 232, roads: 93, parcels: 161, unmatched: 9, value: 630659880 },
  ryder_west: { buildings: 179, roads: 77, parcels: 109, unmatched: 9, value: 403960680 },
  ryder_west_dike: { buildings: 160, roads: 76, parcels: 102, unmatched: 9, value: 345249900 },
  all: { buildings: 39, roads: 37, parcels: 15, unmatched: 9, value: 85384200 },
};
for (const [key, active] of [
  ["west_end_barriers", ["west_end_barriers"]],
  ["long_point_dike", ["long_point_dike"]],
  ["east_end_corridor", ["east_end_corridor"]],
  ["ryder_west", ["ryder_dune", "west_end_barriers"]],
  ["ryder_west_dike", ["ryder_dune", "west_end_barriers", "long_point_dike"]],
  ["all", ["ryder_dune", "west_end_barriers", "long_point_dike", "east_end_corridor"]],
]) {
  const { project } = summarizeExposure(data, 9.5, active);
  assert.deepEqual(project, expected95[key], `9.5 ft mismatch for ${key}`);
}

for (const sid of ["west_end_barriers", "long_point_dike", "east_end_corridor"]) {
  const bProtected = data.buildings.find(b => b.minReach <= 11.5 && b.scenarios[sid] > 11.5);
  assert.ok(bProtected, `Expected protected building for ${sid}`);
  const rec = byId.get(bProtected.id);
  const scale = manifest.conventions.int16Binary.scaleFt;
  assert.ok(coastalPath(core, grid("dem_core"), grid("reach_baseline_core"), scale, rec.cx, rec.cz, 11.5).length > 1);
  assert.deepEqual(coastalPath(core, grid("dem_core"), grid(`scenarios/${sid}_core`), scale, rec.cx, rec.cz, 11.5), []);
}

// 2-3 project max approximation vs 4-project precomputed `all`
const multiFixture = {
  roads: [],
  buildings: [
    {
      id: "approx-test",
      locId: "P1",
      totalVal: 500000,
      minReach: 8.5,
      scenarios: {
        ryder_dune: 8.5,
        west_end_barriers: 12.0,
        long_point_dike: 10.0,
        east_end_corridor: 9.0,
        all: 14.0,
      },
      pitFt: 0,
      mcfrm: [0, 0, 0],
    },
  ],
};
assert.equal(buildingThreshold(multiFixture.buildings[0], ["ryder_dune", "west_end_barriers"]), 12.0);
assert.equal(buildingThreshold(multiFixture.buildings[0], ["ryder_dune", "long_point_dike", "east_end_corridor"]), 10.0);
assert.equal(buildingThreshold(multiFixture.buildings[0], ["ryder_dune", "west_end_barriers", "long_point_dike", "east_end_corridor"]), 14.0);
assert.equal(summarizeExposure(multiFixture, 13.0, ["ryder_dune", "west_end_barriers", "long_point_dike"]).project.buildings, 1);
assert.equal(summarizeExposure(multiFixture, 13.0, ["ryder_dune", "west_end_barriers", "long_point_dike", "east_end_corridor"]).project.buildings, 0);

// traceBuilding quantization boundary behavior when lowering water across scaleI16 / 2
const { outputFiles } = await build({
  stdin: {
    contents: [
      'import * as THREE from "three";',
      'import { computeBoundsTree, disposeBoundsTree } from "three-mesh-bvh";',
      "THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;",
      "THREE.BufferGeometry.prototype.disposeBoundsTree = disposeBoundsTree;",
      "export { THREE };",
      'export * from "./src/sim/floodEngine";',
    ].join("\n"),
    resolveDir: process.cwd(),
  },
  bundle: true,
  format: "esm",
  write: false,
  define: { "import.meta.env.BASE_URL": '"/"' },
});
const floodEngineUrl = "data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64");
const { THREE, createFloodEngine } = await import(floodEngineUrl);

const prevFetch = globalThis.fetch;
globalThis.fetch = async (url) => {
  const rel = String(url).replace(/^\/+/, "");
  const buf = readFileSync("public/" + rel);
  return {
    ok: true,
    status: 200,
    async json() { return JSON.parse(buf.toString("utf8")); },
    async arrayBuffer() { return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength); },
  };
};
try {
  const engine = await createFloodEngine({
    sceneCtx: {
      scene: new THREE.Scene(),
      layers: { registerLayer() {}, setVisible() {}, isVisible: () => true },
      setupCsmMaterial() {},
      renderer: {},
      getPerfProfile: () => "balanced",
    },
    terrain: { sampleElevationNAVD88: () => 5, getSeabedUniforms: () => ({}) },
    water: {
      setMinReachGrids() {},
      setFloodMaskEnabled() {},
      setFloodMaskTexture() {},
      getSeabedUniforms: () => ({ uWaterLevel: { value: 0 }, uSeabedTex: { value: null } }),
    },
    townBuildings: { setBuildingColors() {} },
    roadsAndCanopy: { setRoadTint() {} },
    labels: { addLabelWorld() {} },
    inspector: { registerHandler() {} },
    initialWaterLevelNAVD88: 4.35,
  });

  const scale = manifest.conventions.int16Binary.scaleFt;
  const quantTarget = data.buildings.find(b => {
    const rec = byId.get(b.id);
    if (!rec || rec.cx < core.xMin || rec.cx >= core.xMax || rec.cz < core.zMin || rec.cz >= core.zMax) return false;
    return coastalPath(core, grid("dem_core"), grid("reach_baseline_core"), scale, rec.cx, rec.cz, b.minReach).length === 0
      && coastalPath(core, grid("dem_core"), grid("reach_baseline_core"), scale, rec.cx, rec.cz, b.minReach + scale / 2).length > 1;
  });
  assert.ok(quantTarget, "Expected a building at quantization boundary");
  const quantRec = byId.get(quantTarget.id);

  await engine.setFloodState({ floodMode: "connected", activeScenarios: [], waterLevelNAVD88: quantTarget.minReach + scale / 2 });
  const upperPath = engine.traceBuilding(quantRec);
  assert.ok(upperPath.length > 1, "Expected path at level + scaleI16/2");

  // Lower water back across scaleI16/2 boundary while still >= minReach
  await engine.setFloodState({ waterLevelNAVD88: quantTarget.minReach });
  const lowerPath = engine.traceBuilding(quantRec);
  assert.deepEqual(lowerPath, [], "Lowering water across scaleI16/2 boundary must invalidate cached rounded path");

  // Raise back above boundary
  await engine.setFloodState({ waterLevelNAVD88: quantTarget.minReach + scale / 2 });
  assert.equal(engine.traceBuilding(quantRec).length, upperPath.length);

  // 2-3 scenario combination omits cyan path
  await engine.setFloodState({ activeScenarios: ["ryder_dune", "west_end_barriers"] });
  assert.deepEqual(engine.traceBuilding(quantRec), []);
} finally {
  globalThis.fetch = prevFetch;
}

console.log("Parcel assessments, connected surge, rain, MC-FRM, paths and exercise passed");
