import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { buildBarge } from "./bargeModel";
import {
  axesOf, axisLabel, container, containers, deckY, decodeMarks, encodeMarks, facesOf, feetInches,
  findings2016, grossVolume, measure, piles, pointOnFace,
  type ContainerId, type FaceId, type Mark, type Vec3,
} from "./bargeShape";
import type { FocusHandle } from "./index";
import "./focus.css";

const STORE = "macmillan.focus.ferryBarge.marks";
const DRAWINGS = `${import.meta.env.BASE_URL}data/pier/drawings/steel-ferry-barge.pdf`;
const V = (p: Vec3) => new THREE.Vector3(...p);

type View = "corner" | "top" | "ferry" | "pier" | "under";
const viewDir: Record<View, Vec3> = {
  corner: [-.55, .62, .9], top: [0, 1, .001], ferry: [0, .12, 1], pier: [0, .12, -1], under: [-.35, -.75, .7],
};
const viewName: Record<View, string> = {
  corner: "Corner", top: "Top", ferry: "Ferry side", pier: "Pier side", under: "Underneath",
};
type Show = "deck" | "hull" | "frames" | "sea" | "surroundings" | "findings" | "sizes";
const showName: Record<Show, string> = {
  deck: "Deck", hull: "Hull sides", frames: "Frames", sea: "Water", surroundings: "Piles & gangways",
  findings: "2016 inspection", sizes: "Sizes",
};

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export function mount(host: HTMLElement, close: () => void): FocusHandle {
  host.innerHTML = `
    <div class="fv-stage"></div>
    <div class="fv-labels"></div>
    <header class="fv-head">
      <button type="button" class="fv-close" aria-label="Close and go to the pier">✕</button>
      <div><h1>Steel Ferry Barge</h1><p>87' × 30' · six containers</p></div>
      <button type="button" data-act="full" hidden>Full screen</button>
    </header>
    <aside class="fv-panel" aria-label="Details"></aside>
    <div class="fv-bar">
      <div class="fv-row" role="group" aria-label="Look from">${(Object.keys(viewName) as View[])
        .map(v => `<button type="button" data-view="${v}">${viewName[v]}</button>`).join("")}</div>
      <div class="fv-row" role="group" aria-label="Show or hide">${(Object.keys(showName) as Show[])
        .map(s => `<button type="button" data-show="${s}">${showName[s]}</button>`).join("")}</div>
      <label class="fv-row fv-pull">Pull apart <input type="range" min="0" max="1" step="0.01" value="0"></label>
    </div>
    <p class="fv-hint" role="status" hidden></p>`;
  const $ = <T extends HTMLElement>(s: string) => host.querySelector<T>(s)!;
  const stage = $(".fv-stage"), labels = $(".fv-labels"), panel = $(".fv-panel"), hint = $(".fv-hint");

  // preserveDrawingBuffer is off, so draw only when something changes.
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  stage.append(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0a1a2b);
  scene.add(new THREE.HemisphereLight(0xe8f3ff, 0x4a5a6a, 1.9));
  const sun = new THREE.DirectionalLight(0xffffff, 2.1);
  const camera = new THREE.PerspectiveCamera(38, 1, 1, 1500);
  sun.position.set(-60, 120, 90);
  scene.add(camera, sun);
  const lamp = new THREE.DirectionalLight(0xffffff, .8);
  camera.add(lamp);
  const model = buildBarge();
  scene.add(model.root);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.minDistance = 4;
  controls.maxDistance = 420;
  controls.screenSpacePanning = true;

  // ---- State -------------------------------------------------------------
  const show: Record<Show, boolean> = {
    deck: true, hull: true, frames: true, sea: true, surroundings: true, findings: false, sizes: false,
  };
  let selected: ContainerId | null = null;
  let alone = false;
  let pull = 0;
  let placing = false;
  let active = -1;
  const flooded = new Set<ContainerId>();
  let marks: Mark[] = [];
  let fromLink = false;

  /** Marks live in this browser and after the #, which is never sent to a server. */
  function load() {
    fromLink = /^#(marks|wet)=/.test(location.hash);
    let text = location.hash.slice(1);
    if (!fromLink) try { text = localStorage.getItem(STORE) ?? ""; } catch { /* Private window */ }
    const params = new URLSearchParams(text);
    marks = decodeMarks(params.get("marks") ?? "");
    flooded.clear();
    for (const id of (params.get("wet") ?? "").split("")) {
      const c = container(Number(id));
      if (c) flooded.add(c.id);
    }
  }
  load();
  function save() {
    // Editing someone else's link must not replace this browser's own marks.
    if (!fromLink) try { localStorage.setItem(STORE, hash()); } catch { /* Private window */ }
    const url = new URL(location.href);
    url.hash = hash();
    history.replaceState(history.state, "", url);
  }
  const hash = () => [
    marks.length ? "marks=" + encodeMarks(marks) : "",
    flooded.size ? "wet=" + [...flooded].sort().join("") : "",
  ].filter(Boolean).join("&");
  /** Leaves out settings that belong to this window, such as WoodBlock's frame options. */
  function shareUrl() {
    const url = new URL(location.pathname, location.origin);
    url.searchParams.set("focus", "ferryBarge");
    url.hash = hash();
    return url.href;
  }
  const markPoint = (m: Mark) => V(pointOnFace(container(m.c)!, m.f, m.a, m.b));

  // ---- Labels ------------------------------------------------------------
  interface Label { el: HTMLElement; at: () => THREE.Vector3; visible: () => boolean }
  let fixed: Label[] = [];
  let markLabels: Label[] = [];
  const offset = (id: ContainerId | undefined) => id ? model.containers.get(id)!.group.position : new THREE.Vector3();
  function label(cls: string, text: string, at: () => THREE.Vector3, visible: () => boolean, click?: () => void): Label {
    const el = document.createElement(click ? "button" : "span");
    if (click) { (el as HTMLButtonElement).type = "button"; el.onclick = click; }
    el.className = "fv-label " + cls;
    el.textContent = text;
    labels.append(el);
    return { el, at, visible };
  }
  const whole = () => !alone;
  for (const c of containers) {
    const l = label("fv-num", String(c.id), () =>
      V([(c.x0 + c.x1) / 2, deckY((c.x0 + c.x1) / 2) + .4, (c.z0 + c.z1) / 2]).add(offset(c.id)),
      () => whole(), () => select(c.id));
    l.el.setAttribute("aria-label", `Container ${c.id}: ${c.name}`);
    l.el.dataset.container = String(c.id);
    fixed.push(l);
  }
  for (const p of piles) fixed.push(label("fv-tag", p.id, () => V([p.x, 24.5, p.z]), () => show.surroundings && whole() && pull < .02));
  findings2016.forEach((f, i) => fixed.push(label("fv-found", String(i + 1), () => V(f.at).add(offset(f.in)),
    () => show.findings && (whole() ? f.in !== undefined || pull < .02 : f.in === selected))));
  const size = (text: string, a: Vec3, b: Vec3) => {
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([V(a), V(b)]),
      new THREE.LineBasicMaterial({ color: 0xfde68a, depthTest: false }));
    line.renderOrder = 5;
    sizes.add(line);
    fixed.push(label("fv-size", text, () => V(a).add(V(b)).multiplyScalar(.5), () => sizes.visible));
  };
  const sizes = new THREE.Group();
  scene.add(sizes);
  size("87'", [0, 5, 41], [87, 5, 41]);
  size("29' (scaled)", [0, 5, 33], [29, 5, 33]);
  size("29' (scaled)", [29, 5, 33], [58, 5, 33]);
  size("29' (scaled)", [58, 5, 33], [87, 5, 33]);
  size("30'", [91, 5, 0], [91, 5, 30]);
  size("4' above water", [-1.5, 0, 31.5], [-1.5, 4, 31.5]);
  size("5' above water", [88.5, 0, 31.5], [88.5, 5, 31.5]);
  size("about 4' below (scaled)", [-1.5, -4, 31.5], [-1.5, 0, 31.5]);

  // ---- Camera ------------------------------------------------------------
  let tween: { t: number; from: [THREE.Vector3, THREE.Vector3]; to: [THREE.Vector3, THREE.Vector3] } | null = null;
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  function bounds(): THREE.Box3 {
    const b = new THREE.Box3();
    for (const [id, m] of model.containers) if (!alone || id === selected) {
      const { spec: c } = m;
      b.union(new THREE.Box3(V([c.x0, -4, c.z0]), V([c.x1, 5, c.z1])).translate(m.group.position));
    }
    return b;
  }
  function look(view: View) {
    const b = bounds();
    const center = b.getCenter(new THREE.Vector3());
    const dir = V(viewDir[view]).normalize();
    // Fit the eight corners to the free part of the screen.
    const side = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), dir).normalize();
    const up = new THREE.Vector3().crossVectors(dir, side);
    const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const free = freeArea();
    const tanY = tanV * free.h / innerH, tanX = tanV * free.w / innerH;
    let dist = 0;
    for (let i = 0; i < 8; i++) {
      const p = new THREE.Vector3(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).sub(center);
      dist = Math.max(dist, p.dot(dir) + Math.abs(p.dot(side)) / tanX, p.dot(dir) + Math.abs(p.dot(up)) / tanY);
    }
    fly(center.clone().addScaledVector(dir, dist * 1.12), center);
  }
  function fly(pos: THREE.Vector3, target: THREE.Vector3) {
    if (calm.matches) {
      camera.position.copy(pos);
      controls.target.copy(target);
      tween = null;
    } else tween = { t: 0, from: [camera.position.clone(), controls.target.clone()], to: [pos, target] };
    draw();
  }
  let innerW = 1, innerH = 1;
  /** Screen area not covered by the header, panel and toolbar. */
  function freeArea() {
    const r = host.getBoundingClientRect(), p = panel.getBoundingClientRect(), bar = $(".fv-bar").getBoundingClientRect();
    const beside = p.width < r.width * .7;
    const top = $(".fv-head").getBoundingClientRect().bottom - r.top;
    const right = beside ? p.left - r.left : r.width;
    const bottom = Math.min(bar.top, beside ? Infinity : p.top) - r.top;
    return { x: 0, y: top, w: Math.max(80, right), h: Math.max(80, bottom - top) };
  }
  function resize() {
    innerW = Math.max(1, host.clientWidth);
    innerH = Math.max(1, host.clientHeight);
    renderer.setSize(innerW, innerH);
    camera.aspect = innerW / innerH;
    const f = freeArea();
    camera.setViewOffset(innerW, innerH, innerW / 2 - (f.x + f.w / 2), innerH / 2 - (f.y + f.h / 2), innerW, innerH);
    draw();
  }

  // ---- Drawing -----------------------------------------------------------
  let frame = 0;
  let last = 0;
  function draw() { if (!frame) frame = requestAnimationFrame(tick); }
  const tmp = new THREE.Vector3();
  function tick(now: number) {
    frame = 0;
    const dt = Math.min(.05, (now - last) / 1000);
    last = now;
    if (tween) {
      tween.t = Math.min(1, tween.t + dt / .6);
      const k = 1 - (1 - tween.t) ** 3;
      camera.position.lerpVectors(tween.from[0], tween.to[0], k);
      controls.target.lerpVectors(tween.from[1], tween.to[1], k);
      if (tween.t === 1) tween = null;
      draw();
    }
    controls.update();
    renderer.render(scene, camera);
    for (const { el, at, visible } of [...fixed, ...markLabels]) {
      const on = visible() && (tmp.copy(at()).project(camera), tmp.z < 1);
      el.hidden = !on;
      if (on) el.style.transform = `translate(${((tmp.x + 1) / 2) * innerW}px, ${((1 - tmp.y) / 2) * innerH}px) translate(-50%, -50%)`;
    }
  }
  controls.addEventListener("change", draw);

  function apply() {
    for (const [id, m] of model.containers) {
      const c = m.spec;
      m.group.visible = !alone || id === selected;
      m.group.position.set(alone ? 0 : ((c.x0 + c.x1) / 2 - 43.5) * .55 * pull, 0,
        alone ? 0 : ((c.z0 + c.z1) / 2 - 15) * 1.3 * pull);
      for (const [face, mesh] of m.faces) {
        const mat = mesh.material as THREE.MeshStandardMaterial;
        const wall = face.startsWith("bulk");
        const solid = face === "deck" ? show.deck : wall ? true : show.hull;
        // Hidden plates stay as a faint skin, so the shape still reads and can still be marked.
        const opacity = solid ? (wall && (!show.deck || !show.hull) ? .5 : 1) : .1;
        if (mat.transparent !== opacity < 1) { mat.transparent = opacity < 1; mat.needsUpdate = true; }
        mat.opacity = opacity;
        mat.depthWrite = opacity === 1;
        const on = id === selected && !alone;
        mat.emissive.setHex(on ? 0x2e2000 : 0);
        ((mesh.children[0] as THREE.LineSegments).material as THREE.LineBasicMaterial).color.setHex(on ? 0xfbbf24 : 0x0b1724);
      }
      m.frames.visible = show.frames;
      m.water.visible = flooded.has(id);
    }
    model.trim.visible = !alone && pull < .02;
    model.surroundings.visible = show.surroundings && !alone && pull < .02;
    model.sea.visible = show.sea && !alone;
    sizes.visible = show.sizes && !alone && pull < .02;
    for (const b of host.querySelectorAll<HTMLElement>("[data-show]")) b.setAttribute("aria-pressed", String(show[b.dataset.show as Show]));
    for (const b of host.querySelectorAll<HTMLElement>(".fv-num")) b.classList.toggle("on", Number(b.dataset.container) === selected);
    $<HTMLInputElement>(".fv-pull input").disabled = alone;
    host.classList.toggle("fv-placing", placing);
    hint.hidden = !placing;
    hint.textContent = "Tap the spot on the steel. Drag to turn the barge first if you need to.";
    draw();
  }

  // ---- Panel -------------------------------------------------------------
  function select(id: ContainerId | null) {
    selected = id;
    active = -1;
    if (!id && alone) { alone = false; look("corner"); }
    apply();
    render();
  }
  function render() {
    for (const { el } of markLabels) el.remove();
    markLabels = marks.map((m, i) => {
      const l = label("fv-mark", String.fromCharCode(65 + i % 26), () => markPoint(m).add(offset(m.c)),
        () => whole() || m.c === selected, () => { selected = m.c; active = i; apply(); render(); });
      l.el.setAttribute("aria-label", `Damage mark ${String.fromCharCode(65 + i % 26)}`);
      l.el.classList.toggle("on", i === active);
      return l;
    });
    panel.innerHTML = active >= 0 ? markPanel(marks[active]) : selected ? containerPanel(selected) : homePanel();
    resize();
  }
  const markList = (filter: (m: Mark) => boolean) => {
    const items = marks.map((m, i) => ({ m, i })).filter(({ m }) => filter(m));
    return items.length ? `<h3>Damage marks</h3><ul class="fv-list">${items.map(({ m, i }) =>
      `<li><button type="button" data-mark="${i}"><b>${String.fromCharCode(65 + i % 26)}</b> ${esc(m.n || "Damage")}, container ${m.c}</button></li>`).join("")}</ul>` : "";
  };
  const footer = `<p class="fv-note"><a href="${DRAWINGS}" target="_blank" rel="noopener">Drawings (PDF)</a> · 2003 as-built sheet 35 and 2016 inspection</p>`;
  function homePanel() {
    return `<h2>Pick a container</h2>
      <div class="fv-map" aria-label="Containers seen from above"><span>Pier side</span>${containers.map(c =>
        `<button type="button" data-container="${c.id}" class="${marks.some(m => m.c === c.id) ? "hurt" : ""}" aria-label="Container ${c.id}: ${c.name}">${c.id}</button>`).join("")}
        <span>Ferry side</span></div>
      <p class="fv-ends"><span>◀ Shore end</span><span>Sea end ▶</span></p>
      <button type="button" class="fv-main" data-act="place">Mark damage</button>
      ${marks.length || flooded.size ? `<button type="button" data-act="copy">Copy link with marks</button>` : ""}
      ${markList(() => true)}
      ${show.findings ? `<h3>2016 inspection</h3><ol>${findings2016.map(f => `<li>${f.text}</li>`).join("")}</ol>` : ""}
      <p class="fv-note">The numbers 1 to 6 are ours. The drawings don't number the containers.</p>${footer}`;
  }
  function containerPanel(id: ContainerId) {
    const c = container(id)!;
    const cubic = grossVolume(c);
    const round = (n: number, to: number) => (Math.round(n / to) * to).toLocaleString("en-US");
    const old = findings2016.map((f, i) => ({ ...f, i })).filter(f => f.in === id);
    const shared = facesOf(c).filter(f => f.id.startsWith("bulk")).map(f => f.name.split(" ").pop()).sort();
    return `<button type="button" class="fv-back" data-act="home">‹ All containers</button>
      <h2>Container ${id}</h2><p>${c.name}</p>
      <div class="fv-actions">
        <button type="button" data-act="alone" aria-pressed="${alone}">${alone ? "Show whole barge" : "Show only this"}</button>
        <button type="button" data-act="flood" aria-pressed="${flooded.has(id)}">${flooded.has(id) ? "Show dry" : "Show flooded"}</button>
        <button type="button" class="fv-main" data-act="place">Mark damage</button>
      </div>
      ${markList(m => m.c === id)}
      <dl>
        <dt>Size</dt><dd>${c.x1 - c.x0}' long × 15' wide, about 8' deep</dd>
        <dt>Position</dt><dd>${c.x0}' to ${c.x1}' from the shore end</dd>
        <dt>Shares walls with</dt><dd>${shared.join(" and ")}</dd>
        <dt>Deck hatch</dt><dd>${feetInches(c.hatch[0])} from the shore end, ${feetInches(c.hatch[1])} from the pier side</dd>
        ${c.pocket ? `<dt>Pile pocket</dt><dd>Pile ${c.pocket.pile} passes through this container</dd>` : ""}
        <dt>Holds when full</dt><dd>up to about ${round(cubic * 7.48, 1000)} gallons, or ${round(cubic * 64 / 2000, 5)} tons of seawater</dd>
      </dl>
      ${old.length ? `<h3>2016 inspection</h3><ol>${old.map(f => `<li value="${f.i + 1}">${f.text}</li>`).join("")}</ol>` : ""}
      <p class="fv-note">Wall positions and depth are scaled from the drawings, not written on them. The two elevations disagree on depth: about 7' or 8'. Capacity uses 8' and doesn't subtract frames or ballast. Frame shape follows the typical section, but its spacing is assumed. Measure before cutting steel.</p>${footer}`;
  }
  function readout(m: Mark) {
    const p = pointOnFace(container(m.c)!, m.f, m.a, m.b);
    const water = `${feetInches(Math.abs(p[1]))} ${p[1] >= 0 ? "above" : "below"}`;
    return axesOf(m.f).map(a => `${axisLabel[a]}: <b>${feetInches(measure(p)[a])}</b><br>`).join("") +
      `<b>${water}</b> the normal waterline`;
  }
  function markPanel(m: Mark) {
    const face = facesOf(container(m.c)!).find(f => f.id === m.f)!;
    const [a, b] = axesOf(m.f);
    return `<button type="button" class="fv-back" data-act="container">‹ Container ${m.c}</button>
      <h2>Mark ${String.fromCharCode(65 + active % 26)}</h2><p>Container ${m.c}, ${face.name.toLowerCase()}</p>
      <label class="fv-field">What is it?<input name="note" maxlength="200" value="${esc(m.n)}" placeholder="Hole, crack, thin plate…"></label>
      <div class="fv-pair">${([[a, "a", m.a], [b, "b", m.b]] as const).map(([axis, key, v]) =>
        `<label class="fv-field">${axisLabel[axis]} (ft)<input name="${key}" type="number" inputmode="decimal" step="0.1" value="${v.toFixed(1)}"></label>`).join("")}</div>
      <p class="fv-readout">${readout(m)}</p>
      <div class="fv-actions">
        <button type="button" data-act="zoom">Zoom to mark</button>
        <button type="button" class="fv-main" data-act="copy">Copy link with marks</button>
        <button type="button" data-act="remove">Remove mark</button>
      </div>
      <p class="fv-note">If you taped the location on site, type the numbers here and the mark moves. The waterline is the design one, for a dry barge.</p>`;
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
      field.setAttribute("aria-label", "Link with marks");
      button.replaceWith(field);
      field.select();
    }
  }
  function zoomTo(m: Mark) {
    const p = markPoint(m).add(offset(m.c));
    const c = container(m.c)!;
    const out: Record<FaceId, Vec3> = {
      deck: [-.3, 1, .6], bottom: [-.3, -1, .5], side: [-.35, .25, c.z0 ? 1 : -1],
      end: [c.x0 ? 1 : -1, .3, .4], bulkX0: [1, .5, .3], bulkX1: [-1, .5, .3], bulkZ: [.2, .5, c.z0 ? 1 : -1],
    };
    fly(p.clone().addScaledVector(V(out[m.f]).normalize(), 24), p);
  }

  host.addEventListener("click", e => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("button");
    if (!b) return;
    const { view, show: layer, act, mark } = b.dataset;
    if (view) look(view as View);
    if (layer) { show[layer as Show] = !show[layer as Show]; apply(); if (layer === "findings") render(); }
    if (b.parentElement?.classList.contains("fv-map")) select(Number(b.dataset.container) as ContainerId);
    if (mark) { active = Number(mark); selected = marks[active].c; apply(); render(); }
    if (act === "home") select(null);
    if (act === "container") { active = -1; render(); }
    if (act === "alone") { alone = !alone; apply(); render(); look("corner"); }
    if (act === "flood" && selected) { flooded.has(selected) ? flooded.delete(selected) : flooded.add(selected); if (flooded.has(selected)) show.deck = false; save(); apply(); render(); }
    if (act === "place") { placing = !placing; apply(); }
    if (act === "copy") void copy(b);
    if (act === "zoom") zoomTo(marks[active]);
    if (act === "remove") { marks.splice(active, 1); active = -1; save(); apply(); render(); }
    if (act === "full") void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});
    if (b.classList.contains("fv-close")) close();
  });
  panel.addEventListener("change", e => {
    const input = e.target as HTMLInputElement;
    const m = marks[active];
    if (!m) return;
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
    }
    save();
    // Update in place: rebuilding the panel here would steal focus from the next field.
    if (input.name !== "note") {
      input.value = m[input.name as "a" | "b"].toFixed(1);
      panel.querySelector(".fv-readout")!.innerHTML = readout(m);
    }
    draw();
  });
  $<HTMLInputElement>(".fv-pull input").oninput = e => { pull = Number((e.target as HTMLInputElement).value); apply(); };

  // ---- Tapping the model -------------------------------------------------
  const ray = new THREE.Raycaster();
  let down: [number, number] | null = null;
  const canvas = renderer.domElement;
  canvas.addEventListener("pointerdown", e => { down = e.isPrimary ? [e.clientX, e.clientY] : null; tween = null; });
  canvas.addEventListener("pointerup", e => {
    if (!down || !e.isPrimary || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return;
    down = null;
    const r = canvas.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), camera);
    const plates = [...model.containers.values()].filter(m => m.group.visible).flatMap(m => [...m.faces.values()]);
    // A faint plate lets the tap through to what is behind it, unless nothing else is there.
    const hits = ray.intersectObjects(plates, false);
    const hit = hits.find(h => ((h.object as THREE.Mesh).material as THREE.Material).opacity > .2) ?? hits[0];
    if (!hit) return;
    const { container: id, face } = hit.object.userData as { container: ContainerId; face: FaceId };
    if (!placing) return select(id);
    const p = hit.object.worldToLocal(hit.point.clone());
    const at = measure([p.x, p.y, p.z]);
    const [a, b] = axesOf(face);
    marks.push({ c: id, f: face, a: at[a], b: at[b], n: "" });
    placing = false;
    selected = id;
    active = marks.length - 1;
    save();
    apply();
    render();
  });

  const full = $("[data-act=full]");
  full.hidden = !document.fullscreenEnabled;
  const onFull = () => { full.textContent = document.fullscreenElement ? "Exit full screen" : "Full screen"; };
  document.addEventListener("fullscreenchange", onFull);
  onFull();
  const onHash = () => { load(); active = -1; apply(); render(); };
  window.addEventListener("hashchange", onHash);
  const watcher = new ResizeObserver(resize);
  watcher.observe(host);

  apply();
  render();
  camera.position.set(-60, 90, 130);
  controls.target.set(43.5, 0, 15);
  const wait = calm.matches;
  look("corner");
  if (!wait && tween) { (tween as { t: number }).t = .5; }
  $(".fv-close").focus();

  return {
    destroy() {
      cancelAnimationFrame(frame);
      frame = -1;
      watcher.disconnect();
      document.removeEventListener("fullscreenchange", onFull);
      window.removeEventListener("hashchange", onHash);
      controls.dispose();
      scene.traverse(o => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        for (const mat of [m.material].flat()) mat?.dispose();
      });
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
