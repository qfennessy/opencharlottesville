"""The loop of the Rivanna Trail: python3 build/trail.py <raw> data

Reads the OpenStreetMap extract of the city (build/saved/osm.json.gz) and of the county (<raw>/county/osm.json),
takes the paths that carry the trail's name, and writes data/walk/trail.json: the mapped stretches in order round
the loop. A stretch is one unbroken line of mapped paths. Between two stretches is a gap, which nothing draws or
walks across. The order below was chosen by hand from the map: OpenStreetMap has no record of the loop itself.
Left out: spurs, and the "River North" paths, which run on north of the loop. The script prints what it left out.
Run it after county.py, then build/map_layers.py <raw> data rivanna-trail.
"""
import collections, gzip, heapq, json, math, sys
from pathlib import Path
import pyproj
from shapely.geometry import LineString, Polygon

ORIGIN = (11486000, 3901000)
NAMES = ("rivanna trail", "rivanna river trail")
# Each stretch by its two ends, in local feet, going west along Moores Creek, north up the west side, east along
# Meadow Creek and south down the Rivanna River.
LOOP = [
    ((9586, -6608), (-4631, -9594)), ((-4760, -9546), (-8470, -9592)), ((-8485, -9529), (-9000, -6648)),
    ((-10057, -7291), (-10795, -5643)), ((-10747, -5463), (-11031, -3631)), ((-10752, -3554), (-10699, -1878)),
    ((-10701, -1871), (-9865, 3844)), ((-8527, 6240), (-8014, 6069)), ((-7891, 6030), (-7782, 6158)),
    ((-7784, 6170), (-7371, 6523)), ((-7366, 6530), (-3853, 6790)), ((-3828, 6773), (-3541, 6797)),
    ((-3189, 6963), (-2548, 7297)), ((-1649, 6777), (-342, 7326)), ((-223, 7418), (3819, 10051)),
    ((3827, 10044), (3892, 9990)), ((4610, 9294), (5840, 7924)), ((6493, 7960), (4897, 5543)),
    ((5541, 3899), (9274, 3308)), ((9627, 1356), (9965, -4562)), ((10053, -4823), (9645, -5151)),
]
to = pyproj.Transformer.from_crs(4326, 2284, always_xy=True).transform
RAW, DATA = Path(sys.argv[1]), Path(sys.argv[2])
ROOT = Path(__file__).resolve().parents[1]


def local(p):
    x, y = to(p["lon"], p["lat"])
    return (x - ORIGIN[0], y - ORIGIN[1])


ways, pos, stamps = {}, {}, []
for path in (ROOT / "build/saved/osm.json.gz", RAW / "county/osm.json"):
    with (gzip.open if path.suffix == ".gz" else open)(path, "rt") as f:
        doc = json.load(f)
    stamps.append(doc["osm3s"]["timestamp_osm_base"])
    for e in doc["elements"]:
        name = e.get("tags", {}).get("name", "")
        if e["type"] == "way" and e["tags"].get("highway") and name.lower().startswith(NAMES) and e["id"] not in ways:
            ways[e["id"]] = e
            pos.update(zip(e["nodes"], map(local, e["geometry"])))

main = {i: e for i, e in ways.items() if not any(w in e["tags"]["name"].lower() for w in ("spur", "river north"))}
near = collections.defaultdict(list)  # node -> [(next node, feet, way)]
for i, e in main.items():
    for a, b in zip(e["nodes"], e["nodes"][1:]):
        d = math.dist(pos[a], pos[b])
        near[a].append((b, d, i))
        near[b].append((a, d, i))


def node(at):
    n = min(near, key=lambda n: math.dist(pos[n], at))
    if math.dist(pos[n], at) > 15:
        sys.exit(f"no end of the trail at {at} any more: look at the map and correct LOOP")
    return n


def route(a, b):
    """The shortest way along the named paths, as [(node, way that led there)]."""
    best, queue = {a: (0, None, None)}, [(0, a)]
    while queue:
        d, n = heapq.heappop(queue)
        if n == b:
            break
        for m, step, w in near[n]:
            if m not in best or d + step < best[m][0]:
                best[m] = (d + step, n, w)
                heapq.heappush(queue, (d + step, m))
    if b not in best:
        sys.exit(f"the paths from {pos[a]} to {pos[b]} no longer join: look at the map and correct LOOP")
    out, n = [], b
    while n is not None:
        out.append((n, best[n][2]))
        n = best[n][1]
    return out[::-1]


streets = [(f["tags"]["name"], (g[k] / 10, g[k + 1] / 10)) for f in json.load(open(DATA / "osm/streets.json"))["features"]
           if f["tags"].get("name") and not f["tags"]["name"].startswith("Rivanna") for g in f["g"] for k in range(0, len(g), 2)]
stretches, used = [], set()
for a, b in LOOP:
    r = route(node(a), node(b))
    ids = list(dict.fromkeys(w for _, w in r[1:]))
    used.update(ids)
    line = [pos[n] for n, _ in r]
    river = sum(math.dist(pos[r[k - 1][0]], pos[n]) for k, (n, w) in enumerate(r) if k and main[w]["tags"]["name"] == "Rivanna River Trail")
    feet = sum(map(math.dist, line, line[1:]))
    # The name most of the stretch goes by. "(RTF)" is the mapper's note of who looks after it.
    stretches.append(dict(name="Rivanna River Trail" if river > feet / 2 else "Rivanna Trail", ways=[f"way/{i}" for i in ids], feet=round(feet),
                          p=[round(v * 10) for q in line for v in q]))
for s, after in zip(stretches, stretches[1:] + stretches[:1]):
    end, start = [v / 10 for v in s["p"][-2:]], [v / 10 for v in after["p"][:2]]
    mid = [(a + b) / 2 for a, b in zip(end, start)]
    s["gap"] = round(math.dist(end, start))
    s["near"] = min(streets, key=lambda q: math.dist(q[1], mid))[0]

# The City outlines some footbridges as structures, and a structure is drawn as a building, which would stand across
# the trail. The walk leaves out one that lies along a footbridge of the trail and is no wider than a bridge.
spans = [LineString([pos[n] for n in ways[i]["nodes"]]) for i in used if ways[i]["tags"].get("bridge")]
covers = []
for tiles in sorted((DATA / "walk/tiles").glob("*.json")):
    for t in json.load(open(tiles)).values():
        for row, _, _, _, _, polys in t["b"]:
            for poly in polys:
                shape = Polygon([(x / 10, y / 10) for x, y in zip(poly[0][::2], poly[0][1::2])])
                if any(shape.intersects(s) for s in spans):
                    c = list(shape.minimum_rotated_rectangle.exterior.coords)
                    if min(math.dist(c[0], c[1]), math.dist(c[1], c[2])) < 10:
                        covers.append(row)
print("structures left out, on footbridges:", covers)
out = dict(source="OpenStreetMap", licence="ODbL 1.0", read=max(stamps)[:10], covers=covers, stretches=stretches)
(DATA / "walk/trail.json").write_text(json.dumps(out, separators=(",", ":"), ensure_ascii=False))
feet, gap = sum(s["feet"] for s in stretches), sum(s["gap"] for s in stretches)
print(f"{len(stretches)} stretches, {feet} ft ({feet / 5280:.1f} mi) mapped; {len(stretches)} gaps, {gap} ft ({gap / 5280:.1f} mi) in straight lines")
for k, s in enumerate(stretches, 1):
    print(f"  {k:2} {s['name']}: {s['feet']:6} ft, then a gap of {s['gap']:5} ft near {s['near']}")
left = collections.Counter()
for i, e in ways.items():
    if i not in used:
        line = [local(p) for p in e["geometry"]]
        left[e["tags"]["name"]] += sum(map(math.dist, line, line[1:]))
print("left out:", {k: round(v) for k, v in left.items()})
