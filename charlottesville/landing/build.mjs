// The landing page. buildLanding() fills index.html from the data manifest, so its counts and places always
// match the walk, and copies the styles and pictures. files.mjs makes the place pages and the files for crawlers. charlottesville/walk/bundle.mjs calls it.
import {cpSync, readFileSync, writeFileSync} from "node:fs";
import {resolve} from "node:path";
import {siteFiles} from "./files.mjs";
import {ringArea} from "../walk/src/streets.mjs";
import {DRAWN_NOTE, realCounts, realHTML} from "../walk/src/real.mjs";

// The public address, for sharing tags. They need a full address.
const SITE = "https://opencharlottesville.org";

export function buildLanding(root, dist) {
  const here = resolve(root, "charlottesville/landing");
  const json = f => JSON.parse(readFileSync(resolve(root, "data", f), "utf8"));
  const esc = s => String(s).replace(/[&<>"]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"})[c]);
  const n = v => v.toLocaleString("en-US");
  const day = s => new Date(s).toLocaleDateString("en-US", {year: "numeric", month: "long", day: "numeric", timeZone: "UTC"});
  // Tenths of a foot; the first ring is the outline and the others are holes.
  const acres = features => features.reduce((sum, f) => sum + f.g.reduce((a, r, k) => a + (k ? -1 : 1) * Math.abs(ringArea(r)), 0), 0) / 100 / 43560;
  const m = json("walk/manifest.json"), routes = json("layers/bus-routes.json");
  const survey = json("walk/sidewalk-survey.json");
  const layer = (set, key) => m[set].layers.find(l => l.key === key).count;
  const extra = siteFiles({root, dist, site: SITE, json, esc, n, day});
  const values = {
    REAL: realHTML(realCounts(json), n), DRAWN_NOTE, SCREEN: readFileSync(resolve(root, "screen/screen.html"), "utf8").trim(),
    SITE, STRUCTURED: extra.home, PLACE_LINKS: extra.placeLinks,
    PLACE_KEYS: JSON.stringify(m.places.map(p => p.key)),
    ...Object.fromEntries([["PLACES", p => !p.area], ["PLACES_AROUND", p => p.area]].map(([k, keep]) => [k, m.places.filter(keep).map(p => `<li><a href="walk/#${esc(p.key)}"><img src="img/${esc(p.key)}.jpg" alt="" width="640" height="400" loading="lazy"><span>${esc(p.name)}</span></a><a class="about" href="places/${esc(p.key)}/" aria-label="Facts about ${esc(p.name)}">Facts</a></li>`).join("\n      ")])),
    SNAPSHOT: day(m.snapshot), OSM_DATE: day(m.osm.extract_timestamp),
    BUILDINGS: n(m.counts.buildings), PARCELS: n(m.counts.parcels), CROWNS: n(m.counts.trees),
    ADDRESSES: n(json("walk/addresses.json").addresses.length), OSM_TREES: n(json("city/trees.json").trees.length), STORM_DRAINS: n(json("city/storm-drains.json").rows.length),
    STREETACRES: n(Math.round(acres(json("city/roads.json").features))),
    SIDEWALKS: n(layer("city", "sidewalks")), STREETS: n(layer("osm", "streets")),
    RAMPS: n(survey.ramps.length), SIDEWALK_POINTS: n(survey.points.length),
    MAP_LAYERS: json("maplayers/index.json").layers.map(l => `<tr><th scope="row">${esc(l.title)}</th><td>${l.count ? n(l.count) + " " + esc(l.unit) : "Whole city"}</td><td><a href="${esc(l.url)}">${esc(l.source)}</a>. On the city map.</td><td>${esc(l.licence)}</td></tr>`).join("\n          "),
    ROUTES: n(routes.routes.length), STOPS: n(routes.stops.length),
  };
  // The home page, and the few lines of the walk's page that search engines and link previews read.
  for (const [from, to] of [[resolve(here, "index.html"), "index.html"], [resolve(here, "../walk/index.html"), "walk/index.html"]])
    writeFileSync(resolve(dist, to), readFileSync(from, "utf8").replace(/\{\{(\w+)\}\}/g, (_, key) => {
      if (!(key in values)) throw new Error(to + ": no value for " + key);
      return values[key];
    }));
  cpSync(resolve(here, "landing.css"), resolve(dist, "landing.css"));
  cpSync(resolve(here, "img"), resolve(dist, "img"), {recursive: true});
}
