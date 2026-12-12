import { Vector3 } from "three";
import { SimulatedScheduleAdapter } from "../sim/marineOps";
import { computeSolarPosition } from "../env/environment";
import { chapters } from "./chapters";
import type { AppController } from "./controls";

type Context = Pick<AppController, "sceneCtx" | "terrain" | "boardMode" | "env" | "infraAlerts" | "solarAnalysis" | "marineOps">;
const el = (id: string) => document.getElementById(id)!;
const button = (id: string) => el(id) as HTMLButtonElement;
type Workspace = "explore" | "simulate" | "inspect";

export function installArrival({ sceneCtx, terrain, boardMode, env, infraAlerts, solarAnalysis, marineOps }: Context) {
  const drawer = el("drawer");
  const views = el("board-views-popover");
  const viewsBtn = button("btn-views");
  const dockViews = button("btn-dock-views");
  const modes = document.querySelectorAll<HTMLButtonElement>("#public-modes button");
  let workspace: Workspace = "explore";
  function selectWorkspace(mode: Workspace) {
    workspace = mode;
    document.body.dataset.workspace = mode;
    modes.forEach(b => b.setAttribute("aria-pressed", String(b.dataset.workspace === mode)));
    drawer.classList.toggle("collapsed", mode === "explore");
    if (mode !== "explore") {
      const inspect = mode === "inspect";
      el("workspace-title").textContent = inspect ? "Inspect" : "Simulate";
      document.querySelectorAll<HTMLButtonElement>("[data-tab-btn]").forEach(b => {
        b.hidden = inspect !== ["layers", "tools"].includes(b.dataset.tabBtn!);
      });
      boardMode.setActiveDrawerTab(inspect ? "layers" : "tide");
    }
    boardMode.syncDrawerButtonState();
  }
  modes.forEach(b => b.onclick = () => selectWorkspace(b.dataset.workspace as Workspace));
  selectWorkspace("explore");
  // The Board dock and existing engineering controls can also open the drawer.
  new MutationObserver(() => {
    if (drawer.classList.contains("collapsed") && workspace !== "explore") selectWorkspace("explore");
    else if (!drawer.classList.contains("collapsed") && workspace === "explore") selectWorkspace("simulate");
  }).observe(drawer, {attributes:true, attributeFilter:["class"]});
  viewsBtn.onpointerdown = event => event.stopPropagation();
  viewsBtn.onclick = () => {
    dockViews.click();
    if (views.classList.contains("open")) views.querySelector<HTMLElement>("button")?.focus();
  };
  new MutationObserver(() => {
    viewsBtn.setAttribute("aria-expanded",String(views.classList.contains("open")));
  }).observe(views, {attributes:true, attributeFilter:["class"]});

  const tour = el("tour");
  const chapter = el("tour-chapter") as HTMLSelectElement;
  const play = button("tour-play");
  const present = button("tour-present");
  const fullscreen = button("tour-fullscreen");
  const start = button("start-tour");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  chapters.forEach((c,i) => chapter.add(new Option(c.name,String(i))));
  const {controls: orbit, layers} = sceneCtx;
  const originalLayers = new Map<string,boolean>();
  let originalHour = 0;
  let originalClean = false;
  let originalWorkspace: Workspace = "explore";
  let originalTab = boardMode.state.activeTab;
  let solarWasPlaying = false;
  let replaying = false;
  let previousTime: number | null = null;
  let elapsed = 0;
  let index = -1;
  let playing = false;
  let enteredFullscreen = false;
  const eye = new Vector3();
  const aim = new Vector3();
  const introEye = [6980, 175, 7800] as const;
  const ferryProgress = [.29, .38, .65, 1, 1, 1];
  let schedule: SimulatedScheduleAdapter | undefined;
  const introAim = [4358, 31, 6436] as const;
  function position(fraction: number) {
    const c = chapters[index];
    const from = chapters[index - 1];
    const f = reduced.matches ? 1 : fraction * fraction * (3 - 2 * fraction);
    if (schedule) {
      schedule.arrivalProgress = ferryProgress[index] + f * (ferryProgress[index+1] - ferryProgress[index]);
    }
    eye.fromArray(from?.eye ?? introEye).lerp(aim.fromArray(c.eye),f);
    orbit.target.fromArray(from?.aim ?? introAim).lerp(aim.fromArray(c.aim),f);
    orbit.tTarget.copy(orbit.target);
    eye.sub(orbit.target);
    orbit.radius = orbit.tRadius = eye.length();
    orbit.theta = orbit.tTheta = Math.atan2(eye.x, eye.z);
    orbit.phi = orbit.tPhi = Math.acos(eye.y / orbit.radius);
  }
  function setPlaying(value: boolean) {
    previousTime = null;
    playing = value;
    play.textContent = playing ? "Pause" : "Resume";
    play.hidden = !playing && index === chapters.length - 1 && elapsed >= chapters[index].duration;
  }
  function select(i:number, still:boolean) {
    tourLink.hidden = true;
    copyStatus.textContent = "";
    index = i;
    const c = chapters[i];
    elapsed = still ? c.duration : 0;
    chapter.value = String(i);
    el("tour-caption").textContent = c.caption;
    for (const layer of c.layers) {
      if (!originalLayers.has(layer)) originalLayers.set(layer,layers.isVisible(layer));
      layers.setVisible(layer,true);
    }
    const sunset = computeSolarPosition(env.state.isoDate,12).sunsetHr;
    env.applySun(sunset - c.hoursBeforeSunset);
    const next = chapters[i+1];
    if (next) terrain.prefetchView(next.aim[0],next.aim[2]);
    position(still ? 1 : 0);
  }
  function presentation(enabled:boolean) {
    document.body.classList.toggle("tour-present",enabled);
    present.setAttribute("aria-pressed",String(enabled));
    present.textContent = enabled ? "Leave presentation" : "Present";
    boardMode.setAnnotateMode(enabled || originalClean);
  }
  const tourLink = el("tour-link") as HTMLInputElement;
  const copyStatus = el("tour-share-status");
  button("tour-copy").onclick = () => {
    const copy = document.getElementById("share-view");
    if (!copy) {
      copyStatus.textContent = "Sharing unavailable";
      return;
    }
    setPlaying(false);
    copy.click();
  };
  function stop() {
    if (index < 0) return;
    setPlaying(false);
    index = -1;
    if (schedule) {
      schedule.arrivalProgress = null;
      schedule = undefined;
      window.dispatchEvent(new Event("harbor-seek"));
    }
    tour.hidden = true;
    tourLink.hidden = true;
    copyStatus.textContent = "";
    presentation(false);
    if (enteredFullscreen && document.fullscreenElement) void document.exitFullscreen().catch(()=>{});
    originalLayers.forEach((v,k)=>layers.setVisible(k,v));
    originalLayers.clear();
    document.body.classList.remove("tour-active");
    if (!env.isLivePinned()) env.applySun(originalHour);
    if (solarWasPlaying && !env.isLivePinned()) solarAnalysis.play();
    selectWorkspace(originalWorkspace);
    boardMode.setActiveDrawerTab(originalTab);
    // Preserve the current pose, including user navigation on interruption.
    if (tour.contains(document.activeElement)) start.focus();
  }
  function syncStatus() {
    const live = infraAlerts.getFeedStatus().isLive;
    document.body.classList.toggle("has-alerts",live || infraAlerts.getSummary().alarmCount > 0);
    el("session-state").textContent = live ? "Live relay" : env.isLivePinned() ? "Station updates" : replaying ? "Harbor replay" : "Simulation";
    start.disabled = live || env.isLivePinned();
    start.title = start.disabled ? "End station updates and live operations before touring" : "Start a 45-second simulated ferry arrival";
    if (start.disabled) stop();
  }
  window.addEventListener("harbor-replay-start", () => { stop(); replaying = true; syncStatus(); });
  window.addEventListener("harbor-replay-stop", () => { replaying = false; syncStatus(); });
  window.addEventListener("storm-replay-start", stop);
  infraAlerts.onChange(syncStatus);
  new MutationObserver(syncStatus).observe(el("btn-live"), {attributes:true, attributeFilter:["class"]});
  syncStatus();
  function begin(i=0, still=false) {
    if (start.disabled || !Number.isInteger(i) || !chapters[i]) return;
    if (index < 0) {
      window.dispatchEvent(new Event("ferry-tour-start"));
      if (env.isLivePinned()) return;
      const adapter = marineOps.getVesselFeedAdapter();
      if (adapter instanceof SimulatedScheduleAdapter) schedule = adapter;
      originalClean = boardMode.state.annotateMode;
      originalWorkspace = workspace;
      originalTab = boardMode.state.activeTab;
      originalHour = env.state.hour;
      document.body.classList.add("tour-active");
      solarWasPlaying = solarAnalysis.isPlaying();
      solarAnalysis.pause();
      selectWorkspace("explore");
      tour.hidden = false;
      chapter.focus();
    }
    select(i,still);
    setPlaying(!still);
  }
  start.onclick = () => begin();
  chapter.onchange = () => begin(Number(chapter.value),true);
  play.onclick = () => setPlaying(!playing);
  button("tour-replay").onclick = () => begin();
  button("tour-exit").onclick = button("tour-skip").onclick = stop;
  present.onclick = () => presentation(!document.body.classList.contains("tour-present"));
  fullscreen.hidden = !document.fullscreenEnabled;
  fullscreen.onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else { await document.documentElement.requestFullscreen(); enteredFullscreen = true; }
    } catch { fullscreen.textContent = "Full screen unavailable"; }
  };
  document.addEventListener("fullscreenchange", () => {
    if (!document.fullscreenElement) enteredFullscreen = false;
    fullscreen.textContent = document.fullscreenElement ? "Exit full screen" : "Full screen";
  });
  document.addEventListener("visibilitychange", () => { previousTime = null; });
  document.addEventListener("pointerdown", e => {
    if (!tour.contains(e.target as Node)) stop();
  },true);
  sceneCtx.renderer.domElement.addEventListener("wheel",stop,{passive:true});
  document.addEventListener("click",e => {
    if (!tour.contains(e.target as Node) && e.target !== start && e.target !== document.getElementById("share-view")) stop();
  },true);
  window.addEventListener("keydown", e => {
    const navigating = /^(Key[WASD]|Arrow(Up|Down|Left|Right))$/.test(e.code) &&
      !(e.target instanceof HTMLSelectElement || e.target instanceof HTMLInputElement);
    if (e.key === "Escape" || navigating) stop();
    if (e.key === "Escape" && views.classList.contains("open")) {
      (boardMode.state.uiMode === "board" ? dockViews : viewsBtn).focus();
    }
  },true);
  return {
    chapter: () => index < 0 ? null : index,
    show: (i:number) => begin(i,true),
    stop,
    tick(now:number) {
      if (!playing || document.hidden) return;
      elapsed += previousTime === null ? 0 : Math.max(0,now - previousTime) / 1000;
      previousTime = now;
      const duration = chapters[index].duration;
      position(Math.min(1,elapsed / duration));
      if (elapsed >= duration) {
        if (index + 1 < chapters.length) select(index + 1,false);
        else setPlaying(false);
      }
    },
  };
}
