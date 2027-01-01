"""The southbound road of 5th Street SW between Brookwood Drive and Cleveland Avenue, for the City's 2025 proposal:
python3 build/fifth_street.py <raw>

Cuts the City's road outline (<raw>/city/roads.json, fetch_city.py) square to the street's centerline every 25 ft, and
writes charlottesville/walk/src/fifth-street-sizes.mjs: the median's edge, and how wide the road is from there.
"""
import json, math, os, sys
from shapely.geometry import LineString, Polygon
from shapely.ops import unary_union

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "charlottesville/walk/src/fifth-street-sizes.mjs")
WAY = "way/20562222"           # southbound, from just north of Brookwood Drive to Harris Road
FIRST, LAST, STEP = 875, 1425, 25  # ft along it: clear of the junction at Brookwood, and up to the crosswalk at Cleveland


def outline(feature, origin):
    p = Polygon()
    for ring in feature["geometry"]["rings"]:
        p = p.symmetric_difference(Polygon([(x - origin[0], y - origin[1]) for x, y, *_ in ring]).buffer(0))
    return p


def cut(road, line, s):
    """(median edge x, y, width west of it) in feet, square to the line at s."""
    p, a, b = line.interpolate(s), line.interpolate(s - 10), line.interpolate(s + 10)
    d = math.hypot(b.x - a.x, b.y - a.y)
    ux, uy = -(b.y - a.y) / d, (b.x - a.x) / d  # to the left of southbound: east, toward the median
    parts = road.intersection(LineString([(p.x - 60 * ux, p.y - 60 * uy), (p.x + 60 * ux, p.y + 60 * uy)]))
    for g in getattr(parts, "geoms", [parts]):
        ends = sorted((x - p.x) * ux + (y - p.y) * uy for x, y in g.coords)
        if ends[0] <= 0 <= ends[-1]:
            return p.x + ux * ends[-1], p.y + uy * ends[-1], ends[-1] - ends[0]
    raise SystemExit(f"no road at {s} ft")


if __name__ == "__main__":
    origin = json.load(open(os.path.join(ROOT, "data/walk/manifest.json")))["origin"]
    way = next(f for f in json.load(open(os.path.join(ROOT, "data/osm/streets.json")))["features"] if f["id"] == WAY)
    flat = way["g"][0]
    line = LineString([(flat[k] / 10, flat[k + 1] / 10) for k in range(0, len(flat), 2)])
    reach = line.buffer(200)
    road = unary_union([p for p in (outline(f, origin) for f in json.load(open(os.path.join(sys.argv[1], "city/roads.json")))) if p.intersects(reach)])
    rows = [[round(v, 1) for v in cut(road, line, s)] for s in range(FIRST, LAST + 1, STEP)]
    with open(OUT, "w") as f:
        f.write("// Made by build/fifth_street.py from the City's road outline. Southbound 5th Street SW, every 25 ft from Brookwood\n"
                "// Drive to Cleveland Avenue: [x, y] of the median's edge in feet on the walk's grid, and the road's width west of it.\n"
                "export const CUTS = [\n" + "".join(f"  {json.dumps(r)},\n" for r in rows) + "];\n")
    print(len(rows), "cuts", rows)
