"""Download City of Charlottesville open data layers: python3 build/fetch_city.py <raw> [name ...]

Writes <raw>/city/<name>.json, one list of Esri features each, in EPSG:2284. A file that is already there is
kept, so delete it to refresh it. Owner names, contact details and permit descriptions are never requested.
"""
import json, os, sys, time, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor

BASE = "https://gisweb.charlottesville.org/arcgis/rest/services/"
OUT = os.path.join(sys.argv[1] if len(sys.argv) > 1 else "raw", "city")
ONE, TWO, ALL, NEW = "OpenData_1/MapServer/", "OpenData_2/MapServer/", "OpenData/OpenDataLayers/MapServer/", "Public/OpenData_1_UpdateAll/MapServer/"
# name: (layer, fields, has geometry)
LAYERS = {
    "structures": (ONE + "59", "OBJECTID,ADDRESS,TYPE,NAME,HeightFt,BIN,YearBuiltStructure,last_edited_date", True),
    "parcels": (ONE + "43", "GPIN,OBJECTID", True),
    "roads": (ONE + "30", "OBJECTID", True), "sidewalks": (ONE + "31", "OBJECTID", True), "walkways": (ONE + "32", "OBJECTID", True),
    "driveways": (ONE + "33", "OBJECTID", True), "parking": (ONE + "34", "OBJECTID", True), "alleys": (ONE + "35", "OBJECTID", True),
    "parks": (ONE + "19", "OBJECTID,PARKNAME,PARK_TYPE", True), "water": (ONE + "23", "OBJECTID_1", True),
    "cemeteries": (ONE + "57", "OBJECTID,PARKNAME", True), "boundary": (ONE + "44", "*", True),
    "swbridges": (ONE + "52", "OBJECTID", True), "bridges": (ONE + "53", "OBJECTID", True), "rail": (ONE + "56", "OBJECTID,NAME", True),
    "stops": (ONE + "115", "*", True), "catroutes": (ONE + "114", "*", True),
    "res": (TWO + "17", "RecordID_Int,ParcelNumber,UseCode,Style,Roof,YearBuilt,ExternalWalls,NumberOfStories,BasementGarage", False),
    "com": (TWO + "34", "RecordID_Int,ParcelNumber,UseCode,YearBuilt,GrossArea,StoryHeight,NumberOfStories", False),
    "base": (TWO + "8", "RecordID_Int,GPIN,ParcelNumber,StreetNumber,StreetName,StateCode,Zone", False),
    # Facts for the building cards (build/parcel_facts.py)
    "adc": (ONE + "45", "OBJECTID,NAME", True), "conservation": (ONE + "46", "OBJECTID,NAME", True),
    "protected": (ONE + "47", "OBJECTID,GeoParcelIdentificationNumber,IsDemolished,ParcelNumber", True),
    "corridors": (ONE + "51", "OBJECTID,NAME", True), "neighborhoods": (ONE + "50", "OBJECTID,NAME", True),
    "schools": (ONE + "16", "OBJECTID,ZONE", True), "precincts": (ONE + "12", "OBJECTID,PrecinctName", True),
    "flood100": (ONE + "105", "OBJECTID,FLD_ZONE", True), "flood500": (ONE + "104", "OBJECTID,FLD_ZONE,ZONE_SUBTY", True),
    "solar": (ONE + "83", "OBJECTID,UsableRoofArea,ProjectedAnnualKWH", True),
    "energystar": (ONE + "61", "OBJECTID,Entry,Certification", True), "leed": (ONE + "62", "OBJECTID,Entry,Certification", True),
    "canopy": (ALL + "208", "OBJECTID,ParcelNumb,CanopyPct", True),
    "permits": (TWO + "33", "OBJECTID,ParcelNo,PropertyAddress,PermitNumber,PermitType,PermitSubType,Status,AppliedDate,IssuedDate", True),
    # Storm drains (build/storm_drains.py). The layer also holds staff names, notes and contractor comments: never request them.
    "storm": (ONE + "86", "OBJECTID,Type,Status,VDOTDIClass,Size,Depth,Material,DrainageBasin,XYSource", True),
    # The 2023 sidewalk survey (build/sidewalk_survey.py). Creator and Editor hold staff names: never request them.
    "ramps": (NEW + "161", "OBJECTID,CreationDate,Replace,Inaccessible,DetWarn,FlushTransition,RunningSlope,CrossSlope,Landing4x4,CounterSlope,Ponding,TripHazardsPresent", True),
    "sidewalkpoints": (NEW + "164", "OBJECTID,CreationDate,Condition,Width,Length,TreesAffectingSidewalk", True),
    # House cards (build/house_facts.py). These tables hold no owner's name.
    "homes": (TWO + "17", "RecordID_Int,ParcelNumber,UseCode,Heating,Fireplace,YearBuilt,TotalRooms,Bedrooms,HalfBathrooms,FullBathrooms,BasementType,FinishedBasement,SquareFootageFinishedLiving", False),
    "assessed": (TWO + "2", "RecordID_Int,ParcelNumber,LandValue,ImprovementValue,TotalValue,TaxYear", False),
    "sales": (TWO + "3", "RecordID_Int,ParcelNumber,SaleDate,SaleAmount", False),
    "lots": (TWO + "1", "OBJECTID,ParcelNumber,LOTSQFT", False),
    # Layers of the city map (build/map_layers.py)
    "wetlands": (ONE + "54", "OBJECTID,Acres", True),
    # The garden layer's Description names people, so it is not asked for. Owner fields never are.
    "markets": (ONE + "63", "OBJECTID,Entry,Address", True),
    "gardens": (ONE + "64", "OBJECTID,Entry,Public_Private,Address", True),
    "green-private": (ONE + "68", "OBJECTID,Webmap,Entry,Address", True),
    "green-public": (ONE + "69", "OBJECTID,Webmap,Entry,Address", True),
    "green-uva": (ONE + "70", "OBJECTID,Webmap,Entry", True),
    "firestations": (ONE + "8", "OBJECTID,NAME", True),
    "voting": (ONE + "11", "OBJECTID,TYPE,PRECINCT,FACILITY_N,Address", True),
    "uva-land": (ONE + "101", "ESRI_OID,ADDRESS,Parcel_Acres,GPIN", True),
    "meters": (TWO + "13", "MeterID,x,y,Block,Face,Spaces,Street", False),
    "racks": (ONE + "3", "OBJECTID,TYPE,NOTES", True),
    "trails": (ONE + "18", "OBJECTID,NAME,TYPE,STATUS", True),
    "crosswalks": (ONE + "106", "OBJECTID,RunningSlope", True),
    "obstructions": (ONE + "108", "OBJECTID,ObstructionType", True),
    # Never the pressure, the condition, the comments or who inspected it.
    "hydrants": (ONE + "85", "OBJECTID,HydrantYear,Manufacturer,ActionDate", True),
    "bikelanes": ("https://services2.arcgis.com/ZyVP1uFGBJZ59KCA/arcgis/rest/services/BikeData_view/FeatureServer/0", "OBJECTID,InfrasType,RoadSegment,ProtectionStatus,Buffered_YN,GreenFill_YN,InstalledDate,EditDate", True),
    "zoning": (ALL + "202", "OBJECTID,CurrentZoning,GPIN", True),
    "city-land": (ONE + "100", "OBJECTID,GPIN", True),
    "pipes": (ONE + "87", "OBJECTID,Type,Status,Size,Material", True),
}


def get(url, data):
    for k in range(5):
        try:
            r = json.load(urllib.request.urlopen(urllib.request.Request(url, urllib.parse.urlencode(data).encode()), timeout=120))
            if "error" in r:
                raise RuntimeError(r["error"])
            return r
        except Exception as e:
            err = e
            time.sleep(2 * k + 1)
    raise err


def fetch(name):
    layer, fields, geometry = LAYERS[name]
    path = os.path.join(OUT, name + ".json")
    if os.path.exists(path):
        return name + " kept"
    url = (layer if layer.startswith("https:") else BASE + layer) + "/query"
    q = dict(outFields=fields, f="json", returnGeometry=str(geometry).lower(), outSR=2284)
    if geometry:
        q["geometryPrecision"] = 2
    ids = sorted(get(url, dict(where="1=1", returnIdsOnly="true", f="json")).get("objectIds") or [])
    if ids:
        jobs = [dict(q, objectIds=",".join(map(str, ids[i:i + 500]))) for i in range(0, len(ids), 500)]
        total = len(ids)
    else:  # a table without object ids: page through it in a fixed order
        total = get(url, dict(where="1=1", returnCountOnly="true", f="json"))["count"]
        jobs = [dict(q, where="1=1", orderByFields="RecordID_Int,ParcelNumber", resultOffset=i, resultRecordCount=1000) for i in range(0, total, 1000)]
    with ThreadPoolExecutor(3) as pool:
        rows = [f for r in pool.map(lambda j: get(url, j), jobs) for f in r["features"]]
    if len(rows) != total:
        raise RuntimeError(f"{name}: {len(rows)} of {total} rows")
    with open(path, "w") as f:
        json.dump(rows, f)
    return f"{name} {len(rows)}"


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    failed = 0
    with ThreadPoolExecutor(4) as pool:
        for name, job in [(n, pool.submit(fetch, n)) for n in sys.argv[2:] or LAYERS]:
            try:
                print(job.result(), flush=True)
            except Exception as e:
                failed += 1
                print(name, "FAILED", e, flush=True)
    sys.exit(bool(failed))
