// Wind waves in the harbor, for scenario planning. An estimate, not a forecast.
//
// Wave height and period grow with the wind, the open water upwind and the depth:
//   Young and Verhagen (1996), Coastal Engineering 29, 47-78.
// Stone breakwaters let a part of the wave over and through:
//   d'Angremond, van der Meer and de Jong (1996), the formula that SWAN uses.
// The floating attenuator lets a part of the wave under it:
//   Macagno (1954), for a fixed box. Its anchor piles hold it, but it still moves a little.
//
// Left out: swell from the ocean, waves that bend around the end of a breakwater
// or bounce off a wall, currents, and the pier piles, which stop very little.
// The wind blows steadily for long enough for the waves to reach full size.

const G = 9.81;
const FT = 0.3048;
const KNOT = 0.514444;
const NM_FT = 6076.115;
/** Waves come from up to 45 degrees either side of the wind, by the square of the cosine. */
const SPREAD = [-45, -30, -15, 0, 15, 30, 45].map(deg => [deg, Math.cos((deg * Math.PI) / 180) ** 2]);
const SPREAD_SUM = SPREAD.reduce((sum, [, w]) => sum + w, 0);
/** Side slope of the stone breakwaters, height over run. Assumed: no drawing gives it yet. */
const STONE_SLOPE = 1 / 1.5;

export interface Wave {
  /** Significant wave height: the average of the highest third. */
  heightFt: number;
  /** Seconds between the largest waves. */
  periodSec: number;
}

export interface OuterFetch {
  stepDeg: number;
  /** Nautical miles to the first shore, by place along the edge and by direction. */
  edges: Record<"north" | "south" | "west" | "east", number[][]>;
}

export type Barrier =
  | { kind: "stone"; crestNavd88Ft: number; crestWidthFt: number }
  | { kind: "float"; widthFt: number; draftFt: number };

/** Young and Verhagen (1996). */
export function windWave(windKt: number, fetchFt: number, depthFt: number): Wave {
  if (windKt <= 0 || fetchFt <= 0 || depthFt <= 0) return { heightFt: 0, periodSec: 0 };
  const u = windKt * KNOT;
  const fetch = (G * fetchFt * FT) / (u * u);
  const depth = (G * depthFt * FT) / (u * u);
  const a = Math.tanh(0.493 * depth ** 0.75);
  const b = Math.tanh(0.331 * depth ** 1.01);
  const energy = 0.00364 * (a * Math.tanh((0.00313 * fetch ** 0.57) / a)) ** 1.74;
  const frequency = 0.133 * (b * Math.tanh((0.0005215 * fetch ** 0.73) / b)) ** -0.37;
  return {
    heightFt: (4 * Math.sqrt(energy) * u * u) / G / FT,
    periodSec: u / (frequency * G),
  };
}

/** Radians per meter for a wave of this period in this depth. */
export function waveNumber(periodSec: number, depthM: number): number {
  const deep = (2 * Math.PI / periodSec) ** 2 / G;
  // A close first guess (Eckart), then Newton steps.
  let k = deep / Math.sqrt(Math.tanh(deep * depthM));
  for (let i = 0; i < 4; i++) {
    const t = Math.tanh(k * depthM);
    k -= (k * t - deep) / (t + k * depthM * (1 - t * t));
  }
  return k;
}

/** The part of the wave height that gets past a barrier, 0 to 1. */
export function transmission(barrier: Barrier, wave: Wave, waterNavd88Ft: number, depthFt: number): number {
  if (wave.heightFt < 0.01) return 0;
  if (barrier.kind === "stone") {
    const freeboard = (barrier.crestNavd88Ft - waterNavd88Ft) / wave.heightFt;
    const deepLengthFt = (G * wave.periodSec ** 2) / (2 * Math.PI) / FT;
    const breaker = STONE_SLOPE / Math.sqrt(wave.heightFt / deepLengthFt);
    const width = barrier.crestWidthFt / wave.heightFt;
    const kt = -0.4 * freeboard + 0.64 * width ** -0.31 * (1 - Math.exp(-0.5 * breaker));
    return Math.min(0.8, Math.max(0.075, kt));
  }
  const depth = depthFt * FT;
  const draft = Math.min(barrier.draftFt * FT, depth);
  const k = waveNumber(wave.periodSec, depth);
  const blocked = (k * barrier.widthFt * FT * Math.sinh(k * depth)) / (2 * Math.cosh(k * (depth - draft)));
  return 1 / Math.sqrt(1 + blocked * blocked);
}

export interface WaveGrid {
  nx: number;
  nz: number;
  /** Cell size, ft. Row 0 is the north edge and column 0 the west edge. */
  cellFt: number;
  /** Seabed, ft NAVD88. */
  bed: Float32Array;
  /** 0 for open water, or 1 + the place in barriers. */
  barrierAt: Uint8Array;
  barriers: Barrier[];
  outer: OuterFetch;
}

export function createWaveModel(grid: WaveGrid) {
  const { nx, nz, cellFt, bed, barrierAt, barriers, outer } = grid;
  const count = nx * nz;
  const along = new Float32Array(count);
  const fetchFt = new Float32Array(count);
  const heightFt = new Float32Array(count);
  const periodSec = new Float32Array(count);

  function outerFetchFt(edge: keyof OuterFetch["edges"], cell: number, cells: number, azimuth: number): number {
    const rows = outer.edges[edge];
    const row = rows[Math.min(rows.length - 1, Math.floor((cell * rows.length) / cells))];
    const at = (((azimuth % 360) + 360) % 360) / outer.stepDeg;
    const i = Math.floor(at);
    const t = at - i;
    return (row[i % row.length] * (1 - t) + row[(i + 1) % row.length] * t) * NM_FT;
  }

  /** wet marks the cells joined to the sea at this water level. */
  function run(waterNavd88Ft: number, windFromDeg: number, windKt: number, wet: Uint8Array): void {
    fetchFt.fill(0);
    const isWater = (i: number) => barrierAt[i] !== 0 || (wet[i] !== 0 && waterNavd88Ft - bed[i] > 0.15);
    const past = (i: number, upwindFetch: number) => {
      const depth = Math.max(1, waterNavd88Ft - bed[i]);
      const wave = windWave(windKt, upwindFetch, depth);
      // Wave energy grows almost in step with fetch, so a wave cut to half its
      // height goes on as if it had a quarter of the open water behind it.
      return transmission(barriers[barrierAt[i] - 1], wave, waterNavd88Ft, depth) ** 2;
    };
    for (const [offset, weight] of SPREAD) {
      const azimuth = windFromDeg + offset;
      const rad = (azimuth * Math.PI) / 180;
      // One step upwind, in columns (east) and rows (south).
      const east = Math.sin(rad);
      const south = -Math.cos(rad);
      const sc = east >= 0 ? 1 : -1;
      const sr = south >= 0 ? 1 : -1;
      const byColumn = Math.abs(east) >= Math.abs(south);
      const slant = byColumn ? Math.abs(south / east) : Math.abs(east / south);
      const step = cellFt * Math.hypot(1, slant);
      const share = weight / SPREAD_SUM;
      for (let n = 0; n < nz; n++) {
        const r = sr > 0 ? nz - 1 - n : n;
        for (let m = 0; m < nx; m++) {
          const c = sc > 0 ? nx - 1 - m : m;
          const i = r * nx + c;
          if (!isWater(i)) {
            along[i] = 0;
            continue;
          }
          // The cell straight upwind and the one diagonal to it.
          let upwind = 0;
          for (let diagonal = 0; diagonal < 2; diagonal++) {
            const part = diagonal ? slant : 1 - slant;
            if (part < 1e-9) continue;
            const rr = diagonal || !byColumn ? r + sr : r;
            const cc = diagonal || byColumn ? c + sc : c;
            let f: number;
            if (rr < 0 || rr >= nz) f = outerFetchFt(sr > 0 ? "south" : "north", c, nx, azimuth);
            else if (cc < 0 || cc >= nx) f = outerFetchFt(sc > 0 ? "east" : "west", r, nz, azimuth);
            else {
              const j = rr * nx + cc;
              f = along[j];
              // Count each barrier once, where the wave meets it.
              if (f > 0 && barrierAt[i] && barrierAt[j] !== barrierAt[i]) f *= past(i, f);
            }
            upwind += f * part;
          }
          along[i] = upwind + step;
          fetchFt[i] += along[i] * share;
        }
      }
    }
    for (let i = 0; i < count; i++) {
      const depth = waterNavd88Ft - bed[i];
      if (!wet[i] || depth <= 0.15) {
        heightFt[i] = periodSec[i] = 0;
        continue;
      }
      const wave = windWave(windKt, fetchFt[i], depth);
      heightFt[i] = wave.heightFt;
      periodSec[i] = wave.periodSec;
    }
  }

  return { run, heightFt, periodSec, fetchFt };
}
