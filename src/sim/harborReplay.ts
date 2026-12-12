import type { AppController } from "../ui/controls";
import type { LiveVesselTelemetry, VesselFeedAdapter } from "../core/types";
import { mountShoreline } from "../ui/shoreline";
import { SimulatedScheduleAdapter } from "./marineOps";
import { PlaybackClock } from "./playbackClock";
import { sampleTide, sampleTrack, type HarborDay } from "./daySamples";

const dates = ["2024-07-15","2024-12-21"];
const local = (second: number) => new Date(Math.min(second,86399)*1000).toISOString().slice(11,19);
const names = ["Passenger 1","Passenger 2","Fishing 1","Fishing 2","Leisure"];

export function createHarborReplay(app: AppController) {
  const { env, marineOps: marine, sceneCtx: { controls, layers } } = app;
  const shore = mountShoreline(document.getElementById("explore-tools")!);
  const clock = new PlaybackClock(86400,1440);
  const routes = marine.navigation.fairways;
  const simulated = new SimulatedScheduleAdapter(routes.filter(r=>r.vesselType==="trawler"));
  const box = document.createElement("section");
  box.style.cssText = "display:grid;gap:7px;margin:8px 0;font-size:13px;line-height:1.4";
  box.innerHTML = `
    <strong>One day in the harbor</strong>
    <select aria-label="Harbor day">
      <option value="">Current session</option>
      <option value="2024-07-15">July 15, 2024 · Summer</option>
      <option value="2024-12-21">December 21, 2024 · Winter</option>
    </select>
    <span role="status"></span>
    <div hidden>
      <output aria-live="off"></output>
      <input type="range" style="width:100%" min="0" max="86399" step="1" aria-label="Seek harbor day">
      <input type="time" step="1" aria-label="Eastern local time">
      <button class="mini-btn" data-play>Play</button>
      <button class="mini-btn" data-reset>Restart</button>
      <select aria-label="Playback speed">
        <option value="24">1/60×</option><option value="360">¼×</option>
        <option value="1440" selected>1× · 60s</option><option value="2880">2×</option>
      </select>
      <select aria-label="Follow a vessel"></select>
      <button class="mini-btn" data-next>Next movement</button>
      <p>NOAA predicted tide · KPVC wind and sky · modeled sun, waves and lights. Live weather paused. Flood and equipment readings stay on the previous session.</p>
      <button class="mini-btn" data-exit>Return to session</button>
    </div>`;
  document.getElementById("marine-tools")!.append(box);
  const [date, speed, follow] = box.querySelectorAll("select");
  const [range, time] = box.querySelectorAll("input");
  const [play, restart, next, exit] = box.querySelectorAll("button");
  const info = box.querySelector("span")!;
  const output = box.querySelector("output")!;
  const panel = box.querySelector("div")!;
  const badge = document.createElement("button");
  badge.hidden = true;
  badge.style.cssText = "position:fixed;bottom:10%;left:50%;transform:translateX(-50%);background:#072c40;color:white;padding:8px;border-radius:10px;z-index:120";
  document.body.append(badge);

  function session() {
    return {
      sky: {...env.state}, solar: app.solarAnalysis.isPlaying(), pinned:env.isLivePinned(), feed:marine.getVesselFeedAdapter(),
      layers: ["vesselTraffic","navAids","waveExposure","ukcOverlay"].map(id=>[id,layers.isVisible(id)] as const),
      target: controls.tTarget.clone(), radius:controls.tRadius, theta:controls.tTheta, phi:controls.tPhi,
    };
  }
  let saved: ReturnType<typeof session> | undefined;
  let day: HarborDay | undefined;
  let request: AbortController | undefined;
  let vessels: LiveVesselTelemetry[] = [];
  let last = -1;
  let lastWeather: number | undefined;
  const adapter: VesselFeedAdapter = {
    get sourceName() { return day?.tracks.length ? "Harbor day · recorded AIS subset" : "Harbor day · simulated traffic"; },
    sampleVessels: () => vessels,
  };
  function sample(data: HarborDay, sec: number): LiveVesselTelemetry[] {
    if (!data.tracks.length) return simulated.sampleVessels(sec/240).map((v,i)=>({
      ...v,name:"Simulated fishing "+(i+1),callsign:"",status:"Simulated",
    }));
    return data.tracks.flatMap(track=>{
      const p = sampleTrack(track, sec);
      if (!p) return [];
      const r = routes[track.slot];
      return [{...p,id:r.vesselId,name:"AIS · "+names[track.slot],vesselType:r.vesselType,
        role:"Illustration",routeId:r.id,routeName:"Historical track",status:"Recorded AIS",
        draftFt:r.draftFt,lengthFt:r.lengthFt,beamFt:r.beamFt,callsign:""}];
    });
  }
  function stop() {
    request?.abort();
    clock.pause();
    panel.hidden = badge.hidden = true;
    date.value = info.textContent = "";
    if (!saved) return;
    const {sky,solar,pinned,feed,target,radius,theta,phi} = saved;
    day = undefined;
    marine.setVesselFeedAdapter(feed);
    for (const [id,v] of saved.layers) layers.setVisible(id,v);
    controls.tTarget.copy(target);
    Object.assign(controls,{tRadius:radius,tTheta:theta,tPhi:phi});
    env.applyDateIso(sky.isoDate);
    env.applySun(sky.hour);
    env.applyWeather(sky.weather,sky.windKt,sky.windDirDeg);
    env.state.windCustom = sky.windCustom;
    const level = app.state.waterLevelNAVD88;
    app.water.setWaterLevel(level);
    app.pier.updateWaterAndFloats(level);
    marine.setWaterLevel(level);
    saved = undefined;
    window.dispatchEvent(new Event("harbor-replay-stop"));
    window.dispatchEvent(new Event("harbor-seek"));
    if (pinned) env.setLivePinned(true);
    else if (solar) app.solarAnalysis.play();
  }
  function update(tSec: number) {
    if (!day) return tSec;
    const sec = Math.min(86399,clock.update());
    play.textContent = clock.playing ? "Pause" : "Play";
    if (last===sec) return sec/1440;
    last = sec;
    const level = sampleTide(day,sec);
    // Visual playback is isolated from the flood engine and equipment alerts.
    app.water.setWaterLevel(level);
    app.pier.updateWaterAndFloats(level);
    marine.setVisualTide(level);
    if (sec <= 85500) env.applySun(sec/3600);
    else {
      // The engineering slider tops out at the last quarter-hour.
      env.state.hour = sec/3600;
      env.applyEnvironment();
    }
    const wx = day.weather.find(w=>sec>=w[0] && sec-w[0]<3600);
    if (lastWeather!==wx?.[0]) {
      lastWeather = wx?.[0];
      const sky = wx?.[3];
      env.applyWeather(sky==="OVC"?"overcast":sky==="CLR"?"clear":"partly_cloudy",wx?.[2]??0,wx?.[1]??0);
    }
    vessels = sample(day,sec);
    const target = vessels.find(v=>v.id===follow.value);
    if (target) {
      controls.tTarget.set(target.x,level,target.z);
      controls.target.copy(controls.tTarget);
    }
    range.value = String(Math.floor(sec));
    if (time!==document.activeElement) time.value = local(sec);
    const label = local(sec)+(day.date===dates[0]?" EDT":" EST");
    output.textContent = label+" · "+level.toFixed(2)+" ft NAVD88 · "+
      (wx?.[1]==null?"wind direction unavailable (illustrative)":"wind "+wx[2]+" kt")+
      (follow.value && !target?" · track gap":" · "+vessels.length+" visible");
    badge.textContent = (day.tracks.length?"AIS subset":"Simulated traffic")+" · "+label+" · Exit";
    return sec/1440;
  }
  function seek(sec: number) {
    window.dispatchEvent(new Event("harbor-replay-start"));
    window.dispatchEvent(new Event("harbor-seek"));
    clock.seek(sec);
    last = -1;
    update(0);
  }
  async function load(dateKey: string, second: number) {
    if (!dates.includes(dateKey)) return stop();
    clock.pause();
    request?.abort();
    const controller = request = new AbortController();
    date.value = dateKey;
    info.textContent = "Loading day…";
    try {
      const res = await fetch(import.meta.env.BASE_URL+"data/replay/"+dateKey+".json", {signal:controller.signal});
      if (!res.ok) throw Error();
      const data: HarborDay = await res.json();
      if (controller.signal.aborted) return;
      if (data.date!==dateKey || data.version!==1 || data.tide.length!==241 ||
          !data.tide.every(Number.isFinite) || !Array.isArray(data.weather) || !Array.isArray(data.tracks)) throw Error();
      window.dispatchEvent(new Event("harbor-replay-start"));
      saved ??= session();
      app.solarAnalysis.pause();
      env.setLivePinned(false);
      env.applyDateIso(dateKey);
      lastWeather = -Infinity;
      day = data;
      marine.setVesselFeedAdapter(adapter);
      for (const [id] of saved.layers) layers.setVisible(id,id==="vesselTraffic"||id==="navAids");
      panel.hidden = badge.hidden = false;
      follow.replaceChildren(new Option("Free navigation",""));
      if (day.tracks.length) {
        for (const t of day.tracks) follow.add(new Option("Follow "+names[t.slot],routes[t.slot].vesselId));
      } else {
        for (const r of routes.filter(r=>r.vesselType==="trawler")) follow.add(new Option("Follow simulated "+follow.length,r.vesselId));
      }
      next.hidden = !day.tracks.length;
      info.textContent = day.tracks.length ?
        day.tracks.length+" selected USCG / MarineCadastre AIS track(s). Small craft may lack transmitters. Gaps over 5 min hidden. Models illustrative." :
        "Simulated fishing traffic. Too few usable AIS movements for this day.";
      seek(second);
    } catch {
      if (controller.signal.aborted) return;
      stop();
      info.textContent = "Day unavailable. Reconnect or prepare the offline copy, then select a day again.";
    }
  }
  date.onchange = () => void load(date.value,day?clock.second:0);
  range.oninput = () => { clock.pause(); seek(range.valueAsNumber); };
  time.onchange = () => { clock.pause(); seek(time.valueAsNumber/1000); };
  speed.onchange = () => { clock.rate = Number(speed.value); };
  follow.onchange = () => seek(clock.second);
  play.onclick = () => {
    if (clock.playing) clock.pause();
    else {
      window.dispatchEvent(new Event("harbor-replay-start"));
      clock.play();
    }
    update(0);
  };
  restart.onclick = () => seek(0);
  next.onclick = () => {
    if (!day) return;
    clock.pause();
    const starts = day.tracks.filter(t=>!follow.value || routes[t.slot].vesselId===follow.value)
      .flatMap(t=>t.segments.flatMap(run=>run.filter(p=>p[3]>1).map(p=>p[0]))).sort((a,b)=>a-b);
    seek(starts.find(t=>t>clock.second) ?? starts[0] ?? 0);
  };
  exit.onclick = badge.onclick = stop;
  document.addEventListener("visibilitychange", () => { if (document.hidden) clock.pause(); });
  window.addEventListener("storm-replay-start",stop);
  window.addEventListener("ferry-tour-start",stop);
  for (const name of ["click","input"]) document.addEventListener(name,event=>{
    if (saved && event.target instanceof Element && event.target.closest(
      "#btn-live,#tide-slider,.tide-presets,#sun-slider,#date-picker,#doy-slider,#weather-grid,#tod-presets,#season-presets"
    )) stop();
  }, true);
  return {
    update,
    snapshot: () => day ? {day:day.date, second:clock.second, shore:shore.snapshot()} :
      shore.snapshot() ? {shore:shore.snapshot()} : null,
    async restore(value: unknown) {
      if (!value || typeof value!=="object") return;
      const v = value as {day?:string;second?:number;shore?:unknown};
      if (typeof v.day==="string" && dates.includes(v.day) && typeof v.second==="number" &&
          Number.isFinite(v.second) && v.second>=0 && v.second<=86400) await load(v.day,v.second);
      shore.restore(v.shore);
    },
  };
}
