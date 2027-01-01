"""Opening views: python3 build/views.py. Each stands on a named street or path, looking at a landmark."""
import json, math, sys
from pathlib import Path
import pyproj
root = Path(__file__).resolve().parents[1]
to = pyproj.Transformer.from_crs(4326, 2284, always_xy=True).transform
O = (11486000, 3901000)
P = lambda lon, lat: (lambda x, y: (x - O[0], y - O[1]))(*to(lon, lat))
W = json.load(open(root / "data/osm/streets.json"))["features"]
# key: (street, stand near lon/lat, look at lon/lat)
V = {"downtown-mall": ("East Main Street", (-78.48015, 38.03050), (-78.4830, 38.0315)),
     "rotunda": (-3955, -70, 201, "University Avenue"),
     "the-lawn": (-4205, -700, 22, "the Lawn"),
     "the-corner": ("University Avenue", (-78.50050, 38.03545), (-78.4993, 38.0349)),
     "west-main": ("West Main Street", (-78.49350, 38.03230), (-78.4900, 38.0318)),
     "vinegar-hill": (940, -1560, 140, "4th Street Northwest"),
     "ting-pavilion": (3340, -2549, 112, "East Main Street"),
     "court-square": (3374, -1922, 11, "East Jefferson Street"),
     "belmont": ("Monticello Road", (-78.47600, 38.02480), (-78.4748, 38.0233)),
     "ix-art-park": (2121, -3911, 318, "IX Art Park"),
     "amtrak-station": (-701, -1781, 208, "service"),
     "dairy-market": ("Grady Avenue", (-78.49060, 38.03760), (-78.4913, 38.0380)),
     "mcintire-park": ("McIntire Park Drive", (-78.4786, 38.0473), (-78.4768, 38.0484)),
     "riverview-park": (None, (-78.4572, 38.0255), (-78.4541, 38.0252)),
     "rivanna-trail": (5750, -8376, 248, "Rivanna Trail"),
     "scott-stadium": (-7128, -1893, 147, "the field"),
     "stonefield": (-695, 10226, 128, "Bond Street"),
     "rio-hill": (4594, 18451, 215, "service"),
     "airport": (11725, 37400, 305, "Bowen Loop"),
     "pantops": (12486, -2407, 100, "service"),
     "darden-towe": (11325, 1830, 242, "residential"),
     "fifth-street-station": (-2902, -9606, 350, "Merchant Walk Avenue"),
     "mill-creek": (-2480, -13290, 200, "service"),
     "boars-head": (-15066, 4473, 40, "service"),
     "albemarle-high": (-2950, 14000, 300, "service"),
     "belvedere": (8983, 13293, 45, "Belvedere Boulevard"),
     "monticello": (10505, -9634, 65, "West Lawn"),
     "michie-tavern": (7480, -10040, 235, "Thomas Jefferson Parkway"),
     "forest-lakes": (15780, 30581, 170, "Amberfield Drive"),
     "key-west": (14424, 8414, 20, "Blueberry Road"),
     "farmington": (-14691, 9065, 290, "Farmington Drive"),
     "carter-mountain": (5100, -16450, 256, "service")}
out = []
for k, v in V.items():
    if len(v) == 4:  # off the streets
        out.append(f'  "{k}": {{x: {v[0]}, y: {v[1]}, heading: {v[2]}, street: "{v[3]}"}},')
        continue
    street, at, look = v
    x, y = P(*at)
    best = None
    for f in W:
        t = f["tags"]
        if t["highway"] in ("construction", "proposed", "raceway") or street and t.get("name") != street:
            continue
        for g in f["g"]:
            p = [(g[i] / 10, g[i + 1] / 10) for i in range(0, len(g), 2)]
            for (ax, ay), (bx, by) in zip(p, p[1:]):
                L = (bx - ax) ** 2 + (by - ay) ** 2
                u = max(0, min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / L)) if L else 0
                q = (ax + u * (bx - ax), ay + u * (by - ay))
                d = math.dist(q, (x, y))
                if not best or d < best[0]:
                    best = (d, q, t.get("name") or t["highway"])
    lx, ly = P(*look)
    d, q, n = best
    h = round(math.degrees(math.atan2(lx - q[0], ly - q[1]))) % 360
    print(k, round(d), n, h)
    out.append(f'  "{k}": {{x: {q[0]:.0f}, y: {q[1]:.0f}, heading: {h}, street: "{n}"}},')
(root / "charlottesville/walk/src/views.mjs").write_text("""// Opening views for the named places, written by build/views.py: a point on a mapped street and a heading.
// These are camera choices, not records.
//
// Interface: viewFor(key) -> {x, y, heading, street} in local feet, headings clockwise from north, or null.

export const VIEWS = {
""" + "\n".join(out) + """
};

export function viewFor(key) {
  return (key && VIEWS[key]) || null;
}
""")
