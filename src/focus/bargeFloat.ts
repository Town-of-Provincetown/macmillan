/** The Steel Ferry Barge in the common structure format, and how it floats. */
import { dropOf, floater, type Chain, type Rest } from "../structure/buoyancy";
import { between, type Structure } from "../structure/model";
import { BEAM, BILGE, FILL, GRAVITY_Y, LENGTH, RAKE_RUN, containers, deckY, hullY, type ContainerId } from "./bargeShape";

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
  assumptions: ["Hull 8 ft deep, scaled from elevation A-A", "Water fills 85% of a flooded container, and concrete ballast most of the rest",
    "Center of gravity 1.5 ft below the dry waterline", "Walls between containers are tight"],
  compartments: containers.map(c => {
    const piece = (x0: number, x1: number, z0: number, z1: number) =>
      between(lines(x0, x1, X), lines(z0, z1, Z), hullY, x => deckY(x));
    const p = c.pocket;
    return {
      id: String(c.id), name: `Container ${c.id}`, fill: FILL,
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
  floating: { gravityY: GRAVITY_Y, water: 64 },
};

/**
 * The 40 x 16 side barge (sheet 35 calls it a float), chained to the main barge at the shore end.
 * Written: 40 x 16 plan, 3 ft freeboard. Scaled from elevation B-B: bottom and raked ends.
 * Its place beside the main barge comes from a phone scan, December 31, 2026.
 */
export const SIDE = { x0: 1.4, x1: 17.4, z0: -41.95, z1: -1.95, deck: 3, bottom: -3.1, rakeRun: 4, rakeRise: 2.5 };
const sideBottom = (_: number, z: number) =>
  SIDE.bottom + SIDE.rakeRise * Math.max(0, 1 - Math.min(z - SIDE.z0, SIDE.z1 - z) / SIDE.rakeRun);
/** Four chains. Their number and length are the Harbormaster's, December 2026. */
export const CHAIN = 3;
/** Main barge, then side barge. Scanned, except the third on the side barge and the fourth on the main one, which were hidden. */
export const chains: Chain[] = [[2.7, 3.3], [6.2, 6.9], [10.3, 10.3], [15.8, 15.8]].map(([x, x2]) => ({
  // On the main barge they shackle through the hull side, about 7 in below the deck.
  main: [x, deckY(x) - .6, 0], side: [x2, SIDE.deck, SIDE.z1], drop: dropOf(CHAIN, Math.hypot(x2 - x, SIDE.z1)),
}));

export const sideStructure: Structure = {
  id: "ferryBargeSide",
  name: "Side barge",
  frame: bargeStructure.frame,
  sources: ["TP-090 sheet 35, as-built, October 2003"],
  assumptions: ["Hull 6.1 ft deep, scaled from elevation B-B", "Dry inside", "Center of gravity 1.5 ft below the dry waterline, like the main barge"],
  compartments: [{ id: "side", name: "Side barge", fill: .95, solids: [
    between([SIDE.x0, SIDE.x1], [SIDE.z0, SIDE.z0 + SIDE.rakeRun, SIDE.z1 - SIDE.rakeRun, SIDE.z1], sideBottom, () => SIDE.deck)] }],
  openings: [],
  corners: [["Pier end", SIDE.z0], ["Chained end", SIDE.z1]].map(([name, z]) => ({ name: name as string, at: [(SIDE.x0 + SIDE.x1) / 2, SIDE.deck, z as number] })),
  floating: { gravityY: GRAVITY_Y, water: 64 },
};

const alone = floater(bargeStructure);
const joined = floater(bargeStructure, { structure: sideStructure, chains });
export const dryWeight = alone.tons;
/** With the side barge holding on, or without it. */
export const floatRest = (wet: ReadonlySet<ContainerId>, withSide = true): Rest | null =>
  (withSide ? joined : alone).settle(new Set([...wet].map(String)));
