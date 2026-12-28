"""Measure the Rotunda for charlottesville/walk/src/landmarks.mjs: python3 build/rotunda_scan.py <raw> [packets]

Reads two public sources and prints the sizes that landmarks.mjs holds. It writes nothing into data/.
- University of Virginia Library, "The University of Virginia Rotunda 3D Data", CC0, https://doi.org/10.18130/V3/C1HNCH.
  The merged scan is one 45 GB file, stored as separate packets of about 3,300 points in rough spatial order. An
  even sample, 7,200 packets by default (about 750 MB, 8 minutes), is enough. It is kept in <raw>/rotunda.npy.
- USGS lidar, 2015, public domain, from the open copy on Amazon S3. It shows the dome and roofs from above.
Needs numpy, scipy, laspy, lazrs and pyproj. Sizes are in metres: along runs north, across runs west, up is from the porch floor.
Windows, doors and steps were read by eye from pictures of the same points, with more packets from the outside walls.
"""
import io, json, struct, sys, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import numpy as np
from scipy.optimize import least_squares, minimize

SCAN, SIZE = "https://dataverse.lib.virginia.edu/api/access/datafile/102102", 44735914560
LIDAR = "https://usgs-lidar-public.s3.amazonaws.com/VA_ChesapeakeBaySouth_2015/"
FLOOR = 129.82  # the porch floor in the scan's own heights; 178.90 m above sea level in the lidar


def get(url, span=None):
    head = {"User-Agent": "open-city-walk-build/1.0", **({"Range": f"bytes={span[0]}-{span[1]}"} if span else {})}
    for k in range(3):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers=head), timeout=60).read()
        except OSError as e:
            err = e
    raise err


def packet(at):
    """The first whole packet after a page: E57 keeps a 4-byte checksum at the end of every 1,024-byte page."""
    start = int(SIZE / 1024 * at) * 1024
    raw = get(SCAN, (start, start + 1024 * 104 - 1))
    d = b"".join(raw[i:i + 1020] for i in range(0, len(raw), 1024))
    for o in range(0, len(d) - 18, 4):
        if d[o] != 1 or d[o + 4:o + 6] != b"\x06\x00":
            continue
        n, long = struct.unpack("<6H", d[o + 6:o + 18]), struct.unpack("<H", d[o + 2:o + 4])[0] + 1
        if n[0] and n[0] == n[1] == n[2] == 4 * n[3] and n[3] == n[4] == n[5] and abs(long - 18 - sum(n)) < 4 and o + long <= len(d):
            return np.frombuffer(d[o + 18:o + 18 + 12 * n[3]], "<f4").reshape(3, n[3]).T


def scan(raw, count):
    path = raw / "rotunda.npy"
    if not path.exists():
        with ThreadPoolExecutor(8) as pool:
            np.save(path, np.concatenate([p for p in pool.map(packet, (np.arange(count) + 0.5) / count) if p is not None]))
    return np.load(path)[:, :3]


def patches(a, size=0.25):
    """Flat pieces of surface: middle and direction."""
    q = np.floor(a / size).astype(np.int64)
    key = (q[:, 0] + 4000) * 10**10 + (q[:, 1] + 4000) * 10**5 + q[:, 2]
    order = np.argsort(key, kind="stable")
    a, key, out = a[order], key[order], []
    cut = np.flatnonzero(np.r_[True, key[1:] != key[:-1], True])
    for s, e in zip(cut[:-1], cut[1:]):
        if e - s >= 40:
            p = a[s:e].astype(float)
            w, v = np.linalg.eigh(np.cov((p - p.mean(0)).T))
            if w[0] < 0.015**2:
                out.append([*p.mean(0), *v[:, 0]])
    return np.array(out)


def lidar():
    import laspy, pyproj
    b = json.loads(get(LIDAR + "ept.json"))["bounds"]
    turn = pyproj.Transformer.from_crs(4326, 3857, always_xy=True).transform
    (x0, y0), (x1, y1) = turn(-78.50385, 38.0353), turn(-78.5029, 38.03598)
    todo, nodes, out = ["0-0-0-0"], [], []
    while todo:
        for k, n in json.loads(get(f"{LIDAR}ept-hierarchy/{todo.pop()}.json")).items():
            d, x, y, _ = map(int, k.split("-"))
            s = (b[3] - b[0]) / 2**d
            if b[0] + x * s < x1 and b[0] + (x + 1) * s > x0 and b[1] + y * s < y1 and b[1] + (y + 1) * s > y0:
                todo.append(k) if n == -1 else nodes.append(k)
    for k in nodes:
        p = laspy.read(io.BytesIO(get(f"{LIDAR}ept-data/{k}.laz")))
        x, y, z = map(np.asarray, (p.x, p.y, p.z))
        m = (x > x0) & (x < x1) & (y > y0) & (y < y1) & (np.asarray(p.classification) == 1)
        out.append(np.c_[x[m], y[m], z[m]])
    a = np.concatenate(out)
    x, y = pyproj.Transformer.from_crs(3857, 2284, always_xy=True).transform(a[:, 0], a[:, 1])
    return np.c_[x - 11486000, y - 3901000, a[:, 2]]  # feet on the walk's grid, and metres up


def common(v, lo, hi, step=0.05, k=8):
    h, e = np.histogram(v, np.arange(lo, hi, step))
    return [round(float(e[i] + step / 2), 2) for i in sorted(np.argsort(h)[::-1][:k]) if h[i] > 1]


if __name__ == "__main__":
    raw = Path(sys.argv[1])
    raw.mkdir(exist_ok=True)
    p = patches(scan(raw, int(sys.argv[2]) if len(sys.argv) > 2 else 7200))
    c, n, up = p[:, :2], p[:, 3:], p[:, 2] - FLOOR
    wall, level = abs(n[:, 2]) < 0.15, abs(n[:, 2]) > 0.985
    q, turn = np.array([18.7, -17.6, 11.8]), 43.2  # a first guess: middle, radius, direction in the scan's own frame
    for _ in range(6):
        d = c - q[:2]
        r = np.hypot(*d.T)
        m = wall & (abs((n[:, :2] * d).sum(1) / r) > 0.985) & (abs(r - 11.8) < 0.25) & (up > 0.5) & (up < 13.5)
        fit = least_squares(lambda v: np.hypot(c[m, 0] - v[0], c[m, 1] - v[1]) - v[2], q, loss="soft_l1", f_scale=0.02)
        q = fit.x
    print("drum radius", q[2].round(3), "typical miss", np.median(abs(fit.fun)).round(3), "from", m.sum(), "patches")
    far = wall & (r > 13) & (r < 30) & (up > -0.8)
    a = np.degrees(np.arctan2(n[far, 1], n[far, 0])) % 90
    turn = np.radians(np.median(a[abs(a - turn) < 1.5]))
    along, across = d @ [np.cos(turn), np.sin(turn)], d @ [-np.sin(turn), np.cos(turn)]
    for name, s in (("south", -1), ("north", 1)):
        m = (s * along > 11.9) & (s * along < 22) & (abs(across) < 9)
        print(name, "porch levels", common(up[m & level], -5, 15), "faces", common(s * along[m & wall], 11.9, 22))

    a = lidar()
    x, y, z = a[:, 0] / 3.280833, a[:, 1] / 3.280833, a[:, 2] - 178.9
    def spread(v):
        r = np.hypot(x - v[0], y - v[1])
        m = (r > 3) & (r < 6.8) & (z > 14)
        return abs(z[m] - np.polyval(np.polyfit(r[m]**2, z[m], 2), r[m]**2)).mean()
    first = np.array([-4058, -345]) / 3.280833
    v = minimize(spread, first, method="Nelder-Mead", options=dict(initial_simplex=first + [[0, 0], [0.5, 0], [0, 0.5]])).x
    r = np.hypot(x - v[0], y - v[1])
    print("middle on the walk's grid, feet", (v * 3.280833).round(1))
    print("dome, distance from the middle: height", {round(k + 0.1, 1): round(float(np.median(z[m])), 2) for k in np.arange(0, 12.4, 0.4) if (m := (r >= k) & (r < k + 0.2) & (z > 11)).any()})
