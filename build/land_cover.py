"""The national land cover map beyond the city line: python3 build/land_cover.py <raw> data

Reads the squares of Annual NLCD that build/fetch_other.py saved in raw/nlcd and writes data/walk/cover.json, the
forest, field, pavement and water the walk colours its open ground with (charlottesville/walk/src/cover.mjs).
build/map_layers.py reads the same squares for the layers of the city map. Run it after county.py: it reads the
building outlines, so that no square colours a yard.

A square is 30 m, about 100 ft. So only patches of PATCH squares or more are kept, nothing is coloured inside the
city, where the City's own records win, and the colour comes in over FADE feet outside the city line.
"""
import json, sys
from pathlib import Path
import numpy as np

ORIGIN = (11486000, 3901000)
BBOX = (1507095, 1802325, 1521195, 1822515)  # EPSG:5070 metres, on the map's own squares: the walk's terrain and 600 m round it
YEARS = (1985, 1995, 2005, 2015, 2025)
LATEST = YEARS[-1]
CELL = 100                                   # ft, a square on the walk's grid
# The map's classes for the ground: 1 forest (with wooded wetland), 2 field, brush and bare ground, 3 pavement and
# roofs (80 percent or more), 4 water. Built-up classes below that are mostly yards, and stay plain.
GROUND = {41: 1, 42: 1, 43: 1, 90: 1, 31: 2, 52: 2, 71: 2, 81: 2, 82: 2, 95: 2, 24: 3, 11: 4}
PATCH = 5                                    # squares, about an acre
NEAR = 120                                   # ft from a building, within which the walker is not shown a square
FADE = 400


def squares(raw, year, west, north, cols, rows):
    """The map's class in each square of the walk's grid: the class at the square's middle."""
    import rasterio
    from rasterio.transform import from_origin
    from rasterio.warp import reproject
    with rasterio.open(Path(raw) / "nlcd" / f"{year}.tif") as ds:
        out = np.zeros((rows, cols), "u1")
        reproject(ds.read(1), out, src_transform=ds.transform, src_crs=ds.crs,
                  dst_transform=from_origin(ORIGIN[0] + west, ORIGIN[1] + north, CELL, CELL), dst_crs="EPSG:2284")
    return out


def extent(data):
    """The walk's ground, from its terrain grid: west, north, columns and rows of squares."""
    g = json.loads((Path(data) / "layers/terrain.json").read_text())["grid"]
    return g["west"], g["north"], (g["cols"] - 1) * g["step"] // CELL, (g["rows"] - 1) * g["step"] // CELL


def ground(raw, data):
    from rasterio.features import rasterize
    from rasterio.transform import from_origin
    from scipy import ndimage as ndi
    data = Path(data)
    west, north, cols, rows = extent(data)
    of = np.zeros(256, "u1")
    for k, v in GROUND.items():
        of[k] = v
    code = of[squares(raw, LATEST, west, north, cols, rows)]
    for v in range(1, 5):
        patch, n = ndi.label(code == v, np.ones((3, 3)))
        small = np.r_[False, np.bincount(patch.ravel())[1:] < PATCH]
        code[small[patch]] = 0
    to = from_origin(west, north, CELL, CELL)

    def mask(rings, touched=False):
        shapes = [({"type": "Polygon", "coordinates": [[(r[k] / 10, r[k + 1] / 10) for k in range(0, len(r), 2)]]}, 1) for r in rings if len(r) >= 6]
        return rasterize(shapes, (rows, cols), transform=to, fill=0, dtype="u1", all_touched=touched).astype(bool)

    line = json.loads((data / "osm/boundary.json").read_text())["features"]
    city = mask([r for f in line for r in f["g"]])
    assert city.any()
    level = np.clip(np.ceil(ndi.distance_transform_edt(~city) * CELL / (FADE / 4)), 0, 4).astype("u1")
    roofs = [r for f in sorted((data / "walk/tiles").glob("*.json")) for t in json.loads(f.read_text()).values() for b in t["b"] for poly in b[5] for r in poly]
    built = mask(roofs, True)  # every square a building stands in, however small the building
    near = ndi.distance_transform_edt(~built) * CELL < NEAR
    value = np.where((code > 0) & (level > 0), code + 8 * near + 16 * level, 0).astype("u1").ravel()
    starts = np.r_[0, np.flatnonzero(np.diff(value)) + 1]
    runs = np.c_[np.diff(np.r_[starts, value.size]), value[starts]].ravel().tolist()
    return dict(schema=1, year=LATEST, source=f"U.S. Geological Survey, Annual NLCD Collection 1, {LATEST}", licence="Public domain",
                unit="feet from the walk's origin; runs are pairs of a count of squares and their value, by rows from the north west. "
                     "A value is 0, or class (1 forest, 2 field, 3 pavement, 4 water) + 8 if within 120 ft of a building + 16 times the strength, 1 to 4",
                west=west, north=north, cell=CELL, cols=cols, rows=rows, runs=runs)


if __name__ == "__main__":
    doc = ground(sys.argv[1], sys.argv[2])
    path = Path(sys.argv[2]) / "walk/cover.json"
    path.write_text(json.dumps(doc, separators=(",", ":")) + "\n")
    print(path, path.stat().st_size, "bytes")
