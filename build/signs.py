"""Build data/medford/walk/fronts/signs.json.gz: business names OpenStreetMap records, for sign boards.

    python3 -m medford_walk.signs           # write the file (needs the registered OSM extract and pyproj)
    python3 -m medford_walk.signs --check   # rebuild and compare when the extract is in place; otherwise
                                            # check the file names the registered extract and is well formed

Reads sources/medford/streets/medford-osm-raw.json, the registered Overpass extract
(osm-medford-overpass-20261227; medford_streets.osm.load_extract checks its SHA-256, timestamp and count).
Keeps each node, way or relation with a `name` and a shop, office, craft or a storefront kind of amenity,
tourism or leisure tag, at its representative point on the Medford grid (tenths of a foot).

The Walk letters a sign board on a shop or office frontage with the recorded name nearest to it. The
name is a record (Map data (c) OpenStreetMap contributors, ODbL); the board, typeface and colours are
illustration. No name is invented and nothing is read from the assessor table.

Business names only, never a person's name (lead ruling, round 4). personal() drops a recorded name that
carries a personal title or credential ("Dr. ...", "..., DMD", "Esq.") and a name that is only a given name
and a surname with nothing else; a trade name that contains a name ("Bob's Italian Foods", "Maria Fabiano
Realty", "Edwin Ginn Library") stays, because it is what the storefront itself is called. A dropped record
leaves its board plain; the count dropped is in the file's "about" text.
"""
import argparse
import gzip
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data/medford/walk/fronts/signs.json.gz"
SCHEMA = 1
AMENITY = {"restaurant", "cafe", "bar", "pub", "fast_food", "ice_cream", "bank", "pharmacy", "clinic", "dentist",
           "doctors", "veterinary", "post_office", "library", "theatre", "cinema", "community_centre",
           "childcare", "car_rental", "car_wash", "fuel", "nightclub", "arts_centre", "bureau_de_change",
           "money_transfer", "driving_school", "music_school", "language_school", "townhall", "courthouse"}
TOURISM = {"hotel", "motel", "guest_house", "museum", "gallery"}
LEISURE = {"fitness_centre", "sports_centre", "dance", "bowling_alley", "amusement_arcade"}


# A title or credential that marks a person: "Dr. Isabelle Jaillet, DMD", "Jane Roe, Esq.", "Atty. ...".
TITLE = re.compile(r"(?:^|[\s,(])(?:dr|mr|mrs|ms|mx|prof|rev|hon|atty|attys|esq|dmd|dds|md|do|dpm|dvm|od|phd|"
                   r"ph\.d|psyd|cpa|lcsw|licsw|lmhc|lmft|rn|np|pa-c|jd|llm|mba|cfp|edd)\.?(?=$|[\s,)])", re.I)
# Common given names: a name made only of one of these and one or two capitalised words is a person.
GIVEN = set("""
aaron adam alan albert alex alexander alice amanda amy andrea andrew angela ann anna anne anthony antonio arthur
barbara ben benjamin beth betty bill billy bob bonnie brian bruce carl carlos carol caroline catherine charles
charlie chris christine christopher claire daniel david deborah dennis diane donald donna dorothy douglas edward
elizabeth ellen emily emma eric frank fred gary george gerald grace gregory hannah harold helen henry isabelle
jack james jane janet jason jean jeff jeffrey jennifer jessica jim joan joe john jonathan jose joseph joshua joyce
juan judith julia julie karen kate katherine kathleen kelly kenneth kevin larry laura linda lisa louis lucy luis
margaret maria marie mark martha mary matthew michael michelle mike nancy nicholas nicole pamela patricia patrick
paul peter rachel ralph raymond rebecca richard robert roger ronald rose ruth ryan samuel sandra sarah scott sean
sharon stephen steven susan teresa thomas timothy tom tony victoria vincent virginia walter wayne william
""".split())

# Trade words: a name with one of these is what the storefront is called, even if it contains a person's name.
TRADE = set("""
agency associates auto bakery bank bar barber barbers bistro books boutique cafe café center centre church clinic
co company corp cleaners deli dental design eyecare fitness florist flowers foods grill gym hall house inc
insurance jewelers kitchen laundry law library llc market motors nails pharmacy pizza pizzeria pub realty repair
restaurant salon services shop spa studio supply tailor tavern trust variety
""".split())


def personal(name, tag=""):
    """Why a recorded name reads as a person's name rather than a business's, or None to keep it."""
    if TITLE.search(name):
        return "title or credential"
    words = name.replace(",", " ").split()
    if any(w.lower().strip(".") in TRADE for w in words):
        return None
    if not 2 <= len(words) <= 3 or not all(re.fullmatch(r"[A-Z][a-z]+(?:-[A-Z][a-z]+)?|[A-Z]\.?", w) for w in words):
        return None
    # A given name, then for three words a second given name or an initial, then the surname.
    if words[0].lower() in GIVEN and (len(words) == 2 or words[1].lower() in GIVEN or len(words[1].rstrip(".")) == 1):
        return "given name and surname only"
    if tag in ("amenity=doctors", "amenity=dentist", "office=lawyer", "office=therapist", "office=physician"):
        return "a practitioner's name only"
    return None


def kind(t):
    for k in ("shop", "office", "craft"):
        if t.get(k):
            return f"{k}={t[k]}"
    if t.get("amenity") in AMENITY:
        return "amenity=" + t["amenity"]
    if t.get("tourism") in TOURISM:
        return "tourism=" + t["tourism"]
    if t.get("leisure") in LEISURE:
        return "leisure=" + t["leisure"]
    return None


def assemble():
    from medford_streets import common, sources
    from medford_streets.osm import load_extract, rep_point
    _, els = load_extract()
    proj = common.Projector()
    signs, dropped = [], 0
    for e in els:
        t = e.get("tags", {})
        name = " ".join(str(t.get("name", "")).split())
        k = kind(t)
        if not name or not k:
            continue
        if personal(name, k):
            dropped += 1
            continue
        rp = rep_point(e)
        if not rp:
            continue
        x, y = proj.point(rp[1], rp[0])
        signs.append([x, y, name, k, f"{e['type']}/{e['id']}"])
    signs.sort(key=lambda s: s[4])
    doc = dict(schema=SCHEMA, source=sources.OSM_SOURCE_ID, extract_sha256=sources.OSM_SHA256,
               attribution="Map data (c) OpenStreetMap contributors, ODbL 1.0",
               about="Business names recorded in OpenStreetMap with a storefront kind of tag, at the element's "
                     "representative point. The Walk letters the nearest shop or office sign board with one; "
                     "the board, typeface and colours are illustration. Business names only: "
                     f"{dropped} recorded name{'' if dropped == 1 else 's'} that read as a person's name "
                     "(a personal title or credential, or only a given name and surname) dropped; "
                     "those boards stay plain.",
               fields=["x", "y", "name", "tag", "osm"], signs=signs)
    raw = json.dumps(doc, separators=(",", ":"), ensure_ascii=False, allow_nan=False).encode()
    return gzip.compress(raw, compresslevel=9, mtime=0)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args(argv)
    rel = OUT.relative_to(ROOT).as_posix()
    from medford_streets import sources
    if args.check:
        if not OUT.is_file():
            raise SystemExit(f"FAIL {rel} is missing; run python3 -m medford_walk.signs")
        doc = json.loads(gzip.decompress(OUT.read_bytes()))
        if doc.get("source") != sources.OSM_SOURCE_ID or doc.get("extract_sha256") != sources.OSM_SHA256:
            raise SystemExit(f"FAIL {rel} does not name the registered OSM extract")
        for s in doc["signs"]:
            if not (len(s) == 5 and all(isinstance(v, int) for v in s[:2]) and s[2] and "=" in s[3]):
                raise SystemExit(f"FAIL {rel} has a malformed sign {s!r}")
            if personal(s[2], s[3]):
                raise SystemExit(f"FAIL {rel} letters a person's name ({personal(s[2], s[3])}); run "
                                 "python3 -m medford_walk.signs")
        try:
            import pyproj  # noqa: F401
            have = sources.OSM_RAW.is_file()
        except ImportError:
            have = False
        if have and OUT.read_bytes() != assemble():
            raise SystemExit(f"FAIL {rel} differs from a rebuild; run python3 -m medford_walk.signs")
        print(f"{rel} {'matches a rebuild' if have else 'names the registered extract (no extract here to rebuild)'}:"
              f" {len(doc['signs'])} names")
        return 0
    data = assemble()
    OUT.write_bytes(data)
    print(f"{rel} {len(data):,} bytes")
    return 0


if __name__ == "__main__":
    sys.exit(main())
