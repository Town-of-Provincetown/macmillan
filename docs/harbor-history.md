# A day in the harbor and Long Point history

Choose **Simulate → Sky & Sea → One day in the harbor**. Both dates open paused. Play compresses 24 hours into 60 seconds. Use the time field, arrow keys or slider to compare predicted tides and recorded weather at the same local time. **Views → Copy view link** saves the instant and camera. **Exit** restores the session. The last slider position shows midnight on the following date. Moving into the 2D map pauses replay and shows the same time, predicted tide and airport report beside the separate flood simulation. Use **Try 3D** to continue. A missing report leaves an explicitly illustrative calm, partly cloudy scene until the next report. A missing tide prediction makes the day unavailable.

**Views → Long Point** opens a fixed north-up comparison. Change either date, or focus the opacity slider and use the arrow keys to fade the solid line. The map has its own copy button and works in 2D. The historical map excludes modern buildings. If a source cannot load, reconnect and select the day again or reopen the map. Prepare the meeting copy ahead of time to include both dates and the shoreline file.

## Reproduce the data

Use Node 22.18+ with native TypeScript support, Bash and curl. Download the source files outside the site.

```sh
mkdir -p /tmp/harbor-inputs
bash pipeline/fetch_replay.sh /tmp/harbor-inputs
node pipeline/build_replay.mjs /tmp/harbor-inputs
node scripts/verify_replay.mjs
npm run verify:coords
python3 scripts/verify_marine.py
```

The small committed day files double as the offline verification fixtures. The versioned [manifest](../public/data/replay/manifest.json) lists uncompressed JSON sizes. Both days span midnight to midnight in America/New_York. UTC starts are 04:00 in July and 05:00 in December. The verifier checks every hour of both days and the spring and fall clock transitions. Do not add a daylight-saving transition day without changing the 24-hour duration and repeated-hour picker.

## Provenance and limitations

These displays are for planning and education only.

- **Tides** use [NOAA CO-OPS station 8446121](https://tidesandcurrents.noaa.gov/stationhome.html?id=8446121) six-minute predictions via the [data API](https://api.tidesandcurrents.noaa.gov/api/prod/). Water-level observations were unavailable for both queries. Subtract 5.28 ft from MLLW to get NAVD88. The verifier checks start, noon and next midnight against 1.809, 2.235, 2.742 ft MLLW in July and 3.354, 3.711, 2.221 ft in December. This visual tide drives the sea, floats and marine scene. The flood analysis and equipment alerts retain the session tide.
- **Weather** uses hourly KPVC airport observations via the [Iowa Environmental Mesonet ASOS archive](https://mesonet.agron.iastate.edu/request/download.phtml), [public domain](https://mesonet.agron.iastate.edu/disclaimer.php). Carry each report forward for at most an hour. Wind is in knots and true degrees. The 21:56 UTC July direction is missing and uses an illustrative north wind. The first cloud layer drives a simplified sky. Airport conditions may differ from the pier. Sun position is modeled.
- **High-water lines** come from [Massachusetts CZM and USGS](https://www.mass.gov/info-details/massachusetts-shoreline-change-project), [layer 12](https://www.arcgis.com/home/item.html?id=e6295fcb5f2240b791a845c96547b908), features 66, 67, 124, 130, 182 and 187. © Commonwealth of Massachusetts, EEA and CZM. Permission granted to copy and use, supplied as is for planning. The service reprojects Web Mercator to EPSG:2249. The offline build converts to town feet and retains vertices within X 1,800…5,600 and Z 5,300…9,000, with 0.1 ft storage precision. The single 6,858-byte file preserves separate runs and gaps. The coordinate check compares independent BCE pier controls A, B and H with residuals of 0.0044, 0.0022 and 0.0033 ft respectively. These residuals describe the frame conversion alone. Local survey uncertainty and source resolution are unavailable from this layer. The mapped 1933 and 1994 high-water marks and 2018 lidar mean high water line use different indicators. Avoid inferring erosion rates or legal boundaries.
- **Photography** is excluded from the comparison. The existing [MassGIS 2023 orthophotos](https://www.mass.gov/info-details/massgis-data-2023-aerial-imagery) supply contemporary terrain textures. No paired historical frame from [USGS EarthExplorer](https://earthexplorer.usgs.gov/) with verified local alignment, resolution, capture date and redistribution terms was established.
