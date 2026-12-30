# How the waves are estimated

The **Scenarios** screen gives a wave height and period for any wind and water level. Use it to compare scenarios. It is not a forecast.

There are two methods. **Formulas** is quick and works for any setting. **SWAN model** is slower to make and shows more of what the harbor does. **Compare** shows both.

## The formulas

| Step | Source |
| --- | --- |
| Height and period grow with wind, depth and open water | Young and Verhagen (1996), *Coastal Engineering* 29, 47-78 |
| The part of a wave that passes a stone breakwater | d'Angremond, van der Meer and de Jong (1996). The SWAN model uses the same formula |
| The part of a wave that passes the floating attenuator | Macagno (1954), for a box held in place |
| Open water beyond the harbor grid | U.S. Census Bureau TIGER/Line 2023 coastline, measured by [build_outer_fetch.py](../pipeline/build_outer_fetch.py) |

The code is in [waves.ts](../src/sim/waves.ts). [verify_waves.mjs](../scripts/verify_waves.mjs) checks the formulas against published values.
It also compares them with the Shore Protection Manual (1984), equations 3-39 and 3-40. The manual gives waves up to 40% higher.

## The SWAN model

[SWAN](https://gitlab.tudelft.nl/citg/wavemodels/swan) is the wave model of Delft University of Technology, version 41.51. It was run ahead of time, not in the browser.

1. The first run covers Cape Cod Bay. Each cell is 500 m wide. The depths come from NOAA's DEM mosaic.
2. The second run covers the harbor, with the waves of the first run at its edge. It uses the 70 ft grid of Digital Twin.
3. The runs cover 12 wind directions, 3 speeds (15, 30 and 60 kt) and 3 water levels (0, 9.3 and 14.45 ft MLW).
4. For other settings, Digital Twin mixes the nearest runs. Outside the range, it uses the last run.

SWAN turns and slows the waves as the bottom rises. It also spreads them behind Long Point, which the formulas do less.
The breakwaters and the attenuator use the same formulas as above.
[build_wave_tables.py](../pipeline/build_wave_tables.py) makes the files. [verify_wave_tables.mjs](../scripts/verify_wave_tables.mjs) checks them.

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
