// Check public controls without a graphics context.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const html = readFileSync(new URL("../index.html",import.meta.url),"utf8");
for (const id of ["town-search-input","btn-quick-jump","btn-views","btn-dock-views",
  "btn-measure","btn-export-roi","input-infra-geojson","routing-lifelines","tide-slider",
  "btn-world"]) {
  assert(html.includes('id="'+id+'"'),id);
}
assert.equal(new Set(html.match(/data-cam="[^"]+"/g)).size,14);
assert(!html.includes("tour"));
console.log("Workspace controls passed.");
