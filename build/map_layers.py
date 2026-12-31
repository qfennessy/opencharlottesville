"""The layers a visitor can lay over the city map: python3 build/map_layers.py <raw> data [name ...]

Reads what build/fetch_city.py and build/fetch_other.py saved and writes data/maplayers/<name>.json, one picture
for the trees, and index.json, which holds every word, colour, source and licence the map shows. The viewer
(charlottesville/walk/src/maplayers.mjs), the credits and the list of published data all read that index, so a new
layer needs only a function here and a row in SOURCES.md. Everything drawn is a record.

A layer file holds {rows}, and each row starts with the number of its line in the key:
  areas: [key, [ring, ...], fact ...]   a ring is [x, y, dx, dy, ...] in whole feet from the walk's origin
  lines: [key, [line, ...], fact ...]
  dots:  [key, x, y, fact ...]          "dot" is their size on the screen, or one size for each line of the key
  cells: [key, x, y, fact ...]          squares of index "cell" feet, by their middle
"marks" puts a dot of that size on each area, for areas too small to see from afar. "dated" rows end with a first and a last day.
A fact fills the {0}, {1} ... of the layer's "say" text. "unit" is what the home page calls the rows. Never read an owner, a contact or a member of staff here.
"""
import json, re, struct, sys
from pathlib import Path
import numpy as np
import pyproj, shapely
from shapely.geometry import Point, Polygon
from shapely.ops import unary_union

import land_cover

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


@layer(name="photo-2025", group="From the air", title="Air photo, 2025", kind="squares", folder="photo-2025/", date="2025", key=[],
       note="Taken in June and July 2025, when the trees were in full leaf. It covers the whole walk, also in the county. Less sharp than the photo of 2018.",
       source="US Department of Agriculture, National Agriculture Imagery Program", url="https://www.fsa.usda.gov/programs-and-services/aerial-photography/imagery-programs/naip-imagery/", licence="Public domain",
       licence_url="https://www.fsa.usda.gov/programs-and-services/aerial-photography/imagery-programs/naip-imagery/")
def photo2025(about):
    """build/naip_map.py made the squares."""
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


# ---------- land cover since 1985 ----------

# A colour, the words for it and the classes of the national map it holds.
COVER = [("#4a78b5", "Water", (11,)), ("#e3d3c6", "Built up: mostly lawn and trees", (21,)), ("#d99a86", "Built up: part paved or roofed", (22,)),
         ("#b04a3c", "Built up: mostly paved or roofed", (23, 24)), ("#2f6b3c", "Forest and wooded wetland", (41, 42, 43, 90)),
         ("#d9c56b", "Grass, brush, hay, crops and marsh", (52, 71, 81, 82, 95)), ("#9b8f80", "Bare ground", (31,))]


def land(year):
    @layer(name=f"land-{year}", group="Land cover since 1985", title=f"Land cover, {year}", kind="picture", date=str(year), key=[[c, words] for c, words, _ in COVER], say=f"{{0}}, on the national map of {year}",
           note="A national map read from satellite pictures, so small mistakes are likely. Each square is about 100 ft wide, too coarse for a street or a yard. Inside the city the City's own records are sharper.",
           source="U.S. Geological Survey, Annual National Land Cover Database, Collection 1", url="https://www.usgs.gov/centers/eros/science/annual-nlcd",
           licence="Public domain", licence_url="https://www.usgs.gov/centers/eros/science/usgs-eros-archive-land-cover-annual-nlcd-conus-and-hawaii-land-cover-0")
    def cover(about):
        from PIL import Image
        west, north, cols, rows = land_cover.extent(OUT.parent)
        found = land_cover.squares(RAW, year, west, north, cols, rows)
        of = np.full(256, 255, "u1")
        for k, (_, _, classes) in enumerate(COVER):
            of[list(classes)] = k + 1
        index = of[found]
        assert (index != 255).all(), f"the map of {year} has a class with no colour, or does not reach the walk"
        im = Image.fromarray(index, "P")
        im.putpalette([0, 0, 0, *(v for c, _, _ in COVER for v in bytes.fromhex(c[1:]))])
        im.save(OUT / f"land-{year}.png", optimize=True, transparency=0)
        about["picture"] = dict(file=f"land-{year}.png", west=west, north=north, cell=land_cover.CELL, width=cols, height=rows)
        return None


for year in land_cover.YEARS:
    land(year)


# ---------- gardens, drainage and public places ----------

def dots(name, key, *facts):
    """A row for each point of a City layer. `key` gives its line in the key, or None to leave it out, and each fact is a function too."""
    out = []
    for f in load(name):
        a = f["attributes"]
        # A record with no position holds the word "NaN".
        if isinstance((f.get("geometry") or {}).get("x"), (int, float)) and (k := key(a)) is not None:
            out.append([k, *steps([[f["geometry"]["x"], f["geometry"]["y"]]]), *(g(a) for g in facts)])
    return out


def tidy(v):
    """One line, without the line repeated that some records hold."""
    return " ".join((v or "").strip().split("\r\n")[0].split())


def street(v):
    """12TH ST NW as 12th St NW."""
    return " ".join(w.upper() if w.upper() in ("NW", "NE", "SW", "SE") else w.lower() if w[:1].isdigit() else w.capitalize() for w in tidy(v).split())


GREEN = {"Rain Garden / Bioretention": (0, "rain garden"), "Tree Box Filter": (0, "tree box that filters rain"), "Vegetated Swale": (0, "planted ditch"), "Grass Swales": (0, "grass ditches"), "Vegetated Filter Strip": (0, "planted strip that filters rain"),
         "Green Roof": (1, "green roof"), "Permeable Pavement": (2, "paving that lets rain through"), "Infiltration": (2, "place where rain soaks into the ground"),
         "Retention Pond": (3, "pond that holds rain"), "Stormwater Wetlands": (3, "wetland that cleans rain"), "Enhanced Extended Detention": (3, "basin that holds rain"),
         "Detention Pond": (3, "basin that holds rain"), "Stream Daylighting": (3, "stream brought back above the ground"), "Stream Restoration": (3, "repaired stream"),
         "Rainwater Harvesting": (4, "tank that saves rain")}


@layer(name="rain-gardens", group="Shade, heat and water", title="Rain gardens and green roofs", kind="dots", unit="places", dot=6, date="",
       key=[["#2e8b57", "Rain garden or planted ditch"], ["#9acd32", "Green roof"], ["#b07d3c", "Ground that lets rain through"], ["#2f7fc1", "Pond, wetland or stream"], ["#6b4fa0", "Tank that saves rain"]],
       say="{0}: {1}", note="Built to slow and clean rain before it reaches the streams. City, private and University places. No dates are given.",
       source=f"{CITY}, Green Infrastructure (Storm/Public, Storm/Private and Storm/UVA)", url="https://opendata.charlottesville.org/datasets/a7c5f2727bd74261bacbb47ed8fdae27_69", licence=BY)
def rain(about):
    for n in ("green-public", "green-private", "green-uva"):
        new = {f["attributes"]["Webmap"] for f in load(n)} - {*GREEN, None}
        assert not new, new
    rows = [r for n in ("green-public", "green-private", "green-uva")
            for r in dots(n, lambda a: GREEN[a["Webmap"]][0] if a["Webmap"] else None, lambda a: tidy(a["Entry"]), lambda a: GREEN[a["Webmap"]][1])]
    return [list(r) for r in dict.fromkeys(map(tuple, rows))]  # the lists overlap


@layer(name="gardens", group="Public places", title="Community gardens and markets", kind="dots", unit="places", dot=7, date="",
       key=[["#c0392b", "Farmers market"], ["#2e8b57", "Garden on public land"], ["#9acd32", "Garden on private land"]],
       say="{0}, {1}", note="Names are as the City recorded them, and some schools have new names since. The list gives no dates, so a garden may have closed. On private land, ask before you go in.",
       source=f"{CITY}, Green Infrastructure (City Garden Point and City Market Point)", url="https://opendata.charlottesville.org/datasets/d7baa02f101a422a8e9372fd5526702c_64", licence=BY)
def gardens(about):
    words = (lambda a: tidy(a["Entry"]), lambda a: tidy(a["Address"]))
    return dots("markets", lambda a: 0, *words) + dots("gardens", lambda a: 1 if a["Public_Private"] == "Public" else 2, *words)


@layer(name="civic", group="Public places", title="Fire stations and voting places", kind="dots", unit="places", dot=8, date="2026",
       key=[["#c0392b", "Fire station"], ["#1c5fa8", "Voting place"]],
       say="{0}", note="Voting places can change. Check yours with the City's registrar before you vote.",
       source=f"{CITY}, Voting Place Points and Fire Department Station Locations", url="https://opendata.charlottesville.org/datasets/edaeb963c9464edeb14fea9c7f0135e3_11", licence=BY)
def civic(about):
    return dots("firestations", lambda a: 0, lambda a: f"Fire Department {tidy(a['NAME'])}") + \
        dots("voting", lambda a: 1, lambda a: f"Voting place for the {tidy(a['PRECINCT'])} precinct: {tidy(a['FACILITY_N'])}, {tidy(a['Address'])}")


@layer(name="uva-land", group="Land", title="Land owned by UVA", kind="areas", unit="parcels", date="", key=[["#e57200", "Owned by the University"]],
       say="{0}", note="Parcels inside the city only. Most of the University's Grounds are in Albemarle County.",
       source=f"{CITY}, UVA Owned Property (in the City)", url="https://opendata.charlottesville.org/datasets/64543bdb77cc4d9ab8584241015db517_101", licence=BY)
def uva(about):
    out = []
    for f in load("uva-land"):
        a, r = f["attributes"], rings(shape(f), 1, 20)
        words = street(a["ADDRESS"]) if tidy(a["ADDRESS"]).strip("0 ") else "A parcel with no address"
        if r:
            out.append([0, r, words + (f", {a['Parcel_Acres']:.2f} acres" if a["Parcel_Acres"] else "")])
    return out


# ---------- pipes, parking and buses ----------

MADE = {"RCP": "reinforced concrete", "HDPE": "plastic", "PVC": "plastic", "CMP": "corrugated metal", "VC": "clay", "DIP": "iron", "Concrete": "concrete", "Earthen": "earth", "Riprap": "stone"}


@layer(name="storm-pipes", group="Under the street", title="Storm pipes", kind="lines", unit="pipes and channels", wide=[2, 3, 4.5, 1.5], date="",
       key=[["#6aa9d8", "Under 18 inches"], ["#2f7fc1", "18 to 35 inches"], ["#123f73", "36 inches or more"], ["#8a8f94", "Box, channel or size not recorded"]],
       say="{0}{1}{2}", note="They carry rain from the street drains to the streams, not sewage. Pipes no longer in use are left out, and so are the depths. Do not dig by this map: call 811.",
       source=f"{CITY}, Storm Pipe Line", url="https://opendata.charlottesville.org/datasets/2b5d9f0d10364eee8102a3595af4bc1c_87", licence=BY)
def pipes(about):
    import re
    out = []
    for f in load("pipes"):
        a, g = f["attributes"], f.get("geometry") or {}
        if a["Status"] != "LIVE" or not g.get("paths"):
            continue
        size = tidy(a["Size"])
        inch = re.fullmatch(r'(\d+(?:\.\d+)?)"', size)
        k = 3 if not inch else 0 if float(inch[1]) < 18 else 1 if float(inch[1]) < 36 else 2
        made, _, lined = (a["Material"] or "").partition(" w/ ")
        lines = [steps(shapely.LineString(p).simplify(1).coords) for p in g["paths"] if len(p) > 1]
        lines = [p for p in lines if len(p) > 2]
        if lines:
            out.append([k, lines, {"Culvert": "Culvert", "Open": "Open channel"}.get(a["Type"], "Storm pipe"), f", {inch[1]} inches across" if inch else f", {size}" if size else "",
                        f", {MADE[made]}{' with a liner' if lined else ''}" if made in MADE else ""])
    return out


@layer(name="meters-2017", group="Getting around", title="Parking meters, 2017 trial", kind="dots", unit="meters", dot=6, date="2017", key=[["#8e44ad", "Parking meter"]],
       say="{0}, {1}", note="The City tried paid street parking near the Downtown Mall in 2017 and then stopped. This is where the meters stood, not where you pay today.",
       source=f"{CITY}, Parking Meter (Pilot Locations)", url="https://opendata.charlottesville.org/maps/720401c5ccd440f194b7100f2ea7e7d5_13", licence=BY)
def meters(about):
    rows = [f["attributes"] for f in load("meters")]
    x, y = pyproj.Transformer.from_crs(4326, 2284, always_xy=True).transform([a["x"] for a in rows], [a["y"] for a in rows])
    side = {"N": "north", "S": "south", "E": "east", "W": "west"}
    return [[0, *steps([[p, q]]), f"{a['Block']:.0f} block of {street(a['Street'])}" + (f", {side[a['Face']]} side" if a["Face"] in side else ""),
             f"{a['Spaces']:.0f} parking space{'' if a['Spaces'] == 1 else 's'}"] for a, p, q in zip(rows, x, y)]


def paths(f, near=1):
    lines = [steps(shapely.LineString(p).simplify(near).coords) for p in (f.get("geometry") or {}).get("paths", []) if len(p) > 1]
    return [p for p in lines if len(p) > 2]


NONE = "No licence stated"  # Q, the owner of this project, decided on 2026-12-30 to use these


@layer(name="bike-lanes", group="Getting around", title="Bike lanes", kind="lines", unit="stretches", wide=[4, 3, 3], date="2025-07-17",
       key=[["#0b6b3a", "Lane kept apart from cars"], ["#3aa655", "Painted lane"], ["#7a5bbf", "Path shared with walkers"]],
       say="{0}", note="As the City last edited it in July 2025. Shared paths are only the few in this list: see City trails for the rest.",
       source=f"{CITY}, BikeData", url="https://opendata.charlottesville.org/datasets/156b4c38333743e6ba5dce6b142e3075_0", licence=NONE)
def bikes(about):
    out = []
    for f in load("bikelanes"):
        a, line = f["attributes"], paths(f)
        if not line or not a["InfrasType"]:
            continue
        kept = (a["ProtectionStatus"] or "").startswith("Protected")
        words = "Path shared with walkers" if a["InfrasType"] == "Shared use path" else "Painted bike lane"
        words += ", " + a["ProtectionStatus"][0].lower() + a["ProtectionStatus"][1:] if kept else ""
        words += ", with a painted buffer" if a["Buffered_YN"] == "Yes" else ""
        words += ", with green paint" if a["GreenFill_YN"] == "Yes" else ""
        out.append([2 if a["InfrasType"] == "Shared use path" else 0 if kept else 1, line, words])
    return out


@layer(name="trails", group="Getting around", title="City trails", kind="lines", unit="stretches", wide=[3.5, 2.5], date="",
       key=[["#7a5bbf", "Shared path"], ["#a0672d", "Soft trail"]],
       say="{0}", note="Trails the City lists as in use. Planned ones are left out. Some cross private land by permission, so stay on the trail. Nothing here says how steep, wide or smooth a trail is.",
       source=f"{CITY}, City Trails", url="https://gisweb.charlottesville.org/arcgis/rest/services/OpenData_1/MapServer/18", licence=NONE)
def trails(about):
    out = []
    for f in load("trails"):
        a, line = f["attributes"], paths(f)
        if line and a["STATUS"] in ("Existing", "Active"):
            soft = a["TYPE"] != "Shared Use Path"
            out.append([int(soft), line, (tidy(a["NAME"]) + ": " if tidy(a["NAME"]) else "") + ("soft trail" if soft else "path shared by walkers and bikes")])
    return [[k, p, w[0].upper() + w[1:]] for k, p, w in out]


@layer(name="rivanna-trail", group="Getting around", title="Rivanna Trail loop", kind="lines", unit="mapped stretches", wide=[4.5], date="",
       key=[["#1f7a43", "Mapped in OpenStreetMap"]], say="{0}",
       note="The loop the walk can follow. A break in the line is a gap in the mapping, or in the trail: it does not show a way across. It crosses private land by permission and access can change, so check the Rivanna Trails Foundation's map. This is not the City's own list, which is the City trails layer.",
       source="OpenStreetMap contributors, paths named for the Rivanna Trail", url="https://www.openstreetmap.org/copyright", licence="ODbL 1.0")
def rivanna(about):
    stretches = json.load(open(OUT.parent / "walk/trail.json"))["stretches"]
    out = []
    for k, s in enumerate(stretches, 1):
        line = np.reshape(s["p"], (-1, 2)) / 10 + ORIGIN
        out.append([0, [steps(line)], f"{s['name']}, stretch {k} of {len(stretches)}: {s['feet']:,} ft. Then {s['gap']:,} ft in a straight line with no mapped trail"])
    return out


@layer(name="bike-racks", group="Getting around", title="Bike racks", kind="dots", unit="racks", dot=5, date="", key=[["#0f7c8a", "Bike rack"]],
       say="{0}", note="The list has no date. Some racks may have been moved or taken away.",
       source=f"{CITY}, Bicycle Rack Points", url="https://gisweb.charlottesville.org/arcgis/rest/services/OpenData_1/MapServer/3", licence=NONE)
def racks(about):
    def words(a):
        kind, room = tidy(a["TYPE"]), tidy(a["NOTES"])
        return "Bike rack" + (f", {kind.lower()}" if kind else "") + (f", room for {room.split()[0]} bikes" if room else "")
    return dots("racks", lambda a: 0, words)


@layer(name="crosswalks", group="Getting around", title="Crosswalk slopes", kind="dots", unit="crosswalks", dot=[4, 5, 7], date="",
       key=[["#5aa469", "Under 5 percent"], ["#e8a33d", "5 to 12 percent"], ["#b03a2e", "Over 12 percent"]],
       say="Crosswalk, {0} slope along the way you walk", note="From the City's survey of crossings. It gives the slope and nothing else, so it does not tell you that a crossing is safe or easy to use.",
       source=f"{CITY}, ADA crosswalk points", url="https://gisweb.charlottesville.org/arcgis/rest/services/OpenData_1/MapServer/106", licence=NONE)
def crosswalks(about):
    k = {"LT 5": 0, "5-12": 1, "GT 12": 2}
    return dots("crosswalks", lambda a: k.get(a["RunningSlope"]), lambda a: ("under 5 percent", "5 to 12 percent", "over 12 percent")[k[a["RunningSlope"]]])


@layer(name="obstructions", group="Getting around", title="Sidewalk obstructions", kind="dots", unit="places", dot=4, date="",
       key=[["#7d5a3c", "On the ground"], ["#3f8f4f", "Plants"], ["#a43b76", "Standing or hanging"]],
       say="Sidewalk obstruction: {0}", note="From the City's survey of sidewalks. The City gives only one of three words for each: ground, vegetation or vertical. Some may be fixed by now, and a sidewalk with no dot may still have a problem.",
       source=f"{CITY}, Pedestrian ADA Obstruction Points", url="https://opendata.charlottesville.org/datasets/8b38fe8eb03e4975bd5b87b852a17c3e_108", licence=NONE)
def obstructions(about):
    k = {"Ground": (0, "on the ground"), "Vegetation": (1, "plants"), "Vertical": (2, "something standing or hanging")}
    return dots("obstructions", lambda a: k[a["ObstructionType"]][0] if a["ObstructionType"] in k else None, lambda a: k[a["ObstructionType"]][1])


@layer(name="hydrants", group="Under the street", title="Fire hydrants", kind="dots", unit="hydrants", dot=4, date="2021", key=[["#d4a017", "Fire hydrant"]],
       say="Fire hydrant{0}{1}", note="Those the City inspected from December 2020 to August 2021. The year is the one on the hydrant.",
       source=f"{CITY}, Hydrant Inspection Survey Points", url="https://gisweb.charlottesville.org/arcgis/rest/services/OpenData_1/MapServer/85", licence=NONE)
def hydrants(about):
    def year(a):
        y = tidy(str(a["HydrantYear"] or ""))
        return f", {y}" if y.isdigit() and 1880 < int(y) < 2022 else ""
    rows = dots("hydrants", lambda a: 0, lambda a: f", made by {a['Manufacturer']}" if a["Manufacturer"] not in (None, "Other") else "", year)
    return [list(r) for r in dict.fromkeys(map(tuple, rows))]


# The City's own colours for its districts, thinned to one for each family.
ZONES = [("R-A", "Residential A", "#f0e3ba"), ("R-B", "Residential B", "#ffe33b"), ("R-C", "Residential C", "#e6ba0d"), ("RN-A", "Residential Core Neighborhood A", "#cfe08a"),
         ("RX", "Residential Mixed Use", "#fa8a1f"), ("CX", "Corridor Mixed Use", "#b03a20"), ("NX", "Node Mixed Use", "#bd4299"), ("DX", "Downtown Mixed Use", "#630036"),
         ("IX", "Industrial Flex", "#4275a3"), ("CV", "Civic", "#7ac494"), ("CM", "Campus", "#308a70")]


@layer(name="zoning", group="Land", title="Zoning", kind="areas", unit="areas", date="2026", key=[[c, f"{z}: {n}"] for z, n, c in ZONES],
       say="{0}", note="What the City's rules of 2023 allow on the land. Tap the map for the exact district. Not an official zoning determination.",
       source=f"{CITY}, Current Zoning", url="https://opendata.charlottesville.org/datasets/e61949a3c04142628003b436634f3c1c_202", licence=NONE)
def zoning(about):
    by, out = {}, []
    for f in load("zoning"):
        by.setdefault(f["attributes"]["CurrentZoning"], []).append(shape(f).buffer(0))
    family = {z: k for k, (z, _, _) in enumerate(ZONES)}
    for code, lots in sorted(by.items()):
        k = family.get(code, family.get((code or "").split("-")[0]))
        assert k is not None, code
        # Lots that touch become one area. The street between two blocks stays open.
        g = unary_union([p.buffer(1.5, join_style="mitre") for p in lots]).buffer(-1.5, join_style="mitre")
        for p in getattr(g, "geoms", [g]):
            r = rings(p, 2, 200)
            if r:
                out.append([k, r, f"{ZONES[k][1]} ({code})"])
    return out


@layer(name="historic", group="Land", title="Historic districts", kind="areas", unit="places", date="2026",
       key=[["#c98a2b", "Design control district"], ["#5a8f7b", "Conservation district"], ["#8c2f4b", "Protected on its own"]],
       say="{0}", note="Where the City protects old buildings. A change to the outside of one may need the City's approval first. The rules are lighter in a conservation district. Not legal advice: ask the City before you build.",
       source=f"{CITY}, Architectural Design Control District Area, Historic Conservation District Area and Individually Protected Property Area", url="https://opendata.charlottesville.org/search?q=district", licence=BY)
def historic(about):
    where = {str(f["attributes"]["GPIN"]): f["attributes"] for f in load("base")}
    out, all_of = [], []
    for k, name, what in ((0, "adc", "architectural design control district"), (1, "conservation", "historic conservation district")):
        for f in load(name):
            g = shape(f).buffer(0)
            title = re.sub(r"\s+((Historic )?Conservation|ADC) District$", "", f["attributes"]["NAME"].strip())
            title = title.replace("Rugby Rd-Univ Cir-Venable", "Rugby Road, University Circle and Venable").replace("Oakhurst Cir-Gildersleeve Wood", "Oakhurst Circle and Gildersleeve Wood")
            all_of.append((g, f"{title} {what}"))
            out.append([k, rings(g, 2, 50), all_of[-1][1]])
    for f in load("protected"):
        a = f["attributes"]
        g = shape(f).buffer(0)
        if (a["IsDemolished"] or "").strip() or g.is_empty:
            continue
        at = where.get(str(int(a["GeoParcelIdentificationNumber"] or 0))) or {}
        place = street(f"{tidy(at.get('StreetNumber'))} {tidy(at.get('StreetName'))}".strip("0 "))
        both = next((n for d, n in all_of if d.contains(g.representative_point())), "")
        out.append([2, rings(g, 1, 20), f"Individually protected property{', ' + place if place else ''}{'. Also in the ' + both if both else ''}"])
    return out[::-1]  # a tap on a building in a district names the building


@layer(name="city-land", group="Land", title="Land owned by the City", kind="areas", unit="parcels", date="2025", key=[["#1a6f78", "Owned by the City"]],
       say="{0}", note="Parks, schools, offices, streets not yet built and more. Being on City land does not mean a place is open to visitors.",
       source=f"{CITY}, City Owned Property", url="https://opendata.charlottesville.org/datasets/337763b13f4742bb927b3b3be61a7ffb_100", licence=NONE)
def city_land(about):
    where = {str(f["attributes"]["GPIN"]): f["attributes"] for f in load("base")}
    out = []
    for f in load("city-land"):
        g, a = shape(f), where.get(str(f["attributes"]["GPIN"])) or {}
        r = rings(g, 1, 20)
        place = street(f"{tidy(a.get('StreetNumber'))} {tidy(a.get('StreetName'))}".strip("0 "))
        if r:
            out.append([0, r, f"City land{', ' + place if place else ''}, {g.area / 43560:.2f} acres"])
    return out


@layer(name="closures", group="Getting around", title="Street closures and City works", kind="areas", unit="places", dated=True, live="closures.json", marks=6, date="",
       key=[["#c0392b", "Closed now"], ["#e59a2f", "Closing soon"], ["#2f6db5", "City project"]],
       say="{0}", note="Closures the City has approved, and City projects whose dates are not over. Part of a street may still be open. A permit can start late or end early, so trust the signs on the street. Many City projects have no up to date record, and then they do not show.",
       source=f"{CITY}, Street & Sidewalk Closure Permit Area and City Construction Project Area (CIP)", url="https://opendata.charlottesville.org/datasets/235fff80557148948990b5ca41858270_38", licence=BY)
def closures(about):
    """build/closures.py writes the file, here and every day on GitHub."""
    d = json.loads((OUT / "closures.json").read_text())
    about.update(file="closures.json", count=len(d["rows"]))


SIGNS = {"FSQ": "Fashion Square", "UVA": "UVA", "CHS": "Charlottesville High School", "MARTHA JEFF": "Martha Jefferson Hospital", "PVCC": "PVCC", "5TH ST STATION": "5th St Station",
         "CENTER AT BELVEDERE": "Center at Belvedere", "BARRACKS SHOPPING": "Barracks Road Shopping Center"}


@layer(name="bus-times", group="Getting around", title="Bus times by stop", kind="dots", unit="stops", dot=5, date="", key=[["#0b5cad", "Bus stop"]],
       say="{0}\n{1}", note="", source="Charlottesville Area Transit timetable", url="https://charlottesville.gov/470/Transit", licence=NONE)
def bus_times(about):
    import collections, csv, datetime, io, statistics, zipfile
    z = zipfile.ZipFile(RAW / "gtfs.zip")
    table = lambda n: list(csv.DictReader(io.StringIO(z.read(n + ".txt").decode("utf-8-sig"))))  # noqa: E731
    made = datetime.date(*z.getinfo("calendar.txt").date_time[:3])
    days = [("weekdays", "wednesday"), ("Saturdays", "saturday"), ("Sundays", "sunday")]
    runs = {d: {c["service_id"] for c in table("calendar") if c[col] == "1" and c["end_date"] > made.strftime("%Y%m%d")} for d, col in days}
    ends = min(c["end_date"] for c in table("calendar"))
    routes, trips = {r["route_id"]: r["route_short_name"] for r in table("routes")}, {t["trip_id"]: t for t in table("trips")}
    calls = collections.defaultdict(list)
    for r in table("stop_times"):
        calls[r["trip_id"]].append(r)
    leaves = collections.defaultdict(lambda: collections.defaultdict(lambda: collections.defaultdict(set)))
    for t, rows in calls.items():
        rows.sort(key=lambda r: int(r["stop_sequence"]))
        for r in rows[:-1]:  # nobody boards at the last stop
            h, m = map(int, r["departure_time"].split(":")[:2])
            route = routes[trips[t]["route_id"]]
            toward = tidy(r["stop_headsign"]).removeprefix(route).strip(" -")
            toward = SIGNS.get(toward, toward.title())
            for d, _ in days:
                if trips[t]["service_id"] in runs[d]:
                    leaves[r["stop_id"]][(route, toward)][d].add(h * 60 + m)
    clock = lambda m: f"{(m // 60 - 1) % 12 + 1}:{m % 60:02d} {'a.m.' if m // 60 % 24 < 12 else 'p.m.'}"  # noqa: E731

    def words(at):
        at = sorted(at)
        if len(at) < 3:
            return " and ".join(map(clock, at))
        return f"{clock(at[0])} to {clock(at[-1])}, about every {round(statistics.median(b - a for a, b in zip(at, at[1:])))} min"

    def by_day(said):
        """Days with the same words are named together."""
        same = {}
        for d, w in said.items():
            same.setdefault(w, []).append(d)
        return "; ".join(f"{' and '.join(ds)} {w}" for w, ds in same.items())
    first = lambda k: (int(k[0][0]) if k[0][0].isdigit() else 99, k[0][1])  # noqa: E731
    out = []
    for s in table("stops"):
        if s["stop_id"] not in leaves:
            continue
        x, y = pyproj.Transformer.from_crs(4326, 2284, always_xy=True).transform(float(s["stop_lon"]), float(s["stop_lat"]))
        lines = ["Trolley" * (r == "T") or f"Route {r}" for (r, _), _ in sorted(leaves[s["stop_id"]].items(), key=first)]
        text = "\n".join(f"{n}{' to ' + to if to else ''}: " + by_day({d: words(at[d]) for d, _ in days if d in at}) for n, ((_, to), at) in zip(lines, sorted(leaves[s["stop_id"]].items(), key=first)))
        out.append([0, *steps([[x, y]]), tidy(s["stop_name"]), text])
    about["date"] = made.isoformat()
    about["note"] = (f"First and last bus, and the usual wait between them, from the timetable of {made:%B} {made.day}, {made.year}. " + ("" if runs["Sundays"] else "It has no Sunday buses. ") +
                     f"It is not live, and holidays are not in it. Check with Charlottesville Area Transit before you travel. The timetable ends on {datetime.date(int(ends[:4]), int(ends[4:6]), int(ends[6:])):%B %d, %Y}.")
    return out


@layer(name="ridership-2019", group="Getting around", title="Bus boardings by stop, 2019", kind="dots", unit="stops", dot=[4, 6, 9, 13], date="2019",
       key=[["#f7b267", "Under 1,000"], ["#f4845f", "1,000 to 9,999"], ["#c8445a", "10,000 to 49,999"], ["#6d1f5c", "50,000 or more"]],
       say="{0}: {1} boardings in 2019", note="The last full year before the pandemic. {named} of 1.76 million boardings name their stop. The rest are left out. Stops and routes have changed since.",
       source=f"{CITY}, Transit 2019", url="https://opendata.charlottesville.org/maps/e9a9eacb47b54f00b4a63ba6a3cf26b3_28", licence=BY)
def ridership(about):
    d = json.load(open(RAW / "ridership2019.json"))
    place, out, named, everything = {}, [], 0, sum(r["n"] or 0 for r in d["stops"])
    for r in d["places"]:  # the busiest first: a stop is where most of its boardings were
        if r["Latitude"] and 37.9 < r["Latitude"] < 38.2 and -78.7 < r["Longitude"] < -78.3:
            place.setdefault(r["Stop"], (r["Longitude"], r["Latitude"]))
    for r in d["stops"]:
        number, _, name = (r["Stop"] or "").partition(" - ")
        if not number.isdigit() or r["Stop"] not in place or not r["n"]:
            continue
        n, name = int(r["n"]), tidy(name.replace("Please refer to the Latitude/Longitude for location", ""))
        named += n
        x, y = pyproj.Transformer.from_crs(4326, 2284, always_xy=True).transform(*place[r["Stop"]])
        out.append([0 if n < 1000 else 1 if n < 10000 else 2 if n < 50000 else 3, *steps([[x, y]]), name, f"{n:,}" if n >= 100 else "under 100"])
    assert 1.7e6 < everything < 1.8e6
    about["note"] = about["note"].replace("{named}", f"{named / 1e6:.2f} million")
    return sorted(out)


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
