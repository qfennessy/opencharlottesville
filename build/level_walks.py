"""The ground at the City's sidewalks and streets, a height every 5 ft where one would lean: python3 build/level_walks.py <raw> data

A sidewalk lies close to level from side to side, near the height of the street's edge, and the grass behind it takes the climb. The posts
of fine_ground.py stand 25 ft apart, and the survey itself has a height every 10 ft, so a bank beside a sidewalk was spread over the
sidewalk. This writes data/layers/terrain-walks.json: squares of 25 ft that get posts of their own, every 5 ft, each as tenths of a foot
over the ground of 25 ft. geo.mjs puts them in, and walk_ground.py does the same for the scripts. Run it after fine_ground.py,
bridge_decks.py and rail_bridges.py, and before roof_ground.py. It can be run again.

The height is read along the middle of each sidewalk, and may leave the height of the street's edge by no more than LIFT feet, plus
VERGE feet for each foot of grass between the two. Behind more than WIDE feet of grass it has a height of its own.
The pavement of a street stays within CROWN feet for each foot of its height in the middle, so a bank beside it does not take its edge down.
Nothing changes under a bridge or by the railway, and less than that within SPAN feet of it, so that no step or notch is left where the change ends. From Open Belmont's script of the same name, which leaves the pavement as it is.
"""
import json, sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
import numpy as np
import rasterio, shapely
from rasterio.features import rasterize
from rasterio.transform import from_origin
from scipy.ndimage import distance_transform_edt, map_coordinates
from scipy.spatial import cKDTree
from shapely.geometry import LineString, Polygon
from walk_ground import Ground, Walks

RAW, DATA = Path(sys.argv[1]), Path(sys.argv[2])
ORIGIN = (11486000, 3901000)
FINE, BLOCK, MARGIN = 5, 3000, 80  # feet: between posts; the side of the pieces that the work is done in, and what each sees beside itself
REACH = 60                # feet from the middle of a street to look for its sidewalk
LIFT, VERGE = 0.1, 0.06   # feet
WIDE, OWN = 8, 0.5        # feet: behind more grass than this a sidewalk has a height of its own, up or down the bank beside the street
RIM = 7.1                 # feet: posts this close to a sidewalk are set level with it
BANK, TALL, WALL = 1.2, 6, 3  # feet the ground may climb or fall for each foot behind that, so the bank is a slope and not a cliff, but one over TALL feet is steeper: WALL feet for each
WORSE = 1 / 4             # where a sidewalk or a street would lean more than this and more than before, two of them lie side by side at different heights, and the ground stays as it was
ROUGH, ROUGHER = 0.35, 0.15 # where pavement would climb more than the first in any direction, and by the second more than before, the ground stays as it was
JUMP, AROUND, FADE, RIM_ROAD = 2.5, 12, 40, 1  # feet: where the middle of a street or a driveway would climb this much in 4 ft, and more than before, the ground stays as it was, the second around it, and comes back over the third; the last is the edge of a road
SPAN = 45                 # feet: from a bridge, over which the change grows from nothing
APART = 4                 # feet: a sidewalk with more than WIDE feet of grass before it, and surveyed this much higher or lower than that is not beside the street but on a ramp or a wall of its own, and stays
FEW = 20                  # square feet of it that must lean before a square gets finer posts
CROWN, LANES, LOT = 0.06, 20, 0.5  # feet: how far the pavement may lie over or under the middle of its street for each foot between the two, out to LANES feet, and for each foot after that
BARE = 0.35               # ft in 1: the survey climbs no more than this across a sidewalk on a height of its own
TERRACE = 2               # feet: where a wide sidewalk or a plaza behind the first one would be cut into by more than this, the survey stands: it is a ramp or steps
HOUSE, STEEP = 5, 2       # feet: this close to a house the bank may climb STEEP feet for each foot, so that less of the wall stands bare above it
PATH = 12                 # feet: sidewalk farther than this from the middle of any is a path up to a door, and climbs with the ground
WIDEST = 16               # feet: a wider run of sidewalk is one seen along its length, at a corner
ALONG = 12                # feet: how far along a street one reading counts
LEAN, TIPPED = 1 / 12, 1 / 8  # a sidewalk that leans more than the first from side to side gets finer posts, and pavement that leans more than the second
EDGE = 1.5                # feet: a bank may not end on the edge of the finer ground by more than this
NO_STREET = {"footway", "path", "steps", "cycleway", "pedestrian", "corridor", "proposed", "construction", "track"}

ground = Ground(DATA)
C = ground.v.shape[1]
WEST, NORTH, STEP = ground.west, ground.north, ground.step
N = STEP // FINE


def features(path):
    return json.loads((DATA / path).read_text())["features"]


def rings(f):
    return [np.reshape(r, (-1, 2)) / 10 for r in (f["g"] if isinstance(f["g"][0], list) else [f["g"]])]


def shapes(path):
    out = [shapely.make_valid(Polygon(r[0], [h for h in r[1:] if len(h) > 2])) for r in map(rings, features(path)) if len(r[0]) > 2]
    return shapely.STRtree(out), out


with rasterio.open(RAW / "dem.tif") as ds:
    feet, t = ds.read(1).astype(float) * 3937 / 1200, ds.transform


def survey(p):
    return map_coordinates(feet, [(p[:, 1] + ORIGIN[1] - t.f) / t.e - 0.5, (p[:, 0] + ORIGIN[0] - t.c) / t.a - 0.5], order=1, mode="nearest")


# ---------- the streets ----------
middle, side, half, spans = [], [], [], []
for f in features("osm/streets.json"):
    tags = f["tags"]
    for p in rings(f):
        if tags.get("highway") in NO_STREET or tags.get("bridge", "no") != "no" or tags.get("tunnel", "no") != "no" or f.get("c"):
            continue
        for a, d in zip(p, p[1:] - p[:-1]):
            n = np.hypot(*d)
            if n >= 1:
                s = np.arange(min(3, n / 2), n, 6)[:, None]
                middle.append(a + d / n * s)
                side.append(np.tile((-d[1] / n, d[0] / n), (len(s), 1)))
                half.append(np.full(len(s), 7 if tags["highway"] == "service" else 11))
middle, side, half = np.vstack(middle), np.vstack(side), np.concatenate(half)
for d in json.loads((DATA / "walk/decks.json").read_text())["decks"]:
    spans.append(LineString(np.reshape(d["p"], (-1, 2)) / 10).buffer(45 if d["kind"] == "rail" else max(d["left"], d["right"]) / 10 + 3, cap_style="flat"))
    if d["kind"] != "rail":  # its ends lie on the ground
        spans += [shapely.Point(np.array(q) / 10).buffer(12) for q in (d["p"][:2], d["p"][-2:])]
spans += [LineString(s["line"]).buffer(45) for s in json.loads((DATA / "layers/service-shapes.json").read_text())["shapes"]]
spans = shapely.STRtree(spans)


def under(p):
    """Whether each point lies under a bridge, or by the railway."""
    out = np.zeros(len(p), bool)
    out[spans.query(shapely.points(p), "intersects")[0]] = True
    return out


def clear(p):
    """From 0 at a bridge or the railway to 1 at SPAN feet from it."""
    out = np.ones(len(p))
    k, far = spans.query_nearest(shapely.points(p), max_distance=SPAN, return_distance=True, all_matches=False)
    out[k[0]] = far / SPAN
    return out


free = ~under(middle)
middle, side, half = middle[free], side[free], half[free]
roads, walks = shapes("city/roads.json"), shapes("city/sidewalks.json")
houses = [shapely.make_valid(Polygon(r)) for f in sorted((DATA / "walk/tiles").glob("*.json")) for tile in json.loads(f.read_text()).values()
          for b in tile["b"] for r in [np.reshape(b[5][0][0], (-1, 2)) / 10] if len(r) > 2]
houses = shapely.STRtree(houses), houses


class Piece:
    """One piece of the city, drawn in squares of 1 ft."""

    def __init__(self, i, j):
        self.box = west, south = i * BLOCK, j * BLOCK
        self.west, self.north = west - MARGIN, south + BLOCK + MARGIN
        n = BLOCK + 2 * MARGIN
        frame = shapely.box(self.west, self.north - n, self.west + n, self.north)

        def draw(layer):
            tree, all_of = layer
            some = [(all_of[k], 1) for k in tree.query(frame)]
            return rasterize(some, (n, n), transform=from_origin(self.west, self.north, 1, 1), dtype="uint8").astype(bool) if some else np.zeros((n, n), bool)
        self.road, self.walk = draw(roads), draw(walks)
        self.walk &= ~self.road
        self.house = draw(houses) if self.walk.any() else None

    def look(self, grid, p):
        r, c = np.floor(self.north - p[..., 1]).astype(int), np.floor(p[..., 0] - self.west).astype(int)
        ok = (r >= 0) & (c >= 0) & (r < grid.shape[0]) & (c < grid.shape[1])
        return np.where(ok, grid[np.clip(r, 0, grid.shape[0] - 1), np.clip(c, 0, grid.shape[1] - 1)], 0)

    def mine(self, p):
        return ((p >= self.box) & (p < np.add(self.box, BLOCK))).all(-1)


def centers(at):
    """The middle of each sidewalk beside a street in one piece: the street's place in `middle`, the side, and how far out the edge of the street and the sidewalk are."""
    piece, own = Piece(*at), None
    own = np.flatnonzero(piece.mine(middle))
    if piece.house is None or not len(own):
        return np.zeros((0, 5))
    offs, found = np.arange(0, REACH + 1), []
    for sign in (1, -1):
        p = middle[own][:, None] + (side[own] * sign)[:, None] * offs[None, :, None]
        r, w = piece.look(piece.road, p).astype(bool), piece.look(piece.walk, p).astype(bool)
        # The pavement ends where the next 2 ft are not pavement. Then the first sidewalk, before any other pavement.
        r |= ~r[:, :1] & (offs <= half[own][:, None])  # a street that the City's outline leaves out
        out = ~r[:, 1:-1] & ~r[:, 2:]
        e = np.where(out.any(1), out.argmax(1), 0)
        past = offs >= e[:, None]
        a = np.where((w & past).any(1), (w & past).argmax(1), 0)
        beyond = ~w & (offs >= a[:, None])
        b = np.where(beyond.any(1), beyond.argmax(1) - 1, REACH)
        other = (r & (offs > e[:, None]) & (offs < a[:, None])).any(1)
        k = np.flatnonzero((e >= 4) & (a > 0) & (b - a <= WIDEST) & (b < REACH) & ~other)
        found.append(np.c_[own[k], np.full(len(k), sign), e[k], a[k], b[k]])
    return np.vstack(found)


def posts(at):
    """The posts of one piece that are to move: column and row of the grid of 5 ft, and by how many feet. And points all over its sidewalks."""
    piece = Piece(*at)
    if piece.house is None:
        return (np.zeros((0, 3)),) * 3
    near = np.ones(piece.walk.shape, bool)
    r, c = np.floor(piece.north - center[:, 1]).astype(int), np.floor(center[:, 0] - piece.west).astype(int)
    ok = (r >= 0) & (c >= 0) & (r < len(near)) & (c < len(near))
    near[r[ok], c[ok]] = False
    far = np.minimum(distance_transform_edt(~(piece.walk & (distance_transform_edt(near) <= PATH))), 60)
    house = distance_transform_edt(~piece.house) if piece.house.any() else np.full(near.shape, 60.0)
    x, y = (np.arange(0, BLOCK, FINE) + v for v in piece.box)
    p = np.stack(np.meshgrid(x, y), -1).reshape(-1, 2).astype(float)
    away = map_coordinates(far, [piece.north - p[:, 1] - 0.5, p[:, 0] - piece.west - 0.5], order=1)
    near_road = piece.look(distance_transform_edt(~piece.road) < 40 if piece.road.any() else near * False, p).astype(bool)
    p, away = p[(away < 40) | near_road], away[(away < 40) | near_road]
    z, close = ground(*p.T), piece.look(house, p) <= HOUSE
    paved = piece.look(distance_transform_edt(~piece.road) if piece.road.any() else np.full(near.shape, 60.0), p)
    new, level, walk = pave(p, z, slope(paved, close)), nearest(p), slope(away, close)
    off = np.where(np.isnan(level) | (paved <= 1), new, np.clip(new, level - walk, level + walk)) - z
    far, k = tree.query(p)
    off[(far < 20) & apart[k] & (paved > 1)] = 0
    some = np.abs(off) >= 0.05
    off[some] *= clear(p[some])
    some = np.abs(off) >= 0.05
    spots = []
    for grid, every in ((piece.walk, 2), (piece.road, 2)):
        r, c = np.nonzero(grid[::every, ::every])
        q = np.c_[piece.west + c * every + 0.5, piece.north - r * every - 0.5]
        deep = distance_transform_edt(grid)[::every, ::every][r, c] if len(r) else r
        spots.append(np.c_[q, deep][piece.mine(q)])
    return np.c_[(p[some, 0] - WEST) / FINE, (NORTH - p[some, 1]) / FINE, off[some]], *spots


def walkways(at):
    """Points all over the sidewalks of one piece."""
    piece = Piece(*at)
    r, c = np.nonzero(piece.walk[::3, ::3])
    p = np.c_[piece.west + c * 3 + 0.5, piece.north - r * 3 - 0.5]
    return p[piece.mine(p)]


def slope(away, close):
    """How far the ground may lie over or under a sidewalk or a street, this many feet from its edge."""
    d = np.maximum(away - RIM, 0)
    return np.where(close, STEEP * d, BANK * d + (WALL - BANK) * np.maximum(d - TALL / BANK, 0))


def pave(p, z, more):
    """The height z at each point, kept near that of the middle of the street. `more`: feet that it may leave it by beyond the edge."""
    far, k = streets.query(p, 4, distance_upper_bound=45)
    seen = np.isfinite(far)
    k = np.where(seen, k, 0)
    ahead = np.clip(((p[:, None] - middle[k]) * np.c_[side[:, 1], -side[:, 0]][k]).sum(-1), -ALONG, ALONG)
    w = np.where(seen, 1 / (far ** 2 + 4), 0)
    with np.errstate(invalid="ignore"):
        level = ((crest[k] + climb[k] * ahead) * w).sum(1) / w.sum(1)
    out = np.minimum(far[:, 0], 60)
    room = CROWN * out + LOT * np.maximum(out - LANES, 0) + more
    return np.where(seen[:, 0], np.clip(z, level - room, level + room), z)


def nearest(p):
    """The height of the nearest sidewalk at each point, carried on along the street. NaN with none within 40 ft."""
    far, k = tree.query(p, 8, distance_upper_bound=40)
    seen = np.isfinite(far)
    k = np.where(seen, k, 0)
    seen &= ~apart[k] & ~apart[k[:, :1]]
    ahead = np.clip(((p[:, None] - center[k]) * along[k]).sum(-1), -ALONG, ALONG)
    w = np.where(seen, 1 / (far ** 2 + 4), 0)
    with np.errstate(invalid="ignore"):
        return ((height[k] + grade[k] * ahead) * w).sum(1) / w.sum(1)


def over_all(work, pieces):
    with ProcessPoolExecutor(6) as pool:
        return list(pool.map(work, pieces))


if __name__ == "__main__":
    import multiprocessing
    multiprocessing.set_start_method("fork")  # the helpers share what is read above
    box = np.array([s.bounds for s in walks[1]])
    (i0, j0), (i1, j1) = (box[:, :2].min(0) // BLOCK).astype(int), (box[:, 2:].max(0) // BLOCK).astype(int)
    pieces = [(i, j) for i in range(i0, i1 + 1) for j in range(j0, j1 + 1)]
    k, sign, e, a, b = np.vstack(over_all(centers, pieces)).T
    k = k.astype(int)
    streets, crest = cKDTree(middle), ground(*middle.T)
    # A sidewalk goes with the street nearest to it, not with one behind that.
    own = streets.query(middle[k] + (side[k].T * sign * (a + b) / 2).T)[0] > (a + b) / 2 - 8
    k, sign, e, a, b = k[own], sign[own], e[own], a[own], b[own]
    ahead = np.c_[side[:, 1], -side[:, 0]] * 10
    climb = np.clip((ground(*(middle + ahead).T) - ground(*(middle - ahead).T)) / 20, -0.15, 0.15)
    out = (side[k].T * sign).T
    center, along = middle[k] + out * ((a + b) / 2)[:, None], np.c_[side[k][:, 1], -side[k][:, 0]]
    edge = np.clip(ground(*(middle[k] + out * e[:, None]).T), crest[k] - CROWN * e, crest[k] + CROWN * e)
    room = LIFT + VERGE * (a - e) + OWN * np.maximum(a - e - WIDE, 0)
    rise = survey(center) - edge
    bank = np.abs(survey(center + out * 5) - survey(center - out * 5)) / 10 > BARE  # no sidewalk lies across one so steep: a wall behind it, blurred
    apart = (np.abs(rise) > room + APART) & (a - e > WIDE) & ~bank
    rise = np.clip(rise, -room, room)
    tree = cKDTree(center)
    height = edge + np.array([rise[q].mean() for q in tree.query_ball_point(center, ALONG)])  # so that the sidewalk does not ripple
    walked = np.vstack(over_all(walkways, pieces))
    far, q = tree.query(walked, distance_upper_bound=40)
    walked, far, q = (x[np.isfinite(far) & (far > PATH)] for x in (walked, far, q))
    walked = walked[np.abs(ground(*walked.T) - height[q]) - slope(far - PATH + RIM, False) > TERRACE]
    apart[[i for near in tree.query_ball_point(walked, 30) for i in near]] = True
    grade = np.clip((ground(*(middle[k] + along * 10).T) - ground(*(middle[k] - along * 10).T)) / 20, -0.15, 0.15)
    print(len(center), "readings along the middle of sidewalks,", int(apart.sum()), "of them on a ramp or a wall", flush=True)
    moved, spots, roadway = map(np.vstack, zip(*over_all(posts, pieces)))
    walked = len(spots)
    spots, deep = np.split(np.vstack([spots, roadway]), [2], 1)
    far, k = streets.query(spots, distance_upper_bound=60)
    seen = np.isfinite(far) & ~((np.arange(len(spots)) >= walked) & (far > 40))
    walked = np.arange(len(spots))[seen] < walked
    spots, across = spots[seen], side[k[seen]]
    within = deep[seen, 0] > RIM_ROAD  # the very edge of a road over a wall may lean
    column, row = moved[:, 0].astype(int), moved[:, 1].astype(int)
    wide = C * N
    place = row * wide + column
    order = np.argsort(place)
    place, by = place[order], moved[order, 2]
    ahead = np.c_[side[:, 1], -side[:, 0]] * 2
    climbs = lambda g: np.abs(g(*(middle + ahead).T) - g(*(middle - ahead).T))  # noqa: E731
    before = climbs(ground)

    def off_at(q):
        """How far the posts q (row * wide + column of the grid of 5 ft) are to move."""
        n = np.minimum(np.searchsorted(place, q), len(place) - 1)
        return np.where(place[n] == q, by[n], 0)

    def square(p):
        return (np.ceil((NORTH - p[:, 1]) / STEP).astype(int) - 1) * C + np.floor((p[:, 0] - WEST) / STEP).astype(int)

    def made(squares):
        """The ground with these squares finer. A post on the edge of a square that is not stays on the ground of 25 ft, so there is no gap. Also what that left undone."""
        r, c = np.divmod(squares, C)
        i, j = np.meshgrid(np.arange(N), np.arange(N))
        want = off_at((r[:, None, None] * N + j) * wide + c[:, None, None] * N + i)
        has = lambda d: np.isin(squares + d, squares)  # noqa: E731
        ok = np.ones(want.shape, bool)
        ok[:, 0, 1:] &= has(-C)[:, None]
        ok[:, 1:, 0] &= has(-1)[:, None]
        ok[:, 0, 0] = has(-C) & has(-1) & has(-C - 1)
        off = np.where(ok, np.rint(want * 10) / 10, 0)
        v = ground.v.copy()
        fine = Ground.__new__(Ground)
        fine.__dict__.update(ground.__dict__, v=v, walks=Walks(v, squares, off))
        return fine, off

    def leaning(g):
        return np.abs(g(*(spots + across * 0.05).T) - g(*(spots - across * 0.05).T)) / 0.1

    def said(lean):
        return f"{lean[walked].mean():.2%} of {walked.sum()} points on sidewalks lean more than 1 ft in 12, and {lean[~walked].mean():.2%} of {(~walked).sum()} on pavement more than 1 in 8"

    def crowded(squares):
        """The squares beside the finer ground where a bank would end on its edge as a wall."""
        r, c = np.divmod(squares, C)
        n, out = np.arange(N + 1), []
        for rr, cc, d in ((0 * n, n, -C), (0 * n + N, n, C), (n, 0 * n, -1), (n, 0 * n + N, 1)):
            want = off_at((r[:, None] * N + rr) * wide + c[:, None] * N + cc)
            out.append((squares + d)[np.abs(want).max(1) > EDGE])
        return np.concatenate(out)

    def steep(g):
        """How much the ground climbs at each point, whichever way it does."""
        e, w, n, s = (g(*(spots + np.array(d) / 2).T) for d in ((1, 0), (-1, 0), (0, 1), (0, -1)))
        return np.hypot(e - w, n - s)

    limit = np.where(walked, LEAN, TIPPED)
    rough = steep(ground)
    was = leaning(ground)
    lean = was > limit
    print("before:", said(lean))
    full, left_alone = by, np.full(len(by), 1e9)  # feet from each post to the nearest place that is left alone
    squares, steps, left = np.zeros(0, int), [], 8
    for turn in range(30):
        at, which = np.unique(square(spots[lean]), return_inverse=True)
        at = np.union1d(at[np.bincount(which) * 4 > FEW], square(spots[(was if not turn else now) > WORSE]))
        if turn:  # one that still leans in a finer square leans because of the square beside it
            p = spots[lean]
            q = square(p)
            p, q = p[np.isin(q, at) & np.isin(q, squares)], q[np.isin(q, at) & np.isin(q, squares)]
            d = np.c_[(p[:, 0] - WEST) / STEP - q % C, (NORTH - p[:, 1]) / STEP - q // C] - 0.5
            near = np.abs(d).max(1) > 0.25
            at = np.r_[at, np.where(np.abs(d[:, 0]) > np.abs(d[:, 1]), q + np.sign(d[:, 0]).astype(int), q + C * np.sign(d[:, 1]).astype(int))[near]]
        more = np.union1d(squares, np.r_[at, crowded(squares)] if turn else at)
        few = len(more) - len(squares) < 30
        squares = more
        finer, off = made(squares)
        now = leaning(finer)
        jumps = climbs(finer) > np.maximum(JUMP, before + 0.3)
        # Only some times where two sidewalks lie side by side: each time the edge of what is left alone moves on, and would eat a whole bank.
        worse = now < 0
        if few and left:
            climb_now = steep(finer)
            worse = np.where(walked, (now > np.maximum(WORSE, was + 0.05)) | within & (climb_now > np.maximum(WORSE, rough + ROUGHER)), within & (climb_now > np.maximum(ROUGH, rough + ROUGHER)))
        steps = np.vstack([middle[jumps], spots[worse]])
        if len(steps):  # the next turn makes the squares anew without these posts
            x, y = WEST + place % wide * FINE, NORTH - place // wide * FINE
            left_alone = np.minimum(left_alone, cKDTree(steps).query(np.c_[x, y])[0])
            by = full * np.clip((left_alone - AROUND) / FADE, 0, 1)
        left -= bool(worse.any())
        lean = now > limit
        print(f"   {len(squares)} finer squares: {said(lean)}", flush=True)
        if few and not len(steps):
            break
    # A square where nothing moves is as good without its posts.
    keep = np.abs(off).max((1, 2)) > 0
    for d, part in ((1, np.s_[:, :, 0]), (C, np.s_[:, 0, :]), (C + 1, np.s_[:, :1, 0])):  # its east and south posts are its neighbors'
        k = finer.walks.find(squares + d)
        keep |= (k >= 0) & (np.abs(off[part][k]).max(1) > 0)
    squares, off = squares[keep], np.rint(off[keep] * 10).astype(int)
    runs = np.split(np.arange(len(squares)), np.flatnonzero((np.diff(squares) != 1) | (np.diff(squares // C) != 0)) + 1)
    path = DATA / "layers/terrain-walks.json"
    path.write_text(json.dumps(dict(
        step=FINE, unit="tenths of a foot over the ground of terrain.json and terrain-fine.json",
        note="Squares of 25 ft side by side: row and column of the first in the grid of 25 ft, then 25 posts for each, from its north-west: east, then south. The posts on its east and south edge are those of the next squares, or 0.",
        source="USGS 3D Elevation Program and the City's outlines of sidewalks and streets. The height of a sidewalk is estimated from the street beside it",
        squares=[[int(squares[q[0]] // C), int(squares[q[0]] % C), *off[q].ravel().tolist()] for q in runs]), separators=(",", ":")))
    import gzip
    print(f"{len(squares)} squares in {len(runs)} runs, {path.stat().st_size} bytes, {len(gzip.compress(path.read_bytes()))} packed; the largest move {np.abs(off).max() / 10} ft")
