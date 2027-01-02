// Pages and small files for search engines, AI agents and phones: a page for each place, the site map, robots.txt,
// llms.txt, the list of data files, structured data, and the not-found page. All of it is made from data/, so it
// cannot fall out of step with the walk. build.mjs calls siteFiles().
import {cpSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync} from "node:fs";
import {resolve} from "node:path";
import {HEIGHT_FT, ROTUNDA} from "../walk/src/landmarks.mjs";
import {TABLES} from "../walk/src/steps.mjs";
import {unproject} from "../walk/src/vehicles.mjs";

const EDITED = "2027-01-01"; // the last change to the words on these pages, for the site map
const NEAR = 500; // ft: a place page describes what is this close
const REPO = "https://github.com/qfennessy/opencharlottesville";
const CC = "https://creativecommons.org/licenses/by/4.0/", ODBL = "https://opendatacommons.org/licenses/odbl/1-0/", PUBLIC = "https://www.usa.gov/government-works";
const VGIN = "Virginia Geographic Information Network (VGIN)";
const CITY = "City of Charlottesville Open Data", OSM = "OpenStreetMap contributors";
const LIMITS = ["Facades, windows, doors, wall colours, tree shapes, cars, people and sounds are drawn, not records. Many roofs have a measured colour or shape. The rest are drawn, and some heights are estimates. Each building's card says which.",
  "The sidewalk survey is from June to August 2023. Later repairs are not shown, and nothing here says that a route is accessible.",
  "Bus routes are a map, not live positions. Parcel lines are not for legal or survey use.",
  "Years built are the City assessor's, and many old ones look like round guesses. Buildings that were torn down are missing.",
  "In Albemarle County, the records are the State's outlines, parcels and addresses. They give no use, year or height. About one building in eight there has no height, and where only the 2015 laser survey was read, a building that changed later may be drawn at its old height."];

// The published data files: [path under /walk/data/, what it holds, source, source page, licence address or null, licence name, units].
export const DATA = [
  ["walk/tiles/", "Building and parcel outlines, in tiles of 1,000 ft", CITY + "; in Albemarle County, " + VGIN + "; elsewhere outside the city, and where the City leaves a building out, " + OSM + " and Overture Maps", "https://opendata.charlottesville.org", ODBL, "CC BY 4.0 for City rows, CC0 1.0 for VGIN rows, ODbL 1.0 for OpenStreetMap and Overture Maps rows",
    "Outlines in tenths of a foot from the origin. b: buildings. p: parcels. w: the City's paved walkways, each an ID and its rings, where every point after the first is the step from the one before it. r: the City's streets, as rings in the same way, cut into squares of 250 ft"],
  ["walk/heights.json", "Building heights", CITY + ", USGS lidar, Overture Maps", "https://opendata.charlottesville.org", ODBL, "CC BY 4.0, public domain, and ODbL 1.0 for Overture Maps and OpenStreetMap rows",
    "rows: building, height in feet above its ground, source"],
  ["walk/levels.json", "Roof levels of large buildings", "USGS 3D Elevation Program lidar, 2015 and 2024", "https://www.usgs.gov/3d-elevation-program", PUBLIC, "Public domain",
    "Roof heights in feet above sea level (NAVD88). Outlines in tenths of a foot from the origin"],
  ["walk/steeples.json", "Steeples of churches: a simple shape fitted to the points of a laser survey", "USGS 3D Elevation Program lidar, 2015 and 2024", "https://www.usgs.gov/3d-elevation-program", PUBLIC, "Public domain",
    "rows: building, survey, middle in tenths of a foot from the origin, then heights in feet above sea level (NAVD88) and widths in feet, as fields names them"],
  ["walk/rows.json", "Rows of houses that share walls, cut into homes by the lots they stand on", "City of Charlottesville outlines, parcels, addresses and assessor facts. Two rows in Albemarle County are from VGIN", "https://opendata.charlottesville.org", CC, "CC BY 4.0",
    "rows: building, direction of the row in degrees from east, then for each home its lot, address, year built, use and outline in tenths of a foot from the origin. The shared walls are taken to stand on the lot lines"],
  ["walk/skywalks.json", "Bridges between buildings, over a street or a walkway", "Places from OpenStreetMap contributors. Heights from USGS lidar of 2015. Outlines cut from the City of Charlottesville's", "https://www.openstreetmap.org/copyright", ODBL, "ODbL 1.0 for places, public domain for heights, CC BY 4.0 for City outlines",
    "bridges: the building, the way in OpenStreetMap, what it crosses, underside and roof in feet above sea level (NAVD88), whether the underside was measured, and its outline. solid and levels: what is left of the building's outline and roof levels on the ground. Outlines in tenths of a foot from the origin"],
  ["walk/roofs.json", "Roof colours and shapes", CITY + ", 2018 color air photo. USDA National Agriculture Imagery Program, 2025. USGS lidar of 2015 and 2024. " + OSM, "https://opendata.charlottesville.org", ODBL, "CC BY 4.0 for colours from the photo, public domain for USDA colours and lidar shapes, ODbL 1.0 for OpenStreetMap rows",
    "rows: building, colour, where it is from, shape, rise per 100 across, ridge in degrees from east, where it is from, brick"],
  ["walk/decks.json", "Bridges, with the height of each deck", "Places from OpenStreetMap contributors. Heights from USGS lidar of 2015 and 2024. Widths from City of Charlottesville bridge outlines", "https://www.openstreetmap.org/copyright", ODBL, "ODbL 1.0 for places, public domain for heights, CC BY 4.0 for City outlines",
    "p: the middle line, east and north in tenths of a foot from the origin, every 10 ft. z: the deck above sea level (NAVD88), in tenths of a foot. An empty year means that no survey measured it, and it is a straight line. over: the first and last point of the bridge itself. join marks a side street drawn up to a bridge, and piers are illustration"],
  ["walk/cover.json", "Forest, field, pavement and water on open ground beyond the city, in squares of 100 ft", "U.S. Geological Survey, Annual National Land Cover Database, Collection 1, 2025", "https://www.usgs.gov/centers/eros/science/annual-nlcd",
    "https://www.usgs.gov/centers/eros/science/usgs-eros-archive-land-cover-annual-nlcd-conus-and-hawaii-land-cover-0", "Public domain",
    "runs: pairs of a count of squares and their value, by rows from the north west. The file says what a value means"],
  ["walk/trail.json", "The loop of the Rivanna Trail as mapped, stretch by stretch, with the gap after each", OSM, "https://www.openstreetmap.org/copyright", ODBL, "ODbL 1.0",
    "p: the line of a stretch, east and north in tenths of a foot from the origin. feet: its length. gap: feet in a straight line to the next stretch. near: the closest named street. covers: building rows the walk leaves out because they outline a footbridge"],
  ["walk/fronts.json", "Assessor facts used to draw buildings: use, storeys, year built, walls and roof. In Albemarle County, the address and the OpenStreetMap building type", CITY + "; in Albemarle County, " + VGIN + " and " + OSM, "https://opendata.charlottesville.org", ODBL, "CC BY 4.0 for City rows, CC0 1.0 for VGIN addresses, ODbL 1.0 for OpenStreetMap names and types",
    "No positions. structures joins a building in the tiles to its parcel"],
  ["walk/parcel-facts.json", "Zoning, neighborhood, school zone, historic district, 2021 flood area, tree cover, rooftop solar and permits by parcel", CITY, "https://opendata.charlottesville.org", CC, "CC BY 4.0",
    "No positions. Keyed by the City's parcel number. canopy, flood100 and flood500 are percent of the parcel"],
  ["walk/homes/0.json", "Rooms and finished area, lot size, the City's value by year, and past sales, by parcel, in 64 files numbered 0 to 63", CITY + " assessor", "https://opendata.charlottesville.org", CC, "CC BY 4.0",
    "No positions and no owners. Keyed by the City's parcel number (GPIN), in the file numbered GPIN modulo 64. home: bedrooms, full baths, half baths, all rooms, finished sq ft, basement, heating, fireplaces. value: the first year, then hundreds of dollars for each year. sales: date, dollars, parcels recorded with that date and price"],
  ["walk/schools.json", "The named schools OpenStreetMap maps, for the distance from a home in Find homes", OSM, "https://www.openstreetmap.org/copyright", ODBL, "ODbL 1.0",
    "g: the outline or point of a school, east and north in tenths of a foot from the origin, one pair after another"],
  ["walk/addresses.json", "Street addresses with a point for each", CITY + "; in Albemarle County, " + VGIN, "https://opendata.charlottesville.org", CC, "CC BY 4.0 for City rows, CC0 1.0 for VGIN rows",
    "Address, east and north in tenths of a foot from the origin, parcel"],
  ["walk/canopy.json", "Tree crowns, measured by laser or estimated from satellite images", "USGS 3DEP lidar, 2015 and 2025; Meta and World Resources Institute, Canopy Height Maps v2, imagery © 2016 Vantor", "https://registry.opendata.aws/dataforgood-fb-forests/", CC, "Public domain (lidar), CC BY 4.0 (satellite heights)",
    "columns, one entry for each tree: east, north, tree height above the ground, crown width, OpenStreetMap tree ID, distance to the nearest building (60 ft at most). Lengths are in tenths of a foot, and positions are from the origin. After the first, each east and north is the difference from the tree before it. The ID is a plain number that matches OBJECTID in city/trees.json, or 0 for none. The last column says where the height comes from: 0 the satellite, 1 the laser survey of 2015, 2 that of 2025"],
  ["walk/sidewalk-survey.json", "Curb ramps and marked sidewalk points, surveyed June to August 2023", "City of Charlottesville", "https://gisweb.charlottesville.org/arcgis/rest/services/Public/OpenData_1_UpdateAll/MapServer/161", null, "None stated. Ask the City before you reuse it.",
    "Each row starts with east and north in tenths of a foot from the origin. The other numbers point into values, in the order of the field lists"],
  ["city/storm-drains.json", "Storm drains in use", CITY, "https://opendata.charlottesville.org/datasets/567f74c9385f430db02196dd73d3c15e_86", CC, "CC BY 4.0",
    "Each row starts with east and north in tenths of a foot from the origin. The other numbers point into values, in the order of fields"],
  ["oldmap/1907/index.json", "Fire insurance map of October 1907, 19 sheets joined and placed on the grid", "Library of Congress, Geography and Map Division, Sanborn Maps Collection", "https://www.loc.gov/item/sanborn08995_005/", PUBLIC, "Public domain",
    "Feet from the origin. The list names square WebP pictures in five sizes, in the same folder. Labels are as printed in 1907, and some are racist"],
  ["walk/then-1907.json", "Downtown in October 1907: outlines, floors, materials and uses of buildings, traced and read from the fire insurance map, sheets 2 to 4", "Library of Congress, Geography and Map Division, Sanborn Maps Collection", "https://www.loc.gov/item/sanborn08995_005/", PUBLIC, "Public domain",
    "Outlines in tenths of a foot from the origin, heights in feet. An AI model read the floors, uses and heights. read says how the floors were read, and guess means that no number was found. A height without printed is worked out from the floors. Vinegar Hill and the streets south of the railway are not in it"],
  ["walk/then-1907-corner.json", "The Corner and the University in October 1907: outlines, floors, materials and uses of buildings, traced and read from the fire insurance map, sheets 10 and 21", "Library of Congress, Geography and Map Division, Sanborn Maps Collection", "https://www.loc.gov/item/sanborn08995_005/", PUBLIC, "Public domain",
    "Outlines in tenths of a foot from the origin, heights in feet. An AI model read the floors, uses and heights. read says how the floors were read, and guess means that no number was found. A height without printed is worked out from the floors. The Lawn, the Ranges and the halls beside them are not in it, because the walk draws them from later surveys"],
  ["walk/then-1920.json", "Downtown in February 1920: outlines, floors, materials and uses of buildings, traced and read from the fire insurance map, sheets 2 to 4 and 20", "Library of Congress, Geography and Map Division, Sanborn Maps Collection", "https://www.loc.gov/resource/g3884cm.g3884cm_g089951920/", PUBLIC, "Public domain",
    "Outlines in tenths of a foot from the origin, heights in feet. An AI model read the floors, uses and heights. read says how the floors were read, and guess means that no number was found. A height without printed is worked out from the floors. One block of Vinegar Hill has its own file. The rest of it and the streets south of the railway are not in either"],
  ["walk/then-1920-hill.json", "One block of Vinegar Hill in February 1920: outlines, floors, materials, uses and street numbers of buildings, traced and read from the fire insurance map, sheet 10", "Library of Congress, Geography and Map Division, Sanborn Maps Collection", "https://www.loc.gov/resource/g3884cm.g3884cm_g089951920/?sp=10", PUBLIC, "Public domain",
    "Outlines in tenths of a foot from the origin, within about 15 ft, and heights in feet. An AI model traced and read them. doubt says what is not certain. A height without printed is worked out from the floors. It is a first version, and the rest of Vinegar Hill is not in it"],
  ["city/sidewalks.json", "Sidewalk outlines", CITY, "https://opendata.charlottesville.org", CC, "CC BY 4.0",
    "Outlines in tenths of a foot from the origin"],
  ["city/trees.json", "Trees mapped one by one", OSM, "https://www.openstreetmap.org/copyright", ODBL, "ODbL 1.0",
    "east and north in tenths of a foot from the origin"],
  ["osm/streets.json", "Streets and paths", OSM, "https://www.openstreetmap.org/copyright", ODBL, "ODbL 1.0",
    "Lines in tenths of a foot from the origin"],
  ["osm/parking.json", "Parking lots in Albemarle County", OSM, "https://www.openstreetmap.org/copyright", ODBL, "ODbL 1.0",
    "Outlines in tenths of a foot from the origin"],
  ["osm/aeroway.json", "Airport runway, taxiways and aprons", OSM, "https://www.openstreetmap.org/copyright", ODBL, "ODbL 1.0",
    "Middle lines and outlines in tenths of a foot from the origin"],
  ["layers/bus-routes.json", "Charlottesville Area Transit routes and stops", CITY, "https://opendata.charlottesville.org", null, "Stops CC BY 4.0. None stated for routes. Ask the City before you reuse them.",
    "Positions in feet from the origin, not tenths"],
  ["walk/timetable.json", "Scheduled departures of Charlottesville Area Transit buses from each stop, and the route changes announced since", "Charlottesville Area Transit timetable and schedules page", "https://charlottesville.gov/1843/GTFS-Data-for-Developers", null, "None stated. Ask Charlottesville Area Transit before you reuse it.",
    "stops: name, feet east and north of the origin, and for each route, place it goes and set of days, the times in minutes after midnight, each after the first as the step from the one before"],
  ["layers/terrain-fine.json", "Height of the ground on a 25 ft grid, inside the city and along streets", "USGS 3D Elevation Program", "https://www.usgs.gov/3d-elevation-program", PUBLIC, "Public domain",
    "What to add to the surface of terrain.json at the posts between its own, in tenths of a foot. col and row count 25 ft posts from its north-west corner. A row on the 50 ft grid holds only the posts between. more holds posts at streets beyond the city: row, column, then values in the same way"],
  ["layers/terrain-walks.json", "Height of the ground every 5 ft where a sidewalk or a street runs beside a bank, estimated from the middle of the street", "USGS 3D Elevation Program; outlines of sidewalks and streets from " + CITY + "; middle lines of streets from " + OSM, "https://www.usgs.gov/3d-elevation-program", ODBL, "Public domain for heights, CC BY 4.0 for City outlines, ODbL 1.0 for OpenStreetMap lines",
    "What to add to the surface of terrain.json and terrain-fine.json, in tenths of a foot. squares: runs of 25 ft squares side by side, each the row and the column of its first, counted from the north-west corner, then 25 posts for each square from its own north-west corner, by rows. The posts on its east and south edge are in the next squares, or 0"],
  ["layers/terrain.json", "Height of the ground on a 50 ft grid", "USGS 3D Elevation Program", "https://www.usgs.gov/3d-elevation-program", PUBLIC, "Public domain",
    "grid in feet from the origin. values in tenths of a foot above sea level (NAVD88), north row first. In the north row, every value after the first is the difference from the one before it. In every other row a value is how much that difference is more than the one straight above it. Far from the walk, only every 400 ft is measured"],
  ["walk/manifest.json", "The walk's index: places, counts, and the list of files and tiles", CITY + "; " + OSM, REPO, ODBL, "CC BY 4.0 for City records, ODbL 1.0 for OpenStreetMap records",
    "Points in tenths of a foot from the origin"],
  ["walk/signs.json", "Business and landmark names for signs", OSM, "https://www.openstreetmap.org/copyright", ODBL, "ODbL 1.0",
    "rows: east and north in tenths of a foot from the origin, name, kind, OpenStreetMap ID"],
  ["walk/skyline.json", "A box around each building, for the far view", CITY + "; in Albemarle County, " + VGIN + "; elsewhere outside the city, " + OSM, "https://opendata.charlottesville.org", ODBL, "CC BY 4.0 for City rows, CC0 1.0 for VGIN rows, ODbL 1.0 for OpenStreetMap rows",
    "rows: building, tile, centre, half length and width in feet, angle"],
  ["city/bridges.json", "Bridge outlines", CITY, "https://opendata.charlottesville.org", CC, "CC BY 4.0",
    "Outlines in tenths of a foot from the origin"],
  ["city/cemeteries.json", "Cemeteries", CITY, "https://opendata.charlottesville.org", CC, "CC BY 4.0",
    "Outlines in tenths of a foot from the origin"],
  ["city/driveways.json", "Driveways and alleys", CITY, "https://opendata.charlottesville.org", CC, "CC BY 4.0",
    "Outlines in tenths of a foot from the origin"],
  ["city/parking.json", "Parking lots", CITY, "https://opendata.charlottesville.org", CC, "CC BY 4.0",
    "Outlines in tenths of a foot from the origin"],
  ["city/parks-rec.json", "City parks", CITY, "https://opendata.charlottesville.org", CC, "CC BY 4.0",
    "Outlines in tenths of a foot from the origin"],
  ["city/ponds.json", "Rivers and ponds", CITY, "https://opendata.charlottesville.org", CC, "CC BY 4.0",
    "Outlines in tenths of a foot from the origin"],
  ["city/walkways.json", "Paved walkways", CITY, "https://opendata.charlottesville.org", CC, "CC BY 4.0",
    "Outlines in tenths of a foot from the origin"],
  ["city/roads.json", "The paved surface of the City's streets, cut into squares of 250 ft", CITY + ", Road Area", "https://opendata.charlottesville.org", CC, "CC BY 4.0",
    "Outlines in tenths of a foot from the origin. What lies on a bridge is left out"],
  ["walk/road-sides.json", "How far the edge of the road is from the middle of the street", CITY + ", Road Area, against the middle lines of " + OSM, "https://opendata.charlottesville.org", ODBL, "ODbL 1.0, with CC BY 4.0 for the City's outline",
    "By OpenStreetMap way, then by line: left and right, in half feet, every 40 ft from 20 ft on. 0 is not known"],
  ["layers/service-shapes.json", "Railway lines", CITY, "https://opendata.charlottesville.org", CC, "CC BY 4.0",
    "Positions in feet from the origin, not tenths"],
  ["osm/boundary.json", "The city line", CITY, "https://opendata.charlottesville.org", CC, "CC BY 4.0",
    "Outlines in tenths of a foot from the origin"],
  ["osm/crossings.json", "Street crossings", OSM, "https://www.openstreetmap.org/copyright", ODBL, "ODbL 1.0",
    "Points, lines and outlines in tenths of a foot from the origin"],
  ["osm/parks.json", "Parks, pitches and plazas", OSM, "https://www.openstreetmap.org/copyright", ODBL, "ODbL 1.0",
    "Points, lines and outlines in tenths of a foot from the origin"],
  ["osm/paths.json", "Paths", OSM, "https://www.openstreetmap.org/copyright", ODBL, "ODbL 1.0",
    "Points, lines and outlines in tenths of a foot from the origin"],
  ["osm/pools.json", "Swimming pools", OSM, "https://www.openstreetmap.org/copyright", ODBL, "ODbL 1.0",
    "Points, lines and outlines in tenths of a foot from the origin"],
  ["osm/sand.json", "Sand", OSM, "https://www.openstreetmap.org/copyright", ODBL, "ODbL 1.0",
    "Points, lines and outlines in tenths of a foot from the origin"],
  ["osm/sidewalks.json", "Sidewalks mapped as lines", OSM, "https://www.openstreetmap.org/copyright", ODBL, "ODbL 1.0",
    "Points, lines and outlines in tenths of a foot from the origin"],
  ["osm/signals.json", "Traffic signals", OSM, "https://www.openstreetmap.org/copyright", ODBL, "ODbL 1.0",
    "Points, lines and outlines in tenths of a foot from the origin"],
  ["osm/water.json", "Water and streams", OSM, "https://www.openstreetmap.org/copyright", ODBL, "ODbL 1.0",
    "Points, lines and outlines in tenths of a foot from the origin"],
];

export function siteFiles({root, dist, site, json, esc, n, day}) {
  const m = json("walk/manifest.json"), changed = [EDITED, m.snapshot].sort().at(-1);
  const here = resolve(root, "charlottesville/landing"), icon = readFileSync(resolve(here, "index.html"), "utf8").match(/<link rel="icon"[^>]*>/)[0];
  const write = (path, text) => {
    mkdirSync(resolve(dist, path, ".."), {recursive: true});
    writeFileSync(resolve(dist, path), text);
  };
  const ld = o => `<script type="application/ld+json">${JSON.stringify({"@context": "https://schema.org", ...o}).replace(/</g, "\\u003c")}</script>`;
  // `up` leads from a page to the top of the site. The not-found page is served at any address, so its links start at /.
  const shell = ({title, about, path, up, image, body, head = ""}) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(about)}">
${path === null ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${site}/${path}">
<meta property="og:type" content="website">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(about)}">
<meta property="og:url" content="${site}/${path}">
<meta property="og:image" content="${site}/${image}">
<meta name="twitter:card" content="summary_large_image">`}
${icon}
<link rel="stylesheet" href="${up}landing.css">
${head}
</head>
<body>
<a class="skip" href="#main">Skip to the main content</a>
<header class="top">
  <a class="brand" href="${up}">Open Charlottesville</a>
  <nav aria-label="Main"><a href="${up}walk/">Walk</a> <a href="${up}#places">Places</a> <a href="${up}#records">Sources</a></nav>
</header>
<main id="main" class="wrap page" tabindex="-1">
${body}
</main>
<footer class="foot"><div class="wrap">
  <p><strong>An independent project.</strong> This is not a City of Charlottesville or University of Virginia site, and neither endorses it.</p>
  <p>Map data <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>, ODbL. City data: <a href="https://opendata.charlottesville.org">City of Charlottesville Open Data</a>, CC BY 4.0. <a href="${up}#records">All sources</a></p>
</div></footer>
</body>
</html>
`;

  // ---------- what the records say near a place ----------
  const fronts = json("walk/fronts.json"), facts = json("walk/parcel-facts.json").parcels, routes = json("layers/bus-routes.json"), signs = json("walk/signs.json").signs;
  const height = new Map(json("walk/heights.json").rows.map(r => [r[0], r[1]])), parcelOf = new Map(fronts.structures.map(s => [s[0], fronts.parcels[s[1]]]));
  const buildings = [];
  for (const f of readdirSync(resolve(root, "data/walk/tiles")))
    for (const t of Object.values(json("walk/tiles/" + f)))
      for (const b of t.b) {
        const r = b[5][0][0];
        let x = 0, y = 0;
        for (let k = 0; k < r.length; k += 2) x += r[k], y += r[k + 1];
        if (b[1] === ROTUNDA) height.set(b[0], HEIGHT_FT); // measured, as the walk draws it
        buildings.push({row: b[0], x: x / r.length / 5, y: y / r.length / 5}); // the middle of its corners, in feet
      }
  const names = list => list.length < 2 ? list.join("") : list.slice(0, -1).join(", ") + " and " + list.at(-1);
  const tops = (list, k) => [...list.reduce((c, v) => c.set(v, (c.get(v) || 0) + 1), new Map())].sort((a, b) => b[1] - a[1]).slice(0, k).map(e => e[0]);
  function near(p) {
    const X = p.point[0] / 10, Y = p.point[1] / 10, away = (x, y) => Math.hypot(x - X, y - Y), close = (x, y) => away(x, y) <= NEAR;
    const all = buildings.filter(b => close(b.x, b.y)), parcels = [...new Set(all.map(b => parcelOf.get(b.row)).filter(Boolean))];
    const plan = parcels.map(q => facts[q[0]]).filter(Boolean), years = parcels.map(q => q[4]).filter(y => y > 1700);
    const named = signs.map(s => [away(s[0] / 10, s[1] / 10), s[2]]).filter(s => s[0] <= NEAR).sort((a, b) => a[0] - b[0]).map(s => s[1]);
    const stops = routes.stops.filter(s => close(...s.point)), [lon, lat] = unproject(X, Y);
    return {count: all.length, oldest: years.length >= 5 ? Math.min(...years) : null, tallest: Math.round(Math.max(0, ...all.map(b => height.get(b.row) || 0))),
      named: [...new Set(named)].slice(0, 8), hoods: tops(plan.map(q => q.hood).filter(Boolean), 2),
      historic: tops(plan.flatMap(q => [q.adc && q.adc + " design control district", q.conservation && q.conservation + " historic conservation district"]).filter(Boolean), 3),
      stops: stops.length, lines: [...new Set(stops.flatMap(s => s.routes))].sort((a, b) => a - b), lat: lat.toFixed(5), lon: lon.toFixed(5)};
  }

  // ---------- a page for each place ----------
  for (const p of m.places) {
    const f = near(p), path = `places/${p.key}/`, name = p.name.replace(/^The /, "the "), rows = [];
    const row = (k, v) => v && rows.push(`<tr><th scope="row">${esc(k)}</th><td>${v}</td></tr>`);
    // The trail's place is in the woods, so its page says what the walk has of the trail and what it does not know.
    const trail = p.key === "rivanna-trail" && json("walk/trail.json").stretches, total = k => trail.reduce((a, s) => a + s[k], 0);
    if (trail) {
      row("Trail mapped in OpenStreetMap", `${(total("feet") / 5280).toFixed(1)} miles in ${trail.length} stretches`);
      row("Gaps between them", `${trail.length}, ${(total("gap") / 5280).toFixed(1)} miles in straight lines`);
      row("Access", `The trail crosses private land by permission of its owners, and access can change. Check <a href="https://www.rivannatrails.org">the Rivanna Trails Foundation's map</a>.`);
    }
    row("Buildings drawn", f.count ? n(f.count) : trail && "None");
    row("Oldest year built, from the City assessor", f.oldest);
    row("Tallest building", f.tallest && f.tallest + " ft");
    row("Neighborhood", esc(names(f.hoods)));
    row("Historic area", esc(names(f.historic)));
    row("Bus stops", f.stops && `${f.stops}, on ${f.lines.length === 1 ? "route" : "routes"} ${esc(names(f.lines))}`);
    row("Named on OpenStreetMap", esc(names(f.named)));
    row("Latitude and longitude", `${f.lat}, ${f.lon}`);
    const county = (m.areas || []).find(a => a.key === p.area)?.county, where = county ? `${county}, Virginia, just outside Charlottesville` : "Charlottesville, Virginia";
    const about = p.then ? `See one block of Vinegar Hill, Charlottesville, as it stood in February ${p.then}, in 3D, free in your browser. Drawn from a fire insurance map.` : `Walk around ${name} in ${where}, in 3D, free in your browser.${f.count > 1 ? ` See ${n(f.count)} buildings within ${NEAR} ft, drawn from public records.` : " Drawn from public records."}`;
    write(path + "index.html", shell({title: `${p.name}, ${county || "Charlottesville"}: walk it in 3D`, about, path, up: "../../", image: `img/${p.key}.jpg`,
      head: ld({"@type": "Place", name: p.name, url: `${site}/${path}`, image: `${site}/img/${p.key}.jpg`, geo: {"@type": "GeoCoordinates", latitude: Number(f.lat), longitude: Number(f.lon)},
        containedInPlace: county ? {"@type": "AdministrativeArea", name: county, address: {"@type": "PostalAddress", addressRegion: "VA", addressCountry: "US"}}
          : {"@type": "City", name: "Charlottesville", address: {"@type": "PostalAddress", addressLocality: "Charlottesville", addressRegion: "VA", addressCountry: "US"}}}),
      body: `<h1>${esc(p.name)}</h1>
<p class="lead">${trail ? `Follow the Rivanna Trail round ${where}, one mapped stretch at a time.` : p.key === "scott-stadium" ? "Stand on the field of Scott Stadium, the University of Virginia's football ground, with its two decks of seats round you." : p.then ? `See one block of Vinegar Hill as it stood in February ${p.then}: 44 buildings, among them Zion Union Baptist Church, drawn from a fire insurance map.` : p.key === "ting-pavilion" ? "Stand at the east end of the Downtown Mall, before the white tent of the Ting Pavilion and its steel arch. Walk under it, or go on from there to anywhere in the city." : `Stand on the street at ${esc(name)} in ${where}, and walk or bike from there to anywhere in the city.`}</p>
<p><a class="go" href="../../walk/#${esc(p.key)}">Walk here in 3D</a></p>
<img src="../../img/${esc(p.key)}.jpg" alt="${esc(p.name)} in the 3D walk" width="640" height="400">
<p class="hint">The picture is from the walk. ${p.then ? "Roofs, windows, doors, colours and the ground are drawn, and most heights are estimated" : "Facades, tree shapes, cars and people are drawn"}.</p>
${p.then ? `<p>Vinegar Hill was a center of Black life in Charlottesville. Voters narrowly approved clearing it in 1960, and demolition began in 1964 (<a href="https://weblink.charlottesville.org/Public/0/edoc/793320/2019_Vinegar%20Hill%20Poster%201_HRC.pdf">the City's Historic Resources Committee, 2019</a>, and <a href="https://encyclopediavirginia.org/entries/urban-renewal-in-charlottesville/">Encyclopedia Virginia</a>). A map made for insurers says nothing about the people who lived here. The rest of Vinegar Hill is not drawn.</p>
<p>This is a first version. Did you or your family know this place? <a href="mailto:qfennessy@gmail.com?subject=Vinegar%20Hill%20in%20Open%20Charlottesville">Tell us what is wrong or missing</a>.</p>
<h2>Within ${NEAR} ft today</h2>` : `<h2>Within ${NEAR} ft</h2>`}
<div class="scroll"><table><tbody>${rows.join("\n")}</tbody></table></div>
<p class="hint">From ${county ? "the State (VGIN)" : "the City of Charlottesville"}, OpenStreetMap and USGS, put together on ${day(m.snapshot)}. Buildings that were torn down are missing${county ? ". The State gives no year built or use" : ", and many old years look like round guesses"}.</p>
<h2>Other places</h2>
<ul class="others">${m.places.filter(q => q !== p).map(q => `<li><a href="../${esc(q.key)}/">${esc(q.name)}</a></li>`).join("")}</ul>`}));
  }
  write("404.html", shell({title: "Page not found: Open Charlottesville", about: "There is no page at this address.", path: null, up: "/",
    body: `<h1>There is no page here</h1>
<p class="lead">The address may be old or mistyped.</p>
<p><a class="go" href="/walk/">Start walking</a></p>
<ul class="others"><li><a href="/">Home page</a></li>${m.places.map(q => `<li><a href="/places/${esc(q.key)}/">${esc(q.name)}</a></li>`).join("")}</ul>`}));

  // ---------- the list of data files ----------
  const base = `${site}/walk/data/`, sent = p => resolve(dist, "walk/data", p), bytes = p => {
    const s = statSync(sent(p));
    return s.isDirectory() ? readdirSync(sent(p)).reduce((t, f) => t + statSync(resolve(sent(p), f)).size, 0) : s.size;
  };
  // bundle.mjs has written the large map files with steps for positions (walk/src/steps.mjs).
  const table = p => {
    const list = TABLES.filter(t => p === `walk/${t[0]}.json`);
    return list.map(([, key, by]) => `. ${key} is by columns: the first list in it holds the first value of every row${by.length ? `, and in the lists numbered ${by.join(", ")}, counted from 0, every value after the first is the step from the one before it` : ""}`).join("");
  };
  const steps = p => table(p) + (/^(osm|city)\/.*json$/.test(p) && JSON.parse(readFileSync(sent(p), "utf8")).differences ? ". In each line or ring, every point after the first is the step from the one before it" : "");
  const layers = json("maplayers/index.json").layers.map(l => ["maplayers/" + (l.file || (l.folder ? l.folder + "index.json" : l.picture.file)), `${l.title}, a layer of the city map. ${l.note}`, l.source, l.url, {"CC BY 4.0": CC, "ODbL 1.0": ODBL}[l.licence] || l.licence_url || null, l.licence,
    l.folder ? "Feet from the origin. The list names square WebP pictures in five sizes, in the same folder" : l.picture ? "A picture. west and north are feet from the origin to its top left corner, and each pixel is " + l.picture.cell + " ft" : "Whole feet from the origin. Names, colours and the meaning of each row are in maplayers/index.json"]);
  layers.unshift(["maplayers/index.json", "The layers of the city map: names, colours, notes, sources and what the numbers in each layer's file mean", "Open Charlottesville. Each layer names its own source", REPO, null, "Each layer names its own", "No positions of its own. A row starts with the number of its line in key, and its last facts fill {0}, {1} in say"]);
  const files = [...DATA, ...layers].map(([path, holds, source, page, licence, terms, units]) => ({url: base + (path.endsWith("/") ? "walk/manifest.json" : path), path: "walk/data/" + path, holds, source, source_url: page, licence: terms, licence_url: licence, units: units + steps(path), bytes: bytes(path),
    ...(path.endsWith("/") ? {note: "The url is the list of tiles. Each tile's file is relative to walk/data/walk/."} : {})}));
  write("data/index.json", JSON.stringify({title: "Open Charlottesville data files", home: site + "/", put_together: m.snapshot, code: REPO,
    coordinates: {crs: m.crs, name: "NAD83 / Virginia South, US survey feet", origin: m.origin, how: "Turn a position into feet from the origin, using the units given with each file. Then add the origin to get EPSG:2284 east and north."},
    limits: LIMITS, files}, null, 1) + "\n");

  // ---------- for crawlers ----------
  const pages = ["", "walk/", ...m.places.map(p => `places/${p.key}/`)];
  write("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${pages.map(p => `<url><loc>${site}/${p}</loc><lastmod>${changed}</lastmod></url>`).join("\n")}\n</urlset>\n`);
  write("robots.txt", `# Everyone is welcome, AI crawlers included. A guide for agents: ${site}/llms.txt\nUser-agent: *\nAllow: /\n\nSitemap: ${site}/sitemap.xml\n`);
  write("llms.txt", `# Open Charlottesville

> A free, walkable 3D map of Charlottesville, Virginia, drawn from open public records. It is an independent project, not a City of Charlottesville or University of Virginia site.

Data was put together on ${m.snapshot}. The 3D walk needs a browser with WebGL. To answer questions about the city, read the place pages or the data files instead.

## Pages

- [Home](${site}/): what it is, every source, and who makes it
- [The walk](${site}/walk/): the 3D city
${m.places.map(p => `- [${p.name}](${site}/places/${p.key}/): what the records say within ${NEAR} ft`).join("\n")}

## Links into the walk

- \`${site}/walk/#rotunda\` opens a named place. The names are: ${m.places.map(p => p.key).join(", ")}
- \`${site}/walk/#at=38.0307,-78.4811,297\` opens any spot in the walk: latitude, longitude, then a compass heading. [How other city walks can use this](${REPO}/blob/main/docs/city-links.md)
- \`${site}/walk/#2618,-2260,297\` opens a spot: feet east and north of the origin, then a compass heading
- Add \`?mode=geometry\` before the # for records only, \`?survey=1\` for the 2023 sidewalk survey, or \`?year=1920\` for the buildings of today that stood then

## Data

- [List of data files](${site}/data/index.json): source, licence, size and coordinates of each
- [Sources in full](${REPO}/blob/main/SOURCES.md)
- [Code](${REPO}): MIT

## Limits

${LIMITS.map(l => "- " + l).join("\n")}
- Owner names, crime and contact details are left out on purpose.
- When you use the data, credit the City of Charlottesville and OpenStreetMap contributors. VGIN data is CC0, and we credit it too.
`);

  // ---------- for phones, browsers and people who find a security fault ----------
  write("manifest.webmanifest", JSON.stringify({name: "Open Charlottesville", short_name: "Cville Walk", description: "Walk any street in Charlottesville, Virginia, in 3D.", start_url: "/walk/", scope: "/", display: "standalone", background_color: "#e7eff1", theme_color: "#176d78",
    icons: [192, 512].map(s => ({src: `/icon-${s}.png`, sizes: `${s}x${s}`, type: "image/png"}))}, null, 1) + "\n");
  const until = new Date(Date.now() + 330 * 864e5).toISOString().slice(0, 10); // each build renews it, and the standard wants under a year
  write(".well-known/security.txt", `Contact: ${site}/#contact\nExpires: ${until}T00:00:00Z\nPreferred-Languages: en\nCanonical: ${site}/.well-known/security.txt\n`);
  cpSync(resolve(here, "icons"), dist, {recursive: true});

  // ---------- words for the home page and the walk ----------
  const home = ld({"@graph": [
    {"@type": "WebSite", "@id": site + "/#site", name: "Open Charlottesville", url: site + "/", description: "A walkable 3D Charlottesville, Virginia, drawn from open public records.", inLanguage: "en"},
    {"@type": "WebApplication", name: "Charlottesville Walk", url: site + "/walk/", applicationCategory: "TravelApplication", operatingSystem: "Any", browserRequirements: "Needs WebGL", isAccessibleForFree: true, image: site + "/img/share.jpg",
      offers: {"@type": "Offer", price: 0, priceCurrency: "USD"}, isPartOf: {"@id": site + "/#site"}},
    // Only files with a stated licence are offered as datasets.
    ...files.filter(f => f.licence_url).map(f => ({"@type": "Dataset", name: "Charlottesville: " + f.holds, description: `${f.holds}, for Charlottesville, Virginia, converted for the Open Charlottesville walk. Source: ${f.source}. Terms: ${f.licence}.`,
      license: f.licence_url, isBasedOn: f.source_url, dateModified: m.snapshot, isAccessibleForFree: true, spatialCoverage: "Charlottesville, Virginia", creator: {"@type": "Organization", name: f.source},
      distribution: {"@type": "DataDownload", encodingFormat: "application/json", contentUrl: f.url}})),
  ]});
  return {home, placeLinks: m.places.map(p => `<li><a href="../places/${esc(p.key)}/">${esc(p.name)}</a></li>`).join("")};
}
