import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { SceneContext } from "../core/scene";

// Originals always remain visible to export and picking. Only camera layers change.
// Layers 1 and 2 are respectively pick-only originals and render-only batches.
export function installPierDetail(ctx: SceneContext, deck: THREE.Group, supports: THREE.Group) {
  ctx.raycaster.layers.enable(1);
  ctx.camera.layers.enable(2);
  const batches: { originals: THREE.Mesh[]; batch: THREE.Mesh; supports: boolean }[] = [];
  const piles: THREE.Mesh[] = [];
  for (const group of [deck, supports]) {
    const buckets = new Map<string, THREE.Mesh[]>();
    for (const mesh of group.children) {
      if (!(mesh instanceof THREE.Mesh)) continue;
      if (mesh instanceof THREE.InstancedMesh) {
        if (group === supports) piles.push(mesh);
        continue;
      }
      if (Array.isArray(mesh.material)) continue;
      const key = [mesh.material.uuid, mesh.castShadow, mesh.receiveShadow, !!mesh.geometry.index].join("-");
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key)!.push(mesh);
    }
    for (const originals of buckets.values()) {
      if (originals.length < 3) continue;
      const parts = originals.map(mesh => {
        mesh.updateMatrix();
        return mesh.geometry.clone().applyMatrix4(mesh.matrix);
      });
      const geometry = mergeGeometries(parts);
      parts.forEach(part => part.dispose());
      if (!geometry) continue;
      const first = originals[0];
      const batch = new THREE.Mesh(geometry, first.material);
      batch.castShadow = first.castShadow;
      batch.receiveShadow = first.receiveShadow;
      batch.layers.set(2);
      batch.userData.noExport = true;
      group.add(batch);
      batches.push({ originals, batch, supports: group === supports });
    }
  }
  let far = false;
  const center = deck.localToWorld(new THREE.Vector3(100, 10, 750));
  ctx.beforeDraw(() => {
    const distance = ctx.camera.position.distanceTo(center);
    // Keep supports in section and X-ray modes even at town scale.
    far = !ctx.renderer.clippingPlanes.length && !ctx.layers.isVisible("townXray") &&
      distance > (far ? 3000 : 3800);
    for (const entry of batches) {
      const {batch, originals} = entry;
      // A condition/highlight replacement must take precedence over batching.
      const merged = originals.every(m=>m.visible && m.material === batch.material);
      batch.visible = merged && !(far && entry.supports);
      for (const mesh of originals) mesh.layers.set(merged ? 1 : 0);
    }
    for (const mesh of piles) mesh.layers.set(far ? 1 : 0);
  });
}
