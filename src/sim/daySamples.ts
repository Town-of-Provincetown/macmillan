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

export const replayDates = ["2024-07-15", "2024-12-21"];
const daySeconds = 86400;

// Only regular, midnight-to-midnight days fit the time picker. A 23/25-hour
// transition day would need a different timeline and an hour disambiguator.
export function regularDay(day: HarborDay) {
  const start = Date.parse(day.startUTC);
  if (!Number.isFinite(start)) return false;
  const local = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  });
  return local.format(start) === day.date + " 00:00:00" &&
    local.format(start + daySeconds * 1000) === nextDate(day) + " 00:00:00";
}

function nextDate(day: HarborDay) {
  return new Date(Date.parse(day.date) + daySeconds * 1000).toISOString().slice(0, 10);
}

export function validDay(day: HarborDay, selected: string) {
  return day?.date === selected && day.version === 1 && replayDates.includes(selected) &&
    regularDay(day) && Array.isArray(day.tide) && day.tide.length === 241 &&
    day.tide.every(Number.isFinite) && Array.isArray(day.weather) &&
    day.weather.every((row, i) => Array.isArray(row) && Number.isFinite(row[0]) &&
      (!i || row[0] > day.weather[i-1][0]) &&
      (row[1] === null || Number.isFinite(row[1]) && row[1] >= 0 && row[1] <= 360) &&
      Number.isFinite(row[2]) && row[2] >= 0 && row[2] <= 200 &&
      typeof row[3] === "string");
}

export function conditions(day: HarborDay, second: number) {
  // Do not extrapolate a stale airport report through a gap.
  const report = day.weather.find(row => row[0] <= second && second - row[0] < 3600);
  const midnight = second === daySeconds;
  const localDate = midnight ? nextDate(day) : day.date;
  const hour = midnight ? 0 : second / 3600;
  const time = new Date(second * 1000).toISOString().slice(11,19);
  const label = localDate + " " + time + (day.startUTC.includes("T04:") ? " EDT" : " EST");
  const level = sampleTide(day, second);
  const weather = report ? report[2] + " kt " +
    (report[1] === null ? "direction missing (north illustrated)" : report[1] + "° true") +
    " · " + (report[3] || "sky missing (illustrative)") :
    "KPVC report missing · illustrative calm and partial cloud";
  const description = label + " · NOAA predicted " + level.toFixed(2) + " ft NAVD88 · " + weather;
  return { localDate, hour, time, label, level, description, report };
}
