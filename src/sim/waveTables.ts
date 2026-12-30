// Results of the SWAN wave model, worked out ahead of time for a set of winds and
// water levels (pipeline/build_wave_tables.py). Between two runs the values are mixed.

export interface WaveTableInfo {
  levelsFt: number[];
  /** Even steps around the compass, from 0. */
  windsDeg: number[];
  knots: number[];
  nx: number;
  nz: number;
  /** A height byte b means (b / 255)^2 times this, in feet. */
  heightMaxFt: number;
  /** A period byte b means b / 255 times this, in seconds. */
  periodMaxSec: number;
  /** Height and period for each run, in the order level, knots, wind. */
  places: Record<string, [number, number][]>;
}

type Mix = [run: number, weight: number][];

/** The two nearest steps and how much each counts. Outside the range the last step counts alone. */
function between(steps: number[], value: number): [number, number][] {
  const v = Math.max(steps[0], Math.min(steps[steps.length - 1], value));
  let i = 0;
  while (i < steps.length - 2 && v > steps[i + 1]) i++;
  const t = (v - steps[i]) / (steps[i + 1] - steps[i]);
  return [[i, 1 - t], [i + 1, t]];
}

export function createWaveTable(info: WaveTableInfo, bytes: Uint8Array) {
  const { levelsFt, windsDeg, knots, nx, nz } = info;
  const cells = nx * nz;
  if (bytes.length !== levelsFt.length * windsDeg.length * knots.length * cells * 2) throw new Error("The wave table has the wrong size");

  function mix(levelFt: number, windDeg: number, kt: number): Mix {
    const turn = (((windDeg % 360) + 360) % 360) / (360 / windsDeg.length);
    const w = Math.floor(turn);
    const runs: Mix = [];
    // No wind, no waves: below the lowest speed, the height falls evenly to zero.
    for (const [k, byKnots] of kt < knots[0] ? [[0, kt / knots[0]]] : between(knots, kt))
      for (const [l, byLevel] of between(levelsFt, levelFt))
        for (const [d, byWind] of [[w % windsDeg.length, 1 - (turn - w)], [(w + 1) % windsDeg.length, turn - w]]) {
          const weight = byKnots * byLevel * byWind;
          if (weight > 0) runs.push([(l * knots.length + k) * windsDeg.length + d, weight]);
        }
    return runs;
  }

  /** Periods are mixed by height, so a run with hardly any waves hardly counts. */
  function blend(runs: Mix, read: (run: number) => [number, number]): [number, number] {
    let height = 0;
    let period = 0;
    for (const [run, weight] of runs) {
      const [h, t] = read(run);
      height += weight * h;
      period += weight * h * t;
    }
    return [height, height ? period / height : 0];
  }

  return {
    maxKnots: knots[knots.length - 1],
    at(place: string, levelFt: number, windDeg: number, kt: number) {
      const rows = info.places[place];
      const [heightFt, periodSec] = blend(mix(levelFt, windDeg, kt), run => rows[run]);
      return { place, heightFt, periodSec };
    },
    /** Fills a finer grid of the same area. Only wet cells get a value. */
    fill(levelFt: number, windDeg: number, kt: number, wet: Uint8Array, fineNx: number, heightFt: Float32Array, periodSec: Float32Array) {
      const runs = mix(levelFt, windDeg, kt);
      const factor = fineNx / nx;
      const h = new Float32Array(cells);
      const p = new Float32Array(cells);
      for (let i = 0; i < cells; i++) {
        // A cell that is dry in one run takes its value from the others.
        let used = 0;
        let sum = 0;
        let moment = 0;
        let all = 0;
        for (const [run, weight] of runs) {
          all += weight;
          const b = bytes[run * cells * 2 + i];
          if (!b) continue;
          const height = (b / 255) ** 2 * info.heightMaxFt;
          used += weight;
          sum += weight * height;
          moment += weight * height * (bytes[run * cells * 2 + cells + i] / 255) * info.periodMaxSec;
        }
        if (used) {
          h[i] = (sum / used) * all;
          p[i] = moment / sum;
        }
      }
      for (let r = 0; r < nz * factor; r++)
        for (let c = 0; c < fineNx; c++) {
          const i = r * fineNx + c;
          const j = Math.floor(r / factor) * nx + Math.floor(c / factor);
          heightFt[i] = wet[i] ? h[j] : 0;
          periodSec[i] = wet[i] ? p[j] : 0;
        }
    },
  };
}

export type WaveTable = ReturnType<typeof createWaveTable>;

export async function loadWaveTable(baseUrl: string): Promise<WaveTable> {
  const get = async (name: string) => {
    const r = await fetch(baseUrl + name);
    if (!r.ok) throw new Error(`Failed to fetch marine/${name} (${r.status})`);
    return r;
  };
  const [info, packed] = await Promise.all([get("swan.json").then(r => r.json()), get("swan.bin.gz").then(r => r.arrayBuffer())]);
  let bytes = new Uint8Array(packed);
  // Some servers unpack the file on the way.
  if (bytes[0] === 0x1f && bytes[1] === 0x8b)
    bytes = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
  return createWaveTable(info, bytes);
}
