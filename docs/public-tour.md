# Harbor controls and ferry tour

Start in **Explore**. Search for Ryder Street or choose **Places** for Quick Jump. Drag to orbit, right-drag or Shift-drag to pan, scroll to zoom, and use WASD or the arrow keys to move. Click a structure to inspect it. Switching workspaces leaves the camera in place.

| Task | Location |
| --- | --- |
| Town and pier camera presets | Views, including the Board dock’s Views button |
| Share, prepare an offline copy or open the 2D map | Views |
| Station clock, tide, datum, surge, flood modes, rainfall, project comparison, storm exercise | Simulate → Tide |
| Time, season, weather, waves, draft, vessels and harbor replay | Simulate → Sky & Sea |
| Solar study, visibility, massing, emergency routes and underground GIS | Simulate → Plan |
| Pier section, condition colors, structural and town layers, labels, bathymetry, X-ray and water opacity | Inspect → Layers |
| Measure, export a region, load or export infrastructure GIS, simulate faults or connect a relay | Inspect → Tools |
| Board preferences and graphics quality | Inspect → Tools |
| One-finger pan or orbit, zoom, tilt, north, Clean View | Board dock |

The live relay and station clock are separate. An observation’s time appears with the reading. A modeled tide or simulated exercise is a scenario. The harbor replay indicates its own sources. Night windows, simulated vessel wakes, sky and foam are illustrative. They do not modify the water level, clearance or flood calculations.

## Run a presentation

1. Finish live operation and turn off station updates. Choose **Ferry tour**. The 45-second route takes 8, 12, 9, 9 and 7 seconds through Long Point, the crossing, the T-Head, Commercial Street and High Pole Hill. It uses golden-hour light on the selected date.
2. Choose **Present** for Clean View with larger controls. Full screen is optional. Pause or choose a chapter to hold a view. Copy chapter saves the current pose. Replay restarts the same controller.
3. Skip, exit, press Escape or navigate manually to continue exploring from the current pose. The previous clock, layers and workspace return. Reduced motion holds still views, and the 2D map offers them from its chapter menu.

## Release checks

Run `node scripts/verify_arrival.mjs` and `python3 scripts/verify_marine.py`. Use the [benchmark](performance.md) on each target device. Record viewport, build, profile and frame times with captures. Device checks remain pending until measured.

- At 1280 × 720 and 1366 × 768, repeat with keyboard, touch, Board mode and 200% zoom. Exercise each row above. Verify alert access with simulated equipment only.
- Check interruption, tab suspension, replay, reduced motion, copied links and slow tiles. The view should stay where the visitor takes over.
- Match Approach, Waterfront and T-Head views at Dawn, Noon, Sunset and Night on Balanced and High. Include a moving ferry and a stopped vessel. Look for wake fade after stopping and clearing on seek. Compare high and low tides with each analytical overlay.
