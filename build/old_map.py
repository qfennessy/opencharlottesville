"""The fire insurance map of October 1907, laid on the walk's grid: python3 build/old_map.py raw data

Downloads 19 sheets of the Sanborn map from the Library of Congress into <raw>/sanborn1907/ (once), cuts off their
margins, joins them, and writes data/oldmap/1907/: index.json and square WebP pictures in five sizes. The Library
says the maps are in the public domain and free to use. The map itself is not changed, retouched or relabelled.

SHEETS says where each sheet goes. The numbers were found in two steps: today's street crossings gave a first
place, then the sheet was moved, turned and sized until its buildings best covered today's outlines of buildings
that the assessor dates before 1908 (at the University, all of today's outlines). Sheet 1 is the index, and sheets
20 and 22 to 27 (pieces of Rose Hill, Fifeville and places out of town) are not placed.
"""
import json, sys, time, urllib.request
from pathlib import Path
from PIL import Image, ImageDraw

RAW, OUT = Path(sys.argv[1]) / "sanborn1907", Path(sys.argv[2]) / "oldmap" / "1907"
SHEET = "https://tile.loc.gov/image-services/iiif/service:gmd:gmd388m:g3884m:g3884cm:g3884cm_g089951907:08995_1907-00{:02}/full/pct:33.333/0/default.jpg"
BOX = (-5632, -5632, 6656, 1024)  # west, south, east, north, in feet on the walk's grid
SIDE, SIZES = 512, (0.5, 1, 2, 4, 8)  # pixels along a picture, and feet to a pixel in each size
# Bottom to top: sheet, place, and the part to keep. The place (a, b, c, d) puts pixel (u, v) of the picture
# at x = a u + b v + c, y = b u - a v + d. The part to keep is a ring on a sheet drawn 1200 wide.
SHEETS = [
    (21, (0.92523, -0.39761, -4646.0, 1026.5), "30,15 1175,15 1175,1395 30,1395"),
    (15, (0.43774, -0.26410, 2809.0, -3031.5), "20,20 1180,20 1180,1395 15,1395"),
    (16, (0.25986, 0.43877, 3018.4, -4625.9), "15,50 800,50 815,20 1180,20 1180,1395 15,1395"),
    (19, (0.44821, -0.24517, 5377.0, -702.9), "20,20 1180,20 1180,700 1080,700 847,862 847,1395 345,1395 345,1225 60,1352 25,1180"),
    (7, (0.48838, -0.15232, 167.2, -659.7), "88,1368 88,860 20,560 200,330 560,20 640,20 650,95 1133,95 1133,1368"),
    (8, (0.15680, 0.48636, -1347.7, -1552.3), "62,15 1175,15 1175,1378 62,1378"),
    (9, (0.13922, 0.49110, -2522.7, -1558.2), "15,53 1180,53 1180,1395 392,1395 392,1300 15,1300"),
    (10, (0.46937, -0.20300, -2898.3, 67.3), "30,20 925,20 1012,560 1082,1072 1175,1055 1175,1395 40,1395"),
    (14, (0.48284, -0.16997, -1334.6, -1425.4), "58,108 700,45 1170,25 1170,700 1145,977 1040,1395 55,1395 55,978"),
    (13, (0.48713, -0.14790, -532.5, -1723.7), "45,28 1165,28 1140,250 1027,865 965,1395 45,1395 195,812 200,700 45,700"),
    (12, (0.46741, -0.20283, 342.5, -1912.7), "210,80 1015,20 1008,957 993,1330 122,1335 150,960"),
    (11, (0.46495, -0.21345, 1144.1, -2164.6), "95,62 845,48 1115,58 1105,330 1070,1055 1060,1390 117,1395 117,700"),
    (6, (0.14638, 0.48875, 684.6, -2268.9), "134,67 1100,67 990,440 965,640 1000,790 1180,740 1180,860 1040,960 1020,1345 75,1325 115,1000 170,800 250,640 150,540 134,300"),
    (18, (0.45118, -0.23715, 5059.1, -1786.6), "50,20 1180,20 1180,373 915,373 915,787 728,787 728,1122 1180,1122 1180,1395 48,1395 48,1269 55,789 62,240"),
    (17, (0.44829, -0.24600, 4206.9, -1326.5), "45,20 1165,20 1125,440 1120,690 1118,783 1113,1267 1113,1395 210,1395 205,1269 137,810 117,612 61,205"),
    (5, (0.47570, -0.18828, 2227.1, -484.3), "55,68 1156,68 1158,1333 425,1342 50,1320"),
    (3, (0.18069, 0.47823, 2699.2, -2061.2), "83,57 1175,57 1175,1296 83,1296"),
    (2, (0.47522, -0.18854, 2969.3, -2023.1), "58,57 1180,75 1180,1240 1010,1390 590,1365 600,1293 58,1293"),
    (4, (0.47671, -0.18421, 2097.7, -1652.7), "80,84 1088,93 1088,1318 325,1316 335,1019 80,1013"),
]

RAW.mkdir(parents=True, exist_ok=True)
sheets = []
for number, place, ring in SHEETS:
    f = RAW / f"s{number:02}.jpg"
    if not f.exists():
        request = urllib.request.Request(SHEET.format(number), headers={"User-Agent": "open-city-walk-build/1.0"})
        data = urllib.request.urlopen(request, timeout=90).read()
        if data[:2] != b"\xff\xd8":
            sys.exit(f"sheet {number}: the Library sent something that is not a picture. Try again later.")
        f.write_bytes(data)
        time.sleep(1)
    picture = Image.open(f).convert("RGB")
    keep, k = Image.new("L", picture.size), picture.width / 1200
    ImageDraw.Draw(keep).polygon([tuple(float(v) * k for v in p.split(",")) for p in ring.split()], fill=255)
    picture.putalpha(keep)
    sheets.append((place, picture))

fine = SIZES[0]
whole = Image.new("RGBA", (int((BOX[2] - BOX[0]) / fine), int((BOX[3] - BOX[1]) / fine)))
for (a, b, c, d), picture in sheets:
    q, x, y = a * a + b * b, BOX[0] - c, BOX[3] - d
    whole.alpha_composite(picture.transform(whole.size, Image.AFFINE, (
        a * fine / q, -b * fine / q, (a * x + b * y) / q, b * fine / q, a * fine / q, (b * x - a * y) / q), Image.BICUBIC))

OUT.mkdir(parents=True, exist_ok=True)
for f in OUT.glob("*.webp"):
    f.unlink()
levels, total = [], 0
for n, feet in enumerate(SIZES):
    level = whole if n == 0 else whole.resize((int(whole.width * fine / feet), int(whole.height * fine / feet)), Image.LANCZOS, reducing_gap=3)
    names = []
    for row in range(-(-level.height // SIDE)):
        for col in range(-(-level.width // SIDE)):
            tile = level.crop((col * SIDE, row * SIDE, (col + 1) * SIDE, (row + 1) * SIDE))
            if tile.getchannel("A").getextrema()[1] == 0:
                continue
            f = OUT / f"{n}-{col}-{row}.webp"
            tile.save(f, quality=58, alpha_quality=60, method=6)
            total += f.stat().st_size
            names.append(f"{col}-{row}")
    levels.append(dict(feet=feet, tiles=names))
(OUT / "index.json").write_text(json.dumps(dict(
    schema=1, source="Sanborn Map Company, Insurance Maps of Charlottesville, October 1907. Library of Congress, Geography and Map Division, Sanborn Maps Collection (public domain)",
    grid="feet from the origin. The picture n-col-row.webp of levels[n] starts at west + col * side * feet, north - row * side * feet",
    west=BOX[0], north=BOX[3], side=SIDE, levels=levels), separators=(",", ":")))
print(sum(len(v["tiles"]) for v in levels), "pictures,", round(total / 1e6, 1), "MB")
