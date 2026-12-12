// Check the authored route and public controls without a graphics context.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {chapters} from "../src/ui/chapters.ts";

assert.equal(chapters.length,5);
assert.equal(chapters.reduce((t,c)=>t+c.duration,0),45);
const html = readFileSync(new URL("../index.html",import.meta.url),"utf8");
const landmarks = JSON.parse(readFileSync(new URL("../public/data/buildings/landmarks.json",import.meta.url),"utf8")).landmarks;
for (const [i,name] of [[0,"Long Point Light"],[4,"Pilgrim Monument"]]) {
  const {townXYZ:[x,,z]} = landmarks.find(l=>l.name===name);
  assert(Math.hypot(x-chapters[i].aim[0],z-chapters[i].aim[2])<1);
}
for (const c of chapters) {
  assert(c.eye[1]>c.aim[1]);
  assert(c.duration>0 && c.caption.length>0);
  for (const id of c.layers) assert(html.includes('data-layer="'+id+'"'),id);
}
for (const id of ["town-search-input","btn-quick-jump","btn-views","btn-dock-views",
  "btn-measure","btn-export-roi","input-infra-geojson","routing-lifelines","tide-slider",
  "start-tour","tour-chapter","tour-copy","tour-play","tour-skip","tour-replay","tour-exit"]) {
  assert(html.includes('id="'+id+'"'),id);
}
assert.equal(new Set(html.match(/data-cam="[^"]+"/g)).size,14);
console.log("Ferry chapters, endpoint coordinates and control coverage passed.");
