/**
 * Buoyancy engine: how a floating structure settles and leans with some of its
 * compartments open to the sea. It works on any shape made of closed solids.
 *
 * Method: cut every solid at the water plane, add up the volume below it, and find
 * the plane where lift equals weight and the two act along one vertical line. A
 * flooded compartment has water inside at the same level as outside, so it lifts
 * only through its contents and framing.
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

export interface Floater {
  /** Short tons, dry. */
  tons: number;
  /** Null when no steady balance exists: it would sink or roll over. */
  settle(wet: ReadonlySet<string>): Plane | null;
}

type Row = [number, number, number];

export function floater(s: Structure): Floater {
  const basis = s.floating;
  if (!basis) throw new Error(`${s.name} does not float`);
  const lift = (p: Plane, wet: ReadonlySet<string>) => {
    let v = 0, mx = 0, my = 0, mz = 0;
    for (const c of s.compartments) for (const solid of c.solids) {
      const share = wet.has(c.id) ? 1 - c.fill : 1;
      const q = below(solid, p);
      v += share * q[0]; mx += share * q[1]; my += share * q[2]; mz += share * q[3];
    }
    return { v, x: mx / v, y: my / v, z: mz / v };
  };
  const dry = lift(LEVEL, new Set());
  const all = s.compartments.flatMap(c => c.solids.flatMap(q => q.points));
  const span = (i: 0 | 2) => all.reduce((n, p) => Math.max(n, p[i]), -Infinity) - all.reduce((n, p) => Math.min(n, p[i]), Infinity);
  const long = span(0), wide = span(2);

  /** How far from balance: lift against weight, then the lean each way. All zero when balanced. */
  const miss = ([a, b, c]: Row, wet: ReadonlySet<string>): Row => {
    const q = lift({ a, b, c }, wet);
    const arm = q.y - basis.gravityY;
    return [(q.v - dry.v) / (long * wide), (q.x - dry.x + b * arm) / long, (q.z - dry.z + c * arm) / wide];
  };
  const size = (r: Row) => Math.hypot(...r);
  const det = (p: Row, q: Row, r: Row) =>
    p[0] * (q[1] * r[2] - q[2] * r[1]) - q[0] * (p[1] * r[2] - p[2] * r[1]) + r[0] * (p[1] * q[2] - p[2] * q[1]);
  /** Columns: how the miss changes with a, b and c. */
  const slopes = (at: Row, r: Row, wet: ReadonlySet<string>) => [1e-3, 1e-5, 1e-5].map((d, i) =>
    miss(at.map((v, j) => v + (i === j ? d : 0)) as Row, wet).map((v, j) => (v - r[j]) / d) as Row);

  return {
    tons: dry.v * basis.water / 2000,
    settle(wet) {
      let at: Row = [0, 0, 0];
      let r = miss(at, wet);
      for (let n = 0; n < 60 && size(r) > 1e-8; n++) {
        const [p, q, w] = slopes(at, r, wet);
        const d = det(p, q, w);
        if (!Number.isFinite(d) || Math.abs(d) < 1e-14) return null;
        const neg = r.map(v => -v) as Row;
        const step = [det(neg, q, w) / d, det(p, neg, w) / d, det(p, q, neg) / d];
        let k = 1, next = at, rn = r;
        for (; k > 1e-4; k /= 2) {
          next = at.map((v, i) => v + k * step[i]) as Row;
          rn = miss(next, wet);
          if (size(rn) < size(r)) break;
        }
        if (k <= 1e-4) break;
        at = next;
        r = rn;
      }
      // Steeper than about 17 degrees end to end or 31 across, the parts that were left out decide.
      if (!(size(r) < 1e-5) || Math.abs(at[1]) > .3 || Math.abs(at[2]) > .6) return null;
      // Steady only if a small lean either way pushes back. At constant lift, remove a.
      const [p, q, w] = slopes(at, r, wet);
      const m11 = q[1] - p[1] * q[0] / p[0], m12 = w[1] - p[1] * w[0] / p[0];
      const m21 = q[2] - p[2] * q[0] / p[0], m22 = w[2] - p[2] * w[0] / p[0];
      if (!(p[0] > 1e-6 && m11 > 0 && m22 > 0 && m11 * m22 - m12 * m21 > 0)) return null;
      return { a: at[0], b: at[1], c: at[2] };
    },
  };
}
