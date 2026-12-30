"""Street closures and City works that are on now or coming up: python3 build/closures.py data/maplayers/closures.json

.github/workflows/closures.yml runs this every day, so it uses nothing but Python itself. It reads two City layers and
writes {read, closures, works, rows}, where a row is [key, [ring, ...], words, first day, last day]: key 0 is a closure
and 2 is a City project. The viewer (maplayers.mjs) compares the days with today and shows a closure that has not
started as key 1.

The City's titles hold the names of permit holders and of its own staff ("Ivy Road - Purcell"), so no title is ever
asked for, and neither is a contact, a contractor, a budget or a comment.
"""
import datetime, json, re, sys, time, urllib.parse, urllib.request
from zoneinfo import ZoneInfo

URL = "https://gisweb.charlottesville.org/arcgis/rest/services/OpenData_1/MapServer/{}/query"
FIELDS = "PROJECT_TYPE,PROJECT_STATUS,CLOSURE_TYPE,LOCATION,DATE_START,DATE_COMPLETE"
ORIGIN, HERE = (11486000, 3901000), ZoneInfo("America/New_York")
WORKS = {"Water Utility Improvement": "Water main work", "Sanitary Sewer Utility Improvement": "Sewer work", "Stormwater Utility Improvement": "Storm drain work", "Gas Main Installation": "Gas main work",
         "Street Resurfacing": "Street resurfacing", "Sidewalk Hazard Repair": "Sidewalk repair", "Sidewalk Improvement": "Sidewalk work", "Neighborhood Drainage": "Drainage work",
         "Transportation Projects": "Street project", "Bicycle, Pedestrian, and Trails Projects": "Walking, biking or trail project", "Park Renovations": "Park work",
         "Facility Construction/Renovation-Schools": "School building work", "Facility Construction/Renovation-City Government": "City building work"}


def ask(layer, **q):
    q = {"where": "1=1", "f": "json", **q}
    for k in range(4):
        try:
            with urllib.request.urlopen(URL.format(layer), urllib.parse.urlencode(q).encode(), timeout=60) as r:
                d = json.load(r)
            if "error" in d:
                raise OSError(d["error"])
            return d
        except (OSError, ValueError) as e:
            err = e
            time.sleep(5 * (k + 1))
    raise SystemExit(f"The City's service did not answer: {err}")


def day(ms):
    return datetime.datetime.fromtimestamp(ms / 1000, HERE).date()


def said(d):
    return f"{d:%B} {d.day}, {d.year}"


def ring(points):
    """[x, y, dx, dy, ...] in whole feet from the walk's origin."""
    out, last = [], None
    for x, y in points:
        p = (round(x - ORIGIN[0]), round(y - ORIGIN[1]))
        if p != last:
            out += [p[0], p[1]] if last is None else [p[0] - last[0], p[1] - last[1]]
            last = p
    return out


def rows(layer, where, key, words, today):
    out = {}
    d = ask(layer, where=f"({where}) AND DATE_COMPLETE >= DATE '{today - datetime.timedelta(1)}'", outFields=FIELDS, outSR=2284, returnGeometry="true", geometryPrecision=1)
    if d.get("exceededTransferLimit"):
        raise SystemExit("The City's service cut its answer short, so nothing was written")
    for f in d["features"]:
        a, rings = f["attributes"], [r for r in map(ring, f.get("geometry", {}).get("rings", [])) if len(r) >= 6]
        if not rings or not a["DATE_START"] or day(a["DATE_COMPLETE"]) < today:
            continue
        a["LOCATION"] = " ".join((a["LOCATION"] or "").split())
        first, last = day(a["DATE_START"]), day(a["DATE_COMPLETE"])
        text = f"{words(a)}{': ' + a['LOCATION'] if a['LOCATION'] else ''}. {said(first)} to {said(last)}"
        # One permit is often drawn as several pieces, and some pieces are in the table twice: drawn twice, they would cancel out.
        pieces = out.setdefault((text, str(first), str(last)), [])
        pieces.extend(r for r in rings if r not in pieces)
    return [[key, r, *k] for k, r in sorted(out.items(), key=lambda i: i[0][1:])]


def closed(a):
    parts = [p.lower() for p in ("Street", "Sidewalk", "Parking") if re.search(p, a["CLOSURE_TYPE"] or "")]
    parts = [{"parking": "parking spaces"}.get(p, p) for p in parts]
    return ((", ".join(parts[:-1]) + " and " if parts[1:] else "") + parts[-1] if parts else "street or sidewalk").capitalize() + " closed, all or in part"


if __name__ == "__main__":
    today = datetime.datetime.now(HERE).date()
    total = ask(38, returnCountOnly="true")["count"]
    if total < 1500:  # 2,226 on 2026-12-30: a sudden drop is a fault, not good news
        raise SystemExit(f"The City lists only {total} closure permits, so nothing was written")
    closures = rows(38, "PROJECT_STATUS = 'Approved'", 0, closed, today)
    works = rows(1, "PROJECT_STATUS IN ('Active', 'Future') AND PROJECT_TYPE <> 'Street or Sidewalk Closure'", 2, lambda a: WORKS.get(a["PROJECT_TYPE"], "City work"), today)
    with open(sys.argv[1], "w") as f:
        json.dump(dict(read=str(today), closures=len(closures), works=len(works), rows=closures + works), f, separators=(",", ":"))
    print(f"{today}: {len(closures)} closures and {len(works)} City works on now or coming up")
    for r in closures + works:
        print(" ", r[2])
