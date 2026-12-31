"""A large picture as square WebP pictures in several sizes, as charlottesville/walk/src/pyramid.mjs reads them."""
import json
from concurrent.futures import ThreadPoolExecutor
from PIL import Image

SIDE = 512


def write(out, whole, west, north, sizes, source, quality=48):
    """Write an RGBA picture, whose pixels are sizes[0] ft and whose corner is at west, north, to the folder `out`."""
    out.mkdir(parents=True, exist_ok=True)
    for f in out.glob("*.webp"):
        f.unlink()
    levels, jobs = [], []
    for k, feet in enumerate(sizes):
        level = whole if not k else whole.resize((int(whole.width * sizes[0] / feet), int(whole.height * sizes[0] / feet)), Image.LANCZOS, reducing_gap=3)
        names = []
        for row in range(-(-level.height // SIDE)):
            for col in range(-(-level.width // SIDE)):
                tile = level.crop((col * SIDE, row * SIDE, (col + 1) * SIDE, (row + 1) * SIDE))
                if tile.getchannel("A").getextrema()[1]:
                    names.append(f"{col}-{row}")
                    jobs.append((tile, out / f"{k}-{col}-{row}.webp"))
        levels.append(dict(feet=feet, tiles=names))
    with ThreadPoolExecutor(8) as pool:
        list(pool.map(lambda j: j[0].save(j[1], quality=quality, alpha_quality=50, method=5), jobs))
    (out / "index.json").write_text(json.dumps(dict(
        schema=1, source=source,
        grid="feet from the origin. The picture n-col-row.webp of levels[n] starts at west + col * side * feet, north - row * side * feet",
        west=west, north=north, side=SIDE, levels=levels), separators=(",", ":")))
    print(len(jobs), "pictures,", round(sum(p.stat().st_size for _, p in jobs) / 1e6, 1), "MB")
