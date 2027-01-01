"""Build data/ for the Charlottesville Walk from the downloaded sources (see SOURCES in SOURCES.md).

    python3 build/build_data.py <sources dir> <output dir>

Everything is written on one grid: Virginia State Plane South, NAD83, US survey feet (EPSG 2284) less
ORIGIN, integers in tenths of a foot. No owner name or owner address field is read.
Sales and values are in build/house_facts.py.
"""
import collections, json, math, re, sys, os
from pathlib import Path
import numpy as np, pyproj, rasterio, shapely
from shapely.geometry import Polygon, MultiPolygon, LineString, Point, box
from shapely.ops import unary_union, polygonize, linemerge
from scipy import ndimage as ndi
sys.path.insert(0, str(Path(__file__).parent))
from rules import keep_tags, tree_over_shed  # noqa: E402

SRC, OUT = Path(sys.argv[1]), Path(sys.argv[2])
ORIGIN = (11486000, 3901000)
TILE = 1000
DATE = "2026-12-28"
CITY_NOTICE = "City of Charlottesville GIS open data"
CITY_CREDIT = "City of Charlottesville, Virginia, Open Data (gisweb.charlottesville.org)"
UVA = (-78.522, 38.0265, -78.4985, 38.0525)      # grounds just outside the city line, drawn from OpenStreetMap
to_sp = pyproj.Transformer.from_crs(4326, 2284, always_xy=True).transform
ox, oy = ORIGIN
MINY = "minified"


def dump(rel, obj):
    p = OUT / rel
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(obj, separators=(",", ":"), ensure_ascii=False, allow_nan=False))
    return dict(path="data/" + rel, bytes=p.stat().st_size)


def city(name):
    return json.load(open(SRC / "city" / f"{name}.json"))


def esri_poly(g):
    """Esri rings to a valid shapely geometry on the local grid (even-odd)."""
    if not g or "rings" not in g:
        return None
    acc = None
    for r in sorted((np.asarray(r, float)[:, :2] - ORIGIN for r in g["rings"] if len(r) >= 4), key=lambda a: -abs(_area(a))):
        p = Polygon(r)
        p = p if p.is_valid else p.buffer(0)
        if p.is_empty:
            continue
        acc = p if acc is None else acc.symmetric_difference(p) if acc.intersects(p) else acc.union(p)
    return acc


def _area(a):
    x, y = a[:, 0], a[:, 1]
    return float(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1))) / 2


def polys(g):
    if g is None or g.is_empty:
        return []
    if g.geom_type == "Polygon":
        return [g]
    return [p for h in getattr(g, "geoms", []) for p in polys(h)]


def flat(coords):
    a = np.rint(np.asarray(coords)[:, :2] * 10).astype(int)
    keep = np.ones(len(a), bool)
    keep[1:] = (np.diff(a, axis=0) != 0).any(1)
    return a[keep].ravel().tolist()


def rings(p, tol=0.15):
    """[outer, ...holes] of one polygon in tenths."""
    q = p.simplify(tol)
    q = q if q.geom_type == "Polygon" and q.is_valid and not q.is_empty else p
    return [r for r in ([flat(q.exterior.coords)] + [flat(i.coords) for i in q.interiors if Polygon(i).area > 4]) if len(r) >= 8]


def feature(p, props, k, tol=0.15):
    return dict(id=k, p=props, g=rings(p, tol))


# ---------- OpenStreetMap ----------
OSM = json.load(open(SRC / "osm.json"))
EL = list({(e["type"], e["id"]): e for e in OSM["elements"]}.values())
STAMP = OSM["osm3s"]["timestamp_osm_base"]


def sp(pts):
    x, y = to_sp([p["lon"] for p in pts], [p["lat"] for p in pts])
    return np.column_stack([np.asarray(x) - ox, np.asarray(y) - oy])


def osm_area(e):
    if e["type"] == "way":
        g = e.get("geometry") or []
        if len(g) < 4 or e["nodes"][0] != e["nodes"][-1]:
            return None
        return Polygon(sp(g)).buffer(0)
    if e["type"] == "relation":
        o, i = [], []
        for m in e["members"]:
            if m.get("geometry") and len([p for p in m["geometry"] if p]) > 1:
                (i if m.get("role") == "inner" else o).append(LineString(sp([p for p in m["geometry"] if p])))
        if not o:
            return None
        a = unary_union(list(polygonize(unary_union(o))))
        return a.difference(unary_union(list(polygonize(unary_union(i))))) if i else a
    return None


def tags(e):
    return e.get("tags", {})


# ---------- the walk area: the city, and the University grounds beside it ----------
CITY = esri_poly(city("boundary")[0]["geometry"])
cx, cy = to_sp([UVA[0], UVA[2], UVA[2], UVA[0]], [UVA[1], UVA[1], UVA[3], UVA[3]])
UVABOX = Polygon(np.column_stack([np.asarray(cx) - ox, np.asarray(cy) - oy]))
AREA = CITY.union(UVABOX)
NEAR = AREA.buffer(500)
shapely.prepare(AREA); shapely.prepare(NEAR); shapely.prepare(CITY)
print("city bounds", [round(v) for v in CITY.bounds], "sq mi", round(CITY.area / 27878400, 2))

# ---------- terrain ----------
with rasterio.open(SRC / "dem.tif") as ds:
    dem = ds.read(1).astype(float) * 3937 / 1200
    t0 = ds.transform
dem = ndi.uniform_filter(dem, 3)
STEP = 50


def sample(img, tr, x, y):
    c, r = (np.asarray(x) + ox - tr.c) / tr.a - 0.5, (np.asarray(y) + oy - tr.f) / tr.e - 0.5
    return ndi.map_coordinates(img, [r, c], order=1, mode="nearest")


west, north, east, south = -11500, 13500, 13500, -10500
xs, ys = np.arange(west, east + 1, STEP), np.arange(north, south - 1, -STEP)
gx, gy = np.meshgrid(xs, ys)
Z = sample(dem, t0, gx, gy)
# River gorges and road cuts are left as measured; only the 30 ft mean of the posts is taken.
dump("layers/terrain.json", dict(crs="EPSG:2284", vertical_datum="NAVD88", grid=dict(west=west, north=north, step=STEP, cols=len(xs), rows=len(ys)),
     min_ft=round(float(Z.min()), 1), max_ft=round(float(Z.max()), 1), value_unit="tenths of a foot", values=np.rint(Z * 10).astype(int).tolist(),
     source="USGS 3D Elevation Program bare earth DEM, public domain"))
ground = lambda x, y: sample(dem, t0, x, y)  # noqa: E731

# ---------- structures ----------
B = []   # dict(poly, src, name, city height, address)
for f in city("structures"):
    a = f["attributes"]
    g = esri_poly(f["geometry"])
    g = MultiPolygon([p for p in polys(g) if p.area > 30]) if g is not None else None
    if g is None or g.is_empty:
        continue
    h = a.get("HeightFt")
    if h == 10 and g.area > 2500:
        h = None  # exactly 10 ft on a large new building reads as a placeholder: treated as not recorded
    B.append(dict(g=g, id=f"City BIN {a['BIN']}" if a.get("BIN") else f"City structure {a['OBJECTID']}", kind="City of Charlottesville structure outline",
                  h=float(h) if h else None, hs="City HeightFt" if h else None, name=(a.get("NAME") or "").strip().title(), addr=(a.get("ADDRESS") or "").strip()))
ct = shapely.STRtree([b["g"] for b in B])
n_city = len(B)
for e in EL:
    t = tags(e)
    if "building" not in t or e["type"] == "node" or t["building"] in ("no", "roof") and not t.get("name"):
        continue
    g = osm_area(e)
    if g is None or g.is_empty or g.area < 100 or e["id"] == 1042675571:  # the Rotunda: relation 4809573 has its courtyards
        continue
    c = g.representative_point()
    if not AREA.contains(c):
        continue
    hit = [i for i in ct.query(g, "intersects")]
    inter = sum(B[i]["g"].intersection(g).area for i in hit)
    if inter > 0.25 * g.area:
        # A City outline is already there: OpenStreetMap only lends it a name.
        best = max(hit, key=lambda i: B[i]["g"].intersection(g).area)
        if t.get("name") and not B[best]["name"]:
            B[best]["name"] = t["name"]
        lv = re.match(r"[\d.]+", t.get("building:levels", ""))
        if lv and inter > 0.6 * B[best]["g"].area:
            B[best]["levels"] = float(lv.group())
        continue
    if CITY.contains(c) and not UVABOX.contains(c):
        continue  # inside the city the City outline set decides what stands
    lv = re.match(r"[\d.]+", t.get("building:levels", ""))
    ht = re.match(r"[\d.]+", t.get("height", ""))
    B.append(dict(g=MultiPolygon(polys(g)), id=f"OpenStreetMap {e['type']}/{e['id']}", kind="OpenStreetMap building outline", h=float(ht.group()) * 3.28084 if ht else None,
                  hs="OpenStreetMap height" if ht else None, name=t.get("name", ""), addr=" ".join(filter(None, [t.get("addr:housenumber"), t.get("addr:street")])),
                  osm=t["building"], levels=float(lv.group()) if lv else 0))
# OpenStreetMap maps some buildings twice (a relation and its outline): keep the first.
tree = shapely.STRtree([b["g"] for b in B])
drop = set()
for i in range(n_city, len(B)):
    for j in tree.query(B[i]["g"], "intersects"):
        if n_city <= j < i and j not in drop and B[i]["g"].intersection(B[j]["g"]).area > 0.5 * min(B[i]["g"].area, B[j]["g"].area):
            drop.add(i)
B = [b for i, b in enumerate(B) if i not in drop]
print("structures", n_city, "City +", len(B) - n_city, "OpenStreetMap")

# Heights: the City's HeightFt, else the 2024 USGS lidar where its tile was read, else Overture's.
utm = pyproj.Transformer.from_crs(2284, 32617, always_xy=True).transform
ras = {}
for p in sorted((SRC / "ras").glob("*.npz")):
    ras[tuple(map(int, p.stem.split("_")))] = np.load(p)
lid = 0
if ras:
    cache = {k: (v["g"], np.fmax(v["v"], v["b"])) for k, v in ras.items()}
    for b in B:
        if b["h"]:
            continue  # the City measures nearer the eaves, about 8 ft under the lidar roof: do not mix the two
        c = b["g"].centroid
        ux, uy = utm(c.x + ox, c.y + oy)
        k = (int(ux // 1000), int(uy // 1000))
        if k not in cache:
            continue
        inner = b["g"].buffer(-4)
        if inner.is_empty:
            inner = b["g"]
        x0, y0, x1, y1 = inner.bounds
        px, py = np.meshgrid(np.arange(x0, x1 + 1, 3), np.arange(y0, y1 + 1, 3))
        m = shapely.contains_xy(inner, px, py)
        if m.sum() < 4:
            continue
        a, d = utm(px[m] + ox, py[m] + oy)
        ci, cj = (np.asarray(a) - k[0] * 1000).astype(int), (np.asarray(d) - k[1] * 1000).astype(int)
        ok = (ci >= 0) & (ci < 1000) & (cj >= 0) & (cj < 1000)
        if ok.sum() < 4:
            continue
        top = cache[k][1][cj[ok], ci[ok]] * 3937 / 1200
        top = top[np.isfinite(top)]
        if len(top) < 4:
            continue
        h = float(np.median(top)) - float(ground(np.array([c.x]), np.array([c.y]))[0])
        if 6 < h < 260 and not tree_over_shed(b.get("levels") or 0, b["g"].area, h):
            b["h"], b["hs"] = h, "2024 USGS lidar"
            lid += 1
if (SRC / "ov.parquet").exists():
    import pyarrow.parquet as pq
    T = pq.read_table(SRC / "ov.parquet", columns=["height", "num_floors", "geometry"]).to_pylist()
    T = [r for r in T if r["height"] or r["num_floors"]]
    if T:
        gs = shapely.from_wkb([r["geometry"] for r in T])
        gs = shapely.transform(gs, lambda a: np.column_stack(to_sp(a[:, 0], a[:, 1])) - ORIGIN)
        ot, used = shapely.STRtree(gs), 0
        for b in B:
            if b["h"]:
                continue
            c = b["g"].representative_point()
            for i in ot.query(c, "intersects"):
                if T[i]["height"]:
                    b["h"], b["hs"] = T[i]["height"] * 3.28084, "Overture Maps height"
                    used += 1
                    break
                if T[i]["num_floors"] and not b.get("levels"):
                    b["levels"] = T[i]["num_floors"]
        print("overture heights", used, "of", len(T))
print("heights:", collections.Counter(b["hs"] for b in B), "lidar", lid)

# ---------- parcels and the assessor ----------
P = {}
for f in city("parcels"):
    g = esri_poly(f["geometry"])
    if g is not None and not g.is_empty:
        k = str(f["attributes"]["GPIN"])
        P[k] = P[k].union(g) if k in P else g
rows = collections.defaultdict(list)
for f in city("base"):
    a = f["attributes"]
    rows[str(a["GPIN"])].append(a)
res = {f["attributes"]["ParcelNumber"]: f["attributes"] for f in city("res")}
com = collections.defaultdict(list)
for f in city("com"):
    com[f["attributes"]["ParcelNumber"]].append(f["attributes"])
FRONTS = ("house", "threedecker", "apartment", "shop", "office", "industrial", "civic", "outbuilding", "other")
CLS = [(r"church|school|college|fire station|library|museum|clubhouse|club|gymnasium|fraternal|armory|natatorium|governmental|theater|post office|recreation|health club|exempt", "civic"),
       (r"apartment|dormitory|group care|home for|convalescent|rooming|fraternity|hotel|motel|basement", "apartment"),
       (r"retail|restaurant|market|shopping|store|bank|bar/|barber|laundromat|multiple commercial|bed and b", "shop"),
       (r"office|hospital|medical|veterinary|mortuary|day care", "office"),
       (r"garage|warehouse|industrial|storage|parking structure|automotive|kennel|equipment", "industrial"),
       (r"single family|condo|duplex|triplex|quadplex|common area", "house"), (r"commercial", "shop")]


def klass(use, state):
    for rx, c in CLS:
        if re.search(rx, use or "", re.I):
            return c
    return "house" if state.startswith("1") else "apartment" if state.startswith("3") else "shop" if state.startswith("4") else "civic" if state.startswith("7") else "other"


def num(v):
    m = re.match(r"\s*([\d.]+)", str(v or ""))
    return float(m.group(1)) if m else 0


def assessor(gpin):
    rs = rows.get(gpin)
    if not rs:
        return None
    use = style = wall = roof = ""
    st = yr = 0
    for a in rs:
        pn = a["ParcelNumber"]
        c = sorted(com.get(pn, []), key=lambda c: -num(c["GrossArea"]))
        r = res.get(pn)
        if c and not (r and (r["Style"] or "").strip() and a["StateCode"].startswith("1")):
            c = c[0]
            use, st, yr = c["UseCode"] or "", max(st, num(c["NumberOfStories"])), yr or int(num(c["YearBuilt"]))
            break
        if r and (r["UseCode"] or "") not in ("Vacant Land", ""):
            use, style = r["UseCode"], (r["Style"] or "").strip()
            wall, roof = (r["ExternalWalls"] or "").strip(), (r["Roof"] or "").strip()
            st, yr = max(st, num(r["NumberOfStories"])), yr or int(num(r["YearBuilt"]))
            if wall:
                break
    a = rs[0]
    no = re.compile(r"^(N/A|No data|No Style)$")
    wall, roof, style = (("" if no.match(v) else v) for v in (wall, roof, style))
    return dict(use=use, style=style, wall=wall, roof=roof, st=st if st < 30 else 0, yr=yr if 1700 < yr < 2027 else 0, state=a["StateCode"] or "",
                addr=" ".join(f"{a['StreetNumber'] or ''} {a['StreetName'] or ''}".split()), units=len(rs))


A = {k: assessor(k) for k in P}
pk = list(P)
pt = shapely.STRtree([P[k] for k in pk])
owner, big = [], {}
for i, b in enumerate(B):
    best, ba = None, 0
    for j in pt.query(b["g"], "intersects"):
        a = P[pk[j]].intersection(b["g"]).area
        if a > ba:
            best, ba = pk[j], a
    owner.append((best, ba))
    if best and (best not in big or ba > big[best][0]):
        big[best] = (ba, i)
styles, uses, prow, struct, pidx = [], [], [], [], {}


def idx(t, v):
    if v not in t:
        t.append(v)
    return t.index(v)


def titled(s):
    return " ".join(w if re.match(r"\d", w) or w in ("NE", "NW", "SE", "SW") else w.capitalize() for w in s.split())


for i, b in enumerate(B):
    k, ba = owner[i]
    a = A.get(k) if k else None
    uni = b.get("osm") or (a is None and b["name"])
    shape_apart = a and (a["state"].startswith("7") or b.get("osm"))
    if b.get("osm") or a is None or shape_apart:
        # A building with no assessor card of its own (the University, schools, churches): its own row, read from
        # what the outline's source says it is.
        o = b.get("osm", "")
        cls = ("civic" if o in ("university", "college", "school", "church", "public", "civic", "hospital", "library", "chapel", "yes", "") else "apartment" if o in ("dormitory", "apartments", "residential", "hotel")
               else "house" if o in ("house", "detached", "terrace", "semidetached_house") else "industrial" if o in ("parking", "industrial", "warehouse", "garages") else "outbuilding" if o in ("shed", "garage", "roof", "service") else "shop" if o in ("retail", "commercial") else "civic")
        if a and a["use"]:
            cls = klass(a["use"], a["state"])
        if b["g"].area < 500:
            cls = "outbuilding"
        prow.append([k or "", "", idx(styles, "Church" if o == "church" or a and "church" in a["use"].lower() else ""), b.get("levels") or (a["st"] if a and big.get(k, (0, -1))[1] == i else 0), a["yr"] if a else 0, 0, FRONTS.index(cls),
                     idx(uses, a["use"] if a and a["use"] else f"OpenStreetMap building={o}" if o else ""), titled(b["addr"]), "", "", b["name"]])
        struct.append([i + 1, len(prow) - 1, 1, 100])
        continue
    if not b["h"] and b.get("levels"):
        # No height, but OpenStreetMap counts its storeys: a row of its own carries them.
        a = dict(a, st=b["levels"])
        k0 = (k, b["name"], i)
    else:
        k0 = (k, b["name"])
    if k0 not in pidx:
        pidx[k0] = len(prow)
        prow.append([k, a["state"], idx(styles, a["style"]), a["st"], a["yr"], a["units"], FRONTS.index(klass(a["use"], a["state"])), idx(uses, a["use"]),
                     titled(b["addr"] or a["addr"]), a["wall"], a["roof"], b["name"]])
    main = big[k][1] == i or (a["units"] > 1 and b["g"].area > 700)   # each building of a condominium or row stands for itself
    struct.append([i + 1, pidx[k0], int(main or bool(not b["h"] and b.get("levels"))), round(100 * ba / b["g"].area)])
dump("walk/fronts.json", dict(snapshot=DATE, fronts=FRONTS, styles=styles, uses=uses,
     parcel_fields=["parcel", "state_code", "style", "stories", "year_built", "units", "front", "use", "address", "walls", "roof", "name"], parcels=prow,
     structure_fields=["row", "parcel", "main", "share"], structures=struct))
print("walls recorded on", sum(1 for s in struct if prow[s[1]][9]), "structures; classes", collections.Counter(FRONTS[prow[s[1]][6]] for s in struct))
dump("walk/heights.json", dict(basis="2024 USGS lidar where read, else City HeightFt, else OpenStreetMap or Overture Maps", sources=["", "2024 USGS lidar", "City HeightFt", "OpenStreetMap height", "Overture Maps height"],
     rows=[[i + 1, round(b["h"], 1), ["", "2024 USGS lidar", "City HeightFt", "OpenStreetMap height", "Overture Maps height"].index(b["hs"])] for i, b in enumerate(B) if b["h"]]))

# ---------- walk tiles, 4 by 4 to a file ----------
tiles = collections.defaultdict(lambda: dict(b=[], p=[]))
sky = []
for i, b in enumerate(B):
    c = b["g"].centroid
    ti, tj = math.floor(c.x / TILE), math.floor(c.y / TILE)
    rr = [rings(p) for p in b["g"].geoms]
    rr = [r for r in rr if r]
    if not rr:
        continue
    tiles[ti, tj]["b"].append([i + 1, b["id"], "", b["hs"] or "", b["kind"], rr])
    if b["g"].area >= 450:
        m = np.asarray(b["g"].minimum_rotated_rectangle.exterior.coords)
        e1, e2 = m[1] - m[0], m[2] - m[1]
        l1, l2 = np.hypot(*e1), np.hypot(*e2)
        e, l, w = (e1, l1, l2) if l1 >= l2 else (e2, l2, l1)
        q = m[:4].mean(0)
        sky.append([i + 1, ti, tj, round(q[0]), round(q[1]), round(l / 2, 1), round(w / 2, 1), round(math.degrees(math.atan2(e[1], e[0]))) % 180])
for k, g in P.items():
    if not A[k]:
        ad = ""
    else:
        ad = titled(A[k]["addr"])
    x0, y0, x1, y1 = g.bounds
    for a in range(math.floor(x0 / TILE), math.floor(x1 / TILE) + 1):
        for d in range(math.floor(y0 / TILE), math.floor(y1 / TILE) + 1):
            part = g.intersection(box(a * TILE, d * TILE, (a + 1) * TILE, (d + 1) * TILE))
            rr = [rings(p, 0.3) for p in polys(part) if p.area > 1]
            rr = [r for r in rr if r]
            if rr:
                tiles[a, d]["p"].append([k, ad, "FEE", rr])
for a in range(math.floor(AREA.bounds[0] / TILE), math.floor(AREA.bounds[2] / TILE) + 1):
    for d in range(math.floor(AREA.bounds[1] / TILE), math.floor(AREA.bounds[3] / TILE) + 1):
        if AREA.intersects(box(a * TILE, d * TILE, (a + 1) * TILE, (d + 1) * TILE)):
            tiles[a, d]
packs, entries = collections.defaultdict(dict), []
for (a, d), t in sorted(tiles.items()):
    name = f"tiles/{a // 4}_{d // 4}.json"
    packs[name][f"{a}_{d}"] = dict(tile=[a, d], b=t["b"], p=t["p"])
    entries.append(dict(tile=[a, d], file=name))
for name, v in packs.items():
    dump("walk/" + name, v)
dump("walk/skyline.json", dict(rows=sky))
dump("walk/parcel-ground.json", dict(paved=[]))

# ---------- City surfaces ----------
ROADS = unary_union([g for f in city("roads") if (g := esri_poly(f["geometry"])) is not None])
shapely.prepare(ROADS)
MALL = [esri_poly(f["geometry"]) for f in city("parks") if f["attributes"]["PARKNAME"] == "Downtown Mall"][0]


def layer(name, feats, label, kind="polygon"):
    r = dump(f"city/{name}.json", dict(layer=name, label=label, kind=kind, features=feats))
    refs.append(dict(r, key=name, count=len(feats), label=label, kind=kind))


refs, k = [], 0
walks = []
for f in city("sidewalks"):
    g = esri_poly(f["geometry"])
    if g is None:
        continue
    parts = [(p, "SWALK") for p in polys(g)]
    if g.intersects(MALL):
        parts = [(p, "MALL") for p in polys(g.intersection(MALL))] + [(p, "SWALK") for p in polys(g.difference(MALL))]
    for p, ty in parts:
        if p.area > 4:
            k += 1
            walks.append(feature(p, dict(Type=ty), k))
layer("sidewalks", walks, "Sidewalk outlines")


def simple(src, ty, amin=6, clip=False):
    out = []
    for f in city(src):
        g = esri_poly(f["geometry"])
        if g is not None and clip:
            g = g.intersection(AREA)
        for p in polys(g):
            if p.area > amin:
                a = f["attributes"]
                out.append(feature(p, dict(Type=ty, **({"NAME": a["PARKNAME"]} if a.get("PARKNAME") else {})), len(out) + 1))
    return out


layer("walkways", simple("walkways", "WALKWAY"), "Paved walkways")
layer("driveways", simple("driveways", "PAVED") + simple("alleys", "PAVED"), "Driveways and alleys")
layer("parking", simple("parking", "PARKING"), "Parking lots")
layer("parks-rec", [f for f in simple("parks", "PARK", clip=True) if f["p"].get("NAME") != "Downtown Mall"], "City parks")
layer("cemeteries", simple("cemeteries", "CEMETERY"), "Cemeteries")
layer("ponds", simple("water", "WATER"), "Rivers and ponds")
layer("bridges", simple("bridges", "BRIDGE") + simple("swbridges", "BRIDGE"), "Bridges")
for n in ("asphalt-paint", "open-space", "recreation", "mystic-river", "streams", "trails"):
    layer(n, [], n)

# ---------- OpenStreetMap layers ----------
STREETS = {"motorway", "trunk", "primary", "secondary", "tertiary", "unclassified", "residential", "living_street", "motorway_link", "trunk_link", "primary_link", "secondary_link", "tertiary_link"}
ROADISH = STREETS | {"service", "track", "construction", "road", "busway", "raceway", "proposed"}
ROADB = ROADS.boundary
rparts = [LineString(s) for g in getattr(ROADB, "geoms", [ROADB]) for s in np.stack([np.asarray(g.coords)[:-1], np.asarray(g.coords)[1:]], 1)]
rt = shapely.STRtree(rparts)


def measured(a):
    """Median width (ft) of the City's road surface square to a centreline, or None."""
    l = LineString(a)
    n = max(3, int(l.length // 60))
    ws = []
    for i in range(n):
        s = l.length * (i + 0.5) / n
        p, q = l.interpolate(s), l.interpolate(min(l.length, s + 2))
        if not ROADS.contains(p):
            continue
        dx, dy = q.x - p.x, q.y - p.y
        d = math.hypot(dx, dy)
        if d < 0.5:
            continue
        nx, ny = -dy / d, dx / d
        side = []
        for sg in (1, -1):
            ray = LineString([(p.x, p.y), (p.x + sg * nx * 60, p.y + sg * ny * 60)])
            hit = [ray.intersection(rparts[j]).distance(p) for j in rt.query(ray, "intersects")]
            side.append(min(hit) if hit else 999)
        if max(side) < 60:
            ws.append(2 * min(side) if min(side) * 2.2 < max(side) else sum(side))
    return float(np.median(ws)) if len(ws) >= max(2, n // 3) else None


L = collections.defaultdict(list)
nw = 0
for e in EL:
    t = tags(e)
    hw = t.get("highway")
    fid = f"{e['type']}/{e['id']}"
    if e["type"] == "node":
        key = "crossings" if hw == "crossing" else "signals" if hw == "traffic_signals" else None
        if key:
            q = sp([e])[0]
            if NEAR.contains(Point(q)):
                L[key].append(dict(id=fid, tags=keep_tags(t), kind="point", g=[round(q[0] * 10), round(q[1] * 10)]))
        continue
    if e["type"] == "way" and hw and e.get("geometry"):
        a = sp(e["geometry"])
        l = LineString(a)
        if not NEAR.intersects(l) or hw in ("corridor", "elevator", "bus_stop", "rest_area"):
            continue
        if t.get("tunnel") in ("yes", "building_passage") or t.get("indoor") == "yes":
            continue
        if not NEAR.contains(l):
            c = l.intersection(NEAR)
            ls = [np.asarray(x.coords) for x in getattr(c, "geoms", [c]) if x.geom_type == "LineString"]
        else:
            ls = [a]
        fw, kt = t.get("footway"), keep_tags(t)
        if fw == "crossing":
            key = "crossings"
        elif fw == "sidewalk":
            key = "sidewalks"
        elif hw in ROADISH or (hw == "pedestrian" and t.get("name") and t.get("area") != "yes"):
            key = "streets"
            if hw in ROADISH and hw != "track":
                w = measured(a)
                if w and 8 < w < 110:
                    kt["width"] = f"{w * 0.3048:.1f}"
                    nw += 1
                elif "width" in kt and not re.fullmatch(r"[\d.]+", kt["width"]):
                    kt.pop("width")
        elif t.get("area") == "yes":
            g = osm_area(e)
            if g is not None and g.area > 40:
                for p in polys(g):
                    L["plazas"].append(dict(id=fid, tags=dict(kt, surface=t.get("surface", "concrete"), leisure="plaza"), kind="area", g=rings(p)))
            continue
        else:
            key = "paths"
        g = [flat(x) for x in ls if len(x) > 1]
        g = [x for x in g if len(x) >= 4]
        if g:
            L[key].append(dict(id=fid, tags=kt, kind="line", g=g))
        continue
    lei, nat, ww = t.get("leisure"), t.get("natural"), t.get("waterway")
    key = "pools" if lei == "swimming_pool" and t.get("location") != "indoor" else "parks" if lei in ("park", "playground", "pitch", "garden", "nature_reserve") else "sand" if nat == "sand" else "water" if nat == "water" else None
    if key:
        g = osm_area(e)
        if g is not None and not g.is_empty:
            g = g.intersection(NEAR)
            for p in polys(g):
                if p.area > 50 and not (key == "parks" and p.intersection(MALL).area > 0.3 * p.area):
                    L[key].append(dict(id=fid, tags=keep_tags(t), kind="area", g=rings(p, 0.4)))
    elif ww in ("river", "stream") and e.get("geometry") and not t.get("tunnel"):
        l = LineString(sp(e["geometry"]))
        if NEAR.intersects(l):
            L["water"].append(dict(id=fid, tags=keep_tags(t), kind="line", g=[flat(l.coords)]))
L["parks"] += L.pop("plazas", [])
L["boundary"] = [dict(id="city", tags=dict(name="Charlottesville"), kind="area", g=[r for p in polys(CITY) for r in rings(p, 1)])]
orefs = []
for key, label in dict(streets="Streets", sidewalks="Mapped sidewalks", paths="Paths", crossings="Crossings", signals="Traffic signals", parks="Parks and plazas", water="Water", pools="Pools", sand="Sand", boundary="City boundary").items():
    orefs.append(dict(dump(f"osm/{key}.json", dict(features=L[key])), key=key, count=len(L[key]), label=label))
print("osm", {k: len(v) for k, v in L.items()}, "streets with a measured width", nw)

# ---------- business names for sign boards (business names only, never a person's) ----------
sys.path.insert(0, str(Path(__file__).parent))
from signs import kind as sign_kind, personal  # noqa: E402
signs = []
for e in EL:
    t = tags(e)
    n, kd = " ".join(t.get("name", "").split()), sign_kind(t)
    if not n or not kd or personal(n, kd):
        continue
    q = sp([e])[0] if e["type"] == "node" else None
    if q is None:
        g = osm_area(e)
        if g is None or g.is_empty:
            continue
        r = g.representative_point()
        q = (r.x, r.y)
    if AREA.contains(Point(q)):
        signs.append([round(q[0] * 10), round(q[1] * 10), n, kd, f"{e['type']}/{e['id']}"])
dump("walk/signs.json", dict(signs=signs))

# ---------- addresses ----------
seen, ad = set(), []
for k, g in P.items():
    c = g.representative_point()
    for a in rows.get(k, []):
        n, s = (a["StreetNumber"] or "").strip(), (a["StreetName"] or "").strip()
        if re.match(r"[1-9]", n) and s and (n, s) not in seen:
            seen.add((n, s))
            ad.append([f"{n} {titled(s)}", round(c.x * 10), round(c.y * 10), k])
ad.sort(key=lambda a: (a[0].split(" ", 1)[1], num(a[0])))
dump("walk/addresses.json", dict(addresses=ad))

# ---------- rail and Charlottesville Area Transit ----------
stations = []
sx, sy = to_sp(-78.4918, 38.03145)
rl = []
for f in city("rail"):
    for p in (f["geometry"] or {}).get("paths", []):
        rl.append(LineString(np.asarray(p)[:, :2] - ORIGIN))
m = linemerge(unary_union(rl))
rail = [np.asarray(l.simplify(0.5).coords) for l in getattr(m, "geoms", [m]) if l.length > 500]
dump("layers/service-shapes.json", dict(routes=[dict(id="rail", name="Railroad", color="#555555", type=2)], stations=stations,
     shapes=[dict(id=f"r{i}", route="rail", direction=0, line=np.round(a, 1).tolist()) for i, a in enumerate(rail)]))
bus = collections.OrderedDict()
for f in city("catroutes"):
    a = f["attributes"]
    ps = [np.asarray(p)[:, :2] - ORIGIN for p in (f["geometry"] or {}).get("paths", [])]
    if not ps:
        continue
    l = max(ps, key=len)
    n = a["line_name"].split(" ")[0]
    r = bus.setdefault(a["line_name"], dict(id=n, name=n, long_name=a["line_name"], color=a["line_color"], patterns=[]))
    r["patterns"].append(dict(id=a["full_name"], direction=0 if a["dir_name"] == "inbound" else 1, toward=a["line_name"].split(" ", 1)[1] if " " in a["line_name"] else a["line_name"], typicality="typical",
                              line=np.round(np.asarray(LineString(l).simplify(0.7).coords), 1).tolist(), stops=[]))
stops = {}
for f in city("stops"):
    a, g = f["attributes"], f["geometry"]
    s = stops.setdefault(str(a["stop_id"]), dict(id=str(a["stop_id"]), name=a["stop_name"], point=[round(g["x"] - ox, 1), round(g["y"] - oy, 1)], routes=[]))
    for ln in re.split(r",\s*", a["lines"] or ""):
        n = ln.split(" ")[0]
        if n and n not in s["routes"]:
            s["routes"].append(n)
dump("layers/bus-routes.json", dict(routes=list(bus.values()), stops=[s for s in stops.values() if NEAR.contains(Point(s["point"]))]))
print("rail lines", len(rail), "bus routes", len(bus), "stops", len(stops))

# ---------- tree crowns ----------
chm = np.load(SRC / "chm.npy").astype("f4") * 3.28084      # 3 ft cells, metres above ground
X0, Y1, C = 11474000 - ox, 3915000 - oy, 3.0
H, W = chm.shape
from rasterio.features import rasterize  # noqa: E402
from rasterio.transform import from_origin  # noqa: E402
tr = from_origin(X0, Y1, C, C)
ras_of = lambda gs: rasterize(((g, 1) for g in gs), (H, W), transform=tr, dtype="uint8").astype(bool)  # noqa: E731
bld = ras_of([b["g"] for b in B])
hard = ras_of([ROADS] + [Polygon(np.asarray(f["g"][0]).reshape(-1, 2) / 10).buffer(1) for n in ("parking", "sidewalks", "walkways", "driveways")
               for f in json.load(open(OUT / f"city/{n}.json"))["features"] if len(f["g"][0]) >= 8 and f["p"]["Type"] != "MALL"])
clear = ndi.distance_transform_edt(~bld).astype("f4") * C
inarea = ras_of([AREA.buffer(150)])
chm[clear < 4] = 0
s = ndi.gaussian_filter(chm, 1.1)
top = np.zeros_like(bld)
for r, lo, hi in ((2, 13, 26), (3, 26, 46), (4, 46, 66), (5, 66, 999)):
    band = (s >= lo) & (s < hi)
    top |= band & (s >= ndi.maximum_filter(s, 2 * r + 1))
top &= inarea
ti, tj = np.nonzero(top)
order = np.argsort(-s[ti, tj], kind="stable")
taken, out = np.zeros_like(bld), []
moved = dropped = 0
for i, j in zip(ti[order].tolist(), tj[order].tolist()):
    if taken[max(0, i - 2):i + 3, max(0, j - 2):j + 3].any():
        continue
    taken[i, j] = True
    h, rad = float(s[i, j]) * 1.06, 0.0
    for di, dj in ((0, 1), (1, 1), (1, 0), (1, -1), (0, -1), (-1, -1), (-1, 0), (-1, 1)):
        last, d = s[i, j], 0
        for q in range(1, 11):
            a, b = i + di * q, j + dj * q
            if not (0 <= a < H and 0 <= b < W) or s[a, b] < 0.5 * h or s[a, b] > last + 1.2:
                break
            last, d = min(last, s[a, b]), q
        rad += d * C * math.hypot(di, dj) + C / 2
    w = 2 * rad / 8
    if hard[i, j]:
        # The satellite canopy hangs over the street: the trunk stands beside it.
        w0 = hard[max(0, i - 5):i + 6, max(0, j - 5):j + 6]
        fi, fj = np.nonzero(~w0 & ~bld[max(0, i - 5):i + 6, max(0, j - 5):j + 6])
        if not len(fi):
            dropped += 1
            continue
        fi, fj = fi + max(0, i - 5), fj + max(0, j - 5)
        q = np.argmin((fi - i) ** 2 + (fj - j) ** 2)
        i, j = int(fi[q]), int(fj[q])
        moved += 1
    x, y = X0 + (j + 0.5) * C, Y1 - (i + 0.5) * C
    out.append([round(x * 10), round(y * 10), round(h * 10), round(max(8, min(w, 60)) * 10), 0, round(min(60, float(clear[i, j])) * 10)])
out.sort()

# The satellite heights are from 2016 pictures. The City's 2025 land cover says which crowns still stand:
# one with no tree canopy within 12 ft in 2025 is left out. Cloud (8) and unmapped ground (6) say nothing.
gone = 0
if (SRC / "landcover2025.tif").exists():
    with rasterio.open(SRC / "landcover2025.tif") as ds:
        k = 3
        lc = ds.read(1, out_shape=(ds.height // k, ds.width // k))
        inv = ~(ds.transform * ds.transform.scale(ds.width / lc.shape[1], ds.height / lc.shape[0]))
        crs = ds.crs
    cx, cy = pyproj.Transformer.from_crs(2284, crs, always_xy=True).transform([r[0] / 10 + ox for r in out], [r[1] / 10 + oy for r in out])
    keep, reach = [], 5  # 5 cells of 0.79 m
    for r, x, y in zip(out, cx, cy):
        c, w = inv * (x, y)
        i, j = int(w), int(c)
        win = lc[max(0, i - reach):i + reach + 1, max(0, j - reach):j + reach + 1] if i >= 0 and j >= 0 else lc[:0]
        if win.size and ((win == 1) | (win == 2) | (win == 3)).all():
            gone += 1
        else:
            keep.append(r)
    out = keep
print("crowns gone by 2025", gone)

# Trees mapped one by one in OpenStreetMap. Each takes the height and width of the nearest free crown within 20 ft.
mapped, names = [], []
for e in EL:
    t = tags(e)
    if e["type"] != "node" or t.get("natural") != "tree":
        continue
    x, y = to_sp(e["lon"], e["lat"])
    x, y = x - ox, y - oy
    if not AREA.contains(Point(x, y)):
        continue
    name = t.get("name") or t.get("species") or t.get("genus") or {"broadleaved": "Broadleaved tree", "needleleaved": "Needleleaved tree"}.get(t.get("leaf_type"), "")
    if name and name not in names:
        names.append(name)
    mapped.append([e["id"], round(x * 10), round(y * 10), names.index(name) if name else None, 0])
crowns = shapely.STRtree([Point(r[0] / 10, r[1] / 10) for r in out])
pairs = []
for m, t in enumerate(mapped):
    p = Point(t[1] / 10, t[2] / 10)
    pairs += [(p.distance(crowns.geometries[i]), m, int(i)) for i in crowns.query(p, "dwithin", distance=20)]
used_t, used_c = set(), set()
for _, m, i in sorted(pairs):
    if m not in used_t and i not in used_c:
        used_t.add(m)
        used_c.add(i)
        out[i][4] = mapped[m][0]
print("mapped trees", len(mapped), "with a crown", len(used_t))
dump("walk/canopy.json", dict(rows=out, city_clear=[], source="Meta and World Resources Institute, Canopy Height Maps v2 (CC BY 4.0); crowns gone by 2025 left out using City of Charlottesville Land Cover Classification 2025 (CC BY 4.0)"))
dump("city/trees.json", dict(source="OpenStreetMap natural=tree (ODbL)", fields=["OBJECTID", "east", "north", "Common_Name", "Diameter_at_Breast_Height"], strings=names, trees=mapped))
print("tree crowns", len(out), "moved off paving", moved, "dropped", dropped)

# ---------- places and the manifest ----------
PLACES = [("downtown-mall", "Downtown Mall", -78.4803, 38.0305), ("rotunda", "The Rotunda", -78.50339, 38.0359), ("the-lawn", "The Lawn, UVA", -78.50414, 38.03425),
          ("the-corner", "The Corner", -78.5003, 38.0350), ("west-main", "West Main Street", -78.4918, 38.0318), ("vinegar-hill", "Vinegar Hill", -78.485616, 38.032088), ("ting-pavilion", "Ting Pavilion", -78.4766, 38.0292),
          ("court-square", "Court Square", -78.4776, 38.0315), ("belmont", "Downtown Belmont", -78.4752, 38.0238), ("ix-art-park", "IX Art Park", -78.48268, 38.02542),
          ("dairy-market", "Dairy Market", -78.49123, 38.0379), ("amtrak-station", "Amtrak Station", -78.49179, 38.03144), ("mcintire-park", "McIntire Park", -78.4786, 38.0473),
          ("riverview-park", "Riverview Park", -78.4572, 38.0255),
          ("rivanna-trail", "Rivanna Trail", -78.46934, 38.01359), ("scott-stadium", "Scott Stadium", -78.51372, 38.03117)]
THEN = {"vinegar-hill": 1920}  # a place that is gone opens in the year of its old map (then.mjs)
pl = []
for key, name, lon, lat in PLACES:
    x, y = to_sp(lon, lat)
    pl.append(dict(key=key, name=name, point=[round((x - ox) * 10), round((y - oy) * 10)], **({"then": THEN[key]} if key in THEN else {})))
(OUT / "walk").mkdir(exist_ok=True)
(OUT / "walk/manifest.json").write_text(json.dumps(dict(
    schema=1, title="Charlottesville Walk", snapshot=DATE, crs="EPSG:2284", origin=ORIGIN, unit="0.1 US survey foot", tile_ft=TILE,
    counts=dict(buildings=len(B), parcels=len(P), tiles=len(entries), trees=len(out)), start=dict(place="downtown-mall", heading_deg=290, eye_ft=5.5), places=pl,
    osm=dict(attribution="© OpenStreetMap contributors", license="ODbL 1.0", extract_timestamp=STAMP, copyright_url="https://www.openstreetmap.org/copyright", layers=orefs),
    city=dict(notice=CITY_NOTICE, credit=CITY_CREDIT, heights=dict(path="data/walk/heights.json", levels="data/walk/levels.json", basis="City HeightFt, else USGS lidar or Overture Maps; USGS lidar where a roof is far from it or has several levels"), trees=dict(path="data/city/trees.json"), drains=dict(path="data/city/storm-drains.json"), layers=refs),
    layers=[dict(key="terrain", path="data/layers/terrain.json"), dict(key="service-shapes", path="data/layers/service-shapes.json"), dict(key="bus-routes", path="data/layers/bus-routes.json")],
    tiles=entries), indent=1, ensure_ascii=False))
