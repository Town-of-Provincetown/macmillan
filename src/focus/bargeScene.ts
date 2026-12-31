import * as THREE from "three";
import { bargeDrawings } from "./drawings";
import {
  BEAM, LENGTH, PLACE, axesOf, axisLabel, container, containers, deckY, decodeMarks, encodeMarks, facesOf,
  FILL, feetInches, findings2016, grossVolume, measure, PILE_TOP, piles, SPACER_TOP, pointOnFace,
  type ContainerId, type FaceId, type Mark, type Vec3,
} from "./bargeShape";
import { LEVEL, aboveWater, type Plane, type Rest } from "../structure/buoyancy";
import { CHAIN, bargeStructure, chains, floatRest, sideStructure } from "./bargeFloat";
import { bargeAddress, readBargeAddress } from "./bargeAddress";
import { pierLocalXZToTown, townXZToPierLocal } from "../core/coords";
import type { SceneContext } from "../core/scene";
import type { Datum, InspectorPayload, PierData } from "../core/types";
import type { MacMillanPierBuild } from "../pier/buildMacMillanPier";
import type { WaterSurfaceController } from "../town/waterShader";
import type { InspectorController } from "../ui/inspector";
import "./barge.css";

// The Ferry Barge's controls in the 3D view. A click on the barge or zooming in
// to it opens them in the panel. The barge itself is part of the pier.

export const BARGE = "ferryBarge";
const STORE = "macmillan.focus.ferryBarge.marks";
/** Three.js layer that holds the barge alone. */
const ONLY = 5;
/** Feet from the camera's target. The controls open inside the first pair and close outside the second. */
const NEAR = { radius: 190, off: 75 }, FAR = { radius: 420, off: 170 };
const V = (p: Vec3) => new THREE.Vector3(...p);

type View = "corner" | "top" | "ferry" | "pier" | "under";
const viewDir: Record<View, Vec3> = {
  corner: [-.55, .62, .9], top: [0, 1, 0], ferry: [0, .12, 1], pier: [0, .3, -1], under: [-.35, -.75, .7],
};
const viewName: Record<View, string> = {
  corner: "Corner", top: "Top", ferry: "Ferry side", pier: "Pier side", under: "Underneath",
};
const showName = {
  labels: "Labels", deck: "Deck", hull: "Hull sides", frames: "Frames", water: "Water", surroundings: "Piles & gangways",
  findings: "2016 inspection", sizes: "Sizes",
};
type Show = keyof typeof showName;
const plain: Record<Show, boolean> = {
  labels: true, deck: true, hull: true, frames: true, water: true, surroundings: true, findings: false, sizes: false,
};

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const letter = (i: number) => String.fromCharCode(65 + i % 26);
const btn = (text: string, attrs: string) => `<button type="button" class="wb-button" data-size="compact" ${attrs}>${text}</button>`;

export interface BargeController {
  /** Fly to the barge and show its controls. at: the part of the address after ferry-barge/. */
  open(at?: string | null): void;
  /** Call on every frame, after the camera moves. */
  update(): void;
  /** Only the barge is on screen, so hide the labels of everything else. */
  alone(): boolean;
}

export function createBarge({ sceneCtx, pier, pierData, water, inspector, getCtx, isBusy }: {
  sceneCtx: SceneContext;
  pier: MacMillanPierBuild;
  pierData: PierData;
  water: WaterSurfaceController;
  inspector: InspectorController;
  getCtx: () => { datum: Datum; waterLevelNAVD88: number };
  /** A tool that needs the next click is on. */
  isBusy: () => boolean;
}): BargeController {
  const { camera, controls, scene, raycaster } = sceneCtx;
  const canvas = sceneCtx.renderer.domElement;
  const model = pier.barge;
  const body = document.getElementById("insp-body")!;
  const panel = document.getElementById("inspector")!;
  const labels = document.createElement("div");
  labels.className = "barge-labels";
  labels.hidden = true;
  document.getElementById("labels-layer")!.after(labels);
  const hint = document.createElement("p");
  hint.className = "wb-feedback barge-hint";
  hint.setAttribute("role", "status");
  hint.hidden = true;
  hint.textContent = "Tap the spot on the steel. Drag to turn the view first if you need to.";
  document.body.append(hint);

  // ---- State -------------------------------------------------------------
  let show = { ...plain };
  let opened = false;
  /** The controls opened because the camera came close, so they close when it leaves. */
  let byZoom = false;
  let dismissed = false;
  let loaded = false;
  let selected: ContainerId | null = null;
  /** Hide everything else: the pier and the harbor, or the other containers too. */
  let only: "" | "barge" | "container" = "";
  let pull = 0;
  let placing = false;
  let active = -1;
  const flooded = new Set<ContainerId>();
  /** Where the barge floats now, where it is heading, and whether it can float at all. */
  let plane: Plane = LEVEL;
  let goal: Plane = LEVEL;
  let sidePlane: Plane = LEVEL;
  let sideGoal: Plane = LEVEL;
  /** Is the side barge there, on its chains? */
  let joined = true;
  let rest: Rest | null = null;
  let unaided: Rest | null = null;
  let sinks = false;
  let settleT = 1;
  let settleFrom: Plane = LEVEL;
  let sideFrom: Plane = LEVEL;
  let marks: Mark[] = [];
  let fromLink = false;

  const ownMarks = () => {
    try { return new URLSearchParams(localStorage.getItem(STORE) ?? "").get("marks") ?? ""; } catch { return ""; /* Private window */ }
  };
  /** Marks live in this browser and in WoodBlock's address, or after the # on this page. Flooding lives only in the address. */
  function load(at?: string | null) {
    const state = readBargeAddress(at ?? "");
    const old = /^#(marks|wet|side)=/.test(location.hash) ? new URLSearchParams(location.hash.slice(1)) : null;
    if (state) {
      ({ marks, joined } = state);
      flooded.clear();
      state.flooded.forEach(id => flooded.add(id));
    } else if (loaded) return;
    else if (old) {
      marks = decodeMarks(old.get("marks") ?? "");
      joined = old.get("side") !== "0";
      for (const id of old.get("wet") ?? "") if (container(Number(id))) flooded.add(Number(id) as ContainerId);
    } else marks = decodeMarks(ownMarks());
    // The address also follows this browser's own marks. Then it isn't someone else's link.
    fromLink = (!!state || !!old) && marks.length > 0 && encodeMarks(marks) !== ownMarks();
    loaded = true;
    active = -1;
    refloat();
  }
  function save() {
    // Editing someone else's link must not replace this browser's own marks.
    if (!fromLink) try { localStorage.setItem(STORE, marks.length ? "marks=" + encodeMarks(marks) : ""); } catch { /* Private window */ }
    clearTimeout(following);
    following = window.setTimeout(() => { if (opened) window.twinAddress?.set(address()); }, 300);
  }
  let following = 0;
  const address = () =>
    (loaded && (flooded.size || marks.length || !joined) && bargeAddress({ flooded, joined, marks })) || "ferry-barge";
  function shareUrl() {
    const path = bargeAddress({ flooded, joined, marks });
    if (path && window.twinAddress) return new URL("#/digital-twin/" + path, parent.location.href).href;
    // Outside WoodBlock, or too many marks for its address. This page's own address has no limit.
    const url = new URL(location.pathname, location.origin);
    url.searchParams.set("focus", BARGE);
    url.hash = [marks.length ? "marks=" + encodeMarks(marks) : "", flooded.size ? "wet=" + [...flooded].sort().join("") : "",
      joined ? "" : "side=0"].filter(Boolean).join("&");
    return url.href;
  }
  const tons = (t: number) => t < .95 ? "less than a ton" : `${t.toFixed(0)} ${t < 1.5 ? "ton" : "tons"}`;
  const height = (ft: number) => `${feetInches(Math.abs(ft))} ${ft < -.04 ? "under water" : "above water"}`;
  const markPoint = (m: Mark) => V(pointOnFace(container(m.c)!, m.f, m.a, m.b));
  const small = () => innerWidth < 700;

  // ---- Labels ------------------------------------------------------------
  interface Label { el: HTMLElement; at: () => THREE.Vector3; visible: () => boolean }
  const fixed: Label[] = [];
  let markLabels: Label[] = [];
  const offset = (id: ContainerId | undefined) => id ? model.containers.get(id)!.group.position : new THREE.Vector3();
  function label(cls: string, text: string, at: () => THREE.Vector3, visible: () => boolean, click?: () => void): Label {
    const el = document.createElement(click ? "button" : "span");
    if (click) { (el as HTMLButtonElement).type = "button"; el.onclick = click; }
    el.className = cls;
    el.textContent = text;
    el.hidden = true;
    labels.append(el);
    return { el, at, visible };
  }
  const whole = () => only !== "container" && pull < .02;
  const around = () => show.surroundings && whole();
  /** Barge frame to the scene, after the barge settles. */
  const onHull = (p: THREE.Vector3) => model.hull.localToWorld(p);
  const inRoot = (p: Vec3) => model.root.localToWorld(V(p));
  for (const c of containers) {
    const mid = (c.x0 + c.x1) / 2;
    const l = label("barge-num", String(c.id), () => onHull(V([mid, deckY(mid) + .4, (c.z0 + c.z1) / 2]).add(offset(c.id))),
      () => show.labels && only !== "container", () => select(c.id));
    l.el.setAttribute("aria-label", `Container ${c.id}: ${c.name}`);
    l.el.dataset.container = String(c.id);
    fixed.push(l);
  }
  for (const p of piles) fixed.push(label("barge-tag", p.id, () => inRoot([p.x, (p.spacer ? SPACER_TOP : PILE_TOP) + 1.5, p.z]), () => show.labels && around()));
  findings2016.forEach((f, i) => fixed.push(label("barge-found", String(i + 1),
    () => (f.at[2] < -10 ? inRoot(f.at) : onHull(V(f.at).add(offset(f.in)))),
    () => show.findings && (only === "container" ? f.in === selected : f.in !== undefined || pull < .02))));
  for (const { at } of bargeStructure.corners) {
    const l = label("barge-size", "", () => onHull(V([at[0], at[1] + .3, at[2]])), () => {
      if (!show.labels || !flooded.size || sinks || !whole()) return false;
      const y = aboveWater(plane, at);
      l.el.textContent = small() ? `${feetInches(Math.abs(y))}${y < -.04 ? " under" : ""}` : height(y);
      return true;
    });
    fixed.push(l);
  }
  /** Tons that the chains lift the main barge with. Below zero, they pull it down. */
  const chainLift = () => (rest?.chains || []).reduce((t, v) => t + v, 0);
  const help = label("barge-load", "", () => model.side.localToWorld(V([8, 5.5, -16])), () => {
    const t = chainLift();
    if (settleT < 1 || !show.labels || Math.abs(t) < .5 || !around()) return false;
    help.el.textContent = `${small() ? "" : t < 0 ? "Side barge pulls down " : "Side barge holds up "}${Math.abs(t).toFixed(0)} tons`;
    return true;
  });
  fixed.push(help);
  const sizes = new THREE.Group();
  sizes.visible = false;
  model.hull.add(sizes);
  function size(text: string, a: Vec3, b: Vec3, dry = false) {
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([V(a), V(b)]),
      new THREE.LineBasicMaterial({ color: 0xfde68a, depthTest: false }));
    line.renderOrder = 5;
    sizes.add(line);
    fixed.push(label("barge-size", text, () => onHull(V(a).add(V(b)).multiplyScalar(.5)),
      () => sizes.visible && (line.visible = !dry || !flooded.size)));
  }
  size("87'", [0, 5, 41], [87, 5, 41]);
  size("29' (scaled)", [0, 5, 33], [29, 5, 33]);
  size("29' (scaled)", [29, 5, 33], [58, 5, 33]);
  size("29' (scaled)", [58, 5, 33], [87, 5, 33]);
  size("30'", [91, 5, 0], [91, 5, 30]);
  size("4' above water", [-1.5, 0, 31.5], [-1.5, 4, 31.5], true);
  size("5' above water", [88.5, 0, 31.5], [88.5, 5, 31.5], true);
  size("about 4' below (scaled)", [-1.5, -4, 31.5], [-1.5, 0, 31.5], true);

  // ---- Only the barge ----------------------------------------------------
  model.root.traverse(o => o.layers.enable(ONLY));
  sceneCtx.hemiLight.layers.enable(ONLY);
  for (const light of sceneCtx.csm.lights) light.layers.enable(ONLY);
  const cameraMask = camera.layers.mask, pickMask = raycaster.layers.mask;
  // Three.js picks a light by layer, so this one shines only while the barge is alone.
  const lamp = new THREE.DirectionalLight(0xffffff, 1.6);
  lamp.layers.set(ONLY);
  scene.add(lamp, lamp.target);
  function isolate(next: typeof only) {
    only = next;
    document.getElementById("labels-layer")!.style.visibility = only ? "hidden" : "";
    if (only) {
      camera.layers.set(ONLY);
      raycaster.layers.set(ONLY);
      controls.maxPhi = 2.6;
    } else {
      camera.layers.mask = cameraMask;
      raycaster.layers.mask = pickMask;
      controls.maxPhi = Math.PI * .495;
      controls.tPhi = Math.min(controls.tPhi, 1.35);
    }
  }

  // ---- Camera ------------------------------------------------------------
  function look(view: View) {
    if (view === "under" && !only) { isolate("barge"); apply(); render(); }
    const box = new THREE.Box3();
    for (const [id, m] of model.containers) if (only !== "container" || id === selected) {
      const { spec: c } = m;
      box.union(new THREE.Box3(V([c.x0, -4, c.z0]), V([c.x1, 5, c.z1])).translate(m.group.position));
    }
    // Fit the eight corners to the free part of the screen.
    const center = onHull(box.getCenter(new THREE.Vector3()));
    const dir = V(viewDir[view]).transformDirection(model.root.matrixWorld);
    // Looking straight down, turn the barge's long side across the screen.
    const flat = view === "top" ? V([0, 0, 1]).transformDirection(model.root.matrixWorld) : dir;
    const theta = Math.atan2(flat.x, flat.z);
    const side = new THREE.Vector3(Math.cos(theta), 0, -Math.sin(theta));
    const up = new THREE.Vector3().crossVectors(dir, side);
    const f = freeArea();
    const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const tanY = tan * f.h / innerHeight, tanX = tan * f.w / innerHeight;
    let dist = 0;
    for (let i = 0; i < 8; i++) {
      const p = onHull(V([i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z])).sub(center);
      dist = Math.max(dist, p.dot(dir) + Math.abs(p.dot(side)) / tanX, p.dot(dir) + Math.abs(p.dot(up)) / tanY);
    }
    fly(center, dir, dist * 1.12, theta);
    fitted = { view, w: f.w, h: f.h, radius: controls.tRadius, theta: controls.tTheta };
  }
  /** The last view, until someone moves the camera. It fits again when a panel opens or closes. */
  let fitted: { view: View; w: number; h: number; radius: number; theta: number } | null = null;
  function refit(f: { w: number; h: number }) {
    if (!fitted) return;
    if (fitted.radius !== controls.tRadius || fitted.theta !== controls.tTheta) fitted = null;
    else if (Math.abs(fitted.w - f.w) > 20 || Math.abs(fitted.h - f.h) > 20) look(fitted.view);
  }
  function fly(target: THREE.Vector3, dir: THREE.Vector3, radius: number, theta = Math.atan2(dir.x, dir.z)) {
    controls.tTarget.copy(target);
    controls.tRadius = radius;
    // The short way round
    const turn = Math.PI * 2;
    controls.tTheta = theta + Math.round((controls.theta - theta) / turn) * turn;
    controls.tPhi = Math.min(controls.maxPhi, Math.max(.01, Math.acos(THREE.MathUtils.clamp(dir.y, -1, 1))));
    document.querySelectorAll<HTMLElement>("#board-views-popover [data-cam]").forEach(b => {
      b.setAttribute("aria-pressed", "false");
    });
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      controls.target.copy(controls.tTarget);
      controls.radius = radius;
      controls.theta = controls.tTheta;
      controls.phi = controls.tPhi;
    }
  }
  /** Screen area that the panels leave free. */
  function freeArea() {
    let left = 0, right = innerWidth, bottom = innerHeight;
    const top = document.querySelector(".topbar")?.getBoundingClientRect().bottom ?? 0;
    for (const el of [panel, document.getElementById("drawer")!]) {
      if (el === panel ? !opened : el.classList.contains("collapsed")) continue;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || getComputedStyle(el).display === "none") continue;
      if (r.width > innerWidth * .7) bottom = Math.min(bottom, r.top);
      else if (r.left + r.width / 2 > innerWidth / 2) right = Math.min(right, r.left);
      else left = Math.max(left, r.right);
    }
    return { x: left, y: top, w: Math.max(80, right - left), h: Math.max(80, bottom - top) };
  }
  /** Keep the barge in the middle of the free area. */
  let shift = [0, 0], shown = "";
  function center(dt: number) {
    const f = opened ? freeArea() : null;
    if (f) refit(f);
    const want = f ? [innerWidth / 2 - (f.x + f.w / 2), innerHeight / 2 - (f.y + f.h / 2)] : [0, 0];
    const k = 1 - Math.exp(-8 * dt);
    shift = shift.map((v, i) => Math.abs(want[i] - v) < .5 ? want[i] : v + (want[i] - v) * k);
    const key = [...shift, innerWidth, innerHeight].join();
    if (key === shown) return;
    shown = key;
    if (shift[0] || shift[1]) camera.setViewOffset(innerWidth, innerHeight, shift[0], shift[1], innerWidth, innerHeight);
    else camera.clearViewOffset();
    sceneCtx.csm.updateFrustums();
  }

  // ---- Every frame -------------------------------------------------------
  let last = 0;
  const tmp = new THREE.Vector3();
  function update() {
    const now = performance.now();
    const dt = Math.min(1, (now - last) / 1000);
    last = now;
    const showing = inspector.showing() === BARGE;
    if (opened && !showing) closed();
    const [px, pz] = townXZToPierLocal(controls.target.x, controls.target.z);
    const off = Math.max(0, Math.abs(PLACE.x - BEAM / 2 - px) - BEAM / 2, Math.abs(PLACE.z + LENGTH / 2 - pz) - LENGTH / 2);
    const within = (r: typeof NEAR) => controls.radius < r.radius && off < r.off;
    if (!within(FAR)) {
      dismissed = false;
      if (opened && byZoom && !only && !placing) inspector.close();
    } else if (!opened && !dismissed && within(NEAR) && !inspector.showing() && !isBusy()) {
      byZoom = true;
      inspector.open({ inspKey: BARGE }, getCtx());
    }
    if (settleT < 1) {
      settleT = Math.min(1, settleT + dt / 1.6);
      const k = settleT * settleT * (3 - 2 * settleT);
      const mix = (from: Plane, to: Plane): Plane =>
        ({ a: from.a + (to.a - from.a) * k, b: from.b + (to.b - from.b) * k, c: from.c + (to.c - from.c) * k });
      plane = mix(settleFrom, goal);
      sidePlane = mix(sideFrom, sideGoal);
      model.settle(plane, sidePlane, flooded);
      water.setBarge(whole() ? plane : null);
    }
    const detail = controls.radius < 1500;
    for (const m of model.containers.values()) {
      m.fittings.visible = detail;
      for (const mesh of m.faces.values()) mesh.children[0].visible = detail;
    }
    center(dt);
    lamp.position.copy(camera.position);
    lamp.target.position.copy(controls.target);
    if (!opened) return;
    camera.updateMatrixWorld();
    moveUp(dt);
    for (const { el, at, visible } of [...fixed, ...markLabels]) {
      const on = visible() && (tmp.copy(at()).project(camera), tmp.z < 1);
      el.hidden = !on;
      if (on) el.style.transform = `translate(${((tmp.x + 1) / 2) * innerWidth}px, ${((1 - tmp.y) / 2) * innerHeight}px) translate(-50%, -50%)`;
    }
  }
  /** Work out where the barge will float, and ease it there. */
  function refloat() {
    unaided = floatRest(flooded, false);
    rest = joined ? floatRest(flooded) : unaided;
    sinks = rest === null;
    settleFrom = plane;
    sideFrom = sidePlane;
    goal = rest?.main ?? LEVEL;
    sideGoal = rest?.side ?? LEVEL;
    settleT = 0;
    apply();
  }

  // W A S D and the arrow keys already move the whole view. Q and E go down and up here.
  const held = new Set<string>();
  window.addEventListener("keydown", e => {
    if (!opened || e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement).closest?.("input,textarea,select")) return;
    if (e.code === "KeyE" || e.code === "KeyQ") held.add(e.code);
    if (e.key === "Escape" && placing) { placing = false; apply(); }
  });
  window.addEventListener("keyup", e => held.delete(e.code));
  window.addEventListener("blur", () => held.clear());
  function moveUp(dt: number) {
    const way = Number(held.has("KeyE")) - Number(held.has("KeyQ"));
    if (way) controls.tTarget.y = THREE.MathUtils.clamp(controls.tTarget.y + way * Math.max(8, controls.radius * .55) * dt, -20, 45);
  }

  function apply() {
    const alone = only === "container";
    const seeInside = alone || !show.deck || !show.hull || pull > .02;
    for (const [id, m] of model.containers) {
      const c = m.spec;
      m.group.visible = !alone || id === selected;
      m.group.position.set(alone ? 0 : ((c.x0 + c.x1) / 2 - 43.5) * .55 * pull, 0,
        alone ? 0 : ((c.z0 + c.z1) / 2 - 15) * 1.3 * pull);
      for (const [face, mesh] of m.faces) {
        const mat = (mesh.userData.steel ??= mesh.material) as THREE.MeshStandardMaterial;
        const wall = face.startsWith("bulk");
        const solid = face === "deck" ? show.deck : wall ? true : show.hull;
        // Hidden plates stay as a faint skin, so the shape still reads and can still be marked.
        const opacity = solid ? (wall && (!show.deck || !show.hull) ? .5 : 1) : .1;
        if (mat.transparent !== opacity < 1) { mat.transparent = opacity < 1; mat.needsUpdate = true; }
        mat.opacity = opacity;
        mat.depthWrite = opacity === 1;
        mesh.visible = !wall || seeInside;
        mesh.castShadow = !wall && opacity === 1;
        // A tap goes through a faint plate to what is behind it.
        mesh.userData.faint = opacity < .2;
        const on = opened && id === selected && !alone;
        mat.emissive.setHex(on ? 0x2e2000 : 0);
        ((mesh.children[0] as THREE.LineSegments).material as THREE.LineBasicMaterial).color.setHex(on ? 0xfbbf24 : 0x0b1724);
      }
      m.frames.visible = show.frames && seeInside;
      m.water.visible = flooded.has(id) && seeInside;
    }
    model.trim.visible = whole();
    model.surroundings.visible = around();
    model.side.visible = model.links.visible = joined;
    water.setBarge(whole() ? plane : null);
    water.mesh.visible = show.water;
    sizes.visible = opened && show.sizes && whole();
    labels.classList.toggle("placing", placing);
    canvas.style.cursor = placing ? "crosshair" : "";
    hint.hidden = !placing;
    for (const el of labels.querySelectorAll<HTMLElement>(".barge-num")) {
      el.classList.toggle("on", Number(el.dataset.container) === selected);
    }
  }

  // ---- Panel -------------------------------------------------------------
  function select(id: ContainerId | null) {
    selected = id;
    active = -1;
    if (!id && only === "container") isolate("barge");
    apply();
    render();
  }
  const render = () => {
    drawMarks();
    if (inspector.showing() === BARGE) inspector.refresh(getCtx());
  };
  function drawMarks() {
    for (const { el } of markLabels) el.remove();
    markLabels = marks.map((m, i) => {
      const l = label("barge-mark", letter(i), () => onHull(markPoint(m).add(offset(m.c))),
        () => only !== "container" || m.c === selected, () => { selected = m.c; active = i; apply(); render(); });
      l.el.setAttribute("aria-label", `Damage mark ${letter(i)}`);
      l.el.classList.toggle("on", i === active);
      return l;
    });
  }
  const markList = (filter: (m: Mark) => boolean) => {
    const items = marks.map((m, i) => ({ m, i })).filter(({ m }) => filter(m));
    return items.length ? `<div class="wb-stack"><h3>Damage marks</h3>${items.map(({ m, i }) =>
      btn(`${letter(i)} · ${esc(m.n || "Damage")}, container ${m.c}`, `data-mark="${i}"`)).join("")}</div>` : "";
  };
  function floatReport() {
    if (!flooded.size) return "";
    const list = [...flooded].sort();
    const title = `<h3>Floating with ${list.join(" and ")} flooded</h3>`;
    const button = btn(joined ? "Take the side barge away" : "Put the side barge back", `data-act="side"`);
    if (sinks) return `<div class="wb-stack">${title}<p class="wb-notice" data-kind="stop">The calculation finds no level where the barge can float${joined ? ", even with the side barge helping" : " without the side barge"}. It would sink at one end or roll over. The model stays level here.</p>${button}</div>`;
    const lean = Math.atan(goal.c) * 180 / Math.PI, tip = Math.atan(goal.b) * 180 / Math.PI;
    const way = [
      Math.abs(lean) >= .1 ? `${Math.abs(lean).toFixed(0)}° toward the ${lean > 0 ? "ferry" : "pier"} side` : "",
      Math.abs(tip) >= .5 ? `${Math.abs(tip).toFixed(0)}° toward the ${tip > 0 ? "sea" : "shore"} end` : "",
    ].filter(Boolean).join(" and ");
    const near = bargeStructure.openings.filter(o => !flooded.has(Number(o.compartment) as ContainerId) && aboveWater(goal, o.at) < 1);
    return `<div class="wb-stack">${title}<p>${way ? `Leans about ${way}.` : "Stays nearly level."} Deck corners, dry and now:</p>
      <table class="wb-table barge-corners">${bargeStructure.corners.map(c => {
        const y = aboveWater(goal, c.at);
        return `<tr class="${y < .5 ? "low" : ""}"><th>${c.name}</th><td>${feetInches(c.at[1])}</td><td>${feetInches(y)}</td></tr>`;
      }).join("")}</table>
      ${near.length ? `<p class="wb-notice" data-kind="stop">Water is within a foot of the hatch on container ${near.map(o => o.compartment).join(" and ")}, or over it. If that hatch leaks, more floods.</p>` : ""}
      ${sideReport()}${button}
      <p class="wb-small wb-muted">An estimate, good to a foot or two at the corners. It assumes an open hole, tight walls between containers, and a barge free to move on its piles. Measure the real corners and compare: a big difference can mean another container is taking water.</p></div>`;
  }
  /** What the side barge does for the main one. */
  function sideReport() {
    if (!rest?.side || !rest.chains) return "";
    const lift = chainLift();
    const taut = rest.chains.filter(t => Math.abs(t) > .05).length;
    const most = Math.max(...rest.chains.map((t, i) => Math.abs(t) * CHAIN / chains[i].drop));
    const [pier, near] = sideStructure.corners.map(c => aboveWater(rest!.side!, c.at));
    const low = bargeStructure.corners.map(c => ({ ...c, y: aboveWater(goal, c.at) })).sort((a, b) => a.y - b.y)[0];
    const title = "<h3>Side barge</h3>";
    if (!taut) return `${title}<p>All ${chains.length} chains hang slack, so it carries none of the main barge's weight here.</p>`;
    return `${title}<p>${taut === chains.length ? `All ${taut} chains are` : taut === 1 ? "One chain is" : `${taut} of ${chains.length} chains are`} taut. ${
      lift > 0 ? `The side barge holds up about <b>${tons(lift)}</b> of the main barge.` : `The main barge lifts its chained end with about <b>${tons(-lift)}</b>.`}
      The hardest-working chain pulls with about ${tons(most)}. Inches of length decide which one that is.
      The side barge's deck is ${height(near)} at the chains and ${height(pier)} at the pier end.</p>
      <p>${unaided ? `Without it, the lowest corner (${low.name.toLowerCase()}) would be ${height(aboveWater(unaided.main, low.at))}, not ${height(low.y)}.`
        : "<b>Without it, the calculation finds no level where the main barge can float.</b>"}</p>`;
  }
  const oneOf = (name: string, list: [string, string, boolean][], cols: number) =>
    `<div class="wb-choices barge-pick cols-${cols}">${list.map(([id, text, on]) =>
      `<button type="button" data-${name}="${id}" aria-pressed="${on}">${text}</button>`).join("")}</div>`;
  function viewRows() {
    return `<div class="wb-stack"><h3>Look from</h3><div class="barge-buttons">${(Object.keys(viewName) as View[])
        .map(v => btn(viewName[v], `data-view="${v}"`)).join("")}</div></div>
      <div class="wb-stack"><h3>Show</h3><div class="barge-buttons">${btn("Only the barge", `data-act="only" aria-pressed="${only !== ""}"`)}${
        (Object.keys(showName) as Show[]).map(s => btn(showName[s], `data-show="${s}" aria-pressed="${show[s]}"`)).join("")}</div>
      <div class="wb-range barge-pull"><span>Pull apart</span><output>${Math.round(pull * 100)}%</output>
        <input type="range" name="pull" aria-label="Pull apart" min="0" max="1" step="0.01" value="${pull}" ${only === "container" ? "disabled" : ""}></div></div>`;
  }
  const footer = `<p class="wb-small wb-muted"><a href="${bargeDrawings}" target="_blank" rel="noopener">Drawings (PDF)</a> · 2003 as-built sheet 35 and 2016 inspection</p>`;
  function homePanel() {
    const info = pierData.inspections[BARGE];
    return `<div class="wb-stack"><h3>Pick a container</h3>
        <p class="wb-small wb-muted">Top row is the pier side. Left is the shore end.</p>
        ${oneOf("container", containers.map(c => [String(c.id), `${c.id}${flooded.has(c.id) ? " · wet" : marks.some(m => m.c === c.id) ? " · marked" : ""}`, false]), 3)}
        ${btn("Mark damage", `data-kind="primary" data-act="place"`)}
        ${marks.length || flooded.size ? btn("Copy link to this", `data-act="copy"`) : ""}</div>
      ${markList(() => true)}
      ${floatReport()}
      ${viewRows()}
      ${show.findings ? `<div class="wb-stack"><h3>2016 inspection</h3><ol>${findings2016.map(f => `<li>${f.text}</li>`).join("")}</ol></div>` : ""}
      <dl class="wb-facts"><dt>Size</dt><dd>87' × 30', with a 40' × 16' side barge</dd><dt>Built</dt><dd>${info.built}</dd>
        <dt>Condition</dt><dd>${info.rating}</dd></dl>
      <p class="wb-small wb-muted">The numbers 1 to 6 are ours. The drawings don't number the containers. Q and E move the view down and up.</p>
      ${footer}`;
  }
  function containerPanel(id: ContainerId) {
    const c = container(id)!;
    const cubic = grossVolume(c) * FILL;
    const round = (n: number, to: number) => (Math.round(n / to) * to).toLocaleString("en-US");
    const old = findings2016.map((f, i) => ({ ...f, i })).filter(f => f.in === id);
    const shared = facesOf(c).filter(f => f.id.startsWith("bulk")).map(f => f.name.split(" ").pop()).sort();
    return `<div class="wb-stack"><button type="button" class="wb-link" data-act="home">‹ All containers</button>
      <h3>Container ${id}</h3><p>${c.name}</p>
      <div class="barge-buttons">
        ${btn(flooded.has(id) ? "Show dry" : "Show flooded", `data-act="flood"`)}
        ${btn("Show only this", `data-act="alone" aria-pressed="${only === "container"}"`)}
      </div>${btn("Mark damage", `data-kind="primary" data-act="place"`)}</div>
      ${markList(m => m.c === id)}
      ${floatReport()}
      <dl class="wb-facts">
        <dt>Size</dt><dd>${c.x1 - c.x0}' long × 15' wide, about 8' deep</dd>
        <dt>Position</dt><dd>${c.x0}' to ${c.x1}' from the shore end</dd>
        <dt>Shares walls with</dt><dd>${shared.join(" and ")}</dd>
        <dt>Deck hatch</dt><dd>${feetInches(c.hatch[0])} from the shore end, ${feetInches(c.hatch[1])} from the pier side</dd>
        ${c.pocket ? `<dt>Pile pocket</dt><dd>Pile ${c.pocket.pile} passes through this container</dd>` : ""}
        <dt>Holds when full</dt><dd>up to about ${round(cubic * 7.48, 1000)} gallons, or ${round(cubic * 64 / 2000, 5)} tons of seawater</dd>
      </dl>
      ${old.length ? `<div class="wb-stack"><h3>2016 inspection</h3><ol>${old.map(f => `<li value="${f.i + 1}">${f.text}</li>`).join("")}</ol></div>` : ""}
      ${viewRows()}
      <p class="wb-small wb-muted">Wall positions and depth are scaled from the drawings, not written on them. The two elevations disagree on depth: about 7' or 8'. Capacity uses 8' and leaves out about 15% for concrete ballast, frames and trapped air. Frame shape follows the typical section, but its spacing is assumed. Measure before cutting steel.</p>${footer}`;
  }
  function readout(m: Mark) {
    const p = pointOnFace(container(m.c)!, m.f, m.a, m.b);
    const water = `${feetInches(Math.abs(p[1]))} ${p[1] >= 0 ? "above" : "below"}`;
    const now = aboveWater(goal, p);
    return axesOf(m.f).map(a => `${axisLabel[a]}: <b>${feetInches(measure(p)[a])}</b><br>`).join("") +
      `<b>${water}</b> the normal waterline` +
      (flooded.size && !sinks ? `<br>As flooded: <b>${height(now)}</b>` : "");
  }
  function markPanel(m: Mark) {
    const face = facesOf(container(m.c)!).find(f => f.id === m.f)!;
    const [a, b] = axesOf(m.f);
    return `<div class="wb-stack"><button type="button" class="wb-link" data-act="container">‹ Container ${m.c}</button>
      <h3>Mark ${letter(active)}</h3><p>Container ${m.c}, ${face.name.toLowerCase()}</p>
      <label class="wb-field">What is it?<input name="note" maxlength="200" value="${esc(m.n)}" placeholder="Hole, crack, thin plate…"></label>
      <div class="wb-pair">${([[a, "a", m.a], [b, "b", m.b]] as const).map(([axis, key, v]) =>
        `<label class="wb-field">${axisLabel[axis]} (ft)<input name="${key}" type="number" inputmode="decimal" step="0.1" value="${v.toFixed(1)}"></label>`).join("")}</div>
      <p class="barge-readout">${readout(m)}</p>
      <div class="barge-buttons">${btn("Zoom to mark", `data-act="zoom"`)}${btn("Remove mark", `data-kind="danger" data-act="remove"`)}</div>
      ${btn("Copy link to this", `data-kind="primary" data-act="copy"`)}
      <p class="wb-small wb-muted">If you taped the location on site, type the numbers here and the mark moves. The waterline is the design one, for a dry barge.</p></div>
      ${viewRows()}`;
  }

  async function copy(button: HTMLElement) {
    const url = shareUrl();
    try {
      await navigator.clipboard.writeText(url);
      button.textContent = "Link copied";
    } catch {
      const field = document.createElement("input");
      field.readOnly = true;
      field.value = url;
      field.setAttribute("aria-label", "Link to this");
      button.replaceWith(field);
      field.select();
    }
  }
  function zoomTo(m: Mark) {
    const c = container(m.c)!;
    const out: Record<FaceId, Vec3> = {
      deck: [-.3, 1, .6], bottom: [-.3, -1, .5], side: [-.35, .25, c.z0 ? 1 : -1],
      end: [c.x0 ? 1 : -1, .3, .4], bulkX0: [1, .5, .3], bulkX1: [-1, .5, .3], bulkZ: [.2, .5, c.z0 ? 1 : -1],
    };
    // The pier, the water and the seabed are in the way below the waterline.
    if (m.f === "bottom" && !only) isolate("barge");
    apply();
    render();
    fly(onHull(markPoint(m).add(offset(m.c))), V(out[m.f]).normalize().transformDirection(model.root.matrixWorld), 24);
  }

  body.addEventListener("click", e => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("button");
    if (!b || !opened) return;
    const { view, show: part, act, mark, container: picked } = b.dataset;
    if (view) look(view as View);
    if (picked) select(Number(picked) as ContainerId);
    if (part) { show[part as Show] = !show[part as Show]; apply(); render(); }
    if (mark) { active = Number(mark); selected = marks[active].c; apply(); render(); }
    if (act === "home") select(null);
    if (act === "container") { active = -1; render(); }
    if (act === "only") { isolate(only ? "" : "barge"); apply(); render(); }
    if (act === "alone") { isolate(only === "container" ? "" : "container"); apply(); render(); look("corner"); }
    if (act === "flood" && selected) {
      if (!flooded.delete(selected)) { flooded.add(selected); show.deck = false; }
      save(); refloat(); render();
    }
    if (act === "side") { joined = !joined; save(); refloat(); render(); }
    if (act === "place") { placing = !placing; apply(); }
    if (act === "copy") void copy(b);
    if (act === "zoom") zoomTo(marks[active]);
    if (act === "remove") { marks.splice(active, 1); active = -1; save(); apply(); render(); }
  });
  body.addEventListener("input", e => {
    const input = e.target as HTMLInputElement;
    if (!opened || input.name !== "pull") return;
    pull = input.valueAsNumber;
    input.closest(".wb-range")!.querySelector("output")!.textContent = `${Math.round(pull * 100)}%`;
    apply();
  });
  body.addEventListener("change", e => {
    const input = e.target as HTMLInputElement;
    const m = marks[active];
    if (!opened || !m || !["note", "a", "b"].includes(input.name)) return;
    if (input.name === "note") m.n = input.value.trim();
    else {
      const v = input.valueAsNumber;
      if (!Number.isFinite(v)) { input.value = m[input.name as "a" | "b"].toFixed(1); return; }
      // Keep typed values on this plate.
      const next = { ...m, [input.name]: v };
      const back = measure(pointOnFace(container(m.c)!, m.f, next.a, next.b));
      const [a, b] = axesOf(m.f);
      m.a = back[a];
      m.b = back[b];
      // Update in place: rebuilding the panel here would steal focus from the next field.
      input.value = m[input.name as "a" | "b"].toFixed(1);
      body.querySelector(".barge-readout")!.innerHTML = readout(m);
    }
    save();
  });

  // ---- Opening, clicking and closing -------------------------------------
  /** A click on the barge in the 3D view. */
  function clicked(p: InspectorPayload) {
    const { container: id, face } = (p.hitObject?.userData ?? {}) as { container?: ContainerId; face?: FaceId };
    if (!id || !face) { placing = false; return; }
    selected = id;
    active = -1;
    if (placing) {
      const at = p.hitObject!.worldToLocal(p.hitPoint!.clone());
      const taped = measure([at.x, at.y, at.z]);
      const [a, b] = axesOf(face);
      marks.push({ c: id, f: face, a: taped[a], b: taped[b], n: "" });
      active = marks.length - 1;
      placing = false;
      save();
    }
  }
  let seen: InspectorPayload | null = null;
  inspector.registerHandler(BARGE, payload => {
    const first = !opened;
    if (first) {
      opened = true;
      labels.hidden = false;
      panel.classList.add("barge-sheet");
      // A phone has room for one panel.
      if (small() && !document.getElementById("drawer")!.classList.contains("collapsed")) document.getElementById("btn-collapse")!.click();
      load();
    }
    if (payload !== seen) {
      seen = payload;
      if (payload.hitObject) {
        const wasFar = controls.radius > FAR.radius;
        byZoom = false;
        clicked(payload);
        if (first && wasFar) { selected = null; look("corner"); }
      }
      apply();
      drawMarks();
    }
    // A tide update must not replace a field that someone is typing in.
    const typing = !first && body.contains(document.activeElement) && document.activeElement!.matches("input");
    const html = active >= 0 ? markPanel(marks[active]) : selected ? containerPanel(selected) : homePanel();
    return { title: "Steel Ferry Barge", html, keep: typing };
  }, address);

  function closed() {
    opened = false;
    fitted = null;
    dismissed = true;
    byZoom = false;
    seen = null;
    selected = null;
    active = -1;
    pull = 0;
    placing = false;
    // Hidden labels stay hidden the next time the controls open.
    show = { ...plain, labels: show.labels };
    labels.hidden = true;
    panel.classList.remove("barge-sheet");
    clearTimeout(following);
    if (only) isolate("");
    apply();
  }
  apply();
  // The water stops at the hull, wherever the barge is.
  const corner = (x: number, z: number) => pierLocalXZToTown(PLACE.x - z, PLACE.z + x);
  water.placeBarge(corner(0, 0), corner(1, 0), corner(0, 1));
  water.setBarge(LEVEL);

  return {
    open(at) {
      if (inspector.showing() !== BARGE) inspector.open({ inspKey: BARGE }, getCtx());
      byZoom = false;
      load(at);
      drawMarks();
      if (flooded.size) show.deck = false;
      apply();
      render();
      look("corner");
      window.twinAddress?.set(address());
    },
    update,
    alone: () => only !== "",
  };
}
