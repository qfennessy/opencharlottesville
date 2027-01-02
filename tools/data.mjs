// Checks the files we publish against the promises in CLAUDE.md: no private details, a stated licence for everything,
// every source credited, believable heights, a picture for each place and safe links.
//   node tools/data.mjs [folder]     the folder defaults to this repository
// Nothing but Node: no packages, network or raw downloads.
import {existsSync, readFileSync, readdirSync} from "node:fs";
import {extname, join, resolve} from "node:path";
import {fileURLToPath, pathToFileURL} from "node:url";

const root = resolve(process.argv[2] || fileURLToPath(new URL("..", import.meta.url)));
const read = f => readFileSync(join(root, f), "utf8");
const problems = [], fail = (where, what) => problems.push(`${where}: ${what}`);

// ---------- 1. no field or value that looks like a person's details ----------
const FIELD = /owner|creator|editor|edited.?(by|user)|created.?user|last.?user|contact|phone|e.?mail|applicant|contractor|permit.?desc|description|^comments?$|^notes$|staff|inspected|inspector|surveyor|taxpayer|mailing|deed|grantor|grantee|project.?name/i;
const VALUE = {
  "an email address": /[\w.+-]+@[\w-]+(\.[\w-]+)*\.[A-Za-z]{2,}/,
  "a phone number": /(?<![\w.-])(\+?1[-. ])?(\(\d{3}\) ?|\d{3}[-. ])\d{3}[-. ]\d{4}(?![\w-])/,
  // DOMAIN\name, first.last, or a name with the City's tag, as map services record who edited a row
  "a staff login": /^[A-Za-z][\w-]*\\[\w.-]+$|^[a-z]{2,}\.(?!json$|png$|webp$|jpg$)[a-z]{3,}$|^\w+_(charlottesville|cville|cov|gis)$/i,
};
// Each kind is reported once per file, and the value itself is never printed: the log of a public check is public.
function scan(where, x, fieldList = false) {
  const found = new Set();
  (function walk(v, list) {
    if (typeof v === "string") {
      if (list && FIELD.test(v)) found.add(`a field named ${v}`);
      for (const [what, re] of Object.entries(VALUE)) if (re.test(v)) found.add(what);
    } else if (Array.isArray(v)) for (const y of v) walk(y, list);
    else if (v && typeof v === "object") for (const [k, y] of Object.entries(v)) {
      if (FIELD.test(k)) found.add(`a field named ${k}`);
      walk(y, list || /(^|_)fields$|^columns$/.test(k));   // many files name their columns once, at the top
    }
  })(x, fieldList);
  for (const what of found) fail(where, what);
}

const files = readdirSync(join(root, "data"), {recursive: true, withFileTypes: true}).filter(e => !e.isDirectory() && e.name !== ".DS_Store")
  .map(e => join(e.parentPath, e.name).slice(join(root, "data").length + 1).replaceAll("\\", "/")).sort();
const docs = new Map();
for (const f of files) {
  if ([".webp", ".png"].includes(extname(f))) continue;
  if (extname(f) !== ".json") { fail("data/" + f, "a kind of file this check cannot read"); continue; }
  const doc = JSON.parse(read("data/" + f));
  docs.set(f, doc);
  scan("data/" + f, doc);
}

// ---------- 2. every published file is listed, with a licence ----------
const {DATA} = await import(pathToFileURL(join(root, "charlottesville/landing/files.mjs")));
const layers = docs.get("maplayers/index.json").layers;
const listed = [...DATA.map(([path, , source, , url, terms]) => ({path, source, url, terms})),
  ...layers.map(l => ({path: "maplayers/" + (l.file || l.folder || l.picture?.file), source: l.source, url: l.licence_url || (["CC BY 4.0", "ODbL 1.0"].includes(l.licence) ? l.licence : null), terms: l.licence})),
  {path: "maplayers/index.json", source: "each layer", url: null, terms: "each layer names its own"}];
// A path that ends in / stands for its folder, and so does a list of tiles or pictures: homes/0.json and */1907/index.json.
const folder = p => p.endsWith("/") ? p : /^(walk\/homes|oldmap\/\d+)\//.test(p) ? p.replace(/[^/]+$/, "") : null;
const empty = d => d && ((Array.isArray(d.features) && !d.features.length) || (Array.isArray(d.paved) && !d.paved.length));
for (const f of files)
  if (!listed.some(e => e.path === f || folder(e.path) && f.startsWith(folder(e.path))) && !empty(docs.get(f)))
    fail("data/" + f, "not in the DATA list of charlottesville/landing/files.mjs, so no licence is stated for it");
for (const e of listed) {
  if (!existsSync(join(root, "data", e.path))) fail("data/" + e.path, "listed but not there");
  if (!e.source) fail("data/" + e.path, "no source");
  if (e.path === "maplayers/index.json") continue;
  const none = /none stated|no licence stated/i.test(e.terms || "");
  if (!none && !/CC BY|CC0|ODbL|public domain/i.test(e.terms || "")) fail("data/" + e.path, 'no licence, and it does not say "none stated"');
  else if (!none && !e.url) fail("data/" + e.path, "a licence with no address for it");
}

// ---------- 3. SOURCES.md and the credits name the same sources ----------
// A new source needs a line here. "data" ones must be credited both in the walk and on the home page.
const SOURCES = [
  ["USDA air photo", /National Agriculture Imagery Program/],
  ["City of Charlottesville", /City of Charlottesville/, "data"], ["OpenStreetMap", /OpenStreetMap/, "data"], ["VGIN", /VGIN|Virginia Geographic/, "data"],
  ["USGS", /USGS/, "data"], ["Annual NLCD", /Annual (NLCD|National Land Cover)/, "data"], ["Overture Maps", /Overture/, "data"], ["Library of Congress", /Library of Congress/, "data"], ["sanborn-maps", /sanborn-maps/],
  ["UVA Library", /University of Virginia Library/, "data"], ["Open City Travel", /Open City Travel/, "data"], ["Meta canopy heights", /World Resources Institute/, "data"],
  ["Historic American Buildings Survey", /Historic American Buildings Survey/, "data"], ["Thomas Jefferson Foundation", /Thomas Jefferson Foundation/], ["Memorial to Enslaved Laborers", /Memorial to Enslaved Laborers/],
  ["Heat Watch", /Heat Watch/, "data"], ["Charlottesville Area Transit", /Charlottesville Area Transit/, "data"], ["Wikimedia Commons", /Wikimedia Commons/, "data"],
  ["Open Cambridge", /Open ?Cambridge/], ["OpenMedford", /Open ?Medford/], ["Open Brookline", /Open ?Brookline/], ["blender-vehicles", /Fletcher/], ["Stable Audio", /Stable Audio/],
];
const fromLayers = layers.map(l => l.source).join("\n"), home = read("charlottesville/landing/index.html");
const credits = /function credits\(\) \{[\s\S]*?\$\("#city"\)\.checked/.exec(read("charlottesville/walk/src/ui.mjs"))?.[0];
if (!credits) fail("charlottesville/walk/src/ui.mjs", "credits() was not found");
const walk = [credits, read("charlottesville/walk/index.html"), fromLayers].join("\n"), page = home + "\n" + fromLayers;
const rows = read("SOURCES.md").split("\n").filter(l => l.startsWith("|")).slice(2), listedSources = rows.join("\n");
for (const [name, re, data] of SOURCES) {
  const inList = re.test(listedSources), inWalk = re.test(walk), onPage = re.test(page);
  if (!inList && (inWalk || onPage)) fail("SOURCES.md", `${name} is credited but not listed`);
  if (inList && !(data ? inWalk && onPage : inWalk || onPage)) fail("credits", `${name} is in SOURCES.md but not credited ${!data ? "anywhere" : inWalk ? "on the home page" : "in the walk"}`);
}
const known = (where, text) => SOURCES.some(s => s[1].test(text)) || fail(where, `a source this check does not know: add it to tools/data.mjs, SOURCES.md and the credits. It starts "${text.slice(0, 60)}"`);
for (const row of rows) {
  known("SOURCES.md", row);
  if (!row.split("|")[3]?.trim()) fail("SOURCES.md", `a row with no terms: ${row.slice(0, 60)}`);
}
for (const row of home.match(/<tr><th scope="row">.*<\/tr>/g) || []) known("charlottesville/landing/index.html", row);
for (const e of listed) if (e.path !== "maplayers/index.json") known("data/" + e.path, e.source || "");

// ---------- 4. heights and places ----------
for (const [row, h] of docs.get("walk/heights.json").rows) if (!(h >= 3 && h <= 400)) fail("data/walk/heights.json", `building ${row} is ${h} ft tall`);
for (const p of docs.get("walk/manifest.json").places) if (!existsSync(join(root, `charlottesville/landing/img/${p.key}.jpg`))) fail("data/walk/manifest.json", `no picture for the place ${p.key}`);

// ---------- 5. the shared list of cities ----------
const cities = JSON.parse(read("charlottesville/cities.json"));
scan("charlottesville/cities.json", cities.cities.map(Object.values));   // values only: each city's owners and description are meant to be there
if (cities.version !== 1) fail("charlottesville/cities.json", "not format 1");
for (const c of cities.cities) {
  const links = [c.url, c.opt_in, ...(c.arrivals || []).map(a => a.link), ...(c.repo ? [c.repo] : [])];
  if (!links.every(u => typeof u === "string" && u.startsWith("https://"))) fail("charlottesville/cities.json", `${c.key}: a link is missing or not https`);
}

for (const p of problems.slice(0, 40)) console.log("FAIL " + p);
if (problems.length > 40) console.log(`and ${problems.length - 40} more`);
console.log(problems.length ? `${problems.length} problems` : `ok   ${files.length} published files: no private details, licences and sources stated, heights, places and links in order`);
process.exit(problems.length ? 1 : 0);
