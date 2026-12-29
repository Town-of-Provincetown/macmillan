/**
 * How the barge floats with some containers open to the sea.
 *
 * Method: find the water plane where the hull's buoyancy balances its weight and
 * the two act along one vertical line. A flooded container has water inside at the
 * same level as outside, so it lifts only through its own steel and ballast.
 *
 * Basis: dry, the barge floats level at the freeboard written on sheet 35, which
 * includes gangways and ramps. That sets its weight. The pile guides, the hinged
 * access float and changes in gangway load are left out.
 */
import { BEAM, LENGTH, containers, deckY, hullY, type ContainerId } from "./bargeShape";

/** Water surface in the barge's own frame: y = a + b * x + c * z. */
export interface Plane { a: number; b: number; c: number }
export const LEVEL: Plane = { a: 0, b: 0, c: 0 };
export const waterAt = (p: Plane, x: number, z: number) => p.a + p.b * x + p.c * z;

/** Assumed: height of the center of gravity. The wide hull makes the result insensitive to it. */
const GRAVITY_Y = 0;
/** Assumed: share of a flooded container that water can fill. Steel and ballast take the rest. */
const FILL = .95;
const STEP = .5;

interface Column { x: number; z: number; low: number; top: number; id: ContainerId }
const columns: Column[] = [];
for (const c of containers) {
  for (let x = c.x0 + STEP / 2; x < c.x1; x += STEP) for (let z = c.z0 + STEP / 2; z < c.z1; z += STEP) {
    const p = c.pocket;
    if (p && x > p.x0 && x < p.x1 && z > p.z0 && z < p.z1) continue;
    columns.push({ x, z, low: hullY(x, z), top: deckY(x), id: c.id });
  }
}

function buoyancy(p: Plane, wet: ReadonlySet<ContainerId>) {
  let v = 0, mx = 0, my = 0, mz = 0;
  for (const k of columns) {
    const up = Math.min(k.top, waterAt(p, k.x, k.z));
    if (up <= k.low) continue;
    const dv = (up - k.low) * STEP * STEP * (wet.has(k.id) ? 1 - FILL : 1);
    v += dv; mx += dv * k.x; mz += dv * k.z; my += dv * (up + k.low) / 2;
  }
  return { v, x: mx / v, y: my / v, z: mz / v };
}

const dry = buoyancy(LEVEL, new Set());
/** Short tons, in seawater. */
export const dryWeight = dry.v * 64 / 2000;

/** Null when no balance exists: the barge would sink or roll over. */
export function floatPlane(wet: ReadonlySet<ContainerId>): Plane | null {
  if (!wet.size) return LEVEL;
  const miss = ([a, b, c]: number[]) => {
    const q = buoyancy({ a, b, c }, wet);
    const arm = q.y - GRAVITY_Y;
    return [(q.v - dry.v) / (LENGTH * BEAM), (q.x - dry.x + b * arm) / LENGTH, (q.z - dry.z + c * arm) / BEAM];
  };
  const size = (r: number[]) => Math.hypot(...r);
  let at = [0, 0, 0];
  let r = miss(at);
  for (let n = 0; n < 60 && size(r) > 1e-7; n++) {
    const h = [1e-3, 1e-5, 1e-5];
    const cols = h.map((d, i) => miss(at.map((v, j) => v + (i === j ? d : 0))).map((v, j) => (v - r[j]) / d));
    const det = (p: number[], q: number[], s: number[]) =>
      p[0] * (q[1] * s[2] - q[2] * s[1]) - q[0] * (p[1] * s[2] - p[2] * s[1]) + s[0] * (p[1] * q[2] - p[2] * q[1]);
    const d = det(cols[0], cols[1], cols[2]);
    if (!Number.isFinite(d) || Math.abs(d) < 1e-14) return null;
    const neg = r.map(v => -v);
    const step = [det(neg, cols[1], cols[2]) / d, det(cols[0], neg, cols[2]) / d, det(cols[0], cols[1], neg) / d];
    let k = 1, next = at, rn = r;
    for (; k > 1e-4; k /= 2) {
      next = at.map((v, i) => v + k * step[i]);
      rn = miss(next);
      if (size(rn) < size(r)) break;
    }
    if (k <= 1e-4) return null;
    at = next;
    r = rn;
  }
  if (size(r) > 1e-5 || Math.abs(at[1]) > .3 || Math.abs(at[2]) > .6) return null;
  return { a: at[0], b: at[1], c: at[2] };
}

export const corners = [
  { name: "Shore end, pier side", x: 0, z: 0 }, { name: "Sea end, pier side", x: LENGTH, z: 0 },
  { name: "Shore end, ferry side", x: 0, z: BEAM }, { name: "Sea end, ferry side", x: LENGTH, z: BEAM },
];

/** Height of a point on the barge above the water, measured straight up. */
export const aboveWater = (p: Plane, x: number, y: number, z: number) =>
  (y - waterAt(p, x, z)) / Math.hypot(1, p.b, p.c);
