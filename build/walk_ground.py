"""The ground that the walk draws, for the scripts that build bridges: Ground(<data folder>)(x, y) gives heights in feet, and save(<data folder>) writes changed posts back."""
import json
from pathlib import Path
import numpy as np

STEEP = 2.02  # feet, as in geo.mjs. Posts are on twentieths of a foot, so no square is ever exactly at it


def corners(v, west, north, step, x, y):
    """The three posts round each point on the drawn ground, as places in the flat grid v, and the share of each: two arrays of 3 rows.
    A square is split from its south-west to its north-east post. Where those two differ by over 2 ft more than the other two, on the
    side of a cut, it is split the other way. As terrain() in geo.mjs."""
    (R, C), fc, fr = v.shape, (np.asarray(x, float) - west) / step, (north - np.asarray(y, float)) / step
    c, r = np.clip(np.floor(fc), 0, C - 2).astype(int), np.clip(np.ceil(fr) - 1, 0, R - 2).astype(int)
    u, w = np.clip(fc - c, 0, 1), np.clip(r + 1 - fr, 0, 1)  # east and north of the south-west post
    nw = r * C + c
    ne, sw, se, z = nw + 1, nw + C, nw + C + 1, v.ravel()
    down, east, low = np.abs(z[sw] - z[ne]) - np.abs(z[nw] - z[se]) > STEEP, u >= w, u + w <= 1
    at = np.where(down, [nw, se, np.where(low, sw, ne)], [sw, ne, np.where(east, se, nw)])
    share = np.where(down, [np.where(low, w, 1 - u), np.where(low, u, 1 - w), np.abs(1 - u - w)], [1 - np.maximum(u, w), np.minimum(u, w), np.abs(u - w)])
    return at, share


def halfway(z):
    """A grid twice as fine, the posts between on the straight lines of the coarse one. The middle of a square is on its south-west to north-east line."""
    v = np.zeros((z.shape[0] * 2 - 1, z.shape[1] * 2 - 1))
    v[::2, ::2] = z
    v[::2, 1::2] = (z[:, :-1] + z[:, 1:]) / 2
    v[1::2, ::2] = (z[:-1] + z[1:]) / 2
    v[1::2, 1::2] = (z[1:, :-1] + z[:-1, 1:]) / 2
    return v


def between(fine):
    """The posts of terrain-fine.json: a list, where its heights start in it, the row in the grid, and the columns."""
    for k, row in enumerate(fine["values"]):
        r = fine["row"] + k
        skip = 1 if r & 1 else 2
        yield row, 0, r, fine["col"] + skip - 1 + np.arange(len(row)) * skip
    for run in fine.get("more", []):
        yield run, 2, run[0], run[1] + np.arange(len(run) - 2) * (1 if run[0] & 1 else 2)


# On the same triangles as geo.mjs.
class Ground:
    def __init__(self, data):
        doc, fine = (json.loads((Path(data) / "layers" / f).read_text()) for f in ("terrain.json", "terrain-fine.json"))
        g, z = doc["grid"], np.array(doc["values"], float)
        z = (z.cumsum(1) if doc.get("differences") else z) / 10
        v = halfway(z)
        for row, start, r, at in between(fine):
            v[r, at] += np.array(row[start:]) / 10
        self.v, self.step, self.west, self.north, self.docs = v, fine["step"], g["west"], g["north"], (doc, fine)

    def __call__(self, x, y):
        at, share = corners(self.v, self.west, self.north, self.step, x, y)
        return (self.v.ravel()[at] * share).sum(0)

    def posts(self, x, y, reach):
        """Rows, columns and places of the posts within `reach` ft of a point, counting only those that the fine grid holds."""
        fine, (c, r) = self.docs[1], ((x - self.west) / self.step, (self.north - y) / self.step)
        n = int(reach // self.step) + 1
        rr, cc = (a.ravel() for a in np.meshgrid(np.arange(int(r) - n, int(r) + n + 2), np.arange(int(c) - n, int(c) + n + 2), indexing="ij"))
        px, py = self.west + cc * self.step, self.north - rr * self.step
        ok = (np.hypot(px - x, py - y) <= reach) & (rr > fine["row"]) & (rr < fine["row"] + fine["rows"] - 1) & (cc > fine["col"]) & (cc < fine["col"] + fine["cols"] - 1)
        return rr[ok], cc[ok], px[ok], py[ok]

    def save(self, data):
        (doc, fine), z = self.docs, np.rint(self.v[::2, ::2] * 10).astype(int)
        doc["values"] = (np.diff(z, axis=1, prepend=0) if doc.get("differences") else z).tolist()
        base = halfway(z)
        for row, start, r, at in between(fine):
            off, old = self.v[r, at] * 10 - base[r, at], np.array(row[start:])
            row[start:] = np.where(np.abs(off - old) < 0.51, old, np.rint(off)).astype(int).tolist()
        for name, d in (("terrain.json", doc), ("terrain-fine.json", fine)):
            (Path(data) / "layers" / name).write_text(json.dumps(d, separators=(",", ":")))
