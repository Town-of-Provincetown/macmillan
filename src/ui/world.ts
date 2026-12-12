import type { CanvasSourceSpecification, Map as Globe, StyleSpecification } from "maplibre-gl";
import approachImagery from "./approachImagery.json";
import { lonLatToTownXZ, townXZToLonLat } from "../core/coords";
import type { TerrainManifest } from "../town/terrain";
import "maplibre-gl/dist/maplibre-gl.css";
import "./world.css";

export type LocalView = { x: number; z: number; radius: number };
export type Destination = {
  view: LocalView | "pier";
  approachPier: boolean;
  reveal?: () => void;
};
const pierCenter = {x:325, z:240};
const pier = townXZToLonLat(pierCenter.x,pierCenter.z);
const center: [number,number] = [-58,32];
const base = new URL(import.meta.env.BASE_URL + "data/", document.baseURI).href;
const nasa = "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_ShadedRelief_Bathymetry/default/GoogleMapsCompatible_Level8";
const sentinel = "https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g";

// Match the vertical field of view of the north-up town camera to Web Mercator.
function radiusAtZero(lat: number) {
  const feetPerPixel = 40075016.69 * Math.cos(lat*Math.PI/180) / (512*.3048);
  return innerHeight * feetPerPixel / (2*Math.tan(23*Math.PI/180));
}
function homeZoom() {
  const diameter = Math.min(innerWidth*.89,innerHeight*.86);
  const radius = diameter/2;
  const perspective = 1.5*innerHeight;
  const globeRadius = radius * (Math.hypot(1,radius/perspective) + radius/perspective);
  return Math.log2(globeRadius * 2*Math.PI/512);
}

function style(): StyleSpecification {
  return {
    version:8, projection:{type:"globe"},
    sky:{"atmosphere-blend":["interpolate",["linear"],["zoom"],0,.65,4,.3,6,0]},
    sources:{
      earth:{type:"raster",tiles:[base+"earth/{z}-{x}-{y}.jpg"],tileSize:256,maxzoom:2},
      relief:{type:"raster",tiles:[nasa+"/{z}/{y}/{x}.jpeg"],tileSize:256,minzoom:3,maxzoom:8},
      imagery:{type:"raster",tiles:[sentinel+"/{z}/{y}/{x}.jpg"],tileSize:256,minzoom:7,maxzoom:13},
    },
    layers:[
      {id:"earth",type:"raster",source:"earth"},
      {id:"relief",type:"raster",source:"relief",minzoom:2},
      {id:"imagery",type:"raster",source:"imagery",minzoom:6,
        paint:{"raster-opacity":["interpolate",["linear"],["zoom"],6,0,7.5,1]}},
    ],
  };
}

// Feather the edges so a rectangular image boundary never looks like a coastline.
function addMosaic(map: Globe, id: string, ctx: CanvasRenderingContext2D,
  coordinates: CanvasSourceSpecification["coordinates"], zoom: number, before?: string) {
  const {canvas} = ctx;
  const r = canvas.width/2;
  const mask = ctx.createRadialGradient(r,r,r*.45,r,r,r*.98);
  mask.addColorStop(0,"black");
  mask.addColorStop(1,"transparent");
  ctx.globalCompositeOperation = "destination-in";
  ctx.fillStyle = mask;
  ctx.fillRect(0,0,canvas.width,canvas.height);
  map.addSource(id,{type:"canvas",canvas,animate:false,coordinates});
  map.addLayer({id,type:"raster",source:id,paint:{
    "raster-opacity":["interpolate",["linear"],["zoom"],zoom,0,zoom+1.5,1],
  }},before);
}

// A fast zoom can outrun remote tiles. Keep the coast visible between the
// bundled globe and the town survey, even in an offline meeting.
async function addRegions(map: Globe, signal: AbortSignal) {
  for (const {id,bounds:[west,south,east,north],zoom} of approachImagery) {
    const photo = new Image();
    photo.src = base+"earth/"+id+".jpg";
    await photo.decode();
    if (signal.aborted) return;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = photo.naturalWidth;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(photo,0,0);
    addMosaic(map,id,ctx,[[west,north],[east,north],[east,south],[west,south]],zoom,"imagery");
  }
}

// Composite the local orthophotos in survey coordinates.
async function addTown(map: Globe, signal: AbortSignal) {
  const root = base+"terrain/";
  const manifest: TerrainManifest = await (await fetch(root+"manifest.json",{signal})).json();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 2048;
  const ctx = canvas.getContext("2d")!;
  const {xMin,xMax,zMin,zMax} = manifest.lods.lod0.tiles[0].bounds;
  const scale = canvas.width/(xMax-xMin);
  for (const level of ["lod0","lod1"] as const) {
    await Promise.all(manifest.lods[level].tiles.map(async ({bounds:b,texture}) => {
      const photo = new Image();
      photo.src = root+texture;
      await photo.decode();
      if (!signal.aborted) ctx.drawImage(photo,(b.xMin-xMin)*scale,(b.zMin-zMin)*scale,
        (b.xMax-b.xMin)*scale,(b.zMax-b.zMin)*scale);
    }));
    if (signal.aborted) return;
  }
  addMosaic(map,"town",ctx,[
    townXZToLonLat(xMin,zMin),townXZToLonLat(xMax,zMin),
    townXZToLonLat(xMax,zMax),townXZToLonLat(xMin,zMax),
  ],9);
}

// Keep the last aerial view under the loading controls until Three draws its
// first frame. A closed dialog must not block the retry or 2D fallback UI.
function holdGlobe(map: Globe, credit: HTMLElement) {
  const cover = document.createElement("div");
  cover.id = "world-handoff";
  cover.inert = true;
  cover.append(map.getContainer(),credit);
  document.body.append(cover);
  return () => {
    const release = () => {
      cover.remove();
      map.remove();
    };
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return release();
    cover.style.pointerEvents = "none";
    const fade = cover.animate({opacity:[1,0]}, {duration:260,fill:"forwards"});
    fade.finished.then(release,release);
  };
}

export async function openWorld(from?: LocalView, initial = false): Promise<Destination | null> {
  const modal = document.createElement("dialog");
  modal.id = "world-map";
  modal.setAttribute("aria-label","Earth");
  modal.innerHTML = `
    <div id="planet"></div>
    <button id="town-light" hidden><span>Provincetown</span></button>
    <div class="earth-actions">
      <button id="earth-home" title="Whole Earth" aria-label="Whole Earth">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
          <circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>
        </svg>
      </button>
      <button id="earth-in" aria-label="Zoom in">+</button>
      <button id="earth-out" aria-label="Zoom out">−</button>
    </div>
    <button id="earth-pier" title="Open MacMillan Pier"><i></i>MacMillan Pier</button>
    <div id="earth-credit">
      <a href="https://earthdata.nasa.gov/" target="_blank" rel="noopener">NASA Blue Marble</a> ·
      <a href="https://cloudless.eox.at/" target="_blank" rel="noopener">EOxCloudless</a> by
      <a href="https://eox.at/" target="_blank" rel="noopener">EOX IT Services GmbH</a>
      (modified Copernicus Sentinel data 2016 &amp; 2017) ·
      <a href="https://maps.eox.at/" target="_blank" rel="noopener">EOX::Maps</a> · MassGIS
    </div>
    <div id="earth-status" role="status">Loading Earth…</div>`;
  document.body.append(modal);
  modal.showModal();
  const button = (id: string) => modal.querySelector<HTMLButtonElement>("#"+id)!;
  const light = button("town-light");
  const status = modal.querySelector<HTMLElement>("#earth-status")!;
  const events = new AbortController();
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  let map: Globe | undefined;
  let resolve!: (view: Destination | null) => void;
  const result = new Promise<Destination | null>(done => { resolve = done; });
  function finish(view: LocalView | "pier" | null, approachPier = false) {
    if (!modal.open) return;
    events.abort();
    modal.close();
    const reveal = view && map ? holdGlobe(map,modal.querySelector("#earth-credit")!) : undefined;
    modal.remove();
    if (!reveal) queueMicrotask(() => map?.remove());
    resolve(view && {view,approachPier,reveal});
  }
  modal.oncancel = e => { e.preventDefault(); if (!initial) finish(null); };
  modal.onkeydown = e => e.stopPropagation();
  let pierRequested = false;
  button("earth-pier").onclick = () => { pierRequested = true; };
  try {
    const { Map, LngLat } = await import("maplibre-gl");
    if (!modal.open) return result;
    const home = () => ({center,zoom:homeZoom()+Math.log2(Math.cos(center[1]*Math.PI/180))});
    const origin = from ? townXZToLonLat(from.x,from.z) : center;
    const globe = map = new Map({
      container:modal.querySelector<HTMLElement>("#planet")!,style:style(),attributionControl:false,dragRotate:false,
      pitchWithRotate:false,maxPitch:0,minZoom:Math.min(0,homeZoom()-1),maxZoom:16,
      ...(from ? {center:origin,zoom:Math.log2(radiusAtZero(origin[1])/from.radius)} : home()),
    });
    globe.touchZoomRotate.disableRotation();
    const point = new LngLat(...pier);
    let ready = false;
    let loadingTown = false;
    let lastLabel = "";
    const loadTown = () => {
      if (!ready || loadingTown) return;
      loadingTown = true;
      addTown(globe,events.signal).catch(() => {
        if (modal.open) status.textContent = "Local imagery unavailable";
      });
    };
    const update = () => {
      const zoom = globe.getZoom();
      const pos = globe.project(point);
      light.hidden = globe.transform.isLocationOccluded(point) ||
        pos.x<0 || pos.y<0 || pos.x>innerWidth || pos.y>innerHeight;
      light.style.transform = `translate(${pos.x}px,${pos.y}px)`;
      light.classList.toggle("near",zoom>=10);
      const label = zoom>=10 ? "MacMillan Pier" : "Provincetown";
      if (label !== lastLabel) {
        light.querySelector("span")!.textContent = label;
        lastLabel = label;
      }
      if (!loadingTown && zoom>=8 && globe.getBounds().contains(point)) loadTown();
    };
    const approach = (toPier: boolean) => {
      if (toPier && reducedMotion.matches) return finish("pier");
      loadTown();
      const scale = radiusAtZero(pier[1]);
      const zoom = toPier ? Math.min(globe.getMaxZoom(),Math.log2(scale/9000))
        : Math.min(11,Math.log2(scale/21000));
      // Include the pullback when starting zoomed in on a different continent.
      const travel = globe.getCenter().distanceTo(point)/.3048;
      const span = Math.max(scale/2**zoom,scale/2**globe.getZoom());
      const levels = Math.abs(zoom-globe.getZoom()) + 2*Math.log2(1+travel/span);
      const duration = Math.min(3300,700 + 210*levels);
      globe.flyTo({center:pier,zoom,duration,easing:t => t*t*(3-2*t)},
        toPier ? {pierZoom:zoom} : {});
    };
    const networkStatus = () => {
      status.textContent = navigator.onLine ? "" : "Offline · Globe and regional imagery";
    };
    window.addEventListener("online",networkStatus,{signal:events.signal});
    window.addEventListener("offline",networkStatus,{signal:events.signal});
    globe.on("style.load",() => {
      ready = true;
      addRegions(globe,events.signal).catch(() => {
        if (modal.open) status.textContent = "Regional imagery unavailable";
      });
      update();
      button("earth-pier").onclick = () => approach(true);
      if (pierRequested) approach(true);
    });
    globe.on("load",() => { networkStatus(); update(); });
    globe.on("idle",update);
    globe.on("move",update);
    globe.on("resize",update);
    globe.on("moveend",event => {
      const center = globe.getCenter().wrap();
      const {lng,lat} = center;
      const radius = radiusAtZero(lat)/2**globe.getZoom();
      // MapLibre also emits moveend when a gesture interrupts flyTo.
      if ("pierZoom" in event) {
        if (globe.getZoom() === event.pierZoom && center.distanceTo(point) < 1)
          finish({...pierCenter,radius},true);
        return;
      }
      if (radius>14500 || Math.abs(lng-pier[0])>.12 || Math.abs(lat-pier[1])>.07) return;
      const [x,z] = lonLatToTownXZ(lng,lat);
      if (x>=-19500 && x<=11500 && z>=-13500 && z<=9500) finish({x,z,radius});
    });
    globe.on("error",e => {
      if (navigator.onLine && "sourceId" in e && (e.sourceId === "imagery" || e.sourceId === "relief"))
        status.textContent = "Some satellite tiles unavailable";
    });
    button("earth-home").onclick = () => globe.jumpTo(home());
    const duration = reducedMotion.matches ? 0 : 220;
    button("earth-in").onclick = () => globe.zoomIn({duration});
    button("earth-out").onclick = () => globe.zoomOut({duration});
    light.onclick = () => approach(globe.getZoom()>=10);
    // The light is transparent to gestures so a wheel or pinch centered on
    // Provincetown reaches the globe. Keep the button for keyboard activation.
    const overLight = (p: {x:number; y:number}) => {
      const anchor = globe.project(point);
      const dx = p.x-anchor.x, dy = p.y-anchor.y;
      return !light.hidden && (Math.hypot(dx,dy) <= 23 || (Math.abs(dx)<45 && dy>=14 && dy<33));
    };
    globe.on("click", event => { if (overLight(event.point)) light.click(); });
    globe.on("mousemove", event => {
      globe.getCanvas().style.cursor = overLight(event.point) ? "pointer" : "";
    });
    globe.getCanvas().focus();
  } catch (error) {
    console.warn("Globe unavailable",error);
    finish(initial ? "pier" : null);
  }
  return result;
}
