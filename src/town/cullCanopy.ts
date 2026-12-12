import * as THREE from "three";
import type { SceneContext } from "../core/scene";

// Keep three draws regardless of tree density. Independent copies let the visible
// prefixes shrink and grow without losing any of the original transforms or colors.
export function cullCanopy(ctx: SceneContext, meshes: THREE.InstancedMesh[]) {
  const frustum = new THREE.Frustum();
  const view = new THREE.Matrix4();
  const previous = new THREE.Matrix4();
  const batches = meshes.filter(m => m.count).map(mesh => {
    const matrices = mesh.instanceMatrix.array.slice();
    const colors = mesh.instanceColor!.array.slice();
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
    mesh.geometry.computeBoundingSphere();
    const transform = new THREE.Matrix4();
    const spheres = Array.from({length:mesh.count}, (_,i) => {
      mesh.getMatrixAt(i, transform);
      const sphere = mesh.geometry.boundingSphere!.clone().applyMatrix4(transform);
      // Include crowns which can cast shadows into the view.
      sphere.radius += 75;
      return sphere;
    });
    return {mesh, matrices, colors, spheres, cast: mesh.castShadow};
  });
  ctx.beforeDraw((pressure) => {
    if (!ctx.layers.isVisible("canopy")) return;
    for (const {mesh, cast} of batches) mesh.castShadow = cast && pressure < 2;
    view.multiplyMatrices(ctx.camera.projectionMatrix, ctx.camera.matrixWorldInverse);
    if (view.equals(previous)) return;
    previous.copy(view);
    frustum.setFromProjectionMatrix(view);
    for (const {mesh, matrices, colors, spheres} of batches) {
      let n = 0;
      for (let i = 0; i < spheres.length; i++) {
        if (!frustum.intersectsSphere(spheres[i])) continue;
        for (let k=0;k<16;k++) mesh.instanceMatrix.array[n*16+k] = matrices[i*16+k];
        for (let k=0;k<3;k++) mesh.instanceColor!.array[n*3+k] = colors[i*3+k];
        n++;
      }
      mesh.count = n;
      if (!n) continue;
      for (const attribute of [mesh.instanceMatrix, mesh.instanceColor!]) {
        attribute.clearUpdateRanges();
        attribute.addUpdateRange(0, n * attribute.itemSize);
        attribute.needsUpdate = true;
      }
    }
  });
}
