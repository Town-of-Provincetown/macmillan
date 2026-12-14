import * as THREE from "three";
import { formatElev } from "../core/coords";
import type { BuildingRecord, ScenarioId } from "../core/types";
import { buildingThreshold, exposureLabel, parcelIndex } from "../sim/exposure";
import { PlaybackClock } from "../sim/playbackClock";
import { exercise, exerciseAt } from "../sim/stormExercise";
import type { AppController } from "./controls";

export function installFloodComparison(app: AppController) {
  const { floodEngine: flood, env, state, townBuildings, inspector } = app;
  const panel = document.createElement("section");
  panel.id = "flood-comparison";
  panel.className = "section";
  panel.style.cssText = "font-size:12px;line-height:1.45;overflow-wrap:anywhere";
  panel.innerHTML = `
    <div class="section-title">Compare proposed projects</div>
    <div class="preset-row-4">
      <button class="mini-btn" id="compare-base">Baseline</button>
      <button class="mini-btn" id="compare-ryder">Ryder</button>
      <button class="mini-btn" id="compare-all">All four</button>
      <button class="mini-btn" id="compare-dry">No rain</button>
    </div>
    <label>Individual proposal
      <select id="compare-single" style="width:100%;min-height:40px"><option value="">Choose one…</option></select>
    </label>
    <div>Connected surge · ft NAVD88</div>
    <div class="preset-row-4" style="grid-template-columns:repeat(3,1fr)">
      <button class="mini-btn" id="compare-level" data-level="9.5">+9.50</button>
      <button class="mini-btn" data-level="13.5">+13.50</button>
      <button class="mini-btn" data-level="14">+14.00</button>
    </div>
    <p id="compare-counts"></p>
    <div id="compare-legend">Amber/red · exposed in both cases. Mint · baseline only. Raised lines · proposals.</div>
    <div class="section-title">Trace a property</div>
    <div id="compare-property" role="status"></div>
    <button class="mini-btn" id="compare-threshold" disabled>Set water to selected threshold</button>
    <label id="parcel-label" hidden>Choose a structure on this parcel
      <select style="width:100%" id="parcel-building"></select>
    </label>
    <details><summary>How to read this model</summary>
      Building centers sample 31.25 ft core or 62.5 ft outer cells. The threshold also accounts for modeled ground.
      An illustrative cyan line follows connected cells at the threshold. Rain can pool independently.
      The model cannot establish surveyed floor levels, arrival times, safe routes or actual damage.
    </details>
    <details id="exercise-panel"><summary>Simulated storm exercise</summary>
      <p>Synthetic water levels, modeled exposure and hypothetical barriers. No observed storm or weather record.
      Live pinning stops during replay. Rain and weather remain user settings.</p>
      <output id="exercise-time"></output>
      <input id="exercise-index" type="range" min="0" max="${exercise.samples.length-1}" step="1" value="0"
        aria-label="Exercise time in six-minute steps" style="width:100%">
      <div class="preset-row-4">
        <button class="mini-btn" id="exercise-reset">Reset</button>
        <button class="mini-btn" id="exercise-back">−6 min</button>
        <button class="mini-btn" id="exercise-play">Play</button>
        <button class="mini-btn" id="exercise-next">+6 min</button>
      </div>
      <label>Speed <select id="exercise-rate"><option value="180">½×</option><option selected value="360">1×</option><option value="720">2×</option></select></label>
      · 1× plays six hours in a minute
    </details>`;
  document.getElementById("simulate-tools")!.append(panel);
  for (const button of panel.querySelectorAll("button")) button.style.minHeight = "40px";
  const get = <T extends HTMLElement = HTMLElement>(id: string) => panel.querySelector<T>("#" + id)!;
  const select = get<HTMLSelectElement>("parcel-building");
  const assets = new Map(flood.exposure.buildings.map(b => [b.id, b]));
  const parcels = parcelIndex(flood.exposure);
  const single = get<HTMLSelectElement>("compare-single");
  for (const spec of flood.manifest.scenarios) single.add(new Option(spec.name, spec.id));
  const atThreshold = get<HTMLButtonElement>("compare-threshold");

  const path = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({
    color: 0x27ecff, depthTest: false, depthWrite: false, transparent: true,
  }));
  path.visible = false;
  path.renderOrder = 900;
  path.userData.noExport = true;
  app.sceneCtx.scene.add(path);
  let selected: BuildingRecord | null = null;
  let lastPath: [number,number][] = [];
  function selectBuilding(id: string) {
    const b = townBuildings.getById(id);
    if (b) inspector.open({ inspKey: "townBuilding", customData: b }, state);
  }
  select.onchange = () => selectBuilding(select.value);
  window.addEventListener("property-selection", event => {
    const building = (event as CustomEvent<BuildingRecord | null>).detail;
    if (building?.id !== selected?.id) {
      selected = building;
      const ids = selected?.locId ? parcels.get(selected.locId) ?? [] : [];
      get("parcel-label").hidden = ids.length < 2;
      select.replaceChildren(...ids.map(id => new Option(id, id)));
      select.value = selected?.id ?? "";
    }
    property();
  });

  function property() {
    const info = get("compare-property");
    path.visible = false;
    if (!selected || !assets.has(selected.id) || state.floodMode !== "connected") atThreshold.disabled = true;
    if (!selected) {
      info.textContent = "Search for an address or select a building.";
      return;
    }
    const b = assets.get(selected.id);
    if (!b) { info.textContent = "No exposure match."; return; }
    const count = b.locId ? parcels.get(b.locId)?.length : 0;
    const ground = formatElev(b.groundNavd88Ft, state.datum);
    const label = (selected.addr || b.id) + " · " + (count ? count + " structure(s) on parcel" : "no parcel match");
    if (state.floodMode !== "connected") {
      info.textContent = label + ". Switch to Connected for threshold and path.";
      return;
    }
    const threshold = buildingThreshold(b, state.activeScenarios);
    const telemetry = flood.getBuildingTelemetry(selected);
    const status = telemetry ? exposureLabel(telemetry.mitigatedFlooded, telemetry.baselineFlooded,
      threshold <= state.waterLevelNAVD88) : "";
    atThreshold.disabled = threshold < -15 || threshold > 35;
    atThreshold.onclick = () => setLevel(threshold);
    const points = flood.traceBuilding(selected);
    if (points.length > 1) {
      if (points !== lastPath) {
        path.geometry.dispose();
        path.geometry = new THREE.BufferGeometry().setFromPoints(points.map(([x,z]) => new THREE.Vector3(x, 0, z)));
        lastPath = points;
      }
      path.position.y = state.waterLevelNAVD88 + 1;
      path.visible = true;
    }
    const message = `${label}. ${status}. Ground ${ground}. Surge threshold ${formatElev(b.minReach, state.datum)} → ${formatElev(threshold, state.datum)}. ` +
      (path.visible ? "Cyan · illustrative coastal connection." : state.waterLevelNAVD88 < threshold ?
        "Below coastal threshold." : "No confirmed path to display.");
    if (info.textContent !== message) info.textContent = message;
  }

  function unpin() {
    app.solarAnalysis.pause();
    if (env.isLivePinned()) env.setLivePinned(false);
    state.livePinned = false;
  }
  const compare = (ids: ScenarioId[]) => {
    pause();
    unpin();
    app.impactScorecard.setCollapsed(false);
    void app.applyScenarios(ids);
  };
  get("compare-base").onclick = () => compare([]);
  get("compare-ryder").onclick = () => compare(["ryder_dune"]);
  get("compare-all").onclick = () => compare(flood.manifest.scenarios.map(s => s.id));
  single.onchange = () => compare(single.value ? [single.value as ScenarioId] : []);
  get("compare-dry").onclick = () => { void app.applyRainfall(0); };
  function setLevel(level: number) {
    pause();
    unpin();
    app.applyTideNAVD88(level, "Connected surge");
  }
  for (const button of panel.querySelectorAll<HTMLButtonElement>("[data-level]")) {
    button.onclick = () => setLevel(Number(button.dataset.level));
  }

  const clock = new PlaybackClock((exercise.samples.length - 1) * exercise.intervalSec, 360);
  const slider = get<HTMLInputElement>("exercise-index");
  const play = get("exercise-play");
  const output = get("exercise-time");
  let timer = 0;
  let index = -1;
  function pause() {
    clock.pause();
    window.clearInterval(timer);
    play.textContent = "Play";
  }
  function leave() {
    pause();
    index = -1;
    output.textContent = "Exercise paused outside the simulation.";
  }
  function apply(i: number) {
    const sample = exerciseAt(i);
    if (!sample) {
      leave();
      output.textContent = "Sample unavailable. Playback stopped.";
      return;
    }
    if (index < 0) {
      window.dispatchEvent(new Event("storm-replay-start"));
      unpin();
      env.applyDateIso(exercise.startUTC.slice(0,10));
    }
    index = i;
    slider.value = String(i);
    output.textContent = sample.label + " · " + sample.tide.toFixed(2) + " ft NAVD88";
    // This January exercise runs 09:00–15:00 EST.
    env.applySun(9 + i * exercise.intervalSec / 3600);
    app.applyTideNAVD88(sample.tide, "Simulated exercise");
  }
  function seek(i: number) {
    pause();
    clock.seek(i * exercise.intervalSec);
    apply(clock.second / exercise.intervalSec);
  }
  slider.oninput = () => seek(slider.valueAsNumber);
  get("exercise-reset").onclick = () => seek(0);
  get("exercise-next").onclick = () => seek(slider.valueAsNumber + 1);
  get("exercise-back").onclick = () => seek(slider.valueAsNumber - 1);
  get<HTMLSelectElement>("exercise-rate").onchange = event => {
    clock.rate = Number((event.target as HTMLSelectElement).value);
  };
  play.onclick = () => {
    if (clock.playing) return pause();
    clock.play();
    apply(Math.floor(clock.second / exercise.intervalSec));
    play.textContent = "Pause";
    timer = window.setInterval(() => {
      const i = Math.floor(clock.update() / exercise.intervalSec);
      if (i !== index) apply(i);
      if (!clock.playing) pause();
    }, 100);
  };
  window.addEventListener("harbor-replay-start", leave);
  window.addEventListener("storm-replay-pause", pause);
  document.getElementById("btn-live")?.addEventListener("click", leave);
  document.addEventListener("visibilitychange", () => { if (document.hidden) pause(); });

  function render() {
    const sc = flood.getLastScorecard();
    const connected = sc.floodMode === "connected";
    if (index >= 0 && (!connected || exercise.samples[index] !== sc.waterLevelNAVD88)) leave();
    get("compare-legend").hidden = !connected || sc.activeScenarios.length === 0;
    single.value = sc.activeScenarios.length === 1 ? sc.activeScenarios[0] : "";
    single.disabled = !connected;
    for (const [id, pressed] of [
      ["compare-base", !sc.activeScenarios.length],
      ["compare-ryder", single.value === "ryder_dune"],
      ["compare-all", sc.activeScenarios.length === 4],
    ] as const) {
      const button = get<HTMLButtonElement>(id);
      button.disabled = !connected;
      button.setAttribute("aria-pressed", String(connected && pressed));
      button.classList.toggle("active", connected && pressed);
    }
    const names = sc.activeScenarios.map(id => flood.scenarios.getSpecById(id)?.name).join(", ");
    const scenario = sc.activeScenarios.length === 4 ? "All four" : sc.activeScenarios.length > 1 ? "Approximation · " + names : names;
    const money = (amount: number) => "$" + amount.toLocaleString("en-US");
    get("compare-counts").textContent = connected ?
      `Townwide at ${sc.waterLevelNAVD88.toFixed(2)} ft NAVD88 · baseline → ${scenario || "baseline"} · ${sc.rainfallInHr} in/hr rain. ` +
      `${sc.baselineFloodedBuildings} → ${sc.floodedBuildings} structures, ${sc.baselineFloodedRoadSegs} → ${sc.floodedRoadSegs} road segments. ` +
      `Assessed value of affected parcels · ${money(sc.baselineExposedValUsd)} → ${money(sc.exposedValUsd)}. ` +
      `${sc.baselineUnmatchedBuildings} → ${sc.unmatchedBuildings} unmatched structures. Screening only.`
      : "MC-FRM probability layers exclude project effects. Choose Connected to compare.";
    property();
  }
  flood.onFloodChange(render);
  render();
  return {
    snapshot() {
      if (index < 0 && !selected) return undefined;
      return { building: selected?.id, utc: index >= 0 ? exerciseAt(index)?.utc : undefined };
    },
    restore(value: unknown) {
      if (!value || typeof value !== "object") return;
      const { building, utc } = value as {building?: unknown; utc?: unknown};
      if (typeof building === "string" && assets.has(building)) selectBuilding(building);
      if (typeof utc === "number" && state.floodMode === "connected") {
        const i = (utc - Date.parse(exercise.startUTC)) / (exercise.intervalSec * 1000);
        if (exerciseAt(i)?.tide === state.waterLevelNAVD88) {
          get<HTMLDetailsElement>("exercise-panel").open = true;
          seek(i);
        }
      }
    },
  };
}
