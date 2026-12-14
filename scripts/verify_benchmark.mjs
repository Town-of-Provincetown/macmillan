// Run with Node 22.18+ (built-in TypeScript stripping).
import assert from "node:assert/strict";
import { startBenchmark } from "../src/core/benchmark.ts";

// Advance exactly one display frame at a time, including nested paint callbacks.
let now = 0;
const pending = [];
function tick(ms) {
  now += ms;
  for (const callback of pending.splice(0)) callback(now);
}

const canvas = Object.assign(new EventTarget(), {
  getBoundingClientRect: () => ({left: 0, top: 0, width: 1366, height: 768}),
});
const slider = Object.assign(new EventTarget(), {id: "tide-slider"});
let hit = null;
let globeActive = false;
const globeMarks = [];
Object.assign(globalThis, {
  performance: {now: () => now, getEntriesByType: () => [], getEntriesByName: name => name === "pier:firstMap" ? globeMarks : []},
  location: {search: ""},
  window: {},
  innerWidth: 1366, innerHeight: 768, devicePixelRatio: 1,
  document: {
    body: {classList: {contains: name => name === "world-globe-ui" && globeActive}},
    elementFromPoint: () => hit,
    addEventListener: slider.addEventListener.bind(slider),
  },
  WheelEvent: class extends Event {
    constructor(type, init) {
      super(type, init);
      this.deltaY = init.deltaY;
    }
  },
  requestAnimationFrame: callback => pending.push(callback),
});
const renderer = {
  domElement: canvas, getPixelRatio: () => 1,
  info: {render: {calls: 10, triangles: 300}, memory: {textures: 4}},
};
const controls = {radius: 1000, tRadius: 1000};
const start = () => startBenchmark(renderer, "test GPU", false, controls);
for (const search of ["", "?benchmark=0", "?benchmark=true"]) {
  location.search = search;
  assert.equal(start(), undefined);
  assert.equal(window.__PIER_BENCH__, undefined);
}

location.search = "?benchmark=1";
const monitor = start();
const bench = window.__PIER_BENCH__;
const report = () => bench.report();
tick(100);
monitor.frame();
assert.equal(report().marks.firstMap, 100);
assert.equal(report().marks.controllablePier, undefined, "first render alone cannot confirm input");
assert.equal(bench.probe(), false, "an overlay blocks the local canvas");
hit = canvas;
assert.equal(bench.probe(), false, "wheel handler not installed yet");
tick(50);
monitor.frame();
assert.equal(report().marks.controllablePier, undefined);
canvas.addEventListener("wheel", event => {
  controls.tRadius += Math.sign(event.deltaY) * 10;
});
assert.equal(bench.probe(), false);
assert.notEqual(controls.tRadius, controls.radius, "probe must reach the wheel handler");
assert.equal(report().marks.cameraInput, 150);
tick(16);
monitor.frame();
assert.equal(report().marks.controllablePier, undefined, "target change alone is insufficient");
controls.radius = controls.tRadius;
tick(16);
monitor.frame();
assert.equal(bench.probe(), true);
assert.equal(report().marks.controllablePier, 182);
tick(30);
monitor.ready();
monitor.frame();
assert.equal(report().marks.firstMap, 100);
assert.equal(report().marks.controllablePier, 182);
assert.equal(report().marks.optionalReady, 212);

const release = () => slider.dispatchEvent(new Event("change"));
monitor.scorecard(); // Initialization is not a user interaction.
assert.equal(report().scorecardPass, false);
const sync = monitor.tideInput();
tick(500);
monitor.scorecard();
sync(); // A synchronous update can precede release.
tick(25);
release();
tick(16);
assert.deepEqual(report().scorecardMs, [], "wait for a paint opportunity");
tick(16);
assert.deepEqual(report().scorecardMs, [32], "exclude time spent dragging");

const abandoned = monitor.tideInput();
const delayed = monitor.tideInput();
release();
abandoned(); // An older asynchronous response arrived out of order.
monitor.scorecard(); // Partial updates do not signal settlement.
tick(80);
tick(88);
assert.deepEqual(report().scorecardMs, [32], "wait for the final scorecard");
delayed();
tick(16);
tick(16);
assert.deepEqual(report().scorecardMs, [32, 200]);
assert.equal(report().scorecardPass, true, "200 ms is within budget");

const stale = monitor.tideInput();
release();
stale();
tick(16);
const latest = monitor.tideInput(); // Supersede the in-flight paint.
release();
stale();
tick(80);
tick(89);
assert.deepEqual(report().scorecardMs, [32, 200]);
latest();
tick(16);
tick(16);
latest();
tick(16);
tick(16);
assert.deepEqual(report().scorecardMs, [32, 200, 201], "sample each settled release once");
assert.equal(bench.scorecardCount(), 3);
assert.equal(report().scorecardPass, false);
assert.equal(report().route.peakHeapBytes, null);
bench.begin("cutaway");
performance.memory = {usedJSHeapSize: 8192};
tick(30);
monitor.frame();
performance.memory.usedJSHeapSize = 4096;
tick(30);
monitor.frame();
assert.equal(report().route.heap, 4096);
assert.equal(report().legs.cutaway.peakHeapBytes, 8192);
// The globe may render long before the local scene can receive input.
globeMarks.push({startTime: now});
globeActive = true;
const globe = start();
tick(100);
globe.frame();
assert.equal(window.__PIER_BENCH__.probe(), false);
assert.equal(window.__PIER_BENCH__.report().marks.firstLocalFrame, undefined);
globeActive = false;
tick(100);
globe.frame();
const {marks} = window.__PIER_BENCH__.report();
assert.equal(marks.firstMap, now - 200);
assert.equal(marks.firstLocalFrame, now);
assert.equal(marks.controllablePier, undefined);
console.log("Benchmark opt-in, delayed camera response and settled slider timing passed.");
