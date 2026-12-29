# Show the waterfront in a meeting

1. Open [Digital Twin](https://town-of-provincetown.github.io/woodblock/#/digital-twin). Wait until the loading notice closes.
2. Choose **Full screen**. A large touch display shows bigger buttons by itself.
3. Search for `Ryder Street`. Open **Scenarios**, choose **This level** and set the rain to zero.
4. Set the datum to **NAVD88** and the water to **+9.50 ft**.
5. Switch between **Baseline** and **Ryder**. The camera does not move.

| Water in ft NAVD88 | Flooded buildings now | With the Ryder project |
| ---: | ---: | ---: |
| 9.50 | 352 | 255 |
| 13.50 | 1,051 | 859 |
| 14.00 | 1,080 | 1,080 |

The counts cover the whole town. They come from a model that uses the ground height at the center of each building.
They do not predict damage or savings. See the [flood comparison](flood-comparison.md) for the method and its limits.

To share the scenario, copy the address of the page. The address holds the water level, rain, wind, projection and projects.
It does not hold the camera position.

## If something does not load

- If a layer fails, choose **Retry** beside its name. You can move around the pier while it loads.
- If the 3D view stops, choose **Reload**.
- If the connection is lost, the station readings stop and a notice shows. The model continues to work.
- The tool needs a connection to open. There is no offline copy.
