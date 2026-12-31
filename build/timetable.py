"""CAT's scheduled times for the card of a bus stop: python3 build/timetable.py <raw> data

Reads <raw>/gtfs.zip, Charlottesville Area Transit's published timetable, and writes data/walk/timetable.json,
which the walk loads when a stop is first tapped (charlottesville/walk/src/busstops.mjs). Nothing here is live.

  stops   stop_id: [name, east, north (whole feet from the origin), calls]
  calls   [route, toward, service, [minutes after midnight: the first, then each step]]
  service [days Monday to Sunday as 0 or 1, first day, last day], days as yyyymmdd
  from, to   the days the timetable speaks for. Outside them the walk shows no time.
"""
import collections, csv, datetime, io, json, sys, zipfile
from pathlib import Path

SCHEDULES = "https://charlottesville.gov/481/CAT-Schedules-Maps"
SIGNS = {"FSQ": "Fashion Square", "UVA": "UVA", "CHS": "Charlottesville High School", "MARTHA JEFF": "Martha Jefferson Hospital", "PVCC": "PVCC", "5TH ST STATION": "5th St Station",
         "CENTER AT BELVEDERE": "Center at Belvedere", "BARRACKS SHOPPING": "Barracks Road Shopping Center"}
# What CAT has announced that the timetable file does not hold, read on the schedules page on 2026-12-31.
# Each belongs to one file: a newer file drops them, so read the page again then.
READ_FOR = "2026-10-23"
CHANGES = [
    {"route": "9", "from": "2027-01-02", "hide": True,
     "say": "CAT sends Route 9 a new way from January 2, 2027, and this timetable is from before that. So no Route 9 time is shown from that day."},
    {"route": "10", "from": "2027-01-04", "hide": False,
     "say": "From January 4, 2027, CAT runs Route 10 every 30 minutes on weekdays from 6 to 9 a.m. and 3 to 6 p.m. This timetable is from before that, so more buses may come than are listed."},
]
# Days with no buses that the timetable file does not say (month and day). CAT's holiday list for 2025 names one.
CLOSED = ["12-25"]


def toward(headsign, route):
    """"7 FSQ" as Fashion Square."""
    words = " ".join((headsign or "").split()).removeprefix(route).strip(" -")
    return SIGNS.get(words, words.title())


def timetable(tables, made):
    """tables(name) gives the rows of one GTFS file; made is the day the file was written."""
    routes = {r["route_id"]: r for r in tables("routes")}
    trips = {t["trip_id"]: t for t in tables("trips")}
    calendar = {c["service_id"]: c for c in tables("calendar")}
    assert not tables("calendar_dates"), "the timetable has exceptions by date now: read them here and in bustimes.mjs"
    calls = collections.defaultdict(list)
    for r in tables("stop_times"):
        calls[r["trip_id"]].append(r)
    route_ids, signs, services, leaves = [], [], [], collections.defaultdict(lambda: collections.defaultdict(set))

    def place(values, v):
        if v not in values:
            values.append(v)
        return values.index(v)
    order = lambda r: int(r["route_sort_order"] or 99)  # noqa: E731
    for r in sorted(routes.values(), key=order):
        route_ids.append(r["route_id"])
    for trip, rows in calls.items():
        rows.sort(key=lambda r: int(r["stop_sequence"]))
        t = trips[trip]
        short = routes[t["route_id"]]["route_short_name"]
        for r in rows[:-1]:  # nobody boards at the last stop
            h, m = map(int, r["departure_time"].split(":")[:2])
            key = (route_ids.index(t["route_id"]), place(signs, toward(r["stop_headsign"], short)), place(services, t["service_id"]))
            leaves[r["stop_id"]][key].add(h * 60 + m)
    used = [calendar[s] for s in services]
    days = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]
    stops = {}
    for s in tables("stops"):
        if s["stop_id"] not in leaves:
            continue
        out = []
        for key, at in sorted(leaves[s["stop_id"]].items()):
            at = sorted(at)
            out.append([*key, [at[0], *(b - a for a, b in zip(at, at[1:]))]])
        stops[s["stop_id"]] = [" ".join(s["stop_name"].split()), float(s["stop_lon"]), float(s["stop_lat"]), out]
    changes = CHANGES if made.isoformat() == READ_FOR else []
    return {
        "date": made.isoformat(),
        # A day counts only when every service's dates have begun and none has ended.
        "from": max(c["start_date"] for c in used), "to": min(c["end_date"] for c in used),
        "routes": [[routes[r]["route_short_name"], routes[r]["route_long_name"]] for r in route_ids],
        "toward": signs,
        "services": [["".join(c[d] for d in days), c["start_date"], c["end_date"]] for c in used],
        "closed": CLOSED, "changes": changes, "schedules": SCHEDULES,
        "stops": stops,
    }


if __name__ == "__main__":
    import pyproj
    raw, out = Path(sys.argv[1]), Path(sys.argv[2]) / "walk" / "timetable.json"
    z = zipfile.ZipFile(raw / "gtfs.zip")
    table = lambda n: list(csv.DictReader(io.StringIO(z.read(n + ".txt").decode("utf-8-sig"))))  # noqa: E731
    doc = timetable(table, datetime.date(*z.getinfo("calendar.txt").date_time[:3]))
    feet = pyproj.Transformer.from_crs(4326, 2284, always_xy=True)
    for s in doc["stops"].values():
        x, y = feet.transform(s[1], s[2])
        s[1:3] = [round(x - 11486000), round(y - 3901000)]
    if not doc["changes"]:
        print("CAT's timetable is newer than the changes written here: read", SCHEDULES, "and update CHANGES")
    out.write_text(json.dumps(doc, separators=(",", ":")))
    print(f"{out}: {len(doc['stops'])} stops, timetable of {doc['date']}, {doc['from']} to {doc['to']}, {out.stat().st_size} bytes")
