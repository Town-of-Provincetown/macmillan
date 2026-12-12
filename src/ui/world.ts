import { townXZToLonLat } from "../core/coords";
import type { TerrainBounds, TerrainManifest } from "../town/terrain";
import coast from "./coast.json";
import "./world.css";

// Same point as the waterfront map's pier view, in survey feet.
const x = 325, z = 240;
const [lon, lat] = townXZToLonLat(x, z);
const rad = Math.PI / 180;
const north = Math.asinh(Math.tan(lat * rad)) / rad;
const feetPerDegree = 6378137 * rad * Math.cos(lat * rad) / .3048;
const clamp = (n: number) => Math.min(1, Math.max(0, n));
const land = coast.map(path => new Path2D(path));

export function openWorld(automatic = false): Promise<boolean> {
  const modal = document.createElement("dialog");
  modal.id = "world-map";
  modal.setAttribute("aria-label", "World map to MacMillan Pier");
  modal.innerHTML = `
    <canvas aria-label="World coastlines. Only Provincetown, Massachusetts has a digital twin."></canvas>
    <header><small>PROVINCETOWN · DIGITAL TWIN</small><h2></h2></header>
    <div class="site"><strong></strong><span>Massachusetts, USA</span></div>
    <footer>
      <div><button type="button" id="world-start">World</button>
      <input type="range" min="0" max="1000" value="0" aria-label="Zoom from world to MacMillan Pier">
      <button type="button" id="world-go">Zoom to pier</button></div>
      <button type="button" id="world-skip">Open MacMillan Pier →</button>
    </footer>`;
  const canvas = modal.querySelector("canvas")!;
  const context = canvas.getContext("2d");
  if (!context) return Promise.resolve(true);
  const ctx = context;
  const site = modal.querySelector<HTMLElement>(".site")!;
  const title = modal.querySelector("h2")!;
  const range = modal.querySelector("input")!;
  const go = modal.querySelector<HTMLButtonElement>("#world-go")!;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let zoom = 0;
  let frame = 0;
  const tiles: { image: HTMLImageElement; bounds: TerrainBounds }[] = [];

  function draw() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(devicePixelRatio, 2);
    if (canvas.width !== Math.round(w*dpr) || canvas.height !== Math.round(h*dpr)) {
      canvas.width = Math.round(w*dpr);
      canvas.height = Math.round(h*dpr);
    }
    const start = Math.min(w/380, h/245);
    const scale = start * Math.pow(Math.min(w,h) * feetPerDegree / 2600 / start, zoom);
    const px = w/2 + lon * start * (1-clamp(zoom*4));
    const py = h/2 - (north-16) * start * (1-clamp(zoom*4));
    const span = Math.max(w,h)/scale;
    ctx.setTransform(dpr,0,0,dpr,0,0);
    ctx.clearRect(0,0,w,h);
    ctx.save();
    ctx.translate(px-lon*scale, py+north*scale);
    ctx.scale(scale,scale);
    const path = land[span > 50 ? 0 : span > 6 ? 1 : 2];
    ctx.fillStyle = "#24465a";
    ctx.fill(path, "evenodd");
    ctx.strokeStyle = "#558399";
    ctx.lineWidth = .75/scale;
    ctx.stroke(path);
    ctx.restore();

    // The grid is geographic context only. No observations outside the twin.
    if (span > 25) {
      ctx.globalAlpha = clamp((span-25)/40);
      ctx.strokeStyle = "#afd3e91c";
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let deg = -180; deg <= 180; deg += 30) {
        const col = px + (deg-lon)*scale;
        ctx.moveTo(col,py+(north-180)*scale);
        ctx.lineTo(col,py+(north+180)*scale);
        if (Math.abs(deg) > 60) continue;
        const row = py + (north-Math.asinh(Math.tan(deg*rad))/rad)*scale;
        ctx.moveTo(px+(-180-lon)*scale,row);
        ctx.lineTo(px+(180-lon)*scale,row);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    const unit = scale / feetPerDegree;
    const tileWidth = 64000*unit;
    const opacity = clamp(Math.log2(tileWidth / 60) / 2);
    if (opacity) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(px,py,26000*unit,0,Math.PI*2);
      ctx.clip();
      ctx.globalAlpha = opacity;
      for (const {image, bounds:b} of tiles) {
        if (!image.naturalWidth) continue;
        const left = Math.round(px+(b.xMin-x)*unit), top = Math.round(py+(b.zMin-z)*unit);
        ctx.drawImage(image,left,top,Math.round(px+(b.xMax-x)*unit)-left,Math.round(py+(b.zMax-z)*unit)-top);
      }
      ctx.restore();
    }
    site.style.left = px+"px";
    site.style.top = py+"px";
    const pier = tileWidth > Math.min(w,h)*2;
    site.querySelector("strong")!.textContent = pier ? "MacMillan Pier" : "Provincetown";
    title.textContent = pier ? "Provincetown Harbor" : span < 2 ? "Cape Cod" : span < 12 ? "New England" : span < 140 ? "North Atlantic" : "World";
    range.value = String(Math.round(zoom*1000));
    range.setAttribute("aria-valuetext", title.textContent);
  }

  function pause() {
    cancelAnimationFrame(frame);
    frame = 0;
    go.textContent = zoom === 1 ? "Enter" : "Zoom to pier";
  }
  function play() {
    if (frame) return pause();
    if (reduced.matches || zoom === 1) return modal.close("pier");
    const from = zoom;
    const start = performance.now() + (zoom === 0 ? 1400 : 0);
    go.textContent = "Pause";
    function tick(now: number) {
      const t = clamp((now-start)/(5000*(1-from)));
      zoom = from + (1-from)*t*t*(3-2*t);
      draw();
      if (t === 1) modal.close("pier");
      else frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
  }
  function seek(value: number) {
    zoom = clamp(value);
    pause();
    draw();
  }
  range.oninput = () => seek(range.valueAsNumber/1000);
  range.onpointerdown = pause;
  modal.onwheel = e => { e.preventDefault(); seek(zoom - Math.sign(e.deltaY)*.035); };
  modal.onkeydown = e => e.stopPropagation();
  modal.querySelector<HTMLButtonElement>("#world-start")!.onclick = () => seek(0);
  modal.querySelector<HTMLButtonElement>("#world-skip")!.onclick = () => modal.close("pier");
  go.onclick = play;
  document.body.append(modal);
  modal.showModal();
  const observer = new ResizeObserver(draw);
  observer.observe(canvas);
  draw();
  if (automatic) play();

  const base = import.meta.env.BASE_URL + "data/terrain/";
  fetch(base+"manifest.json").then(r => r.json()).then((manifest: TerrainManifest) => {
    if (!modal.open) return;
    for (const level of ["lod0","lod2"] as const) {
      for (const {bounds,texture} of manifest.lods[level].tiles) {
        const image = new Image();
        image.onload = () => { if (modal.open && !frame) draw(); };
        image.src = base+texture;
        tiles.push({image,bounds});
      }
    }
  }).catch(() => { /* Keep the coastline and pier marker available offline. */ });
  return new Promise(resolve => {
    modal.onclose = () => {
      pause();
      observer.disconnect();
      modal.remove();
      resolve(modal.returnValue === "pier");
    };
  });
}
