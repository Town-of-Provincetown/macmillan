export interface HarborDay {
  version: number;
  date: string;
  startUTC: string;
  tide: number[];
  weather: [number,number|null,number,string][];
}

export function sampleTide(day: HarborDay, second: number) {
  const index = Math.min(239, Math.floor(second / 360));
  const a = day.tide[index], b = day.tide[index+1];
  if (!Number.isFinite(a) || !Number.isFinite(b)) throw Error("Missing prediction");
  return a + (b-a)*(second/360-index);
}
