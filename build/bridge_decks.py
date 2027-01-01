"""Bridge decks at their measured height: python3 build/bridge_decks.py <raw> data

The ground survey leaves bridges out, so a street that lies on the ground dips into the cut it should cross. This writes
data/walk/decks.json: the middle line of each bridge that OpenStreetMap maps, with the height of its deck every 10 ft.
- Height: USGS lidar, 2015, and the 2024 tile where there is one (build/roof_levels.py). The laser points that lie on one
  smooth line along the bridge are its deck. Points on trees, cars and the ground below are left out.
- Where the lidar holds no deck, a straight line between the ground at the two ends. The row says so.
- Width: the City's bridge outline. Where there is none, the width of the street, and the row says so.
The line runs on along the street past each end until the ground is as high as the deck, so nobody meets a step.
Run it after fine_ground.py, and rail_bridges.py after it: that adds the railway bridges to the same file.
"""
import json, re, sys
from collections import defaultdict
from pathlib import Path
import numpy as np
import shapely
from scipy.spatial import cKDTree
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import unary_union

RAW, OUT = Path(sys.argv[1]), Path(sys.argv[2])
sys.argv = [sys.argv[0], str(RAW), str(OUT)]
import roof_levels as roofs  # noqa: E402
from walk_ground import Ground  # noqa: E402

STEP = 10        # feet between two heights
REACH = 320      # feet a line may run on past the end of a bridge to meet the ground
MEET = 0.35      # feet between deck and ground that count as met
SEEN = dict(street=0.4, path=0.7)  # share of a bridge the laser must have reached: the smooth line fills the rest
SIDE = 0.2       # how steeply the ground may slope across the street where a deck ends: decks.mjs lays the end on it
LEAST = 2.5      # feet: a smaller dip is left as it is
STRAIGHT = ""    # the year written where no survey measured the deck
ROAD_FT = dict(motorway=44, trunk=40, primary=40, secondary=34, tertiary=30, unclassified=24, residential=24, living_street=20, service=12, track=10, busway=12)
load = lambda p: json.loads((OUT / p).read_text())  # noqa: E731
lines = lambda g: g if g and isinstance(g[0], list) else [g]  # noqa: E731


ground = Ground(OUT)


def road_ft(t):
    m = re.match(r"[\d.]+", t.get("width", ""))
    lanes = re.match(r"\d+", t.get("lanes", ""))
    lanes = min(8, int(lanes[0])) if lanes else 0
    if m and 2 < float(m[0]) < 40 and float(m[0]) * 3.2808 >= 8 * lanes:  # some widths are of one lane
        return float(m[0]) * 3.2808
    return max(ROAD_FT.get(t.get("highway", "").replace("_link", ""), 0), 12 * lanes)


# ---------- the bridges mapped: ways that carry on into each other are one ----------
def unit(a, b):
    d = np.subtract(b, a)
    return d / (np.linalg.norm(d) or 1)


def carry_on(line, ways, ends, used, want):
    """The way that leaves the end of `line` most nearly straight on, within 40 degrees, as its points from there."""
    here, u = line[-1], unit(line[-2], line[-1])
    best = None
    for w in ends[tuple(here)]:
        if id(w) in used or not want(w):
            continue
        for p in (w["p"], w["p"][::-1]):
            if tuple(p[0]) == tuple(here) and (best is None or unit(p[0], p[1]) @ u > best[0]):
                best = (unit(p[0], p[1]) @ u, w, p)
    return best[1:] if best and best[0] > 0.77 else None


def chains(ways, group):
    """[[ways], points of the bridge, points before it, points after it], each following the street."""
    ends, out, used = defaultdict(list), [], set()
    for w in ways:
        for e in {tuple(w["p"][0]), tuple(w["p"][-1])}:
            ends[e].append(w)
    for w in ways:
        if not w["bridge"] or id(w) in used:
            continue
        used.add(id(w))
        mine, line = [w], w["p"]
        for _ in range(2):
            while (n := carry_on(line, ways, ends, used, lambda o: o["bridge"])):
                used.add(id(n[0]))
                mine.append(n[0])
                line = np.concatenate([line, n[1][1:]])
            line = line[::-1]
        tails = []
        for _ in range(2):
            tail, seen = line[-2:], set(map(id, mine))
            while (len(tail) < 3 or LineString(tail[1:]).length < REACH) and (n := carry_on(tail, ways, ends, seen, lambda o: True)):
                if n[0]["bridge"]:
                    break  # another bridge begins: this one stops there
                seen.add(id(n[0]))
                tail = np.concatenate([tail, n[1][1:]])
            tails.append(tail[1:])
            line = line[::-1]
        out.append(dict(ways=mine, line=line, after=tails[0], before=tails[1][::-1], group=group))
    return out


def ways_of(layer, keep):
    return [dict(id=f["id"], t=f["tags"], p=np.reshape(l, (-1, 2)) / 10, bridge=f["tags"].get("bridge", "no") != "no")
            for f in load(f"osm/{layer}.json")["features"] if f["kind"] == "line" and keep(f) for l in lines(f["g"])]


street = lambda f: road_ft(f["tags"]) > 0  # noqa: E731
foot = lambda f: f["tags"].get("highway") in ("footway", "path", "cycleway", "pedestrian")  # noqa: E731
found = chains(ways_of("streets", street), "street") + chains(ways_of("paths", foot), "path")

outlines = [Polygon(np.reshape(r, (-1, 2)) / 10).buffer(0.6) for f in load("city/bridges.json")["features"] for r in lines(f["g"])]
outlines = list(unary_union(outlines).geoms)
print(len(found), "bridges:", {g: sum(b["group"] == g for b in found) for g in ("street", "path")})

# ---------- the laser points near them ----------
CELL = 16
cells = {(int(x), int(y)) for b in found for part in ("before", "line", "after") if len(b[part]) > 1
         for c in shapely.get_coordinates(shapely.segmentize(LineString(b[part]), 8)) for x in (c[0] // CELL - 1, c[0] // CELL, c[0] // CELL + 1)
         for y in (c[1] // CELL - 1, c[1] // CELL, c[1] // CELL + 1)}
code = lambda x, y: (np.asarray(x, np.int64) + 40000) * 100000 + np.asarray(y, np.int64) + 40000  # noqa: E731
wanted = np.sort(code(*np.array(sorted(cells)).T))


def near(points, year):
    p = points[0]
    k = code(p[:, 0] // CELL, p[:, 1] // CELL)
    return p[wanted[np.minimum(np.searchsorted(wanted, k), len(wanted) - 1)] == k], year


surveys = []
for path, year in [(RAW / "laz24", 2024), (RAW / "lidar2015.npz", 2015), (RAW / "county" / "lidar2015.npz", 2015)]:
    if year == 2024:
        for _, p, c in roofs.survey2024():
            surveys.append(near((p, c), year))
        if squares := [np.load(f) for f in sorted((RAW / "county24").glob("*.npz"))]:  # county_survey.py
            surveys.append(near((np.concatenate([d["p"] for d in squares]), None), year))
    elif path.exists():
        d = np.load(path)
        surveys.append(near((d["p"], d["c"]), year))
surveys = [(p, cKDTree(p[:, :2]), year) for p, year in surveys if len(p)]
print("laser points near bridges:", {f"{y} #{k}": len(p) for k, (p, _, y) in enumerate(surveys)})


def smooth(n, at, z, weight, stiff):
    """The smoothest line of n heights through points at positions `at` (in steps) with these weights."""
    A = np.zeros((n, n))
    b = np.zeros(n)
    lo = np.clip(np.floor(at).astype(int), 0, n - 2)
    f = at - lo
    for i, w in ((lo, 1 - f), (lo + 1, f)):
        np.add.at(b, i, weight * w * z)
        for j, v in ((lo, 1 - f), (lo + 1, f)):
            np.add.at(A, (i, j), weight * w * v)
    D = np.diff(np.eye(n), 2, axis=0)
    return np.linalg.solve(A + stiff * D.T @ D + 1e-6 * np.eye(n), b + 1e-6 * np.interp(np.arange(n), [0, n - 1], [z[0], z[-1]]))


def deck_heights(xy, half, s0, s1, lay, least):
    """The deck along points xy, STEP apart, from the newest survey that saw it.
    Returns [(heights, years, share of the bridge measured)], without those whose share is under `least`."""
    n, line, got = len(xy), LineString(xy), []
    for p, tree, year in surveys:
        hits = tree.query_ball_point(xy, max(3.0, min(half - 2, 8)))
        i = np.unique(np.concatenate([np.array(h, int) for h in hits]).astype(int))
        got.append((p[i, 2].astype(float), shapely.line_locate_point(line, shapely.points(p[i, :2])) / STEP, year))
    # The older survey stands in only where the newer one did not reach, so a rebuilt bridge keeps its new height.
    (z, at, first), *older = got
    used = [first] if len(z) > 8 else []
    for z1, at1, year in older:
        new = np.array([not len(at) or np.abs(at - k).min() > 1.5 for k in range(n)])[np.clip(np.rint(at1).astype(int), 0, n - 1)] if len(at1) else np.zeros(0, bool)
        if new.sum() > 8:
            z, at = np.r_[z, z1[new]], np.r_[at, at1[new]]
            used.append(year)
    out = []
    for begin in (("road", "ground") if len(z) > 8 else ()):
        # Begin with the road as measured on each side of the bridge, a straight line between, and close in on the points along it.
        # An approach between walls can stand 20 ft over the ground. Under trees the measured road is the leaves, so the ground is tried too.
        seen = [z[np.abs(at - k) < 1] for k in range(n)]
        curve = np.array([np.percentile(q, 30) if len(q) > 2 and begin == "road" else lay[k] for k, q in enumerate(seen)])
        ends = [np.median(curve[max(0, s0 - 3):s0 + 1]), np.median(curve[s1:s1 + 4])]
        curve[s0:s1 + 1] = np.interp(np.arange(s0, s1 + 1), [s0, s1], ends)
        for reach in (12, 9, 6, 4, 2.5, 1.6, 1.0, 0.8):
            off = z - np.interp(at, np.arange(n), curve)
            ok = np.abs(off) < reach
            if ok.sum() < 8:
                break
            here = np.rint(at[ok]).astype(int)  # each step counts the same, however many points one survey has there
            curve = smooth(n, at[ok], z[ok], 5 / np.bincount(here, minlength=n)[here] / (0.1 + np.abs(off[ok])), 4.0)
        ok = np.abs(z - np.interp(at, np.arange(n), curve)) < 0.8
        inside = np.arange(s0, s1 + 1)
        share = np.mean([(np.abs(at[ok] - k) < 1.6).sum() >= 2 for k in inside])
        if share > least:
            out.append((curve, "+".join(map(str, sorted(set(used)))), share))
    return out


# ---------- one row for each bridge ----------
def edges(b, xy, s0, s1):
    """Feet from the middle line to the left and the right edge, from the City's outline, and whether it gave them."""
    half = max((road_ft(w["t"]) for w in b["ways"]), default=0) / 2 if b["group"] == "street" else 4
    got = []
    for k in np.linspace(s0, s1, 9)[2:-2]:
        i = int(k)
        q, u = xy[i], unit(xy[max(0, i - 1)], xy[min(len(xy) - 1, i + 1)])
        ray = LineString([q + np.array([u[1], -u[0]]) * 90, q + np.array([-u[1], u[0]]) * 90])
        for o in outlines:
            for part in getattr(ray.intersection(o), "geoms", [ray.intersection(o)]):
                if part.geom_type != "LineString" or part.is_empty:
                    continue
                r, l = sorted((np.array(c) - q) @ np.array([-u[1], u[0]]) for c in part.coords)
                if r < -2 and l > 2:
                    got.append((l, -r))
    if len(got) < 2 or b["group"] == "path":
        return half + 1.5, half + 1.5, False
    l, r = np.median(got, 0)
    return l, r, True


lines_below = [(w["id"], LineString(w["p"])) for w in ways_of("streets", street)] + [("rail", LineString(r["line"])) for r in load("layers/service-shapes.json")["shapes"] if len(r["line"]) > 1]
below = shapely.STRtree([l for _, l in lines_below])
on_bridge = {w["id"] for b in found for w in b["ways"]}


def clear(row):
    """No street or track within 14 ft of a row of columns, other than a street on a bridge."""
    return all(lines_below[k][0] in on_bridge for k in below.query(row, "dwithin", 14))


rows, skipped, middles = [], [], []
for b in found:
    whole = np.concatenate([b["before"][:-1] if len(b["before"]) else b["before"], b["line"], b["after"][1:]])
    whole = whole[np.r_[True, np.any(np.diff(whole, axis=0) != 0, axis=1)]]
    line = LineString(whole)
    a = LineString(b["before"]).length if len(b["before"]) > 1 else 0
    e = a + LineString(b["line"]).length
    k0, k1 = -int(min(a, REACH) // STEP), int((e - a + min(line.length - e, REACH)) // STEP)
    xy = np.array([line.interpolate(a + k * STEP).coords[0] for k in range(k0, k1 + 1)])
    s0, s1 = -k0, -k0 + int(np.ceil((e - a) / STEP))
    s1 = min(s1, len(xy) - 1)
    if e - a < 15 or s1 - s0 < 2:
        continue
    name = next((w["t"][k] for k in ("name", "ref") for w in b["ways"] if w["t"].get(k)), "")
    label = (b["group"], name or b["ways"][0]["id"], [int(v) for v in xy[(s0 + s1) // 2]])
    lay = ground(xy[:, 0], xy[:, 1])
    left, right, city = edges(b, xy, s0, s1)
    b.update(xy=xy, s0=s0, s1=s1, lay=lay, left=left, right=right, city=city, name=name, label=label,
             got=deck_heights(xy, min(left, right), s0, s1, lay, SEEN[b["group"]]))
    middles.append(LineString(xy[s0:s1 + 1]))

found = [b for b in found if "xy" in b]
# A path that runs beside a street on the same bridge is part of its deck.
shared = {}
for n, b in enumerate(found):
    if b["group"] != "path":
        continue
    mid = middles[n].interpolate(0.5, normalized=True)
    for m, other in enumerate(found):
        if other["group"] != "street" or middles[m].distance(mid) > 60:
            continue
        s = middles[m].project(mid)
        q, r = np.array(middles[m].interpolate(max(0, s - 5)).coords[0]), np.array(middles[m].interpolate(s + 5).coords[0])
        u, v = unit(q, r), unit(middles[n].coords[0], middles[n].coords[-1])
        off = (np.array(mid.coords[0]) - q) @ np.array([-u[1], u[0]])
        if abs(u @ v) < 0.9:
            continue
        if -other["right"] < off < other["left"]:
            shared[n] = m
        elif not other["city"] and abs(off) < 30:
            shared[n] = m
            other["left" if off > 0 else "right"] = max(other["left" if off > 0 else "right"], abs(off) + 6)
for n, b in enumerate(found):
    xy, s0, s1, lay = b["xy"], b["s0"], b["s1"], b["lay"]
    # Without a survey: the ground slumps a little before a cut, so the line rests on the highest ground just past each end.
    i, j = max(0, s0 - 6), min(len(xy) - 1, s1 + 6)
    i, j = i + int(np.argmax(lay[i:s0 + 1])), s1 + int(np.argmax(lay[s1:j + 1]))
    line = lay.copy()
    line[i:j + 1] = np.maximum(np.interp(np.arange(i, j + 1), [i, j], [lay[i], lay[j]]), lay[i:j + 1])
    why = ""
    if b["group"] == "path" and n in shared:
        why = "on the same bridge as " + (found[shared[n]]["name"] or "a street")
    # The lowest ground under the two sides of the street.
    wide = max(road_ft(w["t"]) for w in b["ways"]) / 2 if b["group"] == "street" else 0
    u = np.gradient(xy, axis=0)
    u /= np.hypot(*u.T)[:, None]
    low = np.min([ground(xy[:, 0] - u[:, 1] * o, xy[:, 1] + u[:, 0] * o) for o in (-wide, 0, wide)], 0)
    for z, year, share in [] if why else [*b["got"], (line, STRAIGHT, 0)]:
        if (z - lay)[s0:s1 + 1].max() < (LEAST if b["group"] == "street" or year else 4):
            why = why or "no dip"
            if share > 0.7:
                break  # measured, and level with the ground
            continue
        # Out from each end until deck and ground meet, or the ground has come up a little over the deck.
        # On a bank the middle meets it before the sides do, and a lane would end in the air: then it runs on to where they are down too,
        # or to where they are nearest to it.
        met, drop = z - lay, z - low
        def end(way):  # noqa: E306
            at = [k for k in way if -1 < met[k] < MEET]
            return next((k for k in at if drop[k] <= wide * SIDE), next((k for k in at if drop[k] < min(drop[at]) + 0.5), way[-1]))
        i, j = end(range(s0, -1, -1)), end(range(s1, len(xy)))
        apart, slope = [abs(z[k] - lay[k]) for k in (i, j)], np.abs(np.diff(z[i:j + 1])).max() / STEP
        if max(apart) > 1 or slope > (0.12 if b["group"] == "street" else 0.16):
            why = "ends %.1f and %.1f ft off the ground, slope %d%%" % (*apart, slope * 100)
            continue
        why = ""
        break
    if why:
        skipped.append((*b["label"], why))
        continue
    # What is left of the step is spread over the first 40 ft.
    before = z.copy()
    for spread in (4, 6, 8):
        z = before.copy()
        for end, way in ((i, 1), (j, -1)):
            gap = z[end] - lay[end]
            for k in range(min(spread, j - i)):
                z[end + way * k] -= gap * (1 - k / spread)
        z[i:j + 1] = np.maximum(z[i:j + 1], lay[i:j + 1])
        if np.abs(np.diff(z[i:j + 1])).max() / STEP < (0.12 if b["group"] == "street" else 0.16):
            break
    # Two bridges side by side, one for each direction, share the space between them.
    road = max(road_ft(w["t"]) for w in b["ways"]) if b["group"] == "street" else 0
    # The street is mapped later than some outlines (the Belmont Bridge was built anew), so the deck holds at least the street.
    left, right = max(b["left"], road / 2 + 1.5), max(b["right"], road / 2 + 1.5)
    if b["group"] == "street":
        mid = middles[n].interpolate(0.5, normalized=True)
        u = unit(xy[max(0, (s0 + s1) // 2 - 1)], xy[(s0 + s1) // 2 + 1])
        for m, other in enumerate(middles):
            if m == n or found[m]["group"] != "street" or other.distance(mid) > 90:
                continue
            q = np.array(other.interpolate(other.project(mid)).coords[0]) - np.array(mid.coords[0])
            v = unit(other.coords[0], other.coords[-1])
            if abs(v @ u) < 0.8:
                continue
            side = q @ np.array([-u[1], u[0]])
            if side > 4:
                left = min(left, side / 2 - 0.5)
            elif side < -4:
                right = min(right, -side / 2 - 0.5)
    # A strip of 4 ft or more beside the street is a sidewalk, but not along a highway.
    walks = [int(b["group"] == "street" and e - road / 2 > 5.5 and not any(re.match("motorway|trunk", w["t"].get("highway", "")) for w in b["ways"])) for e in (left, right)]
    # Piers about every 80 ft, clear of what passes below.
    span, piers = LineString(xy[s0:s1 + 1]), []
    count = int(span.length // 80)
    for c in range(1, count + 1):
        at = span.length * c / (count + 1)
        for off in (0, 8, -8, 16, -16, 24, -24, 32, -32):
            q = span.interpolate(at + off)
            k = s0 - i + (at + off) / STEP
            u = unit(*[np.array(span.interpolate(at + off + d).coords[0]) for d in (-2, 2)])
            row = LineString([(q.x - u[1] * (left - 3), q.y + u[0] * (left - 3)), (q.x + u[1] * (right - 3), q.y - u[0] * (right - 3))])
            if 1 < (at + off) / STEP < s1 - s0 - 1 and clear(row):
                if z[min(len(z) - 1, round(k) + i)] - ground(q.x, q.y) > 6:
                    piers.append(round(k * 10))
                break
    rows.append(dict(name=b["name"], kind=b["group"], ways=[w["id"] for w in b["ways"]], year=year, city=int(b["city"]), road=round(road * 10), walks=walks, piers=piers,
                     left=round(left * 10), right=round(right * 10), over=[s0 - i, s1 - i],
                     p=np.rint(xy[i:j + 1] * 10).astype(int).ravel().tolist(), z=np.rint(z[i:j + 1] * 10).astype(int).tolist()))
    dip = (z - lay)[s0:s1 + 1].max()
    print(f"{b['label'][0]:6} {str(b['label'][1])[:28]:28} {b['label'][2]} {year or 'straight'} {share:.2f} over {(s1 - s0) * STEP} ft, runs on {(s0 - i) * STEP} and {(j - s1) * STEP}, "
          f"was {dip:.1f} ft down, meets the ground within {apart[0]:.1f} and {apart[1]:.1f}, {left:.0f} + {right:.0f} ft wide {'City' if b['city'] else ''}")

# A side street that joins a raised approach would end in the wall under it. It comes up in a straight line instead.
spans = [(LineString(np.reshape(r["p"], (-1, 2)) / 10), np.array(r["z"]) / 10) for r in rows]
joins = []
for w in ways_of("streets", street):
    if w["id"] in on_bridge:
        continue
    for line in (w["p"], w["p"][::-1]):
        end, whole = Point(line[0]), LineString(line)
        for r, (body, z) in zip(rows, spans):
            if r["kind"] != "street" or body.distance(end) > 6 or whole.length < 25 or body.distance(whole.interpolate(30)) < 4:
                continue
            top = np.interp(body.project(end) / STEP, np.arange(len(z)), z)
            if top - ground(end.x, end.y) < 1:
                continue
            xy = np.array([whole.interpolate(k * STEP).coords[0] for k in range(int(min(whole.length, 200) // STEP) + 1)])
            lay = ground(xy[:, 0], xy[:, 1])
            # A ramp that leaves almost along the street keeps its height until it is clear of it.
            clear_of = 0
            for m in range(1, len(xy) - 2):
                s = body.project(Point(xy[m]))
                u = unit(*[np.array(body.interpolate(max(0, s + d)).coords[0]) for d in (-5, 5)])
                if abs(unit(xy[m - 1], xy[m]) @ u) < 0.8 or not 1 < s < body.length - 1 or body.distance(Point(xy[m])) > r["road"] / 20 + 6:
                    break
                clear_of = m
            if clear_of > 1:
                along = np.array([np.interp(body.project(Point(q)) / STEP, np.arange(len(z)), z) for q in xy[:clear_of + 1]])
                top, tail = along[-1], xy[clear_of:]
                lay_tail = lay[clear_of:]
            else:
                along, tail, lay_tail = np.array([top]), xy, lay
            # As short as it can be, with the ground at most 6 in above it and a slope a street can have.
            fits = [[m for m in range(2, len(tail)) if (lay_tail[:m + 1] - np.linspace(top, lay_tail[m], m + 1)).max() < 0.5 and abs(top - lay_tail[m]) / m / STEP < steep] for steep in (0.09, 0.13)]
            m = (fits[0] + fits[1] + [len(tail) - 1])[0]
            line_z = np.concatenate([along[:-1], np.maximum(np.linspace(top, lay_tail[m], m + 1), lay_tail[:m + 1])])
            slope, m = abs(top - lay_tail[m]) / m * STEP, m + len(along) - 1
            half = road_ft(w["t"]) / 2
            joins.append(dict(name=w["t"].get("name", ""), kind="street", ways=[], year=STRAIGHT, city=0, road=round(half * 20), walks=[0, 0], piers=[], left=round(half * 10 + 15), right=round(half * 10 + 15),
                              over=[0, -1], join=1, p=np.rint(xy[:m + 1] * 10).astype(int).ravel().tolist(), z=np.rint(line_z * 10).astype(int).tolist()))
            print(f"join   {w['t'].get('name', w['id'])[:28]:28} comes up {top - lay[0]:.1f} ft to {r['name']} over {m * STEP} ft, slope {slope:.0f}%{'' if any(fits) else ', the best there is'}")
rows += joins
print("left out:", *skipped, sep="\n  ")
out = OUT / "walk" / "decks.json"
out.write_text(json.dumps(dict(step=STEP, unit="tenths of a foot", sources={"2015": "2015 USGS lidar", "2015+2024": "2015 and 2024 USGS lidar", "2024": "2024 USGS lidar", "": "a straight line between the ground at its ends"},
                               decks=rows), separators=(",", ":")))
print(len(rows), "decks,", out.stat().st_size, "bytes")
