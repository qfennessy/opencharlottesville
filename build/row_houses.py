"""The homes of a row of houses, after county.py: python3 build/row_houses.py <raw> <data>

A row of houses that share walls has one outline on record, so the walk drew it as one very long house with one door. Each home
stands on a lot of its own, and the lot lines run along the shared walls. This cuts the outline of each such row by the lots
(data/walk/rows.json), and the viewer draws a house on each piece. Lots and outlines are records. That a shared wall stands on
the lot line is read from them, not measured. A row is left whole where the lots do not cut it evenly, and where the record
does not call it a house. Each home carries the year and the use that the City records for its own lot.
"""
import json, math, sys
from pathlib import Path
import numpy as np
import shapely
from shapely.geometry import Polygon

RAW, DATA = Path(sys.argv[1]) / "city", Path(sys.argv[2])
LEAST, SHARE = 350, 0.05     # sq ft, and share of the outline, of a piece that is a home and not a sliver beside a lot line
COVER, UNEVEN = 0.93, 2.2    # share of the outline that the homes fill, and the largest home against the middle one


def load(path):
    return json.loads((DATA / path).read_text())


def records():
    """{lot: (year, use)} for a lot with one home on record."""
    of, out = {}, {}
    for f in json.loads((RAW / "base.json").read_text()):
        of.setdefault(str(f["attributes"]["GPIN"]), set()).add(f["attributes"]["ParcelNumber"])
    rows = {}
    for f in json.loads((RAW / "homes.json").read_text()):
        rows.setdefault(f["attributes"]["ParcelNumber"], []).append(f["attributes"])
    for lot, numbers in of.items():
        found = [a for n in numbers for a in rows.get(n, [])]
        if len(found) == 1:
            year = str(found[0]["YearBuilt"] or "")
            out[lot] = (int(year) if year.isdigit() and 1700 < int(year) < 2027 else 0, found[0]["UseCode"] or "")
    return out


def shape(rr):
    return shapely.union_all([Polygon(np.reshape(r[0], (-1, 2)) / 10, [np.reshape(h, (-1, 2)) / 10 for h in r[1:]]).buffer(0) for r in rr])


def polygons(g):
    return [p for p in getattr(g, "geoms", [g]) if p.geom_type == "Polygon" and p.area > 1]


def homes(outline, lots):
    """[[lot, polygon]] that fill the outline, or None. lots: [(key, polygon)] that touch it."""
    pieces = {k: outline.intersection(g) for k, g in lots}
    big = {k: max(polygons(g), key=lambda p: p.area, default=None) for k, g in pieces.items()}
    big = {k: p for k, p in big.items() if p is not None and p.area > max(LEAST, SHARE * outline.area)}
    if len(big) < 2 or sum(p.area for p in big.values()) < COVER * outline.area:
        return None
    sizes = sorted(p.area for p in big.values())
    if sizes[-1] > UNEVEN * sizes[len(sizes) // 2]:
        return None
    # What is left, such as a strip of common land, goes to the home it shares the longest edge with.
    left = polygons(outline.difference(shapely.union_all(list(big.values())).buffer(0.05)))
    for p in left:
        near = max(big, key=lambda k: big[k].buffer(0.3).intersection(p.buffer(0.3)).area)
        joined = polygons(shapely.union_all([big[near].buffer(0.1, join_style="mitre"), p.buffer(0.1, join_style="mitre")]).buffer(-0.1, join_style="mitre"))
        if len(joined) == 1:
            big[near] = joined[0]
    out = []
    for k, p in big.items():
        p = p.simplify(0.4)
        if p.interiors or p.geom_type != "Polygon":
            return None
        out.append([k, shapely.geometry.polygon.orient(p)])
    return out


def main():
    F, m = load("walk/fronts.json"), load("walk/manifest.json")
    info = {s[0]: F["parcels"][s[1]] for s in F["structures"]}
    B, lots = {}, {}
    for t in m["tiles"]:
        doc = load("walk/" + t["file"])["_".join(map(str, t["tile"]))]
        for b in doc["b"]:
            if b[0] in info and F["fronts"][info[b[0]][6]] == "house":
                B[b[0]] = shape(b[5])
        for p in doc["p"]:
            lots.setdefault(p[0], []).append(shape(p[3]))
    keys = list(lots)
    lots = [shapely.union_all(lots[k]) for k in keys]
    tree, address = shapely.STRtree(lots), {}
    for n, x, y, k in load("walk/addresses.json")["addresses"]:
        address.setdefault(k, []).append(n)
    rows, known = [], records()
    for row, g in sorted(B.items()):
        if g.area < 1200 or g.geom_type != "Polygon":
            continue
        use = F["uses"][info[row][7]]
        cut = homes(g, [(keys[i], lots[i]) for i in tree.query(g, "intersects")])
        # Two halves need a record that calls them attached: a lot line can also run under one house.
        if not cut or len(cut) < (2 if "Attached" in use or "terrace" in use else 3):
            continue
        # The ridge runs along the row, through the middles of the homes.
        c = np.array([[p.centroid.x, p.centroid.y] for _, p in cut])
        d = np.linalg.svd(c - c.mean(0))[2][0]
        cut.sort(key=lambda h: float(np.dot([h[1].centroid.x, h[1].centroid.y], d)))
        rows.append([row, round(math.degrees(math.atan2(d[1], d[0]))) % 180, [[k, address[k][0] if len(address.get(k, [])) == 1 else "", *known.get(str(k), (0, "")), [round(v * 10) for xy in p.exterior.coords for v in xy]] for k, p in cut]])
    doc = dict(basis="Rows of houses with shared walls, cut into homes by the lots they stand on.",
               fields=["row", "direction of the row in degrees from east", "homes: lot, address, year built, use, outline"], rows=rows)
    (DATA / "walk/rows.json").write_text(json.dumps(doc, separators=(",", ":")) + "\n")
    print(len(rows), "rows of houses,", sum(len(r[2]) for r in rows), "homes")


main()
