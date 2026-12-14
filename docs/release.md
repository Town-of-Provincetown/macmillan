# Release record · December 14, 2026

**Software release gate: PASS. Physical ChromeOS & 55-inch Board hardware rehearsal: PENDING.** This candidate implements and verifies all software-deliverable features across Milestone `#1` (`#29`–`#34`, `#36`–`#37`, `#39`–`#43`, `#45`, `#47`, plus `#48`–`#53` progressive 3D detail), including **Presentation Mode**, **Explore / Simulate / Inspect** workspaces, runtime WebGL recovery, `/macmillan/` 3D offline preparation, pier cutaway & profile schematic parity, and 24-hour harbor replay. All automated software suites ran and passed on `macOS arm64` Chrome `158.0.8127.108` (`Apple M4 Max` Metal); physical Chromebook and 55-inch Board hardware measurements cannot be synthesized in software and remain required before signing off hardware-bound gates (`#29`, `#40`, `#43`, `#45`, `#47`).

## Automated software evidence (Dec 14, 2026)

Test host for browser suites: `npx vite preview --port 4173 --strictPort --host 127.0.0.1`, Google Chrome `158.0.8127.108` (`ANGLE (Apple, ANGLE Metal Renderer: Apple M4 Max, Unspecified Version)`).

### Build, unit, contract & GIS checks

| Scope | Command | Result |
| --- | --- | --- |
| TypeScript & production build | `npm run typecheck && npm run build` | Clean (`tsc --noEmit` exit `0`; Vite built `dist/` + `dist/meeting.json` with `159` files, `12,965,785 B`, manifest `cca053ad04f1` in `1.75 s`). |
| Coordinates & datums | `npm run verify:coords` | Control points max diff `0.00579 ft < 0.05 ft`; inverse LCC `< 7e-9 ft`; all 3 datum roundtrips `< 1e-12 ft`. |
| Shared view links | `npm run verify:view` | Version 1 allowlist roundtrips, relay/token/fault exclusions, `?asset=` precedence, invalid-view handling PASS. |
| Arrival DOM & benchmark contracts | `verify_arrival.mjs`, `npm run verify:benchmark` | Workspace IDs, opt-in benchmark flag, delayed camera response, and settled slider timing PASS. |
| Detail, canopy, batches & LOD | `npm run verify:detail` | Full `157,782` tris vs. proxy `39,384` tris (`75.0%` reduction), `54/72` viewshed rays PASS. |
| Startup deferral & retry | `npm run verify:startup` | Demand deferral and per-layer retry queue PASS. |
| Exposure, barriers & trace | `node --experimental-strip-types scripts/verify_exposure.mjs` | Ryder `352 → 255` (`$878,131,780 → $618,294,780`), `west_end_barriers` `276` (`$663,797,680`), `long_point_dike` `333` (`$819,421,000`), `east_end_corridor` `232` (`$630,659,880`), 2–3 project max approx (`179`, `160`), `all` `39` (`$85,384,200`), and `traceBuilding` quantization boundary (`10.58 → 10.57` cache invalidation) PASS. |
| Pier section geometry | `node --experimental-strip-types scripts/verify_section.mjs` | All 70 bents, `NAVD88`/`MLW`/`MLLW` datums, and clipping plane geometry PASS. |
| Replay & shoreline data | `node --experimental-strip-types scripts/verify_replay.mjs` | Summer/Winter tide predictions & KPVC hourly weather, zero vessel tracks, and CZM/USGS shoreline coordinates PASS. |
| Performance unit checks | `node scripts/verify_performance.mjs` | CrOS/Board pre-detection, `QualityGovernor`, and canopy culling PASS. |
| Approach imagery | `npm run verify:approach` | `10` approach files verified in `dist/meeting.json`, continuous interior seams PASS. |
| Telemetry relay & pilot | `npm run verify:relay` | Auth isolation (`INGEST_TOKEN` / `STAFF_TOKEN`), SSE latency `1 ms`, `>300 s` `comm_lost` watchdog, edge bridge & email parser PASS. |
| Marine, infra & QR stickers | `verify_marine.py`, `verify_infra.py`, `generate_qr_sheet.py --verify` | `256×256` bathy, `104` moorings, `4` eelgrass beds (`162.8 KB <= 500 KB`), `17` points / `5` lines + QGIS `.qml`, `22` QR labels (`RS+BCH+ROUNDTRIP`) PASS. (`verify_terrain.py`, `verify_buildings_roads.py`, `verify_flood.py` require native `pyproj`/`rasterio`/`shapely` wheels to regenerate/verify from raw GIS inputs; `MACMILLAN_PY_REEXEC` guard exits cleanly when absent.) |

### Browser E2E suites

| Suite | Result (`macOS arm64` Chrome `158.0.8127.108` Metal) |
| --- | --- |
| `scripts/verify_startup.py` | Idle deferral, early orbit, flood retry recovery, queued controls, `?asset=elec-panel-thead` & `?view=` restoration PASS. |
| `scripts/verify_meeting.py` | `159` files (`12,965,785 B`, `cca053ad04f1`), `10,248,306 B` transfer, `13,015,073 B` storage footprint, `122 ms` 2D offline reopen (`352 → 255`), cancel/404/space/stale/remove PASS. |
| `scripts/verify_world.py` | `desktop-1366x768` max landmark handoff drift `{'pier_head': 0.284, 'pier_shore': 0.127, 'waterfront_ref': 0.508}` CSS px (`<= 2.0 px`); `mobile-390x844` PASS. |
| `scripts/verify_public.py` | `controllablePier: 1,270.3 ms`, `optionalReady: 5,521.5 ms`, Ryder `[[352, 255, 878131780, 618294780], [1051, 859, ...], [1080, 1080, ...], [352, 255, ...]]`, 2D parity PASS. |
| `scripts/verify_lod.mjs --browser` | `@13,000 ft`: `399 → 360` draw calls (`-39`), `1,875,376 → 1,579,072` tris (`-15.8%`); `roiCenterGLB = 6,057,124 B / 73,049 tris`, `roiPierGLB = 6,374,564 B / 87,159 tris`; picking/float/viewshed/ROI parity PASS. |
| `npm run verify:release` (`scripts/verify_release_flows.py`) | **Blocks A–I all PASS**: **(A)** `#29` touch CrOS laptop (`1366×768` coarse+fine → `desktop`), `localStorage` persistence, `?mode=` override, 4K Board (`3840×2160` coarse → `board`), resize/orientation/pointer redetection, zoom quality non-oscillation `[0,0,0,0,0,0,0,0]`; **(B)** `#30` deferred `waterfrontMap` chunk, runtime `WEBGL_lose_context` → 2D fallback → single-click `Try 3D` recovery (`ratio=0.896`, `dialogs=0`), 2D keyboard nav (`1280×720` & `1366×768`); **(C)** `#31`/`#33` Explore/Places/Simulate/Inspect camera preservation, checklist (`search`, `measure`, `GIS export`, `routing`, `scorecard`, critical alert HUD), `#hide-tools` `>= 44 px`, zero overlap at `1280×720` & `200%` zoom (`640×360`), Presentation Mode (`localStorage["ptown.uiMode"]` unchanged, `body.has-alerts` visible, `Escape` restore, `?asset=` non-auto-entry), `visibilitychange` clamping, `Escape` mid-flight outside `#world-map`, globe/local transitions at `1366×768` (`local` median `16.7 ms` / `59.9 FPS`, `p95=66.7 ms`, `312.1` calls; `globe` `16.7 ms`, `p95=16.8 ms`, `361` calls) & `3840×2160` (`local` `16.7 ms` / `59.9 FPS`, `p95=50.0 ms`, `341.5` calls; `globe` `16.7 ms`, `p95=16.8 ms`, `404` calls); **(D)** `#32` `approach`/`waterfront`/`thead` × `Dawn`/`Noon`/`Sunset`/`Night` on `Balanced` (`uDecor=0`) & `High` (`uDecor=1`), night `xray`/`condition`/`bathy` window emissive `0`, zero vessel layers, `[352, 255]` invariance; **(E)** `#34` clipboard-denied fallback, `/macmillan/` subpath `?view=` 3D/2D restore, invalid view notice, `?asset=` precedence, relay/token/fault exclusion, `section`/`comparison`/`replay` roundtrips; **(F)** `#36`/`#37` all 4 individual barriers + `all` 3D/2D parity (`ryder_dune: [255, 105, $618,294,780]`, `west_end_barriers: [276, 99, $663,797,680]`, `long_point_dike: [333, 126, $819,421,000]`, `east_end_corridor: [232, 93, $630,659,880]`, `all: [39, 37, $85,384,200]`), scorecard settle `37.4 ms` (`<= 200 ms`), async race cancellation, MC-FRM disclaimer, coastal path trace + quantization boundary + storm exercise; **(G)** `#39` skip-prep zero SW/bulk download, `/macmillan/` 3D offline globe → pier startup `1,433 ms` (`159` files, `12,965,785 B` pack, `9,795,402 B` transfer, `13,016,844 B` storage), Ryder `+9.50 ft` `352 → 255` in 3D offline, offline `?view=`, simulated `refresh-v2`; **(H)** `#41`/`#42`/`#43` cutaway presets (`14`, `47`, `65`), tide float invariance, hidden-face pick exclusion, 5× Cutaway+Xray+Bathy toggle invariance (`Measure 3D` `50.00 ft`, zero leaked geometries `407`/textures `44`/programs `81`, invariant `87,159`-tri ROI GLB), lazy `modernization` creation & Existing↔Proposed, `Inspect zone` vs `Equipment` vs `pierSupport`, `-15 ft` offset latency `0.1 ms`, `?view=` + 2D schematic agreement, cutaway `p95 = 16.8 ms` (`59.9 FPS`, `313` avg calls); **(I)** `#45` Summer/Winter replay Play/Pause/Seek/Time picker/Restart, season switch preserving camera, session tide/flood/alarms untouched, `"wind direction unavailable (illustrative)"` & `"weather record unavailable"`, `?view=` restore, Return to session, zero growing buffers (`geoms: 390→390`, `textures: 38→38`). |
| `scripts/benchmark.py --smoke` | `controllablePier = 1,320.2 ms`, `optionalReady = 5,580.5 ms`, `route.medianFPS = 59.88`, `route.p95 = 18.4 ms` (`motionPass = true`), `scorecardMs = [11.2, 22.3, 12.9, 20.6, 22.6, 24.8]` (`scorecardPass = true`), `transferBytes = 5,654,417`, `pageErrors = []`. |

![Cloud 3D pier view](bench/pier.jpg)

## Pending physical hardware & human rehearsal gates

**Do not treat macOS Apple Silicon Metal or Linux SwiftShader runs as physical ChromeOS hardware sign-off.** Before closing the remaining hardware-bound gates (`#29`, `#40`, `#43`, `#45`, `#47`) or certifying 3D public meetings on target Town hardware, complete these physical checks:

1. **First-release physical rehearsal (`#40`, `#29`):** Run the [meeting guide](guide.md) route on the lowest-spec supported physical Chromebook (touch + trackpad), a non-touch laptop, and the physical 55-inch Board display using clean and prepared offline Chrome profiles. Record device model, ChromeOS and Chrome versions, GPU backend, power mode, build SHA, display resolution, DPR, quality profile, and input devices. Verify Presentation Mode, reduced motion, `?asset=` QR links, local simulated alarms, runtime WebGL loss/recovery, `/macmillan/` 3D offline open, and deployment refresh.
2. **Full-release physical rehearsal & 20-minute sustained loop (`#47`, `#43`, `#45`, `#29`):** Repeat on both target devices with pier cutaway (70 bents, Existing vs. Proposed), GIS export, Summer/Winter 24h harbor replay, season switching, and Long Point shoreline dates. Verify 2D schematic & flood parity. Run a **20-minute sustained hardware loop** (`benchmark.py --minutes 20 --runs 1`) on both the Chromebook and 55-inch Board display, publishing baseline vs. first-release vs. full-release hardware comparisons against the `#25` targets (`< 5 s` median startup, `>= 30 FPS`, `< 50 ms` p95 frame interval, `<= 200 ms` scorecard settle, zero WebGL resets, and flat memory trend). Keep the prepared 2D fallback (`?map=2d`) ready as backup until hardware targets pass.

## Canonical verification commands

```sh
npm run typecheck
npm run verify:benchmark
npm run build
npm run preview
# From another terminal against http://127.0.0.1:4173/
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
PW_PY="/tmp/macmillan-pw-venv/bin/python"
$PW_PY scripts/verify_startup.py --url http://127.0.0.1:4173/ --executable "$CHROME"
$PW_PY scripts/verify_meeting.py http://127.0.0.1:4173/ --chromium "$CHROME"
$PW_PY scripts/verify_world.py --url http://127.0.0.1:4173/ --executable "$CHROME"
$PW_PY scripts/verify_public.py --url http://127.0.0.1:4173/ --executable "$CHROME"
PW_PYTHON="$PW_PY" CHROME_BIN="$CHROME" node --experimental-strip-types scripts/verify_lod.mjs --browser --url=http://127.0.0.1:4173/
PYTHON="$PW_PY" CHROME_BIN="$CHROME" npm run verify:release
$PW_PY scripts/benchmark.py --smoke --url http://127.0.0.1:4173/ --executable "$CHROME" --out /tmp/macmillan-smoke.json
```
