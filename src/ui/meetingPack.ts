type Pack = {
  version: string;
  bytes: number;
  terrain: string;
  exposure: string;
  files: { path: string; bytes: number; sha256: string }[];
};
type Installed = Pack & { name: string; installed: string };

const scope = new URL("./", document.baseURI).href;
const pointer = scope + "meeting-active";
const prefix = "meeting-pack:" + scope + ":";
const absolute = (path: string) => new URL(path, scope).href;
const size = (bytes: number) => (bytes / 1048576).toFixed(1) + " MiB";

async function savedPack(): Promise<Installed | undefined> {
  const response = await caches.match(pointer, { cacheName: "meeting-meta:" + scope });
  return response?.json();
}

async function digest(bytes: ArrayBuffer) {
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, "0")).join("");
}

async function validManifest(pack: Pack) {
  const paths = new Set(pack.files.map(file => file.path));
  return paths.size === pack.files.length && paths.has("index.html") &&
    paths.has("data/pier/macmillan_pier.json") && paths.has("data/flood/scenarios/ryder_dune_core.bin") &&
    pack.files.every(file => /^(index\.html|(assets|data)\/[\w./-]+)$/.test(file.path) &&
      !file.path.includes("..") && /^[a-f0-9]{64}$/.test(file.sha256) &&
      Number.isSafeInteger(file.bytes) && file.bytes >= 0) &&
    pack.bytes === pack.files.reduce((sum, file) => sum + file.bytes, 0) &&
    pack.version === (await digest(new TextEncoder().encode(JSON.stringify(pack.files)).buffer)).slice(0,12);
}

async function complete(pack: Installed) {
  if (!pack.name.startsWith(prefix) || !await caches.has(pack.name) || !await validManifest(pack)) return false;
  const cache = await caches.open(pack.name);
  // Verify stored bodies too. A stale entry may have the expected URL.
  const queue = [...pack.files];
  async function verify() {
    while (queue.length) {
      const file = queue.shift()!;
      const hit = await cache.match(absolute(file.path));
      if (!hit || await digest(await hit.arrayBuffer()) !== file.sha256) return false;
    }
    return true;
  }
  return (await Promise.all(Array.from({length: 5}, verify))).every(Boolean);
}

async function getManifest(): Promise<Pack> {
  const r = await fetch(absolute("meeting.json"), { cache: "no-store", credentials: "omit" });
  if (!r.ok) throw Error("Connect to check available copies.");
  const pack: Pack = await r.json();
  if (!await validManifest(pack)) throw Error("Invalid meeting manifest.");
  return pack;
}

async function prepare(pack: Pack, cancel: AbortController, progress: (bytes: number) => void) {
  const { quota, usage } = await navigator.storage.estimate();
  if (quota !== undefined && usage !== undefined && quota - usage < pack.bytes * 1.1) {
    throw Error("Insufficient free space for another copy.");
  }
  const registration = await navigator.serviceWorker.register(absolute("meeting-sw.js"), { scope });
  await navigator.serviceWorker.ready;
  if (registration.scope !== scope || !registration.active) throw Error("Offline worker unavailable.");
  const name = prefix + crypto.randomUUID();
  const cache = await caches.open(name);
  const queue = [...pack.files];
  const { signal } = cancel;
  let loaded = 0;
  async function worker() {
    while (queue.length) {
      const file = queue.shift()!;
      const url = absolute(file.path);
      const r = await fetch(url, { cache: "no-store", credentials: "omit", redirect: "error", signal });
      if (!r.ok) throw Error("Unavailable file " + file.path);
      const body = await r.arrayBuffer();
      if (body.byteLength !== file.bytes || await digest(body) !== file.sha256) {
        throw Error("File changed during download. Check for updates.");
      }
      const fallbackType = file.path.endsWith(".webp") ? "image/webp" : "application/octet-stream";
      await cache.put(url, new Response(body, { headers: {
        "Content-Type": r.headers.get("Content-Type") || fallbackType,
      } }));
      progress(loaded += file.bytes);
    }
  }
  try {
    await Promise.all(Array.from({ length: 5 }, worker));
    const installed = { ...pack, name, installed: new Date().toISOString() };
    if (!await complete(installed)) throw Error("Storage verification failed.");
    signal.throwIfAborted();
    const meta = await caches.open("meeting-meta:" + scope);
    signal.throwIfAborted();
    await meta.put(pointer, Response.json(installed));
  } catch (error) {
    cancel.abort();
    await caches.delete(name);
    throw error;
  }
  // One pointer write commits a verified version. Cleanup failures are harmless.
  await cleanup(name).catch(() => {});
}

async function cleanup(keep?: string) {
  const names = await caches.keys();
  await Promise.all(names.filter(n => n.startsWith(prefix) && n !== keep).map(n => caches.delete(n)));
}

export function addPackControls(parent: HTMLElement) {
  const details = document.createElement("details");
  details.id = "meeting-pack";
  details.innerHTML = `<summary>Offline meeting copy</summary>
    <p>Globe, approach imagery, Ryder dune, flood exercise, 2D map, harbor replays and shoreline history. Other 3D projects and probability layers require a connection.</p>
    <p class="saved"></p><p role="status"></p>
    <button class="install" disabled>Prepare</button> <button class="remove" disabled>Remove</button>`;
  parent.append(details);
  const status = details.querySelector<HTMLElement>("[role=status]")!;
  const saved = details.querySelector<HTMLElement>(".saved")!;
  const install = details.querySelector<HTMLButtonElement>(".install")!;
  const remove = details.querySelector<HTMLButtonElement>(".remove")!;
  let pack: Pack | undefined;
  let active: AbortController | undefined;
  let revision = 0;
  async function check(note?: string) {
    if (active || !details.open) return;
    const ticket = ++revision;
    pack = undefined;
    install.disabled = remove.disabled = true;
    saved.textContent = "";
    status.textContent = "Checking storage…";
    if (import.meta.env.DEV || !window.isSecureContext || !navigator.serviceWorker || !window.caches || !navigator.locks) {
      status.textContent = "Use the deployed HTTPS site in Chrome to prepare a copy.";
      return;
    }
    try {
      const previous = await savedPack();
      const registration = await navigator.serviceWorker.getRegistration(scope);
      const ready = previous && registration?.scope === scope &&
        registration.active?.scriptURL === absolute("meeting-sw.js") && await complete(previous);
      if (ticket !== revision) return;
      remove.disabled = !previous;
      saved.textContent = previous
        ? ready
          ? `Ready · ${previous.version} · ${size(previous.bytes)} · saved ${previous.installed.slice(0,10)} · terrain ${previous.terrain.slice(0,10)} · exposure ${previous.exposure.slice(0,10)}`
          : "Incomplete copy. Prepare again while connected."
        : "No saved copy.";
      install.textContent = previous ? "Refresh" : "Prepare";
      const candidate = navigator.onLine ? await getManifest() : undefined;
      if (ticket !== revision) return;
      pack = candidate;
      const update = previous && pack?.version !== previous.version;
      status.textContent = note || (pack
        ? `${update ? "Update available" : "Available"} · ${pack.version} · ${size(pack.bytes)} uncompressed`
        : "Offline");
      install.disabled = !pack;
    } catch {
      if (ticket !== revision) return;
      status.textContent = note || "Cannot check for updates. Reconnect and reopen this menu.";
    }
  }
  details.ontoggle = () => void check();
  for (const event of ["online", "offline"]) window.addEventListener(event, () => void check());
  async function change(discard: boolean) {
    if (active) { active.abort(); return; }
    ++revision;
    active = new AbortController();
    const cancel = active;
    const target = pack;
    remove.disabled = true;
    install.disabled = discard;
    install.textContent = discard ? "Removing…" : "Cancel";
    let note = "";
    try {
      await navigator.locks.request(prefix, { ifAvailable: true }, async lock => {
        if (!lock) throw Error("Another tab is preparing a copy.");
        if (discard) {
          await caches.delete("meeting-meta:" + scope);
          await cleanup();
          const reg = await navigator.serviceWorker.getRegistration(scope);
          if (reg?.scope === scope && reg.active?.scriptURL === absolute("meeting-sw.js")) await reg.unregister();
        } else if (target) {
          status.textContent = "Checking available space…";
          await prepare(target, cancel, bytes => {
            status.textContent = `Verifying ${size(bytes)} of ${size(target.bytes)}`;
          });
        }
      });
    } catch (error) {
      note = error instanceof DOMException && error.name === "AbortError" ? "Canceled." :
        error instanceof Error ? error.message : "Download failed.";
    } finally {
      active = undefined;
      await check(note);
    }
  }
  install.onclick = () => void change(false);
  remove.onclick = () => void change(true);
}
