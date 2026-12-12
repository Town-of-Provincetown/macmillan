import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {sampleTrack,sampleTide} from "../src/sim/daySamples.ts";
import {PlaybackClock} from "../src/sim/playbackClock.ts";
import {lonLatToTownXZ} from "../src/core/coords.ts";

const read = name => readFileSync(new URL("../public/data/replay/"+name+".json",import.meta.url),"utf8");
const manifest = JSON.parse(read("manifest"));
const clock = new PlaybackClock(86400,1440);
clock.play();
assert.equal(clock.update(performance.now()+60000),86400);
assert.equal(clock.playing,false);
clock.seek(30);
assert.equal(clock.update(),30);
const gap = {slot:0,segments:[[[0,0,0,1],[150,5,10,3]],[[901,100,100,3],[1000,200,200,4]]]};
assert.equal(sampleTrack(gap,75).x,2.5);
assert.equal(sampleTrack(gap,500),null);
assert.equal(sampleTrack(gap,75).speedKt,2);
const local = new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",hourCycle:"h23",hour:"2-digit",minute:"2-digit"});
assert.equal(local.format(Date.parse("2024-03-10T07:00Z")),"03:00");
assert.equal(local.format(Date.parse("2024-11-03T06:00Z")),"01:00");

for (const entry of manifest.days) {
  const day = JSON.parse(read(entry.date));
  assert.equal(read(entry.date).length,entry.bytes);
  assert.equal(day.tracks.length,entry.displayed);
  assert(day.tracks.length<=5);
  const start = Date.parse(day.startUTC);
  for (let h=0;h<24;h++) assert.equal(local.format(start+h*3600000),String(h).padStart(2,"0")+":00");
  const ml = day.date==="2024-07-15"?[1.809,2.235,2.742]:[3.354,3.711,2.221];
  for (let i=0;i<3;i++) assert(Math.abs(sampleTide(day,43200*i)+5.28-ml[i])<1e-6);
  assert.equal(day.tide.length,241);
  assert(day.tide.every(Number.isFinite));
  assert(day.weather.every(([t,deg,kt],i)=>t===i*3600-240 && (deg===null || deg>=0 && deg<=360) && Number.isFinite(kt)));
  for (const track of day.tracks) {
    let previous = -1;
    for (const run of track.segments) {
      assert(run.length>=2);
      for (let i=0;i<run.length;i++) {
        const [t,x,z,speed] = run[i];
        assert(t>previous && t<86400);
        assert(x>=-2100 && x<=8000 && z>=-750 && z<=10000);
        assert(speed>=0 && speed<=45);
        if (i) assert(t-previous<=300 && Math.hypot(x-run[i-1][1],z-run[i-1][2])<=45*1.68781*(t-previous));
        assert(Math.abs(sampleTrack(track,t).x-x)<1e-6);
        previous=t;
      }
    }
  }
  if (day.date==="2024-07-15") {
    // Independent source row 2024-07-15T09:29:02Z, 29.5 knots.
    const [x,z] = lonLatToTownXZ(-70.15927,42.03119);
    const point = day.tracks.flatMap(t=>t.segments.flat()).find(p=>p[0]===19742 && p[3]===29.5);
    assert(point && Math.hypot(point[1]-x,point[2]-z)<.08);
  }
  console.log(entry);
}
const lines=JSON.parse(read('shore'));
assert.deepEqual(Object.keys(lines),['1933','1994','2018']);
for (const runs of Object.values(lines)) {
  assert(runs.length);
  for(const run of runs) assert(run.length>1 && run.every(([x,z])=>x>=1800 && x<=5600 && z>=5300 && z<=9000));
}
console.log("Replay and shoreline checks passed");
