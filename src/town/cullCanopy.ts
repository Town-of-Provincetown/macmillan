import * as THREE from "three";
import type { SceneContext } from "../core/scene";

export interface CanopyCullOptions {
  distanceCulling?: boolean;
  enterBelowFt?: number;
  exitAboveFt?: number;
}

export interface CanopyCullController {
  setDistanceCullingEnabled: (enabled: boolean) => void;
  setDistanceCulled: (culled: boolean | null) => void;
  isDistanceCulled: () => boolean;
}

// Keep three draws regardless of tree density. Independent copies let the visible
// prefixes shrink and grow without losing any of the original transforms or colors.
export function cullCanopy(
  ctx: SceneContext,
  meshes: THREE.InstancedMesh[],
  options: CanopyCullOptions = {}
): CanopyCullController {
  const frustum = new THREE.Frustum();
  const view = new THREE.Matrix4();
  const previous = new THREE.Matrix4();
  const enterBelowFt = options.enterBelowFt ?? 9500;
  const exitAboveFt = options.exitAboveFt ?? 11500;
  let distanceCullingEnabled = Boolean(options.distanceCulling);
  let externalCulled: boolean | null = null;
  let far = false;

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

  function applyFarState(nextFar: boolean): void {
    if (far === nextFar) return;
    far = nextFar;
    for (const { mesh } of batches) {
      mesh.visible = !far;
    }
    if (!far) {
      // Invalidate cached view matrix so frustum culling refreshes immediately on re-entry.
      previous.elements[0] = Number.NaN;
    }
  }

  ctx.beforeDraw((pressure) => {
    if (!distanceCullingEnabled) {
      applyFarState(false);
    } else if (externalCulled !== null) {
      applyFarState(externalCulled);
    } else {
      const target = ctx.controls?.target;
      const dist = target
        ? ctx.camera.position.distanceTo(target)
        : ctx.camera.position.length();
      const nextFar = far ? dist >= enterBelowFt : dist > exitAboveFt;
      applyFarState(nextFar);
    }

    if (far || !ctx.layers.isVisible("canopy")) return;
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

  return {
    setDistanceCullingEnabled(enabled: boolean) {
      distanceCullingEnabled = enabled;
      if (!enabled) {
        externalCulled = null;
        applyFarState(false);
      }
    },
    setDistanceCulled(culled: boolean | null) {
      externalCulled = culled;
      if (!distanceCullingEnabled) {
        applyFarState(false);
      } else if (culled !== null) {
        applyFarState(culled);
      }
    },
    isDistanceCulled: () => far,
  };
}
