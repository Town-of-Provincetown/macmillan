# Harbor controls

Open **Tools** in the 3D model. Start in **Explore**. Search for `Ryder Street` or choose **Places** for Quick Jump. Drag to orbit, right-drag or Shift-drag to pan, scroll to zoom, and use `WASD` or the arrow keys to move. Click a structure to inspect it. Switching workspaces (**Explore**, **Simulate**, **Inspect**) leaves the camera in place.

| Task | Location |
| --- | --- |
| Town and pier camera presets, World map, Long Point · shoreline history | **Views**, including the Board dock’s **Views** button |
| Presentation Mode & Full screen (restores prior workspace/drawer/Clean View on `Escape` or **Exit presentation**) | **Views → Presentation** / **Full screen**, or Board dock **Present** / **Full screen** |
| Share view link (`?view=`), prepare/refresh offline copy, or open the 2D map (`?map=2d`) | **Views** (`Offline meeting copy`, `Copy view link`, `Open 2D map`) |
| Station clock (`PVHM3` / `KPVC` / Open-Meteo), tide, datum (`NAVD88` / `MLW` / `MLLW`), surge, flood modes (`Connected` / `MC-FRM`), rainfall, project comparison, storm exercise | **Simulate → Tide** |
| Time, season, weather, **One day in the harbor** (60s Summer/Winter replay), waves (`Hs`), draft (`UKC`), and harbor conditions | **Simulate → Sky & Sea** |
| Solar study, 72-ray BVH visibility, massing sandbox, emergency routes, and underground GIS (Town X-Ray) | **Simulate → Plan** |
| Pier cutaway (70 bents, Existing vs. conceptual Proposed, SVG profile), condition zone colors, structural & town layers, labels, bathymetry, X-ray, and water opacity | **Inspect → Layers** |
| Measure 3D, export a georeferenced region (`.glb`/`.obj`), load or export infrastructure GIS, Fault Simulator, or connect a live telemetry relay | **Inspect → Tools** |
| Display profile (`Auto` / `Desktop` / `Board 55″`) and graphics quality (`Auto` / `Balanced` / `High`) | **Inspect → Tools** |
| One-finger pan or orbit, zoom `−`/`+`, `3D / Plan`, North, **Views**, **Controls**, **Clean View**, **Full screen**, **Present** | **Board dock** (`#board-nav-dock`) |

### Attributions & isolation boundaries

- **Recorded vs. Modeled vs. Simulated:** The live relay (`?relay=`) and station clock (`PVHM3` / `KPVC`) are separate; an observation’s timestamp appears with the reading. Priority-Flood surge, MC-FRM (`2030`/`2050`/`2070`, excluding barriers), compound ponding, wave exposure, solar shadows, and the synthetic storm exercise are modeled/simulated scenarios (`31.25 ft` core / `62.5 ft` outer grid cells; building center-point screening rather than surveyed first-floor elevation or damage estimates; 2–3 project max approximation). **One day in the harbor** indicates its NOAA prediction and KPVC ASOS sources and never alters session flood counts or equipment alarms.
- **Visual & scope boundaries:** Night windows, sky haze, and shoreline foam are illustrative and do not modify water level, clearance, or flood calculations. Conceptual Foth Phase 1 proposals depict volume envelopes only. Zone inspection ratings (`Inspect zone`) stay distinct from equipment telemetry (`Equipment`) and never imply individual pile assessments. Critical operational alerts (`body.has-alerts`) remain visible across Explore, Simulate, Clean View, and Presentation modes. Guided ferry sequences, vessel models, vessel wakes, and vessel tracks are excluded (**zero vessel layers**).

## Release checks

Run the automated unit, contract, marine, and browser release suites against a production preview (`npm run build && npm run preview`):

```sh
node --experimental-strip-types scripts/verify_arrival.mjs
python3 scripts/verify_marine.py
CHROME_BIN="$CHROME" npm run verify:release
```

Use the [benchmark guide](performance.md) on each target physical device (`scripts/benchmark.py` and `scripts/benchmark_world.py`). Record viewport, build SHA, OS/Chrome version, GPU backend, display, DPR, quality profile, and frame times with captures. **Physical Chromebook and 55-inch Board display checks remain pending until measured on target hardware.**

- **Responsive, accessibility & Presentation matrix:** At `1280 × 720`, `1366 × 768`, and `3840 × 2160`, verify keyboard `Tab` order, `>= 44 px` touch targets, `200%` zoom (`640 × 360` CSS px), reduced motion, Board mode, Presentation Mode + Full screen + Clean View + `Escape` state restoration, runtime `WEBGL_lose_context` → 2D fallback → `Try 3D`, and critical alert visibility using simulated equipment only (verified automatically in Chromium via `npm run verify:release`; physical touch/trackpad Chromebook & 55-inch Board rehearsal pending).
- **Interruption & resilience:** Verify manual interruption (`Escape`, drag, wheel) during globe flight, tab suspension (`visibilitychange`), harbor replay, copied `?view=` links under `/macmillan/`, slow/failed tiles, and optional source recovery.
- **Matched lighting & analytical sweeps:** Match **Approach**, **Waterfront**, and **T-Head** views at **Dawn**, **Noon**, **Sunset**, and **Night** on **Balanced** (`uDecor = 0`) and **High** (`uDecor = 1`). Verify floating docks and navigation lights at high and low tides, and confirm night window glow clears immediately when switching to **X-ray**, **Condition**, or **Bathymetry**.
