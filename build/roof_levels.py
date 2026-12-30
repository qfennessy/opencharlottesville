"""Measure roofs in the laser surveys, after build_data.py: python3 build/roof_levels.py <raw> <data>

A City outline has one height, but many large buildings have several roof levels: a tower on a low base, or a wing.
This writes data/walk/levels.json, which cuts such an outline into parts, each with its own measured roof. It also
corrects data/walk/heights.json where a roof is far from the recorded height or no height is recorded. A corrected
row keeps the City's own figure as its fourth value, so running this again gives the same answer.
- USGS lidar, 2015, public domain, from the open copy on Amazon S3: about one point per square metre, 1 GB in memory.
- USGS lidar, 2024, public domain: any <raw>/laz24/*.laz tile is used in place of 2015 over its square kilometre.
A building newer than 2015 is measured only where there is a 2024 tile. Trees are told from roofs by their echoes:
a roof sends one echo back, and a tree several.
"""
import io, json, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import numpy as np
import pyproj, shapely
from scipy import ndimage
from shapely.geometry import MultiPolygon, Polygon, box

RAW, DATA = Path(sys.argv[1]), Path(sys.argv[2])
OX, OY = 11486000, 3901000
EPT, DEPTH = "https://usgs-lidar-public.s3.amazonaws.com/VA_ChesapeakeBaySouth_2015/", 14
FT = 3937 / 1200
SURVEY = RAW / "lidar2015.npz"  # the points read, kept for the next run
SOURCES = {2015: "2015 USGS lidar", 2024: "2024 USGS lidar"}
CELL = 4.0       # feet: the grid a roof is read on, turned to the building's own walls
LARGE = 2500     # square feet: smaller buildings keep one height
LEAST = 700      # square feet: the smallest roof level drawn
FLAT = 1.6       # feet of rise across 8 ft, at most, on a flat roof: a slope of 2 in 12 is more
STEP = 9.0       # feet between two roof levels, at least


def get(path):
    for k in range(5):
        try:
            return urllib.request.urlopen(urllib.request.Request(EPT + path, headers={"User-Agent": "open-city-walk-build/1.0"}), timeout=60).read()
        except OSError as e:
            err = e
            time.sleep(1 + k)
    raise err


def survey2015(corners):
    """Points of the 2015 survey near the structures: x, y, z in feet, and class, return number, number of returns."""
    path = SURVEY
    if path.exists():
        d = np.load(path)
        return d["p"], d["c"]
    import laspy
    b = json.loads(get("ept.json"))["bounds"]
    X, Y = pyproj.Transformer.from_crs(2284, 3857, always_xy=True).transform(corners[:, 0] + OX, corners[:, 1] + OY)
    back = pyproj.Transformer.from_crs(3857, 2284, always_xy=True).transform
    near = {}
    for d in range(DEPTH + 1):
        s = (b[3] - b[0]) / 2**d
        near[d] = set(zip(((X - b[0]) // s).astype(int).tolist(), ((Y - b[1]) // s).astype(int).tolist()))
    nodes, todo = [], ["0-0-0-0"]
    with ThreadPoolExecutor(16) as pool:
        while todo:
            pages, todo = list(pool.map(lambda k: json.loads(get(f"ept-hierarchy/{k}.json")), todo)), []
            for page in pages:
                for k, n in page.items():
                    d, x, y, _ = map(int, k.split("-"))
                    if d <= DEPTH and (x, y) in near[d]:
                        todo.append(k) if n == -1 else nodes.append(k) if n > 0 else None

        def read(k):
            a = laspy.read(io.BytesIO(get(f"ept-data/{k}.laz")))
            x, y = np.asarray(a.x), np.asarray(a.y)
            m = (x > X.min() - 30) & (x < X.max() + 30) & (y > Y.min() - 30) & (y < Y.max() + 30)
            e, n = back(x[m], y[m])
            return (np.c_[e - OX, n - OY, np.asarray(a.z)[m] * FT].astype("f4"),
                    np.c_[np.asarray(a.classification)[m], np.asarray(a.return_number)[m], np.asarray(a.number_of_returns)[m]].astype("u1"))
        got = list(pool.map(read, nodes))
    p, c = np.concatenate([g[0] for g in got]), np.concatenate([g[1] for g in got])
    np.savez(path, p=p, c=c)
    return p, c


def survey2024():
    """The same from each downloaded 2024 tile, with the UTM square it covers."""
    import laspy
    back = pyproj.Transformer.from_crs(32617, 2284, always_xy=True).transform
    for path in sorted((RAW / "laz24").glob("*.laz")):
        a = laspy.read(path)
        x, y = np.asarray(a.x), np.asarray(a.y)
        e, n = back(x, y)
        yield ((int(np.median(x) // 1000), int(np.median(y) // 1000)), np.c_[e - OX, n - OY, np.asarray(a.z) * FT].astype("f4"),
               np.c_[np.asarray(a.classification), np.asarray(a.return_number), np.asarray(a.number_of_returns)].astype("u1"))


class Points:
    """Points in 20 ft squares, for a quick look-up."""
    def __init__(self, p, c):
        k = self.key(p[:, 0], p[:, 1])
        o = np.argsort(k, kind="stable")
        self.k, self.p, self.c = k[o], p[o], c[o]

    @staticmethod
    def key(x, y):
        return np.floor((x + 20000) / 20).astype(np.int64) * 4000 + np.floor((y + 20000) / 20).astype(np.int64)

    def near(self, bounds):
        x0, y0, x1, y1 = [int((v + 20000) // 20) for v in bounds]
        at = [np.arange(np.searchsorted(self.k, i * 4000 + y0), np.searchsorted(self.k, i * 4000 + y1, side="right")) for i in range(x0, x1 + 1)]
        at = np.concatenate(at)
        return self.p[at], self.c[at]


def roof(poly, points):
    """What stands on an outline: its ground, roof points, and whether they read as a roof. None if nothing does."""
    p, c = points.near(poly.buffer(12).bounds)
    if len(p) < 12:
        return None
    ground = p[(c[:, 0] == 2) & shapely.contains_xy(poly.buffer(12), p[:, 0], p[:, 1]), 2]
    if len(ground) < 3:
        return None
    g = float(np.median(ground))
    m = (c[:, 1] == c[:, 2]) & ~np.isin(c[:, 0], (7, 18)) & (p[:, 2] < g + 300) & shapely.contains_xy(poly, p[:, 0], p[:, 1])
    up = m & (c[:, 0] != 2) & (p[:, 2] > g + 6)
    if up.sum() < 8 or up.sum() < 0.6 * m.sum() or (c[up, 2] == 1).mean() < 0.75:
        return None
    return g, p[up]


def cells(poly, p):
    """The roof on a grid turned to the building's longest side, with the gaps filled from the nearest cell."""
    r = np.array(poly.minimum_rotated_rectangle.exterior.coords)
    e = r[1:] - r[:-1]
    ux, uy = e[np.argmax(np.hypot(*e.T))] / np.hypot(*e.T).max()
    turn = np.array([[ux, uy], [-uy, ux]])
    q, corners = p[:, :2] @ turn.T, r @ turn.T
    lo = corners.min(0) - CELL
    w, h = (np.ceil((corners.max(0) + CELL - lo) / CELL)).astype(int)
    k = np.floor((q[:, 1] - lo[1]) / CELL).astype(int) * w + np.floor((q[:, 0] - lo[0]) / CELL).astype(int)
    o = np.lexsort((p[:, 2], k))
    u, start, count = np.unique(k[o], return_index=True, return_counts=True)
    G = np.full(w * h, np.nan)
    G[u] = p[o, 2][start + count // 2]
    G = fill(G.reshape(h, w))
    x, y = np.meshgrid(lo[0] + (np.arange(w) + 0.5) * CELL, lo[1] + (np.arange(h) + 0.5) * CELL)
    c = np.stack([x, y], -1) @ turn
    return ndimage.median_filter(G, 3), shapely.contains_xy(poly, c[..., 0], c[..., 1]), lo, turn


def fill(G):
    bad = ~np.isfinite(G) if G.dtype.kind == "f" else G < 0
    return G[tuple(ndimage.distance_transform_edt(bad, return_distances=False, return_indices=True))] if bad.any() else G


def region(mask, lo, turn):
    """The outline of some cells, with one-cell steps in its sides taken out."""
    rows = []
    for j, row in enumerate(mask):
        edge = np.flatnonzero(np.diff(np.r_[0, row.astype(int), 0]))
        rows += [box(lo[0] + a * CELL, lo[1] + j * CELL, lo[0] + b * CELL, lo[1] + (j + 1) * CELL) for a, b in zip(edge[::2], edge[1::2])]
    g = shapely.unary_union(rows)
    g = g.buffer(CELL * 1.1, join_style=2).buffer(-CELL * 2.2, join_style=2).buffer(CELL * 1.1, join_style=2).simplify(CELL * 0.9)
    return shapely.transform(g, lambda a: a @ turn)


def split(poly, p, g, rise=FLAT):
    """The roof levels of a large building, lowest first: [(polygon, height above sea level)], or None for one level."""
    G, inside, lo, turn = cells(poly, p)
    n = inside.sum()
    flat = inside & (ndimage.maximum_filter(G, 3) - ndimage.minimum_filter(G, 3) < rise)
    if flat.sum() < 0.35 * n or flat.sum() * CELL**2 < LEAST:
        return None  # a pitched or curved roof has no levels
    z, need = G[flat], max(LEAST * 0.5 / CELL**2, 0.03 * n)
    hist = np.histogram(z, np.arange(g, g + 300, 1.0))[0]
    heap, peaks = np.convolve(hist, np.ones(5), "same"), []
    while heap.max() >= need:
        j = int(heap.argmax())
        peaks.append(float(np.median(z[np.abs(z - (g + j + 0.5)) <= 3])))
        heap[max(0, j - int(STEP) + 1):j + int(STEP)] = 0
    keep = []
    for t in peaks:  # the largest first
        if t > g + 8 and all(abs(t - k) >= STEP - 1 for k in keep):
            keep.append(t)
    peaks = sorted(keep)
    if len(peaks) < 2:
        return None
    label = np.abs(G[..., None] - np.array(peaks)).argmin(-1)
    for _ in range(3):  # a level too small to draw goes to its neighbours
        for k in range(len(peaks)):
            part, count = ndimage.label(label == k)
            size = ndimage.sum(inside, part, np.arange(1, count + 1)) * CELL**2 if count else []
            label[np.isin(part, 1 + np.flatnonzero(np.asarray(size) < LEAST))] = -1
        if (label < 0).all():
            return None
        label = fill(label)
    used = [k for k in range(len(peaks)) if (inside & (label == k)).any()]
    if len(used) < 2:
        return None
    # Each level is drawn as what is at least that high, less what is higher, so the parts neither overlap nor leave gaps.
    above = [poly] + [region(np.isin(label, used[i:]), lo, turn).intersection(poly) for i in range(1, len(used))] + [Polygon()]
    for i in range(len(used) - 1, 0, -1):
        above[i] = shapely.unary_union([above[i], above[i + 1]])
    out = []
    for i, k in enumerate(used):
        part = above[i].difference(above[i + 1])
        keep = shapely.unary_union([q for q in polygons(part.buffer(-3, join_style=2).buffer(3.01, join_style=2).intersection(part)) if q.area > 150])
        if i + 1 < len(used):
            above[i + 1] = above[i + 1].union(part.difference(keep).buffer(0.02))  # slivers go up a level
            keep = above[i].difference(above[i + 1])
        ps = [q for q in polygons(keep) if q.area > 60]
        if not ps:
            continue
        mine = inside & flat & (label == k)
        out.append((MultiPolygon(ps), float(np.median(G[mine] if mine.any() else G[inside & (label == k)]))))
    return out if len(out) > 1 and out[-1][1] - out[0][1] >= STEP else None


def polygons(g):
    return [] if g.is_empty else [g] if g.geom_type == "Polygon" else [p for q in g.geoms for p in polygons(q)] if hasattr(g, "geoms") else []


def spurs(ring):
    """A closed ring (tenths of a foot) without the points where it doubles back on itself: a sliver under 0.3 ft wide
    along another part's wall would draw that wall twice."""
    p = [tuple(q) for q in np.reshape(ring, (-1, 2)).tolist()][:-1]
    k = 0
    while len(p) >= 3 and k < len(p):
        (ax, ay), (bx, by), (cx, cy) = p[k - 1], p[k], p[(k + 1) % len(p)]
        ux, uy, vx, vy = ax - bx, ay - by, cx - bx, cy - by
        far = max(np.hypot(ux, uy), np.hypot(vx, vy))
        if far == 0 or ux * vx + uy * vy > 0 and abs(ux * vy - uy * vx) / far < 3:
            del p[k]
            k = 0
        else:
            k += 1
    return [c for q in [*p, p[0]] for c in q] if len(p) >= 3 else []


def rings(poly):
    out = []
    for r in [poly.exterior, *poly.interiors]:
        a = spurs(np.rint(np.array(r.coords) * 10).astype(int))
        if a:
            out.append(a)
    return out


def main():
    tiles = [b for f in sorted((DATA / "walk/tiles").glob("*.json")) for t in json.load(open(f)).values() for b in t["b"]]
    outline = {}
    for b in tiles:
        g = shapely.unary_union([Polygon(np.reshape(r[0], (-1, 2)), [np.reshape(h, (-1, 2)) for h in r[1:]]).buffer(0) for r in b[5]])
        outline[b[0]] = shapely.transform(g, lambda a: a / 10)
    city = {b[0]: b[1].startswith("City") for b in tiles}
    middle = {b[0]: np.mean([c for r in b[5] for c in np.reshape(r[0], (-1, 2))], 0) / 10 for b in tiles}  # as boxOf in meshes.mjs
    T = json.load(open(DATA / "layers/terrain.json"))
    grid, V = T["grid"], np.array(T["values"], float).reshape(T["grid"]["rows"], T["grid"]["cols"]) / 10
    if T.get("differences"):
        V = np.cumsum(V, 1)

    def ground(x, y):
        return float(ndimage.map_coordinates(V, [[(grid["north"] - y) / grid["step"]], [(x - grid["west"]) / grid["step"]]], order=1, mode="nearest")[0])
    F = json.load(open(DATA / "walk/fronts.json"))
    year = {s[0]: F["parcels"][s[1]][4] or 0 for s in F["structures"] if s[2]}
    H = json.load(open(DATA / "walk/heights.json"))
    H["sources"] = H["sources"][:5] + [SOURCES[2015]]
    # Back to what build_data.py wrote, for a second run.
    first = {r[0]: r if len(r) == 3 else [r[0], r[3], r[4]] if r[3] else None for r in H["rows"]}
    heights = {k: list(r) for k, r in first.items() if r}

    seen = {row: (2015, roof(g, P)) for P in [Points(*survey2015(np.concatenate([shapely.get_coordinates(g) for g in outline.values()])))] for row, g in outline.items()}
    utm = pyproj.Transformer.from_crs(2284, 32617, always_xy=True).transform
    for square, p, c in survey2024():
        P, n = Points(p, c), 0
        for row, g in outline.items():
            e, no = utm(np.array(g.bounds[::2]) + OX, np.array(g.bounds[1::2]) + OY)
            if (e // 1000 == square[0]).all() and (no // 1000 == square[1]).all():
                n, now = n + 1, roof(g, P)
                if now or year.get(row, 0) >= 2014:  # under trees, 2015 may still show the roof
                    seen[row] = 2024, now
        print("2024 tile", square, n, "structures")

    levels, fixed, found = {}, 0, 0
    for row, (when, r) in seen.items():
        if r is None or when == 2015 and year.get(row, 0) >= 2014:
            continue
        g, p = r
        mid, old = float(np.median(p[:, 2])), heights.get(row)
        h = mid - ground(*middle[row])
        # A City outline with no height is new, so in 2015 something else stood there. So it did where 2024 differs.
        if when == 2015 and (old is None and city[row] or old and old[2] == 1 and abs(h - old[1]) > 8):
            continue
        poly, src = outline[row], 5 if when == 2015 else 1
        parts = split(poly, p, g) if poly.area >= LARGE else None
        if not parts and poly.area >= 6000:  # a cluttered roof, where one part clearly stands over the rest
            parts = split(poly, p, g, 2 * FLAT)
            parts = parts if parts and parts[-1][1] - parts[0][1] >= 25 else None
        if parts:
            levels[row] = [when, [[round(top, 1), [rings(q) for q in polys.geoms]] for polys, top in parts]]
        if not 7 < h < 300:
            continue
        if old is None:
            heights[row], found = [row, round(h, 1), src, 0, 0], found + 1
        elif old[2] != 1 and abs(h - old[1]) > max(8, 0.3 * old[1]):
            heights[row], fixed = [row, round(h, 1), src, old[1], old[2]], fixed + 1
    H["basis"] = "City HeightFt, else USGS lidar, OpenStreetMap or Overture Maps; USGS lidar where it differs by over 8 ft and 30 percent. A changed row ends with the height it replaced and its source"
    H["rows"] = [heights[k] for k in sorted(heights)]
    json.dump(H, open(DATA / "walk/heights.json", "w"), separators=(",", ":"))
    out = dict(source="USGS lidar, public domain: roof heights in feet above sea level (NAVD88)", sources={str(k): v for k, v in SOURCES.items()},
               fields=["row", "survey", "parts: [roof, polygons]"], rows=[[k, *levels[k]] for k in sorted(levels)])
    json.dump(out, open(DATA / "walk/levels.json", "w"), separators=(",", ":"))
    print(len(levels), "buildings with several roof levels,", sum(len(v[1]) for v in levels.values()), "parts;", fixed, "heights corrected,", found, "added")


if __name__ == "__main__":
    main()
