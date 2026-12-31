import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import {
  BEAM, BILGE, BOTTOM, LENGTH, PLACE, bilgeInset, bottomY, containers, deckY, facesOf, hullY, PILE_TOP, piles, SPACER_TOP,
  type Container, type ContainerId, type FaceId,
} from "./bargeShape";
import { LEVEL, waterAt, type Plane } from "../structure/buoyancy";
import { CHAIN, SIDE, chains } from "./bargeFloat";

export interface ContainerModel {
  spec: Container;
  group: THREE.Group;
  faces: Map<FaceId, THREE.Mesh>;
  frames: THREE.Group;
  fittings: THREE.Group;
  water: THREE.Mesh;
}

export interface BargeModel {
  root: THREE.Group;
  /** Everything that moves when the barge settles. */
  hull: THREE.Group;
  /** Float the barge on this water plane and refill the flooded containers to match. */
  settle(plane: Plane, side: Plane, wet: ReadonlySet<ContainerId>): void;
  /** Raise or lower everything afloat. Feet above mean low water. */
  setTide(level: number): void;
  /** The side barge. */
  side: THREE.Group;
  /** What joins the two: the chains and the ramp. */
  links: THREE.Group;
  containers: Map<ContainerId, ContainerModel>;
  /** Fender and cleats run across containers, so they hide when the barge comes apart. */
  trim: THREE.Group;
  /** Piles and gangways. */
  surroundings: THREE.Group;
}

type P = [number, number, number];

/** Quads from a grid of points. */
function sheet(rows: P[][], skip?: (i: number, j: number) => boolean): THREE.BufferGeometry {
  const pos: number[] = [];
  for (let i = 0; i + 1 < rows.length; i++) for (let j = 0; j + 1 < rows[i].length; j++) {
    if (skip?.(i, j)) continue;
    const [a, b, c, d] = [rows[i][j], rows[i + 1][j], rows[i + 1][j + 1], rows[i][j + 1]];
    pos.push(...a, ...b, ...c, ...a, ...c, ...d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

const between = (cuts: number[], a: number, b: number) =>
  [a, ...cuts.filter(v => v > a && v < b), b];

function stations(c: Container): number[] {
  const p = c.pocket;
  return between([p?.x0 ?? -1, 4, p?.x1 ?? -1, 45, 57, LENGTH - 4], c.x0, c.x1);
}

type Top = (x: number, z: number) => number;

/** Heights of the long side from the deck (or a water level) down around the bilge. */
function sideRow(c: Container, x: number, topAt: Top): P[] {
  const z = (inset: number) => (c.z0 === 0 ? inset : BEAM - inset);
  const top = topAt(x, z(0));
  const low = bottomY(x);
  const row: P[] = [[x, top, z(bilgeInset(x, top))]];
  for (let k = 0; k <= 8; k++) {
    const y = low + BILGE * (1 - Math.sin((k / 8) * Math.PI / 2));
    row.push([x, Math.min(top, y), z(bilgeInset(x, Math.min(top, y)))]);
  }
  return row;
}

/** A vertical wall across the barge at x, following the rounded edge. */
function crossWall(c: Container, x: number, top: Top): THREE.BufferGeometry {
  const zs: number[] = [];
  for (let k = 0; k <= 8; k++) {
    const inset = BILGE * (1 - Math.cos((k / 8) * Math.PI / 2));
    zs.push(c.z0 === 0 ? inset : BEAM - inset);
  }
  zs.push(15);
  return sheet([
    zs.map((z): P => [x, top(x, z), z]),
    zs.map((z): P => [x, Math.min(top(x, z), hullY(x, z)), z]),
  ]);
}

function shell(c: Container, top: Top): Map<FaceId, THREE.BufferGeometry> {
  const xs = stations(c);
  const p = c.pocket;
  const flat: [number, number] = c.z0 === 0 ? [BILGE, 15] : [15, BEAM - BILGE];
  const grid = (z0: number, z1: number, y: Top) => {
    const zs = between(p ? [p.z0, p.z1] : [], z0, z1);
    return sheet(xs.map(x => zs.map((z): P => [x, y(x, z), z])), (i, j) =>
      !!p && xs[i] >= p.x0 && xs[i + 1] <= p.x1 && zs[j] >= p.z0 && zs[j + 1] <= p.z1);
  };
  const out = new Map<FaceId, THREE.BufferGeometry>();
  for (const { id } of facesOf(c)) {
    if (id === "deck") out.set(id, grid(c.z0, c.z1, top));
    if (id === "bottom") out.set(id, grid(...flat, bottomY));
    if (id === "side") out.set(id, sheet(xs.map(x => sideRow(c, x, top))));
    if (id === "end") out.set(id, crossWall(c, c.x0 === 0 ? 0 : LENGTH, top));
    if (id === "bulkX0") out.set(id, crossWall(c, c.x0, top));
    if (id === "bulkX1") out.set(id, crossWall(c, c.x1, top));
    if (id === "bulkZ") out.set(id, sheet(xs.map((x): P[] => [[x, top(x, 15), 15], [x, bottomY(x), 15]])));
  }
  return out;
}

function box(w: number, h: number, d: number, at: P, mat: THREE.Material): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(...at);
  return m;
}

function beam(a: P, b: P, size: number, mat: THREE.Material): THREE.Mesh {
  const from = new THREE.Vector3(...a), to = new THREE.Vector3(...b);
  const m = new THREE.Mesh(new THREE.BoxGeometry(size, size, from.distanceTo(to)), mat);
  m.position.copy(from).add(to).multiplyScalar(.5);
  m.lookAt(to);
  return m;
}

/** Draw a group's plain meshes as one mesh for each material. */
function fuse(group: THREE.Group): THREE.Group {
  group.updateMatrixWorld(true);
  const home = group.matrixWorld.clone().invert();
  const parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  group.traverse(o => {
    if (!(o instanceof THREE.Mesh)) return;
    const geo: THREE.BufferGeometry = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    geo.deleteAttribute("uv");
    geo.applyMatrix4(home.clone().multiply(o.matrixWorld));
    const mat = o.material as THREE.Material;
    parts.set(mat, [...(parts.get(mat) ?? []), geo]);
  });
  group.clear();
  for (const [mat, geos] of parts) {
    const mesh = new THREE.Mesh(mergeGeometries(geos), mat);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

/** The "typical float section" on sheet 35. The sheet gives no spacing, so four per container is assumed. */
function buildFrames(c: Container, mats: Record<string, THREE.Material>): THREE.Group {
  const g = new THREE.Group();
  const side = c.z0 === 0 ? 0.35 : BEAM - 0.35;
  const mid = c.z0 === 0 ? 14.7 : 15.3;
  const post = (side + mid) / 2;
  const floor = BOTTOM + 1;
  for (let i = 0; i < 4; i++) {
    const from = c.pocket ? c.pocket.x1 : c.x0;
    const x = from + ((i + .5) * (c.x1 - from)) / 4;
    const top = deckY(x) - .6;
    const at = (y: number, z: number): P => [x, y, z];
    const foot = c.z0 === 0 ? side + 1.6 : side - 1.6;
    g.add(
      beam(at(top, side), at(top, mid), .45, mats.frame),
      beam(at(top, side), at(BOTTOM + BILGE, side), .45, mats.frame),
      beam(at(BOTTOM + BILGE, side), at(floor, foot), .45, mats.frame),
      beam(at(floor, foot), at(floor, mid), .3, mats.frame),
      beam(at(top, post), at(floor, post), .35, mats.frame),
      beam(at(top - .2, post), at(floor, foot), .3, mats.frame),
      beam(at(top - .2, post), at(floor, mid), .3, mats.frame),
    );
    for (const t of [.28, .78]) {
      g.add(box(1.6, .7, 1.2, at(floor + .35, side + (mid - side) * t), mats.ballast));
    }
  }
  const x0 = Math.max(c.x0, c.pocket ? c.pocket.x1 : 0) + .2;
  const x1 = Math.min(c.x1, LENGTH - 4) - .2;
  const z0 = c.z0 === 0 ? BILGE : 15.1, z1 = c.z0 === 0 ? 14.9 : BEAM - BILGE;
  g.add(box(x1 - x0, 1, z1 - z0, [(x0 + x1) / 2, BOTTOM + .55, (z0 + z1) / 2], mats.concrete));
  return g;
}

function buildFittings(c: Container, mats: Record<string, THREE.Material>): THREE.Group {
  const g = new THREE.Group();
  const [hx, hz] = c.hatch;
  const rim = box(2.1, .2, 2.1, [hx, deckY(hx) + .1, hz], mats.dark);
  const lid = new THREE.Mesh(new THREE.CylinderGeometry(.85, .85, .2, 28), mats.rust);
  lid.scale.x = .7;
  lid.position.set(hx, deckY(hx) + .25, hz);
  g.add(rim, lid);
  const p = c.pocket;
  if (p) {
    const walls: [P[], P[]] = [[], []];
    for (const [x, z] of [[p.x0, p.z0], [p.x1, p.z0], [p.x1, p.z1], [p.x0, p.z1], [p.x0, p.z0]]) {
      walls[0].push([x, deckY(x) + .05, z]);
      walls[1].push([x, bottomY(x), z]);
    }
    g.add(new THREE.Mesh(sheet(walls), mats.pocket));
  }
  return g;
}

/** Something fixed at one end whose other end rests on the barge. */
interface Hinge { group: THREE.Group; from: P; foot: P }
function hinge(part: THREE.Object3D, from: P, foot: P): Hinge {
  const group = new THREE.Group();
  group.position.set(...from);
  part.position.sub(group.position);
  group.add(part);
  return { group, from, foot };
}

function truss(x: number, half: number, a: [number, number], b: [number, number], height: number, mat: THREE.Material) {
  const g = new THREE.Group();
  const n = 11;
  const at = (t: number, up: number, sx: number): P =>
    [x + sx * half, a[1] + (b[1] - a[1]) * t + up, a[0] + (b[0] - a[0]) * t];
  for (const s of [-1, 1]) {
    g.add(beam(at(0, 0, s), at(1, 0, s), .35, mat), beam(at(0, height, s), at(1, height, s), .3, mat));
    for (let i = 0; i <= n; i++) {
      g.add(beam(at(i / n, 0, s), at(i / n, height, s), .18, mat));
      if (i < n) g.add(beam(at(i / n, height, s), at((i + 1) / n, 0, s), .14, mat));
    }
  }
  const deck = beam(at(0, .2, 0), at(1, .2, 0), .15, mat);
  deck.scale.x = (half * 2) / .15;
  g.add(deck);
  return g;
}

const LINKS = 12;
/** The chains that join the barges. Slack, each hangs in a curve. */
function buildChains(mat: THREE.Material) {
  const ring = new THREE.TorusGeometry(.1, .032, 6, 12).scale(1.6, 1, 1);
  const mesh = new THREE.InstancedMesh(ring, mat, chains.length * LINKS);
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  const at = new THREE.Vector3(), way = new THREE.Vector3(), along = new THREE.Vector3(1, 0, 0);
  const turn = new THREE.Quaternion(), roll = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), m = new THREE.Matrix4();
  const N = 48;
  const line = Array.from({ length: N + 1 }, () => new THREE.Vector3());
  /** Points along the chain when its middle hangs this far below a straight line. Returns the length. */
  const hang = (a: THREE.Vector3, b: THREE.Vector3, sag: number) => {
    let sum = 0;
    line.forEach((p, i) => {
      const t = i / N;
      p.lerpVectors(a, b, t).y -= 4 * sag * t * (1 - t);
      if (i) sum += p.distanceTo(line[i - 1]);
    });
    return sum;
  };
  const place = (i: number, a: THREE.Vector3, b: THREE.Vector3) => {
    let low = 0, high = CHAIN;
    for (let n = 0; n < 24; n++) hang(a, b, (low + high) / 2) < CHAIN ? low = (low + high) / 2 : high = (low + high) / 2;
    const step = hang(a, b, low) / LINKS;
    for (let k = 0, j = 1, done = 0; k < LINKS; k++) {
      const want = (k + .5) * step;
      while (j < N && done + line[j].distanceTo(line[j - 1]) < want) { done += line[j].distanceTo(line[j - 1]); j++; }
      way.subVectors(line[j], line[j - 1]);
      at.copy(line[j - 1]).addScaledVector(way, (want - done) / way.length());
      turn.setFromUnitVectors(along, way.normalize()).multiply(roll.setFromAxisAngle(along, k % 2 * Math.PI / 2));
      mesh.setMatrixAt(i * LINKS + k, m.compose(at, turn, one));
    }
    mesh.instanceMatrix.needsUpdate = true;
  };
  return { mesh, place };
}

/** Guides ride with the barge. Piles and pier stay put. Gangways hinge. The side barge floats on its own. */
function buildSurroundings(mats: Record<string, THREE.Material>) {
  const g = new THREE.Group();
  const guides = new THREE.Group();
  const fixed = new THREE.Group();
  const access = new THREE.Group();
  // Guide piles: 24 in, +23 cutoff. Shown to just below the harbor floor.
  for (const p of piles) {
    const top = p.spacer ? SPACER_TOP : PILE_TOP, foot = -19;
    const pile = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, top - foot, 24), mats.pile);
    pile.position.set(p.x, (top + foot) / 2, p.z);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(1.05, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2), mats.cap);
    cap.position.set(p.x, top, p.z);
    if (p.spacer) for (const part of [pile, cap]) part.scale.set(.72, 1, .72);
    fixed.add(pile, cap);
    const y = p.id === "SB3" ? 2.4 : deckY(p.x) - .6;
    if (p.pocket || p.spacer) continue;
    const back = p.z - 1.9, front = p.z + 2.1;
    (p.id === "SB3" ? access : guides).add(
      box(5.8, .5, .5, [p.x, y, back], mats.guide),
      box(.9, .9, front - back, [p.x - 2.3, y, (front + back) / 2], mats.guide),
      box(.9, .9, front - back, [p.x + 2.3, y, (front + back) / 2], mats.guide),
      box(.35, .7, 1.4, [p.x - 1.35, y, p.z], mats.pad),
      box(.35, .7, 1.4, [p.x + 1.35, y, p.z], mats.pad),
      box(1.4, .7, .35, [p.x, y, p.z - 1.35], mats.pad),
      box(1.4, .7, .35, [p.x, y, p.z + 1.35], mats.pad),
    );
  }
  // 40 x 16 access float, 3 ft freeboard, chained to the main barge at the shore end.
  const s = new THREE.Shape([
    [0, 3], [40, 3], [40, -.6], [36, -3.1], [4, -3.1], [0, -.6],
  ].map(([a, b]) => new THREE.Vector2(a, b)));
  const float = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: 16, bevelEnabled: false }), mats.float);
  float.rotation.y = Math.PI / 2;
  float.position.set(SIDE.x0, 0, SIDE.z1);
  access.add(float);
  // Loops for the chains.
  const loop = (at: P) => {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(.17, .05, 6, 12), mats.dark);
    ring.position.set(...at);
    return ring;
  };
  for (const c of chains) { guides.add(loop(c.main)); access.add(loop(c.side)); }
  // The wood ramp rests on the barge and slides on the access float. Scanned, except its far end. The 2003 stairs and ramp are gone.
  const links = new THREE.Group();
  const [top, foot]: [P, P] = [[9.7, 4.15, 1.7], [9.7, 3.15, -18]];
  const ramp = new THREE.Group();
  const plank = box(4.1, .2, 19.7, [0, 0, -9.85], mats.wood);
  plank.castShadow = plank.receiveShadow = true;
  ramp.add(plank);
  const chain = buildChains(mats.chain);
  links.add(ramp, chain.mesh);
  g.add(links);
  /** Join the two barges where they float now. */
  const join = (onHull: (p: P) => THREE.Vector3, onSide: (p: P) => THREE.Vector3) => {
    ramp.position.copy(onHull(top));
    // When the main barge is low, the ramp rests on the side barge's edge instead of its deck.
    const [low, edge] = [foot, [foot[0], foot[1], SIDE.z1] as P].map(p => onSide(p).sub(ramp.position));
    const rise = (v: THREE.Vector3) => v.y / Math.hypot(v.x, v.z);
    ramp.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), (rise(edge) > rise(low) ? edge : low).normalize());
    chains.forEach((c, i) => chain.place(i, onHull(c.main), onSide(c.side)));
  };
  const hinges = [
    hinge(truss(20.3, 3, [-48.7, 17.6], [10.4, 4.7], 4, mats.alu), [20.3, 17.6, -48.7], [20.3, 4.7, 10.4]),
    hinge(truss(35, 3.2, [-48.7, 16.6], [4.4, 4.5], 3.4, mats.alu), [35, 16.6, -48.7], [35, 4.5, 4.4]),
  ];
  for (const h of hinges) g.add(fuse(h.group));
  g.add(fuse(fixed), fuse(access));
  return { group: g, guides, hinges, access, links, join };
}

function buildTrim(mats: Record<string, THREE.Material>): THREE.Group {
  const g = new THREE.Group();
  g.add(
    box(LENGTH + 1.2, .8, .6, [LENGTH / 2, 3, BEAM + .3], mats.rubber),
    box(.6, .8, BEAM, [-.3, 3, BEAM / 2], mats.rubber),
    box(.6, .8, BEAM, [LENGTH + .3, 3, BEAM / 2], mats.rubber),
  );
  for (const x of [21, 25.7, 63, 82]) g.add(box(.7, 4.5, .8, [x, 2.2, BEAM + .8], mats.rubber));
  const cleats: [number, number][] = [1.2, 15.1, 29, 43, 58, 72, 85.8].map(x => [x, 29.2]);
  cleats.push([.8, 9.7], [.8, 20.4], [86.2, 9.7], [86.2, 20.4]);
  for (const [x, z] of cleats) {
    g.add(box(.35, .5, .35, [x, deckY(x) + .25, z], mats.dark), box(1.3, .22, .3, [x, deckY(x) + .55, z], mats.dark));
  }
  return g;
}

export function buildBarge(): BargeModel {
  const std = (color: number, extra: THREE.MeshStandardMaterialParameters = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness: .75, metalness: .1, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1, ...extra });
  const mats: Record<string, THREE.Material> = {
    frame: std(0xd9a441), ballast: std(0x3b4654), concrete: std(0xa7aaa8), dark: std(0x27313d),
    rust: std(0x9a5a33), pocket: std(0x56687a), pile: std(0x6b7886), cap: std(0xf1f5f9),
    guide: std(0x5b6b7b), pad: std(0x11181f), float: std(0x74879a), alu: std(0xc3ccd6),
    rubber: std(0x15191e), wood: std(0x8d8172), chain: std(0x8a8f94, { metalness: .5, roughness: .5 }),
  };
  const root = new THREE.Group();
  root.position.set(PLACE.x, 0, PLACE.z);
  root.rotation.y = -Math.PI / 2;
  const hull = new THREE.Group();
  const models = new Map<ContainerId, ContainerModel>();
  for (const spec of containers) {
    const group = new THREE.Group();
    const faces = new Map<FaceId, THREE.Mesh>();
    // Alternate two steels so neighbors read as separate boxes.
    const alt = (spec.id + (spec.id > 3 ? 1 : 0)) % 2 === 0;
    for (const [id, geo] of shell(spec, deckY)) {
      const wall = id.startsWith("bulk");
      const color = id === "deck" ? (alt ? 0xa9b9c8 : 0x93a6b8) : wall ? 0x98a0a6 : alt ? 0x4d6880 : 0x3f586f;
      // Shared walls belong to both containers. Pull each copy in so they don't overlap.
      if (id === "bulkX0") geo.translate(.04, 0, 0);
      if (id === "bulkX1") geo.translate(-.04, 0, 0);
      if (id === "bulkZ") geo.translate(0, 0, spec.z0 === 0 ? -.04 : .04);
      const mesh = new THREE.Mesh(geo, std(color));
      mesh.userData = { container: spec.id, face: id };
      mesh.castShadow = mesh.receiveShadow = !wall;
      mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo, 25),
        new THREE.LineBasicMaterial({ color: 0x0b1724, transparent: true, opacity: .75 })));
      faces.set(id, mesh);
      group.add(mesh);
    }
    const frames = fuse(buildFrames(spec, mats));
    const fittings = fuse(buildFittings(spec, mats));
    const water = new THREE.Mesh(new THREE.BufferGeometry(), std(0x1d9bf0, { transparent: true, opacity: .5, depthWrite: false }));
    // Sit just inside the plates, so the two surfaces don't flicker.
    const mx = (spec.x0 + spec.x1) / 2, mz = (spec.z0 + spec.z1) / 2;
    water.scale.set(.985, .97, .975);
    water.position.set(mx * .015, 0, mz * .025);
    water.visible = false;
    water.userData.water = true;
    group.add(frames, fittings, water);
    models.set(spec.id, { spec, group, faces, frames, fittings, water });
    hull.add(group);
  }
  const trim = buildTrim(mats);
  const { group: surroundings, guides, hinges, access, links, join } = buildSurroundings(mats);
  trim.add(guides);
  fuse(trim);
  hull.add(trim);
  root.add(hull, surroundings);

  const tilt = (g: THREE.Group, p: Plane) =>
    g.quaternion.setFromUnitVectors(new THREE.Vector3(-p.b, 1, -p.c).normalize(), new THREE.Vector3(0, 1, 0));
  /** Turn a floating body about its middle, then bring its water plane to the sea surface. */
  const float = (g: THREE.Group, p: Plane, x: number, z: number) => {
    tilt(g, p);
    const mid = new THREE.Vector3(x, waterAt(p, x, z), z);
    const turned = mid.clone().applyQuaternion(g.quaternion);
    g.position.set(mid.x - turned.x, tide - turned.y, mid.z - turned.z);
    g.updateMatrix();
  };

  let tide = 0;
  let last: Parameters<typeof settle> = [LEVEL, LEVEL, new Set()];
  function setTide(level: number) {
    tide = level;
    place(last[0], last[1]);
  }

  function place(plane: Plane, side: Plane) {
    root.updateWorldMatrix(true, false);
    const on = (g: THREE.Group) => (p: P) => new THREE.Vector3(...p).applyMatrix4(g.matrix);
    float(hull, plane, LENGTH / 2, BEAM / 2);
    float(access, side, (SIDE.x0 + SIDE.x1) / 2, (SIDE.z0 + SIDE.z1) / 2);
    join(on(hull), on(access));
    for (const { group, from, foot } of hinges) {
      const rest = on(hull)(foot);
      const angle = (y: number, z: number) => Math.atan2(y - from[1], z - from[2]);
      group.rotation.x = angle(foot[1], foot[2]) - angle(rest.y, rest.z);
    }
    root.updateMatrixWorld(true);
  }

  function settle(plane: Plane, side: Plane, wet: ReadonlySet<ContainerId>) {
    last = [plane, side, wet];
    place(plane, side);
    for (const [id, m] of models) {
      if (!wet.has(id)) continue;
      const level: Top = (x, z) => Math.min(deckY(x), Math.max(hullY(x, z), waterAt(plane, x, z)));
      const pos = [...shell(m.spec, level).values()].flatMap(g => Array.from(g.getAttribute("position").array));
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      geo.computeVertexNormals();
      m.water.geometry.dispose();
      m.water.geometry = geo;
    }
  }
  return { root, hull, side: access, links, settle, containers: models, trim, surroundings, setTide };
}
