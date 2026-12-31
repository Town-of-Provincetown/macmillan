/**
 * Steel Ferry Barge: shape, containers and measurements. Pure data, no Three.js.
 *
 * Frame (feet): x from the shore end toward the sea, z from the pier side toward
 * the ferry side, y up from the design waterline.
 *
 * Sources: TP-090 sheet 35 (as-built, Oct 2003) and BCE Exhibit E1 (June 2016).
 * Written dimensions: 87 x 30, 45/12/30 deck, 4 and 5 ft freeboard, pile spacing,
 * 1:12 slope. Everything marked "scaled" was measured off the sheet.
 */
/**
 * Where the barge sits in the pier frame (pierLocalToTown): x = PLACE.x - z and z = PLACE.z + x.
 * Along the pier, sheet 35 draws bents 53 and 54 at 18.4 and 37.4 ft from the shore end.
 * Across it, the barge is 5 ft 6 in off the T-Head, which reaches 43 ft past the main pier.
 */
export const PLACE = { x: -48.5, z: 1180 } as const;

export const LENGTH = 87;
export const BEAM = 30;
/** Scaled. Elevation A-A gives about 8 ft of hull at the low deck, B-B about 7 ft. */
export const BOTTOM = -4;
/** Scaled: each end rises 3 ft over the last 4 ft. */
export const RAKE_RUN = 4;
export const RAKE_RISE = 3;
/** Scaled from elevation B-B. */
export const BILGE = 2;
/** Dashed lines on the plan, scaled: three equal bays, split down the middle. */
export const X_BULKHEADS = [0, 29, 58, LENGTH] as const;
export const Z_BULKHEADS = [0, 15, BEAM] as const;

export type ContainerId = 1 | 2 | 3 | 4 | 5 | 6;
export type FaceId = "deck" | "bottom" | "side" | "end" | "bulkX0" | "bulkX1" | "bulkZ";

export interface Container {
  id: ContainerId;
  name: string;
  x0: number; x1: number; z0: number; z1: number;
  /** Center of the deck hatch, BCE 2016 (scaled). */
  hatch: [number, number];
  pocket?: { x0: number; x1: number; z0: number; z1: number; pile: string };
}

const HATCH_X = [3.1, 33, 85.2];
const HATCH_Z = [12.9, 16.9];
const BAY = ["Shore end", "Middle", "Sea end"];

export const containers: Container[] = [0, 1].flatMap(row => [0, 1, 2].map(bay => ({
  id: (row * 3 + bay + 1) as ContainerId,
  name: `${BAY[bay]}, ${row ? "ferry" : "pier"} side`,
  x0: X_BULKHEADS[bay], x1: X_BULKHEADS[bay + 1],
  z0: Z_BULKHEADS[row], z1: Z_BULKHEADS[row + 1],
  hatch: [HATCH_X[bay], HATCH_Z[row]] as [number, number],
  ...(bay === 0 ? { pocket: row
    ? { x0: 0.2, x1: 4.1, z0: 23.2, z1: 26.8, pile: "SB1" }
    : { x0: 0.2, x1: 4.1, z0: 3.2, z1: 6.8, pile: "SB2" } } : {}),
})));

export const container = (id: number) => containers.find(c => c.id === id);

export function deckY(x: number): number {
  return 4 + Math.min(1, Math.max(0, (x - 45) / 12));
}

export function bottomY(x: number): number {
  const fromEnd = Math.min(x, LENGTH - x);
  return BOTTOM + RAKE_RISE * Math.max(0, 1 - fromEnd / RAKE_RUN);
}

/** Lowest hull point at (x, z), including the rounded long edges. */
export function hullY(x: number, z: number): number {
  const edge = Math.min(z, BEAM - z);
  const flat = bottomY(x);
  if (edge >= BILGE) return flat;
  const d = BILGE - Math.max(0, edge);
  return flat + BILGE - Math.sqrt(Math.max(0, BILGE * BILGE - d * d));
}

/** Distance in from the long edge at height y. */
export function bilgeInset(x: number, y: number): number {
  const up = y - bottomY(x);
  if (up >= BILGE) return 0;
  const d = BILGE - Math.max(0, up);
  return BILGE - Math.sqrt(Math.max(0, BILGE * BILGE - d * d));
}

/**
 * Share of a container that water can fill. Estimated from the weight: the dry barge weighs about 315 tons.
 * 3/8 in plate over every face is about 65 tons, with about half as much again for frames, and gangways and
 * ramps 10 to 25. The other 180 to 220 tons is concrete ballast, 12 to 15% of the space inside. Air takes a little more.
 */
export const FILL = .85;
/** The same estimate puts the center of gravity 1.3 to 2.1 ft below the dry waterline. */
export const GRAVITY_Y = -1.5;

/** Gross inside volume up to the deck, in cubic feet. Frames and ballast are not subtracted. */
export function grossVolume(c: Container): number {
  let sum = 0;
  const n = 120;
  const dx = (c.x1 - c.x0) / n;
  const dz = (c.z1 - c.z0) / n;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const x = c.x0 + (i + .5) * dx, z = c.z0 + (j + .5) * dz;
    const p = c.pocket;
    if (p && x > p.x0 && x < p.x1 && z > p.z0 && z < p.z1) continue;
    sum += (deckY(x) - hullY(x, z)) * dx * dz;
  }
  return sum;
}

/** Faces with outside water or weather on them, then the shared walls. */
export function facesOf(c: Container): { id: FaceId; name: string }[] {
  const row = c.z0 === 0 ? 0 : 1;
  const mate = row ? c.id - 3 : c.id + 3;
  const faces: { id: FaceId; name: string }[] = [
    { id: "deck", name: "Deck" },
    { id: "bottom", name: "Bottom" },
    { id: "side", name: row ? "Ferry-side hull" : "Pier-side hull" },
  ];
  if (c.x0 === 0) faces.push({ id: "end", name: "Shore-end hull" });
  if (c.x1 === LENGTH) faces.push({ id: "end", name: "Sea-end hull" });
  if (c.x0 > 0) faces.push({ id: "bulkX0", name: `Wall shared with ${c.id - 1}` });
  if (c.x1 < LENGTH) faces.push({ id: "bulkX1", name: `Wall shared with ${c.id + 1}` });
  faces.push({ id: "bulkZ", name: `Wall shared with ${mate}` });
  return faces;
}

export type Vec3 = [number, number, number];

/** The two tape measurements that place a mark on each kind of face. */
export type Axis = "shore" | "pier" | "deck";
export function axesOf(face: FaceId): [Axis, Axis] {
  if (face === "deck" || face === "bottom") return ["shore", "pier"];
  if (face === "side" || face === "bulkZ") return ["shore", "deck"];
  return ["pier", "deck"];
}

export const axisLabel: Record<Axis, string> = {
  shore: "From shore end", pier: "From pier side", deck: "Below deck",
};

export function measure(p: Vec3): Record<Axis, number> {
  return { shore: p[0], pier: p[2], deck: deckY(p[0]) - p[1] };
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** Put a pair of tape measurements back on the steel. */
export function pointOnFace(c: Container, face: FaceId, a: number, b: number): Vec3 {
  if (face === "deck" || face === "bottom") {
    const x = clamp(a, c.x0, c.x1), z = clamp(b, c.z0, c.z1);
    return [x, face === "deck" ? deckY(x) : hullY(x, z), z];
  }
  if (face === "side" || face === "bulkZ") {
    const x = clamp(a, c.x0, c.x1);
    const y = clamp(deckY(x) - b, bottomY(x), deckY(x));
    if (face === "bulkZ") return [x, y, 15];
    const inset = bilgeInset(x, y);
    return [x, y, c.z0 === 0 ? inset : BEAM - inset];
  }
  const x = face === "bulkX0" ? c.x0 : face === "bulkX1" ? c.x1 : c.x0 === 0 ? 0 : LENGTH;
  const z = clamp(a, c.z0, c.z1);
  return [x, clamp(deckY(x) - b, hullY(x, z), deckY(x)), z];
}

/** 12.52 -> 12' 6" */
export function feetInches(ft: number): string {
  const total = Math.round(Math.abs(ft) * 12);
  return `${ft < 0 && total ? "−" : ""}${Math.floor(total / 12)}' ${total % 12}"`;
}

/** Tops of the piles, ft MLW. +23 is the cutoff on the drawings. */
export const PILE_TOP = 23;
/**
 * The spacers stand 14 ft above the main deck, from the Harbormaster. That was at the water level of the
 * December 31, 2026 scan: 0.9 ft NAVD88 on the pier gauge, or 5.85 ft MLW, with the deck 4 ft above it.
 */
export const SPACER_TOP = 5.85 + 4 + 14;
/** Guide piles are 24 in. The two spacers keep the side barge off the main one: 17 in in the scan, steel filled with concrete. */
export const piles: { id: string; x: number; z: number; pocket?: boolean; spacer?: boolean }[] = [
  { id: "SB1", x: 2.2, z: 25, pocket: true },
  { id: "SB2", x: 2.2, z: 5, pocket: true },
  { id: "SB3", x: 7.8, z: -43.2 },
  { id: "SB4", x: 27.5, z: -2.2 },
  { id: "SB5", x: 42, z: -2.2 },
  { id: "SB6", x: 55, z: -2.2 },
  { id: "SB7", x: 68, z: -2.2 },
  { id: "SB8", x: 81, z: -2.2 },
  { id: "SB9", x: 4.6, z: -1.1, spacer: true },
  { id: "SB10", x: 12.4, z: -1, spacer: true },
];

/** BCE Exhibit E1, June 2016. Positions scaled off the sheet. */
export const findings2016: { text: string; at: Vec3; in?: ContainerId }[] = [
  { text: "Hatch covers rusted (typical)", at: [85.2, 5, 14.9], in: 3 },
  { text: "Coating worn under the pedestrian gangway", at: [34.7, 4, 3.6], in: 2 },
  { text: "Gangway bottom chord hits the barge at high tide", at: [31.8, 4, 0.2], in: 2 },
  { text: "Broken weld at the ramp", at: [12.8, 4, 0.1], in: 1 },
  { text: "Hinges corroded (chains join the barges now)", at: [1.2, 3.4, -0.5] },
  { text: "Aluminum ramp support broken", at: [25.3, 4, 29], in: 4 },
  { text: "Gangway rollers being replaced", at: [20.2, 4.4, 9.6], in: 1 },
  { text: "SB4 guide: horizontal bolt missing", at: [25.2, 3.4, -0.4] },
  { text: "SB3 guide: horizontal bolt missing", at: [5.3, 2.4, -41.4] },
  { text: "SB3 guide: vertical bolt missing nuts", at: [10, 2.4, -41.4] },
  { text: "SB1 guide: replace wear strips", at: [2.2, 4.6, 26.8], in: 4 },
  { text: "SB2 guide: replace wear strips", at: [2.2, 4.6, 6.8], in: 1 },
  { text: "SB7 guide: replace wear strips", at: [69.6, 4.6, -2.2] },
  { text: "SB8 guide: replace wear strips", at: [82.6, 4.6, -2.2] },
];

export interface Mark {
  c: ContainerId;
  f: FaceId;
  /** The two measurements named by axesOf(f), in feet. */
  a: number;
  b: number;
  n: string;
}

/** Marks arrive from links, so accept only exact, in-range values. */
export function readMarks(raw: unknown): Mark[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 30).flatMap((m): Mark[] => {
    const c = container(m?.c);
    if (!c || !facesOf(c).some(f => f.id === m.f) ||
        ![m.a, m.b].every(v => typeof v === "number" && Number.isFinite(v) && Math.abs(v) < 200)) return [];
    return [{ c: c.id, f: m.f, a: m.a, b: m.b, n: typeof m.n === "string" ? m.n.slice(0, 200) : "" }];
  });
}

export function encodeMarks(marks: Mark[]): string {
  const bytes = new TextEncoder().encode(JSON.stringify(marks));
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

export function decodeMarks(text: string): Mark[] {
  try {
    const raw = atob(text.replaceAll("-", "+").replaceAll("_", "/"));
    return readMarks(JSON.parse(new TextDecoder().decode(Uint8Array.from(raw, ch => ch.charCodeAt(0)))));
  } catch { return []; }
}
