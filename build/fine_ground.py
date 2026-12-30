"""Ground heights every 25 ft inside the city: python3 build/fine_ground.py <raw> data

data/layers/terrain.json has a height every 50 ft for the whole walk. This writes data/layers/terrain-fine.json, the
posts between those, for the city and 300 ft round it. Each value is how far the ground is from the straight line
between the 50 ft posts beside it, in tenths of a foot, so most are near 0 and the file stays small. geo.mjs puts the
two together. The survey is the same: raw/dem.tif, USGS 3DEP (build/fetch_other.py). Run it after county.py.
"""
import json, sys
from pathlib import Path
import numpy as np
import rasterio, shapely
from scipy import ndimage as ndi
from shapely.geometry import LineString, Polygon

RAW, OUT = Path(sys.argv[1]), Path(sys.argv[2]) / "layers"
ORIGIN = (11486000, 3901000)
doc = json.loads((OUT / "terrain.json").read_text())
g = doc["grid"]
coarse = np.array(doc["values"], float)
if doc.get("differences"):
    coarse = coarse.cumsum(1)
half = g["step"] // 2

ring = max(json.load(open(RAW / "city" / "boundary.json"))[0]["geometry"]["rings"], key=len)
city = Polygon([(x - ORIGIN[0], y - ORIGIN[1]) for x, y in ring]).buffer(300)
w, s, e, n = city.bounds
c0, c1 = int((w - g["west"]) // g["step"]), int((e - g["west"]) // g["step"]) + 1
r0, r1 = int((g["north"] - n) // g["step"]), int((g["north"] - s) // g["step"]) + 1

with rasterio.open(RAW / "dem.tif") as ds:
    dem, t = ndi.uniform_filter(ds.read(1).astype(float) * 3937 / 1200, 3), ds.transform  # the same 30 ft mean as terrain.json
xs, ys = g["west"] + np.arange(c0 * 2, c1 * 2 + 1) * half, g["north"] - np.arange(r0 * 2, r1 * 2 + 1) * half
gx, gy = np.meshgrid(xs, ys)
real = ndi.map_coordinates(dem, [(gy + ORIGIN[1] - t.f) / t.e - 0.5, (gx + ORIGIN[0] - t.c) / t.a - 0.5], order=1, mode="nearest") * 10

# The 50 ft surface at every post, on the same triangles as geo.mjs: the middle of a cell lies on its south-west to north-east edge.
z = coarse[r0:r1 + 1, c0:c1 + 1]
flat = np.zeros_like(real)
flat[::2, ::2] = z
flat[::2, 1::2] = (z[:, :-1] + z[:, 1:]) / 2
flat[1::2, ::2] = (z[:-1] + z[1:]) / 2
flat[1::2, 1::2] = (z[1:, :-1] + z[:-1, 1:]) / 2
off = np.where(shapely.contains_xy(city, gx, gy), np.rint(real - flat), 0).astype(int)
# The walk has no bridge decks: a street on a bridge follows the ground, so a sharper cut under it would be a deeper dip.
# Within 120 ft of a mapped bridge the ground stays as it was.
bridges = []
for layer in ("osm/streets", "osm/paths", "city/bridges"):
    for f in json.loads((OUT.parent / f"{layer}.json").read_text())["features"]:
        if layer == "city/bridges" or f.get("tags", {}).get("bridge", "no") != "no":
            flat_list = lambda q: [q] if q and not isinstance(q[0], list) else [r for p in q for r in flat_list(p)]  # noqa: E731
            bridges += [LineString(np.reshape(r, (-1, 2)) / 10) for r in flat_list(f["g"]) if len(r) >= 4]
off[shapely.contains_xy(shapely.union_all([b.buffer(120) for b in bridges]), gx, gy)] = 0
print(len(bridges), "bridge outlines and lines")
off[::2, ::2] = 0  # those posts are in terrain.json
print("posts", int((off != 0).sum()), "largest", np.abs(off).max() / 10, "ft; mean", round(np.abs(off[off != 0]).mean() / 10, 2), "ft")
rows = [r[1::2] if k % 2 == 0 else r for k, r in enumerate(off.tolist())]  # a row on the 50 ft grid holds only the posts between
path = OUT / "terrain-fine.json"
path.write_text(json.dumps(dict(step=half, col=c0 * 2, row=r0 * 2, cols=len(xs), rows=len(ys), unit="tenths of a foot from the 50 ft surface; rows on the 50 ft grid hold only the posts between",
                                source=doc.get("source", "USGS 3D Elevation Program, public domain"), values=rows), separators=(",", ":")))
print(path.stat().st_size, "bytes")
