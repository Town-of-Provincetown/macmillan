import type { Map as Globe, StyleSpecification } from "maplibre-gl";
import { lonLatToTownXZ, townXZToLonLat } from "../core/coords";
import type { TerrainManifest } from "../town/terrain";
import "maplibre-gl/dist/maplibre-gl.css";
import "./world.css";

export type LocalView = { x: number; z: number; radius: number };
export type Destination = LocalView | "pier" | null;
const pier = townXZToLonLat(325,240);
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

// Composite the local orthophotos in survey coordinates. Feather the survey
// boundary so the square extent of a terrain tile never becomes a coastline.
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
  const mask = ctx.createRadialGradient(1024,1024,450,1024,1024,1000);
  mask.addColorStop(0,"black");
  mask.addColorStop(1,"transparent");
  ctx.globalCompositeOperation = "destination-in";
  ctx.fillStyle = mask;
  ctx.fillRect(0,0,2048,2048);
  map.addSource("town",{type:"canvas",canvas,animate:false,coordinates:[
    townXZToLonLat(xMin,zMin),townXZToLonLat(xMax,zMin),
    townXZToLonLat(xMax,zMax),townXZToLonLat(xMin,zMax),
  ]});
  map.addLayer({id:"town",type:"raster",source:"town",paint:{
    "raster-opacity":["interpolate",["linear"],["zoom"],9,0,10.5,1],
  }});
}

export async function openWorld(from?: LocalView, initial = false): Promise<Destination> {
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
  let map: Globe | undefined;
  let resolve!: (view: Destination) => void;
  const result = new Promise<Destination>(done => { resolve = done; });
  function finish(destination: Destination) {
    if (!modal.open) return;
    events.abort();
    modal.close();
    modal.remove();
    queueMicrotask(() => map?.remove());
    resolve(destination);
  }
  modal.oncancel = e => { e.preventDefault(); if (!initial) finish(null); };
  modal.onkeydown = e => e.stopPropagation();
  button("earth-pier").onclick = () => finish("pier");
  try {
    const { Map, LngLat } = await import("maplibre-gl");
    if (!modal.open) return result;
    const home = () => ({center,zoom:homeZoom()+Math.log2(Math.cos(center[1]*Math.PI/180))});
    const origin = from ? townXZToLonLat(from.x,from.z) : center;
    const globe = map = new Map({
      container:"planet",style:style(),attributionControl:false,dragRotate:false,
      pitchWithRotate:false,maxPitch:0,minZoom:Math.min(0,homeZoom()-1),maxZoom:16,
      ...(from ? {center:origin,zoom:Math.log2(radiusAtZero(origin[1])/from.radius)} : home()),
    });
    globe.touchZoomRotate.disableRotation();
    const point = new LngLat(...pier);
    let ready = false;
    let loadingTown = false;
    let lastLabel = "";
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
      if (ready && !loadingTown && zoom>=8 && globe.getBounds().contains(point)) {
        loadingTown = true;
        addTown(globe,events.signal).catch(() => {
          loadingTown = false;
          if (modal.open) status.textContent = "Local imagery unavailable";
        });
      }
    };
    const networkStatus = () => {
      status.textContent = navigator.onLine ? "" : "Offline · Base globe and town imagery";
    };
    window.addEventListener("online",networkStatus,{signal:events.signal});
    window.addEventListener("offline",networkStatus,{signal:events.signal});
    globe.on("style.load",() => { ready = true; update(); });
    globe.on("load",() => { networkStatus(); update(); });
    globe.on("idle",update);
    globe.on("move",update);
    globe.on("resize",update);
    globe.on("moveend",() => {
      const {lng,lat} = globe.getCenter().wrap();
      const radius = radiusAtZero(lat)/2**globe.getZoom();
      if (radius>14500 || Math.abs(lng-pier[0])>.12 || Math.abs(lat-pier[1])>.07) return;
      const [x,z] = lonLatToTownXZ(lng,lat);
      if (x>=-19500 && x<=11500 && z>=-13500 && z<=9500) finish({x,z,radius});
    });
    globe.on("error",e => {
      if (navigator.onLine && "sourceId" in e && (e.sourceId === "imagery" || e.sourceId === "relief"))
        status.textContent = "Some satellite tiles unavailable";
    });
    button("earth-home").onclick = () => globe.jumpTo(home());
    const duration = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 220;
    button("earth-in").onclick = () => globe.zoomIn({duration});
    button("earth-out").onclick = () => globe.zoomOut({duration});
    light.onclick = () => {
      if (globe.getZoom()>=10) finish("pier");
      else globe.jumpTo({center:pier,zoom:Math.min(11,Math.log2(radiusAtZero(pier[1])/21000))});
    };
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
