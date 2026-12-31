"""Measure church steeples in the laser surveys, after county.py: python3 build/steeples.py <raw> <data>

A City outline has one height, so a church is drawn without its steeple. This finds the steeple of each place of worship
in the USGS lidar (2024 where it was read, else 2015; public domain) and fits a simple shape to the points on it: up to
two square stages, turned like the building, and a pyramid. It writes data/walk/steeples.json. A steeple is kept only
where the points are mostly single echoes (a tree sends several back), stand well above the roof around them, and lie
close to the fitted shape. So a church with a tree over its tower gets none, and nothing is guessed.
"""
import json, re, sys
from pathlib import Path
import numpy as np
import pyproj
import shapely
from scipy.optimize import differential_evolution
from shapely.geometry import Point, Polygon

sys.path.insert(0, str(Path(__file__).parent))
import roof_levels as roofs  # noqa: E402  (reads <raw> <data> from the command line)
from rules import in_city  # noqa: E402

RAW, DATA = Path(sys.argv[1]), Path(sys.argv[2])
WORSHIP = re.compile(r"\b(church|chapel|synagogue|temple|mosque|religion|worship)\b", re.I)
WIDE = 16      # feet from the middle of a steeple to its farthest point
OVER = 14      # feet over the roof around it, at least
SINGLE = 0.3   # share of single echoes, at least: louvres and thin spires send several too
CLOSE = 1.0    # feet from the points to the fitted shape, at most, for half of them
LEAST = 20     # points on it


def churches():
    """{row: (outline in feet, name)} of the buildings that a record calls a place of worship."""
    B = {b[0]: b for f in sorted((DATA / "walk/tiles").glob("*.json")) for t in json.load(open(f)).values() for b in t["b"]}
    outline = {}
    for row, b in B.items():
        g = shapely.unary_union([Polygon(np.reshape(r[0], (-1, 2)), [np.reshape(h, (-1, 2)) for h in r[1:]]).buffer(0) for r in b[5]])
        outline[row] = shapely.transform(g, lambda a: a / 10)
    rows, out = list(outline), {}
    tree = shapely.STRtree([outline[r] for r in rows])
    for x, y, name, tag, *_ in json.load(open(DATA / "walk/signs.json"))["signs"]:
        if WORSHIP.search(f"{name} {tag}"):
            at = Point(x / 10, y / 10)
            row = rows[int(tree.nearest(at))]
            if outline[row].distance(at) < 40:
                out.setdefault(row, name)
    to = pyproj.Transformer.from_crs(4326, 2284, always_xy=True).transform
    for e in json.load(open(RAW / "county/osm.json"))["elements"]:
        t, ring = e.get("tags", {}), e.get("geometry")
        if (t.get("amenity") == "place_of_worship" or t.get("building") in ("church", "chapel", "synagogue", "temple", "mosque")) and (ring or "lat" in e):
            x, y = to([q["lon"] for q in ring or [e]], [q["lat"] for q in ring or [e]])
            at = Point(np.mean(x) - roofs.OX, np.mean(y) - roofs.OY)
            row = rows[int(tree.nearest(at))]
            if outline[row].distance(at) < 40:
                out.setdefault(row, t.get("name", ""))
    F = json.load(open(DATA / "walk/fronts.json"))
    for row, parcel, main, *_ in F["structures"]:
        P = F["parcels"][parcel]
        if main and WORSHIP.search(F["uses"][P[7]]):
            out.setdefault(row, P[11])
    for row, b in B.items():
        if WORSHIP.search(b[2]):
            out[row] = b[2]
    return {row: (outline[row], name) for row, name in sorted(out.items())}


def curve(q, top):
    """The side of the shape, from the foot up, as (half width, height) corners."""
    w1, h1, w2, h2, w3 = q
    return np.array([[w1, -99], [w1, h1], [w2, h1], [w2, h2], [w3, h2], [0, top]])


def off(line, r, z):
    """How far each point is from the side of the shape."""
    a, d = line[:-1], np.diff(line, axis=0)
    p = np.c_[r, z][:, None] - a
    t = np.clip((p * d).sum(-1) / np.maximum((d * d).sum(-1), 1e-9), 0, 1)
    return np.hypot(*np.moveaxis(p - t[..., None] * d, -1, 0)).min(1)


def steeple(poly, points):
    p, c = points.near(poly.buffer(12).bounds)
    if len(p) < 30:
        return None
    ground = p[c[:, 0] == 2, 2]
    m = shapely.contains_xy(poly.buffer(2), p[:, 0], p[:, 1]) & ~np.isin(c[:, 0], (2, 7, 18))
    if len(ground) < 3 or m.sum() < 30:
        return None
    p, c, g = p[m], c[m], float(np.median(ground))
    z, tip = p[:, 2] - g, None
    for i in np.argsort(-z)[:40]:  # the highest point that is not alone
        near = np.hypot(*(p[:, :2] - p[i, :2]).T)
        if ((near < 9) & (z > z[i] - 15)).sum() >= 6:
            tip = i
            break
    if tip is None:
        return None
    ring = (near > WIDE + 2) & (near < 40)
    roof = float(np.percentile(z[ring], 90)) if ring.sum() > 5 else 0
    high = (near < WIDE + 2) & (z > roof + 2) & (z <= z[tip] + 0.1)
    if z[tip] - roof < OVER or high.sum() < LEAST or (c[high, 2] == 1).mean() < SINGLE:
        return None
    r = np.array(poly.minimum_rotated_rectangle.exterior.coords)
    e = r[1:] - r[:-1]
    ux, uy = e[np.argmax(np.hypot(*e.T))] / np.hypot(*e.T).max()
    turn, q, up, top = np.array([[ux, uy], [-uy, ux]]), p[high, :2] - p[tip, :2], z[high], float(z[tip])
    q = q @ turn.T
    # As many points in the thin upper half as below it, or the wide foot would decide everything.
    heavy = 1 / np.maximum(1, np.histogram(up, np.arange(0, 400, 4))[0])[(up // 4).astype(int)]

    def cost(v):
        cx, cy, w1, f1, s2, f2, s3 = v
        h1, w2 = roof + f1 * (top - roof), w1 * s2
        h2 = h1 + f2 * (top - h1)
        d = off(curve((w1, h1, w2, h2, w2 * s3), top), np.abs(q - (cx, cy)).max(1), up)
        return float((heavy * np.minimum(d, 4)).sum() / heavy.sum()) + 0.004 * w1

    fit = differential_evolution(cost, [(-9, 9), (-9, 9), (2, 13), (0, 1), (0.25, 1), (0, 0.9), (0.3, 1)], seed=1, maxiter=400, popsize=20, tol=1e-6)
    cx, cy, w1, f1, s2, f2, s3 = fit.x
    h1, w2 = roof + f1 * (top - roof), w1 * s2
    h2 = h1 + f2 * (top - h1)
    shape = (w1, h1, w2, h2, w2 * s3)
    d = off(curve(shape, top), np.abs(q - (cx, cy)).max(1), up)
    x, y = p[tip, :2] + np.array([cx, cy]) @ turn
    return dict(at=(x, y), turn=np.degrees(np.arctan2(uy, ux)) % 90, ground=g, roof=roof, top=top, shape=shape, points=int(high.sum()), single=float((c[high, 2] == 1).mean()), miss=float(np.median(d)), far=float(np.percentile(d, 90)))


def main():
    inside = in_city(json.load(open(DATA / "walk/manifest.json"))["city_rows"])
    known = churches()
    old, far = np.load(RAW / "lidar2015.npz"), np.load(RAW / "county/lidar2015.npz")
    new = [(p, c) for _, p, c in roofs.survey2024()] + [(d["p"], d["c"]) for d in map(np.load, sorted((RAW / "county24").glob("*.npz")))]
    late = roofs.Points(np.concatenate([p for p, _ in new]), np.concatenate([c for _, c in new]))
    first = {True: roofs.Points(old["p"], old["c"]), False: roofs.Points(far["p"], far["c"])}
    rows = []
    for row, (poly, name) in known.items():
        for year, points in ((2024, late), (2015, first[inside(row)])):
            got = steeple(poly, points)
            if got:
                w1, h1, w2, h2, w3 = got["shape"]
                good = got["miss"] <= CLOSE
                print("keep" if good else "drop", row, name[:40], year, f"{got['points']} points, {got['single']:.2f} single, off by {got['miss']:.1f} ft, 9 in 10 by {got['far']:.1f}; roof {got['roof']:.0f}, {2 * w1:.0f} ft wide to {h1:.0f}, {2 * w2:.0f} to {h2:.0f}, {2 * w3:.0f} to a tip at {got['top']:.0f}")
                if good:
                    g = got["ground"]
                    if w1 > 10 and h1 < got["roof"] + 11 and w1 > 1.3 * w2:  # the roof the steeple stands on, not a stage of it
                        w1, h1 = w2, h2
                    rows.append([row, year, round(float(got["at"][0]) * 10), round(float(got["at"][1]) * 10), round(got["turn"]), *[round(float(v), 1) for v in (g + got["roof"], 2 * w1, g + h1, 2 * w2, g + h2, 2 * w3, g + got["top"])]])
                break
    doc = {"source": "USGS 3DEP lidar, 2015 and 2024, public domain. A square shape fitted to the points on each steeple. Heights in feet above sea level (NAVD88), widths in feet",
           "fields": ["row", "survey", "x", "y", "turn, degrees from east", "roof around it", "width of the first stage", "its top", "width of the second", "its top", "width at the foot of the spire", "tip"], "rows": rows}
    json.dump(doc, open(DATA / "walk/steeples.json", "w"), separators=(",", ":"))
    print(len(rows), "steeples on", len(known), "places of worship")


if __name__ == "__main__":
    main()
