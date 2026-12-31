"""Measure the landmarks of charlottesville/walk/src/scanned.mjs: python3 build/landmark_scans.py <raw>

Prints where each scan lands on the walk, the sizes scanned.mjs holds and its POSTS table. It writes nothing
into data/. Pictures of each scan, from which windows, doors and the plan of the walls were read by eye, go to
<raw>/scans/ beside the samples.
- University of Virginia Library laser scans by Will Rourk and others, all CC0: McIntire Amphitheatre
  (https://doi.org/10.18130/V3/K0BUXJ, 2019), The Haven (https://doi.org/10.18130/V3/RU30B5, 2024) and Woolen
  Mills Chapel (https://doi.org/10.18130/V3/5YHLJK, 2025). Each is one file of 6 to 14 GB, stored as packets
  of a few thousand points in rough spatial order. An even sample (about 750 MB each, some minutes) is enough.
- USGS lidar already in <raw>: lidar2015.npz, and the 2024 downtown tile in laz24/ for The Haven.
Hotel A is not here: its dataset holds only a FARO SCENE project, with no open point cloud, in a 9 GB file.
Needs numpy, scipy, pillow, laspy, lazrs and pyproj. Scan sizes are in metres, walk places in feet.
"""
import json, struct, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import numpy as np
from scipy.optimize import least_squares, linprog, minimize
from scipy.spatial import cKDTree

ROOT = Path(__file__).resolve().parents[1]
FT, CELL = 3937 / 1200, 0.4
FILES = {"amph": (102424, 5837609984, 5000), "haven": (102679, 8656760832, 6000), "wm": (121102, 13990927360, 6000)}


def get(fid, a, b):
    head = {"User-Agent": "open-city-walk-build/1.0", "Range": f"bytes={a}-{b}"}
    url = f"https://dataverse.lib.virginia.edu/api/access/datafile/{fid}"
    for _ in range(3):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers=head), timeout=60).read()
        except OSError as e:
            err = e
            if getattr(e, "code", 0) in (403, 429):  # refused: stop, don't insist
                raise
            time.sleep(3)
    raise err


def sample(raw, name):
    """Points and colours from evenly spread packets. E57 keeps a 4-byte checksum after every 1,020 bytes."""
    path = raw / "scans" / f"{name}.npy"
    if not path.exists():
        fid, size, count = FILES[name]

        def packet(at):
            start = int(size / 1024 * at) * 1024
            d = get(fid, start, start + 1024 * 128 - 1)
            d = b"".join(d[i:i + 1020] for i in range(0, len(d), 1024))
            for o in range(0, len(d) - 24, 4):
                if d[o] != 1 or d[o + 4:o + 6] not in (b"\x06\x00", b"\x09\x00"):  # without and with normals
                    continue
                c = d[o + 4]
                n, long = struct.unpack(f"<{c}H", d[o + 6:o + 6 + 2 * c]), struct.unpack("<H", d[o + 2:o + 4])[0] + 1
                k, head = n[-1], 6 + 2 * c
                if k and all(v == 4 * k for v in n[:-3]) and all(v == k for v in n[-3:]) and abs(long - head - sum(n)) < 4 and o + long <= len(d):
                    q = o + head + sum(n[:-3])
                    a = np.empty(k, dtype=[("p", "<f4", 3), ("c", "u1", 3)])
                    a["p"] = np.frombuffer(d[o + head:o + head + 12 * k], "<f4").reshape(3, k).T
                    a["c"] = np.frombuffer(d[q:q + 3 * k], "u1").reshape(3, k).T
                    return a

        path.parent.mkdir(exist_ok=True)
        with ThreadPoolExecutor(6) as pool:
            np.save(path, np.concatenate([p for p in pool.map(packet, (np.arange(count) + 0.5) / count) if p is not None]))
    a = np.load(path)
    return a["p"].astype("f8"), a["c"]


def lidar2015(raw, x, y, r):
    d = np.load(raw / "lidar2015.npz")
    p, c = d["p"], d["c"]
    m = (abs(p[:, 0] - x) < r) & (abs(p[:, 1] - y) < r)
    return p[m].astype(float), c[m]


def lidar2024(raw, x, y, r):
    import laspy, pyproj
    a = laspy.read(raw / "laz24/USGS_LPC_VA_Central_D24_17SQC210120.laz")
    e, n = pyproj.Transformer.from_crs(32617, 2284, always_xy=True).transform(np.asarray(a.x), np.asarray(a.y))
    e, n = e - 11486000, n - 3901000
    m = (abs(e - x) < r) & (abs(n - y) < r)
    c = np.c_[np.asarray(a.classification)[m], np.asarray(a.return_number)[m], np.asarray(a.number_of_returns)[m]]
    return np.c_[e[m], n[m], np.asarray(a.z)[m] * FT], c


def register(P, L, anchor, at, turns, span, step, tol, low):
    """The turn, and where the scan's point `anchor` lands on the walk, by laying lidar points L on a height
    map of the scan: its lowest points for ground, its highest for roofs."""
    k = np.floor(P[:, :2] / CELL).astype(int)
    k0 = k.min(0)
    k -= k0
    h = np.full(k.max(0) + 1, np.inf if low else -np.inf)
    (np.minimum if low else np.maximum).at(h, (k[:, 0], k[:, 1]), P[:, 2])
    h[~np.isfinite(h)] = np.nan

    def miss(v):
        th, tx, ty = v
        c, s = np.cos(th), np.sin(th)
        d = (L[:, :2] - (tx, ty)) / FT
        q = np.floor((np.c_[c * d[:, 0] + s * d[:, 1], -s * d[:, 0] + c * d[:, 1]] + anchor) / CELL).astype(int) - k0
        ok = (q >= 0).all(1) & (q[:, 0] < h.shape[0]) & (q[:, 1] < h.shape[1])
        out = L[ok, 2] - h[q[ok, 0], q[ok, 1]] * FT
        return out[np.isfinite(out)]

    def score(v, tol):
        d = miss(v)
        if len(d) < 50:
            return 0, 0
        hist, e = np.histogram(d, bins=np.arange(-600, 900, tol / 2))
        tz = e[np.argmax(hist[:-1] + hist[1:]) + 1]
        tz = np.median(d[abs(d - tz) < tol])
        return np.maximum(0, 1 - ((d - tz) / tol) ** 2).sum(), tz

    tries = sorted(((score((th, tx, ty), tol * 2)[0], th, tx, ty) for th in turns
                    for tx in np.arange(at[0] - span, at[0] + span + 1, step)
                    for ty in np.arange(at[1] - span, at[1] + span + 1, step)), reverse=True)
    best = None
    for b in tries[:8]:
        x0 = np.array(b[1:])
        r = minimize(lambda v: -score(v, tol)[0], x0, method="Nelder-Mead", options=dict(
            initial_simplex=[x0, x0 + [0.02, 0, 0], x0 + [0, 1.5, 0], x0 + [0, 0, 1.5]], xatol=0.001, maxiter=600))
        best = r if best is None or r.fun < best.fun else best
    return best.x, float(score(best.x, tol)[1])


def refine(P, L, v, tz, anchor):
    """Turn, shift and height once more, on the distance from each lidar point to the nearest scan point."""
    q = np.floor(P / 0.08).astype(np.int64)
    tree = cKDTree(P[np.unique((q[:, 0] * 200003 + q[:, 1]) * 200003 + q[:, 2], return_index=True)[1]])
    w = np.r_[v, tz]
    for cap, f in ((1.5, 0.15), (0.8, 0.15), (0.8, 0.08)):
        def res(w):
            th, tx, ty, z0 = w
            c, s = np.cos(th), np.sin(th)
            d = (L[:, :2] - (tx, ty)) / FT
            Q = np.c_[c * d[:, 0] + s * d[:, 1] + anchor[0], -s * d[:, 0] + c * d[:, 1] + anchor[1], (L[:, 2] - z0) / FT]
            return np.minimum(tree.query(Q, distance_upper_bound=cap, workers=-1)[0], cap)
        w = least_squares(res, w, loss="cauchy", f_scale=f, x_scale=[0.02, 2, 2, 1]).x
    r = res(w)
    print(f"  turn {np.degrees(w[0]):.2f} degrees, at {w[1:3].round(1)}, scan zero {w[3]:.2f} ft; "
          f"{(r < 0.3).sum()} of {len(L)} lidar points within 0.3 m, typical miss {np.median(r[r < 0.3]):.3f} m")
    return w


def outline(struct):
    """The building's outline in the walk's own data, in feet."""
    for path in sorted((ROOT / "data/walk/tiles").glob("*.json")):
        for tile in json.loads(path.read_text()).values():
            for b in tile["b"]:
                if b[1] == struct:
                    return np.array(b[5][0][0], float).reshape(-1, 2) / 10
    sys.exit(f"no building {struct} in data/walk/tiles")


def inside(p, ring):
    out = np.zeros(len(p), bool)
    for (xi, yi), (xj, yj) in zip(ring, np.roll(ring, 1, axis=0)):
        with np.errstate(divide="ignore", invalid="ignore"):
            out ^= ((yi > p[:, 1]) != (yj > p[:, 1])) & (p[:, 0] < (xj - xi) * (p[:, 1] - yi) / (yj - yi) + xi)
    return out


def picture(path, P, C, right, up, toward, box, px=40):
    """A straight view with no perspective, a line and a number every metre."""
    from PIL import Image, ImageDraw
    r, u, d = P @ right, P @ up, P @ toward
    m = (r >= box[0]) & (r < box[1]) & (u >= box[2]) & (u < box[3])
    o = np.argsort(d[m])
    r, u, C = r[m][o], u[m][o], C[m][o]
    W, H = int((box[1] - box[0]) * px), int((box[3] - box[2]) * px)
    im = np.full((H, W, 3), 40, np.uint8)
    i, j = ((r - box[0]) * px).astype(int), ((box[3] - u) * px).astype(int)
    for dx in (0, 1):
        for dy in (0, 1):
            im[np.clip(j + dy, 0, H - 1), np.clip(i + dx, 0, W - 1)] = C
    img = Image.fromarray(im)
    D = ImageDraw.Draw(img)
    for v in range(int(np.ceil(box[0])), int(box[1]) + 1):
        D.text(((v - box[0]) * px - 4, 2), str(v), fill=(255, 255, 0))
    for v in range(int(np.ceil(box[2])), int(box[3]) + 1):
        D.text((2, (box[3] - v) * px - 6), str(v), fill=(255, 255, 0))
    img.save(path)


def house(raw, name, title, struct, lidar, anchor, at, turns, front, boxes):
    """A building: place it by its roofs, then look at it in its own frame (a runs away from the front)."""
    print(title)
    P, C = sample(raw, name)
    ring = outline(struct)
    mid = ring.mean(0)
    p, c = lidar(raw, *mid, 90)
    near = (c[:, 0] == 2) | (c[:, 2] == 1)  # ground, and single returns
    L = p[near][::max(1, near.sum() // 5000)]
    v, tz = register(P, L, anchor, at, turns, 32 if name == "wm" else 70, 5, 1.2, False)
    roof = p[inside(p, mid + (ring - mid) * 1.04) & (c[:, 2] == 1) & (c[:, 0] != 2)]
    w = refine(P, roof[::max(1, len(roof) // 4000)], v, tz, anchor)
    t = np.radians(front) - w[0]
    A, B, Z = np.array([np.cos(t), np.sin(t), 0]), np.array([np.sin(t), -np.cos(t), 0]), np.array([0.0, 0, 1])
    Q = P - [*anchor, 0]
    m = (abs(Q[:, 0]) < 28) & (abs(Q[:, 1]) < 28)
    q, C = np.c_[Q[m] @ A, Q[m] @ B, Q[m] @ Z], C[m]
    a, b, z = q.T
    for what, (a0, a1, b0, b1) in boxes.items():
        s = (a > a0) & (a < a1) & (b > b0) & (b < b1)
        print(f"  {what}: from {np.percentile(z[s], 2):.2f} to {z[s].max():.2f} m above scan zero")
    X, Y = np.array([1.0, 0, 0]), np.array([0, 1.0, 0])
    box = (-24, 24, -14, 18)
    picture(raw / "scans" / f"{name}-front.png", np.c_[b, z, -a], C, X, Y, Z, box)
    picture(raw / "scans" / f"{name}-back.png", np.c_[-b, z, a], C, X, Y, Z, box)
    picture(raw / "scans" / f"{name}-left.png", np.c_[-a, z, -b], C, X, Y, Z, box)
    picture(raw / "scans" / f"{name}-right.png", np.c_[a, z, b], C, X, Y, Z, box)
    picture(raw / "scans" / f"{name}-plan.png", np.c_[b, a, z], C, X, Y, Z, (-24, 24, -24, 24))


def terrain():
    """The posts of the walk's ground, as viewer/geo.mjs builds them."""
    read = lambda n: json.loads((ROOT / "data/layers" / n).read_text())
    j, fine = read("terrain.json"), read("terrain-fine.json")
    g = j["grid"]
    z = np.array([np.cumsum(r) if j.get("differences") else r for r in j["values"]], float) / 10
    R, C = z.shape[0] * 2 - 1, z.shape[1] * 2 - 1
    v = np.empty((R, C))
    v[::2, ::2], v[::2, 1::2] = z, (z[:, :-1] + z[:, 1:]) / 2
    v[1::2, ::2], v[1::2, 1::2] = (z[1:] + z[:-1]) / 2, (z[1:, :-1] + z[:-1, 1:]) / 2
    for k, row in enumerate(fine["values"]):
        r = fine["row"] + k
        skip = 1 if r & 1 else 2
        for n, off in enumerate(row):
            v[r, fine["col"] + skip - 1 + n * skip] += off / 10
    return v, g["west"], g["north"], fine["step"]


def amphitheatre(raw):
    print("McIntire Amphitheatre")
    P, C = sample(raw, "amph")
    x, y, z = P.T
    p, c = lidar2015(raw, -4765, -1120, 200)
    ground = p[(c[:, 0] == 2) & (np.hypot(p[:, 0] + 4765, p[:, 1] + 1120) < 170)]
    anchor = np.array([-12.0, -4.0])
    v, tz = register(P, ground, anchor, (-4765, -1130), np.radians(np.arange(-55, -34, 1.5)), 90, 4, 0.8, True)
    print(f"  turn {np.degrees(v[0]):.2f} degrees, at {v[1:].round(1)}, scan zero {tz:.2f} ft")
    # The risers are circles about one middle. Fit that middle and their radii together.
    levels = [123.0, 123.62, 123.98, 124.36, 124.73, 125.1, 125.48, 125.86, 126.28]
    fit = np.array([-20.5, 1.0, *(31.45 - 2.7 + 0.76 * k for k in range(8))])
    for _ in range(8):
        r = np.hypot(x - fit[0], y - fit[1])
        S, K = [], []
        for k, (lo, hi) in enumerate(zip(levels[:-1], levels[1:])):
            i = np.flatnonzero((z > lo + 0.07) & (z < hi - 0.07) & (abs(r - fit[2 + k]) < 0.35) & (y > 0.42 * x - 4) & (x < 14))
            i = i[::max(1, len(i) // 8000)]
            S.append(P[i, :2])
            K += [k] * len(i)
        S, K = np.concatenate(S), np.array(K)
        out = least_squares(lambda v: np.hypot(S[:, 0] - v[0], S[:, 1] - v[1]) - v[2:][K], fit, loss="soft_l1", f_scale=0.04)
        fit = out.x
    c, s = np.cos(v[0]), np.sin(v[0])
    d = fit[:2] - anchor
    at = v[1:] + FT * np.array([c * d[0] - s * d[1], s * d[0] + c * d[1]])
    print(f"  middle of the curves {at.round(1)}; riser radii", fit[2:].round(2), f"typical miss {np.median(abs(out.fun)):.3f} m")
    r = np.hypot(x - fit[0], y - fit[1])
    phi = (np.degrees(np.arctan2(y - fit[1], x - fit[0])) - 112 + 180) % 360 - 180  # from the middle of the seats
    for k in range(8):
        m = (r > fit[2 + k] + 0.2) & (r < fit[2 + k] + 0.6) & (abs(phi) < 60) & (z > levels[k]) & (z < levels[k] + 1)
        h, e = np.histogram(z[m], bins=np.arange(122.9, 128, 0.02))
        print(f"  step {k + 1}: top {e[np.argmax(h)] + 0.01:.2f} m")


# Where the ground is lowered under the seats. These are the numbers scanned.mjs holds for them.
AT, FRONT, ZERO, LAWN = np.array([-4747.6, -1099.9]), 64.52, 133.97, 123.0
RADII = [27.97, 28.75, 29.46, 30.24, 31.02, 31.76, 32.53, 33.02, 33.45]
TOPS = [123.62, 123.98, 124.36, 124.73, 125.1, 125.48, 125.86, 126.8]


def posts():
    """Lower the fewest ground posts, by the least, so that the drawn ground stays below every step."""
    v, west, north, step = terrain()
    level = lambda r: ZERO + FT * ([LAWN] + [t for t, a in zip(TOPS, RADII) if r >= a])[-1]
    pts, lim, rows = [], [], []
    for r in np.arange(20, 33.4, 0.25):
        for off in np.arange(-98, 98.1, 1.0):
            a = np.radians(FRONT + off)
            pts.append(AT + FT * r * np.array([np.cos(a), np.sin(a)]))
            lim.append(level(r - 0.76) - 0.1)
    for x, y in pts:
        fc, fs = (x - west) / step, (north - y) / step
        c, r = int(np.floor(fc)), int(np.floor(fs))
        u, w = fc - c, 1 - (fs - r)  # east of and north of the cell's south-west post
        sw, se, nw, ne = (c, r + 1), (c + 1, r + 1), (c, r), (c + 1, r)
        rows.append({sw: 1 - u, se: u - w, ne: w} if u >= w else {sw: 1 - w, nw: w - u, ne: u})
    keys = list(dict.fromkeys(k for row in rows for k in row))
    idx = {k: i for i, k in enumerate(keys)}
    h0 = np.array([v[r, c] for c, r in keys])
    pos = np.array([[west + c * step, north - r * step] for c, r in keys])
    A = np.zeros((len(rows), len(keys)))
    for i, row in enumerate(rows):
        for k, f in row.items():
            A[i, idx[k]] = f
    orig = A @ h0
    # Under the steps any drop is hidden. On the lawn a drop shows, so it costs and has a floor.
    lawn = [i for i, p in enumerate(pts) if np.hypot(*(p - AT)) / FT < 27.9]
    n, m = len(keys), len(lawn)
    B = np.zeros((len(rows) + m, n + m))
    B[:len(rows), :n] = -A
    B[len(rows):, :n] = A[lawn]
    B[len(rows):, n:] = -np.eye(m)
    floor = orig[lawn] - (np.minimum(orig[lawn], ZERO + FT * LAWN) - 0.6)
    cost = np.where(np.hypot(*(pos - AT).T) / FT > 33.45, 3.0, 1.0)
    fit = linprog(np.r_[cost * 0.3, np.full(m, 0.05)], A_ub=B, b_ub=np.r_[np.array(lim) - orig, floor], bounds=[(0, None)] * (n + m), method="highs")
    drop = fit.x[:n]
    table = [[round(float(x)), round(float(y)), float(np.floor((h - d) * 10) / 10)] for (x, y), h, d in zip(pos, h0, drop) if d > 0.05]
    print("POSTS", json.dumps(table))


if __name__ == "__main__":
    raw = Path(sys.argv[1])
    amphitheatre(raw)
    posts()
    house(raw, "haven", "The Haven", "City BIN 245671", lidar2024, np.array([-10.0, 8.0]), (2235, -1900),
          np.radians(np.arange(-12, 26, 3)), 68.5,
          {"nave ridge": (-12, 8, 2.5, 3.5), "east tower and spire": (10.6, 14.3, 5.75, 9.5), "west tower": (10.6, 14.3, -3.5, 0.3)})
    house(raw, "wm", "Woolen Mills Chapel", "City BIN 242249", lidar2015, np.array([4.0, -27.0]), (9474, -5355),
          np.radians(np.arange(0, 360, 4)), 41,
          {"right ridge": (2, 8, 4.5, 5.5), "left ridge": (3, 4.6, -7, -5), "tower and spire": (-2.6, -1.2, 0.8, 2.2), "ground at the front": (-7, -5, -6, 6)})
