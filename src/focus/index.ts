/**
 * Close-up views: one asset, fullscreen, without the rest of the pier.
 * Open one with ?focus=<id>, or openFocus(<id>) from inside the twin.
 * To add an asset, add a line here and a module that exports mount().
 * To list it in WoodBlock's Digital Twin menu, also add its short address to
 * closeups in index.html and a section to public/woodblock.json.
 */
import { bargeDrawings } from "./drawings";

export interface FocusHandle { destroy(): void }
export interface FocusModule { mount(host: HTMLElement, close: () => void): FocusHandle }

const assets: Record<string, { name: string; load: () => Promise<FocusModule> }> = {
  ferryBarge: { name: "Steel Ferry Barge", load: () => import("./bargeView") },
};

export const focusName = (id: string | null | undefined): string | undefined =>
  id && Object.hasOwn(assets, id) ? assets[id].name : undefined;

interface Session { root: HTMLElement; handle?: FocusHandle; direct: boolean; leave: () => void }
let current: Session | null = null;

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
  url.searchParams.delete("at");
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
  document.title = `${focusName(id)} | MacMillan Pier`;

  function leave() {
    window.removeEventListener("popstate", leave);
    window.removeEventListener("keydown", onKey, true);
    teardown();
    document.title = title;
    if (opener?.isConnected) opener.focus();
  }
  const session: Session = (current = { root, direct, leave });
  const twin = window.twinAddress;
  const path = `focus/${id}`;
  let before = "home";
  const close = () => {
    if (direct) location.assign(plainUrl());
    else if (twin) {
      leave();
      twin.set(before);
    }
    else history.back();
  };
  if (twin && !direct) {
    // WoodBlock may have asked for this close-up, and then the address already names it.
    const was = twin.route();
    // It can also hold details of the close-up. Leave them for it to read.
    if (new URLSearchParams(location.search).get("focus") !== id) twin.set(path);
    if (was !== twin.route()) before = was;
  } else if (!direct) {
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
      <p><a href="${bargeDrawings}" target="_blank" rel="noopener">Open the drawings (PDF)</a></p>
      <button type="button">Close</button></div>`;
    root.querySelector("button")!.onclick = close;
  }
}

/** WoodBlock's menu, Back and Forward. Returns false when the page has to open again. */
export function followAddress(): boolean {
  const id = new URLSearchParams(location.search).get("focus");
  if (current?.direct) return false;
  current?.leave();
  if (id) void openFocus(id);
  return !id || !!focusName(id);
}
