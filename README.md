# Digital Twin

A 3D model of MacMillan Pier, Provincetown Harbor and the town, for daily pier operations and harbor planning.
The tool was named MacMillan Pier. The repository and the `/macmillan/` address keep that name.

**[Open Digital Twin in WoodBlock](https://town-of-provincetown.github.io/woodblock/#/digital-twin)**

## What it does

- **Pier.** All 70 bents, the floats, the utilities and the 22 equipment records. Select an asset to see its facts and drawing references.
- **Ferry Barge.** Click it or zoom in to it for its containers, damage marks and flooding. See [Steel Ferry Barge](docs/ferry-barge.md).
- **Pier cutaway.** A section at any bent, with clearance and depth. See the [walkthrough](docs/pier-section.md).
- **Water level.** Any level from the slider, with pier clearance and gangway slope, or the current station readings.
- **Flooding.** Land that the sea reaches at each level, MC-FRM 2030, 2050 and 2070, rain with tide, FEMA zones, and four barrier projects with and without. See the [flood comparison](docs/flood-comparison.md).
- **Harbor.** Estimated wave height and period for any wind, two scenarios side by side, vessel draft and clearance, mooring fields, eelgrass and aids to navigation.
- **Planning.** Sight lines, building massing, sun shadows and the Foth Phase 1 proposal.

Water levels, waves and flood counts are model estimates. [Data sources and limits](_About.md) says what is surveyed and what is modeled.

## Addresses

The plain Pages address, `?asset=<id>`, `?focus=<id>` and the old `?map=2d`, `?mode=` and `?relay=` addresses open in WoodBlock.
Printed equipment stickers use `?asset=<id>` and continue to work. Shared `?view=` links open on the Pages address.

## Develop

Use Node.js 22 or later.

```bash
npm ci
npm run dev
npm run typecheck
npm run build
npm run preview       # serves dist/ on port 4173 for the browser checks
```

The menus, buttons and panels come from the [Design System](https://github.com/Town-of-Provincetown/design-system).
`index.html` loads its kit from `/design-system/`. Locally, Vite reads that address from the live site.
Set `DESIGN_SYSTEM_ORIGIN` to use another copy. `src/styles/main.css` only places the parts around the 3D view.

Checks without a browser:

```bash
for f in scripts/verify_*.mjs; do node --experimental-strip-types "$f"; done
for f in terrain buildings_roads flood marine infra; do python3 "scripts/verify_$f.py"; done
```

Checks in Chromium, with `npm run preview` running:

```bash
python3 scripts/verify_startup.py --executable "$CHROME"
python3 scripts/verify_public.py --executable "$CHROME"
CHROME_BIN="$CHROME" npm run verify:release
```

The 200 ms limit in block F of `verify:release` includes two drawn frames. A computer with no graphics card can exceed it.

## Where things are

| Path | What it holds |
| --- | --- |
| `src/main.ts` | Opens the pier first, then loads the town and the tools |
| `src/pier/` | The pier, floats and cutaway |
| `src/focus/`, `src/structure/` | The Ferry Barge and its controls ([docs](docs/ferry-barge.md)), and the structure format ([docs](docs/structures.md)) |
| `src/town/` | Terrain, buildings, landmarks, roads, coastal structures and the water surface |
| `src/sim/` | Flooding, waves and depth, sun shadows, sight lines and pier equipment |
| `src/env/` | Sun, weather and the station readings |
| `src/ui/` | Controls, search, inspector and measuring |
| `src/core/` | Coordinates, datums, the 3D scene and the Data Catalog version |
| `public/data/` | Prepared data files |
| `pipeline/` | Python scripts that made the data files |
| `gis/qgis/` | Styles for editing pier equipment in QGIS ([guide](gis/qgis/README.md)) |

Positions use Massachusetts State Plane feet (EPSG:2249). Heights use feet NAVD88 inside the code.

## Release

Digital Twin is Alpha. Only a person can approve a change of level. Open a pull request into `production` and require Alpha production checks.
The merge publishes the site. Append `revision.txt` to the address to check the release. See [recovery](ROLLBACK.md).
