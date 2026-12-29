// Checks the wave formulas against published values, and the harbor model for sense.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createWaveModel,transmission,waveNumber,windWave} from "../src/sim/waves.ts";
const near = (got,want,off,what) => assert(Math.abs(got-want) <= off,`${what}: ${got}, expected ${want}`);

// Linear wave theory, Shore Protection Manual (1984) table C-1: d/L0 = 0.1 has d/L = 0.1410.
{ const T = 5, L0 = 9.81*T*T/(2*Math.PI); near(0.1*L0*waveNumber(T,0.1*L0)/(2*Math.PI),0.1410,0.0002,"d/L"); }

// Young and Verhagen's own limits: deep water with endless fetch, and very shallow water.
{ const u = 30*0.514444, w = windWave(30,1e10,1e5);
  near(9.81*w.heightFt*0.3048/(u*u),4*Math.sqrt(0.00364),1e-4,"full growth");
  near(u/(9.81*w.periodSec),0.133,1e-4,"full growth frequency"); }
// A second source: the Shore Protection Manual (1984), equations 3-39 and 3-40. It is known to run high.
for (const [kt,nm,depth] of [[20,5,30],[30,15,60],[40,18,60],[50,18,40]]) {
  const ua = 0.71*(kt*0.514444)**1.23, F = 9.81*nm*1852/ua**2, d = 9.81*depth*0.3048/ua**2;
  const a = Math.tanh(0.53*d**0.75), b = Math.tanh(0.833*d**0.375);
  const H = 0.283*a*Math.tanh(0.00565*F**0.5/a)*ua**2/9.81/0.3048;
  const T = 7.54*b*Math.tanh(0.0379*F**(1/3)/b)*ua/9.81;
  const w = windWave(kt,nm*6076.115,depth);
  console.log(`${kt} kt, ${nm} nm, ${depth} ft: ${w.heightFt.toFixed(1)} ft ${w.periodSec.toFixed(1)} s (manual ${H.toFixed(1)} ft ${T.toFixed(1)} s)`);
  assert(w.heightFt/H > 0.55 && w.heightFt/H < 1.15,`height ratio ${w.heightFt/H}`);
  assert(w.periodSec/T > 0.7 && w.periodSec/T < 1.3,`period ratio ${w.periodSec/T}`);
}

// Barriers let less through when they are taller, wider or deeper, and more of a longer wave.
const wave = {heightFt:4,periodSec:4};
const stone = {kind:"stone",crestNavd88Ft:9.44,crestWidthFt:10};
near(transmission(stone,wave,-5,15),0.075,1e-9,"high dry breakwater");
assert(transmission(stone,wave,9,30) > transmission(stone,wave,4.35,25));
near(transmission(stone,wave,30,50),0.8,1e-9,"drowned breakwater");
const float = {kind:"float",widthFt:13.5,draftFt:3.8};
const kt = T => transmission(float,{heightFt:2,periodSec:T},4.35,25);
assert(kt(2) < kt(3) && kt(3) < kt(5) && kt(5) < 1);
console.log("Attenuator passes",[2,3,4,5].map(T => `${Math.round(kt(T)*100)}% at ${T} s`).join(", "));

// A flat sea with one wall across it, open to the south.
{
  const nx = 40, nz = 40, barrierAt = new Uint8Array(nx*nz), wet = new Uint8Array(nx*nz).fill(1);
  const side = nm => Array.from({length:4},() => new Array(72).fill(nm));
  const outer = {stepDeg:5,edges:{south:side(10),north:side(0),west:side(0),east:side(0)}};
  const make = (barriers,barrierAt) => createWaveModel({nx,nz,cellFt:70,bed:new Float32Array(nx*nz).fill(-30),barrierAt,barriers,outer});
  const at = (m,r,c) => m.heightFt[r*nx+c];
  const open = make([],new Uint8Array(nx*nz)); open.run(0,180,25,wet);
  assert(at(open,35,20) > 1.5);
  open.run(0,0,25,wet);
  assert(at(open,35,20) < 1.2,"a north wind has only the grid to grow in");
  // Three cells thick: a wave still meets it once.
  for (let c=0;c<nx;c++) for (const r of [19,20,21]) barrierAt[r*nx+c] = 1;
  const walled = make([{kind:"stone",crestNavd88Ft:20,crestWidthFt:10}],barrierAt); walled.run(0,180,25,wet);
  open.run(0,180,25,wet);
  const ratio = at(walled,17,20)/at(walled,24,20);
  assert(ratio > 0.075 && ratio < 0.45,`behind the wall: ${ratio}`);
}

// The real harbor.
const dir = new URL("../public/data/marine/",import.meta.url);
const read = f => readFileSync(new URL(f,dir));
const outer = JSON.parse(read("outer_fetch.json"));
for (const rows of Object.values(outer.edges)) assert(rows.length === 32 && rows.every(r => r.length === 72 && r.every(n => n >= 0 && n <= 100)));
near(outer.edges.south[16][180/5],15.7,1,"open water to the south, nautical miles");
const {nx,nz,dx,scaleFt} = JSON.parse(read("manifest.json")).harborBathy;
const raw = read("harbor_bathy.bin"), bed = new Float32Array(nx*nz);
for (let i=0;i<bed.length;i++) bed[i] = raw.readInt16LE(i*2)*scaleFt;
const model = createWaveModel({nx,nz,cellFt:dx,bed,barrierAt:new Uint8Array(nx*nz),barriers:[],outer});
const wet = Uint8Array.from(bed,b => b < 4 ? 1 : 0);
const t0 = performance.now();
model.run(4.35,180,30,wet);
console.log(`Harbor run ${Math.round(performance.now()-t0)} ms, highest ${Math.max(...model.heightFt).toFixed(1)} ft`);
assert(Math.max(...model.heightFt) > 3 && Math.max(...model.heightFt) < 9);
assert(model.heightFt.every(Number.isFinite) && model.periodSec.every(Number.isFinite));
console.log("Wave formulas and the harbor grid passed");
