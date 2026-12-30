// The SWAN results: the files are whole, the runs come back unchanged and the values between them are sound.
import assert from "node:assert/strict";
import { gunzipSync } from "node:zlib";
import { readFileSync } from "node:fs";
import { createWaveTable } from "../src/sim/waveTables.ts";

const dir = new URL("../public/data/marine/", import.meta.url);
const info = JSON.parse(readFileSync(new URL("swan.json", dir), "utf8"));
const table = createWaveTable(info, gunzipSync(readFileSync(new URL("swan.bin.gz", dir))));
const places = Object.keys(info.places);
assert.equal(places.length, 8);
const runs = info.levelsFt.length * info.knots.length * info.windsDeg.length;
for (const place of places) {
  assert.equal(info.places[place].length, runs);
  info.levelsFt.forEach((level, l) => info.knots.forEach((kt, k) => info.windsDeg.forEach((deg, d) => {
    const [h, t] = info.places[place][(l * info.knots.length + k) * info.windsDeg.length + d];
    const got = table.at(place, level, deg, kt);
    assert.ok(Math.abs(got.heightFt - h) < 1e-6 && (h === 0 || Math.abs(got.periodSec - t) < 1e-6), `${place} ${level} ${deg} ${kt}`);
  })));
  // No wind, no waves. A full turn changes nothing. Outside the runs the nearest run counts.
  assert.equal(table.at(place, 4.35, 200, 0).heightFt, 0);
  assert.equal(table.at(place, 4.35, 360, 30).heightFt, table.at(place, 4.35, 0, 30).heightFt);
  assert.equal(table.at(place, 99, 180, 200).heightFt, table.at(place, 9.5, 180, 60).heightFt);
  // Stronger wind makes higher waves.
  for (const deg of info.windsDeg)
    assert.ok(table.at(place, 4.35, deg, 45).heightFt >= table.at(place, 4.35, deg, 20).heightFt, `${place} ${deg}`);
}
// The map agrees with the readings at the T-Head, and dry cells stay dry.
const n = info.nx * 2;
const height = new Float32Array(n * n);
const period = new Float32Array(n * n);
const wet = new Uint8Array(n * n).fill(1);
wet[0] = 0;
table.fill(4.35, 180, 30, wet, n, height, period);
assert.equal(height[0], 0);
assert.ok(Math.max(...height) < 10 && Math.max(...height) > 3);
console.log("PASS: SWAN results");
