"""How steep each part of a house with wings is, after roof_look.py: python3 build/wing_roofs.py <raw> <data>

roof_look.py measures a roof with one ridge. A house with wings has several, and the walk guesses where they run
(charlottesville/walk/src/wings.mjs). This lays the laser points on that guess and finds the eave and the height of each
ridge that fit them best. Where the fit is as close as roof_look.py asks for, the guess is right and becomes a measured
roof. The others stay a guess. The rows go into data/walk/roofs.json as "wings". roof_look.py writes that file anew, so
run this after it. It needs node, for the parts.
"""
import json, subprocess, sys
from pathlib import Path
import numpy as np

sys.path.insert(0, str(Path(__file__).parent))
import roof_levels as roofs  # noqa: E402  (reads <raw> <data> from the command line)
from roof_look import CLOSE, ERROR, NEWER_2015, SHARE  # noqa: E402
from rules import in_city  # noqa: E402

RAW, DATA = Path(sys.argv[1]), Path(sys.argv[2])
POINTS, MAIN, OWN = 40, 25, 8        # laser points on the house, on its main part, and on a wing whose height is kept
PITCH = 0.12, 1.6                    # rise over half the width: flatter or steeper is not a house's roof


def ridges(house, points):
    """(share of points close to the fitted roof, typical error, rise of each part or None, rise of the main ridge)"""
    cx, cy, ax, ay = house["box"]
    parts = house["parts"]
    lo, hi = np.min([s["wall"]["lo"] for s in parts], 0), np.max([s["wall"]["hi"] for s in parts], 0)
    r = np.abs([lo, hi]).max() * 1.5
    p, c = points.near((cx - r, cy - r, cx + r, cy + r))
    ground = p[c[:, 0] == 2, 2]
    if len(ground) < 3:
        return None
    d = p[:, :2] - (cx, cy)
    q = np.column_stack([d @ (ax, ay), d @ (-ay, ax)])
    inside = np.zeros(len(q), bool)
    for s in parts:
        inside |= ((q > np.array(s["wall"]["lo"]) + 0.8) & (q < np.array(s["wall"]["hi"]) - 0.8)).all(1)
    keep = inside & (c[:, 1] == c[:, 2]) & ~np.isin(c[:, 0], (2, 7, 18)) & (p[:, 2] > np.median(ground) + 6)
    q, z = q[keep], p[keep, 2]
    if len(q) < POINTS:
        return None
    # How far up the slope of each part a point lies: 0 at the eave, 1 at the ridge, nothing past its ends.
    up = np.full((len(q), len(parts)), np.nan)
    for k, s in enumerate(parts):
        a = s["axis"]
        t = 1 - np.abs(q[:, 1 - a] - (s["lo"][1 - a] + s["hi"][1 - a]) / 2) / s["half"]
        on = (q[:, a] > s["lo"][a] - 0.5) & (q[:, a] < s["hi"][a] + 0.5) & (t >= 0)
        up[on, k] = t[on]
    n, each = len(parts), np.arange(len(z))
    eave = np.percentile(z, 8)
    rise = np.array([s["tall"] for s in parts]) * (np.percentile(z, 97) - eave)
    for _ in range(12):                  # the highest part is the one that is seen, and far points count for less
        v = np.where(np.isnan(up), -1e9, up * rise)
        top = v.argmax(1)
        M = np.zeros((len(z), n + 1))
        M[:, 0], M[each, top + 1] = 1, np.nan_to_num(up[each, top])
        w = (v[each, top] > -1e8) / np.maximum(np.abs(z - eave - M[:, 1:] @ rise), 0.3)
        hold = 0.1 * np.eye(n + 1)[1:]   # a part with no points keeps what it had
        x = np.linalg.lstsq(np.vstack([M * w[:, None], hold]), np.append(z * w, 0.1 * rise), rcond=None)[0]
        eave, rise = x[0], np.maximum(x[1:], 0)
    v = np.where(np.isnan(up), -1e9, up * rise)
    top, off = v.argmax(1), np.abs(z - eave - v.max(1))
    seen = np.bincount(top, minlength=n)
    if seen[0] < MAIN:
        return None
    return (off < CLOSE).mean(), np.median(off), [h if m >= OWN else None for h, m in zip(rise, seen)], rise[0]


def main():
    houses = json.loads(subprocess.run(["node", str(Path(__file__).with_name("wing_parts.mjs")), str(DATA)], capture_output=True, check=True).stdout)
    city = in_city(json.load(open(DATA / "walk/manifest.json"))["city_rows"])
    load = lambda f: (lambda d: roofs.Points(d["p"], d["c"]))(np.load(f))  # noqa: E731
    old = {True: load(RAW / "lidar2015.npz"), False: load(RAW / "county/lidar2015.npz")}
    squares = [np.load(f) for f in sorted((RAW / "county24").glob("*.npz"))]
    new = roofs.Points(np.concatenate([d["p"] for d in squares]), np.concatenate([d["c"] for d in squares])) if squares else None
    out = []
    for h in houses:
        x, y = h["box"][:2]
        inside = city(h["row"])
        late = new is not None and not inside and len(new.near((x - 20, y - 20, x + 20, y + 20))[0]) > 200
        if not late and h["year"] >= NEWER_2015:
            continue
        found = ridges(h, new if late else old[inside])
        if not found:
            continue
        share, error, rise, main_rise = found
        pitch = main_rise / h["parts"][0]["half"]
        if share < SHARE or error > ERROR or not PITCH[0] <= pitch <= PITCH[1]:
            continue
        # No wing is drawn over the main ridge, so a house whose wing is the higher one stays a guess.
        if any(r and r > main_rise * 1.02 for r in rise):
            continue
        out.append([h["row"], 2 if late else 1, round(pitch * 100), *(-1 if r is None else min(100, round(100 * r / main_rise)) for r in rise[1:])])
    f = DATA / "walk/roofs.json"
    doc = json.load(open(f))
    doc["wings"] = out
    doc["wing_fields"] = ["row", "from: 1 2015 lidar, 2 2024 lidar", "main ridge: rise per 100 across", "then each wing's rise per 100 of the main ridge's, -1 where not seen"]
    json.dump(doc, open(f, "w"), separators=(",", ":"))
    print(len(out), "of", len(houses), "houses with wings have ridges that the laser confirms,", sum(r[1] == 2 for r in out), "of them in the survey of 2024")


if __name__ == "__main__":
    main()
