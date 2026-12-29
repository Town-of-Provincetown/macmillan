import { layers, readView } from "../core/viewState";
import { readScenario, scenarioCode, START, type Scenario } from "../core/scenarioCode";
import { MARINE_WIND_PRESETS } from "../sim/marineOps";
import type { MarineWindPresetId } from "../core/types";
import type { AppController } from "./controls";
import { setPlace } from "./place";

// Opens what the address asks for: an asset, a scenario, or an old shared view.
// While a scenario is on screen, WoodBlock's address follows it.

type Restore = Record<"section" | "comparison", { restore(value: unknown): unknown }>;

function layerCheckbox(id: string) {
  return document.querySelector<HTMLInputElement>(`#layer-list input[data-layer="${id}"]`);
}

function notice(text: string) {
  const note = document.createElement("button");
  note.type = "button";
  note.style.cssText = "position:fixed;bottom:12%;left:50%;transform:translateX(-50%);background:#0a2336;color:white;padding:12px;z-index:500;border-radius:10px";
  note.textContent = text + " · Dismiss";
  note.onclick = () => note.remove();
  document.body.append(note);
}

/** The scenario addresses. Call open() with the part of the address after scenarios/. */
function scenarios(app: AppController) {
  const { state, env, marineOps } = app;
  const windButton = (preset: MarineWindPresetId) =>
    document.querySelector<HTMLElement>(`#marine-wind-presets [data-wind-preset="${preset}"]`)!;
  let opening = 0;
  let timer = 0;

  function current(): Scenario {
    const live = env.isLivePinned() && state.floodMode === "connected";
    const chosen = !live && marineOps.state.windPreset !== "live";
    return {
      live, level: live || state.floodMode !== "connected" ? NaN : state.waterLevelNAVD88, rain: state.rainfallInHr, flood: state.floodMode,
      wind: chosen ? [env.state.windDirDeg, env.state.windKt] : null,
      projects: state.activeScenarios,
    };
  }
  const place = () => app.screen.state.workspace === "scenarios" ? `scenarios/${scenarioCode(current())}` : "home";
  setPlace(place);

  function follow() {
    clearTimeout(timer);
    // Wait for the last step of a slider or of the storm exercise.
    timer = window.setTimeout(() => {
      const params = new URLSearchParams(location.search);
      // An open asset or close-up has its own address. Closing it returns to this one.
      if (!opening && !params.has("asset") && !params.has("focus")) window.twinAddress?.set(place());
    }, 300);
  }
  app.floodEngine.onFloodChange(follow);
  // The two screens, the wind and the live conditions
  document.getElementById("public-modes")!.addEventListener("click", follow);
  document.getElementById("drawer")!.addEventListener("click", follow);

  async function open(code: string): Promise<void> {
    app.screen.select("scenarios");
    if (code === START) return follow();
    const wanted = readScenario(code);
    const winds = [...document.querySelectorAll<HTMLElement>("#marine-wind-presets [data-wind-preset]")];
    const preset = wanted?.wind
      ? winds.map(b => b.dataset.windPreset as MarineWindPresetId).find(id => {
          const wind = id === "live" ? null : MARINE_WIND_PRESETS[id];
          return wind?.dirDeg === wanted.wind![0] && wind.kt === wanted.wind![1];
        })
      : "live";
    if (!wanted || !preset) {
      notice("This scenario address is not valid. Showing the current settings");
      return follow();
    }
    opening++;
    try {
      if (env.isLivePinned() !== wanted.live) document.getElementById("btn-live")!.click();
      if (marineOps.state.windPreset !== preset) windButton(preset).click();
      if (state.floodMode !== wanted.flood) await app.applyFloodMode(wanted.flood);
      if (!Number.isNaN(wanted.level)) app.applyTideNAVD88(wanted.level, "Scenario");
      if (state.rainfallInHr !== wanted.rain) await app.applyRainfall(wanted.rain);
      if (state.activeScenarios.join() !== wanted.projects.join()) await app.applyScenarios(wanted.projects);
    } catch (err) {
      console.warn("Incomplete scenario", err);
      notice("Some scenario data is unavailable. Check the settings");
    } finally {
      opening--;
    }
  }
  return open;
}

export async function openAddress(app: AppController, extra: Restore) {
  const openScenario = scenarios(app);
  window.addEventListener("twin-address", e => {
    const params = new URLSearchParams(location.search);
    const asset = params.get("asset");
    const scenario = params.get("scenarios");
    if (asset) {
      if (app.pierInfra.openAsset(asset)) e.preventDefault();
    } else if (scenario) {
      e.preventDefault();
      void openScenario(scenario).then(() => {
        // A later address may already have opened something else.
        if (new URLSearchParams(location.search).get("scenarios") === scenario) app.inspector.closeAsset();
      });
    } else if (!params.has("focus")) {
      // Leave the panel as it is. A phone keeps its view of the pier.
      if (app.screen.state.workspace !== "pier")
        app.screen.select("pier", !document.getElementById("drawer")!.classList.contains("collapsed"));
      app.inspector.closeAsset();
    }
  });

  const params = new URLSearchParams(location.search);
  if (params.has("asset")) {
    if (!app.pierInfra.openAsset(params.get("asset")!.trim())) notice("Asset unavailable in this build");
    return;
  }
  if (params.has("scenarios")) return openScenario(params.get("scenarios")!);
  if (!params.has("view")) return;
  const view = readView();
  if (!view) return notice("Invalid or unsupported view. Showing the pier");
  const {env, sceneCtx} = app;
  try {
    if (view.sky) env.applyWind(view.sky[3], view.sky[4]);
    if (view.mode) app.applyMode(view.mode);
    app.setDatum(view.datum ?? "NAVD88");
    app.applyTideNAVD88(view.tide, "Shared view");
    if (view.flood && view.flood !== "connected") await app.applyFloodMode(view.flood);
    if (view.rain) await app.applyRainfall(view.rain);
    if (view.scenarios.length) await app.applyScenarios(view.scenarios);
    if (view.feature && view.feature !== "cam:overview" && !app.search.selectById(view.feature)) notice("Shared feature unavailable");
    if (view.visibility) layers.forEach((id,i) => {
      if (!id) return;
      const box = layerCheckbox(id);
      const desired = view.visibility![i] === "1";
      if (box && box.checked !== desired) {
        box.checked = desired;
        box.dispatchEvent(new Event("change",{bubbles:true}));
      }
    });
    for (const key of ["comparison","section"] as const) {
      if (view[key] != null) await extra[key].restore(view[key]);
    }
    if (view.captured) notice("Frozen conditions from " + view.captured);
  } catch (err) {
    console.warn("Incomplete view",err);
    notice("Some shared data is unavailable. Check the simulation settings");
  }
  const c = sceneCtx.controls;
  c.target.set(...view.target);
  c.tTarget.copy(c.target);
  if (view.orbit) {
    [c.radius,c.theta,c.phi] = view.orbit;
    [c.tRadius,c.tTheta,c.tPhi] = view.orbit;
  }
}
