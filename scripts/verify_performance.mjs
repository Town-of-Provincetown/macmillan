// Run with Node 22.18+ (built-in TypeScript stripping).
import assert from "node:assert/strict";
import fs from "node:fs";
import * as T from "three";
import { cullCanopy } from "../src/town/cullCanopy.ts";
import { QualityGovernor } from "../src/core/quality.ts";
import { pierPresetToTown } from "../src/core/coords.ts";
import { installPierDetail } from "../src/pier/detail.ts";
import { preDetectBoardConfig } from "../src/ui/boardMode.ts";
import { startBenchmark } from "../src/core/benchmark.ts";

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
console.log("Performance instrumentation, profiles, batching, compaction and hysteresis passed.");
