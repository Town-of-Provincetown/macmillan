// Run with node scripts/verify_section.mjs. No browser or network required.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { build } from 'esbuild';
import { Plane, Vector3, Group, Mesh, BoxGeometry, MeshBasicMaterial, FrontSide, DoubleSide, Raycaster } from 'three';

const { outputFiles } = await build({
  stdin: {
    contents: 'export * from "./src/pier/profileGeometry"; export * from "./src/core/coords"; export * from "./src/pier/sectionPlane";',
    resolveDir: process.cwd(),
  },
  bundle: true, format: "esm", write: false,
});
const api = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString("base64"));
const fixture = JSON.parse(fs.readFileSync('public/data/pier/macmillan_pier.json', 'utf8'));
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6);
for (const b of [...fixture.bents, ...fixture.tBents]) {
  const f = api.bentFrame(fixture, b.num);
  if (b.s !== undefined) {
    close(api.approxStation(f.x, f.z, fixture.meta.curve), b.s);
    close(api.convertElevation(f.deck, "MLW"), b.deckEl);
    close(api.convertElevation(f.cap, "MLW"), b.capBot);
  } else {
    close(f.x, b.x);
    close(f.z, (b.zStart + b.zEnd)/2);
    close(api.convertElevation(f.deck, "MLW"), 16.75);
  }
  for (const datum of ["MLW", "NAVD88", "MLLW"]) {
    close(api.toNavd88(api.convertElevation(f.deck, datum), datum), f.deck);
  }
  const bed = api.bedAt(fixture, f.x, f.z);
  assert.ok(Number.isFinite(bed.bed));
  const t = Math.max(bed.bed, 0);
  const low = api.readings(f.deck, f.underside, bed.bed, t);
  const high = api.readings(f.deck, f.underside, bed.bed, t + 1);
  close(low.freeboard - high.freeboard, 1);
  close(low.clearance - high.clearance, 1);
  close(high.depth - low.depth, 1);
}
assert.equal(api.bedAt(fixture, 1900, -10000).bed, null);
assert.equal(api.bedAt({...fixture, ccsBathy:null, bathymetry:{...fixture.bathymetry,values:[]}}, 0, 0).bed, null);
assert.equal(api.readings(1, 0, 5, 1).depth, 0);
assert.equal(api.readings(1, 0, null, 2).depth, null);
assert.equal(api.readings(1, 0, 0, 2).freeboard, -1);
const plane = new Plane(new Vector3(0,0,1), -1);
api.setSectionPlane(plane);
assert.equal(api.sectionClips(new Vector3(0,0,0)), true);
assert.equal(api.sectionClips(new Vector3(0,0,1)), false);
api.setSectionPlane(null);
assert.equal(api.sectionClips(new Vector3(0,0,0)), false);
// The cut intersects the ice building at the named T-head stop, never
// at the approach. Longitudinal and transverse extents differ.
const t = api.bentFrame(fixture, 65);
const [crossing] = api.proposalFootprints(fixture, t, false, 50);
assert.match(crossing.label, /Ice/);
close(crossing.end - crossing.start, 20);
const [along] = api.proposalFootprints(fixture, t, true, 50);
close(along.end - along.start, 50);
assert.deepEqual(api.proposalFootprints(fixture, api.bentFrame(fixture, 14), false, 50), []);

// Front wall removed, retained wall still selectable. Shared materials
// recover the original sidedness on exit, including repeated toggles.
const group = new Group();
const cap = new Mesh(new BoxGeometry(1,1,1), new MeshBasicMaterial());
group.add(cap, cap.clone());
const ray = new Raycaster(new Vector3(0,0,2), new Vector3(0,0,-1));
const retained = () => ray.intersectObject(cap).filter(hit => !api.sectionClips(hit.point));
for (let i=0; i<10; i++) {
  api.setSectionPlane(new Plane(new Vector3(0,0,-1), 0));
  assert.equal(retained().length, 0);
  const restore = api.revealSupportInteriors(group);
  assert.equal(cap.material.side, DoubleSide);
  close(retained()[0].point.z, -.5);
  restore();
  api.setSectionPlane(null);
  assert.equal(cap.material.side, FrontSide);
  close(retained()[0].point.z, .5);
}
console.log("Section geometry, datums, coverage, clipping and tide checks passed for 70 supports.");
