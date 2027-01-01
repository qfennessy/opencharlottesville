"""The walk's ground, finer in the city and along every street: python3 build/fine_ground.py <raw> data

data/layers/terrain.json has a height every 50 ft for the whole walk. This writes data/layers/terrain-fine.json, the
posts between those: all of them for the city and 300 ft round it, and beyond it ("more") those beside a street. Each value
is how far the ground is from the straight line between the 50 ft posts beside it, in tenths of a foot, so most are near 0 and
the file stays small. geo.mjs puts the two together. The survey is the same: USGS 3DEP, a height every 10 ft (raw/dem.tif and
raw/county/dem.tif), and in the county what was moved since (county.py). Run it after county.py and road_edges.py, and before
bridge_decks.py, rail_bridges.py and roof_ground.py. It can be run again.

A street must lie as it was measured. With each post a reading at one spot, a street cut into a bank had one post below it and the
next above it: it leaned, and its edge went up and down like waves. So the posts at streets are set together, by least squares:
the drawn ground there lies as close as it can to the survey, and each spot of a street counts WEIGHT times.
- The survey blurs a wall or a bank over 10 ft. So the last EDGE ft of a street carry on the slope measured between them. A street
  with a wall close to one side takes the slope of its other side. Steeper than STEEPEST, it is a bank: there only the middle line
  counts WEIGHT times, and the rest once.
- No post goes above or below all that was surveyed within REACH ft of it, or a wall would get a false ridge beside it.
- Where the survey climbs along a street as no street does, the street is newer, and its posts are left alone.
- Posts by a bridge or the railway are left alone: bridge_decks.py and rail_bridges.py need the ground below.
Posts on other pavement of the City, such as an alley, take the mean of the survey on that pavement.
"""
import json, re, sys
from pathlib import Path
import numpy as np
import rasterio, shapely
from rasterio import features
from scipy import ndimage as ndi
from scipy.sparse import csr_matrix, diags, identity
from scipy.sparse.linalg import cg
from shapely.geometry import LineString, Polygon
from shapely.ops import unary_union
from walk_ground import corners, halfway

RAW, OUT = Path(sys.argv[1]), Path(sys.argv[2]) / "layers"
WEIGHT, EDGE, STEEPEST, REACH = 100, 7, 0.15, 18
MIDDLE = 1, 1, 3, 5, 3, 1, 1  # from one edge to the other: where two streets with a wall between them need the same post, the middle of each goes first
# feet, where no width is mapped. A driveway or a track is left as the lawn beside it.
ROAD_FT = dict(motorway=44, trunk=40, primary=40, secondary=34, tertiary=30, unclassified=24, residential=24, living_street=20)
ORIGIN = (11486000, 3901000)
doc = json.loads((OUT / "terrain.json").read_text())
g = doc["grid"]
coarse = np.array(doc["values"], float)
if doc.get("differences"):
    coarse = coarse.cumsum(1)
# The posts as county.py wrote them, for a second run. county.py takes "fit" away.
kept = RAW / "ground-posts.npy"
if doc.pop("fit", None):
    if not kept.exists():
        sys.exit("The posts in terrain.json are set to the streets already, and the ones before that are not in " + str(RAW) + ". Run build/county.py and build/road_edges.py first.")
    coarse = np.load(kept).astype(float)
else:
    np.save(kept, coarse.astype(np.int32))
half = g["step"] // 2

ring = max(json.load(open(RAW / "city" / "boundary.json"))[0]["geometry"]["rings"], key=len)
city = Polygon([(x - ORIGIN[0], y - ORIGIN[1]) for x, y in ring]).buffer(300)
w, s, e, n = city.bounds
c0, c1 = int((w - g["west"]) // g["step"]), int((e - g["west"]) // g["step"]) + 1
r0, r1 = int((g["north"] - n) // g["step"]), int((g["north"] - s) // g["step"]) + 1

with rasterio.open(RAW / "dem.tif") as ds:
    feet, t = ds.read(1).astype(float) * 3937 / 1200, ds.transform
dem = ndi.uniform_filter(feet, 3)  # the same 30 ft mean as terrain.json
paved = np.zeros(feet.shape, bool)
for f in json.load(open(RAW / "city" / "roads.json")):  # even-odd, so the ground inside a loop of road is not pavement
    for r in f["geometry"]["rings"]:
        paved ^= features.rasterize([(Polygon([q[:2] for q in r]), 1)], feet.shape, transform=t).astype(bool)
xs, ys = g["west"] + np.arange(c0 * 2, c1 * 2 + 1) * half, g["north"] - np.arange(r0 * 2, r1 * 2 + 1) * half
gx, gy = np.meshgrid(xs, ys)
real = ndi.map_coordinates(dem, [(gy + ORIGIN[1] - t.f) / t.e - 0.5, (gx + ORIGIN[0] - t.c) / t.a - 0.5], order=1, mode="nearest") * 10
# Not by a bridge: the survey has the ground below it, which is not what its pavement lies on. Not by the railway, which often runs in a
# cut beside a street (rail_bridges.py).
spans = [LineString(np.reshape(l, (-1, 2)) / 10).buffer(60) for f in json.loads((OUT.parent / "osm" / "streets.json").read_text())["features"]
         if f["tags"].get("bridge", "no") != "no" for l in (f["g"] if isinstance(f["g"][0], list) else [f["g"]])]
spans += [LineString(s["line"]).buffer(45) for s in json.loads((OUT / "service-shapes.json").read_text())["shapes"]]
at = [(gy + ORIGIN[1] - t.f) / t.e - 0.5, (gx + ORIGIN[0] - t.c) / t.a - 0.5]
share = ndi.map_coordinates(ndi.uniform_filter(paved.astype(float), 3), at, order=1)
mean = ndi.map_coordinates(ndi.uniform_filter(np.where(paved, feet, 0), 3), at, order=1) * 10 / np.maximum(share, 1e-9)
road = (share > 0.05) & shapely.contains_xy(city.difference(unary_union(spans)), gx, gy)  # the posts just beside the road too, or its edge would still climb the bank
real = np.where(road, mean, real)

# ---------- every post, in feet, before the streets ----------
rows0, cols0 = r0 * 2, c0 * 2
box = np.s_[rows0:rows0 + len(ys), cols0:cols0 + len(xs)]
mine = shapely.contains_xy(city, gx, gy)
coarse[r0:r1 + 1, c0:c1 + 1][road[::2, ::2]] = np.rint(real[::2, ::2][road[::2, ::2]])
V = halfway(coarse)
old = np.ones(mine.shape, bool)
old[::2, ::2] = False  # those posts are in terrain.json
V[box] = np.where(mine & old, real, V[box])
V /= 10
R, C = V.shape
west, north = g["west"], g["north"]
fine_here = np.zeros(V.shape, bool)
fine_here[box] = mine
shapely.prepare(city)

# ---------- the survey, everywhere ----------
with rasterio.open(RAW / "county" / "dem.tif") as ds:
    wide, tw = ds.read(1).astype(float) * 3937 / 1200, ds.transform


def read(a, t, x, y):
    return ndi.map_coordinates(a, [(np.asarray(y) + ORIGIN[1] - t.f) / t.e - 0.5, (np.asarray(x) + ORIGIN[0] - t.c) / t.a - 0.5], order=1, mode="nearest")


# What county.py put on the survey of 2015, where the one of 2024 shows that the ground was moved, every 50 ft.
px, py = np.meshgrid(west + np.arange(coarse.shape[1]) * g["step"], north - np.arange(coarse.shape[0]) * g["step"])
moved = coarse / 10 - read(ndi.uniform_filter(wide, 3), tw, px, py)
moved[np.abs(moved) < 0.06] = 0


# The survey of 2024 goes first wherever it was read, in the same squares of 10 ft (county_survey.py), and by the same rule: a change under
# 1 ft is left out. county.py takes a change only where it is wide, so half of a new street could have the old ground, as Lewis and Clark Drive did.
# Where it is over 15 ft from the posts, county.py kept older ground. A street there would stand over its own lawns, so it is left as it was.
total, seen = np.zeros(wide.shape), np.zeros(wide.shape)
for f in sorted((RAW / "county24").glob("*.npz")):
    d = np.load(f)
    (east, up), count, heights = d["at"], d["count"], d["total"]
    # Rows of a picture count south: square (i, j) from the walk's origin, turned over.
    col, low = east + round((ORIGIN[0] - tw.c) / 10), round((tw.f - ORIGIN[1]) / 10) - up
    a0, b0 = max(0, low - len(count)), max(0, col)
    a1, b1 = min(len(wide), low), min(wide.shape[1], col + count.shape[1])
    if a1 > a0 and b1 > b0:
        pick = np.s_[a0 - low + len(count):a1 - low + len(count), b0 - col:b1 - col]
        seen[a0:a1, b0:b1] += count[::-1][pick]
        total[a0:a1, b0:b1] += heights[::-1][pick]
rr, cc = (np.arange(k) + 0.5 for k in wide.shape)
at_posts = [a.ravel() for a in np.meshgrid((north - (tw.f - rr * 10 - ORIGIN[1])) / g["step"], (tw.c + cc * 10 - ORIGIN[0] - west) / g["step"], indexing="ij")]
change = ndi.map_coordinates(moved, at_posts, order=1, mode="nearest").reshape(wide.shape)
new = np.where(seen > 0, total / np.maximum(seen, 1), np.nan) - wide
new *= np.clip((np.abs(new) - 1) / 2, 0, 1)
smooth = ndi.map_coordinates(coarse / 10, at_posts, order=1, mode="nearest").reshape(wide.shape)
apart = np.where(np.isnan(new), 0, np.abs(new - change))
part, _ = ndi.label(apart > 4, np.ones((3, 3)))
older = ndi.binary_dilation(np.isin(part, np.unique(part[(apart > 15) & (part > 0)])), iterations=3)
wide = np.where(np.isnan(new) & (np.abs(change) < 0.05), wide, np.where(np.isnan(new) | older, smooth, wide + new))


def survey(x, y):
    return np.where(shapely.contains_xy(city, x, y), read(feet, t, x, y), read(wide, tw, x, y))


# ---------- the streets: a line across each, every 6 ft ----------
def road_ft(t):
    """As in bridge_decks.py."""
    m, lanes = re.match(r"[\d.]+", t.get("width", "")), re.match(r"\d+", t.get("lanes", ""))
    lanes = min(8, int(lanes[0])) if lanes else 0
    if m and 2 < float(m[0]) < 40 and float(m[0]) * 3.2808 >= 8 * lanes:  # some widths are of one lane
        return float(m[0]) * 3.2808
    return max(ROAD_FT[t["highway"].replace("_link", "")], 12 * lanes)


path = OUT.parent / "walk" / "road-sides.json"  # the City's own edges
if not path.exists():
    sys.exit("Run build/road_edges.py first: it measures how wide each street is.")
sides = json.loads(path.read_text())["sides"]
middle, left, edges = [], [], []  # a point on the middle line, the way to its left, and how far the two edges are to the left
for f in json.loads((OUT.parent / "osm" / "streets.json").read_text())["features"]:
    tags = f["tags"]
    if tags.get("highway", "").replace("_link", "") not in ROAD_FT or tags.get("bridge", "no") != "no" or tags.get("tunnel", "no") != "no":
        continue
    beside, known = road_ft(tags) / 2, [] if f.get("c") else sides.get(f["id"].split("/")[-1], [])
    for k, l in enumerate(f["g"] if isinstance(f["g"][0], list) else [f["g"]]):
        p, at = np.reshape(l, (-1, 2)) / 10, 0
        for a, b in zip(p, p[1:]):
            long = np.hypot(*(b - a))
            for s in np.arange(min(3, long / 2), long, 6) if long >= 1 else []:
                j = int((at + s) // 40) * 2
                to_left, to_right = known[k][j:j + 2] if k < len(known) and j + 1 < len(known[k]) else (0, 0)  # in half feet
                middle.append(a + (b - a) * s / long)
                left.append((-(b - a)[1] / long, (b - a)[0] / long))
                edges.append((-to_right / 2, to_left / 2) if to_left and to_right else (-beside, beside))
            at += long
away = unary_union(spans)
shapely.prepare(away)
middle, left, edges = (np.array(v) for v in (middle, left, edges))
clear = ~shapely.contains_xy(away, *middle.T)
middle, left, (lo, hi) = middle[clear], left[clear], edges[clear].T
mid, reach = (lo + hi) / 2, np.maximum(6, (hi - lo) / 2 - EDGE)
across = lambda o: survey(*(middle + left * o[:, None]).T)  # noqa: E731
zl, zm, zr = across(mid + reach), across(mid), across(mid - reach)
# No street climbs 1 in 4. Where the survey does along one, the street is newer than the survey, or lies on a bridge that is not mapped.
run = np.hypot(*(middle[4:] - middle[:-4]).T)
cliff = np.zeros(len(middle), bool)
cliff[2:-2] = (run < 30) & (np.abs(zm[4:] - zm[:-4]) > 0.25 * run)
cliff = ndi.binary_dilation(cliff, iterations=4)
print("left as it was:", cliff.sum(), "lines where the survey climbs along the street")
cliff |= np.any([read(older.astype(float), tw, *(middle + left * o[:, None]).T) > 0 for o in (lo, mid, hi)], 0) & ~shapely.contains_xy(city, *middle.T)
print("and", cliff.sum(), "with those on ground that is older than the street")
middle, left, lo, hi, mid, reach, zl, zm, zr = (v[~cliff] for v in (middle, left, lo, hi, mid, reach, zl, zm, zr))
slope, sl, sr = (zl - zr) / (2 * reach), (zl - zm) / reach, (zm - zr) / reach
calm = np.where(np.abs(sl) < np.abs(sr), sl, sr)
wall = (np.abs(slope) > STEEPEST) & (np.abs(calm) < 0.1)
bank = (np.abs(slope) > STEEPEST) & ~wall
spot, level = [], []
for q in np.linspace(0, 1, 7):
    o = lo + (hi - lo) * q
    d = o - mid
    z = np.where((np.abs(d) <= reach) | bank, across(o), np.where(d > 0, zl, zr) + (d - np.sign(d) * reach) * slope)
    spot.append(middle + left * o[:, None])
    level.append(np.where(wall, zm + d * calm, z))
spot, level, count = np.vstack(spot), np.concatenate(level), np.concatenate([np.where(bank & (k < max(MIDDLE)), 1, WEIGHT * k) for k in MIDDLE])


# ---------- the posts that carry them ----------
def shares(p):
    at, part = corners(V, west, north, half, *p.T)
    return csr_matrix((part.ravel(), (np.tile(np.arange(len(p)), 3), at.ravel())), (len(p), R * C))


X, Y = (a.ravel() for a in np.meshgrid(west + np.arange(C) * half, north - np.arange(R) * half))
free = np.asarray((shares(spot[count > 1]) > 1e-6).sum(0)).ravel() > 0
free[free] = ~shapely.contains_xy(away, X[free], Y[free])
own = np.flatnonzero(free)
big = own[(own // C % 2 == 0) & (own % C % 2 == 0)]  # of the 50 ft grid
place = np.full(R * C, -1)
place[own] = np.arange(len(own))
# Beyond the city a post between two of these that is not at a street stays halfway between them.
rows, cols, part, still = [own], [place[own]], [np.ones(len(own))], V.ravel().copy()
still[own] = 0
for step in (1, -1, C, -C, 1 - C, C - 1):
    k = big + step
    ok = ~free[k] & ~fine_here.ravel()[k]
    rows.append(k[ok])
    cols.append(place[big[ok]])
    part.append(np.full(ok.sum(), 0.5))
    np.subtract.at(still, k[ok], V.ravel()[big[ok]] / 2)
rows = np.concatenate(rows)
carry = csr_matrix((np.concatenate(part), (rows, np.concatenate(cols))), (R * C, len(own)))
touched = np.zeros(R * C, bool)
touched[rows] = True
touched = np.flatnonzero(ndi.binary_dilation(touched.reshape(R, C), np.ones((3, 3))).ravel())
lawn = np.vstack([np.column_stack([X[touched] + a, Y[touched] + b]) for a in (-8.3, 0.1, 8.4) for b in (-8.3, 0.1, 8.4)])
lawn_level, start = survey(*lawn.T), V.ravel()[own]
around = np.array([survey(X[own] + d * np.cos(a), Y[own] + d * np.sin(a)) for d in (0, REACH / 2, REACH) for a in np.arange(8) * np.pi / 4])
least, most = around.min(0) - 0.2, around.max(0) + 0.2
for turn in range(4):  # which way a square is split depends on its posts
    A, B = shares(lawn), shares(spot)
    M, N = A @ carry, B @ carry
    H = (M.T @ M + N.T @ diags(count.astype(float)) @ N + 0.02 * identity(len(own))).tocsr()
    b = M.T @ (lawn_level - A @ still) + N.T @ (count * (level - B @ still)) + 0.02 * start
    z, held = start.copy(), np.zeros(len(own), bool)
    for _ in range(8):
        go = ~held
        z[go], failed = cg(H[go][:, go], b[go] - H[go][:, held] @ z[held], x0=z[go], rtol=1e-7, maxiter=2000)
        assert not failed
        out = (z < least) | (z > most)
        z = np.clip(z, least, most)
        if (out & ~held).sum() < 20:
            break
        held |= out
    V = (carry @ z + still).reshape(R, C)
    V[::2, ::2] = np.rint(V[::2, ::2] * 10) / 10
print(len(middle), "lines across streets,", wall.sum(), "beside a wall,", bank.sum(), "on a bank;", len(own), "posts set,", held.sum(), "of them at their limit")

# ---------- both files ----------
coarse = np.rint(V[::2, ::2] * 10).astype(int)
off = np.rint(V * 10 - halfway(coarse)).astype(int)
off[~(fine_here | free.reshape(R, C))] = 0
off[::2, ::2] = 0
inside = np.zeros((R, C), bool)
inside[box] = True
more = []
for r in np.flatnonzero((off.astype(bool) & ~inside).any(1)):
    step = 1 if r & 1 else 2
    c = np.flatnonzero(np.where(inside[r], 0, off[r]))
    for run in np.split(c, np.flatnonzero(np.diff(c) > 4) + 1):  # a short gap costs less than a new run
        more.append([int(r), int(run[0]), *off[r, run[0]:run[-1] + 1:step].tolist()])
doc["values"] = (np.diff(coarse, axis=1, prepend=0) if doc.get("differences") else coarse).tolist()
doc["fit"] = "posts at streets are set together, closest to the survey (build/fine_ground.py)"
(OUT / "terrain.json").write_text(json.dumps(doc, separators=(",", ":")))
rows = [r[1::2] if k % 2 == 0 else r for k, r in enumerate(off[box].tolist())]  # a row on the 50 ft grid holds only the posts between
path = OUT / "terrain-fine.json"
path.write_text(json.dumps(dict(step=half, col=cols0, row=rows0, cols=len(xs), rows=len(ys), unit="tenths of a foot from the 50 ft surface; rows on the 50 ft grid hold only the posts between",
                                source=doc.get("source", "USGS 3D Elevation Program, public domain"), values=rows,
                                more_unit="beyond the city, posts at streets: row, column, then the same values", more=more), separators=(",", ":")))
print("posts", int((off != 0).sum()), "largest", np.abs(off).max() / 10, "ft;", len(more), "runs beyond the city;", path.stat().st_size, "bytes")
