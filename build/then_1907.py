"""Downtown as the fire insurance map of October 1907 drew it: python3 build/then_1907.py data

Reads build/map_1907.json, the buildings of sheets 2, 3 and 4 as traced and read from the map, and writes
data/walk/then-1907.json for then.mjs: the area, its buildings, its streets, and today's buildings to leave out there.
Run it after county.py, because it names today's buildings by their row. It takes about 5 seconds.

Left out on purpose: Vinegar Hill, which is on other sheets, and everything south of the railway, around Garrett
Street. Both neighbourhoods were cleared in the 20th century, and the people who lived there have not been asked yet.
Never add the map's words for race or ethnicity to a building's use.
"""
import ast, json, re, sys
from collections import Counter
from pathlib import Path
from statistics import median
import numpy as np
import shapely
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import unary_union
from shapely.strtree import STRtree
from rules import then_height, then_kind, then_sign

DATA, HERE = Path(sys.argv[1]), Path(__file__).parent
source = json.load(open(HERE / "map_1907.json"))
# Places on the joined sheets are written in steps of 20 cm, as read off a picture of them: east, and down from the top.
X0, Y0, STEP = 1811.703, -1052.879, 0.2 * 3937 / 1200
at = lambda u, v: (X0 + u * STEP, Y0 - v * STEP)
line = lambda text: [at(*map(float, p.split(","))) for p in text.split()]

# The area: the edges of the sheets, cut north of the railway and west of today's Belmont Bridge.
AREA = Polygon(line("500,1065 1480,1440 2006,30 3624,640 3085,2050 3250,2182 2659,2640 2558,2815 2525,2805 1790,2742 1400,2640 1200,2600 520,2556 280,2535 375,2395 35,2275"))
# The middle of each street as the map draws it, and its width in feet between the lots, most of them printed there.
STREETS = [
    ("Main Street", 64, "345,1485 1960,2127 2290,2262 2440,2385 2560,2500"),
    ("Market Street", 48, "500,1065 1190,1340 1480,1450 1830,1598 2125,1708 2820,1950 3190,2092"),
    ("Jefferson Street", 48, "1640,1042 1950,1160 2330,1305 2450,1350"), ("Jefferson Street", 48, "2540,1258 2780,1332 3090,1425 3350,1530"),
    ("High Street", 56, "1775,640 1950,715 2450,900 2880,1057 3255,1202 3430,1268"),
    ("2nd Street West", 33, "500,1065 35,2275"), ("1st Street", 33, "807,1230 684,1564"), ("1st Street", 33, "648,1658 528,1988 490,2063 360,2410"),
    ("2nd Street", 33, "1127,1367 1006,1697"), ("2nd Street", 33, "966,1790 822,2202 690,2560"),
    ("3rd Street", 33, "1462,1495 1332,1830"), ("3rd Street", 33, "1296,1922 1160,2275"),
    ("4th Street", 40, "2205,560 2140,730 2000,1125"), ("4th Street", 40, "1947,1212 1785,1628 1661,1970"), ("4th Street", 40, "1625,2052 1500,2380"),
    ("McKee Street", 50, "2285,885 2160,1190"), ("5th Street", 30, "2490,860 2600,560"), ("5th Street", 33, "2290,1345 2165,1680 2008,2100"),
    ("5th Street", 33, "1960,2181 1805,2545"), ("Park Street", 55, "2850,430 2690,900 2635,1012 2490,1375"), ("6th Street", 37, "2600,1360 2465,1750 2455,1800"),
    ("7th Street", 46, "3245,760 3125,1112 3025,1380 2818,1942 2750,2060 2590,2470"), ("8th Street", 45, "3565,800 3120,1990"),
    ("Water Street", 50, "202,1898 530,2032 1010,2222 1475,2405 1740,2530 1970,2620 2130,2672 2300,2640 2480,2610"),
    ("South Street", 32, "35,2275 360,2395 690,2540"),
]
# Buildings of 1907 that stand today and are drawn from a later survey of them: today's row stays, and the map's parts go.
STILL = {"City BIN 245671": "The Haven, built as the Christian Church", "City BIN 4397389": "the jail"}
DRAWN = {74, 78, 715, 749, 718, 719}  # the parts on the map that those two drawings cover
COURTHOUSE = "City BIN 4397378"  # drawn from its survey without the offices added later: then.mjs


def ring(points):
    return [round(v * 10) for p in points[:-1] for v in p]


def polygons(shape, least):
    return [p for p in getattr(shape, "geoms", [shape]) if p.geom_type == "Polygon" and p.area >= least]


# ---------- the map's buildings ----------
parts = [b for b in source["buildings"]]
shapes = [Polygon(np.array(b["ring"]).reshape(-1, 2) / 10).buffer(0) for b in parts]
# Neighbours keep one shared wall while the steps of the trace are smoothed away, to about a foot.
tree = STRtree(shapes)
for k, s in enumerate(shapes):
    for j in tree.query(s):
        if j < k and shapes[j].intersection(shapes[k]).area > 0.01:
            shapes[k] = shapes[k].difference(shapes[j])
shapes = [max(polygons(s, 0), key=lambda p: p.area) for s in shapes]
shapes = list(shapely.coverage_simplify(np.array(shapes), 1.5))

today, tiles = {}, json.load(open(DATA / "walk/manifest.json"))["tiles"]
west, south, east, north = AREA.bounds
packs = {}
for t in tiles:
    i, j = t["tile"]
    if west - 1000 < i * 1000 < east and south - 1000 < j * 1000 < north:
        pack = packs.setdefault(t["file"], json.load(open(DATA / "walk" / t["file"])))
        for b in pack[f"{i}_{j}"]["b"]:
            today[b[0]] = (b, unary_union([Polygon(np.array(r[0]).reshape(-1, 2) / 10).buffer(0) for r in b[5]]))
still = {row: g for row, (b, g) in today.items() if b[1] in STILL}
court = next(g for b, g in today.values() if b[1] == COURTHOUSE)
if len(still) != len(STILL):
    sys.exit("A building that stands since 1907 has another number now: " + str(STILL))
hide = sorted(row for row, (b, g) in today.items() if row not in still and g.intersection(AREA).area > 0.3 * g.area)
staying = unary_union([g for row, (b, g) in today.items() if row not in hide and g.intersects(AREA)])

inside = [k for k, s in enumerate(shapes) if parts[k]["id"] not in DRAWN and AREA.contains(s.representative_point()) and s.intersection(staying).area < 0.15 * s.area]
# What a floor of a shop was on this map: the middle of the printed heights, by the number of floors.
printed = {}
for b in source["buildings"]:
    if b.get("feet") and not b.get("as_tall_as"):
        printed.setdefault(b["floors"], []).append(b["feet"])
printed = {f: median(v) for f, v in printed.items() if len(v) >= 4}

rows, court_parts, kinds = [], [], Counter()
for k in inside:
    b, s = parts[k], shapes[k]
    if "County Courthouse" in b.get("use", ""):
        court_parts.append(s)
        continue
    if s.area < 30 or s.buffer(-1.7).is_empty:  # a scrap of the trace, not a building
        continue
    kind = then_kind(b, s.area)
    kinds[kind] += 1
    rows.append({"id": b["id"], "kind": kind, "floors": b["floors"], "material": b["material"], "read": b["read"], "ring": ring(list(shapely.geometry.polygon.orient(s).exterior.coords)),
                 **({"feet": b["feet"], "printed": 1} if b.get("feet") else {"feet": then_height(b, kind, printed)}),
                 **{key: b[key] for key in ("use", "name", "basement", "as_tall_as") if b.get(key)}, **({"sign": sign} if (sign := then_sign(b.get("use", ""), kind)) else {})})
if not court_parts:
    sys.exit("The courthouse is missing from the map's buildings.")

# Which sheet a building is on: the sheets as build/old_map.py lays them.
placed = re.search(r"SHEETS = (\[.*?\n\])", (HERE / "old_map.py").read_text(), re.S)[1]
sheets = []
for number, (a, c, e, f), keep in ast.literal_eval(placed):
    if number in (2, 3, 4):
        sheets.append((number, Polygon([(a * u + c * v + e, c * u - a * v + f) for u, v in ([float(q) * 2150 / 1200 for q in p.split(",")] for p in keep.split())])))
for r in rows:
    p = Point(np.array(r["ring"]).reshape(-1, 2).mean(0) / 10)
    r["sheet"] = min(sheets, key=lambda s: s[1].distance(p))[0]

# ---------- the streets ----------
solid = unary_union([shapes[k] for k in inside] + list(still.values()))
lanes = {}
for name, width, text in STREETS:
    lanes.setdefault(name, []).append((LineString(line(text)), width))
lots = unary_union([l.buffer(w / 2, cap_style="flat", join_style="mitre") for v in lanes.values() for l, w in v]).intersection(AREA)
way = unary_union([l.buffer(w / 2 - (10 if w > 45 else 7), cap_style="flat", join_style="mitre") for v in lanes.values() for l, w in v]).intersection(AREA).difference(solid.buffer(3))
way = way.buffer(-2).buffer(4, join_style="mitre").buffer(-2).simplify(0.5)
shops = unary_union([shapes[k] for k in inside if then_kind(parts[k], shapes[k].area) in ("shop", "workplace")])
walk = lots.union(shops.buffer(9).intersection(lots.buffer(14))).intersection(AREA).difference(way).difference(solid).buffer(-0.5).buffer(0.5).simplify(0.4)
# A corner left over between streets that meet is part of them, not a lot.
spare = [p for p in polygons(AREA.difference(way.union(walk)).difference(solid), 1) if p.area < 4000 and p.exterior.intersection(way.union(walk).buffer(0.5)).length > 0.85 * p.length]
way = unary_union([way, *(p.buffer(0.3) for p in spare)]).difference(walk)


def rings(p):
    return [ring(list(p.exterior.coords))] + [ring(list(h.coords)) for h in p.interiors if Polygon(h).area > 20]


doc = {
    "year": 1907, "month": "October", "source": source["map"],
    "sheets": {str(n): f"https://www.loc.gov/resource/g3884cm.g3884cm_g089951907/?sp={n}" for n in (2, 3, 4)},
    "area": ring(list(AREA.exterior.coords)), "hide_rows": hide, "still": {str(r): STILL[today[r][0][1]] for r in still},
    "courthouse": {"ring": ring(list(shapely.geometry.polygon.orient(max(polygons(unary_union([s.buffer(0.5) for s in court_parts]), 0), key=lambda p: p.area)).exterior.coords))},
    "floor_feet": {str(f): v for f, v in sorted(printed.items())},
    "streets": {"way": [rings(p) for p in polygons(way, 60)], "walk": [rings(p) for p in polygons(walk, 25)], "lots": [r for p in polygons(lots.buffer(8).simplify(1), 0) for r in rings(p)]},
    "buildings": rows,
}
if re.search(r"negro|colou?red|chinese", json.dumps(doc), re.I):
    sys.exit("A word for race or ethnicity is in the data. Take it out of build/map_1907.json.")
(DATA / "walk/then-1907.json").write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")) + "\n")
print(f"{len(rows)} buildings of 1907, {len(hide)} of today's left out, {len(still)} that still stand; {dict(kinds)}; printed heights by floors {printed}; "
      f"{sum(1 for r in rows if r['read'] == 'guess')} with a guessed number of floors, {sum(1 for r in rows if r.get('printed'))} with a printed height")
if "--picture" in sys.argv:  # a plan to look at
    from PIL import Image, ImageDraw
    k = 1.0
    im = Image.new("RGB", (int((east - west) * k) + 20, int((north - south) * k) + 20), "white")
    d = ImageDraw.Draw(im)
    px = lambda r: [((r[i] / 10 - west) * k + 10, (north - r[i + 1] / 10) * k + 10) for i in range(0, len(r), 2)]
    d.polygon(px(doc["area"]), fill=(225, 232, 210))
    for p in doc["streets"]["walk"]: [d.polygon(px(r), fill=(215, 170, 150) if n == 0 else (225, 232, 210)) for n, r in enumerate(p)]
    for p in doc["streets"]["way"]: [d.polygon(px(r), fill=(190, 175, 145) if n == 0 else (225, 232, 210)) for n, r in enumerate(p)]
    for r in rows: d.polygon(px(r["ring"]), fill={"porch": (255, 255, 200), "house": (240, 220, 120), "shop": (230, 130, 130), "church": (150, 120, 220), "workplace": (200, 90, 90), "industrial": (160, 160, 180), "outbuilding": (210, 200, 160)}[r["kind"]], outline=(60, 60, 60))
    d.polygon(px(doc["courthouse"]["ring"]), fill=(90, 90, 200))
    for g in still.values(): d.polygon([((x - west) * k + 10, (north - y) * k + 10) for x, y in g.exterior.coords], outline="blue", width=3)
    im.save(sys.argv[sys.argv.index("--picture") + 1])
