// Check public controls without a graphics context.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const html = readFileSync(new URL("../index.html",import.meta.url),"utf8");
for (const id of ["town-search-input","btn-views","btn-fullscreen","btn-pan",
  "btn-measure","tide-slider"]) {
  assert(html.includes('id="'+id+'"'),id);
}
assert.equal(new Set(html.match(/data-cam="[^"]+"/g)).size,4);
assert(!html.includes("tour"));
// The simulated alarms, the relay form and other removed parts must not come back by a merge.
for (const gone of ["relay-url-input","fault-sim-grid","btn-export-roi","routing-lifelines",
  "board-dock","btn-present","share-view","data-tab-btn","tod-presets","chk-town-xray","btn-world",'data-layer="canopy"']) assert(!html.includes(gone),gone);
console.log("Workspace controls passed.");
