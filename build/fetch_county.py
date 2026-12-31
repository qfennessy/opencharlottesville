"""Download the records for the walk beyond the city line: python3 build/fetch_county.py <raw>

The areas are Pantops, the strip along US 29 from the city line to the Charlottesville-Albemarle Airport, and the
neighborhoods south of the city along 5th Street, Avon Street and Old Lynchburg Road (AREAS in build/county.py).
- Buildings, parcels and address points: Virginia Geographic Information Network (VGIN), statewide base layers.
  VGIN publishes the datasets under CC0 1.0 (items ITEMS below). Its download files use a compressed format that free
  tools cannot open, so this asks VGIN's own live service for the same layers. Only the fields in ASKED are asked for:
  never an editor's name, a comment or anything about an owner. The parcels have no owner fields.
- OpenStreetMap: streets, paths, parking, parks, water, names of shops.
- Terrain (USGS 3DEP) and tree heights (Meta and WRI), as in fetch_other.py.
A file that is already there is kept, so delete it to refresh it.
"""
import json, sys, time, urllib.parse, urllib.request
from pathlib import Path
import fetch_other as other

BOX = (-78.545, 37.965, -78.425, 38.160)                 # west, south, east, north
X0, Y0, X1, Y1 = 11470000, 3874000, 11507000, 3947000    # the added terrain and trees, in EPSG:2284, US survey feet
VGIN = "https://vginmaps.vdem.virginia.gov/arcgis/rest/services/VA_Base_Layers/"
ITEMS = dict(buildings="994d0afa44c046498f9774613671ce9a", parcels="29627d7c051a47dc8ce71b4484531ab3", addresses="8105f26377d2495f8eb8aeed0794fe7c")
ASKED = dict(buildings=("VA_Building_Footprints", "OBJECTID,BUILDINGCLASS,LASTUPDATE,FIPS"),
             parcels=("VA_Parcels", "OBJECTID,PARCELID,FIPS"),
             addresses=("VA_Address_Points", "OBJECTID,FULLADDR,PLACENAME,ADDRCLASS,POINTTYPE,FIPS"))
RAW = Path(sys.argv[1]) / "county"


def licence(name):
    """Stop if VGIN no longer publishes the dataset under CC0."""
    with urllib.request.urlopen(f"https://www.arcgis.com/sharing/rest/content/items/{ITEMS[name]}?f=json", timeout=60) as r:
        if "publicdomain/zero/1.0" not in (json.load(r).get("licenseInfo") or ""):
            raise RuntimeError(f"VGIN no longer states CC0 for {name}: read the item before using it")


def vgin(name):
    licence(name)
    layer, fields = ASKED[name]
    out, last = [], -1
    while True:
        q = dict(where=f"OBJECTID>{last}", geometry=",".join(map(str, BOX)), geometryType="esriGeometryEnvelope", inSR=4326, spatialRel="esriSpatialRelIntersects",
                 outFields=fields, returnGeometry="true", outSR=2284, orderByFields="OBJECTID", resultRecordCount=2000, f="json")
        for k in range(5):
            try:
                req = urllib.request.Request(f"{VGIN}{layer}/FeatureServer/0/query", urllib.parse.urlencode(q).encode(), other.AGENT)
                with urllib.request.urlopen(req, timeout=120) as r:
                    page = json.load(r)
                if "features" not in page:
                    raise OSError(page.get("error"))
                break
            except OSError as e:
                err = e
                time.sleep(5 * (k + 1))
        else:
            raise err
        if not page["features"]:
            break
        out += [dict(a=f["attributes"], g=f["geometry"]) for f in page["features"]]
        last = out[-1]["a"]["OBJECTID"]
    json.dump(out, open(RAW / f"{name}.json", "w"))
    print(name, len(out), flush=True)


def main():
    RAW.mkdir(parents=True, exist_ok=True)
    for name in ASKED:
        if not (RAW / f"{name}.json").exists():
            vgin(name)
    # The other downloads are those of the city, for this box.
    other.RAW, other.X0, other.Y0, other.X1, other.Y1 = RAW, X0, Y0, X1, Y1
    other.WEST, other.SOUTH, other.EAST, other.NORTH = BOX
    other.LEAST = 10000
    for name, path in (("osm", "osm.json"), ("dem", "dem.tif"), ("canopy", "chm.npy"), ("overture", "ov.parquet")):
        if not (RAW / path).exists():
            other.JOBS[name][0]()
            print(name, "saved", flush=True)


if __name__ == "__main__":
    main()
