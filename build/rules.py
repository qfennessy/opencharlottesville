"""The choices the build makes, kept apart so that build/test_rules.py can check them with nothing but Python:
which roof height wins, which outline wins at the city line, and which fields are kept."""
import re

# ---------- which roof height wins (roof_levels.py) ----------
LOW, HIGH = 7, 300   # feet above the ground: a measured height outside this is not a roof


def old_survey_usable(year, old, h, city):
    """May the 2015 survey speak for a building it saw? old: [row, height, source] as recorded, or None.
    A City outline with no height is new, so in 2015 something else stood there. So it did where the City's
    height and the survey differ by more than 8 ft (source 2)."""
    if year >= 2014 or old is None and city:
        return False
    return not (old and old[2] == 1 and abs(h - old[1]) > 8)


def settle_height(row, old, h, src):
    """(new row or None to leave it, what changed: "found", "fixed" or "") for a measured height h from source src.
    A recorded height stays unless the roof is more than 8 ft and 30 percent from it. A changed row keeps the
    old height and source. Source 1 is the 2024 survey, which was already used."""
    if not LOW < h < HIGH:
        return None, ""
    if old is None:
        return [row, round(h, 1), src, 0, 0], "found"
    if old[2] != 1 and abs(h - old[1]) > max(8, 0.3 * old[1]):
        return [row, round(h, 1), src, old[1], old[2]], "fixed"
    return None, ""


def tree_over_shed(levels, area, h):
    """Is a measured height the top of a tree? A small building that is mapped with one level is no tower.
    levels: from the map, 0 when it says nothing. area in square feet, h in feet."""
    return 0 < levels <= 1.5 and area < 600 and h > 24


# ---------- which rows of the building list are in the city ----------
def in_city(rows):
    """rows: `city_rows` of the manifest. The City's own buildings come first, then the county's. Buildings in the city that the
    City's outlines leave out come last (`left_out`, the first and the last row), so that no other row changes its number."""
    first, last = rows.get("left_out", (0, -1))
    return lambda row: row <= rows["buildings"] or first <= row <= last


# ---------- how a condominium is drawn (county.py) ----------
SHOPS = re.compile(r"^(shop=|amenity=(restaurant|cafe|fast_food|bar|pub|bank|ice_cream|pharmacy|theatre|cinema)$)")


def condominium(use, area, height, mapped):
    """The drawing class of a building that the City records as a condominium, or None for any other. Condominium says who
    owns it, not what it is: a house, a tower of flats, or shops on the Mall. area (sq ft) and height (ft, 0 if none) are
    of the largest building on its record, and mapped holds OpenStreetMap's tags of the businesses in it."""
    if not re.search(r"\bcondo", use or "", re.I):
        return None
    if any(SHOPS.match(t) for t in mapped):
        return "shop"
    if re.search(r"commercial", use, re.I):
        return "office"
    return "apartment" if area >= 3000 or height > 40 else "house"


# ---------- which offices have shopfronts (offices.py) ----------
TRADES = re.compile(r"^(office=|healthcare=|amenity=(clinic|dentist|doctors|veterinary|post_office)$)")


def office(use, area, mapped, shopping):
    """"office" for an office building drawn with shopfronts, "workplace" for one with plain windows and a door. area is of the
    largest building on its record, mapped holds OpenStreetMap's tags of the businesses in it, and shopping says that it stands
    on the Downtown Mall, the Corner or West Main Street. A shopfront needs a reason: a shop, a small office with a name of
    its own, or a shopping street."""
    if re.search(r"hospital|mortuary", use or "", re.I) or any(re.match(r"amenity=(townhall|courthouse|hospital)$", t) for t in mapped):
        return "workplace"
    if any(SHOPS.match(t) for t in mapped) or area < 8000 and any(TRADES.match(t) for t in mapped):
        return "office"
    return "office" if shopping and not re.search(r"medical", use or "", re.I) else "workplace"


def unit_storeys(use, storeys, height):
    """The storeys on a condominium's record are often those of one home in it: 0 when they cannot fill the height."""
    return 0 if re.search(r"\bcondo", use or "", re.I) and storeys and height > 18 * storeys else storeys


# ---------- which outline wins at the city line (county.py) ----------
def state_outline_wins(fips, county, inside, on_city):
    """Keep one of the State's outlines? Only the county's own, inside the area, where no City building is drawn."""
    return fips == county and inside and not on_city


def mapped_outline(area, hits, on_city):
    """What to do with an OpenStreetMap building of this area beyond the city line. hits: (shared area, the State
    outline's area, its number) for each State outline it touches. on_city() says whether the City already draws it.
    ("tag", number): the same building, so the State outline stays and takes what OpenStreetMap says of it.
    ("add", None): nobody else has it. ("drop", None): anything between, so that nothing is drawn twice."""
    if sum(h[0] for h in hits) > 0.25 * area:
        shared, theirs, i = max(hits, key=lambda h: (h[0], h[2]))
        return ("tag", i) if shared > 0.5 * theirs else ("drop", None)
    if any(h[0] > 0.5 * h[1] for h in hits) or on_city():
        return ("drop", None)
    return ("add", None)


# ---------- which fields are kept ----------
# OpenStreetMap tags that go into data/osm/ (build_data.py). Names of people, phones and addresses are not among them.
OSM_KEEP = {"name", "ref", "highway", "oneway", "lanes", "surface", "width", "bridge", "tunnel", "layer", "service", "leisure", "sport", "landuse", "natural", "water", "waterway", "footway", "crossing", "area"}
OSM_KEEP_FAMILIES = ("sidewalk", "cycleway", "crossing", "lanes:", "turn:lanes")


def keep_tags(t):
    return {k: v for k, v in t.items() if k in OSM_KEEP or k.startswith(OSM_KEEP_FAMILIES)}


WORK = {"BLDG": "Building", "PLUMB": "Plumbing", "ELEC": "Electrical", "MECH": "Mechanical", "GAS": "Gas", "DEMO": "Demolition"}


def permit(a):
    """(applied, kind of work, status, number) of a permit for building work, else None. Nothing else of the City's
    row is kept: a permit's description and address can name people."""
    m = re.match(r"(?:[RC]-)(\w+)$", a["PermitType"] or "")
    if m and m.group(1) in WORK and a["Status"] != "CANCELLED" and a["AppliedDate"]:
        return a["AppliedDate"], WORK[m.group(1)], a["Status"], a["PermitNumber"]
    return None


# ---------- trees from the laser surveys (lidar_trees.py) ----------
# The year a crown's height comes from. 0 is the satellite height map. A row of canopy.json names one by its place here.
SURVEYS = (0, 2015, 2025)


def crown_survey(have2025, have2015):
    """Which place in SURVEYS speaks for a spot: the newest survey that was read there, else the satellite."""
    return 2 if have2025 else 1 if have2015 else 0


def tree_point(long, middle, short):
    """Does a laser point lie in a tree? The three numbers are how far its nearest points spread along their own three axes
    (variances, longest first). A wire or a pole spreads along one, a roof, wall or car roof along two, leaves and twigs
    along all three. Plain numbers or numpy arrays."""
    return (short > 0.045 * long) & (middle > 0.18 * long)


def mast(height, width):
    """Is a crown found by laser a mast, a pole or a wire tower? A tree of 60 ft or more is over a quarter as wide as tall."""
    return height >= 60 and width * 4 < height
