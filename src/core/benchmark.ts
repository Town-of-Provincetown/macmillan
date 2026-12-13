import type { WebGLRenderer } from "three";

export const percentile = (values: number[], fraction: number) =>
  values.length ? [...values].sort((a,b) => a-b)[Math.ceil(values.length*fraction)-1] : null;

export function startBenchmark(renderer: WebGLRenderer, gpu: string, software: boolean) {
  if (new URLSearchParams(location.search).get("benchmark") !== "1") return;
  const marks: Record<string, number> = { navigation: 0 };
  const longTasks: number[] = [];
  if (PerformanceObserver.supportedEntryTypes.includes("longtask")) {
    new PerformanceObserver(entries => {
      for (const event of entries.getEntries()) longTasks.push(event.duration);
    }).observe({type: "longtask", buffered: true});
  }
  let previous = 0;
  let release = 0;
  const delays: number[] = [];
  document.addEventListener("input", e => {
    if ((e.target as Element)?.id === "tide-slider") release = performance.now();
  }, true);
  let leg = "startup";
  const frames: {leg:string; dt:number; calls:number; triangles:number; textures:number; heap?:number}[] = [];
  function summary(rows: typeof frames) {
    const dt = rows.map(f => f.dt);
    const median = percentile(dt, .5);
    const medianFPS = median ? 1000/median : null;
    const p95 = percentile(dt, .95);
    return {
      frames: rows.length, medianFPS, p95,
      motionPass: medianFPS !== null && medianFPS >= 30 && p95 !== null && p95 < 50,
      calls: percentile(rows.map(f=>f.calls), .5), triangles: percentile(rows.map(f=>f.triangles), .5),
      textures: rows.at(-1)?.textures, heap: rows.at(-1)?.heap,
    };
  }
  let resets = 0;
  renderer.domElement.addEventListener("webglcontextlost", () => resets++);
  document.addEventListener("visibilitychange", () => previous = 0);
  const bench = {
    begin(camera: string) { leg = camera; },
    report() {
      const route = frames.filter(f=>f.leg!=="startup");
      const fifth = Math.ceil(route.length / 5);
      return {
        marks, gpu, software, userAgent: navigator.userAgent, viewport: [innerWidth, innerHeight],
        board: document.body.classList.contains("board-mode"), dpr: devicePixelRatio,
        renderRatio: renderer.getPixelRatio(), resets,
        longTasks: {count:longTasks.length,p95:percentile(longTasks,.95)},
        scorecardMs: delays, scorecardPass: delays.length>0 && delays.every(d=>d<=200),
        route: summary(route), early:summary(route.slice(0,fifth)), late:summary(route.slice(-fifth)),
        legs: Object.fromEntries([...new Set(route.map(f=>f.leg))].map(k=>[k,summary(route.filter(f=>f.leg===k))])),
        requests: performance.getEntriesByType("resource").filter(e=>e.name.startsWith(location.origin))
          .map(e=>[new URL(e.name).pathname,Math.round(e.startTime),Math.round(e.duration),(e as PerformanceResourceTiming).transferSize])
      };
    }
  };
  Object.assign(window, {__PIER_BENCH__:bench});
  return {
    ready() { marks.optionalReady = performance.now(); },
    scorecard() {
      marks.scorecard = performance.now();
      if (release) { delays.push(marks.scorecard-release); release = 0; }
    },
    frame() {
      const now = performance.now();
      // Pointer handlers are installed by initScene before the first render.
      marks.firstMap ??= now;
      marks.controllablePier ??= now;
      const {calls,triangles} = renderer.info.render;
      const heap = (performance as Performance & {memory?: {usedJSHeapSize:number}}).memory?.usedJSHeapSize;
      if (previous) frames.push({leg,dt:now-previous,calls,triangles,textures:renderer.info.memory.textures,heap});
      previous = now;
    }
  };
}
