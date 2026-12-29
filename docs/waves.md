# How the waves are estimated

The **Scenarios** screen gives a wave height and period for any wind and water level. Use it to compare scenarios. It is not a forecast.

## Method

| Step | Source |
| --- | --- |
| Height and period grow with wind, depth and open water | Young and Verhagen (1996), *Coastal Engineering* 29, 47-78 |
| The part of a wave that passes a stone breakwater | d'Angremond, van der Meer and de Jong (1996). The SWAN model uses the same formula |
| The part of a wave that passes the floating attenuator | Macagno (1954), for a box held in place |
| Open water beyond the harbor grid | U.S. Census Bureau TIGER/Line 2023 coastline, measured by [build_outer_fetch.py](../pipeline/build_outer_fetch.py) |

The code is in [waves.ts](../src/sim/waves.ts). [verify_waves.mjs](../scripts/verify_waves.mjs) checks the formulas against published values.
It also compares them with the Shore Protection Manual (1984), equations 3-39 and 3-40. The manual gives waves up to 40% higher.

## Inputs

- The harbor breakwater, West End breakwater and Long Point dike have crest heights from the 2021 lidar.
- The Corps of Engineers gives a 10 ft crest for the harbor breakwater. The other two use the same width. This is an assumption.
- The side slope of all three is 1 up for 1.5 across. This is an assumption.
- The attenuator is 13.5 ft wide, with 3.8 ft below the water. This comes from the 2018 design drawings, sheet 8.
- Each cell of the grid is 70 ft wide.

## Limits

- Ocean swell is not included.
- Waves do not bend around the end of a breakwater. The real waves close behind it can be higher.
- Waves do not bounce off walls, and currents have no effect.
- The pier piles do not stop any of the wave.
- The wind blows steadily until the waves stop growing.
- No wave measurements in the harbor have checked the results.
