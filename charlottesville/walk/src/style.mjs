// The two drawing modes. Geometry mode draws only what the records give, in flat colours keyed by
// source. Illustrated mode adds labelled illustration on top. Every pass names its source; a pass
// that invents anything carries `illustration`, and geometry mode may hold none.

export const SOURCES = {
  MassGIS: "City of Charlottesville structures and parcels; in Albemarle County, Virginia statewide outlines and parcels (VGIN); OpenStreetMap buildings outside the city",
  City: "City of Charlottesville Open Data (CC BY 4.0; bus routes: no licence listed)",
  OSM: "(c) OpenStreetMap contributors",
  MBTA: "City of Charlottesville GIS: CAT routes, stops and rail lines",
  USGS: "USGS 3DEP terrain",
};

// OpenStreetMap street classes, widest first. Widths are illustration: OpenStreetMap rarely maps them.
const ROAD_FT = {motorway: 44, trunk: 40, primary: 40, secondary: 34, tertiary: 30, unclassified: 24,
  residential: 24, living_street: 20, service: 12, track: 10, busway: 12};

/** Illustrated street width in feet: the mapped `width` tag (metres) when it is a number, else 12 ft for each mapped lane or a class default, whichever is wider. */
export function roadWidth(tags) {
  const w = parseFloat(tags.width);
  if (Number.isFinite(w) && w > 2 && w < 40) return w * 3.2808;
  const k = String(tags.highway || "").replace(/_link$/, "");
  return ROAD_FT[k] ? Math.max(ROAD_FT[k], Math.min(8, parseInt(tags.lanes, 10) || 0) * 12) : 0;
}

const isRoad = f => f.tags && ROAD_FT[String(f.tags.highway || "").replace(/_link$/, "")] !== undefined &&
  !/^(proposed|construction)$/.test(f.tags.highway);
/** A mapped parking aisle beyond the city line (c), where few parking lots have a mapped outline: cars park about 18 ft deep on each side. */
export const AISLE_FT = 60;
/** The airport: the runway's width is mapped (45.72 m). No taxiway has a mapped width, so 50 ft is drawn. */
export const AIR_FT = {runway: 150, taxiway: 50};
export const isRunway = f => f.kind === "line" && f.tags.aeroway === "runway", isTaxiway = f => f.kind === "line" && f.tags.aeroway === "taxiway";
export const isPaved = f => f.kind !== "line"; // an outline; the rest are middle lines, drawn at a width
export const isAisle = f => !!f.c && f.tags.service === "parking_aisle";
const tree = f => f.kind === "tree";
const notTree = f => f.kind !== "tree";

const GEOMETRY = {
  name: "geometry",
  background: "#e4e6e8",
  ground: "#d7d4ca",
  groundSource: "USGS",
  passes: [
    {layer: "osm:parks", kind: "fill", color: "#f6d3b0", source: "OSM"},
    {layer: "city:parks-rec", kind: "outline", color: "#2f8f8a", width: 1.5, source: "City"},
    {layer: "city:open-space", kind: "outline", color: "#2f8f8a", width: 1.5, source: "City"},
    {layer: "city:cemeteries", kind: "outline", color: "#2f8f8a", width: 1.5, source: "City"},
    {layer: "city:recreation", kind: "outline", color: "#3aa39d", width: 1, source: "City"},
    {layer: "osm:water", kind: "fill", color: "#f2b98a", source: "OSM"},
    {layer: "city:ponds", kind: "fill", color: "#7cbfc0", source: "City"},
    {layer: "city:mystic-river", kind: "fill", color: "#7cbfc0", source: "City"},
    {layer: "city:streams", kind: "line", color: "#4fa7a8", width: 3, source: "City"},
    {layer: "city:parking", kind: "fill", color: "#c3dcd9", source: "City"},
    {layer: "osm:parking", kind: "fill", color: "#f3e0cb", source: "OSM"},
    {layer: "osm:aeroway", kind: "fill", filter: isPaved, color: "#e3e1ea", source: "OSM"},
    {layer: "osm:aeroway", kind: "line", color: "#d3cfdf", width: AIR_FT.taxiway, filter: isTaxiway, source: "OSM", illustration: "taxiway width"},
    {layer: "osm:aeroway", kind: "line", color: "#c2bdd4", width: AIR_FT.runway, filter: isRunway, source: "OSM"},
    {layer: "city:roads", kind: "fill", color: "#bfd3d6", source: "City"},
    {layer: "city:driveways", kind: "fill", color: "#a9d4d0", source: "City"},
    {layer: "city:walkways", kind: "fill", color: "#8fc9c4", source: "City"},
    {layer: "city:sidewalks", kind: "fill", color: "#6fbab4", source: "City"},
    {layer: "city:bridges", kind: "fill", color: "#0d4f6b88", source: "City"},
    {layer: "city:bridges", kind: "outline", color: "#0d4f6b", width: 2.5, source: "City"},
    {layer: "city:trails", kind: "line", color: "#2f8f8a", width: 1.5, dash: [6, 4], source: "City"},
    {layer: "city:asphalt-paint", kind: "line", color: "#0e5652", width: 1, source: "City"},
    {layer: "massgis:parcels", kind: "lot", color: "#3f4f73", width: 0.9, source: "MassGIS"},
    {layer: "osm:paths", kind: "line", color: "#e9a15c", width: 1.2, source: "OSM"},
    {layer: "osm:sidewalks", kind: "line", color: "#e48a3a", width: 1.6, source: "OSM"},
    {layer: "osm:water-line", kind: "line", color: "#f2b98a", width: 3, source: "OSM"},
    {layer: "osm:streets", kind: "line", color: "#c8571a", width: 2.2, source: "OSM"},
    {layer: "osm:crossings-line", kind: "line", color: "#a83c0c", width: 1.4, source: "OSM"},
    {layer: "mbta:bus", kind: "line", color: "#a479c2", width: 1.6, source: "MBTA"},
    {layer: "mbta:rail-low", kind: "line", color: "#6d2f94", width: 3.5, source: "MBTA"},
    {layer: "mbta:stops", kind: "dot", color: "#6d2f94", radius: 2.5, source: "MBTA"},
    {layer: "city:storm-drains", kind: "dot", color: "#123a8c", radius: 1.3, source: "City"},
    {layer: "osm:crossings", kind: "dot", color: "#a83c0c", radius: 2, source: "OSM"},
    {layer: "osm:signals", kind: "dot", color: "#6e1f00", radius: 3, source: "OSM"},
    {layer: "city:trees", kind: "dot", color: "#0b4a47", radius: 1.6, filter: tree, source: "OSM"},
    {layer: "city:trees", kind: "ring", color: "#0b4a47", radius: 1.6, width: 0.5, filter: notTree, source: "OSM"},
  ],
  building: {wall: "#c5cad4", roof: "#a3abba", slab: "#efebe0", slabRoof: "#f4f1e8", slabEdge: "#4b4336"},
  fog: [900, 2100],
  light: {hemi: 2.2, sun: 1.6},
};

const ILLUSTRATED = {
  name: "illustrated",
  background: "#bcd3e2",
  ground: "#a8b68c",
  groundIllustration: "ground colour",
  passes: [
    {layer: "osm:parks", kind: "fill", color: "#93ad72", source: "OSM", illustration: "park colour"},
    {layer: "city:parks-rec", kind: "fill", color: "#93ad72", source: "City", illustration: "park colour"},
    {layer: "city:open-space", kind: "fill", color: "#8ea86e", source: "City", illustration: "park colour"},
    {layer: "city:cemeteries", kind: "fill", color: "#9bb27c", source: "City", illustration: "park colour"},
    {layer: "city:recreation", kind: "fill", color: "#a5b98b", source: "City", illustration: "field colour"},
    {layer: "osm:water", kind: "fill", color: "#7fa9c2", source: "OSM", illustration: "water colour"},
    {layer: "city:ponds", kind: "fill", color: "#7fa9c2", source: "City", illustration: "water colour"},
    {layer: "city:mystic-river", kind: "fill", color: "#7fa9c2", source: "City", illustration: "water colour"},
    {layer: "city:streams", kind: "line", color: "#7fa9c2", width: 4, source: "City", illustration: "water colour"},
    {layer: "osm:water-line", kind: "line", color: "#7fa9c2", width: 4, source: "OSM", illustration: "water colour"},
    {layer: "osm:streets", kind: "road", color: "#6c6e72", filter: isRoad, source: "OSM",
      illustration: "street width (from its lanes or its class where none is measured)"},
    {layer: "city:roads", kind: "fill", color: "#6c6e72", source: "City", illustration: "paving colour"},
    {layer: "city:parking", kind: "fill", color: "#9c9890", source: "City", illustration: "paving colour"},
    {layer: "osm:parking", kind: "fill", color: "#9c9890", source: "OSM", illustration: "paving colour"},
    {layer: "osm:aeroway", kind: "fill", filter: isPaved, color: "#a9a69f", source: "OSM", illustration: "paving colour"},
    {layer: "osm:aeroway", kind: "line", color: "#9c9890", width: AIR_FT.taxiway, filter: isTaxiway, source: "OSM", illustration: "taxiway width"},
    {layer: "osm:aeroway", kind: "line", color: "#8f8c86", width: AIR_FT.runway, filter: isRunway, source: "OSM", illustration: "paving colour"},
    {layer: "osm:streets", kind: "line", color: "#9c9890", width: AISLE_FT, filter: isAisle, source: "OSM", illustration: "parking bays beside a mapped aisle"},
    {layer: "city:driveways", kind: "fill", color: "#9c9890", source: "City", illustration: "paving colour"},
    {layer: "city:walkways", kind: "fill", color: "#cfcbc2", source: "City", illustration: "paving colour"},
    {layer: "city:sidewalks", kind: "fill", color: "#cfcbc2", raise: 0.5, source: "City",
      illustration: "paving colour and kerb height"},
    {layer: "city:sidewalks", kind: "fill", color: "#5d3c33", own: true, filter: f => f.p.Type === "MALL", source: "City", illustration: "paving colour"},
    {layer: "osm:sidewalks", kind: "line", color: "#cfcbc2", width: 5, source: "OSM", illustration: "sidewalk width"},
    {layer: "osm:paths", kind: "line", color: "#c9b99a", width: 4, source: "OSM", illustration: "path width"},
    {layer: "city:bridges", kind: "fill", color: "#8d8a84", source: "City", illustration: "deck colour"},
    {layer: "city:bridges", kind: "outline", color: "#0d4f6b", width: 2, source: "City"},
    {layer: "city:trails", kind: "line", color: "#b9a67f", width: 3, source: "City", illustration: "trail width"},
    {layer: "osm:crossings-line", kind: "line", color: "#e9e5da", width: 6, source: "OSM",
      illustration: "crossing width"},
    {layer: "city:asphalt-paint", kind: "line", color: "#f4f1e6", width: 1, source: "City"},
    {layer: "massgis:parcels", kind: "lot", color: "#4a5a7a55", width: 0.6, source: "MassGIS"},
  ],
  building: {
    walls: ["#d9ccb6", "#cbb79c", "#bba78f", "#e2d8c6", "#aaa59b", "#c08a68", "#d3c2a3", "#b9b2a4"],
    // integration r3: a no-height marker in Illustrated is a neutral, ground-seated pad, not a bright slab
    roof: "#77706a", edge: "#5e5750", slab: "#8f8a80", slabRoof: "#a19b90", slabEdge: "#4b4336",
  },
  illustrations: ["sky and clouds", "sunlight and shadows", "ground colour", "surface colours and textures",
    "the thickness, sides, rails, piers and paint of bridges, the steel, stone walls and banks of the railway", "kerb lines and height", "paint line width", "parking bays beside the mapped aisles in Albemarle County", "the stalls of parking lots, and the cars in them", "the departures boards at the Amtrak station and the airport",
    // [gauntlet buildings] fronts drawn from the assessor record
    "roof forms and covers that are not measured or tagged (the card says which)", "eaves, rakes and cornices", "paint colours, and wall finishes where the assessor records none",
    "window bays and rhythm, glass, its reflections and rooms",
    "windows of the bridges between buildings",
    "downtown in 1907 and 1920, one block of Vinegar Hill in 1920, and the Corner and the University in 1907: roofs, windows, doors, colours, the words on signs, porch posts, and the look of the ground and streets",
    "doors, side entries, stoops, porches, porticoes, lanterns, foundations and bay windows",
    "shopfronts, shop doors, window displays, awnings, sign boards and their lamps (on buildings recorded or taken as shops, offices, repair garages or fire stations)",
    "open decks on parking garages, and roll-up doors on repair garages and fire stations (the kind of building is recorded)",
    "sign lettering: typeface and colours (the names are recorded in OpenStreetMap or by the City)",
    "the fronts of the Paramount and Jefferson theaters, Miller's, the Whiskey Jar, Mudhouse, the Twisted Branch Tea Bazaar and the Anderson Brothers Building: colours, windows, stonework, doors, signs and lights, drawn after photographs (their main heights are measured)",
    "a small outbuilding with no height or storeys, drawn as a one-storey garage or shed",
    // --- green.mjs (trees): what of a tree is drawn rather than recorded ---
    "tree branches, leaves and the stem below the crown (the canopy height map gives only the place, height and width)",
    "the habit of each tree (no species is recorded)", "far tree crowns",
    "tree pits", "mulch rings and contact shade at tree feet", "stakes beside young trees", "shrubs along park edges and house fronts",
    // --- end green.mjs ---
    // --- street life (src/life-streets.mjs LIFE_ILLUSTRATIONS; added by the street life builder) ---
    "signal mast arms, heads and phases at mapped OpenStreetMap signals", "street lamps, utility poles and wires, and their light at dusk (not mapped)",
    "street-name blades (names from OpenStreetMap)", "parked and moving vehicles and their lights", "people on the sidewalks",
    "bus stop poles at City-mapped stop points", "buses on City-mapped CAT routes (not live positions, not the timetable)",
    "the shape of each storm drain, and its last few feet to the curb (its place and size are City records)",
    "hydrants, litter bins and bus stop benches",
    "kerbside bins, benches, bike racks, newspaper boxes, mailboxes, parking meters and sign posts on shop, office and civic frontage",
    "lamp posts, planters, benches, bins, bike racks, meters, mailboxes, tables and folding boards on the Corner and West Main Street (tables and boards stand near shops and places to eat named in OpenStreetMap)",
    "lamp posts, planters, benches, bins, bike racks, cafe tables and folding boards on the Downtown Mall (cafe tables stand near places to eat named in OpenStreetMap)",
    "rail track along City-mapped rail lines",
    // --- end street life ---
    // light builder: the distance beyond the walk range (distance.mjs)
    "distant skyline: building outlines simplified to boxes at the same heights as up close", "distant ground colour",
    "colours of forest, field, pavement and water on open ground beyond the city, from the USGS land cover map of 2025 (squares about 100 ft wide)",
  ],
  fog: [700, 2000],
  light: {hemi: 1.9, sun: 2.2},
};

export const STYLES = {geometry: GEOMETRY, illustrated: ILLUSTRATED};
