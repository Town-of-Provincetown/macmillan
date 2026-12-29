# Digital Twin

Formerly named MacMillan Pier. The repository and the `/macmillan/` address keep that name.

Interactive, survey-accurate 3D digital twin and WebGL simulation platform covering the **Town of Provincetown** and **MacMillan Pier**, Massachusetts — built with TypeScript, Vite, Three.js (`r174`), `three-mesh-bvh`, Cascaded Shadow Maps (CSM), an RFC 7946 GIS/QGIS infrastructure registry, a live SSE telemetry relay, and a reproducible Python open-data pipeline.

- **[Open Digital Twin in WoodBlock](https://town-of-provincetown.github.io/woodblock/#/digital-twin)** *(defaults safely to Simulated Mode)*. The plain [Pages address](https://town-of-provincetown.github.io/macmillan/), `?asset=<id>` and `?focus=<id>` forward there. Shared `?view=` links, `?mode=board`, `?map=2d`, `?relay=` and a saved offline copy keep the Pages address.
- **[Launch with Live Railway Telemetry](https://town-of-provincetown.github.io/macmillan/?relay=https://macmillan-production.up.railway.app)** *(connects via SSE to the live Phase 4D Railway relay)*

## Explore from Earth

Spin the globe and zoom into Provincetown, or select **MacMillan Pier** (prefers-reduced-motion opens the overhead pier view directly; press `Escape`, drag, scroll, or key-press to interrupt flight). Choose **Tools** to search, switch views, or change layers across three workspaces:

- **Explore:** Navigation, search, **Places** Quick Jump, **Views** presets, **Presentation** / **Full screen**, offline copy preparation, **2D map** (`?map=2d`), and **Long Point · shoreline history**.
- **Simulate:** Station updates (`PVHM3` / `KPVC` / Open-Meteo), tide & storm surge (`NAVD88` / `MLW` / `MLLW`), connected surge vs. MC-FRM 2030/2050/2070, compound rainfall, 4 adaptation barrier scenarios, simulated storm exercise, **One day in the harbor** (24h in 60s replay), marine wave/UKC/mooring ops, solar shadows, 72-ray BVH viewshed & massing sandbox, and flood-aware emergency routing.
- **Inspect:** Pier cutaway (all 70 bents, Existing vs. conceptual Foth Phase 1 Proposed, SVG profile schematic), condition zone evidence vs. independent equipment registry telemetry, Town X-Ray underground utilities, 3D measure, scoped ROI `.glb`/`.obj` export, infrastructure GeoJSON I/O, Fault Simulator, and Display/Graphics profile (`Auto` / `Desktop` / `Board 55″`, `Balanced` / `High`, progressive 3D detail `?lod=progressive` default vs. `?lod=full`).

**Close-up of one asset:** The Steel Ferry Barge opens alone and fullscreen from its Inspector card, from **Views**, from search, or at [`?focus=ferryBarge`](https://town-of-provincetown.github.io/macmillan/?focus=ferryBarge). Pull its six containers apart, look inside or underneath, and mark damage by tapping the steel or typing tape measurements. See [close-up views](docs/close-up.md).

For meeting rooms and large displays, open **Views → Presentation** (or **Present** on the Board dock) to temporarily switch to large touch-friendly controls with optional **Full screen** and **Clean View** while keeping critical operational alerts visible; press `Escape` or **Exit presentation** to restore your previous workspace, drawer, and layout preference without overwriting saved display settings.

The [meeting guide](docs/guide.md) covers Presentation Mode, offline preparation, optional source recovery, sharing, and data attributions. [Open the 2D map](https://town-of-provincetown.github.io/macmillan/?map=2d) if WebGL 2 is unavailable; on runtime WebGL context loss, the app falls back to 2D automatically and restores your selection and water level via **Try 3D**.

### Data Attributions & Model Limitations

- **Recorded / Surveyed vs. Modeled vs. Simulated:** Survey geometry, MassGIS buildings/parcels, NOAA `PVHM3` / `KPVC` / Open-Meteo station observations (timestamped when live), and CZM/USGS historical high-water lines are recorded or published agency datasets. Priority-Flood surge, MC-FRM 2030/2050/2070, compound ponding, wave exposure (`Hs`), and solar shadows are modeled scenarios. Night facade window glow, sky atmosphere, and shoreline foam are illustrative visual layers that do not alter water level, clearance, or exposure counts. The storm exercise (`stormExercise.ts`), Fault Simulator, and harbor visual replay are isolated simulations that never mutate live telemetry or dispatch production faults.
- **Screening Exposure & Parcel Value:** Flood grids sample at **31.25 ft** cells in the core and **62.5 ft** across outer town, using building center-point ground elevation rather than surveyed first-floor elevations. Assessed parcel values count each affected matched parcel once (`9` baseline exposed structures lack parcel matches) and **cannot predict physical damage or financial savings**.
- **Scenario & Probability Rules:** 2–3 barrier project combinations approximate the maximum of individual reach thresholds; single projects and the 4-project **All** selection use dedicated runs. **MC-FRM** layers reflect 1% annual coastal flood probabilities and **exclude barrier effects**. Illustrative coastal paths are omitted for MC-FRM, rain-only, and approximated multi-project runs.
- **Pier Inspection & Scope:** Zone inspection ratings reflect public engineering reports and are **never presented as individual pile/component assessments**; equipment telemetry states and sources remain separate. Conceptual Foth Phase 1 proposals depict volume envelopes only. Guided ferry sequences, vessel models, vessel wakes, and vessel tracks are intentionally excluded (**zero vessel layers**).

Check the [release record](docs/release.md) for verified software test results and pending physical ChromeOS / 55-inch Board hardware rehearsal gates.

## Key Capabilities

- **Town-Wide Streamed Topobathy & Orthoimagery:** 3-tier LOD (`LOD0/1/2`) terrain (`64,000' × 48,000'` peninsula + Cape Cod Bay) fusing `1m` USGS 3DEP LiDAR, NOAA CUDEM topobathy, CCS 2025 50cm harbor sonar, and MassGIS 2023 orthoimagery, plus 6 coastal structures (West End Breakwater, Long Point Dike, Fisherman's Wharf, Flyer's Boatyard, East Harbor Breakwater, USCG Pier).
- **Survey-Accurate MacMillan Pier & 2019 Marina:** All 70 pile bents, concrete caps, 16" PVC jackets, stabilizers, North/South fingers, Wave Attenuator, West Float Spaces (`1W–10W`), `54'` watersheet grid, 16 MacMillan Wharf, ferry barges, CCS 2025 sonar contacts, Foth Phase 1 Modernization conceptual overlay, interactive pier cutaway + SVG profile schematic, and a unified `samplePierSurface()` deck/under-deck/float resolver.
- **3,282 Buildings, 11 Hero Landmarks, Roads & Tree Canopy:** MassGIS building footprints joined to Assessors' parcels (`97%+` join rate) with procedural gable/hip/flat/shed roofs, 11 custom architectural landmarks (Pilgrim Monument, Town Hall, Library, Long Point / Wood End / Race Point Lighthouses with rotating beacons, USCG Stations, PVC Airport, Route 6 WWTP, Fire HQ), `785` road/trail/runway segments (`61.38 mi`), `7,767` species-coded trees, and instant fuzzy search (`address`, `landmark`, `LOC_ID`, `infra:<asset_id>`).
- **Coastal Resilience, Flood Simulation & Impact Scorecard:** Priority-Flood connected storm-surge inundation (`-2.0'` to `+19.0'` MLW), MA CZM MC-FRM 2030/2050/2070 1% flood layers, compound rainfall & tide-locked ponding (`0–6 in/hr`), 4 interactive coastal adaptation barrier scenarios, FEMA NFHL (`VE`/`AE`/`AO`) flood zones, connected coastal path trace, synthetic storm exercise, and a live Town Impact Scorecard HUD.
- **Harbor Marine & Waterfront Operations:** Directional fetch/shoaling wave model (`Hs` heatmap), vessel draft Under-Keel Clearance (`UKC` `4'–18'`), `4` mooring fields (`104` swinging moorings), MassDEP eelgrass beds (`592.85 acres`), USCG flashing Aids to Navigation, **One day in the harbor** (Summer/Winter 24h in 60s replay), and LIVE telemetry from NOAA `PVHM3`, `KPVC` METAR, and Open-Meteo Weather & Marine.
- **Town Planning, Emergency Routing, X-Ray & ROI 3D Export:**
  - **Solar Shadow Sweep:** Solstice/equinox presets (`Jun 21`, `Dec 21`, `Mar 20`), smooth sunrise-to-sunset day sweep (`1x`, `2x`, `4x`) updating CSM shadows, solar altitude/azimuth, shadow-length multiplier, and daylight hours.
  - **3D BVH Viewshed & Proposed Development Massing Sandbox:** 72-ray `three-mesh-bvh` sightline fan (click-to-place `+6'` eye height or 3 presets) + 3 toggleable Provincetown sample massings and a live editable custom massing block (`Width`, `Depth`, `Height`, `Rotation`) with real CSM shadows, BVH occlusion, and FEMA/flood telemetry.
  - **Flood-Aware Emergency & Evacuation Routing:** Directed road graph (`<= 35'` vertex snap, Commercial St 1-way + Fire/EMS Override) running real-time Dijkstra across 4 critical lifelines (*Fire → West End*, *Fire → MacMillan Pier*, *Fire → East End*, *Town Center → Route 6 Truro*) with color-coded 3D corridors (`CLEAR`, `DETOUR`, `SEVERED`).
  - **Town X-Ray Underground Infrastructure:** Translucent terrain mode (`opacity: 0.44`) revealing open-schema Vacuum Sewer Spine & 6 Pump Stations (`→ Route 6 WWTP`), Bradford St Drainage Trunk, 25 Harbor Stormwater Outfalls, Porous Pavement corridors, plus client-side **Load Utilities GeoJSON** (`EPSG:4326` LCC & `EPSG:2249`) and clickable Inspector cards.
  - **Scoped ROI 3D Exporter:** Export `MacMillan Pier Hero`, `Camera View (1,000' Radius)`, `Town Center`, `West End`, `East End`, or `Whole Peninsula` as binary `.glb` (glTF) or scoped `.obj` with embedded `EPSG:2249` / `NAVD88` georeferencing metadata.
- **Pier Infrastructure GIS Registry, 3D Operational Alerts & Live Telemetry (Phases 4A–4E):**
  - **QGIS-Interoperable Asset Registry:** Split single-geometry RFC 7946 `EPSG:4326` GeoJSON datasets ([`infra_points.geojson`](public/data/pier/infra_points.geojson), [`infra_lines.geojson`](public/data/pier/infra_lines.geojson), [`macmillan_pier_reference.geojson`](public/data/pier/macmillan_pier_reference.geojson) — 22 assets), QGIS 3.x `.qml` symbology & dropdown edit bundle ([`gis/qgis/`](gis/qgis/README.md)), WGS84 `lat, lon` + `Copy Coords` in Inspector, and in-browser **Load / Export Infra GeoJSON**.
  - **3D Alerts HUD & Cascade Diagnostics:** Tracks `good`, `warning`, `not_working`, `alarm`, and `comm_lost` states (`InfraFeedAdapter`) with `PointLight`-free pulsing 3D beacons, `#infra-alarm-badges`, elevated under-deck fault traces, upstream→downstream cascade halos, tide-surge freeboard risk checks, `?asset=<asset_id>` QR deep-links, Fault Simulator, and touch-friendly `#pier-alerts-hud` compatible with Explore, Simulate, Board, Clean View, Presentation, and Balanced modes.
  - **Live Telemetry Relay & Live QGIS Feed (`relay/`):** Hosting-agnostic Fetch-API relay deployed on Railway (`https://macmillan-production.up.railway.app`) with public read-only `/api/health`, `/api/status`, SSE `/api/stream`, and live merged QGIS feeds (`/api/infra_points.geojson`, `/api/infra_lines.geojson`), role-isolated token writes (`POST /api/ingest` via `INGEST_TOKEN`, `PATCH /api/assets/:asset_id` via `STAFF_TOKEN`), `>300s` `comm_lost` watchdog, and debounced outbound webhooks. Connects cleanly via `LiveInfraAdapter` (`?relay=` or **Inspect → Tools → Live Telemetry Relay**).
  - **Physical Pilot Integration Kits (`pilot/`):** Zero-dependency outbound HTTPS edge bridge ([`pilot/edge-bridge/`](pilot/edge-bridge/README.md)), vendor Email-to-Alarm parser ([`pilot/email-parser/`](pilot/email-parser/README.md)), pure-Python printable SVG QR sticker generator ([`generate_qr_sheet.py`](pilot/qr/generate_qr_sheet.py)), and field commissioning guide ([`EQUIPMENT_AUDIT_AND_COMMISSIONING.md`](pilot/EQUIPMENT_AUDIT_AND_COMMISSIONING.md)).
- **Touchscreen, Presentation Mode & Vibe S1 Board Mode:** Full 1–2 finger navigation (1-finger orbit or pan, simultaneous 2-finger pinch-zoom + ground-plane pan, double-tap focus/zoom) with auto-detected 55″ **Board Mode** (`?mode=board` / `?mode=desktop` overrides), non-persisting **Presentation Mode** (`#btn-present`, `#btn-fullscreen`, `#btn-dock-present`, `#btn-dock-annotate`), floating bottom Nav Dock, tabbed/accordion drawer with `−`/`+` slider steppers, keyboard-free Quick Jump chips, Clean View, and adaptive `QualityGovernor` (`Balanced` / `High`, `?perf=balanced|high`).

## Documentation Index

| Document | Scope |
| --- | --- |
| [`_About.md`](_About.md) | Architecture summary, `src/` module map, authoritative survey/GIS sources, data attributions, and build commands |
| [`docs/guide.md`](docs/guide.md) | Presenter & public walkthrough: Globe-to-Pier, Presentation Mode, Waterfront comparison, optional source recovery, and shared views |
| [`docs/public-tour.md`](docs/public-tour.md) | Workspace control map (`Explore` / `Simulate` / `Inspect` / Board dock) and device release test matrix |
| [`docs/meeting.md`](docs/meeting.md) | Offline meeting copy preparation, service worker scope, 2D fallback (`?map=2d`), and `Try 3D` recovery |
| [`docs/flood-comparison.md`](docs/flood-comparison.md) | Flood exposure comparison, parcel-level valuation rules, coastal path trace, and synthetic storm exercise |
| [`docs/pier-section.md`](docs/pier-section.md) | Pier cutaway walkthrough (70 bents), Existing vs. Proposed inspection, and 2D schematic parity |
| [`docs/close-up.md`](docs/close-up.md) | Close-up views (`?focus=<id>`): what the Ferry Barge model is based on, damage marks, and how to add an asset |
| [`docs/harbor-history.md`](docs/harbor-history.md) | One day in the harbor (Summer/Winter 60s replay) and Long Point historical shoreline comparison |
| [`docs/release.md`](docs/release.md) | Release record, automated software gate evidence, and pending physical Chromebook / 55-inch Board hardware gates |
| [`docs/performance.md`](docs/performance.md) | Benchmark methodology, adaptive graphics (`#25`–`#29`, `#49`–`#53`), and verified baseline/release timings |
| [`gis/qgis/README.md`](gis/qgis/README.md) | Editing pier infrastructure in QGIS 3.x, `.qml` dropdown forms, schema validation, and live HTTP GeoJSON auto-refresh |
| [`relay/README.md`](relay/README.md) | Phase 4D telemetry relay security model, local Node/Docker bridge, Railway deployment, Cloudflare Workers, and `curl` API/SSE reference |
| [`pilot/EQUIPMENT_AUDIT_AND_COMMISSIONING.md`](pilot/EQUIPMENT_AUDIT_AND_COMMISSIONING.md) | Physical pier asset audit checklist (`elec-panel-thead`, `ice-machine-thead`, `sewer-vault-headworks`), Town IT review, and 5-step commissioning |
| [`pilot/edge-bridge/README.md`](pilot/edge-bridge/README.md) | Outbound-only HTTPS hardware polling bridge & `systemd` unit setup |
| [`pilot/email-parser/README.md`](pilot/email-parser/README.md) | Zero-wiring vendor alarm email parser & Cloudflare Email Routing worker |

## Canonical Coordinate & Datum Frame

- **Town Canonical World Frame (Right-Handed Three.js North-Up):**
  - Origin `(0, 0, 0)` = `(E0 = 1013485.78, 0.0 ft NAVD88, N0 = 2846356.57)` in **EPSG:2249** (MA State Plane Mainland US Survey Feet), with exact forward/inverse Lambert Conformal Conic (`EPSG:2249 ↔ EPSG:4326`) conversions.
  - `+X` = East, `+Y` = Up (`ft NAVD88`), `-Z` = North (`+Z` = South).
- **Vertical Datums:** `NAVD88` canonical internally (`0.0 ft NAVD88 = +4.95 ft MLW = +5.28 ft MLLW`), with live UI switching across `NAVD88`, `MLW`, and `MLLW`.

## Local Development, Build & Verification

### Prerequisites
- Node.js `>= 22` & npm
- Python `>= 3.10` (`export_pier_gis_ref.py`, `verify_infra.py`, and `generate_qr_sheet.py` require Python 3 stdlib only; `numpy`, `rasterio`, `pyproj`, `shapely`, `requests`, `pillow`, and `scipy` are needed if regenerating full-town GIS assets from source; Playwright + Chromium for browser E2E suites)

### App & Automated Release Verification Commands
```bash
npm install
npm run dev           # Start Vite dev server
npm run typecheck     # TypeScript strict typecheck (tsc --noEmit)
npm run build         # Production build -> dist/ + dist/meeting.json
npm run preview       # Serve dist/ locally on port 4173 for E2E verification

# Fast unit & contract verifiers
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

# Browser E2E verification (against `npm run preview` on http://127.0.0.1:4173/)
python3 scripts/verify_startup.py --url http://127.0.0.1:4173/ --executable "$CHROME"
python3 scripts/verify_meeting.py http://127.0.0.1:4173/ --chromium "$CHROME"
python3 scripts/verify_world.py --url http://127.0.0.1:4173/ --executable "$CHROME"
python3 scripts/verify_public.py --url http://127.0.0.1:4173/ --executable "$CHROME"
PW_PYTHON=python3 CHROME_BIN="$CHROME" node --experimental-strip-types scripts/verify_lod.mjs --browser --url=http://127.0.0.1:4173/
CHROME_BIN="$CHROME" npm run verify:release
```

### GIS Open-Data Pipeline & Verification (`pipeline/`, `scripts/`, `pilot/`)
Runtime GIS assets are pre-built under `public/data/`. To regenerate or verify individual layers:

```bash
python3 pipeline/extract_pier_fixture.py
python3 pipeline/export_pier_gis_ref.py
python3 pipeline/build_terrain.py
python3 pipeline/build_buildings_roads.py
python3 pipeline/build_flood_layers.py
python3 pipeline/build_marine_layers.py

python3 scripts/verify_terrain.py
python3 scripts/verify_buildings_roads.py
python3 scripts/verify_flood.py
python3 scripts/verify_marine.py
python3 scripts/verify_infra.py
python3 pilot/qr/generate_qr_sheet.py --verify
```

### Deployment
- **Alpha.** MacMillan is experimental. A person must approve any change of level.
- Open a production PR based on current production. Require Alpha production checks. The merged commit publishes once. Check the live revision, index and Railway relay. Preserve the previous build for recovery. A failed release holds publication for review. Use checked PRs for code recovery.
- [Production](https://town-of-provincetown.github.io/macmillan/), [staging](https://town-of-provincetown.github.io/macmillan/staging/) and [development](https://town-of-provincetown.github.io/macmillan/development/) share one Pages origin. Append `revision.txt` to check a release.
- Run **Full checks** for the optional suite. Inspect the production hold before retrying Direct Alpha.
- **Telemetry Relay (Railway):** Root [`Dockerfile`](Dockerfile) and [`.dockerignore`](.dockerignore) build the Phase 4D telemetry relay container (`relay/server.mjs`, persistent `/app/relay/data` volume, `/api/health` healthcheck) deployed on Railway at `https://macmillan-production.up.railway.app`. See [`relay/README.md`](relay/README.md) for full configuration and Cloudflare Worker / LAN deployment options.
