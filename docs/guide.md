# A day at MacMillan Pier

**Use the 3D build for meeting presentations and prepare the offline copy before a meeting.** The [release record](release.md) tracks automated software verification and the remaining physical-device checks.

## From the world to the pier

Choose **MacMillan Pier** to fly from Earth into a north-up overhead view of the pier. Drag, scroll, press `Escape`, or press any non-modifier key to take control at any time during the flight (even if focus is outside the map). If your device uses reduced motion (`prefers-reduced-motion: reduce`), the overhead pier view opens directly without animation.

To explore at your own pace, drag to spin Earth and scroll, pinch, or use **+** and **−** to zoom. Select **Provincetown** to center the town at town-overview scale; the label fades out cleanly as town detail becomes visible and returns when zooming back out. Continue zooming in to cross-fade smoothly into the north-up overhead 3D view. Drag to pan, scroll or pinch to zoom around the cursor, and choose **3D** when you want to tilt into an angled 3D view (or **2D** to return overhead). Zoom back out to cross-fade smoothly to the globe.

The pier opens before town analysis loads. Drag the map or choose **Load town & analysis** to start loading. During loading, choose a camera from **Views** or open **Simulate** to queue a tide in feet MLW. Your latest settings apply when ready. If a prerequisite layer fails, choose **Retry** beside its name. You can keep exploring while town counts are unavailable.

**Earth** untilts (if angled) and returns to the whole planet. **Tools** reveals the **Explore**, **Simulate**, and **Inspect** workspaces. Select **✕** to hide them. Shared views (`?view=`) and asset QR links (`?asset=`) open directly at their saved destinations.

## Presentation Mode, Fullscreen & Accessibility

For boardrooms, public hearings, and 55-inch displays:

- **Enter Presentation Mode:** Open **Views → Presentation** (or **Present** on the floating Board dock) to temporarily switch into large touch-friendly controls without changing your saved Board/Desktop preference (`localStorage`). Opening a `?view=` or `?asset=` deep link never auto-enters Presentation Mode.
- **Full screen & Clean View:** Select **Full screen** in **Views** or on the dock to toggle browser fullscreen (synced automatically on `fullscreenchange` if you press `Escape` or exit fullscreen from browser chrome). Use **Clean View** on the dock to hide non-essential chrome while keeping `#board-nav-dock` and **Show UI** / **Exit presentation** accessible.
- **Critical operational alerts stay visible:** When any pier infrastructure asset is in `ALARM`, `COMM LOST`, or `DOWN` state (`body.has-alerts`), the alert summary and badges remain visible across **Explore**, **Simulate**, **Clean View**, and **Presentation Mode** so critical safety conditions are never hidden.
- **Exit & state restoration:** Press `Escape` or choose **Exit presentation** (or **Show UI**) to restore your exact prior workspace (`Explore` / `Simulate` / `Inspect`), drawer open/collapsed state, Clean View state, and saved layout mode.
- **Keyboard, touch & reduced motion:** All top-bar, workspace, drawer, and Board dock controls have visible `:focus-visible` outlines and touch targets sized `≥ 44 px` where space permits. On low-motion setups or when WebGL is unavailable, use the [2D map](https://town-of-provincetown.github.io/macmillan/?map=2d) with `Tab`, `Enter`, arrow keys, **+**/**−**, exact numeric water level input, and the numeric section readout. For the full workspace layout, see the [control map](public-tour.md).

## Prepare for a meeting

Open the [public site](https://town-of-provincetown.github.io/macmillan/) while connected, on the Chrome profile that will be used for the presentation. Choose **MacMillan Pier**, then **Tools**. The first view uses a compact wet and dry mask derived from the two baseline grids at mean high water. The full simulation loads as you enter town. Retry any unavailable layer before starting.

Choose **Views → Offline meeting copy → Prepare**. Wait for **Ready** and record the version. Bookmark the site and a public view link. Close the tab, disconnect, and reopen both bookmarks in the same profile (both 3D and 2D work offline for the prepared scope). Verify the comparison below. If storage is short, free space and retry. After deploying a new build, reconnect and choose **Refresh**. See [offline recovery](meeting.md).

## Demonstrate the waterfront

1. Choose **MacMillan Pier** and open **Tools**. Check the session indicator (`Simulation` vs. live relay) before changing simulation settings.
2. Choose **Places → Ryder Street** or type `Ryder Street` and press `Enter`. Switch to **Simulate → Tide**. Choose **Connected** with zero rain, set the datum to **NAVD88**, and choose **+9.50 ft NAVD88**.
3. Alternate **Baseline** and **Ryder** without moving the camera. Repeat below and at the modeled crest. The model counts exposed structures across town.

| Water in ft NAVD88 | Baseline | With Ryder |
| ---: | ---: | ---: |
| 9.50 | 352 | 255 |
| 13.50 | 1,051 | 859 |
| 14.00 | 1,080 | 1,080 |

4. At 9.50 ft the assessed value of affected parcels changes from $878,131,780 to $618,294,780. Each identified parcel contributes once in each case. Nine baseline structures have no matching assessment. **These numbers cannot predict damage or financial savings.** Choose a building (or use `#parcel-building` on multi-building parcels) to read its modeled screening threshold. An illustrative coastal trace cannot establish when water arrives or identify safe routes. Try the [simulated storm exercise](flood-comparison.md) for a controlled rise and retreat.
5. Choose **Views → Copy view link** and paste it into a clean session. If clipboard permission is unavailable, copy the selected text from the readonly field (`Copy the selected link`). Verify the location, datum, water, and project.

## Explore other layers

- **Inspect → Layers → Pier cutaway** opens a section at a support. Move from **Approach** to **Main deck** and **T-Head**. Compare **Existing** and **Proposed** at a fixed camera and inspect zone evidence (`Inspect zone`) separately from equipment status (`Equipment`). The proposal depicts conceptual volumes only. Use the [section walkthrough](pier-section.md) or the 2D schematic when 3D clipping is unavailable.
- **Simulate → Sky & Sea → One day in the harbor** loads Summer (`2024-07-15`) or Winter (`2024-12-21`). Play (24h in 60s default), pause, seek, or switch seasons at the same local time preserving your camera. Return to the current session if a day is unavailable. Flood counts and equipment alerts remain separate from visual replay.
- **Views → Long Point · shoreline history** compares solid and dashed high-water lines at a fixed scale. Fade one with the arrow keys. Survey indicators differ; avoid inferring erosion rates. Close and retry if the lines are unavailable. See [harbor sources](harbor-history.md).

## Recovery when an optional source or graphics context fails

| Condition | What happens automatically | Recovery steps |
| --- | --- | --- |
| **Remote globe tiles fail or slow network** (`NASA` / `EOX`) | Bundled base globe and `earth/approach/*` imagery remain interactive; zoom transitions smoothly to local 3D. | Wait for network or zoom directly to **MacMillan Pier**; offline meeting packs include base globe and approach tiles. |
| **Globe WebGL context lost** (`MapLibre`) | Destroys the failed globe controller; routes to local 3D if healthy, or opens the **2D map** automatically if local WebGL is unavailable/lost. | In 2D mode, continue presenting or click **Try 3D** after Chrome restores WebGL. |
| **Local 3D WebGL context lost** (`Three.js`) | Opens the **2D waterfront map** (`?map=2d` equivalent) preserving target, selected feature, tide level, rain, datum, and active barriers. | Click **Try 3D** (attempts `forceContextRestore()` up to `800 ms`). If Chrome reports graphics unavailable, stay in 2D or enable hardware acceleration and reload. |
| **Startup Pier / Terrain / Shoreline failure** | Startup tray remains visible and lists the failed layer (`Unavailable: …`). | Click **Retry** in the startup tray to re-fetch only the failed layer; other scene controls stay responsive. |
| **Flood mode or barrier grid fetch failure** | In-flight superseded requests are ignored; if the newest scenario/mode grid fails, controls revert cleanly to **Connected Baseline**. | Re-select the barrier or flood mode once connected, or use **Ryder St Dune** from the prepared offline copy. |
| **Live station / weather / marine feed outage** (`PVHM3` / `KPVC` / `Open-Meteo`) | Live pin unpins cleanly when offline (`Offline · Live observations unavailable`); session remains in **Simulated Mode** without crashing. | Click **↻** next to Station updates after reconnecting, or manually set tide/weather sliders. |
| **Harbor replay day or weather record missing** | Failed day load shows `"Day unavailable. Reconnect or prepare the offline copy, then select a day again."` Missing hourly weather records display `"weather record unavailable"`; missing wind direction displays `"wind direction unavailable (illustrative)"`. | Reconnect (or prepare the offline meeting copy) and select the day again, or click **Return to session**. |
| **Historical shoreline lines unavailable** | Map opens without the missing vector overlay and shows a status notice. | Close the comparison, reconnect (or prepare the offline copy), and reopen **Views → Long Point · shoreline history**. |
| **Live telemetry relay outage (`?relay=`)** | Assets without fresh messages older than `300 s` transition to `COMM LOST`; public exploration continues unaffected. | Check relay connectivity in **Inspect → Tools → Live Telemetry Relay**, or clear `?relay=` to run in Simulated Mode. |
| **Offline meeting copy incomplete, stale, or storage low** | Displays `"Incomplete copy. Prepare again while connected."` or `"Insufficient free space for another copy."` Previous active copy stays intact until a new copy finishes SHA-256 verification. | Reconnect, free browser storage if needed, and click **Prepare** or **Refresh** in **Views → Offline meeting copy**. Click **Remove** to unregister the worker and clear cached copies. |

## Recorded vs. modeled vs. simulated attributions & limitations

- **Recorded & published agency sources:** Pier survey geometry (FST/BCE/GEI/Foth), CCS 2025 50 cm harbor bathymetry/sonar, MassGIS 2023 orthoimagery, MassGIS building footprints and Assessors' parcels, MassDEP eelgrass, CZM/USGS historical high-water lines (different survey indicators—do not infer erosion rates or legal boundaries), KPVC ASOS hourly observations (for `One day in the harbor`), and live timestamped `PVHM3` / `KPVC` / Open-Meteo / relay readings.
- **Modeled & illustrative layers:** Priority-Flood connected surge, rainfall ponding, MA CZM MC-FRM (`2030/2050/2070`), fetch-limited wave height (`Hs`), solar shadows, and BVH viewshed. Globe mosaic tiles (2016–2017 Copernicus Sentinel / Blue Marble) and MassGIS aerials capture different dates and are **not live observations**. Night facade windows, sky haze, and shoreline foam are illustrative only and never change water level, clearance, or exposure counts.
- **Flood grid & parcel limitations:** Flood grids sample at **31.25 ft** cells in the core and **62.5 ft** across outer town using building center-point ground grade—**not** surveyed first-floor elevations. Assessed totals count each affected matched parcel once (`9` baseline buildings lack parcel matches) and **cannot predict physical damage or financial savings**. Two- and three-project combinations approximate the maximum of individual reach thresholds; single projects and **All** use dedicated runs. **MC-FRM** layers exclude adaptation barriers. Coastal path traces are omitted for MC-FRM, rain-only, and approximated combinations.
- **Pier inspection & scope boundaries:** Zone evidence (`Inspect zone`) reflects published engineering inspection summaries and **never represents individual pile/component assessments**; equipment telemetry (`Equipment`) is independent. Conceptual Foth Phase 1 proposals depict volume envelopes only. Guided ferry sequences, vessel models, vessel wakes, and vessel tracks are intentionally excluded (**zero vessel layers**).
- **Simulated exercises:** The storm exercise (`stormExercise.ts`), Fault Simulator, and harbor visual replay are isolated educational/planning simulations that **never alter live telemetry or send production equipment faults**.

## Shared views

Version 1 (`?view=1.…`) carries town coordinates in feet, orbit, public search ID, built-in layer switches, display mode, datum, water, rain, scenario, sky, and optional section, exercise, replay, or survey state. Target and radius round to 0.01 ft. Live environmental inputs become a time-stamped snapshot. Board preferences, imported files, relay URLs, staff credentials, and fault commands are excluded. Asset QR links (`?asset=`) take precedence over `?view=`. A missing feature or incompatible link shows a notice. Public datasets may change between builds.
