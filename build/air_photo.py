"""The City's 2018 air photo for the city map: python3 build/air_photo.py <raw> data

Downloads the City's map pictures inside the city line (about 3,000, a few minutes), turns them to the walk's grid, cuts
them at the city line and writes data/maplayers/photo-2018/ in the form of the map of 1907 (build/old_map.py): square
WebP pictures in five sizes, and index.json. The City's catalogue gives "2018_COLOR_3IN_IMAGE_SERVICE" as CC BY 4.0. That
service answers "Service not found", so the pictures come from the City's cached copy of the same photo.
Run build/map_layers.py after it. A picture that is already in <raw>/photo2018 is kept.
"""
import json, sys, time, urllib.error, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import numpy as np
import pyproj, rasterio.features, shapely
from PIL import Image
from rasterio.transform import from_origin
from rasterio.warp import Resampling, reproject
from shapely.geometry import Polygon, box

RAW, OUT = Path(sys.argv[1]), Path(sys.argv[2]) / "maplayers/photo-2018"
URL = "https://gisweb.charlottesville.org/arcgis/rest/services/aerials_2018_world_mercator_expanded/MapServer/tile/6/{}/{}"
ORIGIN, WORLD, RES, PX = (11486000, 3901000), 20037508.342787, 0.5971642832953534, 256  # level 6: about 1.5 ft on the ground
SIDE, SIZES = 512, (2, 4, 8, 16, 32)

ring = max(json.load(open(RAW / "city" / "boundary.json"))[0]["geometry"]["rings"], key=len)
city = Polygon(ring)
merc = Polygon(np.column_stack(pyproj.Transformer.from_crs(2284, 3857, always_xy=True).transform(*np.array(ring)[:, :2].T)))
wide = PX * RES
c0, r0 = int((merc.bounds[0] + WORLD) // wide), int((WORLD - merc.bounds[3]) // wide)
c1, r1 = int((merc.bounds[2] + WORLD) // wide), int((WORLD - merc.bounds[1]) // wide)
want = [(r, c) for r in range(r0, r1 + 1) for c in range(c0, c1 + 1) if merc.intersects(box(c * wide - WORLD, WORLD - (r + 1) * wide, (c + 1) * wide - WORLD, WORLD - r * wide))]
(RAW / "photo2018").mkdir(parents=True, exist_ok=True)


def fetch(at):
    path = RAW / "photo2018" / "{}-{}.jpg".format(*at)
    for k in range(5):
        if path.exists():
            return path
        try:
            data = urllib.request.urlopen(urllib.request.Request(URL.format(*at), headers={"User-Agent": "open-city-walk-build/1.0"}), timeout=60).read()
            if data[:2] != b"\xff\xd8":
                raise OSError("not a picture")
            path.write_bytes(data)
            return path
        except OSError as e:
            err = e
            time.sleep(3 * (k + 1))
    raise RuntimeError(f"picture {at}: {err}")


print(len(want), "pictures from the City", flush=True)
photo = np.zeros((3, (r1 - r0 + 1) * PX, (c1 - c0 + 1) * PX), "u1")
with ThreadPoolExecutor(6) as pool:
    for (r, c), path in zip(want, pool.map(fetch, want)):
        photo[:, (r - r0) * PX:(r - r0 + 1) * PX, (c - c0) * PX:(c - c0 + 1) * PX] = np.asarray(Image.open(path).convert("RGB")).transpose(2, 0, 1)

fine, (w, s, e, n) = SIZES[0], city.bounds
west, north = ORIGIN[0] + (w - ORIGIN[0]) // fine * fine, ORIGIN[1] + (n - ORIGIN[1]) // fine * fine + fine
shape = (int((north - s) / fine) + 1, int((e - west) / fine) + 1)
to, out = from_origin(west, north, fine, fine), np.zeros((4, *shape), "u1")
for band in range(3):
    reproject(photo[band], out[band], src_transform=from_origin(c0 * wide - WORLD, WORLD - r0 * wide, RES, RES), src_crs="EPSG:3857", dst_transform=to, dst_crs="EPSG:2284", resampling=Resampling.cubic, num_threads=6)
out[3] = rasterio.features.rasterize([city], shape, transform=to, default_value=255)
whole = Image.fromarray(out.transpose(1, 2, 0))

OUT.mkdir(parents=True, exist_ok=True)
for f in OUT.glob("*.webp"):
    f.unlink()
levels, jobs = [], []
for k, feet in enumerate(SIZES):
    level = whole if not k else whole.resize((int(whole.width * fine / feet), int(whole.height * fine / feet)), Image.LANCZOS, reducing_gap=3)
    names = []
    for row in range(-(-level.height // SIDE)):
        for col in range(-(-level.width // SIDE)):
            tile = level.crop((col * SIDE, row * SIDE, (col + 1) * SIDE, (row + 1) * SIDE))
            if tile.getchannel("A").getextrema()[1]:
                names.append(f"{col}-{row}")
                jobs.append((tile, OUT / f"{k}-{col}-{row}.webp"))
    levels.append(dict(feet=feet, tiles=names))
with ThreadPoolExecutor(8) as pool:
    list(pool.map(lambda j: j[0].save(j[1], quality=48, alpha_quality=50, method=5), jobs))
(OUT / "index.json").write_text(json.dumps(dict(
    schema=1, source="City of Charlottesville, 2018 color air photo (CC BY 4.0)",
    grid="feet from the origin. The picture n-col-row.webp of levels[n] starts at west + col * side * feet, north - row * side * feet",
    west=west - ORIGIN[0], north=north - ORIGIN[1], side=SIDE, levels=levels), separators=(",", ":")))
print(len(jobs), "pictures,", round(sum(p.stat().st_size for _, p in jobs) / 1e6, 1), "MB")
