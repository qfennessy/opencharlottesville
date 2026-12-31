"""The USDA's air photo of 2025 for the city map: python3 build/naip_map.py <raw> data

Joins the squares of build/fetch_naip.py, cuts them at the edge of the walk (the city line and the county areas) and
writes data/maplayers/photo-2025/ at 4 ft a pixel and coarser. Run it after county.py, and build/map_layers.py after it.
"""
import json, sys
from pathlib import Path
import numpy as np
import rasterio, rasterio.features, shapely
from PIL import Image
from rasterio.transform import from_origin
from shapely.geometry import Polygon
import squares

RAW, DATA = Path(sys.argv[1]), Path(sys.argv[2])
SIZES, SIDE, PAD, CELL = (4, 8, 16, 32, 64), 4000, 600, 4
Image.MAX_IMAGE_PIXELS = None

area = [Polygon(np.reshape(r, (-1, 2)) / 10).buffer(0) for a in json.load(open(DATA / "walk/manifest.json"))["areas"] for r in a["outline"][:1]]
area += [Polygon(np.reshape(r, (-1, 2)) / 10).buffer(0) for f in json.load(open(DATA / "osm/boundary.json"))["features"] for r in f["g"]]
area = shapely.unary_union(area).buffer(60).buffer(-40)     # no hairline between two areas
at = {tuple(map(int, f.stem.split("_"))): f for f in (RAW / "naip2025").glob("*.tif")}
west, south = min(i for i, _ in at) * SIDE, min(j for _, j in at) * SIDE
north, east = (max(j for _, j in at) + 1) * SIDE, (max(i for i, _ in at) + 1) * SIDE
whole, n, edge = np.zeros(((north - south) // CELL, (east - west) // CELL, 4), "u1"), SIDE // CELL, PAD // CELL
for (i, j), f in at.items():
    with rasterio.open(f) as ds:
        m = n + 2 * edge
        part = ds.read((1, 2, 3), out_shape=(3, m, m), resampling=rasterio.enums.Resampling.average)[:, edge:-edge, edge:-edge]
    r, c = (north - (j + 1) * SIDE) // CELL, (i * SIDE - west) // CELL
    whole[r:r + n, c:c + n, :3] = part.transpose(1, 2, 0)
seen = whole.any(2)
whole[..., 3] = rasterio.features.rasterize([area], whole.shape[:2], transform=from_origin(west, north, CELL, CELL), default_value=255) * seen
print(f"{(whole[..., 3] > 0).sum() * CELL ** 2 / 27878400:.1f} square miles")
squares.write(DATA / "maplayers/photo-2025", Image.fromarray(whole), west, north, SIZES, "US Department of Agriculture, National Agriculture Imagery Program, 2025 (public domain)")
