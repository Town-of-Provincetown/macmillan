import type { SceneContext } from "../core/scene";
import { NAVD88_IN_MLW } from "../core/coords.ts";

// The pier stays navigable while the town and the tools load or are retried.
export function startup() {
  const tray = document.createElement("div");
  tray.id = "startup";
  tray.style.cssText = "position:fixed;left:50%;transform:translateX(-50%);bottom:12%;z-index:120;background:#0a2336ee;color:white;border:1px solid #487187;border-radius:12px;padding:10px 14px;font:14px system-ui;max-width:90vw;text-align:center";
  const status = document.createElement("span");
  status.setAttribute("role","status");
  status.textContent = "Opening MacMillan Pier…";
  tray.append(status);
  document.body.append(tray);
  const events = new AbortController();
  const signal = events.signal;
  const pending = new Set<string>();
  const failed = new Set<string>();
  let queuedButton: HTMLElement | undefined;
  let camera: HTMLElement | undefined;
  let barge = false;
  let tide: number | undefined;
  // The Scenarios panel needs analysis. Expose only its tide range until
  // the actual scorecard and scenario controls can be shown together.
  const slider = document.getElementById("tide-slider") as HTMLInputElement | null;
  let pendingTide: HTMLLabelElement | undefined;
  function showTideQueue() {
    if (!slider || pendingTide) return;
    pendingTide = document.createElement("label");
    pendingTide.style.display = "block";
    const range = slider.cloneNode(false) as HTMLInputElement;
    range.id = "pending-tide";
    range.setAttribute("aria-label", "Queued tide in feet MLW");
    const value = document.createElement("span");
    value.textContent = range.value;
    range.addEventListener("input", () => {
      tide = range.valueAsNumber - NAVD88_IN_MLW;
      value.textContent = range.value;
    }, {signal});
    pendingTide.append("Tide when ready · ", value, " ft MLW", range);
    tray.append(pendingTide);
  }
  let scene: SceneContext | undefined;
  // Make the static view presets usable before the Board and workspace modules arrive.
  const views = document.getElementById("board-views-popover");
  function setViews(open: boolean) {
    views?.classList.toggle("open", open);
    document.getElementById("btn-views")?.setAttribute("aria-expanded", String(open));
  }
  for (const event of ["pointerdown", "keydown", "wheel", "input"]) {
    document.addEventListener(event, e => {
      // Never jump back to an older preset after the visitor takes control.
      if (e.target === scene?.renderer.domElement ||
          (e instanceof KeyboardEvent && /^(Arrow|Key[WASD])/.test(e.code) &&
           !(e.target instanceof HTMLInputElement))) camera = undefined;
      if (views?.classList.contains("open") &&
          ((e instanceof KeyboardEvent && e.key === "Escape") ||
           (event === "pointerdown" && !(e.target as Element).closest("#board-views-popover,#btn-views")))) {
        setViews(false);
      }
    }, {signal, passive:true, capture:true});
  }
  document.addEventListener("click", e => {
    const button = (e.target as Element).closest<HTMLElement>("button");
    if (!button || tray.contains(button)) return;
    if (button.matches("#btn-views")) {
      // Once the workspace has its own handler, a second toggle would close the menu.
      if (!button.onclick) setViews(!views?.classList.contains("open"));
    } else if (button.dataset.focusAsset) {
      barge = true;
      setViews(false);
    } else if (button.dataset.cam) {
      barge = false;
      camera = button;
      scene?.setCameraPreset(button.dataset.cam);
      setViews(false);
    } else if (button.dataset.tideMlw) {
      tide = Number(button.dataset.tideMlw) - NAVD88_IN_MLW;
    } else if (button.matches(".topbar button")) {
      queuedButton = button;
      if (button.dataset.workspace === "scenarios") showTideQueue();
      if (pendingTide) pendingTide.style.display = button.dataset.workspace === "scenarios" ? "block" : "none";
    }
  }, {signal,capture:true});
  slider?.addEventListener("input", e => {
    tide = Number((e.target as HTMLInputElement).value) - NAVD88_IN_MLW;
  }, {signal});
  function message() {
    const states = [];
    if (pending.size) states.push("Loading " + [...pending].join(" · ") + "…");
    if (failed.size) states.push("Unavailable: " + [...failed].join(" · "));
    status.textContent = states.join(" ") || "Preparing controls…";
  }
  async function load<T>(label: string, factory: () => Promise<T>): Promise<T> {
    for (;;) {
      failed.delete(label);
      pending.add(label);
      message();
      try {
        const result = await factory();
        pending.delete(label);
        message();
        return result;
      } catch (err) {
        console.warn(label + " unavailable", err);
        failed.add(label);
        pending.delete(label);
        message();
        await new Promise<void>(resolve => {
          const retry = document.createElement("button");
          retry.type = "button";
          retry.className = "mini-btn";
          retry.dataset.layerName = label;
          retry.textContent = label + " unavailable · Retry";
          retry.onclick = () => { retry.remove(); resolve(); };
          tray.append(retry);
        });
      }
    }
  }
  return {
    load,
    useScene(ctx: SceneContext) {
      scene = ctx;
      if (camera?.dataset.cam) ctx.setCameraPreset(camera.dataset.cam);
    },
    finish() {
      events.abort();
      tray.remove();
      return {tide, camera, queuedButton, barge};
    }
  };
}
