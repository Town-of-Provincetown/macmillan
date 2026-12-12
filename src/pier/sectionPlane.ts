import type { Plane, Vector3 } from "three";

// Shared by the renderer, hit testing and DOM labels. The visible half-space
// is the positive side of the global Three.js plane.
let active: Plane | null = null;
export function setSectionPlane(plane: Plane | null) {
  active = plane;
}
export function sectionClips(point: Vector3): boolean {
  return !!active && active.distanceToPoint(point) < -1e-5;
}
