// Node 22.18+ can run these pure TypeScript modules directly.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { summarizeExposure, parcelIndex, exposureLabel, buildingThreshold } from "../src/sim/exposure.ts";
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
const projects = manifest.scenarios.map(s => s.id);
for (const [id, buildings, roads, value] of [
  ["ryder_dune", 255, 105, 618294780],
  ["west_end_barriers", 276, 99, 663797680],
  ["long_point_dike", 333, 126, 819421000],
  ["east_end_corridor", 232, 93, 630659880],
  ["all", 39, 37, 85384200],
]) {
  const active = id === "all" ? projects : [id];
  const {project, changed} = summarizeExposure(data, 9.5, active);
  assert.deepEqual([project.buildings, project.roads, project.value, changed.size],
    [buildings, roads, value, 352 - buildings]);
}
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
const parcels = parcelIndex(data);
assert.ok(parcels.get(multi.locId).includes(multi.id));
assert.ok(parcels.get(multi.locId).length > 1);
assert.ok(!parcels.has(missing.locId));
for (const b of [waterfront, inland, multi, missing]) {
  for (const datum of ["MLW", "MLLW", "NAVD88"]) {
    for (const active of [[], dune]) {
      const threshold = buildingThreshold(b, active);
      const display = Number(convertElevation(threshold, datum).toFixed(2));
      const exposed = input => summarizeExposure(data, Number(toNavd88(input, datum).toFixed(2)), active).flooded.has(b.id);
      assert.ok(!exposed(display - 0.01));
      assert.ok(exposed(display));
    }
  }
}
assert.equal(exposureLabel(true, true, false), "Rain ponding only");
assert.equal(exposureLabel(false, true, false), "Baseline exposure removed");
assert.equal(exposureLabel(true, true, true), "Exposed in both cases");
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
console.log("Parcel assessments, connected surge, rain, MC-FRM, paths and exercise passed");
