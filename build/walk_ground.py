"""The ground that the walk draws, for the scripts that build bridges: Ground(<data folder>)(x, y) gives heights in feet, and save(<data folder>) writes changed posts back."""
import json
from pathlib import Path
import numpy as np


# On the same triangles as geo.mjs.
class Ground:
    def __init__(self, data):
        doc, fine = (json.loads((Path(data) / "layers" / f).read_text()) for f in ("terrain.json", "terrain-fine.json"))
        g, z = doc["grid"], np.array(doc["values"], float)
        z = (z.cumsum(1) if doc.get("differences") else z) / 10
        v = np.zeros((z.shape[0] * 2 - 1, z.shape[1] * 2 - 1))
        v[::2, ::2] = z
        v[::2, 1::2] = (z[:, :-1] + z[:, 1:]) / 2
        v[1::2, ::2] = (z[:-1] + z[1:]) / 2
        v[1::2, 1::2] = (z[1:, :-1] + z[:-1, 1:]) / 2
        for k, row in enumerate(fine["values"]):
            r = fine["row"] + k
            skip = 1 if r & 1 else 2
            at = fine["col"] + skip - 1 + np.arange(len(row)) * skip
            v[r, at] += np.array(row) / 10
        self.v, self.step, self.west, self.north, self.docs = v, fine["step"], g["west"], g["north"], (doc, fine)

    def __call__(self, x, y):
        x, y = np.asarray(x, float), np.asarray(y, float)
        fc, fs = (x - self.west) / self.step, (y - self.north) / self.step
        c, s = np.floor(fc).astype(int), np.floor(fs).astype(int)
        u, w, r = fc - c, fs - s, -s
        at = lambda c, r: self.v[np.clip(r, 0, self.v.shape[0] - 1), np.clip(c, 0, self.v.shape[1] - 1)]  # noqa: E731
        a, b, d, e = at(c, r), at(c + 1, r), at(c, r - 1), at(c + 1, r - 1)
        return np.where(u >= w, a + u * (b - a) + w * (e - b), a + w * (d - a) + u * (e - d))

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
        base = np.zeros_like(self.v)
        base[::2, ::2] = z
        base[::2, 1::2] = (z[:, :-1] + z[:, 1:]) / 2
        base[1::2, ::2] = (z[:-1] + z[1:]) / 2
        base[1::2, 1::2] = (z[1:, :-1] + z[:-1, 1:]) / 2
        for k, row in enumerate(fine["values"]):
            r = fine["row"] + k
            skip = 1 if r & 1 else 2
            at = fine["col"] + skip - 1 + np.arange(len(row)) * skip
            off = self.v[r, at] * 10 - base[r, at]
            fine["values"][k] = np.where(np.abs(off - row) < 0.51, row, np.rint(off)).astype(int).tolist()
        for name, d in (("terrain.json", doc), ("terrain-fine.json", fine)):
            (Path(data) / "layers" / name).write_text(json.dumps(d, separators=(",", ":")))
