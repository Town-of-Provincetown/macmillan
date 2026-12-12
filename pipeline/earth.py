"""Fetch public NASA Blue Marble imagery for the globe and the approach to Cape Cod."""
import json
from math import asinh, radians, tan
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import urlopen

project = Path(__file__).resolve().parents[1]
root = project / "public/data/earth"
root.mkdir(exist_ok=True)

def download(url, name):
    with urlopen(url, timeout=30) as response:
        data = response.read()
    if not data.startswith(b"\xff\xd8"):
        raise ValueError(f"Unexpected NASA image for {name}")
    (root / name).write_bytes(data)

# Request the same Web Mercator projection as the globe's raster tiles.
for region in json.loads((project / "src/ui/approachImagery.json").read_text()):
    west, south, east, north = map(radians, region["bounds"])
    bbox = [west, asinh(tan(south)), east, asinh(tan(north))]
    params = urlencode(dict(SERVICE="WMS", REQUEST="GetMap", VERSION="1.3.0",
                            LAYERS="BlueMarble_ShadedRelief_Bathymetry", STYLES="",
                            CRS="EPSG:3857", FORMAT="image/jpeg", WIDTH=1024, HEIGHT=1024,
                            BBOX=",".join(str(round(v*6378137, 4)) for v in bbox)))
    download("https://gibs.earthdata.nasa.gov/wms/epsg3857/best/wms.cgi?" + params, region["id"] + ".jpg")

url = ("https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/"
       "BlueMarble_ShadedRelief_Bathymetry/default/GoogleMapsCompatible_Level8")
for level in range(3):
    for y in range(2**level):
        for x in range(2**level):
            download(f"{url}/{level}/{y}/{x}.jpeg", f"{level}-{x}-{y}.jpg")
