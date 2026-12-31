"""Measure the tent of the Ting Pavilion: python3 build/tent.py <raw> <data>, after build/roof_levels.py.

Writes charlottesville/walk/src/tent-sizes.mjs, the numbers that tent.mjs draws from.
- The edge: the City's outline of the tent (<data>/walk/tiles), one of its structures.
- The cloth and the steel arch over it: the USGS lidar of 2024 (<raw>/laz24), about one point in every square foot. The
  cloth is measured along lines from the middle to each corner of the outline.
Feet, from the walk's origin, and above sea level. Needs laspy, numpy, pyproj and shapely.
"""
import json, sys
from pathlib import Path
import laspy, numpy as np, pyproj, shapely

RAW, DATA, ROOT = Path(sys.argv[1]), Path(sys.argv[2]), Path(__file__).resolve().parents[1]
STRUCT, TILE = "City BIN 4397341", "USGS_LPC_VA_Central_D24_17SQC210120.laz"
STEPS = 12                                  # parts of each line from the middle to the edge

ring = next(np.reshape(b[5][0][0], (-1, 2)) / 10 for f in sorted((DATA / "walk/tiles").glob("*.json"))
            for t in json.loads(f.read_text()).values() for b in t["b"] if b[1] == STRUCT)[:-1]
tent = shapely.Polygon(ring)
las = laspy.read(RAW / "laz24" / TILE)
utm, back = (pyproj.Transformer.from_crs(a, b, always_xy=True).transform for a, b in ((2284, 32617), (32617, 2284)))
(e0, e1), (n0, n1) = utm(np.array([ring[:, 0].min() - 20, ring[:, 0].max() + 20]) + 11486000, np.array([ring[:, 1].min() - 20, ring[:, 1].max() + 20]) + 3901000)
E, N = np.array(las.x), np.array(las.y)
near = (E > e0) & (E < e1) & (N > n0) & (N < n1) & ~np.isin(np.array(las.classification), (7, 18))
x, y = back(E[near], N[near])
p = np.column_stack([np.array(x) - 11486000, np.array(y) - 3901000, np.array(las.z)[near] * 3937 / 1200])
p = p[shapely.contains_xy(tent.buffer(2), p[:, 0], p[:, 1])]

# The arch: the highest points of each 4 ft across the tent, from side to side. It stands 20 ft over the cloth.
line = []
for s in np.arange(ring[:, 1].min(), ring[:, 1].max(), 4):
    q = p[(np.abs(p[:, 1] - s) < 2) & (p[:, 0] > 3625) & (p[:, 0] < 3670)]
    if len(q) < 40:
        continue
    q = q[q[:, 2] < np.sort(q[:, 2])[-3] + 0.5]         # without a bird or a lamp
    top = q[q[:, 2] > q[:, 2].max() - 2]
    if len(top) > 4:
        line.append([s, (top[:, 0].min() + top[:, 0].max()) / 2, np.median(top[:, 2]), np.ptp(top[:, 0])])
line = np.array(line)
for _ in range(3):
    way, rise = np.polyfit(line[:, 0] + 2680, line[:, 1], 1), np.polyfit(line[:, 0] + 2680, line[:, 2], 4)
    line = line[(np.abs(np.polyval(way, line[:, 0] + 2680) - line[:, 1]) < 1.5) & (np.abs(np.polyval(rise, line[:, 0] + 2680) - line[:, 2]) < 1.5)]
print("arch", len(line), "places, off by", np.round(np.percentile(np.abs(np.polyval(rise, line[:, 0] + 2680) - line[:, 2]), [50, 95]), 2),
      "wide", round(float(np.median(line[:, 3])), 1), "top", round(float(np.polyval(rise, line[:, 0] + 2680).max()), 1))
arch = [[round(float(np.polyval(c, s + 2680)), 1) if c is not None else round(float(s), 1) for c in (way, None, rise)] for s in np.linspace(line[0, 0], line[-1, 0], 25)]

# The cloth: from under the arch to each corner of the outline.
mid = np.array([np.polyval(way, 0), -2680.0])
from_arch = np.abs(p[:, 0] - np.polyval(way, p[:, 1] + 2680))
tree = shapely.STRtree(shapely.points(p[:, :2]))
rim = []                                    # the corners of the outline, and more between two that are far apart
for a, b in zip(ring, np.roll(ring, -1, 0)):
    n = max(1, round(float(np.hypot(*(b - a))) / 10))
    rim += [a + (b - a) * k / n for k in range(n)]
rows, thin = [], 0
for c in rim:
    row = []
    for j in range(1, STEPS + 1):
        at = mid + (c - mid) * min(j / STEPS, 0.985)
        k = tree.query(shapely.Point(at).buffer(2.2), "contains")
        off = abs(at[0] - np.polyval(way, at[1] + 2680))
        z = p[k, 2]
        z = z[z > np.median(z) - 12] if len(z) else z     # not the ground seen past the edge
        thin += len(z) < 4
        if j > 2:
            z = z[z > 2 * row[-1] - row[-2] - 5]           # not the ground past an edge that hangs high
        # Under the arch the cloth is the lowest that was seen, elsewhere the middle of what was seen.
        row.append(np.nan if len(z) < 4 else float(np.percentile(z, 15 if off < 8 else 50)))
        if np.isnan(row[-1]) and j > 2:
            row[-1] = 2 * row[-2] - row[-3]
    rows.append(row)
Z = np.array(rows)
for i, j in zip(*np.where(np.isnan(Z))):                  # hidden: from the next point nearer the middle, or the neighbours
    Z[i, j] = np.nanmean([Z[i - 1, j], Z[(i + 1) % len(Z), j], Z[i, j - 1] if j else np.nan])
q = p[np.hypot(*(p[:, :2] - mid).T) < 3]
peak = float(np.percentile(q[:, 2], 15))
print("cloth", Z.shape, "too few points at", thin, "peak", round(peak, 1), "edge", np.round(np.percentile(Z[:, -1], [0, 25, 50, 75, 100]), 1))
sizes = dict(mid=[round(float(mid[0]), 1), round(float(mid[1]), 1), round(peak, 1)], rim=np.round(rim, 1).tolist(), cloth=np.round(Z, 1).tolist(),
             arch=arch, half=round(float(np.median(line[:, 3])) / 2, 1))
(ROOT / "charlottesville/walk/src/tent-sizes.mjs").write_text(
    "// The tent of the Ting Pavilion, written by build/tent.py from the USGS lidar of 2024 (public domain) and the City's outline (CC BY 4.0).\n"
    "// Feet from the walk's origin and above sea level. cloth: heights from the middle to each corner of the rim.\n"
    f"export const SIZES = {json.dumps(sizes, separators=(',', ':'))};\n")
