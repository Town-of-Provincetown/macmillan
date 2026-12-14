# MacMillan Pier rendering comparison · #28

[Before](before/views.json) uses [bc72865](https://github.com/Town-of-Provincetown/macmillan/commit/bc72865). [After](after/views.json) uses that revision with the #28 changes in this commit. Both production builds ran in headless Chrome 158.0.8127.108 on Apple M4 Max Metal at 1366 × 768, DPR 1, Balanced graphics and progressive detail.

Each row compares median Three.js draw calls and triangles per frame, plus the 95th percentile frame interval in milliseconds. After 60 warm-up frames the camera orbited ±0.10 radians over 120 frames. Both runs used the same poses. Screenshots were taken after sampling with the camera back at the preset.

| View | Calls | Reduction | Triangles | p95 (ms) |
| --- | ---: | ---: | ---: | ---: |
| Overview | 654 → 316 | 51.7% | 1,205,448 → 1,204,838 | 17.2 → 17.3 |
| T-Head | 644 → 306 | 52.5% | 1,209,483 → 1,209,463 | 17.3 → 17.0 |
| East Marina | 474 → 208 | 56.1% | 1,230,930 → 1,229,678 | 17.2 → 17.0 |
| Waterfront | 462 → 351 | 24.0% | 1,582,002 → 1,569,656 | 17.6 → 17.2 |
| Whole Town | 517 → 406 | 21.5% | 1,551,166 → 1,539,200 | 17.5 → 17.0 |

The largest savings came from fewer draw calls. Frame intervals stayed near one 60 Hz refresh. The counts describe the main render pass. Shadow rendering was checked separately. Neither run reset WebGL. These short desktop runs leave the physical ChromeOS and Board checks in #26 and #40 pending.

## Matched views

| View | Before | After |
| --- | --- | --- |
| Overview | ![Overview before](before/overview.jpg) | ![Overview after](after/overview.jpg) |
| T-Head | ![T-Head before](before/thead.jpg) | ![T-Head after](after/thead.jpg) |
| East Marina | ![East Marina before](before/marina.jpg) | ![East Marina after](after/marina.jpg) |
| Waterfront | ![Waterfront before](before/waterfront.jpg) | ![Waterfront after](after/waterfront.jpg) |
| Whole Town | ![Whole Town before](before/townOverview.jpg) | ![Whole Town after](after/townOverview.jpg) |

Visual review found no new gaps or changed shadow placement. The clipped label at the left of East Marina and crowded labels in distant views occur in both builds.

## Reproduce

Build and serve each revision with the [performance setup](../../performance.md). Use the same candidate benchmark script for both servers and different output directories.

```sh
npm run benchmark:views -- --url http://127.0.0.1:4173/ --build "$(git rev-parse HEAD)" --out /tmp/pier-views --executable "$CHROME"
npm run verify:detail
node --experimental-strip-types scripts/verify_lod.mjs --browser --url=http://127.0.0.1:4173/
```

The browser test exercises both detail modes. It checks T-Head identity and inspection over 15 distances, reversals inside the switching bands, condition color and shadow draws, a five-foot tide change, picking and export parity. The downloaded pier GLBs retain EPSG:2249, the State Plane origin, US survey feet and NAVD88.
