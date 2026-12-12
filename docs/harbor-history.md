# A day in the harbor and Long Point history

Choose **Simulate → Sky & Sea → One day in the harbor**. Both dates open paused. Play compresses 24 hours into 60 seconds. Try **Follow Passenger 1** at 05:29 EDT on July 15 and slow the replay to 1/60×. Choose **Free navigation** before switching to December 21 to keep the same viewpoint and local time. For the brief winter passage, select **Follow Fishing 1** and **Next movement**, or enter 16:12:48 EST. Use the time field, arrow keys or slider to seek. **Views → Copy view link** saves the instant and camera. **Exit** restores the session.

**Views → Long Point** opens a fixed north-up comparison. Change either date, or focus the opacity slider and use the arrow keys to fade the solid line. The map has its own copy button and works in 2D. The historical map excludes modern buildings. If a source cannot load, reconnect and select the day again or reopen the map. Prepare the meeting copy ahead of time to include both dates and the shoreline file.

## Reproduce the data

Use Node 22.18+ with native TypeScript support, Bash, curl, unzip and awk. Allow 2 GB of scratch space outside the site for four national archives. No raw traffic files belong in the public directory.

```sh
mkdir -p /tmp/harbor-inputs
bash pipeline/fetch_replay.sh /tmp/harbor-inputs
node pipeline/build_replay.mjs /tmp/harbor-inputs
node scripts/verify_replay.mjs
npm run verify:coords
python3 scripts/verify_marine.py
```

The small committed day files double as the offline verification fixtures. The versioned [manifest](../public/data/replay/manifest.json) lists uncompressed JSON sizes. Both days span midnight to midnight in America/New_York. UTC starts are 04:00 in July and 05:00 in December. The verifier checks every hour of both days and the spring and fall clock transitions. Do not add a daylight-saving transition day without changing the 24-hour duration and repeated-hour picker.

| Date | Day bytes | AIS vessels inside clip | Displayed | Continuous segments |
| --- | ---: | ---: | ---: | ---: |
| 2024-07-15 | 11,512 | 44 | 5 | 40 |
| 2024-12-21 | 2,461 | 4 | 1 | 4 |

## Provenance and limitations

Reviewed December 12, 2026. USCG, NOAA and BOEM material is U.S. government information in the public domain in the United States. See the [MarineCadastre terms](https://www.arcgis.com/home/item.html?id=4a1d5c56ceb94fe2a656bf53eaece8d3). These displays are for planning and education only.

- **Positions** come from [MarineCadastre 2024 AIS](https://coast.noaa.gov/htdata/CMSP/AISDataHandler/2024/) for each date and the following UTC day. The offline build projects WGS84 longitude and latitude to the town frame, clips X to −2,100…8,000 ft and Z to −750…10,000 ft, and removes vessel identifiers. It selects the busiest moving tracks matching at most two passenger, two fishing and one leisure model. Reports are irregular, often about one to three minutes apart. More than five minutes between reports or inferred speeds above 45 knots break a run. Isolated observations are omitted. Thinning preserves stop transitions and rejects removal when the immediate interpolated point would move five feet or more. The verifier compares a July 15 09:29:02 UTC report at −70.15927°, 42.03119°, 29.5 kt to the stored position. Between reports the renderer linearly interpolates speed and position. Heading follows the segment. Hulls, wakes and lights are illustrative. Many small boats lack AIS, gaps are common and no coverage should be inferred from absence. [Bay State Cruise Company](https://baystatecruisecompany.com/schedule-fares/) displayed the end of its 2026 season. No 2024 timetable or reproduction rights were verified, so the replay contains no scheduled sailings.
- **Tides** use [NOAA CO-OPS station 8446121](https://tidesandcurrents.noaa.gov/stationhome.html?id=8446121) six-minute predictions via the [data API](https://api.tidesandcurrents.noaa.gov/api/prod/). Water-level observations were unavailable for both queries. Subtract 5.28 ft from MLLW to get NAVD88. The verifier checks start, noon and next midnight against 1.809, 2.235, 2.742 ft MLLW in July and 3.354, 3.711, 2.221 ft in December. This visual tide drives the sea, floats and marine scene. The flood analysis and equipment alerts retain the session tide.
- **Weather** uses hourly KPVC airport observations via the [Iowa Environmental Mesonet ASOS archive](https://mesonet.agron.iastate.edu/request/download.phtml), [public domain](https://mesonet.agron.iastate.edu/disclaimer.php). Carry each report forward for at most an hour. Wind is in knots and true degrees. The 21:56 UTC July direction is missing and uses an illustrative north wind. The first cloud layer drives a simplified sky. Airport conditions may differ from the pier. Sun position is modeled.
- **High-water lines** come from [Massachusetts CZM and USGS](https://www.mass.gov/info-details/massachusetts-shoreline-change-project), [layer 12](https://www.arcgis.com/home/item.html?id=e6295fcb5f2240b791a845c96547b908), features 66, 67, 124, 130, 182 and 187. © Commonwealth of Massachusetts, EEA and CZM. Permission granted to copy and use, supplied as is for planning. The service reprojects Web Mercator to EPSG:2249. The offline build converts to town feet and retains vertices within X 1,800…5,600 and Z 5,300…9,000, with 0.1 ft storage precision. The single 6,858-byte file preserves separate runs and gaps. The coordinate check compares independent BCE pier controls A, B and H with residuals of 0.0044, 0.0022 and 0.0033 ft respectively. These residuals describe the frame conversion alone. Local survey uncertainty and source resolution are unavailable from this layer. The mapped 1933 and 1994 high-water marks and 2018 lidar mean high water line use different indicators. Avoid inferring erosion rates or legal boundaries.
- **Photography** is excluded from the comparison. The existing [MassGIS 2023 orthophotos](https://www.mass.gov/info-details/massgis-data-2023-aerial-imagery) supply contemporary terrain textures. No paired historical frame from [USGS EarthExplorer](https://earthexplorer.usgs.gov/) with verified local alignment, resolution, capture date and redistribution terms was established.
