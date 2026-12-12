// Node 22.18+ natively loads the same projection code as the viewer.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { statePlaneToTown, lonLatToTownXZ, NAVD88_IN_MLW, MLLW_OFFSET_FROM_MLW } from '../src/core/coords.ts';

const output = new URL('../public/data/replay/', import.meta.url);
const source = name => readFileSync(join(process.argv[2], name), 'utf8');
const size = (name, data) => {
  const json = JSON.stringify(data);
  writeFileSync(new URL(name+'.json', output), json);
  console.log(name, json.length, 'bytes');
  return json.length;
};
const round = v => Math.round(v * 10) / 10;
function shoreline() {
  const raw = JSON.parse(source('shore'));
  assert.equal(raw.spatialReference.latestWkid, 2249);
  const lines = {};
  for (const {attributes, geometry} of raw.features) {
    for (const path of geometry.paths) {
      let segment = [];
      const finish = () => {
        if (segment.length > 1) (lines[attributes.Year_] ??= []).push(segment);
        segment = [];
      };
      for (const [e, n] of path) {
        const [x,z] = statePlaneToTown(e,n);
        if (x >= 1800 && x <= 5600 && z >= 5300 && z <= 9000) segment.push([round(x),round(z)]);
        else finish();
      }
      finish();
    }
  }
  assert.deepEqual(Object.keys(lines), ['1933','1994','2018']);
  return size('shore', lines);
}

mkdirSync(output,{recursive:true});
const shoreBytes = shoreline();

function splitAndThin(samples) {
  const segments = [];
  let run = [];
  // Only simplify if both time and spatial interpolation remain supported.
  function finish() {
    if (run.length > 1) segments.push(run);
    run = [];
  }
  for (const point of samples.sort((a,b) => a[0]-b[0])) {
    const [t,x,z] = point;
    const prev = run.at(-1);
    if (prev) {
      const dt = t-prev[0];
      if (dt <= 0) continue;
      if (dt > 300 || Math.hypot(x-prev[1], z-prev[2]) > 45 * 1.68781 * dt) finish();
    }
    const start = run.at(-2);
    if (start && t-start[0] <= 240) {
      const f = (prev[0]-start[0])/(t-start[0]);
      if (Math.hypot(prev[1]-start[1]-(x-start[1])*f,prev[2]-start[2]-(z-start[2])*f) < 5 &&
          (prev[3] < 1) === (point[3] < 1) && (prev[3] < 1) === (start[3] < 1)) run.pop();
    }
    run.push(point);
  }
  finish();
  return segments;
}

assert.deepEqual(splitAndThin([[0,0,0,1],[60,10,0,1],[120,20,0,1],[500,20,0,1],[501,500,0,1],[560,500,0,0]]),
  [[[0,0,0,1],[120,20,0,1]],[[501,500,0,1],[560,500,0,0]]]);
function dayPackage(date,offset) {
  const period = date.replaceAll('-','');
  const start = Date.parse(date+'T'+offset+':00:00Z');
  const second = stamp => (Date.parse(stamp.replace(' ','T')+'Z')-start)/1000;
  const tide = JSON.parse(source('predictions'+period)).predictions
    .filter(d=>second(d.t)>=0 && second(d.t)<=86400)
    .map(d=>Math.round((Number(d.v)-NAVD88_IN_MLW-MLLW_OFFSET_FROM_MLW)*1000)/1000);
  assert.equal(tide.length,241);
  const weather = source('wx'+Number(date.slice(5,7))).trim().split(/\r?\n/).slice(1)
    .map(r => r.split(',')).map(([,t,,dir,kt,sky])=>[second(t),dir==='M'?null:Number(dir),Number(kt),sky])
    .filter(([t])=>t>=-3600 && t<86400);
  const vessels = new Map();
  for (const t of [start,start+86400000]) {
    const name = new Date(t).toISOString().slice(0,10).replaceAll('-','_');
    for (const row of source(name+'.csv').trim().split(/\r?\n/).slice(1)) {
      const [id,time,lat,lon,sog,,,,,,type] = row.split(',');
      const sec = second(time);
      if (!(sec>=0 && sec<86400 && +sog>=0 && +sog<=45)) continue;
      const [x,z] = lonLatToTownXZ(+lon,+lat).map(round);
      if (!(x>=-2100 && x<=8000 && z>=-750 && z<=10000)) continue;
      if (!vessels.has(id)) vessels.set(id,{type:+type,points:[]});
      vessels.get(id).points.push([sec,x,z,+sog]);
    }
  }
  // Select representative tracks by moving sample count, within model class.
  const tracks = [...vessels.values()].map(v=>({
    type:v.type, segments:splitAndThin(v.points), moving:v.points.filter(p=>p[3]>1).length
  })).filter(t=>t.segments.length && t.moving>=3).sort((a,b)=>b.moving-a.moving);
  const slots = [60,60,30,30,37];
  const selected = [];
  for (const tr of tracks) {
    const slot = slots.findIndex(t=>t===tr.type || (t===60 && tr.type>60 && tr.type<=69));
    if (slot===-1) continue;
    slots[slot] = -1;
    selected.push({slot,segments:tr.segments});
  }
  const day = {version:1,date,startUTC:new Date(start).toISOString(),tide,weather,tracks:selected};
  const bytes = size(date,day);
  return {date,bytes,aisVessels:vessels.size,displayed:selected.length,
    segments:selected.reduce((n,t)=>n+t.segments.length,0),traffic:selected.length?'AIS subset':'simulated'};
}

size('manifest',{version:1,shoreBytes,days:[dayPackage('2024-07-15','04'),dayPackage('2024-12-21','05')],
  frame:'Town feet EPSG:2249, X east Z south',timezone:'America/New_York',
  tracks:'MarineCadastre USCG historical AIS; [seconds since startUTC,x,z,knots]; gaps >300s split',
  tide:'NOAA CO-OPS 8446121 predictions every 360 s, ft NAVD88',
  weather:'KPVC via IEM [seconds since startUTC,wind degrees true or null,knots,first sky layer]',
  shore:'Massachusetts CZM / USGS High Water Shorelines, 1933, 1994, 2018. Planning only.'});
