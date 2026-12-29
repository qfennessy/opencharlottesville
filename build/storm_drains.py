"""The City's storm drains, for the walk: python3 build/storm_drains.py raw data

Reads <raw>/city/storm.json (build/fetch_city.py) and writes data/city/storm-drains.json: the inlets in use, where
rain runs off the street into the storm pipes. Manholes, junction boxes and outfalls are left out. Values are kept
as the City wrote them, in one list, and each row holds positions in it. Rows start with x and y in tenths of a
foot on the walk's grid. The layer's staff names, notes and contractor comments are never downloaded.
"""
import json, sys
from pathlib import Path

RAW, OUT = Path(sys.argv[1]), Path(sys.argv[2])
ORIGIN = (11486000, 3901000)
FIELDS = ["VDOTDIClass", "Size", "Depth", "Material", "DrainageBasin", "XYSource"]

values, index, rows = [], {}, []


def code(v):
    v = v.strip() if isinstance(v, str) else round(v, 1) if v else None  # a depth of 0 is a blank
    v = {"": None, "None": None, "Nyoplast": "Nyloplast"}.get(v, v)
    if v not in index:
        index[v] = len(values)
        values.append(v)
    return index[v]


for f in json.loads((RAW / "city" / "storm.json").read_text()):
    a, g = f["attributes"], f.get("geometry")
    if g and a["Type"] == "IN" and a["Status"] == "LIVE":
        rows.append([round((g["x"] - ORIGIN[0]) * 10), round((g["y"] - ORIGIN[1]) * 10)] + [code(a[k]) for k in FIELDS])
rows.sort()
(OUT / "city" / "storm-drains.json").write_text(json.dumps(dict(
    schema=1, source="City of Charlottesville, Storm Structure Point (CC BY 4.0)", fields=FIELDS, values=values, rows=rows), separators=(",", ":")))
print(len(rows), "storm drains;", ", ".join(f"{k} {sum(values[r[i + 2]] is not None for r in rows)}" for i, k in enumerate(FIELDS)))
