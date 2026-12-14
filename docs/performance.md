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

## Measuring interaction for #26

Use **direct** to open the local scene or **globe** to let the public introduction play until the local canvas accepts input. Globe timing includes the opening pause and flight up to local control. Leave reduced motion off for this run. The probe takes control at handoff, before any remaining glide completes. Keep the two distributions separate. The older cloud, shortcut and first-render numbers below use different endpoints.

- `firstMap` is the first complete MapLibre map at load or the first local render for direct entry. `firstLocalFrame` excludes local frames rendered behind the globe.
- `cameraInput` records a synthetic wheel event at the center of the exposed canvas that changed the zoom target. `controllablePier` requires a later rendered frame moving toward that target. These measure application response, excluding physical input and display hardware latency.
- `optionalReady` records analysis availability independently. The last cold run waits for it before starting the camera sequence. The other runs can finish earlier.
- `scorecard` records the latest scorecard callback. Use `scorecardMs` for the six release samples per loop. Each starts at the slider change event and waits for that input’s final update plus two animation callbacks to allow a paint. This approximates display timing.

### Desktop reference for #26

[Raw reports](bench/interaction-26.json) use the production build of 58b9672 plus the instrumentation in this revision. Headless Chrome 158.0.8127.108 on macOS used Apple M4 Max Metal, DPR 1, 10 Mbps and 50 ms latency. Both 1366 × 768 profiles used five cold starts, then one route lasting about 15 seconds on the final load.

| Entry | Median controllable pier | Median FPS | p95 frame interval | Slowest of six releases |
| --- | ---: | ---: | ---: | ---: |
| Direct | 1.302 s | 59.9 | 17.8 ms | 24.6 ms |
| Globe | 8.068 s | 59.9 | 17.3 ms | 24.6 ms |

Globe entry exceeded the five-second target. Its first map appeared in 1.36–1.52 seconds, then the introductory flight continued until local control became available. Keep this interval visible when evaluating #27. A single 3840 × 2160 Board smoke run confirmed layout selection and six releases. No resets were observed. Physical ChromeOS, the meeting display and 20-minute results remain pending.

## On-demand loading for #27

The first scene uses the pier, nearby terrain and two embedded mean high water masks. Orbiting, using controls or choosing **Load town & analysis** requests the full town. The automatic globe flight and a layout choice alone leave these requests idle. Asset, shared-view and relay links request tools immediately. A saved active relay does too. Asset links prioritize both infrastructure files. Shared scenarios prioritize the selected terrain and flood grids. A retry fetches fresh data for the failed layer.

The runner records `introStart` when the opening pause ends, `firstLocalFrame` when control reaches the local scene and `analysisDemand` when the tools start loading. Globe animation and local startup overlap. Subtracting the entire flight from startup would hide concurrent work.

Use `npm run verify:startup` for the event queue and per-layer retry tests. Against a production preview, run `python3 scripts/verify_startup.py --url http://127.0.0.1:4173/ --executable "$CHROME"`. The browser test holds and fails the flood manifest, orbits the scene, queues two presets and tides, retries, restores deep links and fails one infrastructure request. Use the browser LOD check below to verify exports and picking.

### Desktop comparison

[Five cold starts per path for #26](bench/interaction-26.json) and [#27 results and request timelines](bench/startup-27.json) use the same 1366 × 768 desktop setup and network profile. The final build includes #27 on d69ca96. Each final route recorded zero resets during its short loop.

| Entry | #26 median | #27 median | #27 median FPS | p95 frame interval | Slowest scorecard |
| --- | ---: | ---: | ---: | ---: | ---: |
| Direct | 1.302 s | 1.301 s | 59.9 | 17.4 ms | 24.8 ms |
| Globe | 8.068 s | 8.136 s | 60.2 | 17.8 ms | 19.8 ms |

The globe still misses five seconds. Median time to first map was 1.515 s, followed by a 1.201 s pause and 5.401 s of flight to local handoff. The median wheel-to-render interval was 5.2 ms. The introductory camera timing is unchanged.

The original resource log could fill before the globe finished loading. For the byte comparison, the runner increased the timing buffer and repeated one cold start on d69ca96 for each path. Compare those reference starts with the final load of each five-run group. `bytesCompletedBeforeInput` sums transfer sizes where the rounded start plus duration is at or before `cameraInput`. Counts exclude the HTML document, cross-origin satellite imagery and incomplete requests.

| Same-origin bytes | Before input on #26 | Before input on #27 | Through final #27 route |
| --- | ---: | ---: | ---: |
| Direct | 900,992 | 902,794 | 5,651,866 |
| Globe | 5,681,592 | 2,370,761 | 7,119,833 |

Globe entry transferred 58% fewer bytes before input in these samples. Full analysis now takes about four seconds after the first interaction on this setup. Previously it could finish during the flight. The local scene stays interactive while the tools load. These runs do not establish physical ChromeOS or meeting-room performance.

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
npm run verify:benchmark  # Node 22.18+
node scripts/verify_performance.mjs
npm run verify:release
npm run benchmark -- --smoke --out smoke.json
npm run benchmark -- --entry direct --build "$(git rev-parse HEAD)" --device "model, OS, power" --out laptop.json
npm run benchmark -- --entry globe --build "$(git rev-parse HEAD)" --device "model, OS, power" --out globe.json
npm run benchmark -- --board --build "$(git rev-parse HEAD)" --device "model, OS, power" --out board.json
npm run benchmark -- --board --entry globe --build "$(git rev-parse HEAD)" --device "model, OS, power" --out board-globe.json
npm run benchmark -- --minutes 20 --runs 1 --build "$(git rev-parse HEAD)" --device "model, OS, power" --out sustained.json
```

Repeat the sustained run with `--board` and a distinct output file. Add the device CDP and URL options above for each hardware run. The runner requests a touch-enabled 1366 × 768 or 3840 × 2160 viewport. Check the recorded dimensions and actual display profile. A desktop Board profile is an emulation. Runs with fewer than five starts leave `coldPass` unset (JSON null).

The default is five fresh contexts with browser caching disabled, bidirectional
10 Mbps throughput and 50 ms CDP latency. The last context drives Overview,
T-Head, East Marina, Waterfront, Whole Town, Waterfront and six tide changes.
The JSON includes startup times from navigation in ms, per-leg frame counts,
median FPS, p95 intervals, median Three.js render calls and triangles,
texture count, long tasks and each simulated release through the paint opportunity.
Resource rows give same-origin path, start, duration and transferred bytes,
excluding the main document. Early and late measurements use the first and
last fifth of sampled frames. Heap is browser-reported JS heap when available,
including the opt-in frame samples. Compare against <5 seconds median startup,
≥30 FPS and <50 ms p95 intervals, ≤200 ms per scorecard update and zero resets.
The smoke run checks instrumentation only. Confirm visually that full runs
reach every preset, especially if the software renderer falls behind.

## Rendering choices

The [five-view comparison for #28](bench/28/README.md) records the changes from bc72865. In the Overview geometry test the old uniform 75 ft margin retained 142 of 7,767 crown estimates. The new non-casting test retains 66. Actual shadow casters get a directional allowance. A coarse-only alternative retained 1,005 trunk and crown instances across 52 draws. The renderer uses 1,000 ft cells to reject areas on the CPU, then packs the survivors into at most three canopy draws.

The pier combines fixed pieces within each moving assembly. The largest pile fields use separate 320 ft sections so close views can skip distant sections. Original meshes retain their picking IDs and export coordinates. Supports drop out above 3,800 ft and return below 3,000 ft. Small fittings drop out above 4,800 ft and return below 4,000 ft in progressive mode. Section and X-ray views keep both.

Auto layout uses Board for large coarse touch displays without a fine hover
device, listening to `resize`, `orientationchange`, `(any-hover: hover) and (any-pointer: fine)`, `(pointer: coarse)`, and `(any-pointer: coarse)`. Set `?mode=board` or `?mode=desktop` to override it; **Presentation Mode** temporarily engages Board layout via `setTemporaryUiMode("board")` without overwriting saved `localStorage["ptown.uiMode"]` preferences. Graphics are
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

## Globe-to-town continuous zoom (#49–#53)

**Physical 4 GB ChromeOS hardware validation remains pending.** All `#49`–`#53` measurements below were captured on **`macOS arm64`**, **Chrome `158.0.8127.108`**, **`ANGLE (Apple, ANGLE Metal Renderer: Apple M4 Max, Unspecified Version)`** (`software: false`), `1366 × 768` touch viewport, `DPR 1`, Auto quality, `10 Mbps` / `50 ms` CDP throttling, and external `https://` tile servers blocked (`--abort-external`) so local transfer and frame costs are isolated. Desktop Apple Silicon Metal emulation does not represent a physical 4 GB Chromebook GPU or CPU thermal budget; physical device validation must still be run over `--cdp` on target ChromeOS hardware before public release.

### Baseline (`#49`) vs Tuned (`#51/#52/#53`)

- Baseline artifact: [`docs/bench/world-baseline.json`](bench/world-baseline.json) (`lodMode: "full"`, before `#50`/`#51`/`#52`/`#53`).
- Tuned artifact: [`docs/bench/world-tuned.json`](bench/world-tuned.json) (`lodMode: "progressive"`, `#51/#52/#53`).

| Metric (5 cold runs @ 10 Mbps / 50 ms) | `#49` Baseline (`world-baseline.json`) | `#51/#52/#53` Tuned (`world-tuned.json`) | Delta |
| --- | ---: | ---: | ---: |
| First interactive globe (median) | 2,665.2 ms | 907.8 ms | -65.9% |
| First controllable local 3D (median) | 7,231.6 ms | 3,419.9 ms | -52.7% |
| Settled view (median) | 8,686.9 ms | 4,610.8 ms | -46.9% |
| Intentional fly/transition animation (median) | 3,314.0 ms | 2,084.9 ms | -37.1% |
| Loading & transition stall excess (median) | 1,222.0 ms | 640.9 ms | -47.6% |
| Initial globe transfer (median) | 2,307,468 B (2.20 MiB) | 786,306 B (0.75 MiB) | -65.9% |
| Total route transfer (median) | 3,678,019 B (3.51 MiB) | 1,480,182 B (1.41 MiB) | -59.8% |
| Local imagery transfer (median) | 1,145,319 B (1.09 MiB) | 840,732 B (0.80 MiB) | -26.6% |
| Max landmark handoff drift (median) | 2.092 CSS px | 1.143 CSS px | -45.4% |
| Overall median FPS / p95 interval | 59.5 FPS / 33.9 ms | 59.9 FPS / 37.7 ms | — |
| `local_zoom` median FPS / p95 interval | 30.5 FPS / 59.8 ms | 55.2 FPS / 40.5 ms | +81% FPS / -32.3% p95 |
| `local_zoom` median draw calls / triangles | 587 / 1,178,730 | 536 / 843,904 | -51 calls / -28.4% tris |
| `reverse` median draw calls / triangles | 743 / 1,440,276 | 463 / 1,365,942 | -280 calls / -5.2% tris |
| WebGL context resets | 0 | 0 | 0 |

Warm cached run (`world-tuned.json`): `firstInteractiveGlobe = 910.9 ms`, `firstControllableLocal = 3,415.5 ms`, `settledView = 4,611.9 ms`, `59.9 FPS` median, `36.8 ms` p95 interval, `0` resets. (Local `vite preview` serves `no-cache` headers on localhost, so warm transfer totals reflect revalidation/local fetch timing rather than CDN immutable caching.)

### Sustained multi-cycle validation (6 globe-to-town-to-globe cycles)

Running 6 consecutive globe → MacMillan Pier → zoom/pan → distant globe cycles (`22.52 s` continuous session, `terrain.releaseFarTiles()` active at `radius > 25,000 ft`):

- **Early vs late frames**: `early` (`265` frames) `60.2 FPS`, `49.8 ms` p95 interval, `147.4 ms` longest stall, `616` calls, `837,888` tris; `late` (`265` frames) `59.9 FPS`, `35.4 ms` p95 interval, `72.9 ms` longest stall, `611` calls, `837,888` tris.
- **GPU resource retention across cycles 1 → 6**:
  - At distant globe (`radius > 25,000 ft`): `lod2Loaded = 0` on every cycle (`retainedElevTiles = 28`, preserving CPU `elevFt` height grids for `sampleElevationNAVD88`, flood calculations, and avoiding redundant `conformToTerrain` re-runs), `retainedDeltaGlobe`: `texturesCount: 0` (`34 → 34`), `geometriesCount: 0`, `estimatedGpuTextureBytes: 0`, `estimatedGpuBufferBytes: 0`, `jsHeapBytes: -26,674,194`.
  - In local 3D view: `retainedDeltaLocal`: `texturesCount: +3` (`39 → 42`), `geometriesCount: +5`, `estimatedGpuTextureBytes: 0`, `estimatedGpuBufferBytes: 0`, `jsHeapBytes: +2,739,893`.
- **WebGL resets**: `0`.
- **Offline / missing-tile edge cases** (`--offline`): blocking `earth/approach/*` (404) and external tile servers keeps the globe interactive and transitions cleanly to 3D with zero uncaught errors; a 404 on a streaming `lod2` terrain tile stays non-fatal and recovers (`lod0Loaded: 1, lod1Loaded: 12, lod2Loaded: 15`).

### Measured vs estimated memory separation

`window.__WORLD_BENCH__.report().memory` strictly separates browser-measured counters from geometry/texture estimates:

- **Measured counters**: `jsHeapBytes` (`performance.memory.usedJSHeapSize`, `214,433,410 B` cold median on Chrome 158; reported `null` and listed in `unavailable` on non-Chromium browsers), `texturesCount` (`renderer.info.memory.textures`, `46` cold median), `geometriesCount` (`renderer.info.memory.geometries`, `719` cold median), and ResourceTiming `transferSize` split into `documentBytes`, `appBytes`, `localImageryBytes`, and `externalBytes`.
- **Estimated counters**: `estimatedGpuTextureBytes` (`93,725,843 B` cold median: `Σ width * height * 4 * (mipmaps ? 1.333 : 1)` across Three.js textures, CSM shadow render targets, and active MapLibre approach/region canvases) and `estimatedGpuBufferBytes` (`92,487,700 B` cold median: `Σ attribute/index/instance buffer byteLength`).
- **Explicitly unavailable**: Hardware WebGL VRAM allocation and driver-internal surface pool sizes are not exposed by WebGL2; `unavailable` lists any runtime counter absent on the host (`[]` in Chrome 158 when 3D scene is attached; includes `"jsHeapBytes"` when `performance.memory` is absent).

### `#48` Recommendation on `#52` Progressive 3D Detail

**Recommendation: Adopt `?lod=progressive` as the default for globe-to-town exploration**, keeping `?lod=full` as the deterministic A/B baseline flag.

Verified via `node --experimental-strip-types scripts/verify_lod.mjs --browser` (Chrome `158.0.8127.108`, `1366 × 768`, `DPR 1`):

| Altitude | `?lod=full` (calls / tris) | `?lod=progressive` (calls / tris) | Savings |
| --- | ---: | ---: | ---: |
| `13,000 ft` | 748 / 1,883,250 | 471 / 1,591,038 | -277 calls / -292,212 tris (-15.5%) |
| `10,000 ft` | 737 / 1,717,218 | 460 / 1,488,976 | -277 calls / -228,242 tris (-13.3%) |
| `6,000 ft` | 726 / 1,380,372 | 452 / 1,365,332 | -274 calls / -15,040 tris (-1.1%) |
| `2,500 ft` | 690 / 1,093,394 | 690 / 1,093,394 | 0 / 0 (full detail restored) |

- **Invariance**: Authoritative meshes stay on pick layer `1` and remain full-res for exports (`userData.noExport = true` on proxies). Verified identical building picking (`308006_866051` / `"1 Commercial St"`), pier picking (`thead` / `pierSupport`), tide float heights (`ferryBargeY = 14.45`), Ryder Street flood counts (`352→255`, `1,051→859`, `1,080→1,080` and `$878,131,780 → $618,294,780`), and ROI GLB/OBJ exports (`center` GLB `6,057,124 B` / `73,049` tris; `pier` GLB `6,374,564 B` / `87,159` tris) at `13,000 ft` and `2,500 ft`.

### Direct-to-pier `#25` / `#26` separation & repeat commands

Historical first-render smoke before #26. Direct-to-pier routes (`?benchmark=1&mode=desktop|board`) remain separate from `?worldBenchmark=1`: on the tuned build (`scripts/benchmark.py --smoke`, `macOS arm64` Apple M4 Max Metal, `1366 × 768`, `DPR 1`), direct-to-pier reached `controllablePier` in `1,282.4 ms`, `optionalReady` in `5,576.3 ms`, `scorecard` slider updates in `4.2–14.8 ms`, and `5,650,035 B` total transfer.

## Full-release software verification (Dec 14, 2026)

All measurements below were captured on **`macOS arm64`**, **Google Chrome `158.0.8127.108`**, **`ANGLE (Apple, ANGLE Metal Renderer: Apple M4 Max, Unspecified Version)`** against `vite preview --port 4173`. **Physical ChromeOS and 55-inch Board 20-minute sustained hardware trends remain pending.**

- **Smoke benchmark (`scripts/benchmark.py --smoke`)**: `controllablePier = 1,320.2 ms`, `optionalReady = 5,580.5 ms`, `route.medianFPS = 59.88`, `route.p95 = 18.4 ms` (`motionPass = true`), `scorecardMs = [11.2, 22.3, 12.9, 20.6, 22.6, 24.8]` (`scorecardPass = true`), `transferBytes = 5,654,417`, `pageErrors = []`.
- **Globe & Board viewport transitions (`npm run verify:release`, Block C)**:
  - `1366 × 768` laptop profile: `local` median `16.7 ms` (`59.9 FPS`), `p95 = 66.7 ms`, `312.1` avg calls; `globe` median `16.7 ms`, `p95 = 16.8 ms`, `361` avg calls.
  - `3840 × 2160` 4K Board profile: `local` median `16.7 ms` (`59.9 FPS`), `p95 = 50.0 ms`, `341.5` avg calls; `globe` median `16.7 ms`, `p95 = 16.8 ms`, `404` avg calls.
- **Lighting & water profiles (`npm run verify:release`, Block D)**:
  - `Balanced` (`uDecor = 0`): `approach` `16.7 ms / 91.2 calls`, `waterfront` `16.7 ms / 357 calls`, `thead` `16.7 ms / 309.1 calls`.
  - `High` (`uDecor = 1`): `approach` `16.7 ms / 90.1 calls`, `waterfront` `16.7 ms / 357 calls`, `thead` `16.7 ms / 309 calls`.
- **Flood scorecard & `/macmillan/` offline startup (`npm run verify:release`, Blocks F & G; `verify_meeting.py`)**:
  - Scorecard settle time: `37.4 ms` (`<= 200 ms`).
  - `/macmillan/` prepared offline pack: `159` files, `12,965,785 B` manifest (`cca053ad04f1`), `9,795,402 B` transfer (`10,248,306 B` in `verify_meeting.py`), `13,016,844 B` storage footprint, **`1,433 ms` 3D offline globe → pier startup**, **`122 ms` 2D offline reopen**.
- **Cutaway & 24h harbor replay resource invariance (`npm run verify:release`, Blocks H & I)**:
  - Pier cutaway: `p95 = 16.8 ms` (`59.9 FPS`), `313` avg render calls, `-15 ft` offset slider latency `0.1 ms`, zero leaked WebGL resources across 5× Cutaway + X-ray + Bathymetry toggles (`407` geometries, `44` textures, `81` programs).
  - Harbor replay: zero growing WebGL buffers across Summer/Winter seeks and loops (`geoms: 390 → 390`, `textures: 38 → 38`).

```sh
# Fast unit/contract suites (Node 22.18+ / 26)
npm run verify:coords
npm run verify:relay
npm run verify:view
node --experimental-strip-types scripts/verify_arrival.mjs
npm run verify:approach
node --experimental-strip-types scripts/verify_lod.mjs
node scripts/verify_performance.mjs

# Browser verification & benchmarks (against `npm run preview` on port 4173)
python scripts/verify_startup.py --url http://127.0.0.1:4173/ --executable "$CHROME"
python scripts/verify_world.py --url http://127.0.0.1:4173/ --executable "$CHROME"
python scripts/verify_meeting.py http://127.0.0.1:4173/ --chromium "$CHROME"
python scripts/verify_public.py --url http://127.0.0.1:4173/ --executable "$CHROME"
node --experimental-strip-types scripts/verify_lod.mjs --browser
CHROME_BIN="$CHROME" npm run verify:release
python scripts/benchmark.py --smoke --url http://127.0.0.1:4173/ --executable "$CHROME" --out /tmp/pier-smoke.json
python scripts/benchmark_world.py --url http://127.0.0.1:4173/ --executable "$CHROME" --runs 5 --lod progressive --sustained-cycles 6 --offline --abort-external --no-swiftshader --out docs/bench/world-tuned.json
```
