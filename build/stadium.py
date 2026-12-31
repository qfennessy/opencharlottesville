"""Measure Scott Stadium: python3 build/stadium.py <raw>, after build/fetch_county.py and build/roof_levels.py.

Writes charlottesville/walk/src/stadium-sizes.mjs, the numbers that stadium.mjs draws from.
- Where the seats are: the aisles, the end sections, the field and the video board that OpenStreetMap maps
  (<raw>/county/osm.json).
- How high they are: the USGS lidar of 2015 (<raw>/lidar2015.npz), about one point every 3 ft. Along each aisle the
  script finds the foot and the back of the seats, and it takes one rise from front to back for each deck, because the
  aisles agree within about half a foot.
Feet, from the walk's origin, and above sea level. Needs numpy, pyproj and shapely.
"""
import json, sys
from pathlib import Path
import numpy as np
import pyproj, shapely

RAW, ROOT = Path(sys.argv[1]), Path(__file__).resolve().parents[1]
MID = np.array([-7030.0, -1998.0])          # the middle of the field, about
PITCH, BOARD, SECTIONS = 223468515, 339411151, ("101", "131", "501", "539")
to = pyproj.Transformer.from_crs(4326, 2284, always_xy=True).transform
WAYS = {e["id"]: e for e in json.load(open(RAW / "county/osm.json"))["elements"] if e["type"] == "way" and e.get("geometry")}


def feet(e):
    x, y = to([q["lon"] for q in e["geometry"]], [q["lat"] for q in e["geometry"]])
    return np.column_stack([np.array(x) - 11486000, np.array(y) - 3901000])


p = np.load(RAW / "lidar2015.npz")["p"]
p = p[(np.abs(p[:, 0] - MID[0]) < 520) & (np.abs(p[:, 1] - MID[1]) < 560) & (p[:, 2] < 800)].astype(float)


def along(a, b, lo, hi, step=1.5, side=9):
    """Heights along the line from a to b: distance from a, and the middle height of the points there."""
    d = (b - a) / np.hypot(*(b - a))
    s, o = (p[:, :2] - a) @ d, np.abs((p[:, :2] - a) @ [-d[1], d[0]])
    near = o < side
    S = np.arange(lo, hi, step)
    return d, S, np.array([np.median(p[m, 2]) if (m := near & (np.abs(s - u) < 2)).sum() > 1 else np.nan for u in S]), s[near], p[near, 2]


def fit(a, b, lo, hi, low, high):
    """Where the seats pass `low` and `high` along a line, from a curve through the points between the two."""
    d, S, z, s, h = along(a, b, lo, hi)
    runs = []                               # unbroken runs of heights between the two: the longest is the seats
    for u in S[(z >= low) & (z <= high)]:
        if runs and u - runs[-1][1] <= 6:
            runs[-1][1] = u
        else:
            runs.append([u, u])
    start, stop = max(runs, key=lambda r: r[1] - r[0], default=(0, 0))
    m = (s >= start) & (s <= stop) & (h >= low - 1) & (h <= high + 1)
    if stop - start < 20:
        return None
    c = np.polyfit(h[m], s[m], 2)
    for _ in range(3):                      # without the people, rails and posts
        off = np.abs(np.polyval(c, h[m]) - s[m])
        keep = np.flatnonzero(m)[off < 4]
        m = np.zeros(len(s), bool)
        m[keep] = True
        c = np.polyfit(h[m], s[m], 2)
    ends = np.polyval(c, [low, high])
    f = (s[m] - ends[0]) / (ends[1] - ends[0])
    return a + d * ends[0], a + d * ends[1], f, h[m]


lines = dict(lower=[], upper=[])
for e in WAYS.values():
    if e.get("tags", {}).get("highway") != "steps":
        continue
    q = feet(e)
    if np.hypot(*(q.mean(0) - MID)) > 470 or np.hypot(*(q[-1] - q[0])) < 38:
        continue
    r = np.hypot(*(q - MID).T)
    a, b = (q[0], q[-1]) if r[0] < r[-1] else (q[-1], q[0])
    lines["lower" if min(r) < 230 and np.hypot(*(b - a)) > 80 else "upper"].append((a, b, None))
names = {e["tags"]["name"]: feet(e)[:-1] for e in WAYS.values() if e.get("tags", {}).get("building") == "stadium" and e["tags"].get("name") in SECTIONS}
for deck, name, start in (("lower", "101", True), ("lower", "131", False), ("upper", "501", True), ("upper", "539", False)):
    # The open end of a deck: the long side of its last section that looks at the hill.
    q = names[name]
    h = shapely.convex_hull(shapely.MultiPoint(q))
    box = np.array(shapely.minimum_rotated_rectangle(h).exterior.coords)[:-1]
    hill = np.array([-7330.0, -1660.0])
    k = min(range(4), key=lambda i: np.hypot(*((box[i] + box[(i + 1) % 4]) / 2 - hill)) + (0 if np.hypot(*(box[i] - box[(i + 1) % 4])) > 40 else 999))
    a, b = box[k], box[(k + 1) % 4]
    if np.hypot(*(a - MID)) > np.hypot(*(b - MID)):
        a, b = b, a
    lines[deck].append((a, b, hill))

out, rise = {}, {}
# The first and the last row are a little outside the heights that are fitted, which leave out the rail and the walls.
for deck, low, high, lo, hi, first, last in (("lower", 522, 555, -14, 125, 521.5, 556), ("upper", 578.5, 604, -30, 75, 577.5, 606.5)):
    rows, F, H = [], [], []
    for a, b, hill in lines[deck]:
        off = np.zeros(2)
        if hill is not None:                # an end is read 14 ft inside its edge, where there are seats on both sides
            n = np.array([a[1] - b[1], b[0] - a[0]]) / np.hypot(*(b - a))
            off = 14 * n * (1 if n @ (hill - a) < 0 else -1)
        got = fit(a + off, b + off, lo, hi, low, high)
        if got is None:
            print(deck, "line left out at", a.round())
            continue
        front, back, f, h = got
        front, back = front - off, back - off
        rows.append((front, back))
        F.append(f)
        H.append(h)
    deep = np.array([np.hypot(*(y - x)) for x, y in rows])
    good = np.abs(deep - np.median(deep)) < 6
    for i in np.flatnonzero(~good):
        print(deck, "line left out at", rows[i][0].round(), "depth", deep[i].round())
    rows, F, H = ([x for x, g in zip(v, good) if g] for v in (rows, F, H))
    # Round the bowl clockwise from the north end, as a compass turns.
    angle = [(-np.degrees(np.arctan2(*((x + y) / 2 - MID)[::-1])) + 112) % 360 for x, y in rows]
    order = np.argsort(angle)
    F, H = np.concatenate(F), np.concatenate(H)
    at = np.linspace(0, 1, 9)
    prof = [float(np.median(H[np.abs(F - u) < 0.03])) for u in at]
    off = H - np.interp(F, at, prof)
    print(deck, len(rows), "lines; depth", [round(float(np.hypot(*(rows[i][1] - rows[i][0])))) for i in order], "rise", np.round(prof, 1), "half within", np.round(np.median(np.abs(off)), 2), "ft, 9 in 10 within", np.round(np.percentile(np.abs(off), 90), 2))
    # Out to the first and the last row, at the slope of the seats there.
    d0, d1 = (prof[0] - first) / (prof[1] - prof[0]) / 8, (last - prof[-1]) / (prof[-1] - prof[-2]) / 8
    rows = [(x - (y - x) * d0, y + (y - x) * d1) for x, y in rows]
    prof = np.interp(at, (np.concatenate([[-d0], at, [1 + d1]]) + d0) / (1 + d0 + d1), [first, *prof, last])
    out[deck] = [[round(float(v), 1) for q in rows[i] for v in q] for i in order]
    rise[deck] = [round(float(v), 1) for v in prof]

field = p[shapely.contains_xy(shapely.Polygon(feet(WAYS[PITCH])).buffer(-10), p[:, 0], p[:, 1])]
masts = []
high = p[p[:, 2] > 690]
while len(high):
    g = np.hypot(*(high[:, :2] - high[0, :2]).T) < 45
    if g.sum() > 40 and high[g, 2].max() > 720:
        q = high[g]
        c, v = q[:, :2].mean(0), np.linalg.svd(q[:, :2] - q[:, :2].mean(0), full_matrices=False)[2][0]
        masts.append([round(float(w), 1) for w in (*c, np.percentile(q[:, 2], 98), np.degrees(np.arctan2(v[1], v[0])) % 180)])
    high = high[~g]
b = p[shapely.contains_xy(shapely.Polygon(feet(WAYS[BOARD])).buffer(6), p[:, 0], p[:, 1]) & (p[:, 2] > 585)]
c, v = b[:, :2].mean(0), np.linalg.svd(b[:, :2] - b[:, :2].mean(0), full_matrices=False)[2][0]
u = (b[:, :2] - c) @ v
board = dict(ends=[[round(float(w), 1) for w in c + v * k] for k in np.percentile(u, [1, 99])], top=round(float(np.percentile(b[:, 2], 99)), 1))
face = b[(b[:, 2] > 608)]
# The front of the screen, towards the field, and the low building behind it.
n = np.array([-v[1], v[0]]) * (1 if np.array([-v[1], v[0]]) @ (MID - c) > 0 else -1)
board["front"] = round(float(np.percentile((face[:, :2] - c) @ n, 97)), 1)
house = shapely.Polygon(feet(WAYS[BOARD]))
h = p[shapely.contains_xy(house, p[:, 0], p[:, 1]) & ((p[:, :2] - c) @ n < -6) & (p[:, 2] > 566) & (p[:, 2] < 592)]
board.update(house=np.round(feet(WAYS[BOARD])[:-1], 1).tolist(), roof=round(float(np.median(h[:, 2])), 1))

# The colonnade on the hill: an arc of beams on posts. Where its inner edge runs, from a middle of its own.
ARC, WIDE = np.array([-7170.0, -1852.0]), 27
q = p[(p[:, 2] > 575.8) & (p[:, 2] < 578.6)]
e, a = np.hypot(*(q[:, :2] - ARC).T), np.degrees(np.arctan2(*(q[:, :2] - ARC).T[::-1])) % 360
arc = []
for t in np.arange(64, 202, 6):
    m = (np.abs(a - t) < 3) & (e > 165) & (e < 275)
    k = np.sort(e[m])
    if len(k) < 12:
        continue
    inner = k[max(range(len(k)), key=lambda i: ((k >= k[i]) & (k < k[i] + WIDE)).sum())]   # where the most points fall in its width
    arc.append((float(t), float(inner)))
t, e = np.array(arc).T
use = e > np.median(e) - 6                  # a post or a rail in front of the beams reads too near the middle
for _ in range(4):
    c = np.polyfit(t[use], e[use], 4)
    use = np.abs(np.polyval(c, t) - e) < 5
print("colonnade", use.sum(), "of", len(t), "readings, within", np.round(np.abs(np.polyval(c, t) - e)[use].max(), 1), "ft of the curve")
arc = [[round(float(v), 1) for v in (*(ARC + k * u), *(ARC + (k + WIDE) * u))] for w in range(60, 202, 5) for k, u in [(np.polyval(c, w), np.array([np.cos(np.radians(w)), np.sin(np.radians(w))]))]]
beams = round(float(np.median(p[(p[:, 2] > 575.8) & (p[:, 2] < 578.6) & (np.abs(np.hypot(*(p[:, :2] - ARC).T) - 210) < 12), 2])), 1)
sizes = dict(field=round(float(np.median(field[:, 2])), 1), pitch=np.round(feet(WAYS[PITCH])[:-1], 1).tolist(), rise=rise, lower=out["lower"], upper=out["upper"], masts=masts, board=board, colonnade=arc, beams=beams)
print({k: sizes[k] for k in ("field", "pitch", "masts", "board")})
text = json.dumps(sizes, separators=(",", ":")).replace('"lower":[[', '\n"lower":[[').replace('"upper":[[', '\n"upper":[[').replace('"masts"', '\n"masts"').replace('"colonnade"', '\n"colonnade"')
(ROOT / "charlottesville/walk/src/stadium-sizes.mjs").write_text("// Made by build/stadium.py, which says how. A line of seats is [front x, front y, back x, back y].\nexport default " + text + ";\n")
