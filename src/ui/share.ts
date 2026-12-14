import { installPresentation } from "./presentation";
import { layers, readView, viewUrl, viewDatasetChanged, type PublicView } from "../core/viewState";
import type { AppController } from "./controls";

interface Extension {
  snapshot(): unknown;
  restore(value: unknown): unknown;
}
type Extensions = Record<"section" | "comparison" | "replay", Extension>;

function layerCheckbox(id: string) {
  return document.querySelector<HTMLInputElement>(`#layer-list input[data-layer="${id}"]`);
}

function snapshot(app: AppController, extra: Extensions): PublicView {
  const { state, sceneCtx, env } = app;
  const { isoDate, hour, weather, windKt, windDirDeg } = env.state;
  const { target, radius, theta, phi } = sceneCtx.controls;
  const feet = (n: number) => Math.round(n*100)/100;
  return {
    target: [feet(target.x), feet(target.y), feet(target.z)],
    orbit: [feet(radius), theta % (2*Math.PI), phi],
    datum: state.datum, tide: state.waterLevelNAVD88, rain: state.rainfallInHr,
    scenarios: state.activeScenarios, mode: state.mode, flood: state.floodMode,
    sky: [isoDate, hour, weather, windKt, windDirDeg],
    feature: app.search.selectedId(),
    captured: env.isLivePinned() ? new Date().toISOString() : undefined,
    visibility: layers.map(id => {
      if (!id) return "0";
      const visible = id === "labels" ? state.showLabels :
        sceneCtx.layers.getLayer(id)?.visible ?? layerCheckbox(id)?.checked;
      return visible ? "1" : "0";
    }).join(""),
    section: extra.section.snapshot(), comparison: extra.comparison.snapshot(), replay: extra.replay.snapshot(),
  };
}

function notice(text: string) {
  const note = document.createElement("button");
  note.type = "button";
  note.style.cssText = "position:fixed;bottom:12%;left:50%;transform:translateX(-50%);background:#0a2336;color:white;padding:12px;z-index:500;border-radius:10px";
  note.textContent = text + " · Dismiss";
  note.onclick = () => note.remove();
  document.body.append(note);
}

export async function installShare(app: AppController, extra: Extensions) {
  installPresentation(app);
  const host = document.getElementById("explore-tools")!;
  const copy = document.createElement("button");
  copy.id = "share-view";
  copy.textContent = "Copy view link";
  const feedback = document.createElement("span");
  feedback.setAttribute("role", "status");
  const field = document.createElement("input");
  field.readOnly = true;
  field.hidden = true;
  field.setAttribute("aria-label", "Public view link");
  host.prepend(copy, feedback, field);
  copy.onclick = async () => {
    field.hidden = true;
    try {
      field.value = viewUrl(snapshot(app, extra)).href;
    } catch {
      feedback.textContent = "This view cannot be shared.";
      return;
    }
    try {
      await navigator.clipboard.writeText(field.value);
      feedback.textContent = "View copied";
    } catch {
      feedback.textContent = "Copy the selected link";
      field.hidden = false;
      field.select();
    }
  };

  const params = new URLSearchParams(location.search);
  if (params.has("asset")) {
    if (!app.infraAlerts.openAssetFromUrlParam()) notice("Asset unavailable in this build");
    return;
  }
  if (!params.has("view")) return;
  const view = readView();
  if (!view) return notice("Invalid or unsupported view. Showing the pier");
  if (viewDatasetChanged(view)) notice("Original dataset unavailable. Showing current public data");
  const {env, sceneCtx} = app;
  try {
    if (view.sky) {
      const [date, hour, weather, speed, direction] = view.sky;
      env.applyDateIso(date);
      env.applySun(hour);
      env.applyWeather(weather, speed, direction);
    }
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
    for (const key of ["comparison","section","replay"] as const) {
      if (view[key] == null) continue;
      await extra[key].restore(view[key]);
      if (key === "section") {
        if (extra.section.snapshot()) document.querySelector<HTMLButtonElement>('#public-modes [data-workspace="inspect"]')?.click();
        else notice("Shared section unavailable in this survey");
      }
      if (key === "replay" && (view.replay as {day?:string}).day && !(extra.replay.snapshot() as {day?:string} | null)?.day)
        notice("Recorded day unavailable. Showing saved conditions");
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
