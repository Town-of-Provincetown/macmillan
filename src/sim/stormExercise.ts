// Reproducible six-hour classroom exercise. No observation or weather data.
export const exercise = {
  source: "Synthetic symmetric surge, 6 min samples, 4.00 to 13.50 ft",
  startUTC: "2026-01-15T14:00:00Z",
  intervalSec: 360,
  datum: "NAVD88",
  samples: Array.from({length: 61}, (_, i) => Number((4 + 9.5 * Math.sin(Math.PI * i / 60) ** 2).toFixed(2))),
};

const eastern = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric",
  hour: "numeric", minute: "2-digit", timeZoneName: "short",
});

export function exerciseAt(index: number, series: { startUTC: string; intervalSec: number; datum: string; samples: (number | null)[] } = exercise) {
  const tide = series.samples[index];
  if (series.datum !== "NAVD88" || !Number.isInteger(index) || tide == null || !Number.isFinite(tide)) return null;
  const utc = Date.parse(series.startUTC) + index * series.intervalSec * 1000;
  if (!Number.isFinite(utc)) return null;
  return { tide, utc, label: eastern.format(utc) };
}
