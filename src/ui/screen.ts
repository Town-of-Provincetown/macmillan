import type { PerfProfile, SceneContext } from "../core/scene";

// The two screens, the Views menu, full screen, the map controls and the
// side panel. Touch displays get the same screen with bigger buttons.

export type Workspace = "pier" | "scenarios";
export type PerfPreference = "auto" | "high" | "balanced";

const STORAGE_PERF_KEY = "ptown.perfMode";

export interface DisplayConfig {
  touch: boolean;
  perfPreference: PerfPreference;
  urlPerfOverride: PerfProfile | null;
}

export interface ScreenController {
  state: { touch: boolean; perfPreference: PerfPreference; perfProfile: PerfProfile; workspace: Workspace };
  select: (workspace: Workspace, open?: boolean) => void;
  syncCamActive: (camName: string | null) => void;
  syncLayerGroups: () => void;
}

function readPerf(): PerfPreference {
  try {
    const stored = localStorage.getItem(STORAGE_PERF_KEY);
    return stored === "balanced" || stored === "high" ? stored : "auto";
  } catch {
    return "auto";
  }
}

/** A large display that people touch and that has no mouse, such as the 55-inch board. */
function detectTouch(): boolean {
  const media = (q: string) => Boolean(window.matchMedia?.(q).matches);
  const canTouch = (navigator.maxTouchPoints ?? 0) > 0 || "ontouchstart" in window;
  const coarse = media("(pointer: coarse)") || media("(any-pointer: coarse)");
  const mouse = media("(any-hover: hover) and (any-pointer: fine)");
  const wide = Math.max(window.screen?.width || 0, window.screen?.height || 0, window.innerWidth || 0) >= 1280;
  return canTouch && coarse && wide && !mouse;
}

export function detectDisplay(): DisplayConfig {
  const perf = new URLSearchParams(location.search).get("perf")?.toLowerCase();
  return {
    touch: detectTouch(),
    perfPreference: readPerf(),
    urlPerfOverride: perf === "balanced" || perf === "high" ? perf : null,
  };
}

const decimals = (n: string) => n.split(".")[1]?.length ?? 0;
const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export function installScreen(params: {
  sceneCtx: SceneContext;
  config: DisplayConfig;
  onLayoutChange: () => void;
  onSelect: (workspace: Workspace) => void;
}): ScreenController {
  const { sceneCtx, config, onLayoutChange, onSelect } = params;
  let urlPerf = config.urlPerfOverride;
  const profile = (pref: PerfPreference): PerfProfile =>
    sceneCtx.isSoftwareRenderer ? "balanced" : urlPerf ?? (pref === "high" ? "high" : "balanced");
  const state: ScreenController["state"] = {
    touch: config.touch,
    perfPreference: config.perfPreference,
    perfProfile: profile(config.perfPreference),
    workspace: "pier",
  };

  // Screens and side panel
  const drawer = el("drawer");
  const screens = document.querySelectorAll<HTMLButtonElement>("#public-modes button");
  function setOpen(open: boolean) {
    drawer.classList.toggle("collapsed", !open);
    screens.forEach(b => b.setAttribute("aria-expanded", String(open && b.dataset.workspace === state.workspace)));
    requestAnimationFrame(onLayoutChange);
  }
  function select(workspace: Workspace, open = true) {
    const changed = workspace !== state.workspace;
    state.workspace = workspace;
    document.body.dataset.workspace = workspace;
    el("workspace-title").textContent = workspace === "pier" ? "Pier" : "Scenarios";
    screens.forEach(b => b.setAttribute("aria-pressed", String(b.dataset.workspace === workspace)));
    if (changed) drawer.querySelector(".drawer-body")!.scrollTop = 0;
    setOpen(open);
    if (changed) onSelect(workspace);
  }
  screens.forEach(b => b.onclick = () => {
    const workspace = b.dataset.workspace as Workspace;
    // A second press on the current screen hides its panel.
    select(workspace, workspace !== state.workspace || drawer.classList.contains("collapsed"));
  });
  el("btn-collapse").onclick = () => setOpen(false);

  // Views
  const views = el("board-views-popover");
  const viewsBtn = el("btn-views");
  function setViews(open: boolean) {
    views.classList.toggle("open", open);
    viewsBtn.setAttribute("aria-expanded", String(open));
    if (open) views.querySelector<HTMLElement>("button")?.focus();
  }
  viewsBtn.onclick = () => setViews(!views.classList.contains("open"));
  views.addEventListener("click", e => {
    const button = (e.target as Element).closest<HTMLElement>("[data-cam],[data-focus-asset]");
    if (button?.dataset.cam) sceneCtx.setCameraPreset(button.dataset.cam);
    if (button) setViews(false);
  });
  document.addEventListener("pointerdown", e => {
    if (views.classList.contains("open") && !(e.target as Element).closest("#board-views-popover,#btn-views")) setViews(false);
  });
  window.addEventListener("keydown", e => {
    if (e.key !== "Escape" || !views.classList.contains("open")) return;
    setViews(false);
    viewsBtn.focus();
  }, true);
  function syncCamActive(camName: string | null) {
    views.querySelectorAll<HTMLElement>("[data-cam]").forEach(b =>
      b.setAttribute("aria-pressed", String(camName !== null && b.dataset.cam === camName)));
  }

  // Full screen
  const full = el("btn-fullscreen");
  full.hidden = !document.fullscreenEnabled;
  full.onclick = () => {
    const change = document.fullscreenElement
      ? document.exitFullscreen()
      : document.documentElement.requestFullscreen();
    change.catch(err => console.warn("Full screen unavailable", err));
  };
  document.addEventListener("fullscreenchange", () => {
    const on = Boolean(document.fullscreenElement);
    full.setAttribute("aria-pressed", String(on));
    full.textContent = on ? "Exit full screen" : "Full screen";
  });

  // Map controls
  const { controls } = sceneCtx;
  el("btn-pan").onclick = () => {
    const pan = controls.getTouchDragMode() !== "pan";
    controls.setTouchDragMode(pan ? "pan" : "orbit");
    el("btn-pan").setAttribute("aria-pressed", String(pan));
  };
  el("btn-tilt").onclick = () => controls.togglePlanView();
  for (const [id, factor] of [["btn-zoom-in", 0.72], ["btn-zoom-out", 1.38]] as const) {
    const button = el(id);
    let timer = 0;
    const stop = () => clearInterval(timer);
    button.addEventListener("pointerdown", () => {
      stop();
      controls.zoomBy(factor);
      timer = window.setInterval(() => controls.zoomBy(factor), 160);
    });
    for (const type of ["pointerup", "pointercancel", "pointerleave"]) button.addEventListener(type, stop);
    window.addEventListener("blur", stop);
    // A key press sends a click with no pointer.
    button.addEventListener("click", e => { if (e.detail === 0) controls.zoomBy(factor); });
  }

  // Layer groups switch several layers at once.
  const layerBox = (id: string) =>
    document.querySelector<HTMLInputElement>(`#layer-list input[data-layer="${id}"]`)!;
  const groups = document.querySelectorAll<HTMLInputElement>("#layer-groups input");
  const members = (group: HTMLInputElement) => group.dataset.layers!.split(" ").map(layerBox);
  function syncLayerGroups() {
    for (const group of groups) {
      const on = members(group).filter(box => box.checked).length;
      group.checked = on > 0;
      group.indeterminate = on > 0 && on < members(group).length;
    }
  }
  el("layer-groups").addEventListener("change", e => {
    const group = e.target as HTMLInputElement;
    const { checked } = group;
    for (const box of members(group)) {
      if (box.checked === checked) continue;
      box.checked = checked;
      box.dispatchEvent(new Event("change", { bubbles: true }));
    }
  });
  el("layer-list").addEventListener("change", syncLayerGroups);

  // Picture quality
  function applyDisplay() {
    document.body.classList.toggle("touch", state.touch);
    document.body.classList.toggle("perf-balanced", state.perfProfile === "balanced");
    sceneCtx.setPerfProfile(state.perfProfile, !urlPerf && state.perfPreference === "auto");
    document.querySelectorAll<HTMLElement>("#perf-profile-grid [data-perf-pref]").forEach(b =>
      b.setAttribute("aria-pressed", String(b.dataset.perfPref === state.perfPreference)));
    requestAnimationFrame(onLayoutChange);
  }
  el("perf-profile-grid").addEventListener("click", e => {
    const pref = (e.target as Element).closest<HTMLElement>("[data-perf-pref]")?.dataset.perfPref as PerfPreference | undefined;
    if (!pref) return;
    urlPerf = null;
    state.perfPreference = pref;
    state.perfProfile = profile(pref);
    try { localStorage.setItem(STORAGE_PERF_KEY, pref); } catch { /* Storage can be blocked. */ }
    applyDisplay();
  });
  const redetect = () => {
    const touch = detectTouch();
    if (touch === state.touch) return;
    state.touch = touch;
    applyDisplay();
  };
  window.addEventListener("resize", redetect);
  for (const query of ["(any-hover: hover) and (any-pointer: fine)", "(pointer: coarse)", "(any-pointer: coarse)"]) {
    window.matchMedia?.(query)?.addEventListener?.("change", redetect);
  }

  // The − and + buttons beside each slider
  drawer.addEventListener("click", e => {
    const step = (e.target as Element).closest<HTMLElement>(".step-btn[data-step-for]");
    const slider = step && el<HTMLInputElement>(step.dataset.stepFor!);
    if (!slider) return;
    const delta = step.dataset.stepDelta || slider.step || "1";
    const next = Number(slider.value) + Number(step.dataset.stepDir) * Number(delta);
    const clamped = Math.max(Number(slider.min), Math.min(Number(slider.max), next));
    slider.value = clamped.toFixed(Math.max(decimals(delta), decimals(slider.step)));
    slider.dispatchEvent(new Event("input", { bubbles: true }));
  });

  syncLayerGroups();
  applyDisplay();
  // Room for the panel beside the pier: show it at once. A phone starts with the view.
  setOpen(window.innerWidth >= 1000);
  return { state, select, syncCamActive, syncLayerGroups };
}
