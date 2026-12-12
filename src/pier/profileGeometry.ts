import { NAVD88_IN_MLW, pierPoint, pierWestEdge, formatStation } from "../core/coords";
import type { BathymetryGrid, PierData } from "../core/types";

const grids = new WeakMap<PierData, Int16Array>();
export function decodeSoundings(data: PierData) {
  const cb = data.ccsBathy;
  if (!cb?.b64) return null;
  const existing = grids.get(data);
  if (existing) return existing;
  const bytes = Uint8Array.from(atob(cb.b64), c => c.charCodeAt(0));
  if (bytes.length !== cb.nx * cb.nz * 2) return null;
  const view = new DataView(bytes.buffer);
  const grid = new Int16Array(cb.nx * cb.nz);
  for (let i = 0; i < grid.length; i++) grid[i] = view.getInt16(i * 2, true);
  grids.set(data, grid);
  return grid;
}

type Grid = Omit<BathymetryGrid, "values">;
function interpolate(grid: Grid, raw: ArrayLike<number>, x: number, z: number, nodata?: number) {
  const u = (x - grid.xMin) / grid.dx;
  const v = (z - grid.zMin) / grid.dz;
  if (!(u >= 0 && u <= grid.nx - 1 && v >= 0 && v <= grid.nz - 1)) return null;
  let value = 0;
  for (let i = Math.floor(u); i <= Math.ceil(u); i++) {
    for (let j = Math.floor(v); j <= Math.ceil(v); j++) {
      const n = raw[j * grid.nx + i];
      if (!Number.isFinite(n) || n === nodata) return null;
      value += n * (1 - Math.abs(u - i)) * (1 - Math.abs(v - j));
    }
  }
  return value;
}

// Never clamp to the edge or bridge a no-data cell. The coarse fallback
// includes inferred land elevations and cannot be treated as a sounding.
export function bedAt(data: PierData, x: number, z: number) {
  const cb = data.ccsBathy;
  const grid = decodeSoundings(data);
  const fine = grid && interpolate(cb, grid, x, z, cb.nodata);
  if (fine !== null) return {
    bed: fine * cb.scale - NAVD88_IN_MLW,
    source: `CCS 2025 (50 cm source), ${cb.dx} ft runtime grid, interpolated`
  };
  const b = data.bathymetry;
  const coarse = interpolate(b, b.values, x, z);
  return coarse === null
    ? { bed: null, source: "No coverage or missing sample" }
    : { bed: coarse - NAVD88_IN_MLW, source: `Survey gap · ${b.dx} ft harbor grid estimate, interpolated` };
}

export function readings(deck: number, underside: number, bed: number | null, tide: number) {
  return { freeboard: deck - tide, clearance: underside - tide, depth: bed === null ? null : Math.max(0, tide - bed) };
}

// Bent 55 turns onto the T-head. Bearings are local, offsets in survey feet.
// Use model centerline elevations for the flat T-head mesh and show the
// separate north/south fixture elevations in its evidence panel.
export function bentFrame(data: PierData, num: number) {
  const b = data.bents[num - 1];
  if (b) {
    const [x, z] = pierPoint(b.s, b.width / 2, data.meta.curve);
    const h = pierWestEdge(b.s, data.meta.curve)[2];
    return {
      x, z, h, num, width: b.width, station: `STA ${formatStation(b.s)} (${b.s} ft)`,
      zone: b.zone === "main" ? "main" : "approach",
      deck: b.deckEl - NAVD88_IN_MLW, underside: b.deckEl - 1.5 - NAVD88_IN_MLW,
      cap: b.capBot - NAVD88_IN_MLW, piles: b.pilesEast.map(o => o - b.width / 2),
    };
  }
  const t = data.tBents[num - data.bents.length - 1];
  const z = (t.zStart + t.zEnd) / 2;
  return {
    x: t.x, z, h: Math.PI / 2, num, width: t.zEnd - t.zStart,
    station: `T-Head · local X ${t.x} ft`, zone: "thead",
    deck: 16.75 - NAVD88_IN_MLW, underside: 14.75 - NAVD88_IN_MLW,
    cap: 12.3 - NAVD88_IN_MLW, piles: t.pilesZ.map(p => z - p),
  };
}
