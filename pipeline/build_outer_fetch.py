"""Measure the open water beyond the edge of the harbor grid, for the wind waves.

For 32 places along each edge of the grid and every 5 degrees, this gives the
distance to the first shore. Source: U.S. Census Bureau TIGER/Line 2023
coastline (public domain), https://www2.census.gov/geo/tiger/TIGER2023/COASTLINE/

  python pipeline/build_outer_fetch.py tl_2023_us_coastline.shp

Needs pyproj, pyshp and shapely.
"""
import json, math, sys
from pathlib import Path

import numpy as np
import shapefile
from pyproj import Transformer
from shapely import STRtree
from shapely.geometry import LineString, Point, box

MARINE = Path(__file__).parents[1] / "public/data/marine"
FT_PER_NM = 6076.115
LIMIT_NM = 100  # Longer distances need a longer storm than this model assumes.
SAMPLES, STEP_DEG = 32, 5

manifest = json.loads((MARINE / "manifest.json").read_text())
hb, origin = manifest["harborBathy"], manifest["conventions"]["originStatePlaneFtUS"]
nx, nz, dx, dz, b = hb["nx"], hb["nz"], hb["dx"], hb["dz"], hb["bounds"]
bed = np.fromfile(MARINE / hb["file"], "<i2").reshape(nz, nx) * hb["scaleFt"] + hb["offsetFt"]

to_plane = Transformer.from_crs(4269, 2249, always_xy=True)
near = box(-73.5, 39.5, -67, 45)
lines = []
for shape in shapefile.Reader(sys.argv[1]).iterShapes():
    if not box(*shape.bbox).intersects(near):
        continue
    e, n = to_plane.transform(*np.array(shape.points).T)
    lines.append(LineString(np.column_stack([np.array(e) - origin["E0"], origin["N0"] - np.array(n)])))
tree = STRtree(lines)


def distance_nm(x, z, azimuth):
    a = math.radians(azimuth)
    far = LIMIT_NM * FT_PER_NM
    ray = LineString([(x, z), (x + far * math.sin(a), z - far * math.cos(a))])
    hits = [ray.intersection(lines[i]) for i in tree.query(ray, "intersects")]
    return min([Point(x, z).distance(h) for h in hits] + [far]) / FT_PER_NM


edges = {}
for name, count, cell in (
    ("north", nx, lambda i: (0, i)), ("south", nx, lambda i: (nz - 1, i)),
    ("west", nz, lambda i: (i, 0)), ("east", nz, lambda i: (i, nx - 1)),
):
    wet = [i for i in range(count) if bed[cell(i)] < 0]
    rows = []
    for s in range(SAMPLES):
        middle = (s + 0.5) * count / SAMPLES
        i = min(wet, key=lambda w: abs(w - middle), default=None)
        if i is None:
            rows.append([0] * (360 // STEP_DEG))
            continue
        r, c = cell(i)
        x, z = b["xMin"] + (c + 0.5) * dx, b["zMin"] + (r + 0.5) * dz
        rows.append([round(distance_nm(x, z, a), 1) for a in range(0, 360, STEP_DEG)])
    edges[name] = rows

(MARINE / "outer_fetch.json").write_text(json.dumps({
    "source": "U.S. Census Bureau TIGER/Line 2023 coastline",
    "unit": "nautical miles", "limit": LIMIT_NM, "stepDeg": STEP_DEG, "edges": edges,
}, separators=(",", ":")) + "\n")
south = edges["south"][16]
print("From the south edge, nautical miles:", {a: south[a // STEP_DEG] for a in range(90, 300, 15)})
