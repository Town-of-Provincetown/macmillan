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
  const shadowFrustum = new THREE.Frustum();
  const shadow = new THREE.Vector3();
  const previousShadow = new THREE.Vector3();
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
    const bounds = new THREE.Box3();
    // Cells only accelerate the CPU test. Keep a single GPU draw per batch.
    const cells = new Map<string, {box: THREE.Box3; indices: number[]}>();
    const spheres = Array.from({length:mesh.count}, (_,i) => {
      mesh.getMatrixAt(i, transform);
      const sphere = mesh.geometry.boundingSphere!.clone().applyMatrix4(transform);
      const {x, z} = sphere.center;
      const key = Math.floor(x / 1000) + "," + Math.floor(z / 1000);
      let cell = cells.get(key);
      if (!cell) {
        cell = {box: new THREE.Box3(), indices: []};
        cells.set(key, cell);
      }
      cell.box.union(sphere.getBoundingBox(bounds));
      cell.indices.push(i);
      return sphere;
    });
    const packed = new Int32Array(mesh.count).fill(-1);
    return {mesh, matrices, colors, spheres, packed, cells: [...cells.values()], cast: mesh.castShadow};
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
    const sun = ctx.sunLight;
    if (sun && pressure < 2) shadow.subVectors(sun.targetPosition, sun.position);
    else shadow.set(0, 0, 0);
    if (view.equals(previous) && shadow.equals(previousShadow)) return;
    previous.copy(view);
    previousShadow.copy(shadow);
    frustum.setFromProjectionMatrix(view);
    // An offscreen crown can cast into view only if the light rays point
    // inward through that plane. Keep the full 75 ft margin on those faces,
    // even when low sun casts long shadows at a grazing angle.
    shadowFrustum.copy(frustum);
    for (const plane of shadowFrustum.planes) {
      if (plane.normal.dot(shadow) > 0) plane.constant += 75;
    }
    for (const {mesh, matrices, colors, spheres, cells, packed} of batches) {
      const clip = mesh.castShadow ? shadowFrustum : frustum;
      let n = 0;
      let changed = false;
      for (const cell of cells) {
        if (!clip.intersectsBox(cell.box)) continue;
        for (const i of cell.indices) {
          if (!clip.intersectsSphere(spheres[i])) continue;
          if (packed[n] !== i) {
            for (let k=0;k<16;k++) mesh.instanceMatrix.array[n*16+k] = matrices[i*16+k];
            for (let k=0;k<3;k++) mesh.instanceColor!.array[n*3+k] = colors[i*3+k];
            packed[n] = i;
            changed = true;
          }
          n++;
        }
      }
      const grew = n > mesh.count;
      mesh.count = n;
      if (!changed && !grew) continue;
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
