// Run with node scripts/verify_structure.mjs. Checks the buoyancy engine against answers worked out by hand.
import assert from "node:assert/strict";
import { build } from "esbuild";

const { outputFiles } = await build({
  stdin: { contents: 'export * from "./src/structure/model"; export * from "./src/structure/buoyancy";', resolveDir: "." },
  bundle: true, format: "esm", write: false,
});
const s = await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64"));
const near = (x, y, tol = 1e-6) => assert.ok(Math.abs(x - y) < tol, `${x} is not ${y}`);

/** A box barge from y0 to y1, cut into cells along x. */
const box = ({ long, wide, y0, y1, cells = 1, gravityY = 0, fill = 1 }) => ({
  id: "box", name: "Box", frame: "", sources: [], assumptions: [], openings: [], corners: [],
  floating: { gravityY, water: 64 },
  compartments: Array.from({ length: cells }, (_, i) => ({
    id: String(i), name: `Cell ${i}`, fill,
    solids: [s.between([i, i + 1].map(n => n * long / cells), [0, wide], () => y0, () => y1)],
  })),
});

// Volume and center under level and sloping water.
const solid = s.between([0, 10], [0, 4], () => -3, () => 2);
const [v, mx, my, mz] = s.below(solid, s.LEVEL);
near(v, 120); near(mx / v, 5); near(my / v, -1.5); near(mz / v, 2);
const tilted = s.below(solid, { a: -1, b: .2, c: 0 });
near(tilted[0], 120); near(tilted[1] / tilted[0], 5 + .2 * 100 / 12 / 3);
near(s.below(solid, { a: 9, b: 0, c: 0 })[0], 200);
near(s.below(solid, { a: -9, b: 0, c: 0 })[0], 0);

// Weight is the weight of the water pushed aside.
const three = s.floater(box({ long: 60, wide: 20, y0: -3, y1: 5, cells: 3 }));
near(three.tons, 60 * 20 * 3 * 64 / 2000);
assert.deepEqual(three.settle(new Set()).main, { a: 0, b: 0, c: 0 });
// Middle cell open: the other two carry everything, so the draft grows from 3 ft to 4.5 ft, level.
const middle = three.settle(new Set(["1"])).main;
near(middle.a, 1.5, 1e-5); near(middle.b, 0, 1e-6); near(middle.c, 0, 1e-6);
// End cell open: it trims toward that end, by the same amount from either end.
const four = s.floater(box({ long: 80, wide: 20, y0: -2, y1: 6, cells: 8 }));
const [shore, sea] = ["0", "7"].map(id => four.settle(new Set([id])).main);
assert.ok(shore.b < 0 && sea.b > 0);
near(shore.b, -sea.b, 1e-6); near(s.waterAt(shore, 0, 0), s.waterAt(sea, 80, 0), 1e-4);
// Worked by hand: 70 ft of hull carries 160 ft2 of side area. Draft over it is 160/70 at its
// middle (x = 45), and the lean puts its center of lift back under the weight at x = 40,
// allowing for the height of the center of lift.
{
  const T = 160 / 70, I = 70 ** 3 / 12 / 160;
  const lift = t => -2 + T / 2 + t * t * I / 2;
  let t = 0;
  for (let i = 0; i < 50; i++) t = 5 / (I + lift(t));
  near(-shore.b, t, 1e-5); near(s.waterAt(shore, 45, 0), T - 2, 1e-4);
}
// More open than the freeboard can carry: it sinks.
assert.equal(three.settle(new Set(["0", "1", "2"])), null);
assert.equal(three.settle(new Set(["0", "1"])), null);
// Top-heavy: 6 ft wide with a high center of gravity rolls over. Wide enough, it stands up.
assert.equal(s.floater(box({ long: 40, wide: 6, y0: -4, y1: 6, gravityY: 3 })).settle(new Set()), null);
assert.ok(s.floater(box({ long: 40, wide: 24, y0: -4, y1: 6, gravityY: 3 })).settle(new Set()));
// A structure that stands on the ground has no floating basis.
assert.throws(() => s.floater({ ...box({ long: 1, wide: 1, y0: 0, y1: 1 }), floating: undefined }), /does not float/);
// Two boxes side by side, chained along the facing edges.
{
  const far = { ...box({ long: 40, wide: 20, y0: -3, y1: 5 }), id: "far", name: "Far" };
  far.compartments = [{ id: "far", name: "Far", fill: 1, solids: [s.between([0, 40], [-20, 0], () => -3, () => 5)] }];
  const near2 = box({ long: 40, wide: 40, y0: -3, y1: 9, cells: 4 });
  near2.compartments.forEach(c => { c.fill = .05; });
  const chained = drop => s.floater(near2, { structure: far, chains: [5, 35].map(x => ({ main: [x, 0, 0], side: [x, 0, 0], drop })) });
  assert.deepEqual(chained(0).settle(new Set()).chains, [0, 0]);
  const lone = s.floater(near2).settle(new Set(["1", "2"])).main;
  const edge = [5, 0, 0], sunk = -s.aboveWater(lone, edge);
  // Slack: longer than the edge sinks, so neither box feels the other.
  const slack = chained(sunk + .01).settle(new Set(["1", "2"]));
  assert.deepEqual(slack.chains, [0, 0]);
  near(s.aboveWater(slack.main, edge), -sunk, 1e-6); near(s.aboveWater(slack.side, edge), 0, 1e-6);
  // Taut: the two share the load evenly, and the lone box's edge sinks by four times load over area.
  const wet = chained(0).settle(new Set(["1", "2"]));
  const load = wet.chains[0] + wet.chains[1];
  assert.ok(load > 0); near(wet.chains[0], wet.chains[1], 1e-4); near(wet.main.b, 0, 1e-6);
  near(-s.aboveWater(wet.side, edge), 4 * load / (40 * 20 * .032), .02);
  near(s.aboveWater(wet.side, [20, 0, -20]), 2 * load / (40 * 20 * .032), .02);
  // The gap at each chain is its drop plus the small stretch.
  near(s.aboveWater(wet.side, edge) - s.aboveWater(wet.main, edge), wet.chains[0] / 100, 1e-6);
  assert.ok(-s.aboveWater(wet.main, edge) < sunk);
}
console.log("Structure and buoyancy checks passed");
