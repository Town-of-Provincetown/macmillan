import { DoubleSide, type Material, type Mesh, type Object3D, type Plane, type Vector3 } from "three";

// Shared by the renderer, hit testing and DOM labels. The visible half-space
// is the positive side of the global Three.js plane.
let active: Plane | null = null;
export function setSectionPlane(plane: Plane | null) {
  active = plane;
}
export function sectionClips(point: Vector3): boolean {
  return !!active && active.distanceToPoint(point) < -1e-5;
}

// Cutting through a pile removes its front faces. Expose the retained wall
// to both drawing and raycasting, including merged batches that share these
// dedicated support materials. No material or geometry copies per frame.
export function revealSupportInteriors(group?: Object3D) {
  const original = new Map<Material, Material["side"]>();
  group?.traverse(object => {
    const mesh = object as Mesh;
    if (!mesh.isMesh) return;
    for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      if (mat.side === DoubleSide) continue;
      original.set(mat, mat.side);
      mat.side = DoubleSide;
      mat.needsUpdate = true;
    }
  });
  return () => {
    for (const [mat, side] of original) {
      mat.side = side;
      mat.needsUpdate = true;
    }
    original.clear();
  };
}
