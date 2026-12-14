// Run from the repository root using Node 22.18+.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as T from "three";
import { pierPresetToTown } from "../src/core/coords.ts";
import { cullCanopy } from "../src/town/cullCanopy.ts";

function makeMesh(points, casts) {
  const mesh = new T.InstancedMesh(new T.SphereGeometry(1), new T.MeshBasicMaterial(), points.length);
  mesh.castShadow = casts;
  mesh.geometry.computeBoundingSphere();
  points.forEach(([x, y, z, r], i) => {
    mesh.setMatrixAt(i, new T.Matrix4().makeScale(r, r, r).setPosition(x, y, z));
    mesh.setColorAt(i, new T.Color(i + 1));
  });
  return mesh;
}

const sunLight = {position: new T.Vector3(-100, 0, 0), targetPosition: new T.Vector3()};
const ctx = {
  camera: new T.OrthographicCamera(-10, 10, 10, -10, 1, 100),
  sunLight, layers: {isVisible: () => true}, beforeDraw(fn) {this.draw = fn;},
};
// The caster 60 ft outside the left edge may project into view even at low sun.
// The one beyond the 75 ft margin and those on the opposite side cannot.
const points = [[-70,0,-50,1], [0,0,-50,1], [70,0,-50,1], [-150,0,-50,1]];
const trunks = makeMesh(points, false);
const crowns = makeMesh(points, true);
cullCanopy(ctx, [trunks, crowns]);
const ids = (mesh, source = points) => Array.from({length:mesh.count}, (_,i) => {
  const color = new T.Color();
  mesh.getColorAt(i, color);
  const id = color.getHex() - 1;
  const matrix = new T.Matrix4();
  mesh.getMatrixAt(i, matrix);
  assert.equal(matrix.elements[12], source[id][0], "colors follow packed transforms");
  return id;
}).sort((a,b) => a-b);
ctx.draw(0);
assert.deepEqual(ids(trunks), [1]);
assert.deepEqual(ids(crowns), [0,1]);
const version = crowns.instanceMatrix.version;
ctx.camera.position.x = 0.1;
ctx.camera.updateMatrixWorld();
ctx.draw(0);
assert.equal(crowns.instanceMatrix.version, version, "same visible instances need no upload");
sunLight.position.x = 100;
ctx.draw(0);
assert.deepEqual(ids(crowns), [1,2], "sun direction refreshes a stationary camera");
ctx.draw(2);
assert.deepEqual(ids(crowns), [1], "disabled shadows need no offscreen casters");
ctx.draw(0);
assert.deepEqual(ids(crowns), [1,2]);

// Compare a linear reference against spatially filtered compaction on the
// actual tree positions using the same crown estimates as verify_performance.
const data = readFileSync(new URL("../public/data/canopy/trees.bin", import.meta.url));
const trees = Array.from({length:data.length/10}, (_,i) => {
  const [x,y,z,h] = [0,2,4,6].map(offset => data.readInt16LE(i*10+offset));
  return [x,y+h/2,z,0.6*h];
});
const mesh = makeMesh(trees, false);
const spheres = trees.map((_,i) => {
  const matrix = new T.Matrix4();
  mesh.getMatrixAt(i, matrix);
  return mesh.geometry.boundingSphere.clone().applyMatrix4(matrix);
});
const camera = ctx.camera = new T.PerspectiveCamera(46,1366/768,2,115000);
cullCanopy(ctx, [mesh]);
for (const [name,preset] of Object.entries({
  Overview: pierPresetToTown({target:[140,12,790],radius:1120,theta:-.78,phi:1.02}),
  THead: pierPresetToTown({target:[130,18,1245],radius:360,theta:-.45,phi:1.05}),
  Marina: pierPresetToTown({target:[260,12,710],radius:460,theta:.72,phi:1.02}),
  Waterfront: {target:[-250,15,700],radius:4800,theta:.36,phi:1.06},
  WholeTown: {target:[-3500,30,1200],radius:19500,theta:.24,phi:1.04},
})) {
  const target = new T.Vector3(...preset.target);
  for (const offset of [0,0.35,-0.35,0]) {
    camera.position.setFromSphericalCoords(preset.radius,preset.phi,preset.theta + offset).add(target);
    camera.lookAt(target);
    camera.updateMatrixWorld();
    ctx.draw(0);
    const frustum = new T.Frustum().setFromProjectionMatrix(
      camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse));
    const expected = spheres.flatMap((s,i) => frustum.intersectsSphere(s) ? [i] : []);
    assert.deepEqual(ids(mesh, trees), expected, name);
    const padded = spheres.filter(s => {
      const old = s.clone();
      old.radius += 75;
      return frustum.intersectsSphere(old);
    }).length;
    assert(mesh.count <= padded);
    if (!offset && name === "Overview") assert(mesh.count < padded);
  }
  console.log(name, mesh.count, "visible crown estimates before distance cutoff");
}
console.log("Canopy cell rejection, compaction, camera movement and directional shadows passed.");
