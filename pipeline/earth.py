"""Fetch the 21 public NASA Blue Marble base tiles for offline globe navigation."""
from pathlib import Path
from urllib.request import urlopen

root = Path(__file__).resolve().parents[1] / "public/data/earth"
root.mkdir(exist_ok=True)
url = ("https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/"
       "BlueMarble_ShadedRelief_Bathymetry/default/GoogleMapsCompatible_Level8")
for level in range(3):
    for y in range(2**level):
        for x in range(2**level):
            data = urlopen(f"{url}/{level}/{y}/{x}.jpeg", timeout=30).read()
            if not data.startswith(b"\xff\xd8"):
                raise ValueError(f"Unexpected NASA tile at {x}, {y}")
            (root / f"{level}-{x}-{y}.jpg").write_bytes(data)
