"""Ground heights every 25 ft inside the city: python3 build/fine_ground.py <raw> data

data/layers/terrain.json has a height every 50 ft for the whole walk. This writes data/layers/terrain-fine.json, the
posts between those, for the city and 300 ft round it. Each value is how far the ground is from the straight line
between the 50 ft posts beside it, in tenths of a foot, so most are near 0 and the file stays small. geo.mjs puts the
two together. The survey is the same: raw/dem.tif, USGS 3DEP (build/fetch_other.py). Run it after county.py.

A post on the City's pavement (raw/city/roads.json) takes only the survey's cells on the pavement too. With all of them, the
edge of a road beside a steep bank went up and down, post by post, like waves. That holds for the 50 ft posts as well, so
terrain.json changes at those.
"""
import json, sys
from pathlib import Path
import numpy as np
import rasterio, shapely
from rasterio import features
from scipy import ndimage as ndi
from shapely.geometry import LineString, Polygon
from shapely.ops import unary_union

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
    feet, t = ds.read(1).astype(float) * 3937 / 1200, ds.transform
dem = ndi.uniform_filter(feet, 3)  # the same 30 ft mean as terrain.json
paved = np.zeros(feet.shape, bool)
for f in json.load(open(RAW / "city" / "roads.json")):  # even-odd, so the ground inside a loop of road is not pavement
    for r in f["geometry"]["rings"]:
        paved ^= features.rasterize([(Polygon([q[:2] for q in r]), 1)], feet.shape, transform=t).astype(bool)
xs, ys = g["west"] + np.arange(c0 * 2, c1 * 2 + 1) * half, g["north"] - np.arange(r0 * 2, r1 * 2 + 1) * half
gx, gy = np.meshgrid(xs, ys)
real = ndi.map_coordinates(dem, [(gy + ORIGIN[1] - t.f) / t.e - 0.5, (gx + ORIGIN[0] - t.c) / t.a - 0.5], order=1, mode="nearest") * 10
# Not by a bridge: the survey has the ground below it, which is not what its pavement lies on. Not by the railway, which often runs in a
# cut beside a street (rail_bridges.py).
spans = [LineString(np.reshape(l, (-1, 2)) / 10).buffer(60) for f in json.loads((OUT.parent / "osm" / "streets.json").read_text())["features"]
         if f["tags"].get("bridge", "no") != "no" for l in (f["g"] if isinstance(f["g"][0], list) else [f["g"]])]
spans += [LineString(s["line"]).buffer(45) for s in json.loads((OUT / "service-shapes.json").read_text())["shapes"]]
at = [(gy + ORIGIN[1] - t.f) / t.e - 0.5, (gx + ORIGIN[0] - t.c) / t.a - 0.5]
share = ndi.map_coordinates(ndi.uniform_filter(paved.astype(float), 3), at, order=1)
mean = ndi.map_coordinates(ndi.uniform_filter(np.where(paved, feet, 0), 3), at, order=1) * 10 / np.maximum(share, 1e-9)
road = (share > 0.05) & shapely.contains_xy(city.difference(unary_union(spans)), gx, gy)  # the posts just beside the road too, or its edge would still climb the bank
real = np.where(road, mean, real)

# The 50 ft surface at every post, on the same triangles as geo.mjs: the middle of a cell lies on its south-west to north-east edge.
z = coarse[r0:r1 + 1, c0:c1 + 1]
z[road[::2, ::2]] = np.rint(real[::2, ::2][road[::2, ::2]])
flat = np.zeros_like(real)
flat[::2, ::2] = z
flat[::2, 1::2] = (z[:, :-1] + z[:, 1:]) / 2
flat[1::2, ::2] = (z[:-1] + z[1:]) / 2
flat[1::2, 1::2] = (z[1:, :-1] + z[:-1, 1:]) / 2
off = np.where(shapely.contains_xy(city, gx, gy), np.rint(real - flat), 0).astype(int)
off[::2, ::2] = 0  # those posts are in terrain.json
doc["values"] = (np.diff(coarse, axis=1, prepend=0) if doc.get("differences") else coarse).astype(int).tolist()
(OUT / "terrain.json").write_text(json.dumps(doc, separators=(",", ":")))
print("posts", int((off != 0).sum()), "largest", np.abs(off).max() / 10, "ft; mean", round(np.abs(off[off != 0]).mean() / 10, 2), "ft")
rows = [r[1::2] if k % 2 == 0 else r for k, r in enumerate(off.tolist())]  # a row on the 50 ft grid holds only the posts between
path = OUT / "terrain-fine.json"
path.write_text(json.dumps(dict(step=half, col=c0 * 2, row=r0 * 2, cols=len(xs), rows=len(ys), unit="tenths of a foot from the 50 ft surface; rows on the 50 ft grid hold only the posts between",
                                source=doc.get("source", "USGS 3D Elevation Program, public domain"), values=rows), separators=(",", ":")))
print(path.stat().st_size, "bytes")
