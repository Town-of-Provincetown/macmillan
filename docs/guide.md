# A day at MacMillan Pier

**Use the 3D build for alpha review and prepare the 2D map before a meeting.** The [release record](release.md) identifies the device tests still needed.

## From the world to the pier

If the globe cannot load, [open the pier directly](https://town-of-provincetown.github.io/macmillan/?mode=desktop), then select **Load town & analysis**. Use the [2D map](https://town-of-provincetown.github.io/macmillan/?map=2d) for a keyboard presentation if 3D is slow. If the network drops, reopen the prepared bookmark in the same Chrome profile. Keep station updates off and use the saved Ryder example.

Choose **MacMillan Pier** to fly from Earth into a north-up overhead view of the pier. Drag, scroll, or press a key to take control at any time during the flight. If your device uses reduced motion, the overhead pier view opens directly.

To explore at your own pace, drag to spin Earth and scroll, pinch, or use **+** and **−** to zoom. Select **Provincetown** to center the town at town-overview scale; the label fades out cleanly as town detail becomes visible and returns when zooming back out. Continue zooming in to cross-fade smoothly into the north-up overhead 3D view. Drag to pan, scroll or pinch to zoom around the cursor, and choose **3D** when you want to tilt into an angled 3D view (or **2D** to return overhead). Zoom back out to cross-fade smoothly to the globe.

The pier opens before town analysis loads. Drag the map or choose **Load town & analysis** to start loading. During loading, choose a camera from **Views** or open **Simulate** to queue a tide in feet MLW. Your latest settings apply when ready. If a layer fails, choose **Retry** beside its name. You can keep exploring while the counts are unavailable.

**Earth** untilts (if angled) and returns to the whole planet. **Tools** reveals search, views, simulation and inspection controls. Select **×** to hide them. Shared views and asset links open directly at their saved destinations.

The globe uses [NASA Blue Marble](https://www.earthdata.nasa.gov/) and [EOxCloudless](https://cloudless.eox.at/) by [EOX IT Services GmbH](https://eox.at/) via [EOX::Maps](https://maps.eox.at/). The mosaic contains modified Copernicus Sentinel data from 2016 and 2017. The local aerial imagery comes from MassGIS. These images show different dates and resolutions. They are not live observations.

The offline copy includes the planet, the Northeast, Cape Cod and local data. Higher-resolution satellite tiles require a network connection. Run `python pipeline/earth.py` to refresh the 21 base tiles and two regional images.

## Prepare

Open the [public site](https://town-of-provincetown.github.io/macmillan/) while connected, on the Chrome profile that will be used for the presentation. Choose **MacMillan Pier**, then **Tools**. The first view uses a compact wet and dry mask derived from the two baseline grids at mean high water. The full simulation loads as you enter town. Retry any unavailable layer before starting.

Choose **Views → Offline meeting copy → Prepare**. Wait for **Ready** and record the version. Bookmark the site and a public view link. Close the tab, disconnect, and reopen both bookmarks in the same profile. Verify the comparison below. If storage is short, free space and retry. After deploying a new build, refresh the copy while connected. See [offline recovery](meeting.md).

## Demonstrate the waterfront

1. Choose **MacMillan Pier** and open **Tools**. Check the session indicator before changing simulation settings.
2. Choose **Places → Ryder Street** or type Ryder Street and press Enter. Open **Simulate → Tide**. Choose Connected with zero rain, set the datum to NAVD88 and choose **+9.50 ft NAVD88**.
3. Alternate **Baseline** and **Ryder** without moving the camera. Repeat below and at the modeled crest. The model counts exposed structures across town.

| Water in ft NAVD88 | Baseline | With Ryder |
| ---: | ---: | ---: |
| 9.50 | 352 | 255 |
| 13.50 | 1,051 | 859 |
| 14.00 | 1,080 | 1,080 |

4. At 9.50 ft the assessed value of affected parcels changes from $878,131,780 to $618,294,780. Each identified parcel contributes once in each case. Nine baseline structures have no matching assessment. **These numbers cannot predict damage or financial savings.** Choose a building to read its modeled threshold. An illustrative trace cannot establish when water arrives or identify safe routes. Try the [simulated storm exercise](flood-comparison.md) for a controlled rise and retreat.
5. Choose **Views → Copy view link** and paste it into a clean session. If clipboard permission is unavailable, copy the selected text. Verify the location, datum, water and project. If graphics fail, use the [2D map](https://town-of-provincetown.github.io/macmillan/?map=2d), search and select the same settings. Choose **Try 3D** when graphics recover.

## Explore other layers

- **Inspect → Layers → Pier cutaway** opens a section at a support. Move from Approach to Main deck and T-Head. Compare Existing and Proposed and inspect zone evidence. The proposal is conceptual. Use the [section walkthrough](pier-section.md) or the 2D schematic when clipping is unavailable.
- **Simulate → Sky & Sea → One day in the harbor** loads a selected day. Play, pause or seek to compare predicted tides and observed weather in summer and winter. Return to the current session if a day is unavailable. Flood and equipment readings remain separate from visual replay.
- **Views → Long Point · shoreline history** compares solid and dashed high-water lines at a fixed scale. Fade one with the arrow keys. Survey indicators differ. Avoid inferring erosion rates. Close and retry if the lines are unavailable. See [harbor sources](harbor-history.md).
- For a low-motion presentation, use the 2D map, search, exact water levels and the numeric section readout. Use Tab, Enter and arrow keys. For exports, engineering tools and Board preferences, see the [control map](public-tour.md).

## Present a view

After loading the town, choose **Tools → Views → Present**. The large buttons offer Pier and Waterfront viewpoints, plan and angled views, zoom, and optional full screen. Press **Escape** or choose **Exit presentation** to return to the previous layout at your current camera position. Board preferences and operational connections stay in place. For stationary changes, enable reduced motion before opening the site or use the 2D map.

## Shared views

Version 1 carries town coordinates in feet, orbit, public search ID, built-in layer switches, display mode, datum, water, rain, scenario, sky and optional section, exercise, replay or survey state. Target and radius round to 0.01 ft. Live environmental inputs become a time-stamped snapshot. Board preferences, imported files, relay URLs, staff credentials and fault commands are excluded. Asset QR links take precedence. A missing feature or incompatible link shows a notice. New links include a fingerprint of the public survey and data manifests. A notice warns when the current data differs. Confirm any changed values before presenting.
