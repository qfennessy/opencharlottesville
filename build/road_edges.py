"""The edges of the City's streets: python3 build/road_edges.py raw data

Reads <raw>/city/roads.json (build/fetch_city.py), the City's outline of the pavement, and the streets in data/osm/streets.json.
Run it after build_data.py and county.py. It writes two files:

  data/city/roads.json       the outline, cut into squares of 250 ft, so the walk loads and draws only those near the walker.
                             What lies on a bridge is left out: decks.mjs draws the bridge.
  data/walk/road-sides.json  how far the edge is to the left and to the right of a street's middle line, every 40 ft along it,
                             in half feet, 0 where the outline does not say. Parked cars, lamps and traffic keep to it.
                             Where the middle line runs over an island, the edge is the one beyond the island.
                             `islands`: the strips of grass and the traffic islands that a middle line or a mapped crossing runs over.
"""
import json, sys
from pathlib import Path
import numpy as np
import shapely
from shapely.geometry import Polygon, box
from shapely.ops import unary_union

RAW, OUT = Path(sys.argv[1]), Path(sys.argv[2])
ORIGIN = np.array((11486000, 3901000))
CELL, STEP, REACH = 250, 40, 60  # ft
CRACK = 1.5  # ft, a hole in the outline no wider than this is not grass
ISLAND = 40  # ft, the widest a traffic island is across
TOL = 0.2  # ft, how far a point of the outline may move when points are left out


def dump(path, obj):
    (OUT / path).write_text(json.dumps(obj, separators=(",", ":")))
    print(path, (OUT / path).stat().st_size, "bytes")


def even_odd(rings):
    out = None
    for p in sorted((Polygon(r).buffer(0) for r in rings if len(r) > 3), key=lambda p: -p.area):
        out = p if out is None else out.symmetric_difference(p)
    return out


def outlines(path):
    for f in json.loads((OUT / path).read_text())["features"]:
        g = f["g"] if isinstance(f["g"][0], list) else [f["g"]]
        yield even_odd([np.asarray(r).reshape(-1, 2) / 10 for r in g])


roads = unary_union([even_odd([np.asarray(r)[:, :2] - ORIGIN for r in f["geometry"]["rings"]]) for f in json.loads((RAW / "city" / "roads.json").read_text())])
shapely.prepare(roads)

# Two pieces of the record that do not quite meet leave a crack, which would show as a blade of grass in the road.
cracks = [h for g in getattr(roads, "geoms", [roads]) for h in map(Polygon, g.interiors) if h.buffer(-CRACK / 2).is_empty]
roads = unary_union([roads, *(h.buffer(0.01) for h in cracks)])
print(len(cracks), "cracks between two pieces of road filled")

# ---------- the outline, in squares ----------
thin = roads.difference(unary_union(list(outlines("city/bridges.json")))).simplify(TOL)
x0, y0, x1, y1 = thin.bounds
cells = [box(a * CELL, b * CELL, (a + 1) * CELL, (b + 1) * CELL) for a in range(int(x0 // CELL), int(x1 // CELL) + 1) for b in range(int(y0 // CELL), int(y1 // CELL) + 1)]
parts = [p for g in getattr(thin, "geoms", [thin]) for p in shapely.intersection(g, [c for c in cells if c.intersects(g)])]
features = []
for g in parts:
    for p in getattr(g, "geoms", [g]):
        if p.geom_type != "Polygon" or p.area < 4:
            continue
        rings = [np.rint(np.asarray(r.coords)[:-1] * 10).astype(int) for r in (p.exterior, *p.interiors)]
        rings = [r[(r != np.roll(r, 1, 0)).any(1)] for r in rings]
        if len(rings[0]) > 2:
            features.append(dict(id=len(features) + 1, kind="polygon", p=dict(Type="ROAD"), g=[r.ravel().tolist() for r in rings if len(r) > 2]))
dump("city/roads.json", dict(layer="roads", label="Pavement of the City's streets", kind="polygon", source="City of Charlottesville, Road Area (CC BY 4.0)", cell_ft=CELL, features=features))

# ---------- how far the edge is from the middle line ----------
edge = roads.boundary
lines_of = lambda f: [np.asarray(g).reshape(-1, 2) / 10 for g in (f["g"] if isinstance(f["g"][0], list) else [f["g"]])]
holes = [Polygon(r) for g in getattr(roads, "geoms", [roads]) for r in g.interiors]
# A hole as wide as a house lot is a block of houses, and a street that touches it is only mapped a little to one side.
holes = [h for h in holes if 20 < h.area < 60000 and h.buffer(-ISLAND / 2).is_empty]
holes_at, islands = shapely.STRtree(holes), set()
for path, least in (("osm/streets.json", 6), ("osm/crossings.json", 1)):
    for f in json.loads((OUT / path).read_text())["features"]:
        if f["kind"] != "line" or f.get("c") or f["tags"].get("highway") == "pedestrian":
            continue
        for a in lines_of(f):
            line = shapely.LineString(a)
            islands.update(int(i) for i in holes_at.query(line) if holes[i].intersection(line).length > least)
islands = [holes[i] for i in sorted(islands)]
on_island = unary_union(islands)
shapely.prepare(on_island)
sides, known, asked = {}, 0, 0
for f in json.loads((OUT / "osm/streets.json").read_text())["features"]:
    # A street that crosses the city line is two features with one id. The county's half (c) is not in the City's outline.
    if f["kind"] != "line" or f.get("c") or f["tags"].get("highway") == "pedestrian":
        continue
    lines = []
    for g in f["g"] if isinstance(f["g"][0], list) else [f["g"]]:
        a = np.asarray(g).reshape(-1, 2) / 10
        d = np.r_[0, np.hypot(*np.diff(a, axis=0).T).cumsum()]
        s = np.arange(STEP / 2, max(d[-1], STEP / 2 + 1), STEP)
        s[s > d[-1]] = d[-1] / 2
        at = np.column_stack([np.interp(s, d, a[:, k]) for k in (0, 1)])
        k = np.clip(np.searchsorted(d, s) - 1, 0, len(a) - 2)
        u = (a[k + 1] - a[k]) / np.maximum(1e-6, d[k + 1] - d[k])[:, None]
        over = shapely.contains_xy(on_island, at)
        on = shapely.contains_xy(roads, at) | over
        row = np.zeros((len(s), 2), int)
        if on.any():
            for j, n in enumerate((np.column_stack([-u[:, 1], u[:, 0]]), np.column_stack([u[:, 1], -u[:, 0]]))):  # left, right
                rays = shapely.linestrings(np.stack([at[on], at[on] + n[on] * REACH], 1))
                hit = shapely.distance(shapely.points(at[on]), shapely.intersection(rays, edge))
                for q in np.flatnonzero(over[on]):  # from the far side of the island on
                    p, out = at[on][q], at[on][q] + n[on][q] * REACH
                    past = [h for h in islands if h.contains(shapely.Point(p))][0].intersection(shapely.LineString([p, out]))
                    start = max(shapely.Point(p).distance(shapely.Point(c)) for g in getattr(past, "geoms", [past]) for c in g.coords) + 0.5
                    rest = shapely.LineString([p + n[on][q] * start, out]).intersection(edge)
                    hit[q] = np.nan if rest.is_empty else shapely.Point(p).distance(rest)
                row[on, j] = np.where(np.isnan(hit), 0, np.rint(np.nan_to_num(hit) * 2)).astype(int)
        asked += len(s)
        known += int((row > 0).all(1).sum())
        lines.append(row.ravel().tolist())
    if any(any(r) for r in lines):
        sides[f["id"].split("/")[1]] = lines
dump("walk/road-sides.json", dict(step_ft=STEP, source="City of Charlottesville, Road Area (CC BY 4.0), against the middle lines of OpenStreetMap (ODbL)", sides=sides,
     islands=[np.rint(np.asarray(h.simplify(TOL).exterior.coords)[:-1] * 10).astype(int).ravel().tolist() for h in islands]))
print(len(islands), "islands")
print(f"{len(features)} pieces of road, {thin.area / 43560:.0f} acres, {sum(len(r) for f in features for r in f['g']) // 2} points; {len(sides)} streets with edges at {known} of {asked} places")
