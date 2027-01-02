// Build the site into dist/, ready to publish: node charlottesville/walk/bundle.mjs
// The landing page is dist/index.html. The walk and everything it loads are in dist/walk/.
// Uses esbuild and three from viewer/node_modules (npm ci --prefix viewer --ignore-scripts).
import {createRequire} from "node:module";
import {cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync} from "node:fs";
import {dirname, resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {buildLanding} from "../landing/build.mjs";
import {STEPS_OVER, TABLES, inColumns, inSteps, tileInSteps} from "./src/steps.mjs";
import {steepRows} from "./src/geo.mjs";
import {canopyRows, crownSquares} from "./src/green-plan.mjs";
import {createLots, inStall} from "./src/lots.mjs";
import {edgeGrid, streetGraph} from "./src/streets.mjs";
import {neighborhoodSpots} from "./src/search.mjs";
import {bucket, groundPosts} from "./src/geo.mjs";
import {POSTS} from "./src/scanned.mjs";
import {squaresOf} from "./src/first.mjs";

const here = dirname(fileURLToPath(import.meta.url)), root = resolve(here, "../.."), dist = resolve(root, "dist"), walk = resolve(dist, "walk");
const viewer = resolve(root, "viewer");
const esbuild = createRequire(resolve(viewer, "package.json"))("esbuild");
const read = f => readFileSync(resolve(root, f), "utf8");
const result = await esbuild.build({
  absWorkingDir: root, outdir: walk, entryPoints: {app: "charlottesville/walk/src/app.mjs", groundwork: "charlottesville/walk/src/groundwork.mjs"}, bundle: true, write: false, minify: !process.env.PLAIN, format: "iife",
  platform: "browser", target: "es2022", nodePaths: [resolve(viewer, "node_modules")], legalComments: "none", metafile: true,
  // Open Cambridge and Open Medford modules are MIT; keep the licences of all the code they carry.
  banner: {js: "/*! Charlottesville Walk. " + [["Open Cambridge and Open Medford", "LICENSE"], ["three.js", "viewer/THREE-LICENSE"], ["earcut", "viewer/EARCUT-LICENSE"],
    ["Boston Drive (sky cloud banks in viewer/lighting.js)", "viewer/BOSTON-DRIVE-LICENSE"]]
    .map(([name, f]) => name + ": " + read(f).trim().replace(/\*\//g, "* /")).join("\n\n") + " */"},
});
// What flies and what one drives loads when it is chosen (flight.mjs). It takes three.js from the walk, which has it already.
const shared = {name: "three from the walk", setup(build) {
  build.onResolve({filter: /^three$/}, () => ({path: "three", namespace: "walk"}));
  build.onLoad({filter: /.*/, namespace: "walk"}, () => ({contents: "module.exports = window.cvilleWalk.ctx.THREE;", loader: "js"}));
}};
const flyers = await esbuild.build({
  absWorkingDir: root, outdir: walk, entryPoints: {drone: "charlottesville/walk/src/drone.mjs", jetpack: "charlottesville/walk/src/jetpack.mjs", drive: "charlottesville/walk/src/drive.mjs"}, bundle: true, write: false, minify: !process.env.PLAIN, format: "iife",
  platform: "browser", target: "es2022", nodePaths: [resolve(viewer, "node_modules")], legalComments: "none", plugins: [shared],
  banner: {js: "/*! What flies and drives in Charlottesville Walk. The drone is from Open Cambridge: " + read("LICENSE").trim().replace(/\*\//g, "* /") +
    "\n\nThe flying of the jet pack is from Open Brookline: " + read("viewer/OPEN-BROOKLINE-LICENSE").trim().replace(/\*\//g, "* /") + " */"},
});
rmSync(dist, {recursive: true, force: true});
mkdirSync(walk, {recursive: true});
for (const f of [...result.outputFiles, ...flyers.outputFiles]) writeFileSync(f.path, f.text);
// The first screen's own styles come after the town's.
writeFileSync(resolve(walk, "walk.css"), read("charlottesville/walk/walk.css") + read("screen/screen.css"));
for (const [from, to] of [["data", "data"], ["LICENSE", "LICENSE.txt"]])
  cpSync(resolve(root, from), resolve(walk, to), {recursive: true});
cpSync(resolve(root, "charlottesville/cars"), resolve(walk, "cars"), {recursive: true, filter: f => !f.endsWith(".md")});
cpSync(resolve(root, "audio/sfx"), resolve(walk, "audio/sfx"), {recursive: true, filter: f => !f.endsWith(".py")});
// The large map files, with steps for positions (steps.mjs). The data index says which (landing/files.mjs).
const manifest = JSON.parse(read("data/walk/manifest.json"));
for (const {path} of [...manifest.osm.layers, ...manifest.city.layers]) {
  const text = read(path);
  if (text.length > STEPS_OVER) writeFileSync(resolve(walk, path), JSON.stringify(inSteps(JSON.parse(text))));
}
writeFileSync(resolve(walk, "data/layers/terrain.json"), JSON.stringify(steepRows(JSON.parse(read("data/layers/terrain.json")))));
// The long tables by columns.
for (const f of new Set(TABLES.map(t => t[0]))) {
  const doc = JSON.parse(read(`data/walk/${f}.json`));
  for (const [, key, steps] of TABLES.filter(t => t[0] === f)) doc[key] = inColumns(doc[key], steps);
  writeFileSync(resolve(walk, `data/walk/${f}.json`), JSON.stringify(doc));
}
// The City's paved walkways go into the walk tiles ("w": id, rings in steps), so a visitor downloads only those near them.
{
  const doc = JSON.parse(read("data/city/walkways.json")), near = bucket(doc.features, new Map(), "w"), sent = new Map(inSteps(doc).features.map(f => [f.id, f.g])), left = new Set(sent.keys());
  for (const f of readdirSync(resolve(root, "data/walk/tiles"))) {
    const pack = JSON.parse(read("data/walk/tiles/" + f));
    for (const [key, t] of Object.entries(pack)) if (near.has(key)) {
      t.w = near.get(key).map(({f: {id}}) => (left.delete(id), [id, sent.get(id)]));
    }
    for (const key of Object.keys(pack)) pack[key] = tileInSteps(pack[key]);
    writeFileSync(resolve(walk, "data/walk/tiles", f), JSON.stringify(pack));
  }
  if (left.size) throw new Error(left.size + " walkways are in no walk tile");
}
// So does the City's outline of its streets ("r"), which comes in squares of 250 ft: each goes with the tile it is in.
{
  const doc = JSON.parse(read("data/city/roads.json")), near = new Map(), sent = inSteps(doc).features;
  doc.features.forEach((f, k) => {
    const xs = f.g[0].filter((_, i) => !(i & 1)), ys = f.g[0].filter((_, i) => i & 1), mid = v => Math.floor((Math.min(...v) + Math.max(...v)) / 2 / 10000), key = mid(xs) + "_" + mid(ys);
    near.has(key) ? near.get(key).push(sent[k].g) : near.set(key, [sent[k].g]);
  });
  for (const f of readdirSync(resolve(walk, "data/walk/tiles"))) {
    const at = resolve(walk, "data/walk/tiles", f), pack = JSON.parse(readFileSync(at, "utf8"));
    for (const [key, t] of Object.entries(pack)) if (near.has(key)) (t.r = near.get(key)), near.delete(key);
    writeFileSync(at, JSON.stringify(pack));
  }
  if (near.size) throw new Error("pieces of road in no walk tile: " + [...near.keys()]);
}
// The tree crowns by squares, which the walk loads as the walker comes near (green.mjs). canopy.json stays, whole.
mkdirSync(resolve(walk, "data/walk/crowns"));
for (const [name, doc] of crownSquares(JSON.parse(read("data/walk/canopy.json")), readdirSync(resolve(root, "data/walk/tiles")).map(f => f.replace(".json", ""))))
  writeFileSync(resolve(walk, `data/walk/crowns/${name}.json`), JSON.stringify(doc));
// The records round each spot, with which the walk opens (first.mjs).
{
  const held = new Map(), doc = f => held.get(f) || held.set(f, JSON.parse(read(f))).get(f), homeOf = new Map();
  for (const f of readdirSync(resolve(root, "data/walk/tiles"))) for (const [key, t] of Object.entries(doc("data/walk/tiles/" + f))) for (const b of t.b) homeOf.set(b[0], key.split("_").map(Number));
  const posts = groundPosts(doc("data/layers/terrain.json"), doc("data/layers/terrain-fine.json"), doc("data/layers/terrain-walks.json"), POSTS), {v, at, walks, ...grid} = posts;
  const {squares, common} = squaresOf({read: doc, layers: [...manifest.osm.layers, ...manifest.city.layers].filter(l => l.key !== "walkways").map(l => l.path), homeOf, posts});
  mkdirSync(resolve(walk, "data/walk/first"));
  for (const [key, sq] of squares) writeFileSync(resolve(walk, `data/walk/first/${key}.json`), JSON.stringify(sq));
  writeFileSync(resolve(walk, "data/walk/first/common.json"), JSON.stringify(common));
  manifest.ground = grid;
}
// The trunks that a drawn parking stall would hit. The crowns load later than the ground, so the stalls get these with the manifest.
{
  const shapes = ["city", "osm"].flatMap(d => JSON.parse(read(`data/${d}/parking.json`)).features).filter(f => Array.isArray(f.g?.[0])).map(f => f.g);
  const lot = edgeGrid(shapes), lots = createLots(JSON.parse(read("data/osm/streets.json")).features, {inLot: (x, y) => lot.within(x * 10, y * 10) >= 0});
  manifest.stall_trees = canopyRows(JSON.parse(read("data/walk/canopy.json"))).filter(t => lots.near(t.x, t.y, 14).some(s => inStall(s, t.x, t.y))).map(t => [t.x, t.y]);
  // Where each of the City's neighborhoods opens, for the search box.
  const {parcels} = JSON.parse(read("data/walk/parcel-facts.json")), lotsOf = [];
  for (const f of readdirSync(resolve(root, "data/walk/tiles")))
    for (const t of Object.values(JSON.parse(read("data/walk/tiles/" + f))))
      for (const [id, , , shapes] of t.p) {
        const name = parcels[id]?.hood;
        if (name) lotsOf.push([name, shapes[0][0][0], shapes[0][0][1]]);
      }
  manifest.neighborhoods = neighborhoodSpots(lotsOf, streetGraph(JSON.parse(read("data/osm/streets.json")).features));
  writeFileSync(resolve(walk, "data/walk/manifest.json"), JSON.stringify(manifest));
}
// The building outlines of the city map (citymap.mjs), from the walk tiles: whole feet, each point as a step from the last.
const rings = [], rows = [];
for (const f of readdirSync(resolve(root, "data/walk/tiles")))
  for (const t of Object.values(JSON.parse(read("data/walk/tiles/" + f))))
    for (const b of t.b) for (const poly of b[5]) for (const r of poly) {
      const out = [];
      let x = 0, y = 0;
      for (let k = 0; k < r.length; k += 2) {
        const X = Math.round(r[k] / 10), Y = Math.round(r[k + 1] / 10);
        if (out.length && X === x && Y === y) continue;
        out.push(X - x, Y - y);
        [x, y] = [X, Y];
      }
      if (out.length >= 6) rows.push(b[0]), rings.push(out);
    }
writeFileSync(resolve(walk, "data/walk/outlines.json"), JSON.stringify({unit: "feet, each point as a step from the last; rows: the building of each ring", rows, rings}));
// The index of Find homes (find.mjs), from the published home facts: one row for each city parcel that holds one home.
// A parcel with several homes or property records is left out, so no figures pass for one home's.
{
  const load = f => JSON.parse(read("data/walk/" + f)), m = load("manifest.json"), fronts = load("fronts.json");
  const id = fronts.parcels, built = fronts.parcel_fields.indexOf("year_built"), city = m.city_rows?.buildings ?? Infinity;
  const onParcel = new Map(), point = new Map();
  for (const [row, p] of fronts.structures) if (row <= city) {
    const key = id[p][0];
    if (!onParcel.has(key)) onParcel.set(key, {year: id[p][built], rows: []});
    onParcel.get(key).rows.push(row);
  }
  for (const [address, x, y, loc] of load("addresses.json").addresses) if (!point.has(loc)) point.set(loc, [address, x, y]);
  const found = [];
  let left = 0, seen = "", value = 0;
  for (let n = 0; n < 64; n++) {
    const file = load(`homes/${n}.json`);
    seen = file.read;
    for (const [gpin, p] of Object.entries(file.parcels)) {
      if (p.units || p.homes) left++;
      // An address names a home and places it. The few homes with none are left out too.
      if (!p.home || p.units || !point.has(gpin)) continue;
      const at = point.get(gpin), here = onParcel.get(gpin), year = p.value ? p.value[0] + p.value.length - 2 : 0;
      value = Math.max(value, year);
      found.push([gpin, ...at, p.home[0], p.home[4], here?.year || null, p.value?.at(-1) ?? null, p.sales?.[0]?.[0] ?? null, here?.rows || []]);
    }
  }
  writeFileSync(resolve(walk, "data/walk/find.json"), JSON.stringify({read: seen, value_year: value, left_out: left,
    fields: "gpin, address, east, north (tenths of a foot), bedrooms, finished sq ft, year built, City value in hundreds of dollars, last dated sale, building rows", rows: found}));
}
buildLanding(root, dist);
console.log("dist/walk/app.js " + result.outputFiles[0].text.length + " bytes");
if (process.argv.includes("--inputs")) console.log(Object.keys(result.metafile.inputs).join("\n"));
