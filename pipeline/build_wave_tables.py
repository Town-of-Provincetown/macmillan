#!/usr/bin/env python3
"""Runs SWAN for Cape Cod Bay, then for the harbor, for a set of winds and water levels.

SWAN is the wave model of Delft University of Technology, version 41.51 (GPL v3):
https://gitlab.tudelft.nl/citg/wavemodels/swan
Outer depths are NOAA's DEM mosaic. Harbor depths are the grid that Digital Twin shows.
Needs numpy, scipy, rasterio, pyproj and a built swan.exe.

  build_wave_tables.py SWAN_EXE WORK_DIR --level 4.35 --from 180 --knots 30   one case
  build_wave_tables.py SWAN_EXE WORK_DIR --all                                every case, then the files
"""
import argparse, gzip, json, math, os, re, subprocess, urllib.parse, urllib.request
from pathlib import Path

import numpy as np
from scipy.ndimage import binary_dilation, map_coordinates
from scipy.interpolate import griddata

DATA = Path(__file__).resolve().parents[1] / "public/data"
FT = 0.3048
KNOT = 0.514444
N, CELL_FT, X0_FT, Z0_FT = 256, 70.3125, -10000.0, -4000.0
CELL = CELL_FT * FT
OX, OY, OSTEP = (-42000.0, 17000.0), (-38000.0, 8000.0), 500.0
DEM = "https://gis.ngdc.noaa.gov/arcgis/rest/services/DEM_mosaics/DEM_all/ImageServer/exportImage?"
AZ, S0 = math.radians(129.2025), 291.05
LEVELS_FT = [-4.95, 4.35, 9.5]  # NAVD88: mean low water, mean high water and a storm
WINDS = list(range(0, 360, 30))
KNOTS = [15, 30, 60]
FREQS = np.geomspace(0.06, 1.6, 33)


def pier(xp, zp):
    d = zp - S0
    return -xp * math.cos(AZ) + d * math.sin(AZ), -xp * math.sin(AZ) - d * math.cos(AZ)


def outer_bed(work):
    """Meters NAVD88, rows from south to north. Local meters: x east, y north."""
    path = work / "outer.npy"
    if path.exists():
        return np.load(path)
    import rasterio
    from pyproj import Transformer
    q = dict(bbox="-70.80,41.68,-69.90,42.16", bboxSR=4326, imageSR=4326, size="1800,1290", format="tiff",
             pixelType="F32", interpolation="RSP_BilinearInterpolation", f="image")
    urllib.request.urlretrieve(DEM + urllib.parse.urlencode(q), work / "outer.tif")
    with rasterio.open(work / "outer.tif") as src:
        dem, inverse = src.read(1), ~src.transform
    x, y = np.meshgrid(np.arange(OX[0], OX[1] + 1, OSTEP), np.arange(OY[0], OY[1] + 1, OSTEP))
    us = 1200 / 3937
    lon, lat = Transformer.from_crs(2249, 4326, always_xy=True).transform(1013485.78 + x / us, 2846356.57 + y / us)
    c, r = inverse * (lon, lat)
    bed = map_coordinates(dem, [r - 0.5, c - 0.5], order=1, mode="nearest")
    np.save(path, bed)
    return bed


def center_line(p):
    """The middle of a long thin outline."""
    p = np.array(p, float)
    if np.hypot(*(p[0] - p[-1])) > 1:
        return p.tolist()
    p = p[:-1]
    a, b = max(((i, j) for i in range(len(p)) for j in range(i)), key=lambda q: np.hypot(*(p[q[0]] - p[q[1]])))
    ring = np.roll(p, -b, axis=0)
    sides = [ring[:a - b + 1], np.vstack([ring[a - b:], ring[:1]])[::-1]]
    even = []
    for q in sides:
        d = np.r_[0, np.cumsum(np.hypot(*np.diff(q, axis=0).T))]
        even.append(np.stack([np.interp(np.linspace(0, d[-1], 25), d, q[:, k]) for k in (0, 1)], 1))
    return ((even[0] + even[1]) / 2).tolist()


def barriers():
    """Center lines in town feet, with what stops the wave."""
    found = []
    for s in json.loads((DATA / "terrain/coastal_structures.json").read_text())["structures"]:
        if s["category"] not in ("breakwater", "dike"):
            continue
        p = s["coordinatesTownXZ"]
        if s["id"] == "harbor_breakwater":
            p = [[(p[a][k] + p[b][k]) / 2 for k in (0, 1)] for a, b in ((0, 1), (2, 5), (3, 4))]
        else:
            p = center_line(p)
        found.append(("stone", s["elevationsNavd88Ft"]["median"] * FT, p))
    cp = json.loads((DATA / "pier/macmillan_pier.json").read_text())["controlPoints"]
    found.append(("float", 0, [pier(*cp[k]) for k in "CDE"]))
    return found


def harbor_bed(lines):
    """Meters NAVD88, rows from south to north. The stone is taken out: SWAN gets it as a barrier."""
    bed = np.frombuffer((DATA / "marine/harbor_bathy.bin").read_bytes(), "<i2").reshape(N, N) * 0.02 * FT
    stone = np.zeros((N, N), bool)
    for kind, _, pts in lines:
        if kind != "stone":
            continue
        for (xa, za), (xb, zb) in zip(pts, pts[1:]):
            for t in np.linspace(0, 1, 400):
                c, r = int((xa + (xb - xa) * t - X0_FT) / CELL_FT), int((za + (zb - za) * t - Z0_FT) / CELL_FT)
                if 0 <= r < N and 0 <= c < N:
                    stone[r, c] = True
    ring = binary_dilation(stone, iterations=2) & (bed < 1.5) | stone
    rows, cols = np.nonzero(~ring & binary_dilation(ring, iterations=3))
    out = bed.copy()
    out[ring] = griddata((rows, cols), bed[rows, cols], np.argwhere(ring), "nearest")
    # Waves off the bay side of Long Point do not reach the harbor. Leave them out to save time.
    for c in range(int((2000 - X0_FT) / CELL_FT)):
        land = np.nonzero(out[:, c] > 1.5)[0]
        if len(land):
            out[land[-1]:, c] = 20
    return out[::-1]


def float_transmission(depth, width=13.5 * FT, draft=3.8 * FT):
    """Macagno (1954), for each frequency."""
    out = []
    for f in FREQS:
        w2 = (2 * math.pi * f) ** 2 / 9.81
        k = w2 / math.sqrt(math.tanh(min(w2 * depth, 50)))
        for _ in range(30):
            k -= (k * math.tanh(k * depth) - w2) / (math.tanh(k * depth) + k * depth / math.cosh(min(k * depth, 50)) ** 2)
        kd = min(k * depth, 300)
        part = k * width * math.sinh(kd) / (2 * math.cosh(max(0, kd - k * draft)))
        out.append(1 / math.sqrt(1 + part * part))
    return out


def places():
    nav = json.loads((DATA / "marine/navigation.json").read_text())
    found = [("Off the T-Head", [pier(x, 1390) for x in (0, 175, 350)]),
             ("Ferry Barge", [pier(-110, z) for z in (1210, 1297)]),
             ("Marina floats", [pier(*p) for p in ((280, 640), (280, 830), (400, 720), (400, 1000))]),
             ("West side floats", [pier(-70, z) for z in (500, 750, 1000)])]
    for f in nav["mooringFields"]:
        found.append((re.sub(" (Mooring|Harbor) Basin$", " moorings", f["name"]), [(m["x"], m["z"]) for m in nav["moorings"] if m["fieldId"] == f["id"]]))
    return found


def swan(exe, folder, text, threads):
    (folder / "INPUT").write_text(text)
    for old in ("Errfile", "norm_end"):
        (folder / old).unlink(missing_ok=True)
    run = subprocess.run([str(Path(exe).resolve())], cwd=folder, capture_output=True, text=True,
                         env={**os.environ, "OMP_NUM_THREADS": str(threads)})
    errors = (folder / "Errfile").read_text() if (folder / "Errfile").exists() else ""
    if run.returncode or not (folder / "norm_end").exists() or "rror" in errors:
        raise RuntimeError(f"SWAN failed in {folder}: {run.stdout[-600:]} {run.stderr[-600:]} {errors[-600:]}")
    return run.stdout


HX, HY = X0_FT * FT + CELL / 2, -(Z0_FT * FT + (N - 0.5) * CELL)
SIZE = (N - 1) * CELL
PHYSICS = """WIND {speed:.3f} {wind:.1f}
GEN3 WESTH
BREAKING
FRICTION JONSWAP
TRIAD
NUM STOPC 0.005 0.01 0.005 98 STAT 40
"""


def head(level_ft):
    return f"""PROJECT 'harbor' '1'
SET LEVEL={level_ft * FT:.3f} DEPMIN=0.05 NAUTICAL
MODE STATIONARY TWOD
COORD CART
"""


def frequencies():
    return f"{FREQS[0]:.4f} {FREQS[-1]:.4f} {len(FREQS) - 1}"


def run_bay(exe, work, from_deg, knots, threads):
    """Cape Cod Bay at mean high water. A few feet of tide do not matter in water this deep."""
    folder = work / f"bay-w{round(from_deg)}x{round(knots)}"
    nest = folder / "nest.spc"
    if nest.exists() and (folder / "done").exists():
        return nest
    folder.mkdir(parents=True, exist_ok=True)
    np.savetxt(folder / "outer.bot", -outer_bed(work), fmt="%.2f")
    nx, ny = int((OX[1] - OX[0]) / OSTEP), int((OY[1] - OY[0]) / OSTEP)
    swan(exe, folder, head(4.35) + f"""CGRID REG {OX[0]} {OY[0]} 0 {OX[1] - OX[0]} {OY[1] - OY[0]} {nx} {ny} CIRCLE 36 {frequencies()}
INPGRID BOTTOM REG {OX[0]} {OY[0]} 0 {nx} {ny} {OSTEP} {OSTEP}
READINP BOTTOM 1 'outer.bot' 3 0 FREE
""" + PHYSICS.format(speed=knots * KNOT, wind=from_deg) + f"""NGRID 'nest' {HX:.2f} {HY:.2f} 0 {SIZE:.2f} {SIZE:.2f} 24 24
NESTOUT 'nest' 'nest.spc'
COMPUTE
STOP
""", threads)
    (folder / "done").touch()
    return nest


def run_case(exe, work, level_ft, from_deg, knots, threads=4):
    """Returns wave height (m) and peak period on the harbor grid, rows from south to north."""
    folder = work / f"l{round(level_ft * 100)}w{round(from_deg)}x{round(knots)}"
    done = folder / "result.npy"
    if done.exists():
        return np.load(done)
    folder.mkdir(parents=True, exist_ok=True)
    nest = run_bay(exe, work, from_deg, knots, threads)
    (folder / "nest.spc").write_bytes(nest.read_bytes())
    lines = barriers()
    np.savetxt(folder / "harbor.bot", -harbor_bed(lines), fmt="%.3f")
    text = head(level_ft) + f"""CGRID REG {HX:.2f} {HY:.2f} 0 {SIZE:.2f} {SIZE:.2f} {N - 1} {N - 1} CIRCLE 60 {frequencies()}
INPGRID BOTTOM REG {HX:.2f} {HY:.2f} 0 {N - 1} {N - 1} {CELL:.5f} {CELL:.5f}
READINP BOTTOM 1 'harbor.bot' 3 0 FREE
BOUND NEST 'nest.spc' CLOSED
""" + PHYSICS.format(speed=knots * KNOT, wind=from_deg)
    for kind, crest, pts in lines:
        line = " &\n ".join(f"{x * FT:.2f} {-z * FT:.2f}" for x, z in pts)
        if kind == "stone":
            text += f"OBSTACLE DAM DANGREMOND {crest:.3f} {math.degrees(math.atan(1 / 1.5)):.1f} {10 * FT:.3f} LINE {line}\n"
        else:
            coefficients = " &\n ".join(f"{t:.4f}" for t in float_transmission(level_ft * FT + 3.0))
            text += f"OBSTACLE TRANS1D {coefficients} LINE {line}\n"
    swan(exe, folder, text + """BLOCK 'COMPGRID' NOHEAD 'out.txt' LAY 3 HSIGN TPS
COMPUTE
STOP
""", threads)
    out = np.array((folder / "out.txt").read_text().split(), float).reshape(2, N, N)
    out[out < 0] = 0
    np.save(done, out)
    return out


def at_places(height, period):
    found = {}
    for name, points in places():
        cells = [(N - 1 - int((z - Z0_FT) / CELL_FT), int((x - X0_FT) / CELL_FT)) for x, z in points]
        r, c = max(cells, key=lambda rc: height[rc])
        found[name] = (height[r, c] / FT, period[r, c])
    return found


def write_files(work, factor=2):
    """swan.json and swan.bin.gz, rows from north to south. src/sim/waveTables.ts reads them."""
    n = N // factor
    top, longest = 25.0, 12.0
    rows, raw = {name: [] for name, _ in places()}, bytearray()
    for level in LEVELS_FT:
        for knots in KNOTS:
            for wind in WINDS:
                height, period = np.load(work / f"l{round(level * 100)}w{wind}x{knots}" / "result.npy")
                for name, (h, t) in at_places(height, period).items():
                    rows[name].append([round(float(h), 3), round(float(t), 2)])
                blocks = [a[::-1].reshape(n, factor, n, factor) for a in (height / FT, period)]
                wet = blocks[0] > 0
                count = np.maximum(wet.sum((1, 3)), 1)
                h, t = ((a * wet).sum((1, 3)) / count for a in blocks)
                # A few cells at the waterline give a peak at the edge of the spectrum. No wind here makes waves that long.
                assert h.max() < top and (t[h > 0.5] > longest).mean() < 0.01, (level, knots, wind, h.max(), t.max())
                t = np.minimum(t, longest)
                raw += np.where(h > 0, np.clip(np.round(np.sqrt(h / top) * 255), 1, 255), 0).astype(np.uint8).tobytes()
                raw += np.round(t / longest * 255).astype(np.uint8).tobytes()
    info = dict(model="SWAN 41.51", levelsFt=LEVELS_FT, windsDeg=WINDS, knots=KNOTS, nx=n, nz=n,
                heightMaxFt=top, periodMaxSec=longest, places=rows)
    (DATA / "marine/swan.json").write_text(json.dumps(info, separators=(",", ":")) + "\n")
    (DATA / "marine/swan.bin.gz").write_bytes(gzip.compress(bytes(raw), 9, mtime=0))
    print("swan.bin.gz", (DATA / "marine/swan.bin.gz").stat().st_size)


if __name__ == "__main__":
    a = argparse.ArgumentParser()
    a.add_argument("exe")
    a.add_argument("work", type=Path)
    a.add_argument("--all", action="store_true")
    a.add_argument("--level", type=float, default=4.35)
    a.add_argument("--from", dest="wind", type=float, default=180)
    a.add_argument("--knots", type=float, default=30)
    o = a.parse_args()
    o.work.mkdir(parents=True, exist_ok=True)
    if o.all:
        for level in (4.35, 9.5, -4.95):
            for knots in (30, 60, 15):
                for wind in (180, 150, 120, 210, 90, 60, 240, 30, 0, 270, 300, 330):
                    run_case(o.exe, o.work, level, wind, knots)
                    print(level, knots, wind, flush=True)
        write_files(o.work)
        raise SystemExit
    for name, (h, t) in at_places(*run_case(o.exe, o.work, o.level, o.wind, o.knots)).items():
        print(f"{name:32} {h:.1f} ft {t:.1f} s")
