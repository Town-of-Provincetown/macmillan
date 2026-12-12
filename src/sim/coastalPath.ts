import type { FloodGridSpec } from "../core/types";

// Four neighbors, like the model. Trace only to a cell already connected
// to open water at -3 ft, never through an isolated low depression.
export function coastalPath(spec: FloodGridSpec, dem: Int16Array, reach: Int16Array,
  scale: number, x: number, z: number, level: number): [number, number][] {
  const { nx, nz, dx, dz, xMin, zMin } = spec;
  const col = Math.floor((x - xMin) / dx), row = Math.floor((z - zMin) / dz);
  if (col < 0 || col >= nx || row < 0 || row >= nz) return [];
  const start = row * nx + col;
  const max = Math.floor(level / scale + 1e-6);
  if (dem[start] > max || reach[start] > max) return [];
  const parent = new Int32Array(dem.length).fill(-1);
  const queue = new Int32Array(dem.length);
  let tail = 1;
  queue[0] = parent[start] = start;
  for (let head = 0; head < tail; head++) {
    const i = queue[head];
    if (reach[i] * scale <= -3) {
      const path: [number, number][] = [];
      for (let j = i; ; j = parent[j]) {
        path.push([xMin + (j % nx + 0.5) * dx, zMin + (Math.floor(j / nx) + 0.5) * dz]);
        if (j === start) break;
      }
      return path;
    }
    for (const j of [i - nx, i + nx, i - 1, i + 1]) {
      if (j < 0 || j >= dem.length || Math.abs(j % nx - i % nx) > 1) continue;
      if (parent[j] !== -1 || dem[j] > max || reach[j] > max) continue;
      parent[j] = i;
      queue[tail++] = j;
    }
  }
  return [];
}
