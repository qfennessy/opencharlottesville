"""Buildings that stand over a street, after county_levels.py: python3 build/skywalks.py <raw> <data>

The City's outlines take a covered bridge and the building it leaves from as one shape, so the walk drew the bridge as a
wall across the street. This cuts it out of the outline (data/walk/skywalks.json): the part that reaches the ground keeps its
walls, and the bridge is drawn from its underside up. Where a bridge is, is OpenStreetMap's word (OVER). Its roof and its
underside are read from the laser survey of 2015 (USGS, public domain): the underside is the lowest height above the
street, at the edge of the bridge, that many points share. Where no height stands out, the underside is a guess, and the
file says so. No other building is touched.
"""
import json, sys
from pathlib import Path
import numpy as np
import pyproj
import shapely
from shapely.geometry import LineString, Polygon

sys.path.insert(0, str(Path(__file__).parent))
import roof_levels as roofs  # noqa: E402  (reads <raw> <data> from the command line)

RAW, DATA = Path(sys.argv[1]), Path(sys.argv[2])
# OpenStreetMap ways of the bridges -> what they cross, and the feet from roof to underside where no laser points show it: a
# storey, or a thin deck. With a third number, the way is a whole raised terrace, and only the street under it is opened,
# this many feet to each side of its middle.
OVER = {1149943732: ("Lee Street", 12, 0), 344842973: ("Lane Road", 12, 0), 1150220777: ("the way to the hospital's loading docks", 12, 0),
        344842991: ("a walkway", 12, 0), 344842984: ("a walkway", 12, 0), 344842987: ("a service road", 12, 0), 153041032: ("Jefferson Park Avenue", 5, 32)}
CLEAR = 11      # feet over the ground, at least, for an underside
SHARE = 8       # laser points at one height that make an underside


def rings(g):
    return [[[round(v * 10) for xy in r.coords for v in xy] for r in [p.exterior, *p.interiors]] for p in getattr(g, "geoms", [g]) if p.geom_type == "Polygon" and p.area > 12]


def polygon(rr):
    return shapely.unary_union([Polygon(np.reshape(r[0], (-1, 2)) / 10, [np.reshape(h, (-1, 2)) / 10 for h in r[1:]]).buffer(0) for r in rr])


def commonest(z, step=1.0):
    """(height, points) of the 2 ft with the most points in them."""
    n = [(int(((z >= a) & (z < a + 2)).sum()), a) for a in np.arange(z.min(), z.max() + step, step)]
    count, a = max(n)
    return float(np.median(z[(z >= a) & (z < a + 2)])), count


def measure(shape, points):
    """(ground, underside or None, roof) in feet above sea level."""
    p, c = points.near(shape.buffer(14).bounds)
    good = (c[:, 0] != 7) & (c[:, 0] != 18)
    p, c = p[good], c[good]
    around = shapely.contains_xy(shape.buffer(12), p[:, 0], p[:, 1])
    ground = float(np.median(p[around & (c[:, 0] == 2), 2]))
    inside = p[shapely.contains_xy(shape.buffer(-2), p[:, 0], p[:, 1]), 2]
    roof, _ = commonest(inside[inside > ground + CLEAR + 4])
    edge = p[shapely.contains_xy(shape.buffer(2.5).difference(shape.buffer(-2.5)), p[:, 0], p[:, 1]), 2]
    edge = edge[(edge > ground + CLEAR) & (edge < roof - 4)]
    for a in np.arange(ground + CLEAR, roof - 4, 0.5):
        at = edge[(edge >= a) & (edge < a + 2)]
        if len(at) >= SHARE:
            return ground, float(np.median(at)), roof
    return ground, None, roof


def main():
    B = {b[0]: b for f in sorted((DATA / "walk/tiles").glob("*.json")) for t in json.load(open(f)).values() for b in t["b"]}
    G = {row: polygon(b[5]) for row, b in B.items()}
    rows = list(G)
    tree = shapely.STRtree([G[r] for r in rows])
    to = pyproj.Transformer.from_crs(4326, 2284, always_xy=True).transform
    ways = {e["id"]: e for e in json.load(open(RAW / "county/osm.json"))["elements"] if e["type"] == "way" and e["id"] in OVER}
    streets = [(f["tags"].get("name"), LineString(np.reshape(q, (-1, 2)) / 10)) for f in json.load(open(DATA / "osm/streets.json"))["features"] if f["kind"] == "line"
               for q in (f["g"] if isinstance(f["g"][0], list) else [f["g"]]) if len(q) >= 4]
    d = np.load(RAW / "lidar2015.npz")
    points = roofs.Points(d["p"], d["c"])
    solid, bridges = {}, []
    for way, (over, thick, half) in OVER.items():
        if way not in ways:
            sys.exit(f"OpenStreetMap way {way} over {over} is gone: look at it again")
        x, y = to([p["lon"] for p in ways[way]["geometry"]], [p["lat"] for p in ways[way]["geometry"]])
        shape = Polygon(np.c_[np.array(x) - 11486000, np.array(y) - 3901000]).buffer(0)
        on = {rows[i]: G[rows[i]].intersection(shape).area for i in tree.query(shape, "intersects")}
        on = {r: a for r, a in on.items() if a > 20}
        if not on:
            sys.exit(f"No City outline has the bridge over {over}")
        row = max(on, key=on.get)
        if half:
            shape = shapely.union_all([s for n, s in streets if n == over]).buffer(half, cap_style="flat").intersection(G[row])
            on = {row: shape.area}
        ground, under, roof = measure(shape, points)
        # A wall a foot thick or less, left beside the cut, is the bridge's own.
        for r in on:
            solid[r] = solid.get(r, G[r]).difference(shape.buffer(0.5)).buffer(-1.5, join_style="mitre").buffer(1.5, join_style="mitre")
        bridges.append([row, way, over, round(under if under else roof - thick, 1), round(roof, 1), int(under is not None), rings(shape)])
        print(f"{over}: building {row} {B[row][1]}, cuts {[(r, round(a)) for r, a in on.items()]}, ground {ground:.1f}, underside {under and round(under - ground, 1)}, roof {roof - ground:.1f} over it")
    # A roof level (levels.json) loses the same ground.
    cut = shapely.union_all([polygon(b[6]) for b in bridges]).buffer(0.5)
    levels = {r[0]: r for r in json.load(open(DATA / "walk/levels.json"))["rows"] if r[0] in solid}
    parts = [[row, [[top, polys] for top, polys in ((top, rings(polygon(p).difference(cut).buffer(-1.5, join_style="mitre").buffer(1.5, join_style="mitre"))) for top, p in lv[2]) if polys]] for row, lv in sorted(levels.items())]
    doc = dict(basis="Bridges between buildings, over a street or a walkway, that the City's outlines take as part of a building.",
               attribution="Places: OpenStreetMap contributors (ODbL). Heights: USGS 3D Elevation Program lidar of 2015 (public domain).",
               solid_fields=["row", "what reaches the ground"], solid=[[r, rings(g)] for r, g in sorted(solid.items())],
               level_fields=["row", "roof levels of what reaches the ground"], levels=parts,
               bridge_fields=["row", "osm way", "over", "underside", "roof", "underside measured", "outline"], bridges=bridges)
    (DATA / "walk/skywalks.json").write_text(json.dumps(doc, separators=(",", ":")) + "\n")
    print(len(bridges), "bridges between buildings")


main()
