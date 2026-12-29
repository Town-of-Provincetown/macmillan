/**
 * Close-up views: one asset, fullscreen, without the rest of the pier.
 * Open one with ?focus=<id>, or openFocus(<id>) from inside the twin.
 * To add an asset, add a line here and a module that exports mount().
 */
export interface FocusHandle { destroy(): void }
export interface FocusModule { mount(host: HTMLElement, close: () => void): FocusHandle }

const assets: Record<string, { name: string; load: () => Promise<FocusModule> }> = {
  ferryBarge: { name: "Steel Ferry Barge", load: () => import("./bargeView") },
};

export const focusName = (id: string | null | undefined): string | undefined =>
  id && Object.hasOwn(assets, id) ? assets[id].name : undefined;

let current: { root: HTMLElement; handle?: FocusHandle } | null = null;

/** The twin stops drawing while a close-up covers it. */
export const focusIsOpen = () => current !== null;

function teardown(): void {
  if (!current) return;
  current.handle?.destroy();
  current.root.remove();
  current = null;
  for (const el of document.body.children) if (el instanceof HTMLElement && el.dataset.focusInert) {
    el.inert = false;
    delete el.dataset.focusInert;
  }
}

function plainUrl(): string {
  const url = new URL(location.href);
  url.searchParams.delete("focus");
  url.hash = "";
  return url.href;
}

/** direct: the page opened on this asset, so there is no twin underneath to go back to. */
export async function openFocus(id: string, direct = false): Promise<void> {
  if (current || !focusName(id)) return;
  const title = document.title;
  const opener = document.activeElement as HTMLElement | null;
  const root = document.createElement("div");
  root.className = "focus-view";
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-modal", "true");
  root.setAttribute("aria-label", `${focusName(id)} close-up`);
  root.textContent = "Loading…";
  for (const el of document.body.children) if (el instanceof HTMLElement && !el.inert) {
    el.inert = true;
    el.dataset.focusInert = "1";
  }
  document.body.append(root);
  const session: { root: HTMLElement; handle?: FocusHandle } = (current = { root });
  document.title = `${focusName(id)} | MacMillan Pier`;

  const leave = () => {
    window.removeEventListener("popstate", leave);
    window.removeEventListener("keydown", onKey, true);
    teardown();
    document.title = title;
    if (opener?.isConnected) opener.focus();
  };
  const close = () => {
    if (direct) location.assign(plainUrl());
    else history.back();
  };
  if (!direct) {
    const url = new URL(location.href);
    url.searchParams.set("focus", id);
    history.pushState(null, "", url);
    window.addEventListener("popstate", leave);
  }
  // On window, because focus falls back to the page when a pressed button goes away.
  // In the bubble phase, stop the twin's own shortcuts from firing underneath.
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape" && !document.fullscreenElement) {
      e.stopImmediatePropagation();
      close();
    }
  };
  window.addEventListener("keydown", onKey, true);
  root.addEventListener("keydown", e => e.stopPropagation());
  try {
    const mod = await assets[id].load();
    if (current !== session) return;
    root.textContent = "";
    session.handle = mod.mount(root, close);
  } catch (err) {
    console.error("Close-up failed to open", err);
    if (current !== session) return;
    root.innerHTML = `<div class="focus-error" role="alert"><p>The 3D close-up can't open on this device.</p>
      <p><a href="${import.meta.env.BASE_URL}data/pier/drawings/steel-ferry-barge.pdf" target="_blank" rel="noopener">Open the drawings (PDF)</a></p>
      <button type="button">Close</button></div>`;
    root.querySelector("button")!.onclick = close;
  }
}
