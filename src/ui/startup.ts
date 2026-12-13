import type { SceneContext } from "../core/scene";
import { NAVD88_IN_MLW } from "../core/coords";

// The early scene remains navigable while analysis layers arrive or are retried.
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
  let demand!: () => void;
  const requested = new Promise<void>(resolve => { demand = resolve; });
  let queuedButton: HTMLElement | undefined;
  let tide: number | undefined;
  let scene: SceneContext | undefined;
  let suppressed = false;
  function applySuppression() {
    tray.hidden = suppressed;
    tray.style.display = suppressed ? "none" : "";
    if (suppressed) tray.setAttribute("aria-hidden", "true");
    else tray.removeAttribute("aria-hidden");
  }
  const query = new URLSearchParams(location.search);
  if (["asset","view","relay","benchmark","mode"].some(k => query.has(k))) demand();
  try {
    if (JSON.parse(localStorage.getItem("ptown.pierRelayConfig.v1") || "null")?.enabled) demand();
  } catch { /* Blocked storage leaves the session in public mode. */ }
  for (const event of ["pointerdown","keydown","wheel","input"]) {
    document.addEventListener(event, () => demand(), {signal, passive:true, capture:true});
  }
  document.addEventListener("click", e => {
    const button = (e.target as Element).closest<HTMLElement>("button");
    if (!button || tray.contains(button)) return;
    demand();
    if (scene && button.dataset.cam) scene.setCameraPreset(button.dataset.cam);
    else if (button.matches(".topbar button,[data-cam],[data-tab-btn]")) queuedButton = button;
  }, {signal,capture:true});
  document.getElementById("tide-slider")?.addEventListener("input", e => {
    tide = Number((e.target as HTMLInputElement).value) - NAVD88_IN_MLW;
  }, {signal});
  function message() {
    status.textContent = pending.size ? "Loading " + [...pending].join(" · ") + "…" : "Preparing controls…";
  }
  async function load<T>(label: string, factory: () => Promise<T>): Promise<T> {
    for (;;) {
      pending.add(label);
      message();
      try {
        const result = await factory();
        pending.delete(label);
        message();
        return result;
      } catch (err) {
        console.warn(label + " unavailable", err);
        pending.delete(label);
        message();
        await new Promise<void>(resolve => {
          const retry = document.createElement("button");
          retry.className = "mini-btn";
          retry.textContent = label + " unavailable · Retry";
          retry.onclick = () => { retry.remove(); resolve(); };
          tray.append(retry);
        });
      }
    }
  }
  return {
    load,
    setSuppressed(next: boolean) {
      if (suppressed === next) return;
      suppressed = next;
      applySuppression();
    },
    async wait(ctx: SceneContext, loadTown = false) {
      if (loadTown) demand();
      scene = ctx;
      const start = document.createElement("button");
      start.className = "mini-btn";
      start.textContent = "Load town & analysis";
      start.onclick = demand;
      status.textContent = "Drag to explore · ";
      tray.append(start);
      await requested;
      start.remove();
      message();
    },
    finish() {
      events.abort();
      tray.remove();
      return {tide, queuedButton};
    }
  };
}
