// Data loading and block streaming. Reads the walk manifest, the terrain, every OpenStreetMap, City
// and MBTA layer the manifest names, and the walk tiles; decides which 1,000 ft tiles to draw and at
// what detail. Owns no three.js object.
//
// Interface (see README.md, "Modules"):
//   createData(ctx) -> data
//   data.load()                   manifest and terrain; sets data.manifest, data.terrain, data.viewerTerrain
//   data.loadLayers(city)         every layer; sets data.layers, data.items, data.heights, data.trees,
//                                 data.stations, data.boundary, data.streets and data.nav
//   data.walkTile(key)            Promise of a walk tile {tile, b: structures, p: parcel parts, w: the City's walkways, r: its streets}
//   data.plan(x, y, mode)         {wanted: [{i, j, key, d, level}], drop: [key]}: what to build or drop
//   data.radius(mode)             loading radius in feet
import {shapeOf, sizeOf} from "./drains.mjs";
import {POSTS} from "./scanned.mjs";
import {heightsTable} from "./meshes.mjs";
import {createNavigator} from "../../../viewer/navigation.mjs";
import {TILE_FT, bucket, nearLayers, numbered, terrain, tileKey, tileOf, tilesNear, treeRecords} from "./geo.mjs";
import {deckIndex} from "./decks.mjs";
import {coverGrid} from "./cover.mjs";
import {createLots} from "./lots.mjs";
import {streetSection, walkGraph} from "./streets.mjs";
import {fromSteps, placed} from "./steps.mjs";
import {trailIndex} from "./trail.mjs";
import {opened, skywalksTable} from "./skywalks.mjs";

const NEAR = 640; // ft: what the first view waits for (app.mjs)
const ROOT = "";

// index.html asks the browser for these while the program itself is still on its way.
const FIRST = ["data/layers/terrain.json", "data/layers/terrain-fine.json", "data/walk/manifest.json", "data/walk/decks.json"];
// Files asked for before they are needed, so that they come together and not one after the other.
const asked = new Map();
function ask(path) {
  if (asked.has(path)) return;
  const p = fetch(ROOT + path);
  p.catch(() => {}); // getJSON meets the error
  asked.set(path, p);
}
/** The answer for a file, asked for now if it was not before. */
function take(path) {
  const early = asked.get(path);
  asked.delete(path);
  return early || fetch(ROOT + path);
}
async function getJSON(path) {
  const res = await take(path);
  if (!res.ok) throw new Error(path + " " + res.status);
  return fromSteps(await res.json());
}

/**
 * The terrain in the shape viewer/terrain.js drapes against: {enabled, data.grid.west/north,
 * elevationAt, slopeAt, normalAt}. Heights are the Medford drawn surface, so draped street pieces,
 * structures and the walker all stand on the same ground.
 */
export function viewerTerrain(t, normal) {
  const e = 2;
  const slopeAt = (x, y, out = [0, 0]) => {
    out[0] = (t.surface(x + e, y) - t.surface(x - e, y)) / (2 * e);
    out[1] = (t.surface(x, y + e) - t.surface(x, y - e)) / (2 * e);
    return out;
  };
  return {
    enabled: true,
    rises: (i, j) => !t.falls(i, j), // which way terrain() splits a square, because large pieces must be cut there too
    data: {grid: {west: t.west, north: t.north}},
    elevationAt: (x, y) => t.surface(x, y),
    slopeAt,
    normalAt(x, y, target) {
      const [a, b] = slopeAt(x, y);
      return (target || normal()).set(-a, 1, b).normalize();
    },
  };
}

/** The deck that a mapped bridge outline belongs to, or undefined. */
function under(decks, g) {
  const ring = Array.isArray(g[0]) ? g[0] : g;
  let x = 0, y = 0;
  for (let k = 0; k < ring.length; k += 2) (x += ring[k]), (y += ring[k + 1]);
  return decks.at(x / ring.length / 5, y / ring.length / 5).find(h => h.d.kind !== "rail")?.d;
}

export function createData(ctx) {
  const packs = new Map(); // tile files hold a 4 by 4 square of tiles, so the walk stays under a few hundred files
  const data = {
    manifest: null, terrain: null, viewerTerrain: null,
    layers: {}, items: new Map(), heights: null, levels: null, skywalks: null, decks: null, trees: [], drains: [], stations: [], transit: {}, boundary: null,
    streets: null, nav: null, trail: null, tiles: new Map(),
  };

  // where(manifest): the spot that the walk opens on, {x, y} in feet.
  data.load = async where => {
    for (const path of FIRST) ask(path);
    const cover = getJSON("data/walk/cover.json").then(coverGrid).catch(err => (console.warn("The land cover could not load: " + err.message), null)); // beside the others, so nothing waits for it
    data.manifest = await getJSON("data/walk/manifest.json");
    const layers = Object.fromEntries(data.manifest.layers.map(r => [r.key, r]));
    for (const ref of [...data.manifest.osm.layers, ...data.manifest.city.layers]) if (ref.key !== "walkways") ask(ref.path);
    // The buildings and trees round the first spot, which would wait for all of the above.
    const spot = where(data.manifest), near = new Set(tilesNear(spot.x, spot.y, data.block()).map(t => t.key));
    for (const file of new Set(data.manifest.tiles.filter(t => near.has(tileKey(...t.tile))).map(t => t.file))) {
      ask("data/walk/" + file);
      ask("data/walk/" + file.replace("tiles/", "crowns/"));
    }
    data.terrain = terrain(...await Promise.all([getJSON(layers.terrain.path), getJSON(FIRST[1])]), POSTS);
    data.viewerTerrain = viewerTerrain(data.terrain, () => new ctx.THREE.Vector3());
    data.cover = await cover;
    return data;
  };

  data.loadLayers = async city => {
    const m = data.manifest;
    const items = new Map(), raw = {};
    let boundary = null, stations = [], heights = null, levels = null, skywalks = null, trees = [], drains = [];
    // The bridges come first: what lies on one is marked with its deck, so the ground does not draw it in the cut below.
    const then = ctx.get("then"), full = {}, trim = (list, key) => (then ? then.trim((full[key] = list), key) : list); // the city on old maps (then.mjs)
    await then?.ready();
    const deckDoc = await getJSON("data/walk/decks.json"), decks = deckIndex(deckDoc, data.terrain.surface), deckOf = new Map(decks.list.flatMap(d => d.ways.map(id => [id, d])));
    decks.sources = deckDoc.sources;
    for (const d of decks.list) d.tags = {};
    const tasks = m.osm.layers.map(async ref => {
      const d = await getJSON(ref.path);
      if (ref.key !== "boundary") d.features = trim(d.features, "osm:" + ref.key);
      if (ref.key === "streets" || ref.key === "paths") for (const f of d.features) if (deckOf.has(f.id)) (f.deck = deckOf.get(f.id)).tags = f.tags;
      if (ref.key === "boundary") return void (boundary = d.features.flatMap(f => f.g));
      raw["osm:" + ref.key] = d.features;
      const lines = d.features.filter(f => f.kind === "line" && (ref.key === "water" || ref.key === "crossings"));
      const rest = d.features.filter(f => !lines.includes(f));
      bucket(rest, items, "osm:" + ref.key);
      bucket(lines, items, "osm:" + ref.key + "-line");
    });
    const layers = Object.fromEntries(m.layers.map(r => [r.key, r]));
    tasks.push(getJSON("data/walk/trail.json").then(d => (data.trail = trailIndex(d))));
    tasks.push(getJSON(layers["service-shapes"].path).then(d => {
      const names = new Map(d.routes.map(r => [r.id, r.name]));
      bucket(d.shapes.map(s => ({g: s.line.flat().map(v => Math.round(v * 10)), route: s.route, name: names.get(s.route)})), items, "mbta:rail");
      // For Geometry, the line on the ground without the parts drawn on a bridge or a bank (decks.mjs).
      const low = [], up = (x, y) => decks.at(x, y).some(h => h.d.kind === "rail" && h.d.year && h.air > 0.5);
      for (const s of d.shapes) for (let k = 1, run = null; k < s.line.length; k++) {
        const [a, b] = [s.line[k - 1], s.line[k]], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 10));
        for (let i = 0; i <= n; i++) {
          const x = a[0] + (b[0] - a[0]) * i / n, y = a[1] + (b[1] - a[1]) * i / n;
          if (up(x, y)) run = null;
          else {
            if (!run) low.push(run = []);
            run.push(Math.round(x * 10), Math.round(y * 10));
          }
        }
      }
      bucket(low.filter(g => g.length > 2).map(g => ({g})), items, "mbta:rail-low");
      stations = d.stations;
      data.transit.rail = d;
    }));
    tasks.push(getJSON(layers["bus-routes"].path).then(d => {
      const lines = [];
      for (const r of d.routes) for (const p of r.patterns) if (p.typicality === "typical") lines.push({g: p.line.flat().map(v => Math.round(v * 10)), route: r.name, toward: p.toward});
      data.transit.bus = d;
      bucket(trim(lines, "bus"), items, "mbta:bus");
      bucket(trim(d.stops.map(s => ({g: s.point.map(v => Math.round(v * 10)), stop: s})), "stops"), items, "mbta:stops");
    }));
    if (city && m.city) {
      tasks.push(...m.city.layers.filter(ref => ref.key !== "walkways").map(async ref => { // those come with the walk tiles
        const features = trim((await getJSON(ref.path)).features, "city:" + ref.key);
        if (ref.key === "bridges") for (const f of features) f.deck = under(decks, f.g);
        raw["city:" + ref.key] = features;
        bucket(features, items, "city:" + ref.key);
      }));
      tasks.push(getJSON(m.city.heights.path).then(d => (heights = heightsTable(d, ([row, ft, src, was, wasSrc]) =>
        [row, {ft, source: d.sources[src], was: was || 0, wasSource: d.sources[wasSrc] || ""}]))));
      tasks.push(getJSON(m.city.heights.levels).then(d => (levels = new Map(d.rows.map(([row, survey, parts]) => [row, {source: d.sources[survey], parts}])))));
      tasks.push(getJSON("data/walk/road-sides.json").then(d => (data.sides = new Map(Object.entries(d.sides).map(([id, s]) => ["way/" + id, s]))))
        .catch(err => console.warn("The edges of the streets are not loaded; their width is used.", err)));
      tasks.push(getJSON("data/walk/skywalks.json").then(d => (skywalks = skywalksTable(d)))
        .catch(err => console.warn("Bridges between buildings not loaded; they are drawn down to the ground.", err)));
      tasks.push(getJSON(m.city.trees.path).then(d => {
        trees = treeRecords(d);
        bucket(trees.map(t => ({g: [t.x * 10, t.y * 10], kind: t.kind, tree: t})), items, "city:trees");
      }));
      tasks.push(getJSON(m.city.drains.path).then(d => {
        d.rows = d.rows.filter(r => !then?.hides(r[0] / 10, r[1] / 10));
        drains = d.rows.map(r => {
          const o = {x: r[0] / 10, y: r[1] / 10, ...Object.fromEntries(d.fields.map((f, k) => [f, d.values[r[k + 2]]]))};
          o.size = sizeOf(o.Size);
          o.shape = shapeOf(o.VDOTDIClass, o.size);
          return o;
        });
        bucket(d.rows.map(r => ({g: [r[0], r[1]]})), items, "city:storm-drains");
      }));
    }
    await Promise.all(tasks);
    // Under a bridge between two buildings there is open air, also in the measured roof levels (skywalks.mjs).
    for (const [row, parts] of skywalks?.levels || []) if (levels?.has(row)) levels.set(row, {...levels.get(row), parts});
    heights = then ? then.heights(heights) : heights;
    if (then?.on()) for (const f of raw["osm:streets"]) if (f.cut) data.sides?.delete(f.id); // measured along the whole line
    Object.assign(data, {layers: raw, today: then ? {...raw, ...full} : raw, items, boundary, stations, heights, levels, skywalks, decks, trees, drains});
    // The sections near the walker (data.section) keep the order of the records, which decides what goes first where two meet.
    numbered(raw);
    sections.clear();
    const all = (data.streets = streetSection(raw, trees, data.manifest.stall_trees));
    // What is asked at one spot is asked of the section there.
    all.onMall = (x, y) => data.section(x, y).onMall(x, y);
    all.onWalk = (x, y) => data.section(x, y).onWalk(x, y);
    all.lots = createLots(raw["osm:streets"] || [], {inLot: (x, y) => data.section(x, y).lotGrid.within(x * 10, y * 10) >= 0, onWalk: all.onWalk,
      trunks: [...data.manifest.stall_trees || [], ...trees.map(t => [t.x, t.y])]});
    data.nav = data.streets.paths.length ? createNavigator(walkGraph(data.streets.paths, raw["osm:paths"] || [])) : null;
    return data;
  };

  /**
   * The street section (streets.mjs) round a point in feet, from the records of the tiles up to 2,000 ft away. To fit kerbs, paint and
   * ramps for the whole city takes seconds on a phone, and a visitor sees one street.
   */
  const sections = new Map();
  data.section = (x, y) => {
    const key = tileKey(...tileOf(x, y));
    let s = sections.get(key);
    if (!s) {
      const near = nearLayers(data.items, x, y);
      s = streetSection(near, (near["city:trees"] || []).map(f => f.tree), [], !!data.layers["city:sidewalks"]?.length);
      s.lots = data.streets.lots;
      Object.defineProperty(s, "surface", {get: () => data.streets.surface});
      for (const old of [...sections.keys()].slice(0, Math.max(0, sections.size - 8))) sections.delete(old);
    } else sections.delete(key);
    sections.set(key, s); // the last one asked for goes last
    return s;
  };

  data.walkTile = key => {
    if (data.tiles.has(key)) return data.tiles.get(key);
    const entry = data.manifest.tiles.find(t => tileKey(...t.tile) === key);
    const p = entry ? (packs.has(entry.file) ? packs : packs.set(entry.file, getJSON("data/walk/" + entry.file))).get(entry.file).then(pack => {
      // A footbridge of the Rivanna Trail that the City outlines as a structure is not raised as a building (build/trail.py).
      const t = pack[key], over = data.trail?.covers;
      // Once: the pack is kept, and read again when the city turns to an old year and back.
      if (t && !t.placed) {
        t.placed = true;
        if (t.steps) for (const [list, k] of [[t.b, 5], [t.p, 3]]) for (const r of list) placed(r[k]);
        if (t.w) t.w = t.w.map(([id, g]) => ({id, kind: "polygon", p: {Type: "WALKWAY"}, g: placed(g)}));
        if (t.r) t.r = t.r.map(g => ({kind: "polygon", p: {Type: "ROAD"}, g: placed(g)}));
      }
      const then = ctx.get("then");
      if (!t || !then?.on()) return t ? {...t, b: opened(over?.size ? t.b.filter(b => !over.has(b[0])) : t.b, data.skywalks)} : t;
      const off = poly => !then.hides(poly[0][0] / 10, poly[0][1] / 10);
      return {...t, w: t.w && then.trim(t.w, "city:walkways"), r: t.r && then.trim(t.r, "city:roads"), p: t.p.filter(p => p[3].some(off)),
        b: [...opened(t.b.filter(b => !over?.has(b[0]) && !then.hidesRow(b[0])), data.skywalks), ...then.rows(key)]};
    }) : Promise.resolve({tile: key.split("_").map(Number), b: [], p: []});
    data.tiles.set(key, p);
    return p;
  };

  data.take = take;
  // Whether path i of data.nav is a footway rather than a street (walkGraph).
  data.footway = i => i >= (data.streets?.paths.length ?? Infinity);
  // How far the street section is drawn round the walker (ground.mjs), and what the first view waits for (app.mjs).
  data.block = () => (ctx.phone() ? 420 : 640);
  data.radius = mode => (ctx.phone() ? 1400 : 2000) * (mode === "illustrated" ? 0.75 : 1);

  // Detail of a tile by its distance: 3 is vector ground (geometry mode only; illustrated mode draws a
  // street section block near the camera instead), 2 a fine raster, 1 a coarse one.
  data.level = (d, mode) => (mode === "geometry" && d <= (ctx.phone() ? 200 : 320) ? 3 : d <= 900 ? 2 : 1);

  data.plan = (x, y, mode, built) => {
    const r = data.radius(mode), b = data.terrain.bounds;
    const wanted = tilesNear(x, y, r)
      .filter(w => (w.i + 1) * TILE_FT > b.west && w.i * TILE_FT < b.east && (w.j + 1) * TILE_FT > b.south && w.j * TILE_FT < b.north)
      .map(w => ({...w, level: data.level(w.d, mode)}));
    const keys = new Set(wanted.map(w => w.key));
    const drop = [...built].filter(key => {
      const [i, j] = key.split("_").map(Number);
      return !keys.has(key) && Math.hypot((i + 0.5) * TILE_FT - x, (j + 0.5) * TILE_FT - y) > r + 900;
    });
    return {wanted, drop};
  };

  return data;
}
