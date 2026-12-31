"""Which office buildings have shopfronts, after county.py: python3 build/offices.py <data>

The City records a law office, a hospital and an insurance shop alike, as an office. The walk drew shopfronts on all of them.
This sorts them by what is mapped in them and by their street (`office` in rules.py), and marks those without shopfronts as
"workplace" in data/walk/fronts.json. It can be run again.
"""
import collections, json, sys
from pathlib import Path
import numpy as np
import shapely
from shapely.geometry import LineString, Point, Polygon
from rules import office

DATA = Path(sys.argv[1])
MALL, SHOPS_BY = 45, 60      # feet from the middle of the Downtown Mall, and of the other shopping streets, to a front on it


def load(path):
    return json.loads((DATA / path).read_text())


def main():
    F, m = load("walk/fronts.json"), load("walk/manifest.json")
    if "workplace" not in F["fronts"]:
        F["fronts"].append("workplace")
    kinds = {F["fronts"].index(k) for k in ("office", "workplace")}
    rows = {s[0]: s[1] for s in F["structures"] if F["parcels"][s[1]][6] in kinds}
    shape = {}
    for t in m["tiles"]:
        for b in load("walk/" + t["file"])["_".join(map(str, t["tile"]))]["b"]:
            if b[0] in rows:
                shape[b[0]] = shapely.union_all([Polygon(np.reshape(r[0], (-1, 2)) / 10).buffer(0) for r in b[5]])
    signs = load("walk/signs.json")["signs"]
    tree = shapely.STRtree([Point(s[0] / 10, s[1] / 10) for s in signs])
    mall, others = [], []
    for f in load("osm/streets.json")["features"]:
        if f["kind"] != "line" or f.get("c"):
            continue
        for q in f["g"] if isinstance(f["g"][0], list) else [f["g"]]:
            line = LineString(np.reshape(q, (-1, 2)) / 10)
            x, name = line.centroid.x, f["tags"].get("name")
            if f["tags"].get("highway") == "pedestrian":
                mall.append(line)
            elif name in ("West Main Street", "Elliewood Avenue") or name == "University Avenue" and -3570 < x < -2950:      # as shopstreets.mjs has it
                others.append(line)
    mall, others = shapely.union_all(mall), shapely.union_all(others)
    on = collections.defaultdict(list)
    for row, k in rows.items():
        if row in shape:
            on[k].append(shape[row])
    for k, gs in on.items():
        lot = F["parcels"][k]
        mapped = [signs[j][3] for g in gs for j in tree.query(g.buffer(4), "intersects")]
        shopping = any(g.distance(mall) < MALL or g.distance(others) < SHOPS_BY for g in gs)
        lot[6] = F["fronts"].index(office(F["uses"][lot[7]], max(g.area for g in gs), mapped, shopping))
    (DATA / "walk/fronts.json").write_text(json.dumps(F, ensure_ascii=False, separators=(",", ":")) + "\n")
    print("office buildings", collections.Counter(F["fronts"][F["parcels"][k][6]] for r, k in rows.items() if r in shape))


main()
