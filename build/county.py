"""Add the walk beyond the city line, after build_data.py and roof_levels.py: python3 build/county.py <raw> <data>

There are three areas. One is a strip half a mile to each side of US 29 (Seminole Trail), from the city line to Airport
Road, then Airport Road and the Charlottesville-Albemarle Airport. One is Pantops, across the Rivanna River along
US 250, with Darden Towe Park. One is the south side: 5th Street Station, Mill Creek, and the neighborhoods along Avon
Street and Old Lynchburg Road. The city's own records are not changed: new rows go after the city's, and the manifest keeps where the city's
end, so running this again gives the same answer. New map features and parcels carry a mark ("c", or the type TAX).

- Building outlines, parcels and addresses: VGIN, Virginia's statewide layers (CC0). They have no height, storeys,
  use or year, so none is given. A building that only OpenStreetMap has is added from there.
- Heights: the 2015 USGS lidar, else OpenStreetMap or Overture Maps, else none. A building newer than 2015 that
  stands where another stood may show the old one's height.
- Streets, paths, parking, runways, parks, water, shop names, and what a building is for: OpenStreetMap.
"""
import collections, json, math, re, sys
from pathlib import Path
import numpy as np, pyproj, rasterio, shapely
from rasterio.features import rasterize
from rasterio.transform import from_origin
from scipy import ndimage as ndi
from shapely.geometry import LineString, MultiPolygon, Point, Polygon, box
from shapely.ops import nearest_points, polygonize, unary_union

sys.path.insert(0, str(Path(__file__).parent))
import roof_levels as roofs  # noqa: E402
from rules import condominium, in_city, mapped_outline, state_outline_wins, tree_over_shed, unit_storeys  # noqa: E402
from fetch_county import X0, Y1  # noqa: E402  the corner of chm.npy
from signs import kind as sign_kind, personal  # noqa: E402

RAW, DATA = Path(sys.argv[1]), Path(sys.argv[2])
SRC = RAW / "county"
ORIGIN = np.array([11486000, 3901000])
TILE, HALF = 1000, 2500          # feet: a walk tile, and how far the strip goes to each side of US 29
PANTOPS = 8000, -6300, 16700, 4400   # feet from the origin: west, south, east, north. The river is its west side.
# South of the city, corner by corner: Old Lynchburg Road, Avon Street Extended, Scottsville Road, and the city line.
SOUTH = [(-12300, -6900), (-12300, -16300), (-9000, -16300), (-6200, -19400), (-3200, -19400), (-1800, -17300), (900, -16000), (2600, -13200), (3700, -11300), (4400, -8300), (4000, -6000)]
# West: Redfields, Fontaine Avenue, Ivy Road out to Boar's Head, Old Ivy, Barracks, Georgetown and Hydraulic roads, and the west end of Rio Road.
WEST = [(-14400, -11500), (-14400, -3000), (-13900, 2200), (-16700, 2600), (-16700, 6900), (-12500, 7200), (-9000, 8200), (-8300, 11400), (-5700, 12600), (-5700, 16300), (-2900, 17600),
        (0, 19400), (3000, 19400), (1500, 12000), (-2000, 6000), (-7000, 0), (-9000, -6800), (-12000, -7000), (-12000, -11500)]
# North-east: Rio Road East, Penn Park Road, Dunlora, Belvedere and Carrsbrook, up to the Rivanna River.
EAST = [(3500, 10000), (9000, 20300), (9000, 22900), (14000, 22900), (13300, 20300), (13300, 8000), (9000, 4000), (6500, 3300), (4500, 5000)]
# South-east: Broadway Street, Michie Tavern, Monticello and its trail, and the orchard on Carter Mountain.
HILLS = [(4000, -4500), (11000, -4500), (16700, -5500), (16700, -8300), (12900, -8300), (12900, -13000), (8800, -13000), (6500, -18200), (3500, -18200), (500, -16500), (2000, -11000)]
# Forest Lakes, Ashwood, Proffit Road and Bentivar, between Route 29 and the two forks of the Rivanna.
FOREST = [(8000, 14000), (18300, 14000), (18300, 36800), (9000, 36800)]
# Key West and Stony Point Road, across the river from Dunlora.
KEY_WEST = [(11000, 3800), (18300, 3800), (18300, 15000), (13000, 15000)]
# Farmington, West Leigh, Ednam Forest and the south side of Garth Road.
FARMINGTON = [(-20400, -500), (-20400, 10500), (-17500, 14200), (-8000, 16200), (-5500, 13000), (-8000, 6000), (-14000, 2000)]
ALBEMARLE = "51003"
CROWNS_X0, CROWNS_Y1 = X0 - 11486000, Y1 - 3901000
PLACES = [("stonefield", "Stonefield", -78.4919, 38.06446, "route-29"), ("rio-hill", "Rio Hill", -78.47331, 38.08725, "route-29"),
          ("airport", "Charlottesville Airport", -78.44895, 38.13942, "route-29"),
          ("pantops", "Pantops", -78.44600, 38.03000, "pantops"), ("darden-towe", "Darden Towe Park", -78.45000, 38.04170, "pantops"),
          ("fifth-street-station", "5th Street Station", -78.49902, 38.00982, "south"), ("mill-creek", "Mill Creek", -78.49902, 37.99993, "south"),
          ("boars-head", "Boar's Head", -78.54119, 38.04877, "west"), ("albemarle-high", "Albemarle High School", -78.50059, 38.07564, "west"),
          ("belvedere", "Belvedere", -78.45713, 38.07302, "north-east"),
          ("monticello", "Monticello", -78.45236, 38.01032, "monticello"), ("michie-tavern", "Michie Tavern", -78.4637, 38.00868, "monticello"),
          ("carter-mountain", "Carter Mountain Orchard", -78.47208, 37.99133, "monticello"),
          ("forest-lakes", "Forest Lakes", -78.43436, 38.12033, "forest-lakes"), ("key-west", "Key West", -78.43963, 38.05937, "key-west"),
          ("farmington", "Farmington", -78.54100, 38.06170, "farmington")]
to_sp = pyproj.Transformer.from_crs(4326, 2284, always_xy=True).transform


def load(rel):
    return json.load(open(DATA / rel))


def dump(rel, obj, **how):
    (DATA / rel).write_text(json.dumps(obj, **(how or dict(separators=(",", ":"))), ensure_ascii=False, allow_nan=False))
    return (DATA / rel).stat().st_size


# ---------- shapes, as in build_data.py ----------
def sp(pts):
    x, y = to_sp([p["lon"] for p in pts], [p["lat"] for p in pts])
    return np.column_stack([x, y]) - ORIGIN


def polys(g):
    if g is None or g.is_empty:
        return []
    return [g] if g.geom_type == "Polygon" else [p for h in getattr(g, "geoms", []) for p in polys(h)]


def lines(g):
    return [g] if g.geom_type == "LineString" else [l for h in getattr(g, "geoms", []) for l in lines(h)]


def esri(g):
    acc = Polygon()
    for r in sorted((np.asarray(r, float)[:, :2] - ORIGIN for r in g.get("rings", []) if len(r) >= 4), key=lambda a: -abs(Polygon(a).area)):
        acc = acc.symmetric_difference(Polygon(r).buffer(0))
    return acc


def flat(coords):
    a = np.rint(np.asarray(coords)[:, :2] * 10).astype(int)
    keep = np.ones(len(a), bool)
    keep[1:] = (np.diff(a, axis=0) != 0).any(1)
    return a[keep].ravel().tolist()


def rings(p, tol=0.15):
    q = p.simplify(tol)
    q = q if q.geom_type == "Polygon" and q.is_valid and not q.is_empty else p
    return [r for r in ([flat(q.exterior.coords)] + [flat(i.coords) for i in q.interiors if Polygon(i).area > 4]) if len(r) >= 8]


def osm_area(e):
    if e["type"] == "way":
        g = e.get("geometry") or []
        return Polygon(sp(g)).buffer(0) if len(g) >= 4 and e["nodes"][0] == e["nodes"][-1] else Polygon()
    side = dict(inner=[], outer=[])
    for m in e.get("members", []):
        pts = [p for p in m.get("geometry") or [] if p]
        if len(pts) > 1:
            side["inner" if m.get("role") == "inner" else "outer"].append(LineString(sp(pts)))
    a, b = (unary_union(list(polygonize(unary_union(s)))) if s else Polygon() for s in (side["outer"], side["inner"]))
    return a.difference(b)


def titled(s):
    return " ".join(w if re.match(r"\d", w) or w in ("NE", "NW", "SE", "SW", "N", "S", "E", "W") else w.capitalize() for w in s.split())


def number(v):
    m = re.match(r"[\d.]+", v or "")
    return float(m.group()) if m else 0


# ---------- the city's own rows ----------
M = load("walk/manifest.json")
F, H, SKY = load("walk/fronts.json"), load("walk/heights.json"), load("walk/skyline.json")
ADDR, CANOPY, SIGNS, TERRAIN = load("walk/addresses.json"), load("walk/canopy.json"), load("walk/signs.json"), load("layers/terrain.json")
if "columns" in CANOPY:       # as written below by an earlier run
    e, n, *rest = CANOPY.pop("columns")
    CANOPY = dict(rows=[list(r) for r in zip(np.cumsum(e).tolist(), np.cumsum(n).tolist(), *rest)], **CANOPY)
END = M.get("city_rows") or dict(buildings=M["counts"]["buildings"], parcels=M["counts"]["parcels"], fronts=len(F["parcels"]), styles=len(F["styles"]), uses=len(F["uses"]),
                                 skyline=len(SKY["rows"]), addresses=len(ADDR["addresses"]), trees=len(CANOPY["rows"]), signs=len(SIGNS["signs"]),
                                 north=TERRAIN["grid"]["north"], cols=TERRAIN["grid"]["cols"], places=len(M["places"]))
END.setdefault("cols", 501)
END.setdefault("rows", 481)      # 13500 to -10500 ft, every 50
END.setdefault("west", -11500)
N0 = END["buildings"]
END.pop("left_out", 0)
F.update(parcels=F["parcels"][:END["fronts"]], styles=F["styles"][:END["styles"]], uses=F["uses"][:END["uses"]], structures=[s for s in F["structures"] if s[0] <= N0])
H["rows"] = [r for r in H["rows"] if r[0] <= N0]
H.pop("ground", 0)               # roof_ground.py measures it again
SKY["rows"], ADDR["addresses"], CANOPY["rows"], SIGNS["signs"] = SKY["rows"][:END["skyline"]], ADDR["addresses"][:END["addresses"]], CANOPY["rows"][:END["trees"]], SIGNS["signs"][:END["signs"]]
g = TERRAIN["grid"]
cut, side = round((g["north"] - END["north"]) / g["step"]), round((END["west"] - g["west"]) / g["step"])
if TERRAIN.pop("differences", 0):
    TERRAIN["values"] = np.cumsum(TERRAIN["values"], 1).tolist()
TERRAIN["values"] = [r[side:side + END["cols"]] for r in TERRAIN["values"][cut:cut + END["rows"]]]
g.update(west=END["west"], north=END["north"], rows=END["rows"], cols=END["cols"])
M["places"] = M["places"][:END["places"]]
PACKS = {}
for f in sorted((DATA / "walk/tiles").glob("*.json")):
    PACKS[f.name] = {k: dict(t, b=[b for b in t["b"] if b[0] <= N0], p=[p for p in t["p"] if p[2] != "TAX"]) for k, t in json.load(open(f)).items() if not t.get("c")}

# ---------- the area ----------
EL = list({(e["type"], e["id"]): e for e in json.load(open(SRC / "osm.json"))["elements"]}.values())
tags = lambda e: e.get("tags", {})  # noqa: E731
CITY = unary_union([Polygon(np.reshape(r, (-1, 2)) / 10).buffer(0) for f in load("osm/boundary.json")["features"] for r in f["g"]])
cx, cy = to_sp([-78.522, -78.4985, -78.4985, -78.522], [38.0265, 38.0265, 38.0525, 38.0525])   # UVABOX in build_data.py
DONE = CITY.union(Polygon(np.column_stack([cx, cy]) - ORIGIN))
US29 = unary_union([LineString(sp(e["geometry"])) for e in EL if e["type"] == "way" and tags(e).get("name") == "Seminole Trail" and tags(e).get("highway") == "trunk"])
road = unary_union([LineString(sp(e["geometry"])) for e in EL if e["type"] == "way" and tags(e).get("name") == "Airport Road" and tags(e).get("highway")])
field = unary_union([osm_area(e) for e in EL if tags(e).get("aeroway") == "aerodrome"])
turn = nearest_points(US29, road)[0].y          # where Airport Road leaves US 29
STRIP = unary_union([US29.intersection(box(-20000, -20000, 20000, turn)).buffer(HALF), road.buffer(1500), field.buffer(300)]).difference(DONE)
STRIP = max(polys(STRIP.buffer(-60).buffer(60)), key=lambda p: p.area)
river = unary_union([LineString(sp(e["geometry"])) for e in EL if e["type"] == "way" and tags(e).get("waterway") == "river" and tags(e).get("name") == "Rivanna River"])
east = max(polys(box(*PANTOPS).difference(DONE).difference(river.buffer(1))), key=lambda p: p.area)
east = max(polys(east.buffer(-60).buffer(60)), key=lambda p: p.area)
south_side = max(polys(Polygon(SOUTH).difference(DONE).buffer(-60).buffer(60)), key=lambda p: p.area)
rest = lambda corners, *cut: max(polys(shapely.difference(Polygon(corners), unary_union([DONE, *cut])).buffer(-60, join_style="mitre").buffer(60, join_style="mitre")), key=lambda p: p.area)  # noqa: E731
rivers = unary_union([LineString(sp(e["geometry"])) for e in EL if e["type"] == "way" and tags(e).get("waterway") == "river" and "Rivanna River" in tags(e).get("name", "")])
west_side = rest(WEST, STRIP, south_side)
north_east = rest(EAST, STRIP, east, rivers.buffer(1))
hills = rest(HILLS, east, south_side)
forest = rest(FOREST, STRIP, north_east, rivers.buffer(1))
key_west = rest(KEY_WEST, north_east, east, forest, rivers.buffer(1))
farmington = rest(FARMINGTON, west_side)
AREAS = [("route-29", "Route 29", STRIP), ("pantops", "Pantops", east), ("south", "5th Street and Avon Street", south_side),
         ("west", "Ivy Road and Hydraulic Road", west_side), ("north-east", "Rio Road East", north_east), ("monticello", "Monticello and Broadway Street", hills),
         ("forest-lakes", "Forest Lakes and Proffit Road", forest), ("key-west", "Key West and Stony Point Road", key_west),
         ("farmington", "Farmington and Garth Road", farmington)]
AREA = unary_union([a for _, _, a in AREAS])
NEAR, OLD = AREA.buffer(500), DONE.buffer(500)          # features reach a little past what is built, as in build_data.py
OUTSIDE = NEAR.difference(OLD)
for a in (AREA, NEAR, OLD, OUTSIDE):
    shapely.prepare(a)
for _, n, a in AREAS:
    print(n, round(a.area / 27878400, 2), "sq mi", [round(v) for v in a.bounds])

# ---------- terrain: the same grid, larger on every side ----------
def covers(what, west, south, east, north):
    """Past the edge of a download the nearest value would be read, and it would look like a real one."""
    x0, y0, x1, y1 = AREA.buffer(500).bounds + np.tile(ORIGIN, 2)
    assert west <= x0 and south <= y0 and x1 <= east and y1 <= north, f"the {what} download does not reach the whole area: change X0 to Y1 in fetch_county.py"


with rasterio.open(SRC / "dem.tif") as ds:
    dem, t0 = ndi.uniform_filter(ds.read(1).astype(float) * 3937 / 1200, 3), ds.transform
    covers("terrain", *ds.bounds)


def ground(x, y):
    return ndi.map_coordinates(dem, [(np.asarray(y) + ORIGIN[1] - t0.f) / t0.e - 0.5, (np.asarray(x) + ORIGIN[0] - t0.c) / t0.a - 0.5], order=1, mode="nearest")


step = g["step"]
north = math.ceil((AREA.bounds[3] + 2500) / 500) * 500
# The city's own posts, from its survey as in build_data.py. Those in terrain.json may be set to the streets already (fine_ground.py),
# and a second run would start from them.
with rasterio.open(SRC.parent / "dem.tif") as ds:
    own_dem, t1 = ndi.uniform_filter(ds.read(1).astype(float) * 3937 / 1200, 3), ds.transform
px, py = np.meshgrid(END["west"] + np.arange(END["cols"]) * step + ORIGIN[0], END["north"] - np.arange(END["rows"]) * step + ORIGIN[1])
old = np.rint(ndi.map_coordinates(own_dem, [(py - t1.f) / t1.e - 0.5, (px - t1.c) / t1.a - 0.5], order=1, mode="nearest") * 10) / 10
seam = np.abs(ground(g["west"] + np.arange(END["cols"]) * step, np.full(END["cols"], END["north"])) - old[0])
print("terrain seam, ft: median", round(float(np.median(seam)), 2), "worst", round(float(seam.max()), 2))
west = min(END["west"], math.floor((AREA.bounds[0] - 2500) / 500) * 500)
side = round((END["west"] - west) / step)
cols = max(side + END["cols"], math.ceil((AREA.bounds[2] + 2500 - west) / 500) * round(500 / step) + 1)
extra = round((north - END["north"]) / step)
south = min(END["north"] - (len(old) - 1) * step, math.floor((AREA.bounds[1] - 2500) / 500) * 500)
X, Y = np.meshgrid(west + np.arange(cols) * step, north - np.arange(round((north - south) / step) + 1) * step)
own = np.s_[extra:extra + len(old), side:side + old.shape[1]]          # the city's own posts
# Far from the walk only the far hills show. A post every 400 ft, joined by straight lines, keeps the file small.
coarse = round(400 / step)
far = shapely.distance(AREA.union(DONE).simplify(50), shapely.points(X, Y)) > 2200
Z = ground(X, Y)
Z[own] = old
assert Y.min() + ORIGIN[1] > t0.f + t0.e * dem.shape[0], "the terrain download does not reach the south edge: change Y0 in fetch_county.py"
r, c = np.indices(Z.shape) / coarse
smooth = ndi.map_coordinates(Z[::coarse, ::coarse], [r, c], order=1, mode="nearest")
added = np.ones(Z.shape, bool)
added[own] = False
Z = np.where(far & added, smooth, Z)
# Where the ground was moved after 2015, for a shopping centre or a street of new houses, the survey of 2024 has it. A
# change under 1 ft is left out, and from 3 ft it counts in full. It fades out over 150 ft towards the city line.
SURVEY24 = [np.load(f) for f in sorted((RAW / "county24").glob("*.npz"))]
MOVED = np.zeros(Z.shape)
if SURVEY24:
    total, count = np.zeros((len(Z) * step // 10, cols * step // 10)), np.zeros((len(Z) * step // 10, cols * step // 10))
    low = north - (len(Z) - 1) * step
    for d in SURVEY24:                       # cells of 10 ft, from the south-west corner of the grid
        a, b = d["at"][1] - low // 10, d["at"][0] - west // 10
        h, w = d["count"].shape
        a0, b0, a1, b1 = max(a, 0), max(b, 0), min(a + h, total.shape[0]), min(b + w, total.shape[1])
        total[a0:a1, b0:b1] += d["total"][a0 - a:a1 - a, b0 - b:b1 - b]
        count[a0:a1, b0:b1] += d["count"][a0 - a:a1 - a, b0 - b:b1 - b]
    # Two cells each way from every post.
    around = lambda v: ndi.uniform_filter(np.pad(v, 2), 4, mode="constant", origin=0)[2:-2, 2:-2][::step // 10, ::step // 10] * 16  # noqa: E731
    n, t = around(count)[::-1], around(total)[::-1]
    n, t = (np.pad(v, ((max(0, len(Z) - len(v)), 0), (0, max(0, cols - v.shape[1]))))[-len(Z):, :cols] for v in (n, t))
    seen = n >= 4
    D = np.where(seen, t / np.maximum(n, 1) - ground(X, Y), 0)
    # Under a new roof there is no ground to see: it is as high as beside it. Past the last square read, nothing is known.
    known = np.pad(ndi.binary_closing(np.pad(seen, 8), np.ones((3, 3)), 6), 1)[9:-9, 9:-9]
    D = np.where(known, D[tuple(ndi.distance_transform_edt(~seen, return_distances=False, return_indices=True))], 0)
    D *= np.clip(ndi.distance_transform_edt(known) / 3, 0, 1)
    part, _ = ndi.label(np.abs(D) > 1)       # a post or two on their own are a ditch or a wall that one survey hit and the other missed
    D[(np.bincount(part.ravel()) < 4)[part] | (np.abs(D) > 60)] = 0
    calm = ndi.median_filter(D, 7)           # a tank or a roof that the survey took for ground, and the posts beside it
    D = np.where(ndi.binary_dilation(D - calm > 15, iterations=2), calm, D)
    inside = shapely.contains_xy(AREA.buffer(200), X, Y)
    fade = np.zeros(Z.shape)
    fade[inside] = np.clip(shapely.distance(DONE, shapely.points(X[inside], Y[inside])) / 150, 0, 1)
    MOVED = D * np.clip((np.abs(D) - 1) / 2, 0, 1) * fade
    Z = np.where((fade > 0) & (np.abs(MOVED) > 0.05) | (fade == 1) & ~far, ground(X, Y) + MOVED, Z)
    print("ground moved since 2015:", int((np.abs(MOVED) > 1).sum()), "posts of", int((seen & inside).sum()), "seen, by", round(float(MOVED.min()), 1), "to", round(float(MOVED.max()), 1), "ft")


def drawn(x, y):
    """The ground as the walk draws it: the survey of 2015, and what was moved since."""
    return ground(x, y) + ndi.map_coordinates(MOVED, [(north - np.asarray(y)) / step, (np.asarray(x) - west) / step], order=1, mode="nearest")


whole = np.rint(Z * 10).astype(int)
g.update(west=west, north=north, rows=len(whole), cols=cols)
TERRAIN["min_ft"], TERRAIN["max_ft"] = round(float(Z.min()), 1), round(float(Z.max()), 1)
# After the first of a row, each value is the difference from the one before it: half the size to download.
TERRAIN["values"], TERRAIN["differences"] = np.diff(whole, axis=1, prepend=0).tolist(), 1
TERRAIN.pop("fit", None)  # fine_ground.py sets the posts at streets again
dump("layers/terrain.json", TERRAIN)

# ---------- buildings ----------
before = shapely.STRtree([Polygon(np.reshape(r[0], (-1, 2)) / 10).buffer(0) for p in PACKS.values() for t in p.values() for b in t["b"] for r in b[5]])
stands = lambda g, tree, share: sum(tree.geometries[i].intersection(g).area for i in tree.query(g, "intersects")) > share * g.area  # noqa: E731
B = []
for f in json.load(open(SRC / "buildings.json")):
    g = MultiPolygon([p for p in polys(esri(f["g"])) if p.area > 30])
    if g.is_empty or not state_outline_wins(f["a"]["FIPS"], ALBEMARLE, AREA.contains(g.representative_point()), stands(g, before, 0.25)):
        continue
    B.append(dict(g=g, id=f"VGIN {f['a']['OBJECTID']}", kind="Virginia statewide building outline (VGIN)", name="", osm="", levels=0, h=0, hs=0))
place = lambda b: next((k for k, (_, _, a) in enumerate(AREAS) if a.contains(b["g"].representative_point())), 0)  # noqa: E731
B.sort(key=lambda b: (place(b), *np.round(b["g"].bounds, 1)))   # the State's own numbers change with each release
n_state = len(B)
tree = shapely.STRtree([b["g"] for b in B])
extra = []
for e in EL:
    t = tags(e)
    if "building" not in t or e["type"] == "node" or t["building"] in ("no", "roof", "construction", "ruins"):
        continue
    what = "terminal" if t.get("aeroway") == "terminal" else "cinema" if t.get("amenity") == "cinema" else "hotel" if t.get("tourism") in ("hotel", "motel") else t["building"]
    g = osm_area(e)
    if g.area < 100 or not AREA.contains(g.representative_point()):
        continue
    hits = [(B[i]["g"].intersection(g).area, B[i]["g"].area, i) for i in tree.query(g, "intersects")]
    wins, i = mapped_outline(g.area, hits, lambda: stands(g, before, 0.25))
    if wins == "tag":      # the same building: OpenStreetMap says what it is
        B[i].update(name=B[i]["name"] or t.get("name", ""), osm=what, levels=number(t.get("building:levels")), museum=t.get("tourism") == "museum")
        if number(t.get("height")):
            B[i].update(h=number(t["height"]) * 3.28084, hs=3)
    elif wins == "add":
        extra.append(dict(g=MultiPolygon(polys(g)), id=f"OpenStreetMap {e['type']}/{e['id']}", kind="OpenStreetMap building outline", name=t.get("name", ""), osm=what,
                          levels=number(t.get("building:levels")), h=number(t.get("height")) * 3.28084, hs=3 if number(t.get("height")) else 0,
                          addr=" ".join(filter(None, [t.get("addr:housenumber"), t.get("addr:street")]))))
taken = []
for b in sorted(extra, key=lambda b: -b["g"].area):     # OpenStreetMap maps some buildings twice: keep the larger
    if not taken or not stands(b["g"], shapely.STRtree(taken), 0.5):
        taken.append(b["g"])
        B.append(b)
print("buildings", n_state, "from the State +", len(B) - n_state, "from OpenStreetMap")
n_county = len(B)

# In the city, the City's outlines leave out some buildings that stand: parking decks, a school, storage buildings, sheds.
# left_out.json has a spot in each. The outline comes from OpenStreetMap, or else from Overture Maps.
import pyarrow.parquet as pq  # noqa: E402
OV = pq.read_table(SRC / "ov.parquet", columns=["id", "height", "num_floors", "geometry"]).to_pylist()
og = shapely.transform(shapely.from_wkb([r["geometry"] for r in OV]), lambda a: np.column_stack(to_sp(a[:, 0], a[:, 1])) - ORIGIN)
ot = shapely.STRtree(og)
EB = [e for e in EL if "building" in tags(e) and e["type"] != "node"]
eg = [osm_area(e) for e in EB]
et = shapely.STRtree(eg)
for spot in json.load(open(Path(__file__).with_name("left_out.json")))["spots"]:
    q, found = Point(spot), None
    for i in et.query(q, "within"):
        if not stands(eg[i], before, 0.4):
            e, t = EB[i], tags(EB[i])
            found = dict(g=eg[i], id=f"OpenStreetMap {e['type']}/{e['id']}", kind="OpenStreetMap building outline", name=t.get("name", ""), osm="parking" if t.get("amenity") == "parking" else t["building"], shop="shop" in t or t.get("amenity") in ("bank", "fuel", "car_wash"),
                         tag="amenity" if t["building"] != "parking" and t.get("amenity") == "parking" else "", levels=number(t.get("building:levels")), h=number(t.get("height")) * 3.28084, hs=3 if number(t.get("height")) else 0)
    for i in ot.query(q, "within"):
        if not found and not stands(og[i], before, 0.4):
            found = dict(g=og[i], id=f"Overture Maps {OV[i]['id']}", kind="Overture Maps building outline", name="", osm="", levels=0, h=0, hs=0)
    if not found:
        print("left out: no outline at", spot)
        continue
    g = found["g"].difference(unary_union([before.geometries[i] for i in before.query(found["g"], "intersects")]).buffer(0.2))
    g = MultiPolygon([p for p in polys(g) if p.area > 100])
    if g.is_empty or any(g.intersection(b["g"]).area > 0.25 * g.area for b in B[n_county:]):
        print("left out: covered at", spot)
        continue
    B.append(dict(found, g=g, city=True))
print("buildings that the City leaves out", len(B) - n_county)

# Heights. The laser survey measures the roof itself, so it goes first.
roofs.SURVEY = SRC / "lidar2015.npz"
P15 = roofs.Points(*roofs.survey2015(np.concatenate([shapely.get_coordinates(b["g"]) for b in B])))
roofs.SURVEY = RAW / "lidar2015.npz"
C15 = roofs.Points(*roofs.survey2015(np.empty((0, 2))))


def under_trees(poly, points):
    """The height above sea level of a roof under trees. The laser cannot pass a roof, so the lowest points inside the outline
    lie on it. On 8,000 roofs that stand clear, this is within 3 ft of the usual way 99 times in 100."""
    p, c = points.near(poly.buffer(14).bounds)
    ground = p[(c[:, 0] == 2) & shapely.contains_xy(poly.buffer(14), p[:, 0], p[:, 1]), 2]
    inner = poly.buffer(-2.5)
    if len(ground) < 5 or inner.area < 120:
        return None
    p = p[shapely.contains_xy(inner, p[:, 0], p[:, 1]) & ~np.isin(c[:, 0], (7, 18))]
    cell = np.floor(p[:, 0] / 5).astype(int) * 100000 + np.floor(p[:, 1] / 5).astype(int)
    p, cell = p[np.lexsort((p[:, 2], cell))], np.sort(cell)
    _, first, n = np.unique(cell, return_index=True, return_counts=True)
    low = p[first[n > 1], 2]
    up = low[low > np.median(ground) + 6]
    if len(low) < 6 or len(low) * 25 < inner.area / 2 or len(up) < 0.55 * len(low) or np.subtract(*np.percentile(up, [85, 15])) > 12:
        return None                          # nothing stands there, or too little was seen of it
    return float(np.median(up))


for b in B:
    r = b.get("city") and roofs.roof(b["g"], C15) or roofs.roof(b["g"], P15)
    top = float(np.median(r[1][:, 2])) if r else b.get("city") and under_trees(b["g"], C15)
    if top:
        c = np.mean([c for p in b["g"].geoms for c in np.asarray(p.exterior.coords)[:-1]], 0)
        h = top - float(drawn([c[0]], [c[1]])[0])
        if 7 < h < 300 and not tree_over_shed(b["levels"], b["g"].area, h):
            b.update(h=h, hs=5)
# The survey of 2024 goes before it, wherever a square of it was read (county_survey.py).
if SURVEY24:
    P24, new = roofs.Points(np.concatenate([d["p"] for d in SURVEY24]), np.concatenate([d["c"] for d in SURVEY24])), collections.Counter()
    for b in B:
        if b.get("city") and b["hs"] == 5:
            continue
        r = roofs.roof(b["g"], P24)
        top = float(np.median(r[1][:, 2])) if r else under_trees(b["g"], P24)
        if top:
            c = np.mean([c for p in b["g"].geoms for c in np.asarray(p.exterior.coords)[:-1]], 0)
            h = top - float(drawn([c[0]], [c[1]])[0])
            if 7 < h < 300 and not tree_over_shed(b["levels"], b["g"].area, h):
                new["found" if not b["h"] or b["hs"] != 5 else "changed" if abs(h - b["h"]) > 8 else "same"] += 1
                b.update(h=h, hs=1)
    print("survey of 2024:", dict(new))
for b in B:
    for i in ot.query(b["g"].representative_point(), "intersects"):
        if not b["h"] and (OV[i]["height"] or 0) * 3.28084 >= 3:      # one is given as 0.8 ft
            b.update(h=OV[i]["height"] * 3.28084, hs=4)
        if not b["levels"] and OV[i]["num_floors"]:
            b["levels"] = OV[i]["num_floors"]
# A parking deck that is level with the street on one side has no height over the ground in its middle. It stays a parking lot.
B = [b for b in B if b["h"] or not b.get("city")]
print("buildings that the City leaves out, with a height", len(B) - n_county)
print("heights", collections.Counter(H["sources"][b["hs"]] or "none" for b in B))

# ---------- parcels and addresses ----------
P = collections.defaultdict(list)
for f in json.load(open(SRC / "parcels.json")):
    if f["a"]["FIPS"] == ALBEMARLE and f["a"]["PARCELID"]:
        P[f["a"]["PARCELID"].strip()].append(esri(f["g"]))
P = {k: unary_union(v).intersection(NEAR).difference(DONE) for k, v in sorted(P.items())}
P = {k: v for k, v in P.items() if v.area > 1 and AREA.intersects(v)}
known = {p[0] for q in PACKS.values() for t in q.values() for p in t["p"]}
assert not known & set(P), "a county parcel number is also a city one"
pk = list(P)
pt = shapely.STRtree([P[k] for k in pk])
owner = []
for b in B:
    a = [(P[pk[j]].intersection(b["g"]).area, j) for j in pt.query(b["g"], "intersects")]
    owner.append(pk[max(a)[1]] if a else "")
main = {}
for i, k in enumerate(owner):
    if k and (k not in main or B[i]["g"].area > B[main[k]]["g"].area):
        main[k] = i
spots, seen = [], set()
for f in json.load(open(SRC / "addresses.json")):
    full = re.sub(r"\s+(UNIT|APT|STE|SUITE|BLDG|LOT|#)\b.*$", "", " ".join((f["a"]["FULLADDR"] or "").upper().split()))
    q = Point(f["g"]["x"] - ORIGIN[0], f["g"]["y"] - ORIGIN[1])
    if f["a"]["FIPS"] == ALBEMARLE and re.match(r"[1-9]", full) and full not in seen and AREA.contains(q):
        seen.add(full)
        j = pt.query(q, "intersects")
        spots.append((titled(full), q, pk[j[0]] if len(j) else ""))
spots.sort(key=lambda s: (s[0].split(" ", 1)[-1], number(s[0])))
at = collections.defaultdict(list)
for n, (name, q, k) in enumerate(spots):
    at[k].append(name)
st = shapely.STRtree([s[1] for s in spots])
for i, b in enumerate(B):
    inside = sorted((spots[j][0] for j in st.query(b["g"], "intersects")), key=number)
    # The address point in the outline, or the only one of the lot for the lot's largest building. Never a guess between two.
    b["addr"] = inside[0] if inside else at[owner[i]][0] if owner[i] and main[owner[i]] == i and len(at[owner[i]]) == 1 else titled(b.get("addr", ""))

# The lot, the use and the address of a building that the City leaves out come from the City's own parcels and address points.
lots = [(Polygon(np.reshape(r[0], (-1, 2)) / 10).buffer(0), p[0]) for q in PACKS.values() for t in q.values() for p in t["p"] if p[2] != "TAX" for r in p[3]]
lt, own = shapely.STRtree([g for g, _ in lots]), [(Point(x / 10, y / 10), n, k) for n, x, y, k in ADDR["addresses"]]
ct, biggest, theirs = shapely.STRtree([q for q, _, _ in own]), collections.Counter(), {}
size = {b[0]: sum(Polygon(np.reshape(r[0], (-1, 2)) / 10).area for r in b[5]) for q in PACKS.values() for t in q.values() for b in t["b"]}
# A condominium is drawn by its size and by the businesses in it, because that word on a record says only who owns it.
condos, feet = collections.defaultdict(list), {r[0]: r[1] for r in H["rows"]}
for row, k, _, _ in F["structures"]:
    if "condo" in F["uses"][F["parcels"][k][7]].lower():
        condos[k].append(row)
if condos:
    want = {row for rows in condos.values() for row in rows}
    shape = {b[0]: shapely.union_all([Polygon(np.reshape(r[0], (-1, 2)) / 10).buffer(4) for r in b[5]]) for q in PACKS.values() for t in q.values() for b in t["b"] if b[0] in want}
    stood, tagged = [Point(x / 10, y / 10) for x, y, *_ in SIGNS["signs"]], [s[3] for s in SIGNS["signs"]]
    sg = shapely.STRtree(stood)
    for k, rows in condos.items():
        lot, big = F["parcels"][k], max(rows, key=lambda r: size.get(r, 0))
        lot[6] = F["fronts"].index(condominium(F["uses"][lot[7]], size.get(big, 0), feet.get(big, 0), [tagged[j] for r in rows if r in shape for j in sg.query(shape[r], "intersects")]))
        lot[3] = unit_storeys(F["uses"][lot[7]], lot[3], feet.get(big, 0))
    print("condominiums drawn as", collections.Counter(F["fronts"][F["parcels"][k][6]] for k in condos))
for row, k, first, _ in F["structures"]:
    lot = F["parcels"][k]
    biggest[lot[0]] = max(biggest[lot[0]], size.get(row, 0))
    if first:
        theirs[lot[0]] = F["fronts"][lot[6]]
for i, b in enumerate(B[n_county:], n_county):
    on = collections.Counter()
    for j in lt.query(b["g"], "intersects"):
        on[lots[j][1]] += lots[j][0].intersection(b["g"]).area
    owner[i] = max(on, key=on.get) if on else ""
    b.update(first=not owner[i] or b["g"].area > biggest[owner[i]], front="shop" if b.get("shop") else owner[i] and theirs.get(owner[i]), addr=min((own[j][1] for j in ct.query(b["g"], "intersects")), key=number, default=""))
ADDR["addresses"] += [[n, round(q.x * 10), round(q.y * 10), k] for n, q, k in spots]
dump("walk/addresses.json", ADDR)

# ---------- fronts: what OpenStreetMap says a building is, and how it is drawn ----------
USE = [(osm_area(e), tags(e)["landuse"]) for e in EL if tags(e).get("landuse") in ("retail", "commercial", "industrial", "residential") and e["type"] != "node"]
ut = shapely.STRtree([u[0] for u in USE])
KIND = dict(shop="retail supermarket kiosk", office="commercial office", industrial="industrial warehouse garages parking hangar cinema", outbuilding="shed garage carport service greenhouse barn stable farm_auxiliary cabin",
            civic="university college school church public civic hospital library chapel fire_station government terminal", apartment="dormitory apartments hotel residential", house="house detached terrace semidetached_house")
KIND = {w: k for k, v in KIND.items() for w in v.split()}      # a cinema is a tall hall with few windows, as a warehouse is


def index(table, v):
    if v not in table:
        table.append(v)
    return table.index(v)


for i, b in enumerate(B):
    area, k = b["g"].area, owner[i]
    land = min(((USE[j][0].area, USE[j][1]) for j in ut.query(b["g"].representative_point(), "intersects")), default=(0, ""))[1]
    cls = "outbuilding" if area < 500 else KIND.get(b["osm"]) or b.get("front") or ("house" if b.get("museum") else "shop" if land == "retail" else "office" if land == "commercial" else "industrial" if land == "industrial"
                                                                 else "house" if area < 4500 else "apartment" if land == "residential" else "other")
    F["parcels"].append([k, "", index(F["styles"], "Church" if b["osm"] in ("church", "chapel") else ""), b["levels"], 0, 0, F["fronts"].index(cls),
                         index(F["uses"], f"OpenStreetMap {b.get('tag') or dict(terminal='aeroway', cinema='amenity').get(b['osm'], 'building')}={b['osm']}" if b["osm"] not in ("", "yes") else ""), b["addr"], "", "", b["name"]])
    F["structures"].append([N0 + i + 1, len(F["parcels"]) - 1, int(b["first"] if b.get("city") else not k or main[k] == i or b["osm"] in ("house", "terrace", "apartments", "retail")), 100])
dump("walk/fronts.json", F)
H["rows"] += [[N0 + i + 1, round(b["h"], 1), b["hs"]] for i, b in enumerate(B) if b["h"]]
dump("walk/heights.json", H)

# ---------- walk tiles ----------
span = lambda lo, hi: range(math.floor(lo / TILE), math.floor(hi / TILE) + 1)  # noqa: E731


def tile(a, d):
    pack = PACKS.setdefault(f"{a // 4}_{d // 4}.json", {})
    return pack.setdefault(f"{a}_{d}", dict(tile=[a, d], b=[], p=[], c=1))


for a in span(AREA.bounds[0], AREA.bounds[2]):
    for d in span(AREA.bounds[1], AREA.bounds[3]):
        if AREA.intersects(box(a * TILE, d * TILE, (a + 1) * TILE, (d + 1) * TILE)):
            tile(a, d)
for i, b in enumerate(B):
    c, row = b["g"].centroid, N0 + i + 1
    a, d = math.floor(c.x / TILE), math.floor(c.y / TILE)
    tile(a, d)["b"].append([row, b["id"], "", H["sources"][b["hs"]], b["kind"], [rings(p) for p in b["g"].geoms if rings(p)]])
    if b["g"].area >= 450:
        m = np.asarray(b["g"].minimum_rotated_rectangle.exterior.coords)
        e1, e2 = m[1] - m[0], m[2] - m[1]
        e, l, w = max((e1, np.hypot(*e1), np.hypot(*e2)), (e2, np.hypot(*e2), np.hypot(*e1)), key=lambda t: t[1])
        q = m[:4].mean(0)
        SKY["rows"].append([row, a, d, round(q[0]), round(q[1]), round(l / 2, 1), round(w / 2, 1), round(math.degrees(math.atan2(e[1], e[0]))) % 180])
dump("walk/skyline.json", SKY)
for k, lot in P.items():
    x0, y0, x1, y1 = lot.bounds
    for a in span(x0, x1):
        for d in span(y0, y1):
            rr = [rings(p, 0.3) for p in polys(lot.intersection(box(a * TILE, d * TILE, (a + 1) * TILE, (d + 1) * TILE))) if p.area > 1]
            if any(rr):
                tile(a, d)["p"].append([k, at[k][0] if len(at[k]) == 1 else "", "TAX", [r for r in rr if r]])
for name, pack in PACKS.items():
    if pack:
        dump("walk/tiles/" + name, pack)
    else:
        (DATA / "walk/tiles" / name).unlink(missing_ok=True)

# ---------- OpenStreetMap layers ----------
AIR = dict(runway=150, taxiway=50)   # ft wide where no width is mapped, as in style.mjs
ROADISH = set("motorway trunk primary secondary tertiary unclassified residential living_street motorway_link trunk_link primary_link secondary_link tertiary_link service track construction road busway raceway proposed".split())
KEEP = set("name ref highway oneway lanes surface width bridge tunnel layer service leisure sport landuse natural water waterway footway crossing area parking amenity aeroway".split())
L = collections.defaultdict(list)
# A street that crosses the line is cut there in both halves, and each half is rounded on its own. The walk joins
# streets only where the two ends are the same point, so an end here takes the city half's end of the same way.
CITY_ENDS = collections.defaultdict(list)
for k in ("streets", "sidewalks", "paths", "crossings"):
    for f in load(f"osm/{k}.json")["features"]:
        if not f.get("c") and f["kind"] == "line":
            CITY_ENDS[f["id"]] += [p for l in f["g"] for p in (l[:2], l[-2:])]
joined, apart = 0, []


def meet(e, l):
    """The line with each end that was cut at the city's edge moved (by an inch, or a few feet) to the city's half."""
    global joined
    for i in (0, len(l) - 2):
        x, y = l[i:i + 2]
        near = min(CITY_ENDS.get(f"way/{e['id']}", []), key=lambda p: math.dist(p, (x, y)), default=None)
        if near and math.dist(near, (x, y)) <= 60:
            l[i:i + 2] = near
            joined += 1
        elif OLD.boundary.distance(Point(x / 10, y / 10)) < 0.2:
            apart.append((e["id"], tags(e).get("name") or tags(e).get("highway"), x, y))
    return l




def add(key, e, kind, g, t=None):
    keep = {k: v for k, v in (t or tags(e)).items() if k in KEEP or k.startswith(("sidewalk", "cycleway", "crossing", "lanes:", "turn:lanes"))}
    if not re.fullmatch(r"[\d.]+", keep.get("width", "1")):
        del keep["width"]
    L[key].append(dict(id=f"{e['type']}/{e['id']}", tags=keep, kind=kind, g=g, c=1))


def add_area(key, e, tol, least, t=None):
    for p in polys(osm_area(e).intersection(OUTSIDE)):
        if p.area > least:
            add(key, e, "area", rings(p, tol), t)


for e in EL:
    t = tags(e)
    hw, lei, nat = t.get("highway"), t.get("leisure"), t.get("natural")
    if e["type"] == "node":
        key = dict(crossing="crossings", traffic_signals="signals").get(hw)
        if key and OUTSIDE.contains(Point(sp([e])[0])):
            add(key, e, "point", [round(v * 10) for v in sp([e])[0]])
        continue
    if e["type"] == "way" and hw and e.get("geometry"):
        if hw in ("corridor", "elevator", "bus_stop", "rest_area") or t.get("tunnel") in ("yes", "building_passage") or t.get("indoor") == "yes":
            continue
        if t.get("area") == "yes":
            add_area("parks", e, 0.15, 40, dict(t, surface=t.get("surface", "concrete"), leisure="plaza"))
            continue
        fw = t.get("footway")
        key = "crossings" if fw == "crossing" else "sidewalks" if fw == "sidewalk" else "streets" if hw in ROADISH or hw == "pedestrian" and t.get("name") else "paths"
        gs = [flat(l.coords) for l in lines(LineString(sp(e["geometry"])).intersection(OUTSIDE))]
        gs = [meet(e, x) for x in gs if len(x) >= 4]
        if gs:
            add(key, e, "line", gs)
        continue
    if t.get("aeroway") == "apron" or t.get("aeroway") in AIR and t.get("area") == "yes":     # an outline, not a middle line
        add_area("aeroway", e, 0.3, 200)
    elif t.get("aeroway") in AIR and e.get("geometry"):
        for l in lines(LineString(sp(e["geometry"])).intersection(OUTSIDE)):
            add("aeroway", e, "line", [flat(l.coords)])
    elif t.get("waterway") in ("river", "stream") and e.get("geometry") and not t.get("tunnel"):
        for l in lines(LineString(sp(e["geometry"])).intersection(OUTSIDE)):
            add("water", e, "line", [flat(l.coords)])
    elif t.get("amenity") == "parking" and t.get("parking", "surface") == "surface":
        add_area("parking", e, 0.3, 200)
    else:
        key = "pools" if lei == "swimming_pool" and t.get("location") != "indoor" else "parks" if lei in ("park", "playground", "pitch", "garden", "nature_reserve") else dict(sand="sand", water="water").get(nat)
        if key:
            add_area(key, e, 0.4, 50)
refs = [r for r in M["osm"]["layers"] if r["key"] not in ("parking", "aeroway")] + [dict(path="data/osm/parking.json", key="parking", label="Parking lots outside the city"),
                                                                                    dict(path="data/osm/aeroway.json", key="aeroway", label="Airport runway, taxiways and aprons")]
for r in refs:
    rel = f"osm/{r['key']}.json"
    doc = load(rel) if (DATA / rel).exists() else dict(features=[])
    doc["features"] = [f for f in doc["features"] if not f.get("c")] + L[r["key"]]
    r.update(bytes=dump(rel, doc), count=len(doc["features"]))
M["osm"]["layers"] = refs
print("OpenStreetMap", {k: len(v) for k, v in L.items()})
print("cut at the city's edge:", joined, "ends joined,", len(apart), "with no city half", apart[:12])

for e in EL:
    t = tags(e)
    n, kd = " ".join(t.get("name", "").split()), sign_kind(t)
    if not n or not kd or personal(n, kd):
        continue
    q = Point(sp([e])[0]) if e["type"] == "node" else osm_area(e).representative_point()
    if not q.is_empty and AREA.contains(q):
        SIGNS["signs"].append([round(q.x * 10), round(q.y * 10), n, kd, f"{e['type']}/{e['id']}"])
dump("walk/signs.json", SIGNS)

# ---------- tree crowns, found as in build_data.py ----------
C = 3.0
chm = np.load(SRC / "chm.npy").astype("f4") * 3.28084
x0, y1 = CROWNS_X0 + ORIGIN[0], CROWNS_Y1 + ORIGIN[1]
covers("tree", x0, y1 - chm.shape[0] * C, x0 + chm.shape[1] * C, y1)
tr, shape = from_origin(CROWNS_X0, CROWNS_Y1, C, C), chm.shape
mask = lambda gs: rasterize(((g, 1) for g in gs), shape, transform=tr, dtype="uint8").astype(bool)  # noqa: E731
road = [LineString(np.reshape(l, (-1, 2)) / 10).buffer(20 if f["tags"]["highway"] in ("trunk", "primary", "secondary") else 7 if f["tags"]["highway"] in ("service", "track") else 13)
        for f in L["streets"] for l in f["g"]]
built = mask([b["g"] for b in B])
hard = mask(road + [Polygon(np.reshape(f["g"][0], (-1, 2)) / 10).buffer(1) for f in L["parking"] if f["g"]] +
            [LineString(np.reshape(l, (-1, 2)) / 10).buffer((number(f["tags"].get("width")) * 3.28084 or AIR[f["tags"]["aeroway"]]) / 2) for f in L["aeroway"] if f["kind"] == "line" for l in f["g"]] +
            [Polygon(np.reshape(f["g"][0], (-1, 2)) / 10) for f in L["aeroway"] if f["kind"] == "area"])
clear = ndi.distance_transform_edt(~built).astype("f4") * C
chm[clear < 4] = 0
s = ndi.gaussian_filter(chm, 1.1)
top = np.zeros(shape, bool)
for r, lo, hi in ((2, 13, 26), (3, 26, 46), (4, 46, 66), (5, 66, 999)):
    top |= (s >= lo) & (s < hi) & (s >= ndi.maximum_filter(s, 2 * r + 1))
top &= mask([AREA.buffer(150).difference(DONE.buffer(150))])
ti, tj = np.nonzero(top)
order = np.argsort(-s[ti, tj], kind="stable")
used, crowns = np.zeros(shape, bool), []
for i, j in zip(ti[order].tolist(), tj[order].tolist()):
    if used[max(0, i - 2):i + 3, max(0, j - 2):j + 3].any():
        continue
    used[i, j] = True
    h, rad = float(s[i, j]) * 1.06, 0.0
    for di, dj in ((0, 1), (1, 1), (1, 0), (1, -1), (0, -1), (-1, -1), (-1, 0), (-1, 1)):
        last, d = s[i, j], 0
        for q in range(1, 11):
            a, b = i + di * q, j + dj * q
            if not (0 <= a < shape[0] and 0 <= b < shape[1]) or s[a, b] < 0.5 * h or s[a, b] > last + 1.2:
                break
            last, d = min(last, s[a, b]), q
        rad += d * C * math.hypot(di, dj) + C / 2
    if hard[i, j]:                      # the crown hangs over the street: the trunk stands beside it
        i0, j0 = max(0, i - 5), max(0, j - 5)
        fi, fj = np.nonzero(~hard[i0:i + 6, j0:j + 6] & ~built[i0:i + 6, j0:j + 6])
        if not len(fi):
            continue
        q = np.argmin((fi + i0 - i) ** 2 + (fj + j0 - j) ** 2)
        i, j = int(fi[q]) + i0, int(fj[q]) + j0
    crowns.append([round((CROWNS_X0 + (j + 0.5) * C) * 10), round((CROWNS_Y1 - (i + 0.5) * C) * 10), round(h * 10), round(max(8, min(rad / 4, 60)) * 10), 0, round(min(60, float(clear[i, j])) * 10)])
CANOPY["rows"] += sorted(crowns)
# Columns, with each tree's east and north as the difference from the tree before it: a third less to download.
e, n, *rest = zip(*CANOPY["rows"])
dump("walk/canopy.json", dict(columns=[np.diff(e, prepend=0).tolist(), np.diff(n, prepend=0).tolist(), *rest], **{k: v for k, v in CANOPY.items() if k != "rows"}))
print("trees", len(crowns))

# ---------- the manifest ----------
for key, name, lon, lat, area in PLACES:
    x, y = to_sp(lon, lat)
    M["places"].append(dict(key=key, name=name, point=[round((x - ORIGIN[0]) * 10), round((y - ORIGIN[1]) * 10)], area=area))
M["city_rows"] = dict(END, left_out=[N0 + n_county + 1, N0 + len(B)])
M["areas"] = [dict(key=k, name=n, county="Albemarle County", bounds=[round(v) for v in a.bounds], outline=[flat(a.simplify(20).exterior.coords)]) for k, n, a in AREAS]
M["tiles"] = [dict(tile=t["tile"], file="tiles/" + name) for name, pack in sorted(PACKS.items()) for t in pack.values()]
M["tiles"].sort(key=lambda t: t["tile"])
M["counts"].update(buildings=N0 + len(B), parcels=END["parcels"] + len(P), tiles=len(M["tiles"]), trees=len(CANOPY["rows"]))
dump("walk/manifest.json", M, indent=1)
print("parcels", len(P), "addresses", len(spots), "tiles", len(M["tiles"]))
