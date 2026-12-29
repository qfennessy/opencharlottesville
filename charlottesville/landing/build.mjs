// The landing page. buildLanding() fills index.html from the data manifest, so its counts and places always
// match the walk, and copies the styles and pictures. charlottesville/walk/bundle.mjs calls it.
import {cpSync, readFileSync, writeFileSync} from "node:fs";
import {resolve} from "node:path";

// The public address, for sharing tags. They need a full address.
const SITE = "https://opencharlottesville.org";

export function buildLanding(root, dist) {
  const here = resolve(root, "charlottesville/landing");
  const json = f => JSON.parse(readFileSync(resolve(root, "data", f), "utf8"));
  const esc = s => String(s).replace(/[&<>"]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"})[c]);
  const n = v => v.toLocaleString("en-US");
  const day = s => new Date(s).toLocaleDateString("en-US", {year: "numeric", month: "long", day: "numeric", timeZone: "UTC"});
  const m = json("walk/manifest.json"), routes = json("layers/bus-routes.json");
  const survey = json("walk/sidewalk-survey.json");
  const layer = (set, key) => m[set].layers.find(l => l.key === key).count;
  const values = {
    SITE,
    PLACE_KEYS: JSON.stringify(m.places.map(p => p.key)),
    PLACES: m.places.map(p => `<li><a href="walk/#${esc(p.key)}"><img src="img/${esc(p.key)}.jpg" alt="" width="640" height="400" loading="lazy"><span>${esc(p.name)}</span></a></li>`).join("\n      "),
    SNAPSHOT: day(m.snapshot), OSM_DATE: day(m.osm.extract_timestamp),
    BUILDINGS: n(m.counts.buildings), PARCELS: n(m.counts.parcels), CROWNS: n(m.counts.trees),
    ADDRESSES: n(json("walk/addresses.json").addresses.length), OSM_TREES: n(json("city/trees.json").trees.length), STORM_DRAINS: n(json("city/storm-drains.json").rows.length),
    SIDEWALKS: n(layer("city", "sidewalks")), STREETS: n(layer("osm", "streets")),
    RAMPS: n(survey.ramps.length), SIDEWALK_POINTS: n(survey.points.length),
    ROUTES: n(routes.routes.length), STOPS: n(routes.stops.length),
  };
  const page = readFileSync(resolve(here, "index.html"), "utf8").replace(/\{\{(\w+)\}\}/g, (_, key) => {
    if (!(key in values)) throw new Error("landing page: no value for " + key);
    return values[key];
  });
  writeFileSync(resolve(dist, "index.html"), page);
  cpSync(resolve(here, "landing.css"), resolve(dist, "landing.css"));
  cpSync(resolve(here, "img"), resolve(dist, "img"), {recursive: true});
}
