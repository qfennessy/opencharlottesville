"""The city as old fire insurance maps drew it: python3 build/then.py data

Reads the buildings as traced and read from the maps (build/map_*.json) and writes one file of data/walk/ for each of
SCENES, for then.mjs: the area, its buildings, its streets, and today's buildings to leave out there.
Run it after county.py, because it names today's buildings by their row. It takes about 10 seconds.

Vinegar Hill is one block, in 1920 (the owner decided on 2027-01-01 to show it and to ask the Jefferson School African
American Heritage Center to review it). The rest of it, and everything south of the railway around Garrett Street, are left
out on purpose. Both neighbourhoods were cleared in the 20th century. At the University, the
Lawn, the Ranges and the halls south of it are a hole in the area: today's walk draws them from later surveys.
Never add a map's words for race or ethnicity to a building's use or name.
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
from rules import then_height, then_kind, then_sign, unspike

DATA, HERE = Path(sys.argv[1]), Path(__file__).parent
points = lambda text: [tuple(map(float, p.split(","))) for p in text.split()]  # feet on the walk's grid
# Places on the joined sheets of downtown in 1907 are written in steps of 20 cm, as read off a picture of them: east, and down from the top.
X0, Y0, STEP = 1811.703, -1052.879, 0.2 * 3937 / 1200
steps = lambda text: [(X0 + u * STEP, Y0 - v * STEP) for u, v in points(text)]

# Where the sheets of 1920 lie, in the form of SHEETS in old_map.py. Each was first put by two street crossings, then
# moved, turned and sized until its buildings best covered those of 1907 and today. Sheet 19 is not placed.
SHEETS_1920 = [
    (2, (0.45166, -0.23019, 1633.9, -1086.1), "796,29 1014,29 1050,93 1096,400 1104,700 1143,1014 1175,1329 929,1329 907,1321 882,1021 854,714 821,400"),
    (20, (0.46832, -0.18071, 3434.8, -636.2), "43,29 1093,29 1100,571 1100,1250 543,1259 536,1352 118,1352 136,1050 43,1000"),
    (4, (0.47559, -0.18368, 3319.2, -1739.4), "61,161 229,161 232,61 1143,61 1114,557 1114,893 1171,900 1171,1143 671,1229 600,1171 43,1293 64,1071"),
    (3, (0.46975, -0.18057, 2402.5, -1486.4), "71,64 1118,64 1118,1071 1120,1329 68,1329 68,400"),
]
SHEETS_1907 = ast.literal_eval(re.search(r"SHEETS = (\[.*?\n\])", (HERE / "old_map.py").read_text(), re.S)[1])
JAIL = {"City BIN 4397389": "the jail"}
# "area" is the edge of the scene, and after it any holes. "streets" has the middle of each street as the map draws it, and
# its width in feet between the lots, most of them printed there. "still" names buildings of the map that stand today and
# are drawn from a later survey: today's row stays, and the map's parts ("drawn") go.
SCENES = {
    "then-1907": dict(year=1907, month="October", place="Downtown", map="map_1907.json", sheets=SHEETS_1907, numbers=(2, 3, 4), scans="g089951907", court=3,
        # The edges of the sheets, cut north of the railway and west of today's Belmont Bridge.
        area=[steps("500,1065 1480,1440 2006,30 3624,640 3085,2050 3250,2182 2659,2640 2558,2815 2525,2805 1790,2742 1400,2640 1200,2600 520,2556 280,2535 375,2395 35,2275")], read=steps, streets=[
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
        ], still={"City BIN 245671": "The Haven, built as the Christian Church", **JAIL}, drawn={74, 78, 715, 749, 718, 719}),
    "then-1907-corner": dict(year=1907, month="October", place="The Corner and the University", map="map_1907_corner.json", sheets=SHEETS_1907, numbers=(10, 21), scans="g089951907",
        # The edges of sheets 10 and 21, and the Lawn. Houses south of Lynchburg Road (now Jefferson Park Avenue) are left out.
        area=[points("-4595,913 -3536,482 -3443,414 -3334,384 -3255,396 -2879,204 -2753,139 -2848,20 -2270,-229 -2384,-1223 -2511,-1228 -2765,-1328 -2914,-1262 -3299,-1192 -3571,-1416 -3886,-1552 -4574,-1587 -5024,-1545 -5456,-1321 -5508,-1227 -5482,-1018 -5277,-855 -5260,-785 -5111,-540 -5015,-470 -4945,-103 -4644,242 -4637,458 -4735,720 -4630,843"),
              points("-4069,-90 -3877,-152 -3901,-362 -3866,-467 -3754,-505 -3674,-537 -3798,-871 -3910,-1146 -3996,-1139 -3989,-1036 -4108,-1071 -4194,-1225 -4229,-1398 -4350,-1449 -4420,-1458 -4505,-1449 -4644,-1277 -4670,-1225 -4591,-1018 -4455,-960 -4463,-925 -4600,-871 -4687,-829 -4651,-750 -4477,-250 -4455,-220 -4299,-279 -4152,-328")], read=points, streets=[
        ("University Avenue", 42, "-4705,734 -4609,466 -4547,335 -4446,230 -4306,158 -4069,72 -3760,-62 -3614,-122 -3518,-188 -3483,-236 -3180,-724 -3124,-803 -2993,-920"), ("Rugby Road", 30, "-3803,636 -4057,83"),
        ("Madison Lane", 25, "-3520,505 -3747,-50"), ("Chancellor Street", 35, "-3282,423 -3364,177 -3413,-33 -3488,-208"),
        ("McCormick Road", 36, "-5505,-1055 -5234,-1013 -5085,-943 -4801,-799 -4696,-742 -4490,-225"), ("West Main Street", 60, "-2993,-920 -2932,-969 -2833,-1030 -2595,-1164 -2371,-1232"),
        ("15th Street", 30, "-2765,177 -2905,-120 -3063,-488"), ("14th Street", 40, "-2651,-173 -2809,-575 -2879,-733 -2958,-969"),
        ("Wertland Street", 30, "-2870,-680 -2704,-724 -2476,-782 -2275,-803"), ("13th Street", 28, "-2468,-785 -2573,-1171"),
        ("12½ Street", 28, "-2249,-750 -2371,-1206"),
        ], heights="map_1907.json"),
    "then-1920": dict(year=1920, month="February", place="Downtown", map="map_1920.json", sheets=SHEETS_1920, numbers=(2, 3, 4, 20), scans="g089951920", court=20,
        # As in 1907, and north-west to Jefferson Street.
        area=[points("2218,-1470 2456,-1555 2658,-1636 2913,-1735 3089,-1803 3148,-1666 3187,-1516 3377,-1026 3758,-1163 3706,-1320 3712,-1342 3958,-1434 4173,-1512 4108,-1714 4010,-1986 3840,-2397 3945,-2485 3553,-2785 3490,-2900 3468,-2894 2985,-2852 2717,-2789 2600,-2759 1999,-2716 2059,-2617 1836,-2544 2123,-1784")], read=points, streets=[
        ("Main Street", 64, "2038,-2027 3098,-2449 3314,-2537 3413,-2618 3491,-2693"), ("Market Street", 48, "2140,-1752 2593,-1932 2783,-2004 3012,-2101 3206,-2174 3662,-2332 3905,-2426"),
        ("Jefferson Street", 48, "2888,-1737 3091,-1814 3341,-1909 3419,-1939"), ("Jefferson Street", 48, "3478,-1878 3636,-1927 3839,-1988 4010,-2057"),
        ("High Street", 56, "2976,-1473 3091,-1522 3419,-1643 3701,-1746 3948,-1842 4062,-1885"), ("2nd Street West", 33, "2140,-1752 1835,-2546"),
        ("1st Street", 33, "2341,-1860 2261,-2079"), ("1st Street", 33, "2237,-2141 2158,-2357 2133,-2407 2048,-2634"),
        ("2nd Street", 33, "2551,-1950 2472,-2166"), ("2nd Street", 33, "2446,-2227 2351,-2498 2264,-2733"),
        ("3rd Street", 33, "2771,-2034 2686,-2254"), ("3rd Street", 33, "2662,-2314 2573,-2546"),
        ("4th Street", 40, "3089,-1848 2983,-2121 2902,-2346"), ("4th Street", 40, "2878,-2399 2796,-2615"),
        ("5th Street", 30, "3446,-1617 3518,-1420"), ("5th Street", 33, "3314,-1935 3232,-2155 3129,-2431"),
        ("5th Street", 33, "3098,-2484 2996,-2723"), ("Park Street", 55, "3682,-1335 3577,-1643 3541,-1717 3446,-1955"),
        ("6th Street", 37, "3518,-1945 3429,-2201 3423,-2234"), ("7th Street", 46, "3941,-1552 3862,-1783 3797,-1958 3661,-2327 3616,-2405 3511,-2674"),
        ("8th Street", 45, "4151,-1578 3859,-2359"), ("Water Street", 50, "1944,-2298 2159,-2386 2474,-2511 2780,-2631 2953,-2713 3104,-2772 3209,-2806 3321,-2785 3439,-2765"),
        ("South Street", 32, "1835,-2546 2048,-2624 2264,-2720"), ("Jefferson Street", 48, "2218,-1470 2456,-1555 2658,-1636 2913,-1735 3089,-1803"),
        ("1st Street", 33, "2439,-1555 2345,-1829"), ("2nd Street", 33, "2654,-1636 2567,-1940"),
        ("3rd Street", 33, "2876,-1758 2806,-1989"), ("4th Street", 33, "3387,-1033 3203,-1549 3113,-1810"),
        ("Hedge Street", 30, "3377,-1026 3736,-1161"), ("Park Street", 48, "3758,-1163 3697,-1333 3673,-1392"),
        ("Maple Street", 30, "3683,-1334 3958,-1436 4173,-1516"), ("7th Street", 45, "3973,-1440 3932,-1575"),
        ("8th Street", 45, "4180,-1490 4147,-1584"),
        ], still={"City BIN 245671": "The Haven, built as the Christian Church", **JAIL}, drawn={48, 47, 300, 301, 239, 240, 244, 174}),
    "then-1920-hill": dict(year=1920, month="February", place="Vinegar Hill", map="map_1920_hill.json", numbers=(10,), scans="g089951920", heights="map_1920.json", quiet=True,  # quiet: one plain paint for all parts of a house
        # Block 192 of the map, as far as the far side of each old street. 4th Street is still there, so the west edge stops at its east side.
        sheets=[(10, (0.16015 * 1200 / 2150, -0.05853 * 1200 / 2150, 645.7, -775.1), "3441,1930 5200,2650 5840,4430 3541,5600")],
        area=[points("1084,-1286 1203,-1400 1323,-1504 1321,-1704 1322,-1826 1105,-1863 885,-1879")], read=points, streets=[
        ("Williams Street", 30, "1079,-1300 1193,-1410 1312,-1511"), ("3rd Street", 18, "1311,-1511 1311,-1703 1311,-1818"),
        ("Commerce Street", 33, "1311,-1818 1109,-1846 890,-1863"), ("Smith's Row", 17, "1143,-1592 1189,-1711"),
        ("a lane", 9, "1187,-1422 1145,-1575 1143,-1592"), ("a lane", 14, "1189,-1711 1300,-1703"),
        ]),
}
COURTHOUSE = "City BIN 4397378"  # drawn from its survey without the offices added later: then.mjs


def ring(points):
    return [round(v * 10) for p in points[:-1] for v in p]


def polygons(shape, least):
    return [p for p in getattr(shape, "geoms", [shape]) if p.geom_type == "Polygon" and p.area >= least]


def rings(p):
    return [ring(list(p.exterior.coords))] + [ring(list(h.coords)) for h in p.interiors if Polygon(h).area > 20]


tiles = json.load(open(DATA / "walk/manifest.json"))["tiles"]
for name, scene in SCENES.items():
    if not (HERE / scene["map"]).exists():
        sys.exit(f"build/{scene['map']} is missing.")
    # ---------- the map's buildings ----------
    source = json.load(open(HERE / scene["map"]))
    AREA, STILL, DRAWN = Polygon(scene["area"][0], scene["area"][1:]), scene.get("still", {}), scene.get("drawn", set())
    parts = source["buildings"]
    shapes = [Polygon(np.array(b["ring"]).reshape(-1, 2) / 10).buffer(0) for b in parts]
    # Neighbours keep one shared wall while the steps of the trace are smoothed away, to about a foot.
    tree = STRtree(shapes)
    for k, s in enumerate(shapes):
        for j in tree.query(s):
            if j < k and shapes[j].intersection(shapes[k]).area > 0.01:
                shapes[k] = shapes[k].difference(shapes[j])
    shapes = [max(polygons(s, 0), key=lambda p: p.area) for s in shapes]
    shapes = list(shapely.coverage_simplify(np.array(shapes), 1.5))

    today = {}
    west, south, east, north = AREA.bounds
    packs = {}
    for t in tiles:
        i, j = t["tile"]
        if west - 1000 < i * 1000 < east and south - 1000 < j * 1000 < north:
            pack = packs.setdefault(t["file"], json.load(open(DATA / "walk" / t["file"])))
            for b in pack[f"{i}_{j}"]["b"]:
                today[b[0]] = (b, unary_union([Polygon(np.array(r[0]).reshape(-1, 2) / 10).buffer(0) for r in b[5]]))
    still = {row: g for row, (b, g) in today.items() if b[1] in STILL}
    if len(still) != len(STILL):
        sys.exit("A building that stands since 1907 has another number now: " + str(STILL))
    hide = sorted(row for row, (b, g) in today.items() if row not in still and g.intersection(AREA).area > 0.3 * g.area)
    staying = unary_union([g for row, (b, g) in today.items() if row not in hide and g.intersects(AREA)])

    inside = [k for k, s in enumerate(shapes) if parts[k]["id"] not in DRAWN and AREA.contains(s.representative_point()) and s.intersection(staying).area < 0.15 * s.area]
    # What a floor of a shop was on this map: the middle of the printed heights, by the number of floors.
    printed = {}
    for b in json.load(open(HERE / scene.get("heights", scene["map"])))["buildings"]:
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
        trimmed = Polygon(unspike(list(shapely.geometry.polygon.orient(s).exterior.coords)[:-1]))
        if trimmed.is_valid and trimmed.area > 0.85 * s.area:
            s = trimmed
        kind = then_kind(b, s.area)
        kinds[kind] += 1
        rows.append({"id": b["id"], "kind": kind, "floors": b["floors"], "material": b["material"], "read": b["read"], "ring": ring(list(shapely.geometry.polygon.orient(s).exterior.coords)),
                     **({"feet": b["feet"], "printed": 1} if b.get("feet") else {"feet": then_height(b, kind, printed)}),
                     **{key: b[key] for key in ("use", "name", "number", "doubt", "basement", "as_tall_as") if b.get(key)}, **({"house": b["group"]} if scene.get("quiet") else {}), **({"sign": sign} if (sign := then_sign(b.get("use", ""), kind)) else {})})
    if bool(court_parts) != ("court" in scene):
        sys.exit("The courthouse is missing from the map's buildings.")

    # Which sheet a building is on: the sheets as build/old_map.py lays them.
    sheets = []
    for number, (a, c, e, f), keep in scene["sheets"]:
        if number in scene["numbers"]:
            sheets.append((number, Polygon([(a * u + c * v + e, c * u - a * v + f) for u, v in ([float(q) * 2150 / 1200 for q in p.split(",")] for p in keep.split())])))
    for r in rows:
        p = Point(np.array(r["ring"]).reshape(-1, 2).mean(0) / 10)
        r["sheet"] = min(sheets, key=lambda s: s[1].distance(p))[0]

    # ---------- the streets ----------
    solid = unary_union([shapes[k] for k in inside] + list(still.values()))
    lanes = {}
    for street, width, text in scene["streets"]:
        lanes.setdefault(street, []).append((LineString(scene["read"](text)), width))
    lots = unary_union([l.buffer(w / 2, cap_style="flat", join_style="mitre") for v in lanes.values() for l, w in v]).intersection(AREA)
    way = unary_union([l.buffer(w / 2 - (10 if w > 45 else 7 if w > 24 else 0), cap_style="flat", join_style="mitre") for v in lanes.values() for l, w in v]).intersection(AREA).difference(solid.buffer(3))
    way = way.buffer(-2).buffer(4, join_style="mitre").buffer(-2).simplify(0.5)
    shops = unary_union([shapes[k] for k in inside if then_kind(parts[k], shapes[k].area) in ("shop", "workplace")])
    walk = lots.union(shops.buffer(9).intersection(lots.buffer(14))).intersection(AREA).difference(way).difference(solid).buffer(-0.5).buffer(0.5).simplify(0.4)
    # A corner left over between streets that meet is part of them, not a lot.
    spare = [p for p in polygons(AREA.difference(way.union(walk)).difference(solid), 1) if p.area < 4000 and p.exterior.intersection(way.union(walk).buffer(0.5)).length > 0.85 * p.length]
    way = unary_union([way, *(p.buffer(0.3) for p in spare)]).difference(walk)


    doc = {
        **{k: scene[k] for k in ("year", "month", "place")}, "source": source["map"],
        "sheets": {str(n): f"https://www.loc.gov/resource/g3884cm.g3884cm_{scene['scans']}/?sp={n}" for n in scene["numbers"]},
        "area": rings(AREA), "hide_rows": hide, "still": {str(r): STILL[today[r][0][1]] for r in still},
        **({"courthouse": {"sheet": scene["court"], "ring": ring(list(shapely.geometry.polygon.orient(max(polygons(unary_union([s.buffer(0.5, join_style="mitre") for s in court_parts]).simplify(0.5), 0), key=lambda p: p.area)).exterior.coords))}} if court_parts else {}),
        "floor_feet": {str(f): v for f, v in sorted(printed.items())},
        "streets": {"way": [rings(p) for p in polygons(way, 60)], "walk": [rings(p) for p in polygons(walk, 25)], "lots": [r for p in polygons(lots.buffer(8).simplify(1), 0) for r in rings(p)]},
        "buildings": rows,
    }
    if re.search(r"negro|colou?red|chinese", json.dumps(doc), re.I):
        sys.exit("A word for race or ethnicity is in the data. Take it out of build/" + scene["map"])
    (DATA / f"walk/{name}.json").write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")) + "\n")
    print(f"{name}: {len(rows)} buildings, {len(hide)} of today's left out, {len(still)} that still stand; {dict(kinds)}; printed heights by floors {printed}; "
          f"{sum(1 for r in rows if r['read'] == 'guess')} with a guessed number of floors, {sum(1 for r in rows if r.get('printed'))} with a printed height")
    if "--picture" in sys.argv:  # a plan to look at, in this folder
        from PIL import Image, ImageDraw
        k = 1.0
        im = Image.new("RGB", (int((east - west) * k) + 20, int((north - south) * k) + 20), "white")
        d = ImageDraw.Draw(im)
        px = lambda r: [((r[i] / 10 - west) * k + 10, (north - r[i + 1] / 10) * k + 10) for i in range(0, len(r), 2)]
        for n, r in enumerate(doc["area"]): d.polygon(px(r), fill=(225, 232, 210) if n == 0 else "white")
        for p in doc["streets"]["walk"]: [d.polygon(px(r), fill=(215, 170, 150) if n == 0 else (225, 232, 210)) for n, r in enumerate(p)]
        for p in doc["streets"]["way"]: [d.polygon(px(r), fill=(190, 175, 145) if n == 0 else (225, 232, 210)) for n, r in enumerate(p)]
        for r in rows: d.polygon(px(r["ring"]), fill={"porch": (255, 255, 200), "house": (240, 220, 120), "shop": (230, 130, 130), "church": (150, 120, 220), "workplace": (200, 90, 90), "industrial": (160, 160, 180), "outbuilding": (210, 200, 160)}[r["kind"]], outline=(60, 60, 60))
        if court_parts: d.polygon(px(doc["courthouse"]["ring"]), fill=(90, 90, 200))
        for g in still.values(): d.polygon([((x - west) * k + 10, (north - y) * k + 10) for x, y in g.exterior.coords], outline="blue", width=3)
        im.save(f"{sys.argv[sys.argv.index('--picture') + 1]}/{name}.png")
