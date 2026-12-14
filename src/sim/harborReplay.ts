import type { AppController } from "../ui/controls";
import { mountShoreline } from "../ui/shoreline";
import { PlaybackClock } from "./playbackClock";
import { conditions, replayDates as dates, validDay, type HarborDay } from "./daySamples";

export function createHarborReplay(app: AppController) {
  const { env, marineOps: marine, sceneCtx: { layers } } = app;
  const shore = mountShoreline(document.getElementById("explore-tools")!);
  const clock = new PlaybackClock(86400,1440);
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
      <input type="range" style="width:100%" min="0" max="86400" step="1" aria-label="Seek harbor day">
      <input type="time" step="1" aria-label="Eastern local time">
      <button class="mini-btn" data-play>Play</button>
      <button class="mini-btn" data-reset>Restart</button>
      <select aria-label="Playback speed">
        <option value="24">1/60×</option><option value="360">¼×</option>
        <option value="1440" selected>1× · 60s</option><option value="2880">2×</option>
      </select>
      <p>Midnight to midnight Eastern. NOAA 8446121 tide predictions every six minutes, interpolated. KPVC airport wind and sky via IEM, held up to one hour. Modeled sun, waves and lights. Live weather paused. Flood and equipment readings stay on the previous session.</p>
      <button class="mini-btn" data-exit>Return to session</button>
    </div>`;
  document.getElementById("marine-tools")!.append(box);
  const [date, speed] = box.querySelectorAll("select");
  const [range, time] = box.querySelectorAll("input");
  const [play, restart, exit] = box.querySelectorAll("button");
  const info = box.querySelector("span")!;
  const output = box.querySelector("output")!;
  const panel = box.querySelector("div")!;
  const badge = document.createElement("button");
  badge.hidden = true;
  badge.style.cssText = "position:fixed;bottom:10%;left:50%;transform:translateX(-50%);background:#072c40;color:white;padding:8px;border-radius:10px;z-index:120";
  document.body.append(badge);

  function session() {
    return {
      wind: marine.state.windPreset, sky: {...env.state}, solar: app.solarAnalysis.isPlaying(), pinned:env.isLivePinned(),
      layers: ["navAids","waveExposure","ukcOverlay"].map(id=>[id,layers.isVisible(id)] as const),
    };
  }
  let saved: ReturnType<typeof session> | undefined;
  let day: HarborDay | undefined;
  let request: AbortController | undefined;
  let last = -1;
  let lastWeather: number | undefined;
  function stop() {
    request?.abort();
    request = undefined;
    clock.pause();
    panel.hidden = badge.hidden = true;
    date.value = info.textContent = "";
    if (!saved) return;
    const {sky,solar,pinned} = saved;
    day = undefined;
    for (const [id,v] of saved.layers) layers.setVisible(id,v);
    marine.setWindPreset(saved.wind);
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
    app.state.livePinned = pinned && navigator.onLine;
    if (app.state.livePinned) env.setLivePinned(true);
    else if (solar) app.solarAnalysis.play();
  }
  function update(tSec: number) {
    if (!day) return tSec;
    const sec = clock.update();
    const action = clock.playing ? "Pause" : "Play";
    if (play.textContent !== action) play.textContent = action;
    if (last===sec) return sec/1440;
    last = sec;
    const { level, localDate, hour, report: wx, label, description, time: local } = conditions(day, sec);
    // Visual playback is isolated from the flood engine and equipment alerts.
    app.water.setWaterLevel(level);
    app.pier.updateWaterAndFloats(level);
    marine.setVisualTide(level);
    if (env.state.isoDate !== localDate) env.applyDateIso(localDate);
    if (hour <= 23.75) env.applySun(hour);
    else {
      // The engineering slider tops out at the last quarter-hour.
      env.state.hour = hour;
      env.applyEnvironment();
    }
    if (lastWeather!==wx?.[0]) {
      lastWeather = wx?.[0];
      const sky = wx?.[3];
      env.applyWeather(sky==="OVC"?"overcast":sky==="CLR"?"clear":"partly_cloudy",wx?.[2]??0,wx?.[1]??0);
    }
    range.value = String(Math.floor(sec));
    if (time!==document.activeElement) time.value = local;
    output.textContent = description;
    badge.textContent = label+" · Exit replay";
    return sec/1440;
  }
  function seek(sec: number) {
    window.dispatchEvent(new Event("harbor-replay-start"));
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
      if (!validDay(data, dateKey)) throw Error();
      window.dispatchEvent(new Event("harbor-replay-start"));
      saved ??= session();
      app.solarAnalysis.pause();
      app.state.livePinned = false;
      env.setLivePinned(false);
      marine.setWindPreset("live");
      env.applyDateIso(dateKey);
      lastWeather = -Infinity;
      day = data;
      for (const [id] of saved.layers) layers.setVisible(id,id==="navAids");
      panel.hidden = badge.hidden = false;
      info.textContent = "";
      seek(second);
    } catch {
      if (controller.signal.aborted) return;
      stop();
      info.textContent = "Day unavailable. Reconnect or prepare the offline copy, then select a day again.";
    }
  }
  date.onchange = () => void load(date.value,day?clock.second:0);
  range.oninput = () => { clock.pause(); seek(range.valueAsNumber); };
  time.onchange = () => {
    if (Number.isFinite(time.valueAsNumber)) {
      clock.pause();
      seek(time.valueAsNumber/1000);
    }
  };
  time.onblur = () => { if (day) time.value = conditions(day,clock.second).time; };
  speed.onchange = () => { clock.rate = Number(speed.value); };
  play.onclick = () => {
    if (clock.playing) clock.pause();
    else {
      window.dispatchEvent(new Event("harbor-replay-start"));
      clock.play();
    }
    update(0);
  };
  restart.onclick = () => seek(0);
  exit.onclick = badge.onclick = stop;
  document.addEventListener("visibilitychange", () => { if (document.hidden) clock.pause(); });
  window.addEventListener("storm-replay-start",stop);
  for (const name of ["click","input"]) document.addEventListener(name,event=>{
    if ((saved || request) && event.target instanceof Element && event.target.closest(
      "#btn-live,#compare-single,#compare-threshold,#compare-base,#compare-ryder,#compare-all,#compare-dry,#flood-comparison [data-level],#solar-presets,#btn-solar-sweep,#marine-wind-presets,#tide-slider,.tide-presets,#sun-slider,#date-picker,#doy-slider,#weather-grid,#tod-presets,#season-presets"
    )) {
      // The live button itself switches the feed on after this capture handler.
      if (saved && event.target.closest("#btn-live")) saved.pinned = false;
      stop();
    }
  }, true);
  return {
    update,
    pauseForMap() {
      clock.pause();
      request?.abort();
      date.value = day?.date ?? "";
      info.textContent = "";
      return this.snapshot();
    },
    resumeFromMap() {
      last = -1;
      update(0);
    },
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
