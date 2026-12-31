"""The colour and shape of each roof, after county.py: python3 build/roof_look.py <raw> <data> [debug.json]

Writes data/walk/roofs.json, one row for each building with something known about its roof:
- Colour: the middle colour inside the outline on the City's 2018 air photo (CC BY 4.0, the pictures build/air_photo.py
  keeps), away from its edges, shade and trees (the City's land cover of 2025). In the county, and in the city for a
  building of 2018 or later or one mostly under trees then, on the photo of June 2025 (fetch_naip.py), whose infrared
  tells leaves from roofs. That photo is much paler, so its colours are brought to the City photo's by the roofs that
  both show. A roof mostly under trees on both is left out.
- Shape: flat, gable or hip, with the direction of the ridge and the slope, fitted to the USGS lidar of 2015 (2024 where
  roof_levels.py uses it). Only a close fit is kept. A building newer than the survey is left out.
- OpenStreetMap: roof:shape and roof:colour where its outline matches, and whether it is tagged as brick.
A building with none of these keeps the viewer's guess. Buildings that levels.json cuts into parts get no shape.
"""
import gzip, json, re, sys
from pathlib import Path
import numpy as np
import pyproj, rasterio, shapely
from PIL import Image
from scipy import ndimage
from shapely.geometry import Polygon

sys.path.insert(0, str(Path(__file__).parent))
import roof_levels as roofs  # noqa: E402  (reads <raw> <data> from the command line)
from rules import in_city  # noqa: E402

RAW, DATA = Path(sys.argv[1]), Path(sys.argv[2])
DEBUG = Path(sys.argv[3]) if len(sys.argv) > 3 else None
OX, OY = 11486000, 3901000
WORLD, RES, PX = 20037508.342787, 0.5971642832953534, 256  # as air_photo.py
FORMS = ["", "flat", "gable", "hip"]
NEWER_2015, NEWER_PHOTO = 2014, 2018  # a building of this year or later is not on the survey, or the photo
SHAPES = {"flat": "flat", "gabled": "gable", "hipped": "hip", "pyramidal": "hip"}  # other OpenStreetMap shapes are not drawn
NAMED = {"black": "3b3b3b", "grey": "808080", "gray": "808080", "white": "e6e6e6", "silver": "b8bcc0", "red": "96503f", "brown": "6f5443",
         "green": "5d7d66", "blue": "56687f", "tan": "b59f7d", "beige": "cbbd9f", "maroon": "6e3a37", "darkgray": "555555", "lightgrey": "b4b4b4"}
# Limits of a close fit: the share of the laser points within CLOSE ft of the fitted roof, and their typical error.
CLOSE, SHARE, ERROR = 0.8, 0.76, 0.42


def buildings():
    """row -> (shape in feet, whether the City drew it)"""
    out = {}
    for f in sorted((DATA / "walk/tiles").glob("*.json")):
        for t in json.load(open(f)).values():
            for b in t["b"]:
                g = shapely.unary_union([Polygon(np.reshape(r[0], (-1, 2)), [np.reshape(h, (-1, 2)) for h in r[1:]]).buffer(0) for r in b[5]])
                out[b[0]] = shapely.transform(g, lambda a: a / 10), b[1]
    return out


# ---------- shape ----------

def axes(poly):
    """Centre, long axis, half length and half width of the smallest rectangle around a polygon."""
    r = np.array(poly.minimum_rotated_rectangle.exterior.coords)[:4]
    a, b = r[1] - r[0], r[2] - r[1]
    la, lb = np.hypot(*a), np.hypot(*b)
    long, L, W = (a, la, lb) if la >= lb else (b, lb, la)
    return r.mean(0), long / np.hypot(*long), L / 2, W / 2


def fit(across, z, half, ends=None):
    """A roof z = a - s * d fitted to points: (a, s, share of roof points within CLOSE, their typical error, ridge offset).

    `across` is each point's distance across the ridge (None for a flat roof). For a hip, `ends` is each point's distance
    from the nearer end. Every slope, and every ridge up to `half`/8 off the middle (a porch moves the middle of the
    outline), is tried: chimneys, dormers and returns from walls and ground then cannot pull the fit. Points over 4 ft
    under the fitted roof are not roof.
    """
    if across is None:
        ds = [(0.0, None)]
    else:
        ds = [(o, np.abs(across - o) if ends is None else -np.minimum(half - np.abs(across - o), ends))
              for o in np.linspace(-half / 8, half / 8, 5)]
    slopes = [0.0] if ds[0][1] is None else np.arange(0.2, 1.53, 0.06)
    best = (0, 0.0, 0.0, 0.0, None)
    for o, d in ds:
        for s in slopes:
            r = np.sort(z if d is None else z + s * d)
            n = np.searchsorted(r, r + 1.0, side="right") - np.arange(len(r))
            i = int(n.argmax())
            if n[i] > best[0]:
                best = int(n[i]), float(r[i] + 0.5), float(s), float(o), d
    _, a, s, o, d = best
    for limit in (CLOSE, CLOSE):  # least squares on the points near it
        r = z - (a if d is None else a - s * d)
        near = np.abs(r) < limit
        if near.sum() < 4:
            return a, s, 0.0, 9.0, o
        if d is None or np.ptp(d[near]) < 2:
            a += float(np.mean(r[near]))
        else:
            m, a = np.polyfit(d[near], z[near], 1)
            s, a = -float(m), float(a)
    r = z - (a if d is None else a - s * d)
    near, roof_ = np.abs(r) < CLOSE, r > -4
    if roof_.mean() < 0.75:
        return a, s, 0.0, 9.0, o
    return a, s, float(near.sum() / roof_.sum()), float(np.sqrt(np.mean(r[near] ** 2))), o


def shape_of(poly, P):
    """What the laser says of the roof of one outline: dict(form, pitch, angle, share, error) or why not."""
    seen = roofs.roof(poly, P)
    if seen is None:
        return dict(why="no clear roof in the survey")
    g, p = seen
    inner = poly.buffer(-1.0)
    p = p[shapely.contains_xy(inner, p[:, 0], p[:, 1])]
    if len(p) < 16 or inner.area / len(p) > 45:
        return dict(why="too few laser points", points=len(p))
    part = max(roofs.polygons(poly), key=lambda q: q.area)
    mid, long, L, W = axes(part)
    q = p[:, :2] - mid
    u, v = q @ long, q @ np.array([-long[1], long[0]])
    z = p[:, 2].astype(float)
    fill = part.area / (4 * L * W)
    flat = fit(None, z, 0)
    found = dict(flat=flat, long=fit(v, z, W), short=fit(u, z, L), hip=fit(v, z, W, L - np.abs(u)))
    # a slope between 3 and 18 in 12, seen on both sides of the ridge, rising enough to draw
    ok = {}
    for k, (a, s, share, err, off) in found.items():
        if k == "flat" or not 0.23 <= s <= 1.5 or share < SHARE or err > ERROR:
            continue
        across, half = (v, W) if k != "short" else (u, L)
        if s * half < 2.5 or min((across > off + 1).mean(), (across < off - 1).mean()) < 0.22 or share < flat[2] + 0.2:
            continue
        if k == "hip" and fill < 0.86 or k == "short" and fill < 0.8:
            continue
        ok[k] = share - 0.3 * err
    out = dict(points=len(p), found={k: [round(float(x), 2) for x in f] for k, f in found.items()})
    if ok:
        k = max(ok, key=ok.get)
        if k == "hip" and "long" in ok and ok[k] - ok["long"] < 0.04:  # a hip is told from a gable only by its ends
            k = "long"
        a, s, share, err, off = found[k]
        along = long if k != "short" else np.array([-long[1], long[0]])
        return dict(out, form="hip" if k == "hip" else "gable", pitch=round(s, 2),
                    angle=int(round(np.degrees(np.arctan2(along[1], along[0])))) % 180, share=share, error=err)
    if flat[2] >= SHARE and flat[3] <= ERROR:
        return dict(out, form="flat", pitch=0, angle=0, share=flat[2], error=flat[3])
    return dict(out, why="no close fit")


# ---------- colour ----------

class Photo:
    def __init__(self):
        files = list((RAW / "photo2018").glob("*.jpg"))
        at = [tuple(map(int, f.stem.split("-"))) for f in files]
        self.r0, self.c0 = min(r for r, c in at), min(c for r, c in at)
        h, w = max(r for r, c in at) - self.r0 + 1, max(c for r, c in at) - self.c0 + 1
        self.im = np.zeros((h * PX, w * PX, 3), "u1")
        self.has = np.zeros((h, w), bool)
        for f, (r, c) in zip(files, at):
            r, c = r - self.r0, c - self.c0
            self.im[r * PX:(r + 1) * PX, c * PX:(c + 1) * PX] = np.asarray(Image.open(f).convert("RGB"))
            self.has[r, c] = True
        self.to = pyproj.Transformer.from_crs(2284, 3857, always_xy=True).transform
        ds = rasterio.open(RAW / "landcover2025.tif")
        self.tree, self.inv = ds.read(1) == 4, ~ds.transform
        self.cover = pyproj.Transformer.from_crs(2284, ds.crs, always_xy=True).transform
        self.back = pyproj.Transformer.from_crs(3857, 2284, always_xy=True).transform

    def pixels(self, poly):
        """The pixels of the photo whose middle is inside a polygon: rows, columns."""
        g = shapely.transform(poly, lambda a: np.column_stack(self.to(a[:, 0] + OX, a[:, 1] + OY)))
        x0, y0, x1, y1 = g.bounds
        cols = np.arange(int((x0 + WORLD) / RES), int((x1 + WORLD) / RES) + 1)
        rows = np.arange(int((WORLD - y1) / RES), int((WORLD - y0) / RES) + 1)
        C, R = np.meshgrid(cols, rows)
        X, Y = (C + 0.5) * RES - WORLD, WORLD - (R + 0.5) * RES
        inside = shapely.contains_xy(g, X, Y)
        return R[inside], C[inside], X[inside], Y[inside]

    def colour(self, poly, height):
        # The photo leans a tall building off its outline, so a taller one is read further from its edges.
        for margin in (min(max(2.5, 0.12 * height), 10), 2.0, 1.0):
            inner = poly.buffer(-margin)
            if inner.is_empty:
                continue
            R, C, X, Y = self.pixels(inner)
            if len(R) >= 24:
                break
        else:
            return None, "too small"
        r, c = R - self.r0 * PX, C - self.c0 * PX
        if not ((r >= 0) & (r < self.im.shape[0]) & (c >= 0) & (c < self.im.shape[1])).all() or not self.has[r // PX, c // PX].all():
            return None, "outside the photo"
        rgb = self.im[r, c].astype(float)
        ex, ey = self.back(X, Y)
        cx, cy = self.cover(ex, ey)
        ti, tj = self.inv * (np.asarray(cx), np.asarray(cy))
        tree = self.tree[np.clip(tj.astype(int), 0, self.tree.shape[0] - 1), np.clip(ti.astype(int), 0, self.tree.shape[1] - 1)]
        # Leaves that hung over in 2018 and are gone since: green and speckled. A green roof is smooth.
        box = self.im[r.min() - 1:r.max() + 2, c.min() - 1:c.max() + 2].astype(float)
        lum = box @ [0.3, 0.59, 0.11]
        rough = np.sqrt(np.maximum(ndimage.uniform_filter(lum ** 2, 3) - ndimage.uniform_filter(lum, 3) ** 2, 0))
        leaf = (2 * rgb[:, 1] - rgb[:, 0] - rgb[:, 2] > 14) & (rough[r - r.min() + 1, c - c.min() + 1] > 11)
        open_ = ~(tree | leaf)
        if open_.mean() < 0.5:
            return None, "under trees"
        rgb = rgb[open_]
        light = rgb @ [0.3, 0.59, 0.11]
        lit = light >= 0.55 * np.percentile(light, 70)
        if lit.mean() > 0.55:
            rgb = rgb[lit]
        return "".join(f"{int(v):02x}" for v in np.median(rgb, 0)), ""


class Naip:
    """The photo of June 2025, one square of walk tiles at a time (fetch_naip.py)."""
    LEAF = 0.12     # a pixel with more infrared than this, against its red, is a leaf or grass: 9 in 10 known roofs are under it

    def __init__(self, B, heights):
        self.of, by = {}, {}
        for row, (g, _) in B.items():
            by.setdefault((int(g.centroid.x // 4000), int(g.centroid.y // 4000)), []).append(row)
        for at, rows in by.items():
            path = RAW / "naip2025" / "{}_{}.tif".format(*at)
            if not path.exists():
                continue
            ds = rasterio.open(path)
            im, cell = ds.read().astype("f4"), ds.transform.a
            leaf = (im[3] - im[0]) / np.maximum(im[3] + im[0], 1) > self.LEAF
            for row in rows:
                self.of[row] = self.look(B[row][0], heights.get(row, 15), im, leaf, ds.transform.c - OX, ds.transform.f - OY, cell)

    @staticmethod
    def look(poly, height, im, leaf, west, north, cell):
        for margin in (min(max(3, 0.12 * height), 10), 2.0, 1.0):
            inner = poly.buffer(-margin)
            if inner.is_empty:
                continue
            x0, y0, x1, y1 = inner.bounds
            C, R = np.meshgrid(np.arange(int((x0 - west) // cell), int((x1 - west) // cell) + 1), np.arange(int((north - y1) // cell), int((north - y0) // cell) + 1))
            inside = shapely.contains_xy(inner, west + (C + 0.5) * cell, north - (R + 0.5) * cell)
            C, R = C[inside], R[inside]
            if len(C) >= 20:
                break
        else:
            return None, "too small"
        if R.min() < 0 or C.min() < 0 or R.max() >= im.shape[1] or C.max() >= im.shape[2] or not im[:3, R, C].any(0).all():
            return None, "outside the photo"
        open_ = ~leaf[R, C]
        if open_.mean() < 0.5:
            return None, "under trees"
        rgb = im[:3, R, C].T[open_]
        light = rgb @ [0.3, 0.59, 0.11]
        lit = light >= 0.55 * np.percentile(light, 70)
        return np.median(rgb[lit] if lit.mean() > 0.55 else rgb, 0), ""

    def match(self, known):
        """Set how a colour here reads on the City's photo, from the roofs with a colour there: the same share of roofs is darker."""
        rows = [r for r in known if self.of.get(r, (None,))[0] is not None]
        here = np.array([self.of[r][0] for r in rows])
        there = np.array([[int(known[r][i:i + 2], 16) for i in (0, 2, 4)] for r in rows])
        q = np.linspace(1, 99, 15)
        self.scale = [(np.concatenate([[0], np.percentile(here[:, k], q), [256]]), np.concatenate([[0], np.percentile(there[:, k], q), [256]])) for k in range(3)]
        off = np.abs(np.column_stack([np.interp(here[:, k], *self.scale[k]) for k in range(3)]) - there)
        print(len(rows), "roofs on both photos; half of the colours are within", np.median(off, 0).round().astype(int), "of 255")

    def colour(self, row):
        seen, why = self.of.get(row, (None, "outside the photo"))
        if seen is None:
            return None, why
        rgb = np.array([np.interp(seen[k], *self.scale[k]) for k in range(3)])
        # The photo burns out a white roof, so what tint is left there is noise: near white, all three go to their mean.
        burnt = np.clip((seen.min() - 225) / 20, 0, 1)
        rgb += (rgb.mean() - rgb) * burnt
        return "".join(f"{int(min(255, v)):02x}" for v in rgb), ""


# ---------- OpenStreetMap ----------

def tagged():
    """OpenStreetMap outlines with a roof shape, a roof colour or a wall material: (polygon, tags)."""
    to = pyproj.Transformer.from_crs(4326, 2284, always_xy=True).transform
    files = [RAW / "county/osm.json", Path(__file__).parent / "saved/osm.json.gz"]
    seen = {}
    for path in files:
        if not path.exists():
            continue
        for e in json.load(gzip.open(path) if path.suffix == ".gz" else open(path))["elements"]:
            t = e.get("tags", {})
            if not (("building" in t or "building:part" not in t) and any(k in t for k in ("roof:shape", "roof:colour", "building:material"))):
                continue
            ways = [e.get("geometry")] if e["type"] == "way" else [m.get("geometry") for m in e.get("members", []) if m.get("role") == "outer"]
            for k, way in enumerate(ways):
                if not way or len(way) < 4 or "building" not in t:
                    continue
                x, y = to([p["lon"] for p in way if p], [p["lat"] for p in way if p])
                seen[e["type"], e["id"], k] = Polygon(np.column_stack([np.asarray(x) - OX, np.asarray(y) - OY])).buffer(0), t
    return list(seen.values())


def colour_of(word):
    word = word.strip().lower().replace(" ", "").replace("_", "")
    if re.fullmatch("#[0-9a-f]{6}", word):
        return word[1:]
    return NAMED.get(word)


def main():
    B = buildings()
    F = json.load(open(DATA / "walk/fronts.json"))
    year = {s[0]: F["parcels"][s[1]][4] or 0 for s in F["structures"] if s[2]}
    M = json.load(open(DATA / "walk/manifest.json"))
    inside = in_city(M["city_rows"])
    heights = {r[0]: r[1] for r in json.load(open(DATA / "walk/heights.json"))["rows"]}
    levels = {r[0] for r in json.load(open(DATA / "walk/levels.json"))["rows"]}

    # OpenStreetMap outlines that match one of ours
    tags = {}
    tree = shapely.STRtree([g for g, _ in B.values()])
    rows = list(B)
    for poly, t in tagged():
        best, row = 0.0, None
        for i in tree.query(poly):
            g = B[rows[i]][0]
            iou = g.intersection(poly).area / g.union(poly).area
            if iou > best:
                best, row = iou, rows[i]
        if best >= 0.65:
            tags[row] = t
    print(len(tags), "buildings match a tagged OpenStreetMap outline")

    # the laser surveys, by row
    at = {}
    for county, path in ((False, RAW / "lidar2015.npz"), (True, RAW / "county/lidar2015.npz")):
        roofs.SURVEY = path
        P = roofs.Points(*roofs.survey2015(np.empty((0, 2))))
        for row, (g, _) in B.items():
            if inside(row) != county:
                at[row] = 2015, P
    utm = pyproj.Transformer.from_crs(2284, 32617, always_xy=True).transform
    for square, p, c in roofs.survey2024():
        P = roofs.Points(p, c)
        for row, (g, _) in B.items():
            e, n = utm(np.array(g.bounds[::2]) + OX, np.array(g.bounds[1::2]) + OY)
            if (e // 1000 == square[0]).all() and (n // 1000 == square[1]).all():
                at[row] = 2024, P

    # In the county, a height from the 2024 survey means that county_survey.py kept its points.
    if squares := [np.load(f) for f in sorted((RAW / "county24").glob("*.npz"))]:
        P = roofs.Points(np.concatenate([d["p"] for d in squares]), np.concatenate([d["c"] for d in squares]))
        H = json.load(open(DATA / "walk/heights.json"))
        new = H["sources"].index("2024 USGS lidar")
        at.update({r[0]: (2024, P) for r in H["rows"] if not inside(r[0]) and r[2] == new})

    photo, naip = Photo(), Naip(B, heights)
    out, debug = [], {}
    for row, (poly, struct) in sorted(B.items()):
        t = tags.get(row, {})
        when, P = at[row]
        built = year.get(row, 0)
        since = t.get("start_date", "")[:4]
        if since.isdigit():
            built = max(built, int(since))
        d = debug[row] = dict(struct=struct, year=built, survey=when)
        # shape
        if row in levels:
            fitted = dict(why="roof levels")
        elif when == 2015 and built >= NEWER_2015:
            fitted = dict(why="newer than the survey")
        else:
            fitted = shape_of(poly, P)
        d["shape"] = fitted
        form, pitch, angle, shape_from = 0, 0, 0, 0
        if fitted.get("form"):
            form, pitch, angle = FORMS.index(fitted["form"]), round(fitted["pitch"] * 100), fitted["angle"]
            shape_from = 1 if when == 2015 else 2
        said = SHAPES.get(t.get("roof:shape", ""))
        if said and row not in levels:
            d["tagged"] = said
            # A measured fit goes first: it gives the slope and the ridge too, from the roof itself. A tag stands where
            # nothing was fitted.
            if not form:
                form, pitch, angle, shape_from = FORMS.index(said), 0, -1, 3
        # colour
        colour, colour_from = None, 0
        if inside(row):
            if built >= NEWER_PHOTO:
                why = "newer than the photo"
            else:
                colour, why = photo.colour(poly, heights.get(row, 15))
                # Where the laser saw no roof either, a leaf-green or unmeasured spot may be a tree or bare ground.
                if colour and fitted.get("why") == "no clear roof in the survey":
                    r, g, b = (int(colour[i:i + 2], 16) for i in (0, 2, 4))
                    if row not in heights or g >= r and g - b > 8:
                        colour, why = None, "no roof to be sure of"
            colour_from = 1 if colour else 0
            d["colour"] = colour or why
        said = colour_of(t.get("roof:colour", ""))
        if said:
            d["tagged_colour"] = said
            if not colour:
                colour, colour_from = said, 2
        brick = int(t.get("building:material") == "brick")
        if form or colour or brick:
            out.append([row, colour or "", colour_from, form, pitch, angle, shape_from, brick])

    # The photo of 2025 comes last, when the roofs that both photos show are known. It goes before a tag, too.
    naip.match({r[0]: r[1] for r in out if r[2] == 1})
    have = {r[0]: r for r in out}
    for row in B:
        r = have.get(row) or [row, "", 0, 0, 0, 0, 0, 0]
        if r[2] == 1 or row not in heights:      # with no height it is not drawn
            continue
        colour, why = naip.colour(row)
        debug[row]["colour2025"] = colour or why
        if colour:
            have[row] = [row, colour, 3, *r[3:]]
    out = [have[row] for row in sorted(have)]

    measured = sum(1 for r in out if r[2] in (1, 3)), sum(1 for r in out if r[6] in (1, 2))
    doc = dict(source="Colours: City of Charlottesville, 2018 color air photo (CC BY 4.0), and USDA National Agriculture Imagery Program, June and July 2025 (public domain). Shapes: USGS 3DEP lidar, 2015 and 2024 (public domain). "
               "Tags: OpenStreetMap contributors (ODbL)", buildings=len(B),
               fields=["row", "colour", "colour from: 1 City photo of 2018, 2 OpenStreetMap, 3 USDA photo of 2025", "shape: 1 flat, 2 gable, 3 hip", "rise per 100 across", "ridge, degrees from east",
                       "shape from: 1 2015 lidar, 2 2024 lidar, 3 OpenStreetMap", "OpenStreetMap: brick"], rows=out)
    json.dump(doc, open(DATA / "walk/roofs.json", "w"), separators=(",", ":"))
    if DEBUG:
        json.dump(debug, open(DEBUG, "w"), default=float)
    print(len(out), "rows;", measured[0], "colours from the photos,", sum(1 for r in out if r[2] == 3), "of them from 2025,", measured[1], "shapes from the laser of", len(B), "buildings")
    print("shapes", {FORMS[k]: sum(1 for r in out if r[3] == k and r[6] in (1, 2)) for k in (1, 2, 3)})


if __name__ == "__main__":
    main()
