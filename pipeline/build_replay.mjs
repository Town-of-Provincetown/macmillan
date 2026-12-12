// Node 22.18+ natively loads the same projection code as the viewer.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { statePlaneToTown, NAVD88_IN_MLW, MLLW_OFFSET_FROM_MLW } from '../src/core/coords.ts';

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
  const day = {version:1,date,startUTC:new Date(start).toISOString(),tide,weather};
  const bytes = size(date,day);
  return {date,bytes};
}

size('manifest',{version:1,shoreBytes,days:[dayPackage('2024-07-15','04'),dayPackage('2024-12-21','05')],
  frame:'Town feet EPSG:2249, X east Z south',timezone:'America/New_York',
  tide:'NOAA CO-OPS 8446121 predictions every 360 s, ft NAVD88',
  weather:'KPVC via IEM [seconds since startUTC,wind degrees true or null,knots,first sky layer]',
  shore:'Massachusetts CZM / USGS High Water Shorelines, 1933, 1994, 2018. Planning only.'});
