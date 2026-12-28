"""Facts for the building cards, per parcel: python3 build/parcel_facts.py <raw> data

Reads the City layers that build/fetch_city.py saves and writes data/walk/parcel-facts.json, keyed by the
parcel's GPIN. Everything is the City's record. Permit descriptions can hold people's names, so only the
type, status, date and number of building work are kept.
"""
import collections, datetime, json, re, sys
from pathlib import Path
import shapely
from shapely.geometry import Point, Polygon
from shapely.ops import unary_union

SRC, OUT = Path(sys.argv[1]) / "city", Path(sys.argv[2])
WORK = {"BLDG": "Building", "PLUMB": "Plumbing", "ELEC": "Electrical", "MECH": "Mechanical", "GAS": "Gas", "DEMO": "Demolition"}


def load(name):
    return json.load(open(SRC / f"{name}.json"))


def shape(f):
    g = f.get("geometry") or {}
    if "x" in g:
        return Point(g["x"], g["y"])
    out = Polygon()
    for r in g.get("rings", []):
        if len(r) >= 4:
            out = out.symmetric_difference(shapely.make_valid(Polygon(r)))
    return out


parts = collections.defaultdict(list)
for f in load("parcels"):
    g = shape(f)
    if not g.is_empty and f["attributes"]["GPIN"] is not None:
        parts[str(f["attributes"]["GPIN"])].append(g)
P = {k: unary_union(v) for k, v in parts.items()}
keys = list(P)
shapes = [P[k] for k in keys]
tree = shapely.STRtree(shapes)
inside = [g.representative_point() for g in shapes]
facts = {k: {} for k in keys}

base = collections.defaultdict(list)
gpin = {}
for f in load("base"):
    a = f["attributes"]
    base[str(a["GPIN"])].append(a)
    gpin[str(a["ParcelNumber"])] = str(a["GPIN"])
for k, rows in base.items():
    zones = sorted({r["Zone"].strip() for r in rows if (r["Zone"] or "").strip()})
    if k in facts and zones:
        facts[k]["zone"] = ", ".join(zones)


def areas(name, field, key):
    """Give each parcel the name of the area its inside point falls in."""
    fs = load(name)
    t = shapely.STRtree([shape(f) for f in fs])
    for i, j in zip(*t.query(inside, "within")):
        facts[keys[i]][key] = fs[j]["attributes"][field].strip()


areas("neighborhoods", "NAME", "hood")
areas("schools", "ZONE", "school")
areas("precincts", "PrecinctName", "precinct")
areas("adc", "NAME", "adc")
areas("conservation", "NAME", "conservation")
areas("corridors", "NAME", "corridor")
for k in facts:
    if "adc" in facts[k]:
        facts[k]["adc"] = re.sub(r"\s+ADC District$", "", facts[k]["adc"])
    if "conservation" in facts[k]:
        facts[k]["conservation"] = re.sub(r"\s+(Historic )?Conservation District$", "", facts[k]["conservation"])

for f in load("protected"):
    if (f["attributes"]["IsDemolished"] or "").strip():
        continue
    g = shape(f)
    for i in tree.query(g, "intersects"):
        if shapes[i].intersection(g).area > 0.5 * min(shapes[i].area, g.area):
            facts[keys[i]]["protected"] = 1

# Flood areas: the share of the parcel the mapped area covers. Under 1% is a boundary mismatch.
for name, key in (("flood500", "flood500"), ("flood100", "flood100")):
    fs = [g for g in map(shape, load(name)) if not g.is_empty]
    t = shapely.STRtree(fs)
    for i, g in enumerate(shapes):
        hit = t.query(g, "intersects")
        if len(hit):
            pct = 100 * unary_union([fs[j] for j in hit]).intersection(g).area / g.area
            if pct >= 1:
                facts[keys[i]][key] = round(pct)

for f in load("canopy"):
    k = gpin.get(str(f["attributes"]["ParcelNumb"]))
    if k in facts and f["attributes"]["CanopyPct"] is not None:
        facts[k]["canopy"] = round(f["attributes"]["CanopyPct"])

kwh = collections.Counter()
for f in load("solar"):
    g = shape(f)
    if g.is_empty or not f["attributes"]["ProjectedAnnualKWH"]:
        continue
    for i in tree.query(g.representative_point(), "within"):
        kwh[keys[i]] += f["attributes"]["ProjectedAnnualKWH"]
for k, v in kwh.items():
    facts[k]["solar"] = round(v / 100) * 100

for f in load("leed") + load("energystar"):
    g = shape(f)
    a = f["attributes"]
    for i in tree.query(g, "within") if not g.is_empty else ():
        facts[keys[i]].setdefault("green", []).append([" ".join(a["Entry"].split()), a["Certification"].strip()])

permits, latest = collections.defaultdict(list), 0
for f in load("permits"):
    a = f["attributes"]
    k = gpin.get(str(a["ParcelNo"]))
    m = re.match(r"(?:[RC]-)(\w+)$", a["PermitType"] or "")
    latest = max(latest, a["AppliedDate"] or 0)
    if k in facts and m and m.group(1) in WORK and a["Status"] != "CANCELLED" and a["AppliedDate"]:
        permits[k].append((a["AppliedDate"], WORK[m.group(1)], a["Status"], a["PermitNumber"]))
day = lambda ms: datetime.datetime.fromtimestamp(ms / 1000, datetime.timezone.utc).strftime("%Y-%m-%d")  # noqa: E731
for k, rows in permits.items():
    rows.sort(reverse=True)
    facts[k]["permits"] = [len(rows), [[w, s.capitalize() if s != "ISSUE" else "Issued", day(d), n] for d, w, s, n in rows[:3]]]

doc = dict(schema=1, source="City of Charlottesville Open Data (CC BY 4.0)", permits_to=day(latest), parcels={k: v for k, v in sorted(facts.items()) if v})
path = OUT / "walk/parcel-facts.json"
path.write_text(json.dumps(doc, separators=(",", ":"), ensure_ascii=False))
print("parcels", len(doc["parcels"]), "of", len(P), "bytes", path.stat().st_size)
print({k: sum(k in v for v in facts.values()) for k in ("zone", "hood", "school", "precinct", "adc", "conservation", "corridor", "protected", "flood100", "flood500", "canopy", "solar", "green", "permits")})
