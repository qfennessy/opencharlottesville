"""Trees from the laser surveys, after county.py: python3 build/lidar_trees.py <raw> <data> [work folder]
Only the step that takes trunks out of mapped water, on the trees as they are: python3 build/lidar_trees.py --water <data>

data/walk/canopy.json holds crowns found in satellite canopy heights of about 2016 (build_data.py and county.py). Where a
laser survey was read, this replaces them with crowns found in the survey's own points:
- USGS lidar flown in spring 2025 (Virginia Central 2024, public domain): the squares in <raw>/county24 and <raw>/laz24.
- USGS lidar flown in November 2015 (public domain): the city and the University grounds where there is no newer square. It
  is downloaded on the first run, about 1 GB, from the open copy on Amazon S3.
Elsewhere the satellite crowns stay. Each row's last number says which of the three it is (rules.SURVEYS).

The surveys do not mark vegetation. A point counts as part of a tree when it is high over the ground, outside the building
outlines and the bridge decks, and the points around it spread in all three directions, as leaves and twigs do and wires,
roofs and vehicles do not. Running this again gives the same answer. The work folder (<raw>/trees) keeps what was read.
"""
import io, json, math, sys, time, urllib.request
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from pathlib import Path
import numpy as np, pyproj, shapely
from affine import Affine
from rasterio.features import rasterize
from scipy import ndimage as ndi
from scipy.spatial import cKDTree
from shapely.geometry import LineString, Polygon, box
from shapely.ops import unary_union

sys.path.insert(0, str(Path(__file__).parent))
from rules import SURVEYS, crown_survey, mast, tree_point  # noqa: E402

ORIGIN, FT = np.array([11486000, 3901000]), 3937 / 1200
EPT = "https://usgs-lidar-public.s3.amazonaws.com/VA_ChesapeakeBaySouth_2015/"
DEPTH = 15             # levels of the 2015 tree of points that are read: about 7 points for each square metre
CELL = 3.0             # feet: the grid of canopy heights
BANK = 15               # feet: the most that a trunk in the water is moved to the bank
LOW, HIGH = 7, 150     # feet above the ground: a point outside this is not in a crown
LEAST = 13             # feet: the lowest crown top kept, as before
BLOCK, MARGIN = 1000, 40   # cells: crowns are found block by block, with this much of the next block in sight
to_utm = pyproj.Transformer.from_crs(2284, 32617, always_xy=True).transform
from_utm = pyproj.Transformer.from_crs(32617, 2284, always_xy=True).transform


def local(e, n):
    """UTM 17N to feet from the origin."""
    x, y = from_utm(e, n)
    return x - ORIGIN[0], y - ORIGIN[1]


def square_shape(sq):
    """The 1 km square sq = (east km, north km), in feet from the origin."""
    t = np.linspace(0, 1000, 21)
    e = np.r_[t, np.full(21, 1000), t[::-1], np.zeros(21)] + sq[0] * 1000
    n = np.r_[np.zeros(21), t, np.full(21, 1000), t[::-1]] + sq[1] * 1000
    return Polygon(np.column_stack(local(e, n)))


def newer(raw):
    """{square: file} of the 2025 flights that are whole."""
    out = {}
    for f in sorted((raw / "county24").glob("*.laz")) + sorted((raw / "laz24").glob("*.laz")):
        k = f.stem.split("17SQC")[1]          # 17SQC eee0 nnn0: kilometres from 700 east and 4,200 north
        out[700 + int(k[:2]), 4200 + int(k[3:5])] = f
    return out


# ---------- the 2015 survey: the nodes of its tree of points ----------
def get(path):
    for k in range(6):
        try:
            return urllib.request.urlopen(urllib.request.Request(EPT + path, headers={"User-Agent": "open-city-walk-build/1.0"}), timeout=90).read()
        except OSError as e:
            err = e
            time.sleep(2 + 3 * k)
    raise err


def fetch2015(domain, squares, work):
    """Download the nodes over `domain` (feet) that reach a square of `squares`. Returns {square: [files]}."""
    (work / "ept").mkdir(parents=True, exist_ok=True)
    index = work / "ept/index.json"
    if not index.exists():
        b = json.loads(get("ept.json"))["bounds"]
        merc = pyproj.Transformer.from_crs(2284, 3857, always_xy=True).transform
        area = shapely.transform(domain.segmentize(200), lambda c: np.column_stack(merc(*(c + ORIGIN).T)))
        shapely.prepare(area)
        side, nodes, pages = b[3] - b[0], [], ["0-0-0-0"]
        while pages:
            for k, n in json.loads(get(f"ept-hierarchy/{pages.pop()}.json")).items():
                d, x, y, _ = map(int, k.split("-"))
                s = side / 2**d
                if d <= DEPTH and area.intersects(box(b[0] + x * s, b[1] + y * s, b[0] + (x + 1) * s, b[1] + (y + 1) * s)):
                    pages.append(k) if n == -1 else nodes.append([k, b[0] + x * s, b[1] + y * s, s]) if n > 0 else None
        index.write_text(json.dumps(sorted(nodes)))
    nodes = json.loads(index.read_text())
    utm = pyproj.Transformer.from_crs(3857, 32617, always_xy=True).transform
    use = {}
    for k, x, y, s in nodes:
        e, n = utm([x, x + s, x, x + s], [y, y, y + s, y + s])
        for sq in squares:
            if min(e) < sq[0] * 1000 + 1010 and max(e) > sq[0] * 1000 - 10 and min(n) < sq[1] * 1000 + 1010 and max(n) > sq[1] * 1000 - 10:
                use.setdefault(sq, []).append(work / f"ept/{k}.laz")
    want = sorted({f for fs in use.values() for f in fs if not f.exists()})
    print(f"2015 survey: {len(want)} of {len({f for fs in use.values() for f in fs})} files to download", flush=True)

    def save(f):
        part = f.with_suffix(".part")
        part.write_bytes(get(f"ept-data/{f.name}"))
        part.rename(f)
    with ThreadPoolExecutor(12) as pool:
        for i, _ in enumerate(pool.map(save, want)):
            if i % 500 == 499:
                print(f"  {i + 1} files", flush=True)
    return use


# ---------- one square: the ground and the highest tree point of each cell ----------
def thin(p):
    """One point for each cube of 1.5 ft, the first one."""
    q = np.floor(p / 1.5).astype("i4")
    q -= q.min(0)
    key = q[:, 0].astype("i8")
    key *= 8192
    key += q[:, 1]
    key *= 4096
    key += q[:, 2]
    del q
    return p[np.sort(np.unique(key, return_index=True)[1])]


def points(sq, files, year):
    """x, y, z (feet) of the ground over one square, and of everything else that may be a tree. Classes 2 and 8 are ground; 7 and
    18 are noise, 9 water, 10 ground left out and 17 a bridge deck."""
    import laspy
    ground, rest = [], []
    web = pyproj.Transformer.from_crs(3857, 32617, always_xy=True).transform
    for f in files:
        with laspy.open(f) as r:
            for a in r.chunk_iterator(2_000_000):
                e, n = np.asarray(a.x), np.asarray(a.y)
                if year == 2015:           # the open copy is in web mercator
                    e, n = web(e, n)
                m = (e >= sq[0] * 1000 - 8) & (e < sq[0] * 1000 + 1008) & (n >= sq[1] * 1000 - 8) & (n < sq[1] * 1000 + 1008)
                c = np.asarray(a.classification)
                for out, part in ((ground, m & ((c == 2) | (c == 8))), (rest, m & ~np.isin(c, (2, 7, 8, 9, 10, 17, 18)))):
                    if part.any():
                        x, y = local(e[part], n[part])
                        q = np.column_stack([x, y, np.asarray(a.z)[part] * FT]).astype("f4")
                        out.append(thin(q) if out is rest else q)      # less to hold
    return [np.concatenate(v) if v else np.empty((0, 3), "f4") for v in (ground, rest)]


def highest(i, j, z):
    """The largest z of each cell (i, j): (i, j, z) with one row a cell."""
    k = j.astype("i8") * 1_000_000 + i
    order = np.lexsort((z, k))
    last = np.r_[k[order][1:] != k[order][:-1], True]
    at = order[last]
    return i[at], j[at], z[at]


def read_square(job):
    sq, files, year, out = job
    if out.exists():
        return f"{out.name} kept"
    low, p = points(sq, files, year)
    if not len(low) or not len(p):
        return f"{out.name}: no points"
    # The ground: the mean of its points in cells of 9 ft, the nearest cell where there are none.
    G = 9.0
    x0, y0 = math.floor(min(low[:, 0].min(), p[:, 0].min()) / G), math.floor(min(low[:, 1].min(), p[:, 1].min()) / G)
    w = int(max(low[:, 0].max(), p[:, 0].max()) // G) - x0 + 1
    h = int(max(low[:, 1].max(), p[:, 1].max()) // G) - y0 + 1
    at = lambda q: ((np.floor(q[:, 1] / G).astype("i4") - y0) * w + np.floor(q[:, 0] / G).astype("i4") - x0)  # noqa: E731
    k = at(low)
    n = np.bincount(k, minlength=w * h).reshape(h, w)
    with np.errstate(invalid="ignore"):
        g = (np.bincount(k, low[:, 2], minlength=w * h).reshape(h, w) / n).astype("f4")
    g = g[tuple(ndi.distance_transform_edt(n == 0, return_distances=False, return_indices=True))]
    del low, k, n
    up = p[:, 2] - g.ravel()[at(p)]
    p = p[(up > LOW) & (up < HIGH)]
    del up
    high = len(p)
    # One point for each cube of 1.5 ft: the shape of what is there, at the same density in both surveys.
    p = thin(p).astype("f8")
    tree = cKDTree(p)
    good = np.zeros(len(p), bool)
    K = 12
    for a in range(0, len(p), 250_000):
        d, at = tree.query(p[a:a + 250_000], K, distance_upper_bound=9, workers=2)
        full = np.isfinite(d[:, -1])            # fewer than 12 points within 9 ft is nothing solid
        v = p[at[full]] - p[a:a + 250_000][full, None]
        v -= v.mean(1, keepdims=True)
        ev = np.linalg.eigvalsh(np.einsum("nki,nkj->nij", v, v) / K)
        good[a:a + 250_000][full] = tree_point(ev[:, 2], ev[:, 1], ev[:, 0])
    t = p[good]
    ti, tj, top = highest(np.floor(t[:, 0] / CELL).astype("i4"), np.floor(t[:, 1] / CELL).astype("i4"), t[:, 2].astype("f4"))
    cx, cy = (np.arange(w * G / CELL + 1) * CELL + x0 * G), (np.arange(h * G / CELL + 1) * CELL + y0 * G)
    i0, j0 = math.floor(cx[0] / CELL), math.floor(cy[0] / CELL)
    ii = np.clip(((np.arange(len(cx)) + i0 + 0.5) * CELL // G - x0).astype(int), 0, w - 1)
    jj = np.clip(((np.arange(len(cy)) + j0 + 0.5) * CELL // G - y0).astype(int), 0, h - 1)
    np.savez_compressed(out, i=ti, j=tj, z=top, at=[i0, j0], ground=g[np.ix_(jj, ii)])
    return f"{out.name}: {high / 1e6:.1f} million high points, {good.mean() if len(p) else 0:.0%} of the shape points in trees"


# ---------- crowns ----------
def mosaic(cells, i0, j0, w, h):
    """Height of the canopy over the ground (feet) on the block of cells from (i0, j0), north up."""
    top, ground = np.full((h, w), -1e9, "f4"), np.full((h, w), np.nan, "f4")
    for f, lo, hi in cells:
        if lo[0] >= i0 + w or hi[0] <= i0 or lo[1] >= j0 + h or hi[1] <= j0:
            continue
        d = np.load(f)
        a, b = d["at"]
        g = d["ground"]
        x0, x1 = max(i0, a), min(i0 + w, a + g.shape[1])
        y0, y1 = max(j0, b), min(j0 + h, b + g.shape[0])
        if x0 < x1 and y0 < y1:
            s = ground[y0 - j0:y1 - j0, x0 - i0:x1 - i0]
            # A file's grid is a box round its square, a little turned: outside the square its ground is only the
            # nearest there is, far wrong on a hill. It speaks for its own square alone.
            own = square_shape(tuple(int(v) for v in f.stem.split("_")[:2])).buffer(20)
            mine = rasterize([(own, 1)], s.shape, transform=Affine(CELL, 0, x0 * CELL, 0, CELL, y0 * CELL), dtype="uint8").astype(bool)
            np.copyto(s, g[y0 - b:y1 - b, x0 - a:x1 - a], where=np.isnan(s) & mine)
        i, j, z = d["i"] - i0, d["j"] - j0, d["z"]
        m = (i >= 0) & (i < w) & (j >= 0) & (j < h)
        np.maximum.at(top, (j[m], i[m]), z[m])
    up = np.where(top > -1e8, top - np.nan_to_num(ground, nan=1e9), 0)
    return np.where((up > LOW) & (up < HIGH), up, 0)[::-1].astype("f4")


def mask(shapes, i0, j0, w, h):
    tr = Affine(CELL, 0, i0 * CELL, 0, -CELL, (j0 + h) * CELL)
    near = box(i0 * CELL, j0 * CELL, (i0 + w) * CELL, (j0 + h) * CELL)
    tree, shapes = shapes
    hit = [shapes[k] for k in tree.query(near)]
    return rasterize(((g, 1) for g in hit), (h, w), transform=tr, dtype="uint8").astype(bool) if hit else np.zeros((h, w), bool)


def find(chm, built):
    """Crown tops in a block: rows of (row, column, height, width) in cells and feet."""
    chm = chm.copy()
    clear = ndi.distance_transform_edt(~built).astype("f4") * CELL
    chm[clear < 4] = 0
    # A bare crown has pinholes, which are closed. What is narrower than 9 ft both ways, such as a wire or a pole, goes.
    leafy = ndi.binary_closing(chm > 0, np.ones((3, 3)))
    leafy = ndi.binary_opening(leafy, np.ones((3, 3)))
    chm = np.where(leafy, ndi.grey_closing(chm, size=3), 0)
    s = ndi.gaussian_filter(chm, 1.1)
    top = np.zeros(chm.shape, bool)
    for r, lo, hi in ((3, 10, 26), (4, 26, 46), (5, 46, 66), (6, 66, 999)):
        top |= (s >= lo) & (s < hi) & (s >= ndi.maximum_filter(s, 2 * r + 1))
    ti, tj = np.nonzero(top & leafy)
    used, tops = np.zeros(chm.shape, bool), []
    high = ndi.maximum_filter(chm, 3)
    for i, j in sorted(zip(ti.tolist(), tj.tolist()), key=lambda t: (-s[t], t)):
        if not used[max(0, i - 2):i + 3, max(0, j - 2):j + 3].any() and high[i, j] >= LEAST:
            used[i, j] = True
            tops.append((i, j))
    if not tops:
        return [], chm, clear
    # Each leafy cell goes to the nearest top that it is not far below: the crown is that much ground.
    tops = np.array(tops)
    h = high[tops[:, 0], tops[:, 1]]
    ci, cj = np.nonzero(chm > 0)
    d, at = cKDTree(tops).query(np.column_stack([ci, cj]), 6, distance_upper_bound=34 / CELL)
    d, at = d.reshape(len(ci), -1), at.reshape(len(ci), -1)
    ok = (at < len(tops)) & (chm[ci, cj][:, None] >= 0.4 * np.r_[h, 0][np.minimum(at, len(tops))])
    first = np.argmax(ok, 1)
    has = ok[np.arange(len(ci)), first]
    area = np.bincount(at[np.arange(len(ci)), first][has], minlength=len(tops)) * CELL**2
    width = 2 * np.sqrt(area / math.pi) * 1.15      # discs leave gaps between them that the canopy does not
    return [(i, j, float(z), float(v)) for (i, j), z, v in zip(tops.tolist(), h, width)], chm, clear


# ---------- the shapes that trees keep off ----------
def indexed(shapes):
    shapes = [p for g in shapes if not g.is_empty for p in getattr(g, "geoms", [g])]
    return shapely.STRtree(shapes), shapes


def ground_shapes(data):
    """(buildings, what a trunk may not stand on): as build_data.py has them in the city and county.py beyond it."""
    built, decked = [], []
    for f in sorted((data / "walk/tiles").glob("*.json")):
        for t in json.loads(f.read_text()).values():
            built += [Polygon(np.reshape(b[5][k][0], (-1, 2)) / 10).buffer(3) for b in t["b"] for k in range(len(b[5]))]
    for d in json.loads((data / "walk/decks.json").read_text())["decks"]:
        line = np.reshape(d["p"], (-1, 2)) / 10
        decked.append(LineString(line).buffer(max(d["left"], d["right"]) / 10 + 4))
    hard = []       # the City's pavement as road_edges.py cuts it, what lies on a bridge left out: the decks are masked above
    for f in json.loads((data / "city/roads.json").read_text())["features"]:
        rings = [np.reshape(r, (-1, 2)) / 10 for r in f["g"]]
        hard.append(Polygon(rings[0], rings[1:]).buffer(0))
    for n in ("parking", "sidewalks", "walkways", "driveways"):
        hard += [Polygon(np.asarray(f["g"][0]).reshape(-1, 2) / 10).buffer(1) for f in json.loads((data / f"city/{n}.json").read_text())["features"]
                 if len(f["g"][0]) >= 8 and f["p"]["Type"] != "MALL"]
    osm = lambda n: [f for f in json.loads((data / f"osm/{n}.json").read_text())["features"] if f.get("c")]  # noqa: E731
    for f in osm("streets"):
        half = 20 if f["tags"]["highway"] in ("trunk", "primary", "secondary") else 7 if f["tags"]["highway"] in ("service", "track") else 13
        hard += [LineString(np.reshape(l, (-1, 2)) / 10).buffer(half) for l in f["g"]]
    hard += [Polygon(np.reshape(f["g"][0], (-1, 2)) / 10).buffer(1) for f in osm("parking") if f["g"]]
    for f in osm("aeroway"):
        wide = {"runway": 75, "taxiway": 20}.get(f["tags"].get("aeroway"), 20)
        hard += [LineString(np.reshape(l, (-1, 2)) / 10).buffer(wide) if f["kind"] == "line" else Polygon(np.reshape(f["g"][0], (-1, 2)) / 10) for l in f["g"]]
    return indexed(built + []), indexed(hard), indexed(decked)


def water(data):
    """The water that the walk draws (the City's and OpenStreetMap's), an island left out."""
    out = []
    for name in ("city/ponds", "osm/water"):
        for f in json.loads((data / f"{name}.json").read_text())["features"]:
            if f.get("kind") not in ("line", "point"):
                whole = Polygon()
                rings = [shapely.make_valid(Polygon(np.reshape(r, (-1, 2)) / 10)) for r in f["g"]]
                for r in sorted(rings, key=lambda r: -r.area):     # a ring inside another is an island
                    whole = whole.difference(r) if whole.contains(r.representative_point()) else whole.union(r)
                out.append(whole)
    return unary_union(out)


def ashore(rows, data, built, hard):
    """A crown whose middle is over mapped water leans out from the bank, or stands on a bar that the map leaves out. The trunk goes
    to the nearest open ground within BANK feet, as beside a street, and where there is none the crown is left out. A crown
    that goes with a tree mapped in OpenStreetMap stays as it is."""
    wet = water(data)
    shapely.prepare(wet)
    at = np.array([r[:2] for r in rows]) / 10
    inside = shapely.dwithin(shapely.points(at), wet, 0.05)     # also right on the edge
    (walls, wall_shapes), (paved, paved_shapes) = built, hard
    trunks = {tuple(r[:2]) for r in rows}
    steps = [(r, a) for r in np.arange(1, BANK + 0.1, 1) for a in np.linspace(0, 2 * math.pi, int(6 * r), endpoint=False)]
    steps = np.array([(r * math.cos(a), r * math.sin(a)) for r, a in steps])
    out, moved, left = [], 0, 0
    for r, p, w in zip(rows, at, inside):
        if not w or r[4]:
            out.append(r)
            continue
        q = np.round(p + steps, 1)
        ok = shapely.distance(shapely.points(q), wet) > 0.8     # room for the trunk itself
        for i in np.flatnonzero(ok):
            spot = shapely.Point(q[i])
            if len(walls.query(spot, "intersects")) or len(paved.query(spot, "intersects")) or (round(q[i][0] * 10), round(q[i][1] * 10)) in trunks:
                continue
            r = [round(q[i][0] * 10), round(q[i][1] * 10), *r[2:]]
            trunks.add(tuple(r[:2]))
            out.append(r)
            moved += 1
            break
        else:
            left += 1
    print(f"{int(inside.sum())} trunks stood in mapped water: {moved} moved to the bank, {left} left out", flush=True)
    return out


def write(canopy, rows, town, data, M):
    """The rows in the order the walk wants: the city's first, each half from west to east."""
    city = shapely.contains_xy(town, *(np.array([[r[0], r[1]] for r in rows]) / 10).T)
    rows = sorted(r for r, c in zip(rows, city) if c) + sorted(r for r, c in zip(rows, city) if not c)
    e, n, *rest = zip(*rows)
    (data / "walk/canopy.json").write_text(json.dumps(
        dict(columns=[np.diff(e, prepend=0).tolist(), np.diff(n, prepend=0).tolist(), *rest], **canopy), separators=(",", ":")))
    M["city_rows"]["trees"] = int(city.sum())
    count = np.bincount([r[6] for r in rows], minlength=3).tolist()
    M["counts"].update(trees=len(rows), trees_laser=count[1] + count[2])
    (data / "walk/manifest.json").write_text(json.dumps(M, indent=1, ensure_ascii=False))
    print("tree crowns", len(rows), "in the city", int(city.sum()), "by survey", dict(zip(SURVEYS, count)))


def city_area(data):
    """The city with the University grounds, where the survey of 2015 was read."""
    cx, cy = pyproj.Transformer.from_crs(4326, 2284, always_xy=True).transform([-78.522, -78.4985, -78.4985, -78.522], [38.0265, 38.0265, 38.0525, 38.0525])
    return unary_union([Polygon(np.reshape(r, (-1, 2)) / 10).buffer(0) for f in json.loads((data / "osm/boundary.json").read_text())["features"] for r in f["g"]]
                       + [Polygon(np.column_stack([cx, cy]) - ORIGIN)]).buffer(150)


def unpack(canopy):
    e, n, *rest = canopy.pop("columns")
    return [list(r) for r in zip(np.cumsum(e).tolist(), np.cumsum(n).tolist(), *rest)]


def only_water(data):
    M, canopy = (json.loads((data / f"walk/{n}.json").read_text()) for n in ("manifest", "canopy"))
    built, hard, _ = ground_shapes(data)
    write(canopy, ashore(unpack(canopy), data, built, hard), city_area(data), data, M)


def standing(rows, raw):
    """Leave out crowns with no tree canopy within 12 ft in the City's land cover of 2025, as build_data.py does."""
    import rasterio
    if not (raw / "landcover2025.tif").exists() or not rows:
        return rows
    with rasterio.open(raw / "landcover2025.tif") as ds:
        k = 3
        lc = ds.read(1, out_shape=(ds.height // k, ds.width // k))
        inv = ~(ds.transform * ds.transform.scale(ds.width / lc.shape[1], ds.height / lc.shape[0]))
        cx, cy = pyproj.Transformer.from_crs(2284, ds.crs, always_xy=True).transform(*(np.array([r[:2] for r in rows]) / 10 + ORIGIN).T)
    keep, reach = [], 5  # 5 cells of 0.79 m
    for r, x, y in zip(rows, cx, cy):
        c, w = inv * (x, y)
        i, j = int(w), int(c)
        win = lc[max(0, i - reach):i + reach + 1, max(0, j - reach):j + reach + 1] if i >= 0 and j >= 0 else lc[:0]
        if not (win.size and ((win == 1) | (win == 2) | (win == 3)).all()):
            keep.append(r)
    return keep


def main(raw, data, work):
    load = lambda rel: json.loads((data / rel).read_text())  # noqa: E731
    M, canopy = load("walk/manifest.json"), load("walk/canopy.json")
    # The two areas that trees are drawn in: the city with the University grounds, and the county areas.
    town = city_area(data)
    county = unary_union([Polygon(np.reshape(a["outline"][0], (-1, 2)) / 10) for a in M["areas"]]).buffer(150)
    domain = town.union(county)
    shapely.prepare(town); shapely.prepare(domain)

    new = newer(raw)
    e, n = to_utm(*(np.array(domain.envelope.exterior.coords) + ORIGIN).T)
    squares = [(a, b) for a in range(int(min(e) // 1000), int(max(e) // 1000) + 1) for b in range(int(min(n) // 1000), int(max(n) // 1000) + 1)]
    squares = [sq for sq in squares if square_shape(sq).intersects(domain)]
    old = [sq for sq in squares if sq not in new and square_shape(sq).intersects(town)]
    use = fetch2015(town, old, work)

    (work / "cells").mkdir(parents=True, exist_ok=True)
    jobs = [(sq, [new[sq]], 2025, work / f"cells/{sq[0]}_{sq[1]}_2025.npz") for sq in squares if sq in new]
    jobs += [(sq, use[sq], 2015, work / f"cells/{sq[0]}_{sq[1]}_2015.npz") for sq in old if sq in use]
    print(len(jobs), "squares to search", flush=True)
    with ProcessPoolExecutor(2) as pool:
        for line in pool.map(read_square, jobs):
            print(line, flush=True)

    cells = []
    for *_, f in jobs:
        if f.exists():
            d = np.load(f)
            cells.append((f, d["at"], d["at"] + d["ground"].shape[::-1]))
    have = {(sq, year) for sq, _, year, f in jobs if f.exists()}

    def survey(x, y):
        """rules.SURVEYS for each spot (feet)."""
        e, n = to_utm(np.asarray(x) + ORIGIN[0], np.asarray(y) + ORIGIN[1])
        inside = shapely.contains_xy(town, x, y)
        return np.array([crown_survey((sq, 2025) in have, t and (sq, 2015) in have)
                         for sq, t in zip(zip((e // 1000).astype(int).tolist(), (n // 1000).astype(int).tolist()), inside.tolist())], int)

    built, hard, decked = ground_shapes(data)
    lo = np.floor(np.array(domain.bounds[:2]) / CELL).astype(int)
    hi = np.ceil(np.array(domain.bounds[2:]) / CELL).astype(int)
    found = []
    for j0 in range(lo[1], hi[1], BLOCK):
        for i0 in range(lo[0], hi[0], BLOCK):
            if not domain.intersects(box(i0 * CELL, j0 * CELL, (i0 + BLOCK) * CELL, (j0 + BLOCK) * CELL)):
                continue
            a, b, w, h = i0 - MARGIN, j0 - MARGIN, BLOCK + 2 * MARGIN, BLOCK + 2 * MARGIN
            chm = mosaic(cells, a, b, w, h)
            chm[mask(decked, a, b, w, h)] = 0
            walls = mask(built, a, b, w, h)
            tops, chm, clear = find(chm, walls)
            paved = mask(hard, a, b, w, h) if tops else None
            for i, j, z, wide in tops:
                if not (MARGIN <= i < MARGIN + BLOCK and MARGIN <= j < MARGIN + BLOCK) or mast(z, wide):
                    continue
                if paved[i, j]:                 # the crown hangs over the street: the trunk stands beside it
                    a0, b0 = max(0, i - 5), max(0, j - 5)
                    fi, fj = np.nonzero(~paved[a0:i + 6, b0:j + 6] & ~walls[a0:i + 6, b0:j + 6])
                    if not len(fi):
                        continue
                    q = np.argmin((fi + a0 - i) ** 2 + (fj + b0 - j) ** 2)
                    i, j = int(fi[q]) + a0, int(fj[q]) + b0
                x, y = (a + j + 0.5) * CELL, (b + h - i - 0.5) * CELL
                # Sizes in whole feet: the survey is no finer, and the file is smaller for it.
                found.append([round(x * 10), round(y * 10), round(z) * 10, round(max(8, min(wide, 60))) * 10, 0, round(min(60, float(clear[i, j]))) * 10])
    x, y = (np.array([[r[0], r[1]] for r in found]) / 10).T
    kind, keep = survey(x, y), shapely.contains_xy(domain, x, y)
    found = [r + [int(k)] for r, k, ok in zip(found, kind, keep) if k and ok]
    found = standing(found, raw)

    # The satellite crowns stay where no survey was read.
    rows = [r[:6] for r in unpack(canopy)]
    x, y = (np.array([[r[0], r[1]] for r in rows]) / 10).T
    satellite = [r + [0] for r, k in zip(rows, survey(x, y)) if not k]
    rows = satellite + found

    # Trees mapped one by one in OpenStreetMap, linked as build_data.py links them.
    for r in rows:
        r[4] = 0
    mapped = load("city/trees.json")["trees"]
    crowns = shapely.STRtree(shapely.points([[r[0] / 10, r[1] / 10] for r in rows]))
    pairs = []
    for m, t in enumerate(mapped):
        p = shapely.Point(t[1] / 10, t[2] / 10)
        pairs += [(p.distance(crowns.geometries[i]), m, int(i)) for i in crowns.query(p, "dwithin", distance=20)]
    used_t, used_c = set(), set()
    for _, m, i in sorted(pairs):
        if m not in used_t and i not in used_c:
            used_t.add(m)
            used_c.add(i)
            rows[i][4] = mapped[m][0]

    canopy["source"] = ("Crown heights and widths: USGS 3DEP lidar of 2015 and 2025 (public domain), else Meta and World Resources Institute, "
                        "Canopy Height Maps v2 (CC BY 4.0); crowns gone by 2025 left out using City of Charlottesville Land Cover "
                        "Classification 2025 (CC BY 4.0)")
    print("mapped trees with a crown", len(used_t))
    write(canopy, ashore(rows, data, built, hard), town, data, M)


if __name__ == "__main__":
    if sys.argv[1] == "--water":
        sys.exit(only_water(Path(sys.argv[2])))
    RAW, DATA = Path(sys.argv[1]), Path(sys.argv[2])
    main(RAW, DATA, Path(sys.argv[3]) if len(sys.argv) > 3 else RAW / "trees")
