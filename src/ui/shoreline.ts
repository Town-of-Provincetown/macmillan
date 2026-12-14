import { viewUrl } from "../core/viewState";
import { resolveCatalogPath } from "../core/catalog";
// The same north-up, fixed-scale map is available with or without WebGL.
// No contemporary buildings, coastline or imagery obscure missing survey runs.
type Shorelines = Record<string, [number, number][][]>;

export function mountShoreline(host: HTMLElement) {
  const open = document.createElement("button");
  open.className = "mini-btn";
  open.textContent = "Long Point · shoreline history";
  const dialog = document.createElement("dialog");
  dialog.setAttribute("aria-label", "Long Point shoreline history");
  dialog.style.cssText = "margin:auto;max-width:min(94vw,540px);max-height:90dvh;overflow:auto;padding:18px;background:#102638;color:#eef7fd;border:1px solid #598099;border-radius:14px;font:15px/1.45 system-ui";
  dialog.innerHTML = `
    <form method="dialog"><button class="mini-btn" style="float:right">Close</button></form>
    <h2>Long Point</h2>
    <label style="color:#ffc270">Solid
      <select aria-label="Solid shoreline"><option>1933</option><option>1994</option></select>
    </label>
    <label style="color:#65efe5">Dashed
      <select aria-label="Dashed shoreline"><option>2018</option><option>1994</option></select>
    </label>
    <button class="mini-btn" data-share>Copy map link</button>
    <input hidden readonly aria-label="Map link" data-url>
    <p role="status"></p>
    <svg style="display:block;width:100%;max-height:46dvh;background:#0a1c2c;margin:8px 0" viewBox="1800 5300 3800 3700" role="img" aria-label="High-water lines on one north-up map. The surveyed tip reaches farther north in 2018 than in 1933.">
      <g fill="#c9e1ef" font-size="116">
        <text x="2000" y="5640">↑ N</text>
        <text x="2120" y="6340">Harbor</text>
        <text x="4500" y="8210">Cape Cod Bay</text>
        <path stroke="#c9e1ef" stroke-width="18" d="M4400 8650h1000"/>
        <text x="4650" y="8850">1,000 ft</text>
      </g>
      <g fill="none" stroke-width="27" stroke-linecap="round">
        <path data-year stroke="#ffc270"/>
        <path data-year stroke="#65efe5" stroke-dasharray="58 50"/>
      </g>
    </svg>
    <label>Fade solid line <input type="range" min="0" max="100" value="100" aria-label="Solid shoreline opacity"></label>
    <p>Earlier high-water marks and the 2018 lidar mean high water line use different methods. Tide, survey error and missing segments can affect apparent movement. Local uncertainty is unquantified. Gaps are left open.</p>
    <p>© Commonwealth of Massachusetts, EEA / CZM · USGS
      <a style="color:#65efe5" target="_blank" rel="noopener" href="https://www.arcgis.com/home/item.html?id=e6295fcb5f2240b791a845c96547b908">High Water Shorelines</a>.
      Approximate planning data only.
    </p>`;
  host.append(open);
  document.body.append(dialog);
  const [a, b] = dialog.querySelectorAll("select");
  const fade = dialog.querySelector<HTMLInputElement>("input[type=range]")!;
  const paths = dialog.querySelectorAll<SVGPathElement>("path[data-year]");
  const status = dialog.querySelector("p")!;
  let lines: Shorelines | undefined;
  function draw() {
    if (!lines) return;
    status.textContent = a.value === b.value ? "Both lines show the same survey." : "Same position and scale · EPSG:2249";
    [a,b].forEach((select,i) => {
      paths[i].setAttribute("d", lines![select.value].map(line => "M" + line.join("L")).join(""));
    });
    paths[0].style.opacity = String(Number(fade.value)/100);
  }
  async function show() {
    if (!dialog.open) dialog.showModal();
    status.textContent = "Loading surveys…";
    try {
      if (!lines) {
        const shoreUrl = resolveCatalogPath("coast.shoreline", import.meta.env.BASE_URL, "data/replay/shore.json");
        const response = await fetch(shoreUrl);
        if (!response.ok) throw Error();
        lines = await response.json();
      }
      draw();
    } catch {
      lines = undefined;
      status.textContent = "Survey lines unavailable. Reconnect and reopen to retry.";
    }
  }
  const copy = dialog.querySelector<HTMLButtonElement>("[data-share]")!;
  const url = dialog.querySelector<HTMLInputElement>("[data-url]")!;
  copy.onclick = async () => {
    url.value = viewUrl({ target: [3700,0,7150], orbit: [4000,0,0.08], scenarios: [], tide: 0,
      replay: { shore: [a.value,b.value,fade.valueAsNumber] } }).href;
    try {
      await navigator.clipboard.writeText(url.value);
      status.textContent = "Map link copied.";
    } catch {
      url.hidden = false;
      url.select();
    }
  };
  open.onclick = show;
  a.onchange = b.onchange = fade.oninput = draw;
  return {
    dispose: () => { open.remove(); dialog.remove(); },
    snapshot: () => dialog.open ? [a.value, b.value, fade.valueAsNumber] : null,
    restore(value: unknown) {
      if (value === null) dialog.close();
      if (!Array.isArray(value) || !["1933","1994"].includes(value[0]) ||
          !["2018","1994"].includes(value[1]) || !Number.isFinite(value[2])) return;
      a.value = value[0];
      b.value = value[1];
      fade.valueAsNumber = Math.max(0,Math.min(value[2],100));
      void show();
    },
  };
}
