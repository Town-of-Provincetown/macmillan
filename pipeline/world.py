"""Build offline Web Mercator silhouettes with Shapely 2. Coordinates in degrees."""
import json
import math
from pathlib import Path
from urllib.request import urlopen

from shapely.geometry import shape, box

# Natural Earth, public domain. Keep the finer coast only around Cape Cod.
url = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_land.geojson"


def mercator(lat):
    return math.degrees(math.asinh(math.tan(math.radians(max(-85, min(85, lat))))))


def coast(land, bounds, tolerance, digits):
    paths = []
    for poly in land:
        if not poly.intersects(bounds):
            continue
        section = poly.simplify(tolerance, preserve_topology=False).intersection(bounds)
        for part in getattr(section, "geoms", [section]):
            if part.geom_type != "Polygon" or part.area < tolerance**2:
                continue
            for ring in [part.exterior, *part.interiors]:
                points = (f"{x:.{digits}f},{-mercator(y):.{digits}f}" for x, y in ring.coords[:-1])
                paths.append("M" + " ".join(points) + "Z")
    return "".join(paths)


if __name__ == "__main__":
    data = json.load(urlopen(url))
    land = []
    for feature in data["features"]:
        geom = shape(feature["geometry"])
        land.extend(getattr(geom, "geoms", [geom]))
    levels = [
        coast(land, box(-180, -90, 180, 90), .25, 2),
        coast(land, box(-110, 10, -30, 70), .035, 3),
        coast(land, box(-74, 39, -66, 46), .002, 4),
    ]
    (Path(__file__).resolve().parents[1] / "src/ui/coast.json").write_text(json.dumps(levels) + "\n")
