import { conditions, replayDates, validDay } from "../sim/daySamples";
import { openWorld } from "./world";
import { convertElevation, formatElev, lonLatToTownXZ, pierLocalXZToTown, pierPoint, toNavd88 } from "../core/coords";
import type { AssetExposureData, BuildingRecord, Datum, FloodManifest, PierData, RoadSegment, SearchIndexEntry } from "../core/types";
import { readView, viewDatasetChanged, viewUrl, type PublicView } from "../core/viewState";
import { buildingThreshold, exposureLabel, parcelIndex, summarizeExposure } from "../sim/exposure";
import type { MapSession } from "./meeting";
import { mountShoreline } from "./shoreline";
import { initProfile } from "./profile";

type Point = [number, number];
type Infra = { features: { properties: { asset_id: string; name: string; system: string };
  geometry: { type: "Point"; coordinates: Point } | { type: "LineString"; coordinates: Point[] } }[] };

async function file(path: string) {
  const r = await fetch(import.meta.env.BASE_URL + "data/" + path);
  if (!r.ok) throw Error(path + " unavailable");
  return r;
}
async function json<T>(path: string): Promise<T> { return (await file(path)).json(); }

async function loadMap() {
  const [pier, roads, exposure, manifest, entries, districts, assets] = await Promise.all([
    json<PierData>("pier/macmillan_pier.json"), json<{segments: RoadSegment[]}>("roads/roads.json"),
    json<AssetExposureData>("flood/asset_exposure.json"), json<FloodManifest>("flood/manifest.json"),
    json<SearchIndexEntry[]>("buildings/search_index.json"),
    json<{neighborhoods: {file:string}[]}>("buildings/manifest.json"),
    Promise.all(["points", "lines"].map(kind => json<Infra>("pier/infra_" + kind + ".geojson"))),
  ]);
  const [districtsData, base] = await Promise.all([
    Promise.all(districts.neighborhoods.map(d => json<{buildings: BuildingRecord[]}>("buildings/" + d.file))),
    Promise.all((["town", "core"] as const).map(async id => {
      const grid = manifest.grids[id];
      const dem = new Int16Array(await (await file("flood/dem_" + id + ".bin")).arrayBuffer());
      const raster = document.createElement("canvas");
      raster.width = grid.nx;
      raster.height = grid.nz;
      const ctx = raster.getContext("2d")!;
      const image = ctx.createImageData(grid.nx, grid.nz);
      for (let i = 0; i < dem.length; i++) {
        image.data.set(dem[i] > 0 ? [217,221,197,255] : [87,151,176,255], i*4);
      }
      ctx.putImageData(image,0,0);
      return {grid,raster};
    })),
  ]);
  const buildings = districtsData.flatMap(d => d.buildings);
  // The standard search index groups multiple structures under one address.
  // Preserve individual structure IDs so an inspection link can identify any one.
  const indexed = new Set(entries.map(entry => entry[0]));
  for (const b of buildings) if (!indexed.has(b.id)) {
    entries.push([b.id, b.addr || "Unaddressed building",
      [b.useDesc, b.locId].filter(Boolean).join(" · "), b.cx, b.groundNavd88Ft, b.cz, b.neighborhood ?? ""]);
  }
  for (const asset of assets.flatMap(a => a.features)) {
    const g = asset.geometry;
    const [lon, lat] = g.type === "Point" ? g.coordinates : g.coordinates[Math.floor(g.coordinates.length/2)];
    const [x,z] = lonLatToTownXZ(lon, lat);
    const p = asset.properties;
    entries.push(["infra:" + p.asset_id, p.name, p.system + " · public inventory", x, 0, z, "pier"]);
  }
  entries.unshift(["cam:overview", "MacMillan Pier", "Provincetown Harbor", 325, 10, 240, "pier"]);
  const ryder = roads.segments.find(r => r.name === "Ryder Street");
  if (ryder) {
    const [x,z,y] = ryder.pts[Math.floor(ryder.pts.length/2)];
    entries.unshift(["road:ryder", "Ryder Street", "Waterfront comparison", x,y,z,"center"]);
  }
  return {pier, roads, exposure, manifest, entries, buildings, base};
}

export async function openMap(session?: MapSession) {
  const modal = document.createElement("dialog");
  modal.id = "waterfront-map";
  modal.setAttribute("aria-label", "Provincetown waterfront map");
  modal.innerHTML = `<aside>
    <h2>Provincetown · 2D</h2>
    <small class="network"></small>
    <div class="strip"><button id="recover">Try 3D</button><button id="world-2d" disabled>World</button><button id="pier-map">Pier</button>
      <button id="ryder-map">Ryder Street</button></div>
    <p class="meeting-error" role="status">Loading map…</p>
    <input type="search" aria-label="Find an address or asset" placeholder="Find an address or asset">
    <div class="hits"></div>
    <output id="map-selection">Select a building or search by address.</output>
    <select id="map-structure" aria-label="Structure on this parcel" hidden></select>
    <div class="strip"><button aria-label="Zoom in" id="zoom-in">＋</button><button aria-label="Zoom out" id="zoom-out">−</button>
    <small>North ↑ · Drag or use arrow keys</small></div>
    <label>Simulated water · ft <select id="map-datum" aria-label="Vertical datum"><option>NAVD88</option><option>MLW</option><option>MLLW</option></select>
    <input aria-label="Exact water level" type="number" step=".01" id="map-level"></label>
    <input aria-label="Water level" type="range" min="-15" max="35" step=".01">
    <div class="strip"><button id="map-nine">+9.50 NAVD88</button>
    <label>Rain <input id="map-rain" type="number" min="0" max="6" step=".5"> in/h</label></div>
    <select id="map-project" aria-label="Proposed barrier"><option value="">No project</option></select>
    <output id="map-results"></output>
    <small>Orange = exposed · ✓ = exposure removed · dashed = proposal. Screening estimates only. Shoreline approximated at 0 ft NAVD88.</small>
    <output id="map-replay"></output><div id="map-section"></div><div id="map-shore"></div>
    <button id="map-share">Copy public view</button><input class="link" readonly aria-label="Public view" hidden>
    <small>3D orbit and engineering tools require WebGL 2. Map elevations are terrain estimates, not surveyed floors. Flood cells are 31.25 ft in the core and 62.5 ft beyond.</small>
  </aside><canvas tabindex="0" aria-label="North-up waterfront. Pan with arrows and zoom with plus or minus."></canvas>`;
  document.body.append(modal);
  modal.oncancel = event => event.preventDefault();
  modal.onkeydown = event => event.stopPropagation();
  modal.showModal();
  const get = <T extends HTMLElement = HTMLElement>(selector: string) => modal.querySelector<T>(selector)!;
  const pack = document.getElementById("meeting-pack")!;
  get("aside").append(pack);
  const status = get(".meeting-error");
  const shoreline = mountShoreline(get("#map-shore"));
  const network = () => get(".network").textContent = navigator.onLine
    ? "2D mode · WebGL unavailable or paused" : "Offline · Live observations unavailable";
  const listeners = new AbortController();
  for (const name of ["online","offline"]) window.addEventListener(name, network, { signal: listeners.signal });
  network();
  const url = new URL(location.href);
  const initial = session?.initial ?? readView();
  const view: PublicView = {
    // Preserve supported 3D settings when a link is opened on a 2D-only device.
    mode: initial?.mode, sky: initial?.sky, visibility: initial?.visibility,
    captured: initial?.captured, section: initial?.section,
    target: initial ? [...initial.target] : [100,10,170], tide: initial?.tide ?? 4.35,
    scenarios: initial?.scenarios ?? [], rain: initial?.rain ?? 0, datum: initial?.datum ?? "NAVD88",
    feature: initial?.feature, flood: initial?.flood ?? "connected",
    orbit: initial?.orbit ? [...initial.orbit] : [1550,0,0.1],
  };
  const replay = initial?.replay as {day?: string; second?: number} | undefined;
  if (replay && typeof replay.day === "string" && replayDates.includes(replay.day) &&
      typeof replay.second === "number" && replay.second >= 0 && replay.second <= 86400) {
    const {day, second} = replay;
    view.replay = {day, second};
    const output = get("#map-replay");
    output.textContent = "Loading paused harbor day…";
    void fetch(import.meta.env.BASE_URL+"data/replay/"+day+".json", {signal:listeners.signal})
      .then(response => response.json()).then(data => {
        if (!validDay(data, day)) throw Error();
        output.textContent = "Paused replay · KPVC wind and sky · " + conditions(data, second).description +
          ". Flood simulation uses the separate water level above.";
      }).catch(() => { output.textContent = "Replay unavailable. Refresh the meeting copy."; });
  }
  const asset = url.searchParams.get("asset");
  if (asset && !initial && /^[\w.-]{1,90}$/.test(asset)) view.feature = "infra:" + asset;
  let observer: ResizeObserver | undefined;
  const recover = get<HTMLButtonElement>("#recover");
  let sectionSnapshot = (): unknown => initial?.section;
  recover.onclick = async () => {
    view.section = sectionSnapshot();
    recover.disabled = true;
    status.textContent = "Checking 3D availability…";
    try {
      if (session) await session.recover(view);
      else {
        const gl = document.createElement("canvas").getContext("webgl2");
        if (!gl) throw Error("WebGL 2 remains unavailable. Enable hardware acceleration in Chrome.");
        gl.getExtension("WEBGL_lose_context")?.loseContext();
        location.replace(viewUrl(view));
        return;
      }
      shoreline.dispose();
      observer?.disconnect();
      listeners.abort();
      document.getElementById("explore-tools")!.append(pack);
      modal.close();
      modal.remove();
    } catch (error) {
      recover.disabled = false;
      status.textContent = String(error);
      recover.focus();
    }
  };
  const {pier,roads,exposure,manifest,entries,buildings,base} = await loadMap();
  if (!modal.isConnected) return;
  status.textContent = initial && viewDatasetChanged(initial)
    ? "The public dataset has changed since this link was created. Results use the current data."
    : !initial && url.searchParams.has("view") ? "Invalid shared view. Showing the pier." : "";
  const canvas = get<HTMLCanvasElement>("canvas");
  const ctx = canvas.getContext("2d")!;
  shoreline.restore((initial?.replay as { shore?: unknown } | undefined)?.shore);
  const profile = initProfile(get("#map-section"),pier,view.tide,view.datum!);
  sectionSnapshot = profile.snapshot;
  if (initial?.section) {
    profile.restore(initial.section);
  }
  const index = new Map(entries.map(e => [e[0],e]));
  const level = get<HTMLInputElement>("#map-level");
  const slider = get<HTMLInputElement>("input[type=range]");
  const rain = get<HTMLInputElement>("#map-rain");
  const datum = get<HTMLSelectElement>("#map-datum");
  const project = get<HTMLSelectElement>("#map-project");
  const search = get<HTMLInputElement>("input[type=search]");
  const all = manifest.scenarios.map(s => s.id);
  for (const s of manifest.scenarios) project.add(new Option("Proposed · " + s.shortName, s.id));
  project.add(new Option("All projects", "all"));
  if (view.scenarios.length > 1 && view.scenarios.length < all.length) {
    project.add(new Option("Approximate combination (2–3 projects)", "approx"));
  }
  project.value = view.scenarios.length === all.length ? "all" : view.scenarios.length > 1 ? "approx" : view.scenarios[0] ?? "";
  rain.value = String(view.rain);
  datum.value = view.datum!;
  let summary = summarizeExposure(exposure,view.tide,view.scenarios,view.rain,view.flood);
  const deck = pier.bents.map(b => pierLocalXZToTown(b.xw,b.zw))
    .concat([...pier.bents].reverse().map(b => pierLocalXZToTown(...pierPoint(b.s,b.width,pier.meta.curve))));
  const head = pier.tBents.map(b=>pierLocalXZToTown(b.x,b.zStart))
    .concat([...pier.tBents].reverse().map(b=>pierLocalXZToTown(b.x,b.zEnd)));
  function scale() { return Math.max(1, canvas.height) / Math.max(1, view.orbit![0]); }
  function path(points: number[][]) {
    ctx.beginPath();
    for (const [x,z] of points) ctx.lineTo(x,z);
  }
  function draw() {
    const [x,,z] = view.target;
    const k = scale();
    const dx = canvas.width/(2*k), dz = canvas.height/(2*k);
    ctx.setTransform(k,0,0,k,canvas.width/2-x*k,canvas.height/2-z*k);
    ctx.fillStyle = "#253e4d";
    ctx.fillRect(x-dx,z-dz,dx*2,dz*2);
    for (const {grid:g,raster} of base) ctx.drawImage(raster,g.xMin,g.zMin,g.xMax-g.xMin,g.zMax-g.zMin);
    ctx.strokeStyle = "#fffce9";
    for (const road of roads.segments) {
      path(road.pts);
      ctx.lineWidth = Math.max(1/k,road.widthFt);
      ctx.stroke();
    }
    ctx.fillStyle = "#725744";
    for (const pts of [deck,head]) { path(pts); ctx.fill(); }
    for (const b of buildings) {
      if (Math.abs(b.cx-x)>dx+300 || Math.abs(b.cz-z)>dz+300) continue;
      path(b.ring);
      ctx.fillStyle = summary.flooded.has(b.id) ? "#cf4a0b" : summary.changed.has(b.id) ? "#008678" : "#566272";
      ctx.fill();
      if (summary.changed.has(b.id)) {
        ctx.fillStyle = "#fff";
        ctx.font = `${12/k}px sans-serif`;
        ctx.fillText("✓",b.cx-5/k,b.cz+4/k);
      }
    }
    ctx.strokeStyle = "#602995";
    ctx.lineWidth = 4/k;
    ctx.setLineDash([8/k,5/k]);
    for (const s of manifest.scenarios) if (view.flood === "connected" && view.scenarios.includes(s.id)) {
      for (const line of s.polylines) { path(line); ctx.stroke(); }
    }
    ctx.setLineDash([]);
    const selected = index.get(view.feature ?? "");
    if (selected) {
      ctx.beginPath();
      ctx.arc(selected[3],selected[5],12/k,0,Math.PI*2);
      ctx.strokeStyle = "#ffde45";
      ctx.stroke();
    }
  }
  const structure = get<HTMLSelectElement>("#map-structure");
  const parcels = parcelIndex(exposure);
  structure.onchange = () => {
    const entry = index.get(structure.value);
    if (entry) select(entry);
  };
  function inspect() {
    structure.hidden = true;
    const entry = index.get(view.feature ?? "");
    if (!entry) {
      if (view.feature) get("#map-selection").textContent = "Selection unavailable in this dataset.";
      return;
    }
    const b = exposure.buildings.find(b => b.id === entry[0]);
    const fmt = (value:number) => formatElev(value,view.datum!);
    const ids = b?.locId ? parcels.get(b.locId) ?? [] : [];
    const count = ids.length;
    if (count > 1 && b) {
      if (structure.value !== b.id) {
        structure.replaceChildren(...ids.map(id => new Option(id, id)));
        structure.value = b.id;
      }
      structure.hidden = false;
    }
    const exposed = summary.flooded.has(entry[0]);
    const status = b && view.flood === "connected" ?
      exposureLabel(exposed, exposed || summary.changed.has(b.id), buildingThreshold(b,view.scenarios) <= view.tide) :
      exposed ? "Exposed" : "Not flagged";
    const threshold = b && view.flood === "connected" ?
      `\nModeled coastal threshold · ${fmt(b.minReach)} → ${fmt(buildingThreshold(b,view.scenarios))}` : "";
    get("#map-selection").textContent = entry[1] + "\n" + entry[2] + (b ?
      `\n${b.id} · ${count ? count + " on parcel" : "No parcel match"}\nGround ${fmt(b.groundNavd88Ft)} · ${status}${threshold}` : "");
  }
  function update() {
    level.value = convertElevation(view.tide,view.datum!).toFixed(2);
    slider.value = String(view.tide);
    slider.setAttribute("aria-valuetext",formatElev(view.tide,view.datum!));
    summary = summarizeExposure(exposure,view.tide,view.scenarios,view.rain,view.flood);
    const {baseline:a,project:b} = summary;
    get("#map-results").textContent =
      (view.flood === "connected" ? "Townwide · baseline → selected" : view.flood + " · No barrier effects") +
      `\nBuildings ${a.buildings.toLocaleString()} → ${b.buildings.toLocaleString()} · road segments ${a.roads} → ${b.roads}` +
      `\nParcels ${a.parcels} → ${b.parcels} · unvalued buildings ${a.unmatched} → ${b.unmatched}` +
      `\nAssessed value of affected parcels $${a.value.toLocaleString()} → $${b.value.toLocaleString()}\nSource · ${manifest.generatedAt.slice(0,10)}`;
    profile.update(view.tide,view.datum!);
    inspect();
    draw();
  }
  function select(entry: SearchIndexEntry) {
    view.target = [entry[3],entry[4],entry[5]];
    view.feature = entry[0];
    view.orbit![0] = entry[0] === "cam:overview" ? 1550 : entry[0] === "road:ryder" ? 1150 : 410;
    get(".hits").replaceChildren();
    search.value = "";
    inspect();
    draw();
  }
  get<HTMLButtonElement>("#world-2d").disabled = false;
  get("#world-2d").onclick = async () => {
    modal.close();
    try {
      const destination = await openWorld();
      if (!destination) return;
      const local = destination.view;
      if (local === "pier" || destination.approachPier) select(index.get("cam:overview")!);
      else {
        view.target = [local.x,0,local.z];
        view.feature = undefined;
        structure.hidden = true;
        view.orbit![0] = local.radius;
        get("#map-selection").textContent = "Select a building or search by address.";
        draw();
      }
      destination.reveal?.();
    } finally {
      if (modal.isConnected && !modal.open) modal.showModal();
    }
  };
  get("#pier-map").onclick = () => select(index.get("cam:overview")!);
  get("#ryder-map").onclick = () => select(index.get("road:ryder") ?? entries.find(e=>/ryder/i.test(e[1]))!);
  search.oninput = () => {
    const q = search.value.trim().toLowerCase();
    const matches = q ? entries.filter(e => [e[1],e[2],e[0]].join(" ").toLowerCase().includes(q)).slice(0,30) : [];
    get(".hits").replaceChildren(...matches.map(entry => {
      const button = document.createElement("button");
      button.textContent = entry[1] + " · " + entry[0];
      button.onclick = () => select(entry);
      return button;
    }));
    if (q && !matches.length) get(".hits").textContent = "No matching public features.";
  };
  search.onkeydown = event => { if (event.key === "Enter") get(".hits").querySelector("button")?.click(); };
  function zoom(factor: number) { view.orbit![0] = Math.max(90, Math.min(36000,view.orbit![0]*factor)); draw(); }
  get("#zoom-in").onclick = () => zoom(.75);
  get("#zoom-out").onclick = () => zoom(1.35);
  canvas.onwheel = event => { event.preventDefault(); zoom(event.deltaY > 0 ? 1.15 : 1/1.15); };
  function pan(dx:number,dz:number) {
    view.target[0] = Math.max(-20000, Math.min(12000, view.target[0]+dx/scale()));
    view.target[2] = Math.max(-14000, Math.min(12000, view.target[2]+dz/scale()));
    draw();
  }
  canvas.onkeydown = e => {
    if (e.key === "+" || e.key === "=") zoom(.75);
    if (e.key === "-") zoom(1.35);
    if (e.key.startsWith("Arrow")) pan(e.key==="ArrowLeft"?-75:e.key==="ArrowRight"?75:0,
      e.key==="ArrowUp"?-75:e.key==="ArrowDown"?75:0);
  };
  let px = 0, pz = 0, moved = 0;
  canvas.onpointerdown = e => {
    canvas.setPointerCapture(e.pointerId);
    px = e.clientX; pz = e.clientY; moved = 0;
  };
  canvas.onpointermove = e => {
    if (!canvas.hasPointerCapture(e.pointerId)) return;
    moved += Math.hypot(px-e.clientX,pz-e.clientY);
    pan(px-e.clientX,pz-e.clientY);
    px=e.clientX; pz=e.clientY;
  };
  canvas.onpointerup = e => {
    if (moved > 6) return;
    const x = view.target[0]+(e.offsetX-canvas.width/2)/scale();
    const z = view.target[2]+(e.offsetY-canvas.height/2)/scale();
    let nearest = Math.max(16/scale(),35);
    let hit: SearchIndexEntry | undefined;
    for (const entry of entries) {
      const d = Math.hypot(entry[3]-x,entry[5]-z);
      if (d < nearest) { nearest=d; hit=entry; }
    }
    if (hit) select(hit);
  };
  function tide(value:number) {
    if (Number.isFinite(value)) view.tide = Math.max(-15,Math.min(35, Math.round(value*100)/100));
    view.flood = "connected";
    update();
  }
  datum.onchange = () => { view.datum = datum.value as Datum; update(); };
  level.onchange = () => tide(toNavd88(level.valueAsNumber,view.datum!));
  slider.oninput = () => tide(slider.valueAsNumber);
  rain.onchange = () => { view.rain = Math.max(0,Math.min(6,Number(rain.value))); rain.value = String(view.rain); update(); };
  get("#map-nine").onclick = () => tide(9.5);
  project.onchange = () => {
    view.scenarios = project.value === "all" ? all : project.value === "approx" ? initial!.scenarios :
      all.filter(id=>id===project.value);
    update();
  };
  get("#map-share").onclick = async () => {
    view.section = profile.snapshot();
    const link = get<HTMLInputElement>(".link");
    link.value = viewUrl(view).href;
    link.hidden = false;
    try { await navigator.clipboard.writeText(link.value); status.textContent = "Link copied."; }
    catch { link.select(); }
  };
  observer = new ResizeObserver(() => {
    canvas.width = canvas.clientWidth;
    canvas.height = canvas.clientHeight;
    draw();
  });
  observer.observe(canvas);
  if (!initial && view.feature && index.has(view.feature)) select(index.get(view.feature)!);
  update();
}
