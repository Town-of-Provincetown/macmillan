import type { WebGLRenderer } from "three";

export const percentile = (values: number[], fraction: number) =>
  values.length ? [...values].sort((a,b) => a-b)[Math.ceil(values.length*fraction)-1] : null;

export function startBenchmark(
  renderer: WebGLRenderer, gpu: string, software: boolean,
  controls: {radius: number; tRadius: number},
) {
  if (new URLSearchParams(location.search).get("benchmark") !== "1") return;
  const marks: Record<string, number> = { navigation: 0 };
  const longTasks: number[] = [];
  if (PerformanceObserver.supportedEntryTypes.includes("longtask")) {
    new PerformanceObserver(entries => {
      for (const event of entries.getEntries()) longTasks.push(event.duration);
    }).observe({type: "longtask", buffered: true});
  }
  let previous = 0;
  const delays: number[] = [];
  type TideSample = {release?: number; settled: boolean; queued: boolean};
  let tide: TideSample | undefined;
  function afterPaint(sample: TideSample) {
    const release = sample.release;
    if (sample !== tide || release === undefined || !sample.settled || sample.queued) return;
    sample.queued = true;
    // The second callback follows a paint opportunity for the final DOM update.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (sample !== tide) return;
      delays.push(performance.now() - release);
      tide = undefined;
    }));
  }
  document.addEventListener("change", e => {
    if ((e.target as Element)?.id !== "tide-slider" || !tide) return;
    tide.release ??= performance.now();
    afterPaint(tide);
  }, true);
  let probe: {radius: number; target: number} | undefined;
  const localActive = () => !document.hidden && !document.body.classList.contains("world-globe-ui");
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
      peakHeapBytes: rows.reduce<number | null>((peak, row) =>
        row.heap === undefined ? peak : Math.max(peak ?? 0, row.heap), null),
    };
  }
  let resets = 0;
  renderer.domElement.addEventListener("webglcontextlost", () => resets++);
  document.addEventListener("visibilitychange", () => previous = 0);
  const bench = {
    scorecardCount: () => delays.length,
    // Poll from the runner. Exercise the same zoom handler as a visitor only
    // after the local canvas is rendered and actually accepts pointer input.
    probe() {
      if (marks.controllablePier !== undefined) return true;
      if (probe || marks.firstLocalFrame === undefined || !localActive()) return false;
      const canvas = renderer.domElement;
      const rect = canvas.getBoundingClientRect();
      const clientX = rect.left + rect.width / 2, clientY = rect.top + rect.height / 2;
      if (document.elementFromPoint(clientX, clientY) !== canvas) return false;
      const {radius, tRadius} = controls;
      const start = performance.now();
      canvas.dispatchEvent(new WheelEvent("wheel", {
        clientX, clientY, deltaY: -100, bubbles: true, cancelable: true,
      }));
      if (controls.tRadius !== tRadius) {
        marks.cameraInput = start;
        probe = {radius, target: controls.tRadius};
      }
      return false;
    },
    begin(camera: string) { leg = camera; },
    report() {
      for (const name of ["introStart", "analysisDemand"]) {
        const mark = performance.getEntriesByName("pier:" + name, "mark")[0];
        if (mark) marks[name] = mark.startTime;
      }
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
    scorecard() { marks.scorecard = performance.now(); },
    // Flood recomputation can notify listeners before its final asynchronous
    // update. Associate the completed update with this specific slider input.
    tideInput() {
      const sample: TideSample = {settled: false, queued: false};
      tide = sample;
      return () => {
        sample.settled = true;
        afterPaint(sample);
      };
    },
    frame() {
      const now = performance.now();
      if (!localActive()) return;
      marks.firstMap ??= performance.getEntriesByName("pier:firstMap")[0]?.startTime ?? now;
      marks.firstLocalFrame ??= now;
      if (probe && controls.tRadius === probe.target &&
          Math.abs(controls.radius - probe.target) < Math.abs(probe.radius - probe.target)) {
        marks.controllablePier = now;
        probe = undefined;
      }
      const {calls,triangles} = renderer.info.render;
      const heap = (performance as Performance & {memory?: {usedJSHeapSize:number}}).memory?.usedJSHeapSize;
      if (previous) frames.push({leg,dt:now-previous,calls,triangles,textures:renderer.info.memory.textures,heap});
      previous = now;
    }
  };
}
