// Providers use ISO timestamps or Open-Meteo's UTC Unix seconds.
// Allow five minutes of clock skew, and reject missing or expired readings.
export function observationTime(stamp: string | number | undefined, minutes: number, now = Date.now()) {
  const time = typeof stamp === "number" ? stamp * 1000 : Date.parse(stamp ?? "");
  const age = now - time;
  return age >= -300000 && age <= minutes * 60000 ? new Date(time).toISOString() : undefined;
}
