"""The layers a visitor can lay over the city map: python3 build/map_layers.py <raw> data [name ...]

Reads what build/fetch_city.py and build/fetch_other.py saved and writes data/maplayers/<name>.json, one picture
for the trees, and index.json, which holds every word, colour, source and licence the map shows. The viewer
(charlottesville/walk/src/maplayers.mjs), the credits and the list of published data all read that index, so a new
layer needs only a function here and a row in SOURCES.md. Everything drawn is a record.

A layer file holds {rows}, and each row starts with the number of its line in the key:
  areas: [key, [ring, ...], fact ...]   a ring is [x, y, dx, dy, ...] in whole feet from the walk's origin
  lines: [key, [line, ...], fact ...]
  dots:  [key, x, y, fact ...]
  cells: [key, x, y, fact ...]          squares of index "cell" feet, by their middle
A fact fills the {0}, {1} ... of the layer's "say" text. "unit" is what the home page calls the rows. Never read an owner, a contact or a member of staff here.
"""
import json, struct, sys
from pathlib import Path
import numpy as np
import pyproj, shapely
from shapely.geometry import Point, Polygon
from shapely.ops import unary_union

RAW, OUT = Path(sys.argv[1]), Path(sys.argv[2]) / "maplayers"
ORIGIN = (11486000, 3901000)
CITY = "City of Charlottesville"
PORTAL = "https://opendata.charlottesville.org"
BY = "CC BY 4.0"
LAYERS = []


def layer(**about):
    """A function that returns the rows of one layer, with what the map says about it."""
    def keep(f):
        LAYERS.append((about, f))
        return f
    return keep


def load(name):
    return json.load(open(RAW / "city" / f"{name}.json"))


def shape(f):
    g = f.get("geometry") or {}
    if "x" in g:
        return Point(g["x"], g["y"])
    out = Polygon()
    for r in g.get("rings", []):
        if len(r) >= 4:
            out = out.symmetric_difference(shapely.make_valid(Polygon(r)))
    return out


def steps(points):
    """[x, y, dx, dy, ...] in whole feet on the walk's grid."""
    p = np.round(np.asarray(points)[:, :2] - ORIGIN).astype(int)
    keep = np.r_[True, np.any(np.diff(p, axis=0), axis=1)]
    p = p[keep]
    return np.vstack([p[:1], np.diff(p, axis=0)]).ravel().tolist()


def rings(g, near=3, least=100):
    """The outlines of a shape, within `near` feet of the record, without specks under `least` square feet."""
    out = []
    for p in getattr(shapely.make_valid(g.simplify(near)), "geoms", None) or [g.simplify(near)]:
        if p.geom_type != "Polygon" or p.area < least:
            continue
        out += [steps(r.coords) for r in (p.exterior, *p.interiors) if len(r.coords) > 3 and Polygon(r).area >= least]
    return out


@layer(name="photo-2018", group="From the air", title="Air photo, 2018", kind="squares", folder="photo-2018/", date="2018", key=[],
       note="Taken for the City. Buildings, streets and trees may have changed since.",
       source=f"{CITY}, 2018 color air photo", url="https://www.arcgis.com/home/item.html?id=6ae68d227e7e4c6686ae74c3f88f6179", licence=BY)
def photo(about):
    """build/air_photo.py made the squares."""
    assert (OUT / about["folder"] / "index.json").exists()


# ---------- shade, water and heat ----------

@layer(name="trees", group="Shade, heat and water", title="Tree cover, 2025", kind="picture", date="2025", key=[["#1f7a3d", "Trees"], ["#8a8f94", "Marked as cloud"]],
       note="Seen from the air. A computer sorted the picture into trees, grass and hard ground, so small mistakes are likely. It stops at the city line. Some roofs are marked as cloud.",
       source=f"{CITY}, Land Cover Classification 2025", url="https://www.arcgis.com/home/item.html?id=231d1261b0214afca903e37a2799d3b7", licence=BY)
def trees(about):
    import rasterio
    from PIL import Image
    from rasterio.transform import from_origin
    from rasterio.warp import Resampling, reproject, transform_bounds
    cell = 8
    with rasterio.open(RAW / "landcover2025.tif") as ds:
        w, s, e, n = transform_bounds(ds.crs, "EPSG:2284", *ds.bounds)
        x0, y1 = ORIGIN[0] + np.floor((w - ORIGIN[0]) / cell) * cell, ORIGIN[1] + np.ceil((n - ORIGIN[1]) / cell) * cell
        cols, rows, to = int((e - x0) / cell) + 1, int((y1 - s) / cell) + 1, None
        to = from_origin(x0, y1, cell, cell)
        full = ds.read(1)

        def share(value):
            out = np.zeros((rows, cols), "f4")
            reproject((full == value).astype("f4"), out, src_transform=ds.transform, src_crs=ds.crs, dst_transform=to, dst_crs="EPSG:2284", resampling=Resampling.average)
            return out
        tree, cloud = share(4) >= 0.5, share(8) >= 0.5
    index = np.where(tree, 1, np.where(cloud, 2, 0)).astype("u1")
    used = np.argwhere(index)
    (a, b), (c, d) = used.min(0), used.max(0) + 1
    im = Image.fromarray(index[a:c, b:d], "P")
    im.putpalette([0, 0, 0, *bytes.fromhex(about["key"][0][0][1:]), *bytes.fromhex(about["key"][1][0][1:])])
    im.save(OUT / "trees.png", optimize=True, bits=2, transparency=0)
    about["picture"] = dict(file="trees.png", west=int(x0 - ORIGIN[0] + b * cell), north=int(y1 - ORIGIN[1] - a * cell), cell=cell, width=int(d - b), height=int(c - a))
    return None


@layer(name="flood", group="Shade, heat and water", title="Flood areas, 2021", kind="areas", unit="areas", date="2021", key=[["#1c5fa8", "1 in 100 chance each year"], ["#7fb2e5", "1 in 500 chance each year"]],
       say="{0}", note="From the federal flood maps, with the City's changes of 2021. Not an official flood determination.",
       source=f"{CITY}, Floodplain Areas, 2021 LOMR", url=PORTAL, licence=BY)
def flood(about):
    often = unary_union([shape(f) for f in load("flood100")])
    seldom = unary_union([shape(f) for f in load("flood500")]).difference(often)
    return [[k, rings(p), ("In the 1 percent", "In the 0.2 percent")[k] + " annual chance flood area"] for k, g in enumerate((often, seldom)) for p in g.geoms if p.area > 400]


@layer(name="wetlands", group="Shade, heat and water", title="Wetlands", kind="areas", unit="wetlands", date="", key=[["#5b3f9e", "Wetland"]],
       say="Wetland, {0} acres", note="The City lists 32, most of them smaller than a house lot. No survey date is given.",
       source=f"{CITY}, Wetland Area", url=PORTAL, licence=BY)
def wetlands(about):
    return [[0, rings(shape(f), 1, 10), f"{f['attributes']['Acres']:.2f}"] for f in load("wetlands") if rings(shape(f), 1, 10)]


HEAT = ["#fee3b8", "#fdc07a", "#f89343", "#e4601f", "#b93a0f", "#7a1f08"]


def heat(which, title, when, low, step):
    @layer(name="heat-" + which, group="Shade, heat and water", title=title, kind="cells", unit="squares", cell=100, date="2021-08-24",
           key=[[c, f"{low + k * step - step:g} to {low + k * step:g}°F" if 0 < k < 5 else f"Under {low}°F" if not k else f"Over {low + 4 * step:g}°F"] for k, c in enumerate(HEAT)],
           say="{0}°F on the street, " + when,
           note="Volunteers drove for an hour with sensors. A square is the average of the readings in it. Part of the difference is time: the first streets were measured up to an hour before the last.",
           source=f"{CITY}, Urban Heat Data 2021, from Heat Watch Charlottesville", url="https://osf.io/p5qgk/", licence=BY)
    def readings(about):
        """The shapefile's points (.shp, 28 bytes each) and its temp_f column (.dbf)."""
        path = RAW / "heat2021" / f"{which}_trav"
        shp, dbf = path.with_suffix(".shp").read_bytes(), path.with_suffix(".dbf").read_bytes()
        n, head, wide = struct.unpack("<IHH", dbf[4:12])
        at, fields, o = 1, {}, 32
        while dbf[o] != 13:
            fields[dbf[o:o + 11].split(b"\0")[0].decode()] = (at, dbf[o + 16])
            at, o = at + dbf[o + 16], o + 32
        a, w = fields["temp_f"]
        t = np.array([float(dbf[head + i * wide + a:head + i * wide + a + w]) for i in range(n)])
        points = np.frombuffer(shp, np.dtype([("head", ">i4", 2), ("kind", "<i4"), ("xy", "<f8", 2)]), count=n, offset=100)
        assert (points["kind"] == 1).all() and 60 < t.min() and t.max() < 105
        x, y = pyproj.Transformer.from_crs(4326, 2284, always_xy=True).transform(*points["xy"].T)
        cells, where = np.unique(np.floor((np.c_[x, y] - ORIGIN) / 100).astype(int), axis=0, return_inverse=True)
        mean = np.bincount(where.ravel(), t) / np.bincount(where.ravel())
        return [[int(np.clip((v - low) // step + 1, 0, 5)), int(i * 100 + 50), int(j * 100 + 50), f"{v:.1f}"] for (i, j), v in zip(cells, mean)]


heat("am", "Heat, 6 a.m., 2021", "about 6 to 7 a.m., August 24, 2021", 70, 1)
heat("af", "Heat, 3 p.m., 2021", "about 3 to 4 p.m., August 24, 2021", 92, 1)
heat("pm", "Heat, 7 p.m., 2021", "about 7 to 8 p.m., August 24, 2021", 84, 1.5)


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    names, path, index = sys.argv[3:], OUT / "index.json", []
    before = {r["name"]: r for r in json.loads(path.read_text())["layers"]} if path.exists() else {}
    for about, build in LAYERS:
        name = about["name"]
        if names and name not in names and name in before:
            index.append(before[name])
            continue
        rows = build(about)
        if rows is not None:
            about.update(file=name + ".json", count=len(rows))
            (OUT / about["file"]).write_text(json.dumps(dict(rows=rows), separators=(",", ":"), ensure_ascii=False))
        index.append(about)
        file = OUT / (about.get("file") or about.get("folder") or about["picture"]["file"])
        print(name, about.get("count", ""), file.stat().st_size, "bytes")
    path.write_text(json.dumps(dict(schema=1, layers=index), indent=1, ensure_ascii=False) + "\n")
