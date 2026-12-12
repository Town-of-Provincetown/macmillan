# A day at MacMillan Pier

**Use the 3D build for alpha review and prepare the 2D map before a meeting.** The [release record](release.md) identifies the device tests still needed.

## From the world to the pier

The opening map zooms to MacMillan Pier. Use **Pause** or drag the slider to explore the route. Choose **Open MacMillan Pier** to skip ahead. Return with **Views → World map** in 3D or **World** in 2D. Direct links and reduced-motion settings skip the automatic flight.

The [Natural Earth](https://www.naturalearthdata.com/) coastlines give geographic context. Only Provincetown has local imagery and twin data. The meeting copy includes both. Run `python pipeline/world.py` with Shapely 2 to rebuild the public-domain coastline layer.

## Prepare

Open the [public site](https://town-of-provincetown.github.io/macmillan/) while connected, on the Chrome profile that will be used for the presentation. Drag to orbit or choose **Load town & analysis**. The first view uses a compact wet and dry mask derived from the two baseline grids at mean high water. The full simulation loads on demand. Retry any unavailable layer before starting.

Choose **Views → Offline meeting copy → Prepare**. Wait for **Ready** and record the version. Bookmark the site and a public view link. Close the tab, disconnect, and reopen both bookmarks in the same profile. Verify the comparison below. If storage is short, free space and retry. After deploying a new build, refresh the copy while connected. See [offline recovery](meeting.md).

## Demonstrate the waterfront

1. End live operation and choose **Ferry tour**. Pause on MacMillan Pier. Use the chapter selector for still views, **Present** for larger controls and **Skip** to take control.
2. Choose **Places → Ryder Street** or type Ryder Street and press Enter. Open **Simulate → Tide**. Choose Connected with zero rain, set the datum to NAVD88 and choose **+9.50 ft NAVD88**.
3. Alternate **Baseline** and **Ryder** without moving the camera. Repeat below and at the modeled crest. The model counts exposed structures across town.

| Water in ft NAVD88 | Baseline | With Ryder |
| ---: | ---: | ---: |
| 9.50 | 352 | 255 |
| 13.50 | 1,051 | 859 |
| 14.00 | 1,080 | 1,080 |

4. At 9.50 ft the assessed value of affected parcels changes from $878,131,780 to $618,294,780. Each identified parcel contributes once in each case. Nine baseline structures have no matching assessment. **These numbers cannot predict damage or financial savings.** Choose a building to read its modeled threshold. An illustrative trace cannot establish when water arrives or identify safe routes. Try the [simulated storm exercise](flood-comparison.md) for a controlled rise and retreat.
5. Choose **Views → Copy view link** and paste it into a clean session. If clipboard permission is unavailable, copy the selected text. Verify the location, datum, water and project. If graphics fail, use the [2D map](https://town-of-provincetown.github.io/macmillan/?map=2d), search and select the same settings. Choose **Try 3D** when graphics recover.

## Continue the tour

- **Inspect → Layers → Pier cutaway** opens a section at a support. Move from Approach to Main deck and T-Head. Compare Existing and Proposed and inspect zone evidence. The proposal is conceptual. Use the [section walkthrough](pier-section.md) or the 2D schematic when clipping is unavailable.
- **Simulate → Sky & Sea → One day in the harbor** loads a selected day. Play, pause, seek, follow a vessel and change season. Choose **Next movement** to find the winter fishing vessel. Tide is predicted. AIS gaps do not mean the harbor was empty. Return to the current session if a day is unavailable. Flood and equipment readings remain separate from visual replay.
- **Views → Long Point · shoreline history** compares solid and dashed high-water lines at a fixed scale. Fade one with the arrow keys. Survey indicators differ. Avoid inferring erosion rates. Close and retry if the lines are unavailable. See [harbor sources](harbor-history.md).
- For a low-motion presentation, use the 2D map, still chapters, search, exact water levels and the numeric section readout. Use Tab, Enter and arrow keys. For exports, engineering tools and Board preferences, see the [control map](public-tour.md).

## Shared views

Version 1 carries town coordinates in feet, orbit, public search ID, built-in layer switches, display mode, datum, water, rain, scenario, sky and optional chapter, section, exercise, replay or survey state. Target and radius round to 0.01 ft. Live environmental inputs become a time-stamped snapshot. Board preferences, imported files, relay URLs, staff credentials and fault commands are excluded. Asset QR links take precedence. A missing feature or incompatible link shows a notice. Public datasets may change between builds.
