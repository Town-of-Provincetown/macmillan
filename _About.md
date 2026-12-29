# Town of Provincetown & MacMillan Pier 3D Digital Twin

Interactive, survey-accurate 3D digital twin and WebGL coastal engineering, flood-resilience, marine operations, town planning, and pier infrastructure alerting platform for the **Town of Provincetown** and **MacMillan Pier** (Provincetown, MA).

**Last Updated:** December 14, 2026

---

## Public experience

The [meeting route](docs/guide.md) covers globe-to-pier arrival, Presentation Mode (`#btn-present`, `#btn-fullscreen`, `#board-nav-dock`, `Escape`/exit state restoration, and `body.has-alerts` operational alert preservation), project comparison, optional source recovery, public `?view=` / `?asset=` links, offline copy preparation, structural inspection, and harbor history. [Open the 2D map](https://town-of-provincetown.github.io/macmillan/?map=2d) (`?map=2d`) when WebGL 2 is unavailable or after runtime WebGL context loss. See the [release record](docs/release.md) for automated software results and pending physical-device checks.

---

## Architecture & Key Files

- `index.html`, `src/styles/main.css` & `src/ui/world.css` — Application shell, `Explore` / `Simulate` / `Inspect` workspaces, top bar/search/Places Quick Jump, collapsible left engineering drawer, floating Inspector, `#pier-alerts-hud`, Town Impact Scorecard HUD, 3D callout labels, `#board-nav-dock`, and Presentation / Clean View / Board Mode styling (`>= 44 px` touch targets and `:focus-visible` outlines).
- `src/main.ts` — Pier-first loader with on-demand town analysis (`startup.ts`), cooperative MapLibre globe-to-Three.js local handoff, Three.js `r174` render loop (`60 fps` target with adaptive quality and `visibilitychange` / `Escape` flight handling), and runtime 2D fallback routing.
- `src/core/` — Canonical coordinate, inverse LCC (`EPSG:2249 ↔ EPSG:4326`), & datum transforms (`coords.ts`), shared Z-aware RFC 7946 GeoJSON loader/exporter (`geojson.ts`), Three.js scene/CSM/BVH initialization & `QualityGovernor` (`scene.ts`, `quality.ts`), URL `?view=` encoder/validator (`viewState.ts`), procedural textures (`textures.ts`), benchmark instrumentation (`worldBenchmark.ts`), and shared TypeScript contracts (`types.ts`).
- `src/focus/` — Close-up views of one asset (`?focus=<id>`), loaded without the town. `bargeShape.ts` holds the Ferry Barge dimensions and measurements, `bargeFloat.ts` how it floats when containers flood, `bargeModel.ts` the 3D parts, `bargeView.ts` the screen
- `src/pier/` — Survey-accurate MacMillan Pier & 2019 Marina builder (`buildMacMillanPier.ts`: 70 pile bents, wave attenuator, West Float spaces `1W–10W`, `54'` watersheet grid, 16 MacMillan Wharf, ferry barges, CCS 2025 50cm bathymetry & sonar targets, lazy Foth Phase 1 conceptual overlay, `samplePierSurface()`, and dynamic `floatGroups`), procedural pier detail (`detail.ts`), real-time clipping section plane (`sectionPlane.ts`), and SVG/2D section profile geometry (`profileGeometry.ts`).
- `src/town/` — Streamed LOD0/1/2 terrain tiles with far-tile GPU memory release (`terrain.ts`), progressive far-range detail proxy LOD (`progressiveLod.ts`, `?lod=progressive` default vs. `?lod=full`), GPU coastal water shader with shoreline foam & hydrological connectivity masking (`waterShader.ts`), 6 coastal structures (`coastalStructures.ts`), `3,282` MassGIS buildings w/ parcel attributes (`buildings.ts`), `11` hero architectural landmarks (`landmarks.ts`), and `785` road/trail/runway ribbons + `7,767` instanced trees (`roadsAndCanopy.ts`).
- `src/sim/` — Coastal flood simulation & MA CZM MC-FRM / rainfall / FEMA engine (`floodEngine.ts`, `exposure.ts`, `coastalPath.ts`, `stormExercise.ts`), adaptation barrier scenario manager (`scenarios.ts`), full-harbor wave exposure / UKC / moorings / eelgrass / flashing Nav Aids (`marineOps.ts`), 24h-in-60s harbor visual replay (`harborReplay.ts`, `daySamples.ts`, `playbackClock.ts`), solar shadow day-sweep (`solarAnalysis.ts`), 72-ray BVH viewshed & proposed massing sandbox (`viewshed.ts`), flood-aware Dijkstra emergency routing (`routing.ts`), Town X-Ray underground infrastructure (`townXray.ts`), GeoJSON pier infrastructure registry (`pierInfra.ts`), 3D operational alerts & cascade engine (`infraAlerts.ts`), and SSE/polling live relay adapter (`liveInfraAdapter.ts`).
- `src/env/environment.ts` — Astronomical solar ephemeris (`42.0497° N, 70.1822° W`), weather/atmosphere/precipitation system, analytical-mode night window gating, and live NOAA `PVHM3` + `KPVC` METAR + Open-Meteo Weather & Marine feeds.
- `src/ui/` — UI controls & pointer/touch interactions (`controls.ts`), MapLibre cooperative globe & approach imagery loader (`world.ts`, `approachLoader.ts`), `Explore`/`Simulate`/`Inspect` workspace router (`workspace.ts`), non-persisting Presentation & Fullscreen controller (`presentation.ts`), Vibe S1 55″ Board Mode & live capability redetection (`boardMode.ts`), 2D Canvas waterfront fallback & `Try 3D` recovery (`meeting.ts`, `waterfrontMap.ts`, `meetingPack.ts`), Pier section & schematic controls (`section.ts`, `profile.ts`), Long Point shoreline comparison (`shoreline.ts`), Pier Alerts HUD (`alertsHud.ts`), Asset Inspector w/ WGS84 + Copy Coords (`inspector.ts`), Town Impact Scorecard HUD (`impactScorecard.ts`), fuzzy search (`search.ts`), 3D callout labels (`labels.ts`), 3D measure tool (`measure.ts`), and georeferenced ROI `.glb`/`.obj` exporter (`roiExport.ts`).
- `public/meeting-sw.js` & `vite.config.ts` — Subpath-scoped (`/macmillan/` and `/`) offline meeting copy service worker and SHA-256 manifest builder (`dist/meeting.json`).
- `gis/qgis/` & `public/data/pier/` — RFC 7946 `EPSG:4326` pier reference footprint (`macmillan_pier_reference.geojson`), split single-geometry infrastructure registries (`infra_points.geojson`, `infra_lines.geojson`), QGIS 3.x `.qml` styles/forms (`infra_points.qml`, `infra_lines.qml`, `infra_points_live_status.qml`), and workflow guide (`gis/qgis/README.md`).
- `relay/`, `Dockerfile` & `.dockerignore` — Zero-dependency Phase 4D telemetry relay engine (`core.mjs`, `store.mjs`), Node.js 22 HTTP/SSE server (`server.mjs`), Cloudflare Worker adapter (`cloudflare/`), Railway deployment container (`Dockerfile`), and setup guide (`relay/README.md`).
- `pilot/` — Phase 4E physical pier pilot integration scaffold: outbound HTTPS edge polling bridge (`pilot/edge-bridge/`), vendor Email-to-Alarm parser (`pilot/email-parser/`), printable SVG QR sticker sheet generator (`pilot/qr/generate_qr_sheet.py`), and commissioning checklist (`pilot/EQUIPMENT_AUDIT_AND_COMMISSIONING.md`).
- `pipeline/` & `scripts/` — Deterministic Python GIS open-data build pipeline, Node unit/contract verifiers, and Playwright browser E2E suites (`verify_startup.py`, `verify_meeting.py`, `verify_world.py`, `verify_public.py`, `verify_lod.mjs`, `verify_release_flows.py`, `benchmark.py`, `benchmark_world.py`).
- `.github/workflows/deploy-pages.yml` — Automated GitHub Actions build (`tsc --noEmit` + `vite build`) and GitHub Pages deployment.

---

## Published Repository & Live Services

- **GitHub Repository:** `https://github.com/Town-of-Provincetown/macmillan`
- **Live Public Site (GitHub Pages — Simulated Mode default):** `https://town-of-provincetown.github.io/macmillan/`
- **Live Railway Telemetry Relay:** `https://macmillan-production.up.railway.app` (`/api/health`, `/api/status`, `/api/stream`, `/api/infra_points.geojson`, `/api/infra_lines.geojson`)
- **Live Digital Twin + Railway Relay:** `https://town-of-provincetown.github.io/macmillan/?relay=https://macmillan-production.up.railway.app`

---

## Authoritative Data Sources, Attributions & Model Limitations

- **Canonical Coordinate Frame:** Massachusetts State Plane Mainland US Survey Feet (`EPSG:2249`), origin `(E0 = 1013485.78, 0.0 ft NAVD88, N0 = 2846356.57)`. Pier straight shaft bearing `S 50°47'51" E` (`129.2025°`), `R = 1,200 ft` horizontal curve (`PC 1+98.18`, `PT 4+37.81`, `Δ = 11°26'30"`).
- **Vertical Datums:** `NAVD88 = 0.0 ft` canonical internally, with NOAA Station `8446121` & BCE tidal offsets (`MLW = NAVD88 + 4.95'`, `MLLW = NAVD88 + 5.28'`, `MHW +9.30' MLW`, `MHHW +9.75' MLW`, `HTL +11.60' MLW`, `100-Yr Storm Surge +18.95' MLW`).
- **MacMillan Pier & Harbor Survey Sources:** 2003 FST As-Built Plans (`TP-090`), 2018 BCE/GEI Marina & Wave Attenuator Drawings (`33925-01`), 2025 CCS 50cm Harbor Bathymetry, Eelgrass & Sonar Surveys, 2026 Town West Float Marking Plan (`1W–10W`), 2016 BCE / 2022 GEI / 2023–2026 Foth inspection reports, and Foth *MacMillan Pier Enhancement Program — Phase 1*.
- **Town & Regional Open-Data GIS Sources:** USGS 3DEP 1m LiDAR (`MA_CentralEastern_2021_B21`), NOAA CUDEM 1/9 & 1/3 arc-sec topobathy, MassGIS 2023 Orthoimagery, MassGIS Building Structures (`3,282`) & Standardized Assessors' Parcels, MassDOT Roads & OSM trails, MA CZM MC-FRM (`2030/2050/2070`), FEMA NFHL Flood Hazard Zones (`VE/AE/AO`), MassDEP Eelgrass (`592.85 acres`), NOAA CO-OPS `8446121` / `PVHM3` / `KPVC` METAR / Open-Meteo feeds, NASA Blue Marble / EOxCloudless Sentinel-2 mosaic, CZM/USGS Shoreline Change Project (Layer 12), and USCG Light List Aids to Navigation.
- **Recorded vs. Modeled vs. Simulated Boundaries:**
  - *Flood grids:* Priority-Flood connected surge, rainfall ponding, and MC-FRM sample at **31.25 ft** (core) / **62.5 ft** (outer town) grid cell centers rather than surveyed first-floor elevations. Assessed totals count each affected matched parcel once (`9` baseline buildings lack parcel matches) and cannot predict damage or financial savings. Two- and three-project combinations approximate the maximum of individual reach thresholds; single projects and the 4-project **All** run use dedicated grids. **MC-FRM** layers depict 1% probability extents and exclude adaptation barriers. Coastal path traces are omitted for MC-FRM, rain-only, and approximated combinations.
  - *Pier cutaway & inspection:* Zone condition ratings (`Inspect zone`) summarize public engineering reports and never imply individual pile/component inspections; live or simulated equipment status (`Equipment`) is independent. Conceptual Foth Phase 1 geometries (`Proposed`) are visual massing envelopes only.
  - *Harbor visuals & replay:* Night window lighting, sky haze, and water foam are illustrative. **One day in the harbor** (`harborReplay.ts`) uses NOAA 8446121 tide predictions and KPVC ASOS hourly observations (flagging missing weather records as `"weather record unavailable"` and missing wind direction as `"wind direction unavailable (illustrative)"`) without altering session flood counts or equipment alarms. Guided ferry sequences, vessel models, vessel wakes, and vessel tracks are excluded (**zero vessel layers**).

---

## Build & Verification Commands

```bash
npm install
npm run dev
npm run typecheck && npm run build
npm run preview
npm run verify:coords
npm run verify:view
node --experimental-strip-types scripts/verify_arrival.mjs
npm run verify:benchmark
npm run verify:detail
npm run verify:startup
node --experimental-strip-types scripts/verify_exposure.mjs
node --experimental-strip-types scripts/verify_section.mjs
node --experimental-strip-types scripts/verify_replay.mjs
node scripts/verify_performance.mjs
npm run verify:approach
npm run verify:relay
CHROME_BIN="$CHROME" npm run verify:release
```

Python verification suite:

```bash
python3 scripts/verify_terrain.py
python3 scripts/verify_buildings_roads.py
python3 scripts/verify_flood.py
python3 scripts/verify_marine.py
python3 scripts/verify_infra.py
python3 pilot/qr/generate_qr_sheet.py --verify
```
