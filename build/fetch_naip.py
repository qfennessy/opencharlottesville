"""Download the air photo of June 2025 under the walk: python3 build/fetch_naip.py <raw> <data>

The City's photo of 2018 stops at the city line. This one covers all of Virginia: the National Agriculture Imagery Program
of the US Department of Agriculture (public domain), with near infrared as a fourth band, which tells leaves from roofs.
It is read from the copy that Microsoft's Planetary Computer keeps open, at 2 ft a pixel, one file in raw/naip2025 for
each file of walk tiles: a square of 4,000 ft and PAD ft round it. About 5 minutes. A file that is there is kept.
"""
import json, re, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import numpy as np
import pyproj, rasterio
from rasterio.transform import from_origin
from rasterio.warp import Resampling, reproject, transform_bounds
from rasterio.windows import from_bounds

ORIGIN, SIDE, PAD, CELL = (11486000, 3901000), 4000, 600, 2
API = "https://planetarycomputer.microsoft.com/api/"
AGENT = {"User-Agent": "Mozilla/5.0 (compatible; open-data-build)"}


def ask(path):
    return json.load(urllib.request.urlopen(urllib.request.Request(API + path, headers=AGENT), timeout=90))


def main():
    out = Path(sys.argv[1]) / "naip2025"
    out.mkdir(parents=True, exist_ok=True)
    squares = [tuple(map(int, re.findall(r"-?\d+", f.stem))) for f in (Path(sys.argv[2]) / "walk/tiles").glob("*.json")]
    x, y = np.array(squares).T * SIDE
    box = transform_bounds(2284, 4326, x.min() + ORIGIN[0] - PAD, y.min() + ORIGIN[1] - PAD, x.max() + ORIGIN[0] + SIDE + PAD, y.max() + ORIGIN[1] + SIDE + PAD)
    found = ask("stac/v1/search?collections=naip&limit=200&datetime=2025-01-01/2025-12-31&bbox=" + ",".join(f"{v:.4f}" for v in box))["features"]
    print(len(squares), "squares from", len(found), "pictures, taken", *sorted({f["properties"]["datetime"][:10] for f in found}), flush=True)
    token = ask("sas/v1/token/naip")["token"]  # a pass that the service gives to anyone, good for about an hour

    def fetch(at):
        path = out / "{}_{}.tif".format(*at)
        if path.exists():
            return
        west, north, n = at[0] * SIDE + ORIGIN[0] - PAD, (at[1] + 1) * SIDE + ORIGIN[1] + PAD, (SIDE + 2 * PAD) // CELL
        to, all_ = from_origin(west, north, CELL, CELL), np.zeros((4, n, n), "u1")
        reach = west, north - n * CELL, west + n * CELL, north
        lon0, lat0, lon1, lat1 = transform_bounds(2284, 4326, *reach)
        for f in found:
            a, b, c, d = f["bbox"]
            if a > lon1 or c < lon0 or b > lat1 or d < lat0:
                continue
            for k in range(5):
                try:
                    with rasterio.open("/vsicurl/" + f["assets"]["image"]["href"] + "?" + token) as ds:
                        w = from_bounds(*transform_bounds(2284, ds.crs, *reach), ds.transform).intersection(rasterio.windows.Window(0, 0, ds.width, ds.height))
                        shape = 4, max(1, round(w.height / 2)), max(1, round(w.width / 2))      # its own copy at 0.6 m
                        part, new = ds.read(window=w, out_shape=shape), np.zeros_like(all_)
                        at_ = ds.window_transform(w) * rasterio.Affine.scale(w.width / shape[2], w.height / shape[1])
                        reproject(part, new, src_transform=at_, src_crs=ds.crs, dst_transform=to, dst_crs="EPSG:2284", resampling=Resampling.bilinear)
                    break
                except rasterio.errors.WindowError:
                    new = None
                    break
                except rasterio.errors.RasterioIOError:
                    time.sleep(5 * (k + 1))
            else:
                raise RuntimeError(f"{f['id']} did not come")
            if new is not None:
                all_ = np.where(all_.any(0), all_, new)
        part = path.with_suffix(".part")
        with rasterio.open(part, "w", driver="GTiff", width=n, height=n, count=4, dtype="uint8", crs="EPSG:2284", transform=to, compress="deflate", predictor=2, tiled=True) as ds:
            ds.write(all_)
        part.rename(path)
        print(path.name, f"{all_.any(0).mean():.3f} covered", flush=True)

    def job(at):
        with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_HTTP_USERAGENT=AGENT["User-Agent"]):
            fetch(at)

    with ThreadPoolExecutor(4) as pool:
        list(pool.map(job, squares))


if __name__ == "__main__":
    main()
