/**
 * One format for the shape of any structure: a barge, a float, a building, a pier.
 * Plain data with no Three.js, so it can be saved as JSON and checked in Node.
 *
 * Frame (feet): x along the structure, y up, z across. Each structure says where zero is.
 */
export type Point = [number, number, number];

/** A closed surface. Seen from outside, each triangle's corners run counterclockwise. */
export interface Solid { points: Point[]; faces: [number, number, number][] }

/** A space that can hold water, such as a barge container, a float cell or a basement. */
export interface Compartment {
  id: string;
  name: string;
  /** Pieces that make up the space. They touch but don't overlap. */
  solids: Solid[];
  /** Share of the space that water can fill, 0 to 1. Contents and framing take the rest. */
  fill: number;
}

/** Where water can get in from above: a hatch, a door, a vent. */
export interface Opening { name: string; compartment: string; at: Point }

export interface Structure {
  id: string;
  name: string;
  /** Where x, y and z are zero. */
  frame: string;
  /** Drawings and surveys the shape comes from. */
  sources: string[];
  /** What was estimated instead of read from a source. */
  assumptions: string[];
  compartments: Compartment[];
  openings: Opening[];
  /** Points worth reporting, such as deck corners. */
  corners: { name: string; at: Point }[];
  /** Only for structures that float. Dry, it floats level with the water at y = 0. */
  floating?: {
    /** Height of the center of gravity. */
    gravityY: number;
    /** Pounds per cubic foot: 64 for seawater, 62.4 for fresh. */
    water: number;
  };
}

/** A closed solid between two height functions, over a grid of x and z lines. */
export function between(xs: number[], zs: number[], low: (x: number, z: number) => number,
  top: (x: number, z: number) => number): Solid {
  const points: Point[] = [], faces: Solid["faces"] = [];
  const nz = zs.length, half = xs.length * nz;
  for (const y of [low, top]) for (const x of xs) for (const z of zs) points.push([x, y(x, z), z]);
  const quad = (a: number, b: number, c: number, d: number) => faces.push([a, b, c], [a, c, d]);
  const at = (i: number, j: number) => i * nz + j;
  for (let i = 0; i + 1 < xs.length; i++) for (let j = 0; j + 1 < nz; j++) {
    const [a, b, c, d] = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)];
    quad(a, b, c, d);
    quad(half + a, half + d, half + c, half + b);
  }
  const wall = (a: number, b: number) => quad(a, half + a, half + b, b);
  for (let i = 0; i + 1 < xs.length; i++) { wall(at(i, 0), at(i + 1, 0)); wall(at(i + 1, nz - 1), at(i, nz - 1)); }
  for (let j = 0; j + 1 < nz; j++) { wall(at(0, j + 1), at(0, j)); wall(at(xs.length - 1, j), at(xs.length - 1, j + 1)); }
  return { points, faces };
}
