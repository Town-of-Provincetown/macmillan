/** Tell the person when live readings or 3D graphics stop, instead of showing old data. */
function notice(id: string, text: string): HTMLElement {
  const el = document.createElement("div");
  el.id = id;
  el.className = "twin-float notice";
  el.setAttribute("role", "status");
  el.textContent = text;
  document.body.append(el);
  return el;
}

export function watchConnection(onOffline: () => void): void {
  const el = notice("offline-notice", "");
  const sync = () => {
    el.hidden = navigator.onLine;
    el.textContent = navigator.onLine ? "" : "Offline. Live observations are unavailable.";
    const live = document.querySelector<HTMLButtonElement>("#btn-live");
    if (live) live.disabled = !navigator.onLine;
    if (!navigator.onLine) onOffline();
  };
  sync();
  window.addEventListener("online", sync);
  window.addEventListener("offline", sync);
}

export function showGraphicsNotice(text: string): void {
  document.getElementById("graphics-notice")?.remove();
  const el = notice("graphics-notice", text + " ");
  const again = document.createElement("button");
  again.type = "button";
  again.className = "wb-button";
  again.textContent = "Reload";
  again.onclick = () => location.reload();
  el.append(again);
}

export function handleGraphicsLoss(canvas: HTMLCanvasElement): void {
  canvas.addEventListener("webglcontextlost", event => {
    event.preventDefault();
    showGraphicsNotice("The 3D view stopped.");
  });
  canvas.addEventListener("webglcontextrestored", () => {
    document.getElementById("graphics-notice")?.remove();
  });
}
