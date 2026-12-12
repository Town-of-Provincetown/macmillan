# Meeting copy and fallback

Open **MacMillan Pier → Tools → Views → Offline meeting copy** from a production deployment over HTTPS or localhost. Check the version and uncompressed size, then choose **Prepare**. Wait for **Ready** before disconnecting. Reopen the same site path and Chrome profile, or a public view link. A browser clearing site data or evicting storage also removes the copy. Use **Refresh** after a deployment. **Remove** deletes this project’s copies and unregisters its worker.

The project-scoped worker only serves previously verified static files when a network fetch fails. It never writes fetched requests into the copy. The explicit installation downloads the Vite shell and a public GIS allowlist without credentials, validates SHA-256 and stages an independent cache. Switching the active pointer is the last installation step, so cancellation, a missing file, or a failed storage check leave the previous copy available. The stored sizes exclude browser overhead. The meeting copy includes the Ryder Street project, simulated storm, section schematic, summer and winter replay and historical shoreline. Other 3D adaptation grids, probability maps, private imports and live services are outside the pack.

Use **Open 2D map** or append `?map=2d` to enter the fallback deliberately. The same map opens if WebGL 2 fails or its context is lost. Search or tap a building, use arrow keys and +/− on the map, or choose **Ryder Street**, **+9.50 NAVD88** and **Ryder Dune** for the no-rain comparison. The shoreline is the approximate DEM zero contour, independent of the exposure screen. **Try 3D** resumes the existing renderer after context recovery. Starting without WebGL only reopens the site after a successful capability probe.

Run `python3 scripts/verify_meeting.py http://localhost:4173/` against `npm run preview` after building with Python Playwright and Chromium installed. The check opens a clean context, tests touch and search with WebGL disabled, saves the pack, exercises interrupted updates and low storage, reopens a shared view offline and checks stale-copy handling and removal. Run again under the Pages subpath on a static server.

## Cloud smoke check

The production build with meeting manifest `4fbb550bcda8` ran in a fresh headless Linux Chromium profile with WebGL disabled, served by Python HTTP server under `/macmillan/`. This run used a shared cloud CPU under concurrent build load. The numbers describe one software-only run and cannot establish Chromebook performance.

| Measurement | Result |
| --- | ---: |
| Saved pack | 126 files, 10,352,369 bytes |
| Browser storage estimate after preparation | 10,393,659 bytes |
| First visit plus preparation, Resource Timing transfer sizes excluding HTML navigation | 15,927,750 bytes |
| Offline shared link to populated 2D scorecard | 8,328 ms |

At 1280 × 720 the test used touch to select Ryder Street, set +9.50 ft NAVD88 with no rain, checked 352 → 255 buildings, searched for 176 Bradford by keyboard and retried 3D with WebGL unavailable. It prepared the copy, canceled an update, simulated a missing file and insufficient space, then closed the page. At 1366 × 768 it reopened the shared link offline and confirmed the selected building and counts. After reconnection, deleting the cached shell produced an incomplete-copy warning and removal cleared the pack.

This run predates final copy edits. Physical ChromeOS, the meeting display, WebGL context restoration, full 3D offline playback and switching deployments still require rehearsal.

![Offline Ryder Street comparison at 1366 × 768](bench/offline-ryder.png)

A follow-up build added the FEMA planning layer after review of the 3D request timeline. Its 127-file pack totaled 10,498,829 uncompressed bytes locally. Every file matched its SHA-256 digest and all data requests in the 3D startup trace were present. The browser storage and offline timing results above apply to the earlier pack.
