# Milestone 1 release candidate · December 13, 2026

**Hold public sign-off until the Chromebook and Board pass the physical rehearsal.** The [milestone](https://github.com/Town-of-Provincetown/macmillan/milestone/1) builds on `prod` at `9303953`. The [roadmap](https://github.com/Town-of-Provincetown/macmillan/issues/25) defines the device targets. No same-device baseline or first-release measurement is available in this workspace.

## Candidate evidence

- The integrated production build and TypeScript checks passed. The final offline manifest `89e8b6dd7303` passed SHA-256 validation for all 159 files (12,973,662 bytes). Run `npm run verify:release` with Node 22.18+ and Python with NumPy, Pillow, PyProj, Rasterio and Shapely 2. The suite covers public data, coordinates, graphics, views, sections, flood calculations, replay, the local relay and all 22 asset QR codes. Optional checks against the original cached DEM and OSM landcover were skipped because those source caches were absent.
- The [3D pier](bench/milestone-1/pier.jpg), [Ryder comparison](bench/milestone-1/ryder.jpg) and [2D recovery](bench/milestone-1/map.jpg) were captured on an integration build at the Pages subpath. Both views returned 352 → 255 structures, 127 → 105 road segments and $878,131,780 → $618,294,780 assessed at +9.50 ft NAVD88. The 3D test also passed +13.50 ft, +14.00 ft and a return to +9.50 ft.
- [Linux Chromium with SwiftShader](bench/milestone-1/startup.json) reached a controllable pier in **19.92 seconds** and town analysis in **110.01 seconds** on one throttled direct load at 10 Mbps and 50 ms latency under concurrent tests. This single run exceeded the five-second goal. The target uses five cold loads on each physical device.
- The [meeting test](../scripts/verify_meeting.py) exercised the Pages subpath, cancellation, missing and stale files, low storage, redeployment, reconnection and offline startup. Integration pack `84180753136f` had 159 files, 12,971,440 bytes and 13,022,310 bytes of measured storage use. Resource Timing reported 19,749,164 transferred bytes. The offline globe shortcut took 30.34 seconds, shared 3D 91.11 seconds and 2D 2.23 seconds on the shared software renderer. Refresh the copy for each build.
- Two forced WebGL losses recovered selection, +9.50 ft NAVD88 and the proposed pier section after moving from bent 47 to 48 in 2D at 1280 × 720 and 1366 × 768. The isolated [section test](../scripts/verify_section_ui.py) measured 2.7 ms p95 for JavaScript and SVG updates. GPU frame timing remains open. Only local equipment fixtures were used.
- Touch and reduced-motion checks passed at 1280 × 720, 640 × 360 and 390 × 840. Compare [Desktop](bench/milestone-1/desktop-1280.jpg) and [Board](bench/milestone-1/board-1280.jpg), including the smaller [Desktop](bench/milestone-1/desktop-640.jpg) and [Board](bench/milestone-1/board-640.jpg) layouts. The dock and scorecard remained clear of the drawer, and the simulated alarm cleared after reset.
- Desktop keyboard navigation, simulated critical alerts in Clean View, presentation exit, fresh shared-view restoration and the 390 × 844 touch globe route passed. The globe test measured 0.284, 0.127 and 0.508 CSS pixels of landmark drift. The cloud renderer timed out waiting for a mid-flight overlap during the [#33](https://github.com/Town-of-Provincetown/macmillan/issues/33) reversal. Recheck interruption and the remaining transition cases on hardware. High quality captures require a supported GPU.
- [Source limits](harbor-history.md) include no approved historical aerial pair or verified storm time series. Use dated shoreline vectors, recorded airport weather, predicted tides, modeled sunlight and the explicitly simulated storm.

## Physical rehearsal and handoff

For [#40](https://github.com/Town-of-Provincetown/macmillan/issues/40) the presenter should follow the [waterfront route](guide.md) in a clean profile and again offline. For [#47](https://github.com/Town-of-Provincetown/macmillan/issues/47) repeat with the cutaway at bent 47, proposal toggle, replay of each season at noon Eastern, a complete 60-second day and the dated shoreline. Alternate these with Earth, Ryder and the crest comparison for 20 minutes. Verify alarms only in a local simulation. Use the [control checklist](public-tour.md) for keyboard, touch, 200% zoom, exports and asset links.

Use one row per device, build, entry path and network state. Attach [benchmark JSON](performance.md), screenshots and unresolved defects to the corresponding issue. Record OS, browser, GPU, power, resolution, DPR, input types and quality. Compare the original baseline, waterfront release and full candidate using the same settings. Report missing heap samples as unavailable.

| Device and build | Entry and network | Median cold ms (5 runs) | Motion FPS and p95 ms | Scorecard ms | Early, peak and late JS heap bytes | Resets and defects |
| --- | --- | --- | --- | --- | --- | --- |
| 4 GB Chromebook | Pending | | | | | |
| Meeting display | Pending | | | | | |

## Previous alpha · December 12, 2026

## Evidence

| Scope | Result |
| --- | --- |
| [Startup and adaptive rendering](performance.md) | The instrumented f4dd461 baseline submitted its first controllable frame after 37.674 s on Linux SwiftShader. The initial integrated 3D test timed out waiting 180 s for all tools under concurrent load. A subsequent [cloud run](bench/cloud-startup.json) reached the first controllable render at 12.742 s and optional readiness at 153.597 s. Neither is a physical device measurement. |
| [Globe-to-town zoom POC (#48–#53)](performance.md#globe-to-town-continuous-zoom-4953) | On `macOS arm64` Chrome `158.0.8127.108` (`Apple M4 Max` Metal, `1366 × 768`, `DPR 1`, `10 Mbps / 50 ms`), 5-run cold medians improved from `7,231.6 ms` to `3,419.9 ms` first controllable local 3D (-52.7%), `2,307,468 B` to `786,306 B` initial globe transfer (-65.9%), and `2.092 px` to `1.143 px` max landmark drift (`<= 2.0 px`). Over 6 sustained globe-to-town-to-globe cycles (`22.5 s`), `releaseFarTiles()` disposed far `lod2` GPU textures/geometries while retaining CPU `elevFt`, yielding `0` WebGL resets and `0` retained globe texture growth. **Physical 4 GB ChromeOS hardware validation remains pending.** |
| [Prepared 2D fallback](meeting.md) | Chromium passed touch, keyboard search, asset preparation, cancellation, storage failures, offline share restoration and stale copy detection (160 files including `earth/approach/*`, `12,949,635 B` total pack, `120 ms` offline reopen). |
| [Flood comparison](flood-comparison.md) | Building and flood checks passed. Independent parcel join and regression fixtures cover baseline and Ryder, crest behavior, rain, state probabilities, threshold paths and the simulated exercise. |
| [Pier cutaway](pier-section.md) | 70 supports checked against the fixture. Isolated Chromium control smoke passed. Equipment status and zone evidence remain distinct. |
| [Harbor activity and shoreline](harbor-history.md) | Tide predictions, station weather and dated vectors passed replay checks. No verified historical storm time series or approved historical aerial pair. |
| Build and data | Production Vite build, TypeScript, coordinate, terrain, building/road, flood, marine, infrastructure and local relay/pilot checks passed. No production fault was sent. |

### Historical integrated browser check before globe entry

The original guided arrival was retired in 2712532. Use the globe route in the current guide for new checks.

Chromium opened the 3D production build at the Pages subpath with a clean profile. The test selected the pier chapter, returned to Explore, searched for Ryder Street, switched to Simulate and applied the Ryder proposal. It reproduced 352 → 255 structures at +9.50 ft NAVD88, 1,051 → 859 at +13.50 ft and 1,080 → 1,080 at +14.00 ft. At +9.50 ft the app reported $878,131,780 → $618,294,780. A simulated ice machine alarm appeared and was reset locally.

![Cloud 3D pier view](bench/pier.jpg)

## Release gates

For [#40](https://github.com/Town-of-Provincetown/macmillan/issues/40), the presenter should run the [first route](guide.md) on the least capable supported Chromebook and the large display before a public meeting. Use clean and prepared profiles. Record device model, ChromeOS and Chrome versions, graphics backend, power mode, build SHA, display, DPR, quality and input devices. Check the [control matrix](public-tour.md), reduced motion, asset QR links, local simulated alarms, graphics loss and restoration, 3D offline operation and deployment refresh. The cloud smoke tests do not cover that entire sequence.

For [#47](https://github.com/Town-of-Provincetown/macmillan/issues/47), repeat on both devices with the cutaway, existing/proposed switch, GIS export, season change and shoreline dates. Check the same station and flood level in the 2D profile. Compare live rendering and restored links at the same local replay second. Repeat for 20 minutes and record memory trend, resets, timing and missing data. Use local fixtures for equipment tests.

The [benchmark commands](performance.md) collect the five cold loads at 10 Mbps and 50 ms latency, motion and scorecard measurements. The [roadmap](https://github.com/Town-of-Provincetown/macmillan/issues/25) targets under five seconds median, at least 30 FPS, p95 intervals under 50 ms, a settled scorecard within 200 ms and a stable 20-minute session. All remain **pending** on physical 4 GB ChromeOS hardware (desktop macOS Apple Silicon Metal and software SwiftShader runs are emulation/desktop baselines only). Keep the prepared 2D route available until the 3D route passes on target hardware.

For [#48](https://github.com/Town-of-Provincetown/macmillan/issues/48) / [#52](https://github.com/Town-of-Provincetown/macmillan/issues/52), `?lod=progressive` is recommended as the default for globe-to-town exploration (`-277` draw calls and `-292,212` / `-15.5%` triangles at `13,000 ft`, `-277` calls / `-13.3%` triangles at `10,000 ft`, full detail restored by `2,500 ft`) with verified invariance for picking IDs, tide floats, Ryder flood counts (`352→255`, `$878,131,780 → $618,294,780`), and ROI GLB/OBJ exports (`verify_lod.mjs --browser`).

Run the integrated clean-profile check with Python Playwright against a locally served production build.

```sh
npm run typecheck
npm run verify:benchmark
npm run build
npm run preview
# From another terminal
python scripts/verify_public.py --executable "$CHROME"
python scripts/verify_workspace.py --executable "$CHROME"
python scripts/verify_graphics.py http://localhost:4173/ --chromium "$CHROME" --out dist/evidence/light
python scripts/verify_meeting.py http://localhost:4173/ --chromium "$CHROME"
python scripts/verify_world.py --executable "$CHROME"
node --experimental-strip-types scripts/verify_lod.mjs --browser
```
