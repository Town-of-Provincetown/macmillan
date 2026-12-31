// Run with node scripts/verify_focus.mjs. No browser or network required.
import assert from "node:assert/strict";
import fs from "node:fs";
import { build } from "esbuild";

const load = async file => {
  const { outputFiles } = await build({ entryPoints: [file], bundle: true, format: "esm", write: false });
  return import("data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64"));
};
const b = await load("src/focus/bargeShape.ts");
const f = await load("src/focus/bargeFloat.ts");
const e = await load("src/structure/buoyancy.ts");
const near = (x, y, tol = 1e-6) => assert.ok(Math.abs(x - y) < tol, `${x} is not ${y}`);

// Dimensions written on sheet 35.
assert.equal(b.containers.length, 6);
near(b.deckY(0), 4); near(b.deckY(45), 4); near(b.deckY(57), 5); near(b.deckY(87), 5);
near((b.deckY(57) - b.deckY(45)) / 12, 1 / 12);
const x = id => b.piles.find(p => p.id === id).x;
near(x("SB5") - x("SB4"), 14.5);
for (const [p, q] of [["SB5", "SB6"], ["SB6", "SB7"], ["SB7", "SB8"]]) near(x(q) - x(p), 13);
near(87 - x("SB8"), 6);

// The six containers tile the 87 x 30 barge, and each has its own hatch.
near(b.containers.reduce((n, c) => n + (c.x1 - c.x0) * (c.z1 - c.z0), 0), 87 * 30);
for (const c of b.containers) {
  assert.ok(c.hatch[0] > c.x0 && c.hatch[0] < c.x1 && c.hatch[1] > c.z0 && c.hatch[1] < c.z1);
  // A mark returns to the same spot from its two measurements, on every plate.
  for (const { id } of b.facesOf(c)) for (const s of [.1, .5, .9]) for (const t of [.1, .5, .9]) {
    const [axA, axB] = b.axesOf(id);
    const from = (axis, k) => axis === "shore" ? c.x0 + k * (c.x1 - c.x0) : axis === "pier" ? c.z0 + k * (c.z1 - c.z0) : k * 6.5;
    const p = b.pointOnFace(c, id, from(axA, s), from(axB, t));
    const m = b.measure(p);
    const q = b.pointOnFace(c, id, m[axA], m[axB]);
    p.forEach((v, i) => near(v, q[i]));
    assert.ok(p[0] >= c.x0 && p[0] <= c.x1 && p[2] >= c.z0 && p[2] <= c.z1);
  }
}
// The middle container is a plain box with one rounded edge.
// Deck rises 1 ft between x = 45 and 57, then stays up to x = 58.
const middle = (29 * 8 + 12 / 2 + 1) * 15 - (1 - Math.PI / 4) * 2 ** 2 * 29;
near(b.grossVolume(b.container(2)), middle, 5);

// Links: a round trip works, and bad input is dropped.
const marks = [{ c: 4, f: "bottom", a: 11.5, b: 25.3, n: 'Hole <b> "é"' }];
assert.deepEqual(b.decodeMarks(b.encodeMarks(marks)), marks);
for (const bad of ["", "%%%", btoa("{}"), btoa('[{"c":9,"f":"deck","a":1,"b":1}]'),
  btoa('[{"c":1,"f":"bulkX0","a":1,"b":1}]'), btoa('[{"c":1,"f":"deck","a":null,"b":1}]')]) {
  assert.deepEqual(b.decodeMarks(bad), []);
}
// The same in a WoodBlock address, which holds letters, digits and hyphens only.
const w = await load("src/focus/bargeAddress.ts");
const wide = [...marks, { c: 1, f: "deck", a: 1, b: 2, n: "~~??>>ÿÿ-_-1-0" }];
for (const s of [{ flooded: new Set([4, 1]), joined: false, marks: wide }, { flooded: new Set(), joined: true, marks: [] },
  { flooded: new Set([2]), joined: true, marks }]) {
  const path = w.bargeAddress(s);
  assert.match(path, /^ferry-barge(\/[a-z0-9-]+){1,2}$/i);
  const back = w.readBargeAddress(path.slice("ferry-barge/".length));
  assert.deepEqual([[...back.flooded].sort(), back.joined, back.marks], [[...s.flooded].sort(), s.joined, s.marks]);
}
assert.equal(w.bargeAddress({ flooded: new Set(), joined: true, marks: Array(30).fill({ ...marks[0], n: "x".repeat(200) }) }), null);
for (const bad of ["", "wet", "wet7", "wet1-x", "dry/a/b"]) assert.equal(w.readBargeAddress(bad), null);
assert.equal(b.feetInches(12.52), `12' 6"`);
assert.equal(b.feetInches(3.999), `4' 0"`);
// Drawings live in the Data Catalog, not here.
assert.ok(!fs.existsSync("public/data/pier/drawings"));
const { bargeDrawings } = await load("src/focus/drawings.ts");
assert.match(bargeDrawings, /^https:\/\/town-of-provincetown\.github\.io\/data-catalog\/drawings\/[\w.-]+\.pdf$/);

// Floating: dry matches the drawing, and flooding lowers the flooded corner most.
const freeboards = (...wet) => {
  const p = f.floatRest(new Set(wet), false)?.main;
  return p && f.bargeStructure.corners.map(c => e.aboveWater(p, c.at));
};
assert.deepEqual(freeboards(), [4, 5, 4, 5]);
near(f.dryWeight, 315.4, .5);
const lowest = r => r.indexOf(Math.min(...r));
assert.equal(lowest(freeboards(1)), 0);
assert.equal(lowest(freeboards(3)), 1);
assert.equal(lowest(freeboards(4)), 2);
assert.equal(lowest(freeboards(6)), 3);
// Mirror images across the centerline, and no lean when a middle pair floods.
const [p1, s1, p2, s2] = freeboards(4), [q1, r1, q2, r2] = freeboards(1);
[[p1, q2], [s1, r2], [p2, q1], [s2, r1]].forEach(([u, w]) => near(u, w, .02));
const pair = f.floatRest(new Set([2, 5]), false).main;
near(pair.c, 0, 1e-4);
assert.ok(pair.a > 1);
// No balance exists with an end pair or everything open.
assert.equal(f.floatRest(new Set([1, 4]), false), null);
assert.equal(f.floatRest(new Set([1, 2, 3, 4, 5, 6]), false), null);
// The side barge hangs on slack chains when dry, and nothing carries load.
const pull = r => r.chains.reduce((t, v) => t + v, 0);
const idle = f.floatRest(new Set());
assert.deepEqual(idle.chains, [0, 0, 0, 0]);
f.sideStructure.corners.forEach(c => near(e.aboveWater(idle.side, c.at), 3, 1e-6));
// Four 3 ft chains, and the two spacer piles stand in the gap clear of every chain.
assert.equal(f.chains.length, 4);
for (const { main, side, drop } of f.chains) {
  near(main[1], b.deckY(main[0]) - .6); near(side[1], 3); assert.equal(main[2], 0); assert.equal(side[2], f.SIDE.z1);
  assert.ok(side[0] > f.SIDE.x0 && side[0] < f.SIDE.x1);
  near(Math.hypot(drop, main[0] - side[0], main[2] - side[2]), 3);
}
const spacers = b.piles.filter(p => p.spacer);
assert.equal(spacers.length, 2);
spacers.forEach(p => assert.ok(p.z - .72 > f.SIDE.z1 && p.z + .72 < 0 &&
  f.chains.every(c => [c.main, c.side].every(at => Math.abs(at[0] - p.x) > .8))));
// Far from the chains, or a small lean toward them, leaves them slack and changes nothing.
for (const id of [2, 3, 4, 5]) {
  const r = f.floatRest(new Set([id]));
  near(pull(r), 0); near(e.aboveWater(r.main, [0, 4, 0]), freeboards(id)[0], 1e-4);
}
// The shore-end pier-side container pulls them taut: the main barge rides higher, and the side barge is dragged down.
{
  const r = f.floatRest(new Set([1]));
  assert.ok(pull(r) > 3 && r.chains.every(t => t >= 0) && r.chains[3] === 0);
  assert.ok(e.aboveWater(r.main, [0, 4, 0]) > freeboards(1)[0] + .5);
  assert.ok(e.aboveWater(r.side, f.sideStructure.corners[1].at) < 2.5);
  f.chains.forEach(c => assert.ok(Math.abs(e.aboveWater(r.side, c.side) - e.aboveWater(r.main, c.main)) < c.drop + .1));
}
// One flooded container leaves every deck corner above water, except 4, where the side barge can't help.
for (const id of [1, 2, 3, 5, 6]) {
  const r = f.floatRest(new Set([id]));
  assert.ok(f.bargeStructure.corners.every(c => e.aboveWater(r.main, c.at) > .25), `container ${id}`);
}
// The spacers stand 14 ft above the deck at the water level of the scan.
near(b.SPACER_TOP - (.9 + 4.95) - b.deckY(0), 14, 1e-6);
// The opposite corner lifts the edge, so they pull the main barge down.
assert.ok(pull(f.floatRest(new Set([6]))) < -1);
// Both shore-end containers find a balance only with its help, and with that end far under water.
assert.ok(e.aboveWater(f.floatRest(new Set([1, 4])).main, [0, 4, 0]) < -3);
console.log("Ferry Barge checks passed");
