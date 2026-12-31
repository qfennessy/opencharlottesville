"""What the walk needs of each square of the 2024 survey: python3 build/county_survey.py <raw> <data>

A square from fetch_survey.py holds 20 million points. This keeps the ones on and beside county buildings, bridges and railways, about
two for each square metre, and the height of the ground on a 10 ft grid. They go to raw/county24/<square>.npz, which county.py
reads. A square that was read before for the same buildings is not read again, so run it whenever more squares have come.
"""
import json, sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
import numpy as np, pyproj, shapely, shapely.ops
from shapely.geometry import LineString, Polygon
from rules import in_city

RAW, DATA = Path(sys.argv[1]), Path(sys.argv[2])
FT, ORIGIN = 3937 / 1200, np.array([11486000, 3901000])
CELL, THIN = 10, 1.6     # feet: the ground grid, and the squares in which one point of each kind is kept


def outlines():
    inside = in_city(json.loads((DATA / "walk/manifest.json").read_text())["city_rows"])
    for f in sorted((DATA / "walk/tiles").glob("*.json")):
        for t in json.loads(f.read_text()).values():
            for b in t["b"]:
                if not inside(b[0]):
                    yield from (Polygon(np.reshape(r[0], (-1, 2)) / 10) for r in b[5])


def ways():
    """Bridges with 200 ft of road on each side, and the railways, as wide as bridge_decks.py and rail_bridges.py look."""
    line = lambda g: LineString(np.reshape(g, (-1, 2)) / 10)  # noqa: E731
    for layer in ("streets", "paths"):
        F = [(f["tags"], line(g)) for f in json.loads((DATA / f"osm/{layer}.json").read_text())["features"] if f["kind"] == "line"
             for g in (f["g"] if isinstance(f["g"][0], list) else [f["g"]]) if len(g) >= 4]
        over = shapely.union_all([g for t, g in F if t.get("bridge", "no") != "no"]).buffer(200)
        yield from (p.buffer(25) for t, g in F if (p := g.intersection(over)).length > 1)
    for s in json.loads((DATA / "layers/service-shapes.json").read_text())["shapes"]:
        track = LineString(s["line"])
        yield from (shapely.ops.substring(track, a, a + 400).buffer(60) for a in range(0, int(track.length), 400))


def close(wanted, lo, hi):
    return [q for q in wanted if q.bounds[2] > lo[0] and q.bounds[0] < hi[0] and q.bounds[3] > lo[1] and q.bounds[1] < hi[1]]


def every():
    return [*(o.buffer(14) for o in outlines()), *ways()]


def digest(path):
    import laspy
    out = path.with_suffix(".npz")
    a = laspy.read(path)
    x, y = np.asarray(a.x), np.asarray(a.y)
    e, n = pyproj.Transformer.from_crs(32617, 2284, always_xy=True).transform(x, y)
    p = np.c_[e - ORIGIN[0], n - ORIGIN[1], np.asarray(a.z) * FT]
    c = np.c_[np.asarray(a.classification), np.asarray(a.return_number), np.asarray(a.number_of_returns)].astype("u1")
    # The ground: the sum and the number of its points in each cell, so that two squares can be added where they meet.
    g = p[c[:, 0] == 2]
    i, j = np.floor(g[:, 0] / CELL).astype(int), np.floor(g[:, 1] / CELL).astype(int)
    i0, j0 = i.min(), j.min()
    size = (j.max() - j0 + 1, i.max() - i0 + 1)
    k = (j - j0) * size[1] + i - i0
    count, total = np.bincount(k, minlength=size[0] * size[1]), np.bincount(k, g[:, 2], minlength=size[0] * size[1])
    # The points that a building, a bridge or a track comes near.
    lo, hi = p[:, :2].min(0), p[:, :2].max(0)
    near = close(every(), lo, hi)
    keep = np.zeros(0, int)
    if near:
        q = np.floor((p[:, :2] - lo) / 4).astype(int)
        w = np.floor((hi - lo) / 4).astype(int) + 1
        mask = np.zeros((w[1], w[0]), bool)
        yy, xx = np.mgrid[0:w[1], 0:w[0]]
        for o in near:
            x0, y0, x1, y1 = (np.array(o.bounds) - np.r_[lo, lo]) // 4
            s = np.s_[max(0, int(y0)):int(y1) + 1, max(0, int(x0)):int(x1) + 1]
            mask[s] |= shapely.contains_xy(o, lo[0] + xx[s] * 4 + 2, lo[1] + yy[s] * 4 + 2)
        on = np.flatnonzero(mask[q[:, 1], q[:, 0]] & ~np.isin(c[:, 0], (7, 18)))
        cell = np.floor((p[on, :2] - lo) / THIN).astype(np.int64)
        kind = (c[on, 0] == 2) * 2 + (c[on, 2] > 1)
        _, first = np.unique(cell[:, 1] * 100000 * 4 + cell[:, 0] * 4 + kind, return_index=True)
        keep = on[np.sort(first)]
    np.savez_compressed(out, p=p[keep].astype("f4"), c=c[keep], at=[i0, j0], total=total.reshape(size), count=count.reshape(size), buildings=len(near), bounds=[lo, hi])
    return f"{path.name}: {len(p) / 1e6:.1f} million points, {len(keep) / 1e6:.2f} kept beside {len(near)} buildings and ways"


if __name__ == "__main__":
    def current(path):
        if not path.with_suffix(".npz").exists():
            return False
        d = np.load(path.with_suffix(".npz"))
        return "bounds" in d and len(close(now, *d["bounds"])) == d["buildings"]

    now = every()
    todo = [path for path in sorted((RAW / "county24").glob("*.laz")) if not current(path)]
    print(len(todo), "squares to read", flush=True)
    with ProcessPoolExecutor(3) as pool:
        for line in pool.map(digest, todo):
            print(line, flush=True)
