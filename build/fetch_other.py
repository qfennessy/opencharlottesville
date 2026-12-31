"""Download everything that is not a City map layer: python3 build/fetch_other.py <raw> [name ...]

Names: saved, dem, canopy, landcover, nlcd, heat, ridership, timetable, overture, osm, lidar, downtown. With none given, the first nine run (about 430 MB).
saved unpacks what build/saved keeps: the OpenStreetMap extract of 2026-12-28 and two lidar tiles.
osm downloads a new extract in its place. The public servers block addresses that ask too often.
lidar downloads the remaining tiles. USGS serves one at a time, about 20 minutes for each 120 MB tile.
downtown downloads the 2024 lidar tile over the Downtown Mall for roof_levels.py, about 126 MB and 15 minutes.
A file that is already there is kept, so delete it to refresh it.
"""
import gzip, json, os, shutil, sys, time, urllib.parse, urllib.request
from pathlib import Path
import numpy as np

RAW = Path(sys.argv[1])
WEST, SOUTH, EAST, NORTH = -78.535, 37.998, -78.438, 38.078
X0, Y0, X1, Y1 = 11474000, 3890000, 11500000, 3915000  # the same area in EPSG:2284, US survey feet
LEAST = 40000  # elements in a whole extract
AGENT = {"User-Agent": "open-city-walk-build/1.0"}


def save(url, path, data=None, tries=5, timeout=900):
    part = path.with_suffix(path.suffix + ".part")
    for k in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, data, AGENT), timeout=timeout) as r, open(part, "wb") as f:
                while chunk := r.read(1 << 20):
                    f.write(chunk)
                size = r.headers.get("Content-Length")
            if size and part.stat().st_size != int(size):
                raise OSError("cut short")
            part.rename(path)
            return
        except OSError as e:
            err = e
            time.sleep(15 * (k + 1))
    raise err


def saved():
    here = Path(__file__).parent / "saved"
    if not (RAW / "osm.json").exists():
        with gzip.open(here / "osm.json.gz") as a, open(RAW / "osm.json", "wb") as b:
            shutil.copyfileobj(a, b)
    (RAW / "ras").mkdir(exist_ok=True)
    for f in (here / "ras").glob("*.npz"):
        if not (RAW / "ras" / f.name).exists():
            shutil.copy(f, RAW / "ras")


def osm():
    keys = "building|building:part|highway|natural|waterway|landuse|leisure|amenity|shop|railway|barrier|man_made|tourism|office|craft|historic|public_transport|aeroway"
    box = f"{SOUTH},{WEST},{NORTH},{EAST}"
    # Relation 2504948 is the city line.
    q = f'[out:json][timeout:180];(nwr[~"^({keys})$"~"."]({box});relation(2504948););out body geom;'
    for host in ("overpass-api.de", "overpass.kumi.systems"):
        try:
            save(f"https://{host}/api/interpreter", RAW / "osm.json", urllib.parse.urlencode({"data": q}).encode(), tries=1)
            break
        except OSError as e:
            print(host, e)
    else:
        raise RuntimeError("no OpenStreetMap server answered: try again later")
    n = len(json.load(open(RAW / "osm.json"))["elements"])
    if n < LEAST:
        os.remove(RAW / "osm.json")
        raise RuntimeError(f"OpenStreetMap returned only {n} elements")


def dem():
    """10 ft cells. The server fails on a picture of more than about 8 million cells, so a large area comes in strips."""
    import rasterio
    from rasterio.merge import merge
    strips = -(-(Y1 - Y0) * (X1 - X0) // 650_000_000)
    parts = []
    for k in range(strips):
        a, b = (Y0 + (Y1 - Y0) // 10 * n // strips * 10 for n in (k, k + 1))
        parts.append(RAW / ("dem.tif" if strips == 1 else f"dem{k}.tif"))
        q = dict(bbox=f"{X0},{a},{X1},{b}", bboxSR=2284, imageSR=2284, size=f"{(X1 - X0) // 10},{(b - a) // 10}", format="tiff", pixelType="F32", interpolation="RSP_BilinearInterpolation", f="image")
        save("https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage?" + urllib.parse.urlencode(q), parts[-1])
    if strips > 1:
        merge(parts, dst_path=RAW / "dem.tif")
        for p in parts:
            p.unlink()


def landcover():
    save("https://www.arcgis.com/sharing/rest/content/items/231d1261b0214afca903e37a2799d3b7/data", RAW / "landcover2025.tif")


def nlcd():
    """Annual NLCD land cover (U.S. Geological Survey, public domain) from MRLC's map server, 30 m squares, only the walk's area and the years shown."""
    from land_cover import BBOX, YEARS
    (RAW / "nlcd").mkdir(exist_ok=True)
    layer = "mrlc_Land-Cover-Native_conus_year_data"
    for year in YEARS:
        path = RAW / "nlcd" / f"{year}.tif"
        if path.exists():
            continue
        # Version 1.0.0: the server's 2.0.1 fails on a year.
        q = dict(service="WCS", version="1.0.0", request="GetCoverage", coverage=f"{layer}:Land-Cover-Native_conus_year_data", crs="EPSG:5070",
                 bbox=",".join(map(str, BBOX)), resx=30, resy=30, format="GeoTIFF", time=f"{year}-01-01T00:00:00.000Z")
        save(f"https://www.mrlc.gov/geoserver/{layer}/wcs?" + urllib.parse.urlencode(q), path)
        if path.read_bytes()[:2] not in (b"II", b"MM"):  # an error comes as XML, with "200 OK"
            said = path.read_text(errors="replace")[:300]
            path.unlink()
            raise RuntimeError("the land cover server refused: " + said)


def heat():
    """The street readings of Heat Watch Charlottesville. The City publishes the same readings (CC BY 4.0), but its service answers "Layer not found"."""
    import io, zipfile
    with urllib.request.urlopen("https://api.osf.io/v2/nodes/p5qgk/files/osfstorage/", timeout=60) as r:
        file = next(f for f in json.load(r)["data"] if f["attributes"]["name"].startswith("traverses"))
    (RAW / "heat2021").mkdir(exist_ok=True)
    with urllib.request.urlopen(file["links"]["download"], timeout=300) as r, zipfile.ZipFile(io.BytesIO(r.read())) as z:
        for n in z.namelist():
            if n.endswith((".shp", ".dbf")):
                (RAW / "heat2021" / Path(n).name).write_bytes(z.read(n))


def ridership():
    """Boardings by bus stop in 2019. The City's table has a row for each fare, so its service does the sums and no single trip is downloaded."""
    url = "https://gisweb.charlottesville.org/arcgis/rest/services/OpenData_2/MapServer/28/query"
    total = json.dumps([dict(statisticType="sum", onStatisticField="Count", outStatisticFieldName="n")])

    def ask(by):
        q = dict(where="1=1", outStatistics=total, groupByFieldsForStatistics=by, orderByFields="n DESC", f="json")
        with urllib.request.urlopen(url, urllib.parse.urlencode(q).encode(), timeout=180) as r:
            return [f["attributes"] for f in json.load(r)["features"]]
    (RAW / "ridership2019.json").write_text(json.dumps(dict(stops=ask("Stop"), places=ask("Stop,Latitude,Longitude"))))


def timetable():
    """The timetable of Charlottesville Area Transit, as the City publishes it for trip planners."""
    save("https://apps.charlottesville.gov/publicfiles/GTFS.zip", RAW / "gtfs.zip")


def canopy():
    import pyproj, rasterio
    from rasterio.transform import from_origin
    from rasterio.warp import Resampling, reproject
    from rasterio.windows import from_bounds
    cell = 3.0
    w, h = int((X1 - X0) / cell), int((Y1 - Y0) / cell)
    to, out = from_origin(X0, Y1, cell, cell), np.zeros((h, w), "f4")
    xs, ys = pyproj.Transformer.from_crs(2284, 3857, always_xy=True).transform([X0, X1, X0, X1], [Y0, Y0, Y1, Y1])
    for q in range(4):
        with rasterio.Env(GDAL_HTTP_MAX_RETRY=6, GDAL_HTTP_RETRY_DELAY=5, GDAL_HTTP_RETRY_CODES="ALL"), rasterio.open(f"/vsicurl/https://dataforgood-fb-data.s3.amazonaws.com/forests/v2/global/dinov3_global_chm_v2_ml3/chm/032010202{q}.tif") as s:
            b = s.bounds
            l, r, lo, hi = max(min(xs) - 20, b.left), min(max(xs) + 20, b.right), max(min(ys) - 20, b.bottom), min(max(ys) + 20, b.top)
            if l >= r or lo >= hi:
                continue
            win = from_bounds(l, lo, r, hi, s.transform).round_offsets().round_lengths()
            d = np.zeros_like(out)
            reproject(s.read(1, window=win).astype("f4"), d, src_transform=s.window_transform(win), src_crs=s.crs, dst_transform=to, dst_crs="EPSG:2284", resampling=Resampling.max)
            out = np.maximum(out, np.nan_to_num(d))
    np.save(RAW / "chm.npy", out)


def overture():
    import pyarrow.compute as pc, pyarrow.dataset as ds, pyarrow.fs as fs, pyarrow.parquet as pq
    s3 = fs.S3FileSystem(anonymous=True, region="us-west-2")
    release = sorted(f.path for f in s3.get_file_info(fs.FileSelector("overturemaps-us-west-2/release")))[-1]
    box = (pc.field("bbox", "xmin") > WEST) & (pc.field("bbox", "xmax") < EAST) & (pc.field("bbox", "ymin") > SOUTH) & (pc.field("bbox", "ymax") < NORTH)
    t = ds.dataset(release + "/theme=buildings/type=building", filesystem=s3, format="parquet").to_table(columns=["id", "height", "num_floors", "sources", "geometry"], filter=box)
    pq.write_table(t, RAW / "ov.parquet")


# UTM 17N kilometre tiles, most useful first: downtown and west, UVA north, UVA south, then downtown east.
TILES = [(719, 4212), (718, 4213), (718, 4212), (721, 4212)]


LAZ = "https://rockyweb.usgs.gov/vdelivery/Datasets/Staged/Elevation/LPC/Projects/VA_Central_D24/VA_Central_1_D24/LAZ/"


def lidar():
    import laspy
    (RAW / "ras").mkdir(exist_ok=True)
    for e, n in TILES:
        out = RAW / f"ras/{e}_{n}.npz"
        if out.exists():
            continue
        name = f"USGS_LPC_VA_Central_D24_17SQC{(e - 700) * 10:03d}{(n - 4200) * 10:03d}.laz"
        save(LAZ + name, RAW / name, tries=10, timeout=3600)
        las = laspy.read(RAW / name)
        c, z = np.asarray(las.classification), np.asarray(las.z)
        i, j = (np.asarray(las.x) - e * 1000).astype(int), (np.asarray(las.y) - n * 1000).astype(int)
        ok, k = (i >= 0) & (i < 1000) & (j >= 0) & (j < 1000) & ~np.isin(c, (7, 18)), j * 1000 + i

        def highest(m):
            r = np.full(1000000, -1e9)
            np.maximum.at(r, k[m], z[m])
            r[r < -1e8] = np.nan
            return r.reshape(1000, 1000).astype("f4")
        # g: ground (class 2). v: highest unclassified or vegetation return. b: building (class 6), absent in these tiles.
        np.savez_compressed(out, g=highest(ok & (c == 2)), v=highest(ok & np.isin(c, (1, 3, 4, 5))), b=highest(ok & (c == 6)))
        os.remove(RAW / name)
        print("lidar", e, n, flush=True)


def downtown():
    (RAW / "laz24").mkdir(exist_ok=True)
    save(LAZ + "USGS_LPC_VA_Central_D24_17SQC210120.laz", RAW / "laz24/USGS_LPC_VA_Central_D24_17SQC210120.laz", tries=10, timeout=3600)


JOBS = {"timetable": (timetable, "gtfs.zip"), "ridership": (ridership, "ridership2019.json"), "saved": (saved, None), "osm": (osm, "osm.json"), "dem": (dem, "dem.tif"), "canopy": (canopy, "chm.npy"), "landcover": (landcover, "landcover2025.tif"),
        "nlcd": (nlcd, "nlcd/2025.tif"),
        "heat": (heat, "heat2021/pm_trav.dbf"), "overture": (overture, "ov.parquet"), "lidar": (lidar, None),
        "downtown": (downtown, "laz24/USGS_LPC_VA_Central_D24_17SQC210120.laz")}
if __name__ == "__main__":
    RAW.mkdir(parents=True, exist_ok=True)
    for name in sys.argv[2:] or [n for n in JOBS if n not in ("osm", "lidar", "downtown")]:
        job, path = JOBS[name]
        if path and (RAW / path).exists():
            print(name, "kept")
            continue
        job()
        print(name, "saved", flush=True)
