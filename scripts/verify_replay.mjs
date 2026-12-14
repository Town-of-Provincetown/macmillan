import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {conditions, regularDay, validDay, sampleTide} from "../src/sim/daySamples.ts";
import {PlaybackClock} from "../src/sim/playbackClock.ts";
const read = name => readFileSync(new URL("../public/data/replay/"+name+".json",import.meta.url),"utf8");
const manifest = JSON.parse(read("manifest"));
const navigation = readFileSync(new URL("../public/data/marine/navigation.json",import.meta.url),"utf8");
assert.doesNotMatch(navigation, /"vessel(Id|Name|Type)"/);
const clock = new PlaybackClock(86400,1440);
clock.play();
assert.equal(clock.update(performance.now()+60000),86400);
assert.equal(clock.playing,false);
clock.seek(30);
assert.equal(clock.update(),30);
const local = new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",hourCycle:"h23",hour:"2-digit",minute:"2-digit"});
assert.equal(local.format(Date.parse("2024-03-10T07:00Z")),"03:00");
assert.equal(local.format(Date.parse("2024-11-03T06:00Z")),"01:00");

for (const [date,offset] of [["2024-03-10","05"],["2024-11-03","04"]]) {
  assert.equal(regularDay({date,startUTC:date+"T"+offset+":00Z"}), false);
}

for (const entry of manifest.days) {
  const day = JSON.parse(read(entry.date));
  assert(validDay(day, entry.date));
  assert(!validDay({...day, tide:day.tide.slice(1)}, entry.date));
  assert(!validDay({...day, weather:[[0,420,7,"CLR"]]}, entry.date));
  const missing = {...day, weather:day.weather.filter((_,i)=>i!==1)};
  assert.equal(conditions(missing,3359).report[2],day.weather[0][2]);
  assert.equal(conditions(missing,3360).report,undefined);
  assert.match(conditions(missing,6959).description,/missing/);
  assert.equal(conditions(missing,6960).report[0],6960);
  if (day.date === "2024-07-15") {
    assert.match(conditions(day,64560).description,/direction missing/);
  }
  const end = conditions(day,86400);
  assert.equal(end.time, "00:00:00");
  assert.equal(end.hour,0);
  assert.equal(end.level,day.tide.at(-1));
  assert.notEqual(end.localDate,day.date);
  clock.seek(43200);
  const noon = conditions(day,clock.update());
  clock.seek(79200);
  assert.equal(conditions(day,clock.update()).time,"22:00:00");
  clock.seek(43200);
  assert.deepEqual(conditions(day,clock.update()),noon);
  assert.equal(noon.time, "12:00:00");
  assert.equal(read(entry.date).length,entry.bytes);
  assert(!("tracks" in day));
  const start = Date.parse(day.startUTC);
  for (let h=0;h<24;h++) assert.equal(local.format(start+h*3600000),String(h).padStart(2,"0")+":00");
  const ml = day.date==="2024-07-15"?[1.809,2.235,2.742]:[3.354,3.711,2.221];
  for (let i=0;i<3;i++) assert(Math.abs(sampleTide(day,43200*i)+5.28-ml[i])<1e-6);
  assert.equal(day.tide.length,241);
  assert(day.tide.every(Number.isFinite));
  assert(day.weather.every(([t,deg,kt],i)=>t===i*3600-240 && (deg===null || deg>=0 && deg<=360) && Number.isFinite(kt)));
  console.log(entry);
}
const lines=JSON.parse(read('shore'));
assert.deepEqual(Object.keys(lines),['1933','1994','2018']);
for (const runs of Object.values(lines)) {
  assert(runs.length);
  for(const run of runs) assert(run.length>1 && run.every(([x,z])=>x>=1800 && x<=5600 && z>=5300 && z<=9000));
}
console.log("Replay and shoreline checks passed");
