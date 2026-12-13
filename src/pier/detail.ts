import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { SceneContext } from "../core/scene";

export interface PierDetailOptions {
  furnitureMeshes?: Iterable<THREE.Object3D>;
  furnitureGroups?: THREE.Group[];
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

  const furnitureSet = new Set<THREE.Object3D>(options?.furnitureMeshes ?? []);
  const batchedFurnitureOriginals = new Set<THREE.Object3D>();
  const batches: {
    originals: THREE.Mesh[];
    batch: THREE.Mesh;
    supports: boolean;
    furniture: boolean;
  }[] = [];
  const piles: THREE.Mesh[] = [];
  const furnitureStandalone: THREE.Mesh[] = [];

  const mergeBuckets = (
    group: THREE.Group,
    buckets: Map<string, THREE.Mesh[]>,
    isSupports: boolean,
    forceFurniture: boolean
  ) => {
    for (const originals of buckets.values()) {
      const isFurn =
        forceFurniture || originals.every((m) => furnitureSet.has(m));
      if (originals.length < 3) {
        if (isFurn) {
          for (const m of originals) furnitureStandalone.push(m);
        }
        continue;
      }
      const parts = originals.map((mesh) => {
        mesh.updateMatrix();
        return mesh.geometry.clone().applyMatrix4(mesh.matrix);
      });
      const geometry = mergeGeometries(parts);
      parts.forEach((part) => part.dispose());
      if (!geometry) {
        if (isFurn) {
          for (const m of originals) furnitureStandalone.push(m);
        }
        continue;
      }
      const first = originals[0];
      const batch = new THREE.Mesh(geometry, first.material);
      batch.castShadow = first.castShadow;
      batch.receiveShadow = first.receiveShadow;
      batch.layers.set(2);
      batch.userData.noExport = true;
      group.add(batch);
      batches.push({
        originals,
        batch,
        supports: isSupports,
        furniture: isFurn,
      });
      if (isFurn) {
        for (const m of originals) batchedFurnitureOriginals.add(m);
      }
    }
  };

  for (const group of [deck, supports]) {
    const buckets = new Map<string, THREE.Mesh[]>();
    for (const mesh of group.children) {
      if (!(mesh instanceof THREE.Mesh)) continue;
      if (mesh instanceof THREE.InstancedMesh) {
        if (group === supports) piles.push(mesh);
        continue;
      }
      if (Array.isArray(mesh.material)) continue;
      const isFurn = furnitureSet.has(mesh) ? 1 : 0;
      const key = [
        mesh.material.uuid,
        mesh.castShadow,
        mesh.receiveShadow,
        !!mesh.geometry.index,
        isFurn,
      ].join("-");
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key)!.push(mesh);
    }
    mergeBuckets(group, buckets, group === supports, false);
  }

  for (const fGroup of options?.furnitureGroups ?? []) {
    const buckets = new Map<string, THREE.Mesh[]>();
    for (const mesh of fGroup.children) {
      if (!(mesh instanceof THREE.Mesh)) continue;
      if (mesh instanceof THREE.InstancedMesh || Array.isArray(mesh.material)) {
        furnitureStandalone.push(mesh);
        continue;
      }
      const key = [
        mesh.material.uuid,
        mesh.castShadow,
        mesh.receiveShadow,
        !!mesh.geometry.index,
      ].join("-");
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key)!.push(mesh);
    }
    mergeBuckets(fGroup, buckets, false, true);
  }

  for (const obj of furnitureSet) {
    if (obj instanceof THREE.Mesh && !batchedFurnitureOriginals.has(obj)) {
      if (!furnitureStandalone.includes(obj)) {
        furnitureStandalone.push(obj);
      }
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

    for (const entry of batches) {
      const { batch, originals } = entry;
      // A condition/highlight replacement must take precedence over batching.
      const merged = originals.every(
        (m) => m.visible && m.material === batch.material
      );
      const culledByLod =
        (far && entry.supports) || (farFurniture && entry.furniture);
      batch.visible = merged && !culledByLod;
      for (const mesh of originals) {
        mesh.layers.set(merged || culledByLod ? 1 : 0);
      }
    }
    for (const mesh of piles) mesh.layers.set(far ? 1 : 0);
    for (const mesh of furnitureStandalone) {
      mesh.layers.set(farFurniture ? 1 : 0);
    }
  });

  const furnitureCount =
    furnitureStandalone.length + batchedFurnitureOriginals.size;
  const substructureCount =
    piles.length +
    batches
      .filter((b) => b.supports)
      .reduce((sum, b) => sum + b.originals.length, 0);

  return {
    getState: () => ({
      farSubstructure: far,
      farFurniture,
      distanceFt: lastDistanceFt,
      batchCount: batches.length,
      furnitureCount,
      substructureCount,
    }),
  };
}
