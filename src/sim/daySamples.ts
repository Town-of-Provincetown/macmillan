type Point = [number,number,number,number];
export type Track = { slot: number; segments: Point[][] };
export interface HarborDay {
  version: number;
  date: string;
  startUTC: string;
  tide: number[];
  weather: [number,number|null,number,string][];
  tracks: Track[];
}

export function sampleTrack(track: Track, second: number) {
  const run = track.segments.find(s => s[0][0] <= second && s[s.length-1][0] >= second);
  if (!run) return null;
  let l = 0, r = run.length-1;
  while (r-l>1) {
    const m = (l+r)>>1;
    if (run[m][0] > second) r=m;
    else l=m;
  }
  const [time,x,z,speed] = run[l];
  const [end,x1,z1,speed1] = run[r];
  if (end-time > 300 || end<=time) return null;
  const u = (second-time)/(end-time);
  return {
    x:x+(x1-x)*u, z:z+(z1-z)*u, speedKt:speed+(speed1-speed)*u,
    headingDeg:(Math.atan2(x1-x,z-z1)*180/Math.PI+360)%360,
  };
}

export function sampleTide(day: HarborDay, second: number) {
  const index = Math.min(239, Math.floor(second / 360));
  const a = day.tide[index], b = day.tide[index+1];
  if (!Number.isFinite(a) || !Number.isFinite(b)) throw Error("Missing prediction");
  return a + (b-a)*(second/360-index);
}
