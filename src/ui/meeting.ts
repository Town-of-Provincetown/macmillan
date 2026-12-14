import type { SceneContext } from "../core/scene";
import type { PublicView } from "../core/viewState";
import type { AppController } from "./controls";
import type { SearchController } from "./search";
import { addPackControls } from "./meetingPack";
import "./meeting.css";

export function setupMeeting() {
  const parent = document.getElementById("explore-tools")!;
  addPackControls(parent);
  const status = document.createElement("div");
  status.id = "meeting-network";
  status.setAttribute("role", "status");
  document.body.append(status);
  function connectivity() {
    status.hidden = navigator.onLine;
    status.textContent = navigator.onLine ? "" : "Offline · Live observations unavailable";
    const live = document.querySelector<HTMLButtonElement>("#btn-live");
    if (live) live.disabled = !navigator.onLine;
  }
  connectivity();
  window.addEventListener("online", connectivity);
  window.addEventListener("offline", connectivity);
}

export type MapSession = {
  initial: PublicView;
  recover: (view: PublicView) => Promise<void>;
};

export async function showMap(session?: MapSession) {
  try {
    const { openMap } = await import("./waterfrontMap");
    await openMap(session);
  } catch (error) {
    const note = document.createElement("p");
    note.className = "meeting-error";
    note.setAttribute("role", "alert");
    note.textContent = "Map unavailable. Reconnect or refresh the meeting copy. " + String(error);
    (document.querySelector("#waterfront-map aside") ?? document.body).append(note);
  }
}

export function watchGraphics(scene: SceneContext, app: () => AppController | undefined,
  search: () => SearchController | undefined) {
  let active = false;
  const canvas = scene.renderer.domElement;
  const button = document.createElement("button");
  button.textContent = "Open 2D map";
  document.getElementById("explore-tools")!.append(button);
  function current() {
    try { return app(); } catch { return undefined; } // Early loss while bootstrap is still loading.
  }
  window.addEventListener("offline", () => {
    const ready = current();
    if (ready?.state.livePinned) {
      ready.env.setLivePinned(false);
      ready.state.livePinned = false;
    }
  });
  let recoveryPromise: Promise<void> | null = null;
  function enter() {
    if (active) return;
    active = true;
    const ready = current();
    const { controls } = scene;
    const { target, radius, theta, phi } = controls;
    const state = ready?.state;
    const initial: PublicView = {
      target: [target.x, target.y, target.z], orbit: [radius, theta % (2*Math.PI), phi],
      feature: ready ? ready.inspector.selectedId() ?? search()?.selectedId() : undefined, tide: state?.waterLevelNAVD88 ?? 4.35,
      rain: state?.rainfallInHr, scenarios: state?.activeScenarios ?? [],
      flood: state?.floodMode, datum: state?.datum,
    };
    void showMap({
      initial,
      recover(view) {
        if (recoveryPromise) return recoveryPromise;
        recoveryPromise = (async () => {
          try {
            if (scene.renderer.getContext().isContextLost()) {
              await new Promise<void>((resolve) => {
                let settled = false;
                let timer: number | undefined;
                const done = () => {
                  if (settled) return;
                  settled = true;
                  if (timer !== undefined) window.clearTimeout(timer);
                  canvas.removeEventListener("webglcontextrestored", done);
                  resolve();
                };
                canvas.addEventListener("webglcontextrestored", done, { once: true });
                try {
                  scene.renderer.forceContextRestore();
                } catch {
                  // Ignore synchronous driver error; wait briefly for webglcontextrestored.
                }
                if (!scene.renderer.getContext().isContextLost()) {
                  done();
                  return;
                }
                timer = window.setTimeout(done, 800);
              });
              if (scene.renderer.getContext().isContextLost()) {
                throw Error("Graphics still unavailable. Retry once Chrome restores the context.");
              }
            }
            const restored = current();
            if (!restored) throw Error("3D is still loading. Retry in a moment.");
            if (restored.state.livePinned) {
              restored.state.livePinned = false;
              restored.env.setLivePinned(false);
            }
            restored.setDatum(view.datum ?? "NAVD88");
            restored.applyTideNAVD88(view.tide);
            if (restored.state.floodMode !== view.flood) await restored.applyFloodMode(view.flood ?? "connected");
            if (restored.state.rainfallInHr !== view.rain) await restored.applyRainfall(view.rain ?? 0);
            if (restored.state.activeScenarios.join() !== view.scenarios.join()) await restored.applyScenarios(view.scenarios);
            if (view.feature && view.feature !== initial.feature) restored.search.selectById(view.feature);
            controls.tTarget.set(...view.target);
            if (view.orbit) [controls.tRadius, controls.tTheta, controls.tPhi] = view.orbit;
            active = false;
          } finally {
            recoveryPromise = null;
          }
        })();
        return recoveryPromise;
      },
    });
  }
  button.onclick = enter;
  canvas.addEventListener("webglcontextlost", event => { event.preventDefault(); enter(); });
  return () => active;
}
