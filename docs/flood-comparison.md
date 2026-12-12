# Flood comparison and simulated storm

In Simulate, set rain to zero, choose Connected, set +9.50 ft NAVD88 and switch between Baseline and Ryder. The proposal is a hypothetical dune and floodgate at Ryder Street and Lopes Square. The camera stays fixed. Select a building by search or by clicking its footprint. On parcels with several structures, the structure selector shows each building ID separately.

## Assessed value of affected parcels

The building sidecar carries the MassGIS `locId` from the five building files. Condominium assessments are already aggregated upstream. Each scenario counts a parcel once when any assessed building on that parcel is flagged. A zero assessment counts as a match. Structures without an assessment or key count toward exposure only. Conflicting values fail generation. If encountered at runtime, a conflicting key is excluded and its exposed buildings are counted as unmatched. Legacy JSON fields named `savedValUsd` hold the difference between assessed totals. They do not estimate damages or savings.

On the f4dd461 data at +9.50 ft NAVD88 without rain, summing per building yielded $1,903,219,660 and $1,565,174,760 respectively. Grouping by parcel gives the following benchmark.

| Connected surge | Flagged structures | Assessed value of affected parcels |
| --- | ---: | ---: |
| Baseline | 352 | $878,131,780 |
| Ryder | 255 | $618,294,780 |

The baseline includes 343 matched structures on 247 parcels and nine unmatched structures. Two- and three-project selections approximate the maximum of individual reach thresholds. Single projects and the all-four configuration use dedicated runs. MC-FRM probabilities exclude barrier effects. If a grid cannot be loaded, the controls return to the connected baseline and allow a retry. The prepared offline pack includes Ryder.

The illustrative trace searches four adjacent neighbors per cell in the active reach and terrain grids. Each visited cell must be wet at the structure's threshold within grid rounding, and at the current water level. The trace ends at a cell connected to the sea at −3 ft NAVD88. It is omitted where that connection cannot be demonstrated in one grid, in approximated project combinations, for rain alone and for MC-FRM. Cells measure 31.25 ft in the core and 62.5 ft outside it. The building center and modeled grade give a screening threshold. The model cannot determine arrival time, surveyed floor height or safe routes.

## Source review and exercise

On December 12, 2026 the [NWS PVHM3 metadata](https://api.water.noaa.gov/nwps/v1/gauges/PVHM3) identified Provincetown Harbor, 42.0497° N, 70.1822° W, feet MLLW. The historic crest list includes January 4, 2018. The [recent stage series](https://api.water.noaa.gov/nwps/v1/gauges/PVHM3/stageflow) did not cover that event. [NOAA CO-OPS 8446121](https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?begin_date=20180104&end_date=20180105&station=8446121&product=water_level&datum=MLLW&time_zone=gmt&units=english&format=json) returned no water levels for those dates. Its NAVD query returned an unsupported datum error. No continuous quality-checked storm series, independently verified station offset, gap review or redistribution approval was established. No observations are redistributed.

The [exercise module](../src/sim/stormExercise.ts) generates 61 synthetic NAVD88 samples at six-minute intervals beginning 2026-01-15 14:00 UTC. The tide follows 4 + 9.5 × sin²(πi/60) ft, rounded to hundredths. Samples 0, 30 and 60 yield 4, 13.50 and 4 ft. The date provides an Eastern clock reference only. Weather and rain remain user settings. A missing sample stops playback. Copy view stores the sample timestamp and restores it paused.

Run `node scripts/verify_exposure.mjs` with Node 22.18+ for the three-datum benchmarks, parcel, ponding, MC-FRM, path, gap, daylight-saving and repeated-seek checks. Run `python scripts/verify_flood.py` for the independent five-file join and `python scripts/verify_buildings_roads.py` for source checks. These checks do not measure target-device rendering or interaction latency.
