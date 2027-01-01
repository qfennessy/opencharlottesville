"""Railway bridges and banks at their measured height: python3 build/rail_bridges.py <raw> data

The ground survey leaves bridges out and is too coarse for a narrow bank, so tracks that lie on the ground dip down to a
street they should cross. This adds rows of kind "rail" to data/walk/decks.json: the middle line of the City's track,
wherever the track runs well above the drawn ground, with its height every 10 ft.
- Which crossings are bridges: OpenStreetMap maps one of them only. Here a bridge is a dip of the ground under the track of
  5 ft or more where a street, path or stream crosses. The height of the laser points alone does not tell, because trains
  stood on the tracks on the day of the survey, 15 ft high, also where a street crosses on the level.
- Height: USGS lidar, 2015. Points of the ground and of bridges near a smooth line along the track. Points on trains,
  trees, wires and the bridges over the track are left out.
- The street below: the ground grid is a mean over 30 ft, so the banks on both sides raise a narrow street between them by
  up to 7 ft. The grid posts at such a street are set to the surveyed ground, in terrain.json and terrain-fine.json.
  A track in a narrow cut is raised in the same way, by up to 7 ft near Rugby Road, and is set right in the same way.
- Openings: where the survey shows low ground on both sides of the track. Never narrower than the street.
Run it after bridge_decks.py. It can be run again. It takes about 10 seconds.
"""
import json, re, sys
from pathlib import Path
import numpy as np
import shapely
from scipy.spatial import cKDTree
from shapely.geometry import LineString, Point
from walk_ground import Ground

RAW, OUT = Path(sys.argv[1]), Path(sys.argv[2])
STEP = 10      # feet between two heights
HALF = 8.5     # feet from the middle of a track to the edge of its bed
STEEP = 0.05   # no track climbs like this: there the laser saw a girder or a gap
LOW = 2.5      # feet: a track that lies lower than this over the ground everywhere is left on the ground
BRIDGE = 5     # feet of dip under a crossing that make it a bridge
SPAN = 200     # feet each way in which the ground beside a dip is looked for
ROAD_FT = dict(motorway=44, trunk=40, primary=40, secondary=34, tertiary=30, unclassified=24, residential=24, living_street=20, service=12, track=10, busway=12)
load = lambda p: json.loads((OUT / p).read_text())  # noqa: E731
lines = lambda g: g if g and isinstance(g[0], list) else [g]  # noqa: E731
ground = Ground(OUT)


def whole(parts):
    """The City cuts a track where another one leaves it. Pieces that run straight on into each other are one track here, or a
    bank would end in the air at the cut."""
    parts, k = [np.array(p, float) for p in parts], 0
    way = lambda a, b: (b - a) / (np.linalg.norm(b - a) or 1)  # noqa: E731
    while k < len(parts):
        line, best = parts[k], None
        for turned in (line, line[::-1]):
            for m in range(k + 1, len(parts)):
                for q in (parts[m], parts[m][::-1]):
                    straight = way(turned[-2], turned[-1]) @ way(q[0], q[1])
                    if np.hypot(*(q[0] - turned[-1])) < 1 and straight > 0.98 and (best is None or straight > best[0]):
                        best = (straight, m, np.concatenate([turned, q[1:]]))
        if best:
            parts[k] = best[2]
            del parts[best[1]]
        else:
            k += 1
    return parts


tracks = [LineString(p) for p in whole(s["line"] for s in load("layers/service-shapes.json")["shapes"] if len(s["line"]) > 1)]


def stations(line):
    return np.array([line.interpolate(k * STEP).coords[0] for k in range(int(line.length // STEP) + 1)])


# ---------- the laser points beside the tracks ----------
code = lambda x, y: (np.asarray(x, np.int64) + 40000) * 100000 + np.asarray(y, np.int64) + 40000  # noqa: E731
every = np.concatenate([stations(t) for t in tracks])
square = np.floor(every / 16).astype(int)
wanted = np.unique(np.concatenate([code(square[:, 0] + i, square[:, 1] + j) for i in range(-8, 9) for j in range(-8, 9)]))
points, kinds, years = [], [], []
# Where a square of the 2024 survey was read (county_survey.py), it goes before that of 2015.
new = [(f, 2024) for f in sorted((RAW / "county24").glob("*.npz"))]
for path, year in [*new, (RAW / "lidar2015.npz", 2015), (RAW / "county" / "lidar2015.npz", 2015)]:
    if path.exists():
        d = np.load(path)
        p = d["p"]
        k = code(p[:, 0] // 16, p[:, 1] // 16)
        near = wanted[np.minimum(np.searchsorted(wanted, k), len(wanted) - 1)] == k
        points.append(p[near])
        kinds.append(d["c"][near, 0])
        years.append(np.full(near.sum(), year))
points, kinds, years = np.concatenate(points).astype(float), np.concatenate(kinds), np.concatenate(years)
if (years == 2024).any():
    seen = np.unique(np.floor(points[years == 2024, :2] / 16).astype(int) @ [100000, 1])
    keep = (years == 2024) | ~np.isin(np.floor(points[:, :2] / 16).astype(int) @ [100000, 1], seen)
    points, kinds, years = points[keep], kinds[keep], years[keep]
tree = cKDTree(points[:, :2])
print(len(points), "laser points beside", len(tracks), "tracks")

# ---------- what crosses them ----------
bridges = {i for r in load("walk/decks.json")["decks"] for i in r["ways"]}
crossings = [[] for _ in tracks]  # (feet along the track, half the opening it needs, name, layer, line, width)
for layer in ("streets", "paths", "water"):
    for f in load(f"osm/{layer}.json")["features"]:
        t = f["tags"]
        if f["kind"] != "line" or f["id"] in bridges or t.get("bridge", "no") != "no":
            continue
        wide = ROAD_FT.get(t.get("highway", "").replace("_link", ""), 0) if layer == "streets" else 8
        lanes = re.match(r"\d+", t.get("lanes", ""))
        wide = max(wide, 12 * min(8, int(lanes[0])) if lanes else 0)
        for g in lines(f["g"]) if wide else []:
            way = LineString(np.reshape(g, (-1, 2)) / 10)
            for n, track in enumerate(tracks):
                x = way.intersection(track)
                for p in [x] if x.geom_type == "Point" else getattr(x, "geoms", []):
                    s, w = track.project(p), way.project(p)
                    u, v = (np.subtract(l.interpolate(at + 5).coords[0], l.interpolate(max(0, at - 5)).coords[0]) for l, at in ((track, s), (way, w)))
                    sine = abs(u[0] * v[1] - u[1] * v[0]) / (np.linalg.norm(u) * np.linalg.norm(v) or 1)
                    room = (wide / 2 + (6 if layer == "streets" else 2)) / max(sine, 0.4) + HALF * np.sqrt(1 - sine ** 2) / max(sine, 0.4)
                    crossings[n].append((s, room, t.get("name", ""), layer, way, wide))


# The streets that lie on the ground, without what is on a bridge or on the raised way up to one.
raised = shapely.union_all([LineString(np.reshape(r["p"], (-1, 2)) / 10).buffer(30, cap_style="flat") for r in load("walk/decks.json")["decks"] if r["kind"] == "street"])
streets = shapely.STRtree([LineString(np.reshape(g, (-1, 2)) / 10).difference(raised) for f in load("osm/streets.json")["features"] if f["kind"] == "line" and f["id"] not in bridges for g in lines(f["g"])])


def smooth(n, at, z, weight, stiff):
    """The smoothest line of n heights through points at positions `at` (in steps) with these weights."""
    A, b = np.zeros((n, n)), np.zeros(n)
    lo = np.clip(np.floor(at).astype(int), 0, n - 2)
    f = at - lo
    for i, w in ((lo, 1 - f), (lo + 1, f)):
        np.add.at(b, i, weight * w * z)
        for j, v in ((lo, 1 - f), (lo + 1, f)):
            np.add.at(A, (i, j), weight * w * v)
    D = np.diff(np.eye(n), 2, axis=0)
    return np.linalg.solve(A + stiff * D.T @ D + 1e-6 * np.eye(n), b)


def bank(xy, kind):
    """Height of the surveyed points of one kind (2 ground, 17 bridge) in the middle of the track at each station, or nothing."""
    out = np.full(len(xy), np.nan)
    for k, hits in enumerate(tree.query_ball_point(xy, 5)):
        z = points[[i for i in hits if kinds[i] == kind], 2]
        if len(z) > 1:
            out[k] = np.median(z)
    return out


def shoulders(z):
    """At each station the highest straight line between two points at the same distance before and after it."""
    n, top, reach = len(z), z.copy(), SPAN // STEP
    for q in range(1, reach + 1):
        if n > 2 * q:
            top[q:n - q] = np.maximum(top[q:n - q], (z[:n - 2 * q] + z[2 * q:]) / 2)
    return top


def opening(xy, z, k, need, air):
    """The stations round k between which the survey shows low ground on both sides of the track."""
    d = np.gradient(xy, axis=0)
    left = np.stack([-d[:, 1], d[:, 0]], 1) / np.linalg.norm(d, axis=1)[:, None]
    low = np.zeros((2, len(xy)), bool)
    for side, s in enumerate((1, -1)):
        for i, hits in enumerate(tree.query_ball_point(xy + left * s * (HALF + 7), 5)):
            g = points[[h for h in hits if kinds[h] == 2], 2]
            low[side, i] = len(g) > 0 and z[i] - np.median(g) > air * 0.6
    got = []
    for row in low:
        i = j = k
        while i > 0 and k - i < 12 and row[i - 1]:
            i -= 1
        while j < len(xy) - 1 and j - k < 12 and row[j + 1]:
            j += 1
        got.append((i, j))
    (a, b), (c, e) = got
    return max(0, min(max(a, c), int(np.floor(k - need / STEP)))), min(len(xy) - 1, max(min(b, e), int(np.ceil(k + need / STEP))))


def stretches():
    rows, below, cut = [], [], []
    for n, track in enumerate(tracks):
        xy = stations(track)
        if len(xy) < 6:
            continue
        lay, seen, deck = ground(xy[:, 0], xy[:, 1]), bank(xy, 2), bank(xy, 17)
        top = shoulders(np.fmax(seen, lay))
        seen = np.where(np.abs(deck - top) < 3, deck, seen)  # not the bridges that pass over the track
        known = ~np.isnan(seen)
        top = shoulders(np.fmax(seen, lay))
        mine = sorted(crossings[n])
        dip = lambda s: float((top - lay)[max(0, int(s // STEP) - 1):int(s // STEP) + 3].max())  # noqa: E731
        under = [c for c in mine if dip(c[0]) >= BRIDGE]
        level = [c for c in mine if dip(c[0]) < BRIDGE and c[3] == "streets"]  # the street crosses on the level, or this is no bridge
        # Where the track is wanted: near a bridge, and on a bank that the drawn ground misses.
        want = np.zeros(len(xy), bool)
        want[known] = (np.nan_to_num(seen) - lay)[known] > LOW
        for s, *_ in under:
            want[max(0, int(s // STEP) - 3):int(s // STEP) + 5] = True
        # Fit the whole track where the survey saw it: a smooth line that starts on the shoulders and closes in on the points.
        hits = [np.array(h, int) for h in tree.query_ball_point(xy, 4)]
        curve = top.copy()
        if known.sum() > 8:
            # The surveyed ground is the track, but not where it falls away under a bridge. The drawn ground does not count here.
            k = np.arange(len(xy))
            own = np.interp(k, k[known], seen[known])
            high, last = shoulders(own), np.maximum.accumulate(np.where(known, k, -99))
            near = known | (np.minimum.accumulate(np.where(known, k, 99999)[::-1])[::-1] - last <= 15)
            curve[near] = np.where(high - own < 3, own, high)[near]
        i = np.unique(np.concatenate(hits)).astype(int)
        if len(i) > 8:
            at, z = shapely.line_locate_point(track, shapely.points(points[i, :2])) / STEP, points[i, 2]
            for reach in (4, 3, 2, 1.4, 1.0, 0.8):
                ok = np.abs(z - np.interp(at, np.arange(len(xy)), curve)) < reach
                if ok.sum() < 8:
                    break
                here = np.rint(at[ok]).astype(int)
                # Where no point is left the line leans on the shoulders, lightly.
                curve = smooth(len(xy), np.r_[at[ok], np.arange(len(xy))], np.r_[z[ok], curve], np.r_[5 / np.bincount(here, minlength=len(xy))[here], np.full(len(xy), 0.05)], 12.0)
            measured = np.array([(np.abs(z[ok][np.abs(at[ok] - k) < 1]) > 0).sum() > 1 for k in range(len(xy))])
        else:
            measured = np.zeros(len(xy), bool)
        bad = np.flatnonzero(np.abs(np.diff(curve)) > STEEP * STEP)
        for part in np.split(bad, np.flatnonzero(np.diff(bad) > 30) + 1) if len(bad) else []:
            a, b = max(0, part[0] - 3), min(len(xy) - 1, part[-1] + 4)
            if measured[a:b + 1].any():
                curve[a:b + 1] = np.linspace(curve[a], curve[b], b - a + 1)
        # Under a bridge the survey does not see the track: it runs straight on from what was measured on each side.
        got = np.flatnonzero(measured)
        for a, b in zip(got[:-1], got[1:]):
            if 1 < b - a <= 15:
                curve[a + 1:b] = np.interp(np.arange(a + 1, b), [a, b], [curve[a], curve[b]])
                measured[a + 1:b] = True
        cut += [(*xy[k], curve[k]) for k in np.flatnonzero(measured & (lay - curve > 0.6))]
        curve = np.maximum(curve, lay)
        # A street that crosses on the level keeps the track down on it.
        for s, room, *_ in level:
            away = np.abs(np.arange(len(xy)) * STEP - s) - room
            curve = lay + (curve - lay) * np.clip(away / 80, 0, 1)
        # Stretches: from each wanted place out to where track and ground meet. Short breaks are bridged.
        ends, k = [], 0
        while k < len(xy):
            if not want[k] or curve[k] - lay[k] < 0.4:
                k += 1
                continue
            i = j = k
            while i > 0 and curve[i] - lay[i] > 0.35:
                i -= 1
            while j < len(xy) - 1 and curve[j] - lay[j] > 0.35:
                j += 1
            if ends and i - ends[-1][1] < 4:
                ends[-1][1] = j
            else:
                ends.append([i, j])
            k = j + 1
        for i, j in ends:
            part = [c for c in under if i * STEP <= c[0] <= j * STEP]
            air = curve[i:j + 1] - lay[i:j + 1]
            share = measured[i:j + 1].mean()
            if part and share < 0.4:  # no survey here: a straight line between the ground at the two ends
                at = [c[0] / STEP for c in part]
                near = np.flatnonzero((top - lay)[i:j + 1] > 1.2) + i
                near = near[(near > min(at) - 60) & (near < max(at) + 60)]
                runs = [r for r in np.split(near, np.flatnonzero(np.diff(near) > 6) + 1) if len(r) and any(r[0] - 3 <= s <= r[-1] + 3 for s in at)]
                if not runs:
                    continue
                i, j = int(runs[0][0]), int(runs[-1][-1])
                i, j = max(0, i - 6) + int(np.argmax(lay[max(0, i - 6):i + 1])), j + int(np.argmax(lay[j:j + 7]))  # the shoulders of the dip
                curve[i:j + 1] = np.maximum(np.linspace(lay[i], lay[j], j - i + 1), lay[i:j + 1])
                air = curve[i:j + 1] - lay[i:j + 1]
            if j - i < 3 or air.max() < LOW or (share < 0.4 and not part):
                continue
            spans, names = [], []
            for s, room, name, layer, way, wide in part:
                k = min(len(xy) - 1, round(s / STEP))
                a, b = opening(xy, curve, k, room, curve[k] - lay[max(0, k - 2):k + 3].min())
                if share < 0.4:
                    high = i + np.flatnonzero(air > BRIDGE)
                    a, b = high[0], high[-1]
                a, b = max(a, i), min(b, j)
                if spans and a <= spans[-1][1] + 1:
                    spans[-1][1] = max(b, spans[-1][1])
                else:
                    spans.append([a, b])
                if layer == "streets":
                    below.append((track.interpolate(s).coords[0], way, wide))
                if name and name not in names:
                    names.append(name)
            at_spans = np.concatenate([np.arange(a, b + 1) for a, b in spans]) if spans else np.arange(i, j + 1)
            # Each end comes down the last bit over 40 ft, or more where that is steep. Where the track itself ends high up, the next one carries on from it.
            for spread in (4, 8, 12):
                z = curve[i:j + 1].copy()
                for end, way in ((0, 1), (len(z) - 1, -1)):
                    gap = z[end] - lay[i + end]
                    if abs(gap) < 1:
                        for k in range(min(spread, len(z))):
                            z[end + way * k] -= gap * (1 - k / spread)
                z = np.maximum(z, lay[i:j + 1])
                if np.abs(np.diff(z)).max() < STEEP * STEP:
                    break
                z[1:-1] = np.maximum((z[:-2] + 2 * z[1:-1] + z[2:]) / 4, lay[i + 1:j])
            # Where the drawn ground stands over the track, the track goes into it: no last step up the bank.
            while j - i > 6 and z[-1] - z[-2] > STEEP * STEP:
                z, j = z[:-1], j - 1
            while j - i > 6 and z[0] - z[1] > STEEP * STEP:
                z, i = z[1:], i + 1
            seen_in = years[np.concatenate([hits[k] for k in at_spans]).astype(int)]
            year = "" if measured[at_spans].mean() <= 0.4 else "2024" if (seen_in == 2024).mean() > 0.5 else "2015"
            rows.append(dict(name=" and ".join(names), kind="rail", ways=[], year=year, city=0, road=0, walks=[0, 0], piers=[], left=round(HALF * 10), right=round(HALF * 10), over=[0, -1],
                             spans=[[int(a - i), int(b - i)] for a, b in spans], track=n, p=np.rint(xy[i:j + 1] * 10).astype(int).ravel().tolist(), z=np.rint(z * 10).astype(int).tolist()))
            steep = np.abs(np.diff(z)).max() / STEP * 100
            rows[-1]["note"] = (f"track {n:2} {xy[i].astype(int)} {(j - i) * STEP:5} ft, up to {air.max():4.1f} ft up, ends {z[0] - lay[i]:.1f} {z[-1] - lay[j]:.1f}, steepest {steep:.1f}%, measured {share:.2f} {year or 'STRAIGHT'} "
                  + "; ".join(f"{(b - a) * STEP} ft open" for a, b in spans), names)
    return rows, below, cut


def lower(below, cut):
    """Set the ground posts at each street that passes below a track, and at a track in a cut, to the surveyed ground. Posts only go down."""
    before = ground.v.copy()
    for x, y, z in cut:
        for r, c, px, py in zip(*ground.posts(x, y, 26)):
            # Every post round the bed comes down to it, or the bank would come through the track. A street beside it stays.
            if np.hypot(px - x, py - y) < 14 or not len(streets.query(Point(px, py), "dwithin", 20)):
                ground.v[r, c] = min(ground.v[r, c], z + 0.3)
    for (x, y), way, wide in below:
        s = way.project(Point(x, y))
        along = np.arange(max(0, s - 110), min(way.length, s + 110) + 1, 5)
        spots = np.array([way.interpolate(a).coords[0] for a in along])
        level = np.array([np.median(g) if len(g := points[[i for i in hits if kinds[i] == 2], 2]) > 2 else np.nan for hits in tree.query_ball_point(spots, 6)])
        ok = ~np.isnan(level)
        if ok.sum() < 4:
            continue
        for r, c, px, py in zip(*ground.posts(x, y, 90)):
            off, at = way.distance(Point(px, py)), way.project(Point(px, py))
            if off > wide / 2 + 20 or at <= along[0] or at >= along[-1]:
                continue
            z = np.interp(at, along[ok], level[ok])
            ground.v[r, c] = min(ground.v[r, c], z)
    print(f"{(before - ground.v > 0.05).sum()} ground posts at {len(below)} crossings and {len(cut) * STEP} ft of track in cuts go down by up to {(before - ground.v).max():.1f} ft")
    ground.save(OUT)


lower(*stretches()[1:])
rows = stretches()[0]
for r in rows:
    print(*r.pop("note"))
path = OUT / "walk" / "decks.json"
doc = json.loads(path.read_text())
doc["decks"] = [r for r in doc["decks"] if r["kind"] != "rail"] + rows
path.write_text(json.dumps(doc, separators=(",", ":")))
print(len(rows), "railway stretches,", sum(len(r["spans"]) for r in rows), "bridges,", path.stat().st_size, "bytes")
