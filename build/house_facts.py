"""Rooms, City value by year and past sales for the building cards: python3 build/house_facts.py <raw> data

Reads the assessor's tables that build/fetch_city.py saves and writes data/walk/homes/<n>.json, 64 small files, with a
parcel in the file of its GPIN divided by 64. A card asks for one file when it opens. Each parcel holds:
  home:  [bedrooms, full baths, half baths, all rooms, finished sq ft, basement, heating, fireplaces], null where not recorded.
         Left out when the parcel has more than one home on record; "homes" then says how many.
  lot:   the lot in square feet
  value: [first year, hundreds of dollars for each year, ...], null for a year with no record
  split: the newest value as [land, buildings], in hundreds of dollars
  sales: [date or null, dollars or null, parcels sold together at that price], newest first
  units: how many separately owned units share the outline, such as condominiums. Then nothing else is given, so no
         unit's rooms, value or sale can pass for the building's.
The tables hold no owner's name, and the deed book numbers are not downloaded.
"""
import collections, datetime, json, sys
from pathlib import Path

RAW, OUT = Path(sys.argv[1]) / "city", Path(sys.argv[2]) / "walk/homes"
FILES = 64
load = lambda name: [f["attributes"] for f in json.load(open(RAW / f"{name}.json"))]  # noqa: E731


def number(v, least=0):
    try:
        n = float(v)
    except (TypeError, ValueError):
        return None
    return int(n) if n >= least else None


def words(v):
    v = " ".join((v or "").split())
    return None if v in ("", "No data", "No dat", "N/A") else v


parcels = collections.defaultdict(set)
for a in load("base"):
    if a["GPIN"] is not None:
        parcels[str(a["GPIN"])].add(a["ParcelNumber"])
shared = collections.Counter(p for v in parcels.values() for p in v)
one = {next(iter(v)): k for k, v in parcels.items() if len(v) == 1 and shared[next(iter(v))] == 1}
facts = collections.defaultdict(dict)
for k, v in parcels.items():
    if len(v) > 1:
        facts[k]["units"] = len(v)

homes = collections.defaultdict(list)
for a in load("homes"):
    row = [number(a["Bedrooms"], 1), number(a["FullBathrooms"]), number(a["HalfBathrooms"]), number(a["TotalRooms"], 1), number(a["SquareFootageFinishedLiving"], 100),
           words(a["BasementType"]), words(a["Heating"]), number(a["Fireplace"])]
    if a["ParcelNumber"] in one and (row[0] or row[3] or row[4]):
        homes[one[a["ParcelNumber"]]].append(row)
for k, rows in homes.items():
    facts[k].update({"home": rows[0]} if len(rows) == 1 else {"homes": len(rows)})

for a in load("lots"):
    if a["ParcelNumber"] in one and (a["LOTSQFT"] or 0) > 1:
        facts[one[a["ParcelNumber"]]]["lot"] = round(a["LOTSQFT"])

years = collections.defaultdict(dict)
for a in load("assessed"):
    if a["ParcelNumber"] in one and a["TotalValue"] is not None:
        years[one[a["ParcelNumber"]]][int(a["TaxYear"])] = a
newest = max(y for v in years.values() for y in v)
for k, v in years.items():
    first, last = min(v), max(v)
    if last < newest:
        continue  # a parcel no longer assessed
    facts[k]["value"] = [first] + [round(v[y]["TotalValue"] / 100) if y in v else None for y in range(first, last + 1)]
    facts[k]["split"] = [None if v[last][f] is None else round(v[last][f] / 100) for f in ("LandValue", "ImprovementValue")]

day = lambda ms: datetime.datetime.fromtimestamp(ms / 1000, datetime.timezone.utc).date().isoformat()  # noqa: E731
sales = {(a["ParcelNumber"], a["SaleDate"], a["SaleAmount"]) for a in load("sales")}
together = collections.Counter((d, v) for _, d, v in sales if v and v >= 1000)
latest = max(d for _, d, _ in sales if d)
for p, d, v in sorted(sales, key=lambda r: (r[1] is None, -(r[1] or 0), -(r[2] or 0))):
    if p in one:
        # 1900 stands for a date nobody recorded.
        facts[one[p]].setdefault("sales", []).append([day(d) if d and d > -2.2e12 else None, None if v is None else round(v), together.get((d, v), 1)])

OUT.mkdir(parents=True, exist_ok=True)
for f in OUT.glob("*.json"):
    f.unlink()
read = datetime.date.fromtimestamp((RAW / "sales.json").stat().st_mtime).isoformat()
total = 0
for n in range(FILES):
    part = {k: v for k, v in sorted(facts.items()) if int(k) % FILES == n}
    path = OUT / f"{n}.json"
    path.write_text(json.dumps(dict(read=read, sales_to=day(latest), parcels=part), separators=(",", ":")))
    total += path.stat().st_size
print(len(facts), "parcels;", {k: sum(k in v for v in facts.values()) for k in ("home", "homes", "lot", "value", "sales", "units")}, "newest year", newest, "sales to", day(latest), total, "bytes")
