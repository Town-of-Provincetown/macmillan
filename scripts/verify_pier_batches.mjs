// Fixed pieces may share a draw only within one rigid coordinate frame.
import assert from "node:assert/strict";
import * as T from "three";
import { installPierDetail } from "../src/pier/detail.ts";

const camera = new T.PerspectiveCamera(45, 16 / 9, 1, 20000);
const raycaster = new T.Raycaster();
const renderer = {clippingPlanes: []};
let draw;
const ctx = {
  camera, raycaster, renderer,
  layers: {isVisible: () => false},
  beforeDraw: fn => { draw = fn; },
};
const deck = new T.Group(), supports = new T.Group();
const pivot = new T.Group(), sheetGroup = new T.Group();
const material = new T.MeshStandardMaterial();
const box = new T.BoxGeometry(1, 1, 1);
function pieces(group) {
  return Array.from({length: 8}, (_, i) => {
    const piece = new T.Mesh(box, material);
    piece.position.set(1, 2, 3 * i);
    piece.castShadow = piece.receiveShadow = true;
    group.add(piece);
    return piece;
  });
}
const rails = pieces(pivot);
const stripes = pieces(sheetGroup);
const moving = new T.Mesh(box, material);
sheetGroup.add(moving); // Same parent and material, but moves independently.
const pileGeo = new T.CylinderGeometry(0.5, 0.5, 20, 10);
const piles = new T.InstancedMesh(pileGeo, material, 512);
piles.castShadow = piles.receiveShadow = true;
const matrix = new T.Matrix4();
for (let i = 0; i < piles.count; i++) {
  piles.setMatrixAt(i, matrix.makeTranslation(0, 0, i * 2.5));
}
supports.add(piles);
const original = piles.instanceMatrix.array.slice();
const fixed = new T.Group();
const fixedMeshes = pieces(fixed);
installPierDetail(ctx, deck, supports, {
  furnitureMeshes: [...rails, ...stripes], rigidGroups: [fixed],
  progressiveEnabled: () => true,
});
const proxies = group => group.children.filter(m => m.layers.isEnabled(2));
const active = mesh => mesh.visible && camera.layers.test(mesh.layers);
camera.position.set(0, 100, 120);
camera.lookAt(0, 0, 120);
camera.updateMatrixWorld();
draw();

for (const group of [pivot, sheetGroup, fixed]) {
  assert.equal(proxies(group).length, 1);
  const [batch] = proxies(group);
  assert(active(batch) && batch.castShadow && batch.receiveShadow);
  assert(!raycaster.layers.test(batch.layers));
  assert.equal(batch.geometry.index.count, 8 * box.index.count);
}
assert(active(moving));
pivot.position.set(12, 3, 20);
pivot.rotation.x = 0.37;
pivot.updateMatrixWorld();
const railVertex = new T.Vector3().fromBufferAttribute(box.attributes.position, 0);
const batchVertex = new T.Vector3().fromBufferAttribute(proxies(pivot)[0].geometry.attributes.position, 0);
assert(rails[0].localToWorld(railVertex).distanceTo(proxies(pivot)[0].localToWorld(batchVertex)) < 1e-6);
fixedMeshes[1].material = new T.MeshStandardMaterial({color: 0xef4444});
draw();
assert(fixedMeshes.every(active), "condition colors must reach original pieces");
assert(!active(proxies(fixed)[0]), "a replaced material must not draw twice");

const chunks = proxies(supports);
assert.equal(chunks.length, 4);
assert(chunks.every(m => active(m) && m.castShadow && m.receiveShadow));
assert(!active(piles) && raycaster.layers.test(piles.layers));
assert.deepEqual(chunks.flatMap(m => Array.from(m.instanceMatrix.array)), Array.from(original));
const frustum = new T.Frustum().setFromProjectionMatrix(
  new T.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
);
assert(frustum.intersectsObject(piles));
const visible = chunks.filter(m => frustum.intersectsObject(m));
assert(visible.length > 0 && visible.length < chunks.length);
camera.position.set(100, 5010, 750);
draw();
assert(!chunks.some(active) && !active(proxies(pivot)[0]));
assert(active(moving));
renderer.clippingPlanes.push(new T.Plane());
draw();
assert(chunks.every(active) && active(proxies(pivot)[0]));
assert.deepEqual(piles.instanceMatrix.array, original);
console.log("Pier batches preserve pivot motion, conditions, shadows, original IDs and cutaways.");
