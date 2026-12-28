"""The City's 2023 sidewalk survey, for the walk: python3 build/sidewalk_survey.py raw data

Reads <raw>/city/ramps.json and sidewalkpoints.json (build/fetch_city.py) and writes data/walk/sidewalk-survey.json.
Values are kept as the City wrote them, in one list, and each row holds positions in it. Rows start with x and y
in tenths of a foot on the walk's grid. The surveyor's name is never downloaded.
"""
import datetime, json, sys
from pathlib import Path

RAW, OUT = Path(sys.argv[1]), Path(sys.argv[2])
ORIGIN = (11486000, 3901000)
RAMP = ["RunningSlope", "CrossSlope", "CounterSlope", "FlushTransition", "Landing4x4", "DetWarn", "Ponding", "TripHazardsPresent", "Replace", "Inaccessible"]
POINT = ["Condition", "TreesAffectingSidewalk", "Width", "Length"]

values, index, days = [], {}, []


def code(v):
    if v not in index:
        index[v] = len(values)
        values.append(v)
    return index[v]


def rows(name, fields):
    out = []
    for f in json.loads((RAW / "city" / f"{name}.json").read_text()):
        a, g = f["attributes"], f["geometry"]
        days.append(datetime.datetime.fromtimestamp(a["CreationDate"] / 1000, datetime.timezone.utc).date().isoformat())
        out.append([round((g["x"] - ORIGIN[0]) * 10), round((g["y"] - ORIGIN[1]) * 10)] + [code(a[k]) for k in fields])
    return sorted(out)


ramps, points = rows("ramps", RAMP), rows("sidewalkpoints", POINT)
doc = dict(schema=1, source="City of Charlottesville, ADA Curb Ramps and ADA Sidewalk Conditions", surveyed=[min(days), max(days)],
           ramp_fields=RAMP, point_fields=POINT, values=values, ramps=ramps, points=points)
(OUT / "walk" / "sidewalk-survey.json").write_text(json.dumps(doc, separators=(",", ":")))
print(len(ramps), "ramps,", len(points), "sidewalk points,", doc["surveyed"])
