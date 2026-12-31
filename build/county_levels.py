"""Roof levels of large buildings in the county, after county.py: python3 build/county_levels.py <raw> <data>

roof_levels.py does this for the city. Here a county building of 2,500 square feet or more, whose height was measured by
laser, is cut into parts in the same way where its roof has several levels, from the same survey as its height. The rows
are added to data/walk/levels.json after the city's own, and can be written again. Run roof_look.py after it.
"""
import json, sys
from pathlib import Path
import numpy as np
import shapely
from shapely.geometry import Polygon

sys.path.insert(0, str(Path(__file__).parent))
import roof_levels as roofs  # noqa: E402  (reads <raw> <data> from the command line)
from rules import in_city  # noqa: E402

RAW, DATA = Path(sys.argv[1]), Path(sys.argv[2])


def main():
    rows = json.load(open(DATA / "walk/manifest.json"))["city_rows"]
    city, inside = rows["buildings"], in_city(rows)
    H, doc = json.load(open(DATA / "walk/heights.json")), json.load(open(DATA / "walk/levels.json"))
    when = {r[0]: 2024 if H["sources"][r[2]] == roofs.SOURCES[2024] else 2015 for r in H["rows"]
            if r[0] > city and H["sources"][r[2]] in roofs.SOURCES.values()}
    outline = {}
    for f in sorted((DATA / "walk/tiles").glob("*.json")):
        for t in json.load(open(f)).values():
            for b in t["b"]:
                if b[0] in when:
                    g = shapely.unary_union([Polygon(np.reshape(r[0], (-1, 2)), [np.reshape(h, (-1, 2)) for h in r[1:]]).buffer(0) for r in b[5]])
                    g = shapely.transform(g, lambda a: a / 10)
                    if g.area >= roofs.LARGE:
                        outline[b[0]] = g
    old, new = np.load(RAW / "county/lidar2015.npz"), [np.load(f) for f in sorted((RAW / "county24").glob("*.npz"))]
    P = {2015: roofs.Points(old["p"], old["c"])}
    own = np.load(RAW / "lidar2015.npz")
    own = roofs.Points(own["p"], own["c"])      # the city's part of the survey of 2015
    if new:
        P[2024] = roofs.Points(np.concatenate([d["p"] for d in new]), np.concatenate([d["c"] for d in new]))
    rows = []
    for row, poly in sorted(outline.items()):
        seen = roofs.roof(poly, own if inside(row) else P[when[row]])
        if seen is None:
            continue
        g, p = seen
        parts = roofs.split(poly, p, g)
        if not parts and poly.area >= 6000:  # a cluttered roof, as in roof_levels.py
            parts = roofs.split(poly, p, g, 2 * roofs.FLAT)
            parts = parts if parts and parts[-1][1] - parts[0][1] >= 25 else None
        if parts:
            rows.append([row, when[row], [[round(top, 1), [roofs.rings(q) for q in polys.geoms]] for polys, top in parts]])
    doc["rows"] = [r for r in doc["rows"] if r[0] <= city] + rows
    json.dump(doc, open(DATA / "walk/levels.json", "w"), separators=(",", ":"))
    print(len(rows), "of", len(outline), "large buildings after the City's own have several roof levels,", sum(len(r[2]) for r in rows), "parts")


if __name__ == "__main__":
    main()
