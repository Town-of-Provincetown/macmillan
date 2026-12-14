import type { AppController } from "./controls";

// Temporary chrome only. Keep the saved layout, camera, selection and telemetry intact.
export function installPresentation({boardMode, sceneCtx}: AppController) {
  const enter = document.createElement("button");
  enter.id = "present";
  enter.textContent = "Present";
  document.getElementById("explore-tools")!.append(enter);

  const bar = document.createElement("nav");
  bar.id = "presentation";
  bar.hidden = true;
  bar.setAttribute("aria-label", "Presentation controls");
  document.body.append(bar);
  function add(label: string, click: () => void) {
    const button = document.createElement("button");
    button.textContent = label;
    button.onclick = click;
    bar.append(button);
    return button;
  }

  const c = sceneCtx.controls;
  add("Pier", () => sceneCtx.setCameraPreset("overview"));
  add("Waterfront", () => sceneCtx.setCameraPreset("waterfront"));
  add("Plan / 3D", () => c.togglePlanView());
  add("Zoom in", () => c.zoomBy(0.75));
  add("Zoom out", () => c.zoomBy(1.33));
  let ownFullscreen = false;
  const full = add("Full screen", async () => {
    try {
      if (ownFullscreen) await document.exitFullscreen();
      else if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
        ownFullscreen = true;
        if (bar.hidden) await document.exitFullscreen();
      }
    } catch {
      full.textContent = "Full screen unavailable";
    }
  });
  document.addEventListener("fullscreenchange", () => {
    if (!document.fullscreenElement) ownFullscreen = false;
    full.textContent = ownFullscreen ? "Leave full screen" : "Full screen";
  });

  const exit = add("Exit presentation", finish);
  function finish() {
    if (bar.hidden) return;
    bar.hidden = true;
    document.body.classList.remove("presenting");
    boardMode.setAnnotateMode(false);
    if (ownFullscreen && document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    document.getElementById(boardMode.state.uiMode === "board" ? "btn-dock-views" : "btn-views")?.focus();
  }
  enter.onclick = () => {
    full.hidden = !document.fullscreenEnabled || !!document.fullscreenElement;
    document.body.classList.add("presenting");
    boardMode.setAnnotateMode(true);
    bar.hidden = false;
    exit.focus();
  };
  window.addEventListener("keydown", e => {
    if (!bar.hidden && e.key === "Escape") {
      e.stopImmediatePropagation();
      finish();
    }
  }, true);
  sceneCtx.renderer.domElement.addEventListener("webglcontextlost", finish);
  // Return to the normal globe controls on a manual zoom out.
  new MutationObserver(() => {
    if (document.body.classList.contains("world-globe-ui")) finish();
  }).observe(document.body, {attributes:true, attributeFilter:["class"]});
}
