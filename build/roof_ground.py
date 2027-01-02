"""Where the walk's ground is not the ground that a roof was measured from: python3 build/roof_ground.py <raw> data

A height that a laser survey gave is the roof less the ground as county.py had it. fine_ground.py and rail_bridges.py set the
ground to the streets after that, and a roof would go up or down with it. This adds "ground" to data/walk/heights.json: for each
such building the feet, in tenths, that its roof goes back (boxOf in meshes.mjs). The recorded height stays as it is. The City's
own heights are left alone, because the City does not say what ground they start from. So are measured roof levels, which are
heights above the sea. Run it after rail_bridges.py. It can be run again.
"""
import json, sys
from pathlib import Path
import numpy as np
import rasterio
from scipy import ndimage as ndi
from walk_ground import Ground

RAW, DATA = Path(sys.argv[1]), Path(sys.argv[2])
LEAST = 0.5  # feet: less than this is not worth a row
MOST = 8     # feet: where the two grounds are farther apart, the walk's is from before the building's site was dug or filled. A roof put back there
             # would stand a storey or two too high over the ground that is drawn, so it stays at its height over that.
kept = RAW / "ground-posts.npy"
if not kept.exists():
    sys.exit("Run build/county.py and build/fine_ground.py first: they keep the ground that the heights start from.")
ground, posts = Ground(DATA, walks=True), np.load(kept) / 10
at_posts = lambda v, x, y: ndi.map_coordinates(v, [(ground.north - y) / ground.step / 2, (x - ground.west) / ground.step / 2], order=1, mode="nearest")  # noqa: E731
with rasterio.open(RAW / "county" / "dem.tif") as ds:
    dem, tr = ndi.uniform_filter(ds.read(1).astype(float) * 3937 / 1200, 3), ds.transform
survey = lambda x, y: ndi.map_coordinates(dem, [(y + 3901000 - tr.f) / tr.e - 0.5, (x + 11486000 - tr.c) / tr.a - 0.5], order=1, mode="nearest")  # noqa: E731
px, py = np.meshgrid(ground.west + np.arange(posts.shape[1]) * ground.step * 2, ground.north - np.arange(posts.shape[0]) * ground.step * 2)
moved = posts - survey(px, py)
moved[np.abs(moved) < 0.06] = 0
path = DATA / "walk/heights.json"
doc = json.loads(path.read_text())
measured = {r[0] for r in doc["rows"] if "lidar" in doc["sources"][r[2]]} - {r[0] for r in json.loads((DATA / "walk/levels.json").read_text())["rows"]}
at = {}
for f in sorted((DATA / "walk/tiles").glob("*.json")):
    for t in json.loads(f.read_text()).values():
        for b in t["b"]:
            if b[0] in measured:
                at[b[0]] = np.mean([c for r in b[5] for c in np.reshape(r[0], (-1, 2))], 0) / 10  # as boxOf in meshes.mjs
rows = sorted(at)
x, y = np.array([at[r] for r in rows]).T
# roof_levels.py starts a city building from the posts, and county.py any other from the survey at its middle and what was moved (drawn).
last = json.loads((DATA / "walk/manifest.json").read_text())["city_rows"]["buildings"]
off = np.where(np.array(rows) <= last, at_posts(posts, x, y), survey(x, y) + at_posts(moved, x, y)) - ground(x, y)
for k in ("ground", "ground_unit"):
    doc.pop(k, None)
doc["ground"] = [[r, int(np.rint(o * 10))] for r, o in zip(rows, off) if LEAST <= abs(o) <= MOST]
doc["ground_unit"] = "building row, and how far the ground its height was measured from is over the walk's ground, in tenths of a foot"
path.write_text(json.dumps(doc, separators=(",", ":")))
print(len(rows), "measured roofs,", len(doc["ground"]), "put back by", LEAST, "ft or more,", int((abs(off) > 1).sum()), "by over 1 ft")
print("on ground older than the building, left at their height over the ground as drawn:", [(r, round(float(o), 1)) for r, o in zip(rows, off) if abs(o) > MOST])
