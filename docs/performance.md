# Pier benchmark and graphics settings

**Release evidence is pending on physical devices.** A single cold run of
f4dd461 with only the instrumentation added reached the first controllable
render submission at 37,674 ms. The first scorecard update finished at
27,292 ms and optional initialization at 27,536 ms. This was Chromium
156.0.8078.79 on a shared Linux cloud instance, software Vulkan SwiftShader,
1366 × 768 touch viewport, DPR 1, Desktop layout, Auto quality, 10 Mbps
and 50 ms latency. The run was stopped during the second load due to
software rendering cost. It does not establish a five-load median, actual
display latency or a ChromeOS comparison. Hardware, OS and power profile
for the lowest supported Chromebook and the meeting display remain unknown.

## Repeat on the same device

1. Install dependencies with `npm ci`, `python -m pip install playwright`
   and `python -m playwright install chromium`. Build with `npm run build`
   then serve using `npm run preview`.
2. Run the commands below from a second terminal. For a physical device,
   use `--cdp http://localhost:9222` with an authorized, locally forwarded
   Chrome debugging endpoint and set `--url` to the production build
   accessible to that device. Without CDP the tool uses local headless
   Chromium. Use `--executable /usr/bin/chromium` for system Chromium.
3. Include model, ChromeOS version, power mode and external display in
   `--device`. Keep mains power, display, build settings, browser version
   and network profile fixed. Run both revisions with the same harness.
   Use `--screens captures` on a separate run to avoid screenshot overhead
   in timing measurements.

```sh
node scripts/verify_performance.mjs  # Node 22.18+
npm run benchmark -- --smoke --out smoke.json
npm run benchmark -- --build "$(git rev-parse HEAD)" --device "model, OS, power" --out laptop.json
npm run benchmark -- --board --build "$(git rev-parse HEAD)" --device "model, OS, power" --out board.json
npm run benchmark -- --minutes 20 --runs 1 --out sustained.json
```

The default is five fresh contexts with browser caching disabled, bidirectional
10 Mbps throughput and 50 ms CDP latency. The last context drives Overview,
T-Head, East Marina, Waterfront, Whole Town, Waterfront and six tide changes.
The JSON includes startup times from navigation in ms, per-leg frame counts,
median FPS, p95 intervals, median Three.js render calls and triangles,
texture count, long tasks and each synthetic slider input to scorecard update.
Resource rows give same-origin path, start, duration and transferred bytes,
excluding the main document. Early and late measurements use the first and
last fifth of sampled frames. Heap is browser-reported JS heap when available,
including the opt-in frame samples. Compare against <5 seconds median startup,
≥30 FPS and <50 ms p95 intervals, ≤200 ms per scorecard update and zero resets.
The smoke run checks instrumentation only. Confirm visually that full runs
reach every preset, especially if the software renderer falls behind.

## Rendering choices

The deterministic Overview test approximated crowns with conservative spheres.
It retained 142 of 7,767 trees, about 284 trunk/crown instances across three
draws. The alternative using 1,000-foot spatial cells retained 1,005 instances
across 52 draws. This measures geometry selection, not frame time.
Camera-only batches merge matching fixed meshes. The substructure drops out
above 3,800 ft from the pier and returns below 3,000 ft. Section and X-ray
views keep it. Original meshes remain available for picking and exports.

Auto layout uses Board for large coarse touch displays without a fine hover
device. Set `?mode=board` or `?mode=desktop` to override it. Graphics are
independent. Auto starts Balanced and adjusts 3D drawing resolution, canopy
shadows and shadow refresh cadence after sustained pressure, restoring one
step at a time after stable periods. `?perf=high` and `?perf=balanced` fix
quality, with software rendering capped at Balanced. Settings buttons save
preferences in local storage. URL overrides take precedence on reload.

## Candidate smoke run

The [request timeline and browser marks](bench/cloud-startup.json) are from a single intermediate production build served on the Pages subpath on December 12. The JS entry was `index-DGlYwSel.js`. This run preceded the final terrain streaming limit and retry controls. Linux Chromium 156 used SwiftShader, the same 1366 × 768 touch viewport and 10 Mbps / 50 ms network emulation as the baseline. Auto used 0.65 render ratio and 512-pixel shadows on this software backend.

| Metric | Baseline f4dd461 | Candidate |
| --- | ---: | ---: |
| First controllable render submission | 37.674 s | 12.742 s |
| Optional tools ready | 27.536 s | 153.597 s |

**The cloud run missed the five-second target.** The first submission happened earlier, while optional tools took much longer. Software rasterization competed with analysis and other work on the same host. The runs differ in render resolution and workload. They cannot establish a hardware speedup. Resource Timing recorded 2,020,804 bytes completed before first submission and 9,668,485 bytes across 119 resources by the report, excluding HTML navigation. The scorecard mark is initial computation time since navigation, not a slider measurement. Route, sustained FPS and memory statistics require the separate benchmark run.
