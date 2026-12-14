import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { SceneContext } from "../core/scene";

export interface PierDetailOptions {
  furnitureMeshes?: Iterable<THREE.Object3D>;
  furnitureGroups?: THREE.Group[];
  /** Direct mesh children are rigid in each parent's own space. */
  rigidGroups?: THREE.Group[];
  supportMeshes?: THREE.Mesh[];
  progressiveEnabled?: () => boolean;
}

export interface PierDetailState {
  farSubstructure: boolean;
  farFurniture: boolean;
  distanceFt: number;
  batchCount: number;
  furnitureCount: number;
  substructureCount: number;
}

export interface PierDetailController {
  getState: () => PierDetailState;
}

// Originals always remain visible to export and picking. Only camera layers change.
// Layers 1 and 2 are respectively pick-only originals and render-only batches.
export function installPierDetail(
  ctx: SceneContext,
  deck: THREE.Group,
  supports: THREE.Group,
  options?: PierDetailOptions
): PierDetailController {
  ctx.raycaster.layers.enable(1);
  ctx.camera.layers.enable(2);

  const furniture = new Set(options?.furnitureMeshes);
  const substructure = new Set<THREE.Object3D>(options?.supportMeshes);
  const groups = new Set<THREE.Object3D>([deck, supports, ...(options?.rigidGroups ?? [])]);
  for (const group of options?.furnitureGroups ?? []) {
    for (const child of group.children) if (child instanceof THREE.Mesh) furniture.add(child);
  }
  for (const child of supports.children) if (child instanceof THREE.Mesh) substructure.add(child);

  // A gangway pivots as the tide changes. Batch its rails and posts *inside*
  // that pivot, never across neighboring gangways or moving watersheets.
  const candidates = new Map<THREE.Object3D, THREE.Mesh[]>();
  for (const group of groups) {
    candidates.set(group, group.children.filter((m): m is THREE.Mesh => m instanceof THREE.Mesh));
  }
  for (const obj of furniture) {
    if (!(obj instanceof THREE.Mesh) || !obj.parent || groups.has(obj.parent)) continue;
    if (!candidates.has(obj.parent)) candidates.set(obj.parent, []);
    candidates.get(obj.parent)!.push(obj);
  }

  const batches: {originals: THREE.Mesh[]; batch: THREE.Mesh}[] = [];
  const standalone = new Set([...furniture, ...substructure]);
  // A single bounding sphere for the whole 1,300 ft pile field makes a
  // close-up draw every steel pile and jacket. Split only large static
  // fields along pier station. Keep the original instance order for picks.
  for (const source of substructure) {
    if (!(source instanceof THREE.InstancedMesh) || source.count < 256 ||
        source.instanceColor || source.parent !== supports) continue;
    const zones = new Map<number, number[]>();
    const matrix = new THREE.Matrix4();
    for (let i = 0; i < source.count; i++) {
      source.getMatrixAt(i, matrix);
      const station = Math.floor(matrix.elements[14] / 320);
      if (!zones.has(station)) zones.set(station, []);
      zones.get(station)!.push(i);
    }
    if (zones.size < 2) continue;
    for (const indices of zones.values()) {
      const batch = new THREE.InstancedMesh(source.geometry, source.material, indices.length);
      batch.position.copy(source.position);
      batch.quaternion.copy(source.quaternion);
      batch.scale.copy(source.scale);
      batch.castShadow = source.castShadow;
      batch.receiveShadow = source.receiveShadow;
      batch.layers.set(2);
      batch.userData.noExport = true;
      indices.forEach((i, slot) => {
        source.getMatrixAt(i, matrix);
        batch.setMatrixAt(slot, matrix);
      });
      supports.add(batch);
      batches.push({ originals: [source], batch });
    }
    standalone.delete(source);
  }

  for (const [parent, meshes] of candidates) {
    const buckets = new Map<string, THREE.Mesh[]>();
    for (const mesh of meshes) {
      if (mesh instanceof THREE.InstancedMesh || Array.isArray(mesh.material)) continue;
      const key = [
        mesh.material.uuid, mesh.castShadow, mesh.receiveShadow,
        !!mesh.geometry.index, mesh.renderOrder, furniture.has(mesh), substructure.has(mesh),
      ].join("-");
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key)!.push(mesh);
    }
    for (const originals of buckets.values()) {
      if (originals.length < 3) continue;
      const parts = originals.map((mesh) => {
        mesh.updateMatrix();
        return mesh.geometry.clone().applyMatrix4(mesh.matrix);
      });
      const geometry = mergeGeometries(parts);
      parts.forEach((part) => part.dispose());
      if (!geometry) continue;
      const first = originals[0];
      const batch = new THREE.Mesh(geometry, first.material);
      batch.castShadow = first.castShadow;
      batch.receiveShadow = first.receiveShadow;
      batch.renderOrder = first.renderOrder;
      batch.layers.set(2);
      batch.userData.noExport = true;
      parent.add(batch);
      batches.push({originals, batch});
      for (const m of originals) standalone.delete(m);
    }
  }

  let far = false;
  let farFurniture = false;
  let lastDistanceFt = 0;
  const center = deck.localToWorld(new THREE.Vector3(100, 10, 750));

  ctx.beforeDraw(() => {
    const distance = ctx.camera.position.distanceTo(center);
    lastDistanceFt = distance;
    const xrayOrSection = Boolean(
      ctx.renderer.clippingPlanes.length || ctx.layers.isVisible("townXray")
    );
    // Keep supports in section and X-ray modes even at town scale.
    far = !xrayOrSection && distance > (far ? 3000 : 3800);

    const prog = options?.progressiveEnabled ? options.progressiveEnabled() : false;
    farFurniture =
      prog && !xrayOrSection && distance > (farFurniture ? 4000 : 4800);

    const culled = (mesh: THREE.Object3D) =>
      (far && substructure.has(mesh)) || (farFurniture && furniture.has(mesh));
    for (const entry of batches) {
      const { batch, originals } = entry;
      // A condition/highlight replacement must take precedence over batching.
      const merged = originals.every(
        (m) => m.visible && m.material === batch.material
      );
      const culledByLod = culled(originals[0]);
      batch.visible = merged && !culledByLod;
      for (const mesh of originals) {
        mesh.layers.set(merged || culledByLod ? 1 : 0);
      }
    }
    for (const mesh of standalone) mesh.layers.set(culled(mesh) ? 1 : 0);
  });

  return {
    getState: () => ({
      farSubstructure: far,
      farFurniture,
      distanceFt: lastDistanceFt,
      batchCount: batches.length,
      furnitureCount: furniture.size,
      substructureCount: substructure.size,
    }),
  };
}
