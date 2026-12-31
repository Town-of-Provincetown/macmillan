/**
 * Buoyancy engine: how a floating structure settles and leans with some of its
 * compartments open to the sea. It works on any shape made of closed solids.
 *
 * Method: cut every solid at the water plane, add up the volume below it, and find
 * the plane where lift equals weight and the two act along one vertical line. A
 * flooded compartment has water inside at the same level as outside, so it lifts
 * only through its contents and framing.
 *
 * Two structures can be tied together with chains, such as a barge and its access float.
 * A slack chain does nothing. A taut one makes each carry part of the other's load.
 *
 * Left out: moorings, pile friction, waves, current, and flow through a hole over time.
 */
import type { Point, Solid, Structure } from "./model";

/** Water surface in the structure's own frame: y = a + b * x + c * z. */
export interface Plane { a: number; b: number; c: number }
export const LEVEL: Plane = { a: 0, b: 0, c: 0 };
export const waterAt = (p: Plane, x: number, z: number) => p.a + p.b * x + p.c * z;

/** Height of a point on the structure above the water, measured straight up. */
export const aboveWater = (p: Plane, [x, y, z]: Point) => (y - waterAt(p, x, z)) / Math.hypot(1, p.b, p.c);

/** Volume, then volume times x, y and z of its center. */
type Sum = [number, number, number, number];

/**
 * Part of a solid below the plane. Each triangle under water makes a pyramid with one
 * point on the plane. The cut face lies in the plane, so its pyramids have no volume
 * and it never has to be built.
 */
export function below(solid: Solid, p: Plane): Sum {
  const sum: Sum = [0, 0, 0, 0];
  const deep = solid.points.map(([x, y, z]) => waterAt(p, x, z) - y);
  for (const face of solid.faces) {
    const poly: Point[] = [];
    for (let i = 0; i < 3; i++) {
      const m = face[i], n = face[(i + 1) % 3];
      const u = solid.points[m], v = solid.points[n];
      if (deep[m] >= 0) poly.push(u);
      if (deep[m] >= 0 !== deep[n] >= 0) {
        const t = deep[m] / (deep[m] - deep[n]);
        poly.push([u[0] + t * (v[0] - u[0]), u[1] + t * (v[1] - u[1]), u[2] + t * (v[2] - u[2])]);
      }
    }
    for (let i = 1; i + 1 < poly.length; i++) {
      const [u, v, w] = [poly[0], poly[i], poly[i + 1]];
      const [uy, vy, wy] = [u[1] - p.a, v[1] - p.a, w[1] - p.a];
      const vol = (u[0] * (vy * w[2] - v[2] * wy) - uy * (v[0] * w[2] - v[2] * w[0]) + u[2] * (v[0] * wy - vy * w[0])) / 6;
      sum[0] += vol;
      sum[1] += vol * (u[0] + v[0] + w[0]) / 4;
      sum[2] += vol * ((uy + vy + wy) / 4 + p.a);
      sum[3] += vol * (u[2] + v[2] + w[2]) / 4;
    }
  }
  return sum;
}

/** Where a structure comes to rest. Loads are in short tons. */
export interface Rest {
  main: Plane;
  /** The structure chained alongside, when there is one. */
  side?: Plane;
  /** Lift the side structure gives the main one through each chain. Zero when slack. Below zero, it pulls down. */
  chains?: number[];
}

/** A chain between two structures that something else keeps a fixed distance apart. */
export interface Chain {
  /** Where it is fixed on the main structure and on the side structure. */
  main: Point;
  side: Point;
  /** How far one end can hang below the other before the chain is taut. */
  drop: number;
}

/** A second floating structure chained to the first. Both use one frame, and float level when dry. */
export interface Chained { structure: Structure; chains: Chain[] }

/** The height difference a chain allows, from its length and the level distance between its ends. */
export const dropOf = (length: number, apart: number) => Math.sqrt(length * length - apart * apart);

/** Tons per foot that a taut chain stretches under. Stiff enough to add an inch or two, and it shares load among chains. */
const STIFF = 100;

export interface Floater {
  /** Short tons, dry. */
  tons: number;
  /** Null when no steady balance exists: it would sink or roll over. */
  settle(wet: ReadonlySet<string>): Rest | null;
}

const cross = (p: Point, q: Point): Point =>
  [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];

/** One structure's lift and weight, as a push and two moments about a point. All zero when it balances alone. */
function body(s: Structure) {
  const basis = s.floating;
  if (!basis) throw new Error(`${s.name} does not float`);
  const lift = (p: Plane, wet: ReadonlySet<string>, open: number) => {
    let v = 0, mx = 0, my = 0, mz = 0;
    for (const c of s.compartments) for (const solid of c.solids) {
      const share = wet.has(c.id) ? 1 - c.fill * open : 1;
      const q = below(solid, p);
      v += share * q[0]; mx += share * q[1]; my += share * q[2]; mz += share * q[3];
    }
    return [v, mx, my, mz];
  };
  const [weight, wx, , wz] = lift(LEVEL, new Set(), 1);
  const gravity: Point = [wx / weight, basis.gravityY, wz / weight];
  const pounds = basis.water;
  return {
    tons: weight * pounds / 2000,
    /** loads: upward tons at a point, from chains. */
    push(p: Plane, about: Point, wet: ReadonlySet<string>, open: number, loads: [number, Point][] = []) {
      const n = Math.hypot(1, p.b, p.c);
      const up: Point = [-p.b / n, 1 / n, -p.c / n];
      const [v, ...m] = lift(p, wet, open);
      // Net lever: lift at its center, less weight at its own.
      const k = pounds / 2000;
      const arm = m.map((q, i) => q - v * about[i] - weight * (gravity[i] - about[i])
        + loads.reduce((t, [f, at]) => t + f / k * (at[i] - about[i]), 0)) as Point;
      const turn = cross(arm, up);
      const w = cross([1, 0, 0], up);
      return { lift: k * (v - weight) + loads.reduce((t, [f]) => t + f, 0), long: k * (turn[0] * w[0] + turn[1] * w[1] + turn[2] * w[2]), across: -k * turn[0] };
    },
  };
}

/** Solve m x = r by elimination. Null when m has no inverse. Also gives the sign test for a steady balance. */
function solve(m: number[][], r: number[]): { x: number[]; steady: boolean } | null {
  const a = m.map((row, i) => [...row, r[i]]);
  const n = r.length;
  let steady = true;
  for (let i = 0; i < n; i++) {
    // Without row swaps, every pivot of a stable (positive definite) system is above zero.
    if (!(a[i][i] > 0)) steady = false;
    if (!Number.isFinite(a[i][i]) || Math.abs(a[i][i]) < 1e-9) return null;
    for (let j = i + 1; j < n; j++) {
      const f = a[j][i] / a[i][i];
      for (let k = i; k <= n; k++) a[j][k] -= f * a[i][k];
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i--) x[i] = (a[i][n] - a[i].slice(i + 1, n).reduce((t, v, k) => t + v * x[i + 1 + k], 0)) / a[i][i];
  return { x, steady };
}

const center = (s: Structure): Point => {
  const all = s.compartments.flatMap(c => c.solids.flatMap(q => q.points));
  const mid = (i: number) => (Math.max(...all.map(p => p[i])) + Math.min(...all.map(p => p[i]))) / 2;
  return [mid(0), 0, mid(2)];
};

export function floater(s: Structure, tied?: Chained): Floater {
  const bodies = [s, ...(tied ? [tied.structure] : [])].map(q => ({ ...body(q), about: center(q) }));
  const main = bodies[0];

  /** Unknowns, for each structure: how deep its middle sits, the slope along, and the slope across. */
  const planes = (at: number[]): Plane[] => bodies.map(({ about }, i) => {
    const [depth, along, c] = at.slice(i * 3, i * 3 + 3);
    const n = Math.sqrt((1 + c * c) / (1 - along * along));
    const b = along * n;
    return { a: about[1] + depth * n - b * about[0] - c * about[2], b, c };
  });
  /** Lift on the main structure from each chain. */
  const pulls = ([p, q]: Plane[]) => (tied?.chains ?? []).map(({ main, side, drop }) => {
    const gap = aboveWater(q, side) - aboveWater(p, main);
    return STIFF * (Math.max(0, gap - drop) + Math.min(0, gap + drop));
  });
  const miss = (at: number[], wet: ReadonlySet<string>, open: number) => {
    const ps = planes(at);
    const pull = pulls(ps);
    return bodies.flatMap((q, i) => {
      const m = q.push(ps[i], q.about, wet, open, pull.map((f, k) => i ? [-f, tied!.chains[k].side] : [f, tied!.chains[k].main]));
      return [m.lift, m.long, m.across];
    });
  };
  const size = (r: number[]) => Math.hypot(...r) / main.tons;
  const slopes = (at: number[], r: number[], wet: ReadonlySet<string>, open: number) => {
    const cols = at.map((_, i) => {
      const d = i ? 1e-5 : 1e-3;
      return miss(at.map((v, j) => v + (i === j ? d : 0)), wet, open).map((v, j) => (v - r[j]) / d);
    });
    return r.map((_, i) => cols.map(col => col[i]));
  };
  /** Steeper than about 17 degrees along or 31 across, the parts that were left out decide. */
  const within = (at: number[]) => at.every((v, i) => i % 3 === 0 || Math.abs(v) < (i % 3 === 1 ? .3 : .6));
  const find = (from: number[], wet: ReadonlySet<string>, open: number): number[] | null => {
    let at = from;
    let r = miss(at, wet, open);
    for (let n = 0; n < 60 && size(r) > 1e-8; n++) {
      const step = solve(slopes(at, r, wet, open), r.map(v => -v));
      if (!step) return null;
      let k = 1, next = at, rn = r;
      for (; k > 1e-4; k /= 2) {
        next = at.map((v, i) => v + k * step.x[i]);
        if (next.some((v, i) => i % 3 === 1 && Math.abs(v) > .9)) continue;
        rn = miss(next, wet, open);
        if (size(rn) < size(r)) break;
      }
      if (k <= 1e-4) break;
      at = next;
      r = rn;
    }
    if (!(size(r) < 1e-5) || !within(at)) return null;
    // Steady only if a small push any way is pushed back.
    return solve(slopes(at, r, wet, open), r)?.steady ? at : null;
  };

  /**
   * When the balance is lost, the structure keeps sinking until something catches it, such as a chain.
   * Follow it down in small steps, the way a heavy, slow body moves in water.
   */
  const slide = (from: number[], wet: ReadonlySet<string>, open: number): number[] | null => {
    const flat = from.map(() => 0);
    const drag = slopes(flat, miss(flat, wet, 0), wet, 0).map((row, i) => row[i]);
    let at = from;
    for (let n = 0; n < 400; n++) {
      const r = miss(at, wet, open);
      if (size(r) < 1e-3) break;
      const step = solve(slopes(at, r, wet, open).map((row, i) => row.map((v, j) => v + (i === j ? drag[i] : 0))), r.map(v => -v));
      if (!step) return null;
      const k = Math.min(1, ...step.x.map((v, i) => (i % 3 ? .02 : .25) / Math.abs(v)));
      at = at.map((v, i) => v + k * step.x[i]);
      if (!within(at)) return null;
    }
    return find(at, wet, open);
  };

  return {
    tons: main.tons,
    settle(wet) {
      // Let the water in a little at a time, so the answer is one the structure can sink into.
      let at: number[] | null = bodies.flatMap(() => [0, 0, 0]);
      const steps = wet.size ? 12 : 1;
      for (let n = 1; n <= steps && at; n++) at = find(at, wet, n / steps) ?? slide(at, wet, n / steps);
      if (!at) return null;
      const [p, q] = planes(at);
      return tied ? { main: p, side: q, chains: pulls([p, q]) } : { main: p };
    },
  };
}
