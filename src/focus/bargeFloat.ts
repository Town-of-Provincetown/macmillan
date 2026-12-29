/** The Steel Ferry Barge in the common structure format, and how it floats. */
import { floater, type Plane } from "../structure/buoyancy";
import { between, type Structure } from "../structure/model";
import { BEAM, BILGE, LENGTH, RAKE_RUN, containers, deckY, hullY, type ContainerId } from "./bargeShape";

const lines = (from: number, to: number, at: number[]) =>
  [...new Set([from, ...at.filter(v => v > from && v < to), to])].sort((a, b) => a - b);
/** Where the deck or bottom changes slope. */
const X = [RAKE_RUN, 45, 57, LENGTH - RAKE_RUN];
/** Across the rounded long edges, closer together where the curve is steep. */
const curve = Array.from({ length: 13 }, (_, i) => BILGE * (1 - Math.cos(i * Math.PI / 24)));
const Z = [...curve, ...curve.map(v => BEAM - v)];

export const bargeStructure: Structure = {
  id: "ferryBarge",
  name: "Steel Ferry Barge",
  frame: "x from the shore end toward the sea, z from the pier side toward the ferry side, y up from the design waterline",
  sources: ["TP-090 sheet 35, as-built, October 2003", "Bourne Consulting Engineering Exhibit E1, June 2016"],
  assumptions: ["Hull 8 ft deep, scaled from elevation A-A", "Water fills 95% of a flooded container",
    "Center of gravity at the dry waterline", "Walls between containers are tight"],
  compartments: containers.map(c => {
    const piece = (x0: number, x1: number, z0: number, z1: number) =>
      between(lines(x0, x1, X), lines(z0, z1, Z), hullY, x => deckY(x));
    const p = c.pocket;
    return {
      id: String(c.id), name: `Container ${c.id}`, fill: .95,
      // The pile pocket is open to the sea, so the shape goes around it.
      solids: p ? [piece(c.x0, p.x0, c.z0, c.z1), piece(p.x1, c.x1, c.z0, c.z1),
        piece(p.x0, p.x1, c.z0, p.z0), piece(p.x0, p.x1, p.z1, c.z1)] : [piece(c.x0, c.x1, c.z0, c.z1)],
    };
  }),
  openings: containers.map(c => ({
    name: `Hatch ${c.id}`, compartment: String(c.id), at: [c.hatch[0], deckY(c.hatch[0]), c.hatch[1]],
  })),
  corners: [["Shore end, pier side", 0, 0], ["Sea end, pier side", LENGTH, 0],
    ["Shore end, ferry side", 0, BEAM], ["Sea end, ferry side", LENGTH, BEAM]]
    .map(([name, x, z]) => ({ name: name as string, at: [x as number, deckY(x as number), z as number] })),
  // The 64 lb is seawater. Dry freeboard on sheet 35 includes gangways and ramps, so the weight does too.
  floating: { gravityY: 0, water: 64 },
};

const barge = floater(bargeStructure);
export const dryWeight = barge.tons;
export const floatPlane = (wet: ReadonlySet<ContainerId>): Plane | null => barge.settle(new Set([...wet].map(String)));
