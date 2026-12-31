"""The schools OpenStreetMap maps, for the distance from a home (Find homes): python3 build/schools.py <raw> data

Reads the extract of OpenStreetMap that build_data.py reads (<raw>/osm.json, or the saved copy in build/saved) and writes
data/walk/schools.json: the name and the mapped outline or point of each named school. Nothing else from the tags is kept,
and no school is rated or ranked. Coordinates are tenths of a foot from the origin.
"""
import gzip, json, sys
from pathlib import Path

import pyproj

raw, out = Path(sys.argv[1]) / "osm.json", Path(sys.argv[2])
saved = Path(__file__).parent / "saved/osm.json.gz"
doc = json.load(open(raw) if raw.exists() else gzip.open(saved))
origin = json.load(open(out / "walk/manifest.json"))["origin"]
to_sp = pyproj.Transformer.from_crs(4326, 2284, always_xy=True).transform


def feet(lon, lat):
    x, y = to_sp(lon, lat)
    return [round((x - origin[0]) * 10), round((y - origin[1]) * 10)]


schools = []
for e in doc["elements"]:
    tags = e.get("tags", {})
    if tags.get("amenity") != "school" or not tags.get("name"):
        continue
    points = [e] if e["type"] == "node" else e.get("geometry") or [p for m in e.get("members", []) if m.get("role") != "inner" for p in m.get("geometry", [])]
    if points:
        schools.append({"name": tags["name"], "g": [v for p in points for v in feet(p["lon"], p["lat"])]})
schools.sort(key=lambda s: s["name"])
(out / "walk/schools.json").write_text(json.dumps({"source": "OpenStreetMap contributors (ODbL 1.0)", "schools": schools}, separators=(",", ":")) + "\n")
print(len(schools), "schools")
