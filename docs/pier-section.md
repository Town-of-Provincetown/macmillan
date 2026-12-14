# Pier section walkthrough

Open **Inspect → Layers → Pier cutaway**. In the 2D map, open **Pier section** for the same profile. The section opens directly at bent 47 without an animated camera move.

1. Choose **Approach**. Bent 14 follows the curve at station 308.51 ft. Step with **−** and **+**, or drag the support slider. Switch to **Longitudinal** to see adjacent supports projected onto the local tangent. **Reverse** changes the viewing side. The yellow cursor marks the sample offset. Use the lower slider to move it.
2. Choose **Main deck**. At bent 47 the modeled deck is 16.53 ft MLW. Raise the water by 1 ft. Freeboard and underside clearance drop 1 ft. A submerged point gains 1 ft of depth. Switch datum to check that these distances stay fixed. The blue line follows tide. Green bed segments indicate the 6 ft grid derived from the 50 cm CCS survey. Brown indicates a coarser estimate. Breaks indicate missing data.
3. Pick a pile or cap for zone evidence. **Inspect zone** opens the public references. **Equipment** opens a nearby registry asset on the retained side of the section. Its operating state and source are independent of the inspection rating. No individual pile assessment is inferred.
4. Choose **T-Head**, then **Proposed**. The cyan envelope shows the Foth Phase 1 ice building at the existing camera and scale. The cyan bar above the profile marks the intersection with the approximate proposal footprint. Its height has no elevation meaning. Compare **Existing**, share the view, and reopen the link. The model has a flat T-Head deck. The fixture lists separate north and south elevations. The profile always shows existing structure. The proposal contains conceptual volumes only.
5. Turn X-ray and bathymetry on and off. **Close section** removes the plane and restores the prior modernization setting. Check that measurements survive and that exports include the full selected geometry.

Run `node scripts/verify_section.mjs`, `npm run verify:coords` and `python3 scripts/verify_infra.py` for the fixture checks. Capture the hardware profile, frame times, render calls and slider latency on the release Chromebook and meeting display. Those measurements remain pending.

## Cloud smoke check

Run `python3 scripts/verify_section_ui.py` with Playwright and Chromium installed. The test uses a 1280 × 720 touch viewport with reduced motion, the public fixture and a stub scene. It checks touch and keyboard controls, a fixed camera during comparison, the proposed footprint, tide changes without rebuilding the static SVG, clipping cleanup and shared state restoration.

A cloud Linux run measured 2.7 ms p95 and 3.2 ms maximum over 70 synchronous station restores. This measures JavaScript and SVG updates only. It excludes painting, WebGL and end-to-end input latency. The values cannot establish Chromebook or Board performance.
