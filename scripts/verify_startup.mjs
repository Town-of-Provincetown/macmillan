// Exercise early input and independent retries before the app or WebGL exists.
import assert from "node:assert/strict";
import { startup } from "../src/ui/startup.ts";

class NodeStub extends EventTarget {
  children = [];
  dataset = {};
  style = {};
  classList = {contains: () => false, toggle() {}};
  setAttribute(name, value) { this[name] = value; }
  cloneNode() { return new NodeStub(); }
  removeAttribute(name) { delete this[name]; }
  append(...nodes) {
    for (const node of nodes) {
      this.children.push(node);
      if (typeof node !== "string") node.parent = this;
    }
  }
  remove() { this.parent.children = this.parent.children.filter(n => n !== this); }
  contains(node) { return this.children.includes(node); }
}
const slider = new NodeStub();
const body = new NodeStub();
const listeners = new Map();
Object.assign(globalThis, {
  KeyboardEvent: class extends Event {},
  location: {search: "?mode=desktop&benchmark=1"},
  localStorage: {getItem: () => null},
  document: {
    body,
    createElement: () => new NodeStub(),
    getElementById: id => id === "tide-slider" ? slider : null,
    addEventListener(type, fn, {signal}) {
      listeners.set(type, fn);
      signal.addEventListener("abort", () => listeners.delete(type));
    },
  },
});
const seen = [];
const scene = {renderer: {domElement: {}}, setCameraPreset: name => seen.push(name)};
const click = (dataset, workspace = false) => {
  const target = {dataset, closest: () => target, matches: selector => workspace && selector.includes(".topbar")};
  listeners.get("click")({target});
  return target;
};
const tick = () => new Promise(resolve => setImmediate(resolve));

const idle = startup();
let requested = false;
const waiting = idle.wait(scene).then(() => requested = true);
await tick();
assert.equal(requested, false, "layout and instrumentation alone cannot request analysis");
assert.equal(body.children[0].children[1].id, "load-town");
idle.request();
await waiting;
idle.finish();

const progress = startup();
click({cam:"marina"});
click({cam:"thead"});
await progress.wait(scene);
assert.deepEqual(seen, ["thead"]);
const camera = click({cam:"waterfront"});
const workspace = click({workspace:"simulate"}, true);
slider.value = "14";
slider.dispatchEvent(new Event("input"));
click({tideMlw:"17.00"});
slider.value = "12.5";
slider.dispatchEvent(new Event("input"));
assert.deepEqual(seen, ["thead", "waterfront"]);
assert.deepEqual(progress.finish(), {camera, queuedButton:workspace, tide:7.55});
assert.equal(listeners.size, 0);

location.search = "?asset=example";
const linked = startup();
await linked.wait(scene);
click({cam:"overview"});
listeners.get("wheel")({target:scene.renderer.domElement});
assert.equal(linked.finish().camera, undefined, "manual controls override a queued view");

const loading = startup();
const [tray] = body.children;
const [status] = tray.children;
loading.setSuppressed(true);
assert.equal(tray.hidden, true);
let attempts = 0;
const flood = loading.load("Flood", async () => {
  if (++attempts === 1) throw new Error("intentional test outage");
  return 42;
});
const roads = Promise.withResolvers();
const other = loading.load("Roads", () => roads.promise);
await tick();
assert.equal(tray.hidden, false, "a blocked handoff must still offer retry");
assert.match(status.textContent, /Loading Roads.*Unavailable: Flood/);
const retry = tray.children.find(node => node.dataset.layerName === "Flood");
retry.onclick();
assert.equal(await flood, 42);
assert.equal(attempts, 2);
assert.match(status.textContent, /^Loading Roads…$/);
assert.equal(tray.hidden, true);
roads.resolve("loaded");
assert.equal(await other, "loaded");
loading.finish();
assert.equal(body.children.length, 0);
console.log("Startup demand, latest camera and tide, manual override and per-layer retry passed.");
