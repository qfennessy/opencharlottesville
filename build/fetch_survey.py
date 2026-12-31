"""Download the 2024 USGS laser survey under the county's buildings: python3 build/fetch_survey.py <raw> <data> [most tiles]

The survey of 2015 is older than many county buildings. This one is Virginia Central 2024 (USGS 3DEP, public domain), in
squares of 1 km, about 140 MB each. The server sends about 120 KB a second to each reader, so a square takes 20 minutes,
and three come at a time. Squares with the most buildings that have no height come first. Files go to raw/county24, and one
that is already there is kept, so this can be stopped and started again.
"""
import json, sys, time, urllib.error, urllib.request
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import numpy as np, pyproj
import fetch_other as other
from rules import in_city

LAZ = other.LAZ
RAW, DATA = Path(sys.argv[1]) / "county24", Path(sys.argv[2])


def squares():
    """Name of each square with a county building in it, the most needed first."""
    inside = in_city(json.loads((DATA / "walk/manifest.json").read_text())["city_rows"])
    tall = {r[0] for r in json.loads((DATA / "walk/heights.json").read_text())["rows"]}
    at, bare = [], []
    for f in sorted((DATA / "walk/tiles").glob("*.json")):
        for t in json.loads(f.read_text()).values():
            for b in t["b"]:
                if not inside(b[0]):
                    at.append(np.reshape(b[5][0][0], (-1, 2)).mean(0) / 10)
                    bare.append(b[0] not in tall)
    e, n = pyproj.Transformer.from_crs(2284, 32617, always_xy=True).transform(*(np.array(at) + [11486000, 3901000]).T)
    need = Counter()
    for x, y, b in zip(e // 1000, n // 1000, bare):
        need[int(x), int(y)] += 1 + 20 * b
    # 17SQC is the 100 km square whose corner is at 700 km east and 4,200 km north.
    return [f"USGS_LPC_VA_Central_D24_17SQC{x - 700:02d}0{y - 4200:02d}0.laz" for (x, y), _ in need.most_common()]


def fetch(name):
    path, part = RAW / name, RAW / (name + ".part")
    for k in range(40):
        if path.exists():
            return
        have = part.stat().st_size if part.exists() else 0
        try:
            req = urllib.request.Request(LAZ + name, headers={**other.AGENT, "Range": f"bytes={have}-"})
            with urllib.request.urlopen(req, timeout=120) as r, open(part, "ab") as f:
                whole = int(r.headers["Content-Range"].split("/")[1])
                while chunk := r.read(1 << 18):
                    f.write(chunk)
            if part.stat().st_size == whole:
                part.rename(path)
                print(name, whole, time.strftime("%H:%M"), flush=True)
                return
        except urllib.error.HTTPError as e:
            if e.code in (403, 404):
                print(name, "refused:", e.code, flush=True)
                return
            if e.code == 429:      # too many requests: wait as long as the server asks, or ten minutes
                wait = e.headers.get("Retry-After") or ""
                time.sleep(int(wait) if wait.isdigit() else 600)
        except OSError:
            pass
        time.sleep(10)


if __name__ == "__main__":
    RAW.mkdir(parents=True, exist_ok=True)
    names = squares()[:int(sys.argv[3]) if len(sys.argv) > 3 else None]
    print(len(names), "squares", flush=True)
    with ThreadPoolExecutor(3) as pool:
        list(pool.map(fetch, names))
