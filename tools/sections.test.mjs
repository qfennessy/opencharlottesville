// The street section round a walker (data.section) must draw what the one for the whole city would draw there.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import {bucket, nearLayers, numbered} from "../charlottesville/walk/src/geo.mjs";
import {streetGraph, streetSection, walkGraph} from "../charlottesville/walk/src/streets.mjs";

const read = f => JSON.parse(readFileSync(new URL("../" + f, import.meta.url), "utf8")), m = read("data/walk/manifest.json");
const raw = {}, items = new Map();
for (const [kind, set] of [["osm", m.osm], ["city", m.city]]) for (const ref of set.layers) if (!/^(boundary|walkways)$/.test(ref.key)) raw[kind + ":" + ref.key] = read(ref.path).features;
numbered(raw);
for (const [key, list] of Object.entries(raw)) bucket(list, items, key);
const all = streetSection(raw), R = 8000; // tenths of a foot: farther than the block is drawn

const LISTS = ["roads", "walks", "drives", "gravel", "parking", "footpaths", "plazas", "courts", "lawns", "water", "pools", "markings", "paintPads", "curbs", "bands", "aprons", "apronKerbs", "ramps"];
const flat = g => (typeof g?.[0] === "number" ? g : (g || []).flatMap(flat));
for (const key of ["downtown-mall", "the-corner", "belmont", "scott-stadium", "stonefield", "pantops", "airport", "mill-creek", "monticello"]) {
  const place = m.places.find(p => p.key === key) || m.places[0], [X, Y] = place.point;
  test("the streets of " + place.name + " are drawn as with the whole city", () => {
    const here = streetSection(nearLayers(items, X / 10, Y / 10), [], [], true);
    const near = g => { const q = flat(g.g || g.line || g); for (let k = 0; k < q.length; k += 2) if (Math.abs(q[k] - X) < R && Math.abs(q[k + 1] - Y) < R) return true; return false; };
    for (const name of LISTS) assert.deepEqual(here[name].filter(near), all[name].filter(near), name);
    for (const [list, kinds] of [["walks", "walkKinds"], ["markings", "markingPaint"], ["footpaths", "pathKinds"]])
      assert.deepEqual(here[kinds].filter((_, i) => near(here[list][i])), all[kinds].filter((_, i) => near(all[list][i])), kinds);
    assert.deepEqual(here.fitRoads(X / 10, Y / 10, 640).filter(near), all.fitRoads(X / 10, Y / 10, 640).filter(near), "fitRoads");
  });
}

test("Walk can go round the Lawn on its mapped walks, and to an alley and back", () => {
  const streets = streetGraph(raw["osm:streets"]), paths = walkGraph(streets, raw["osm:paths"]), meets = new Map();
  assert.deepEqual(paths.slice(0, streets.length), streets, "the streets keep their places");
  for (const [, , , a, b] of paths) for (const [from, to] of [[a, b], [b, a]]) meets.set(from, [...meets.get(from) || [], to]);
  const start = paths.slice(streets.length)[0][3], seen = new Set([start]), list = [start];
  for (const n of list) for (const to of meets.get(n)) if (!seen.has(to)) seen.add(to), list.push(to);
  assert.ok(paths.slice(streets.length).every(p => seen.has(p[3]) && seen.has(p[4])), "one net");
  assert.ok(streets.filter(p => seen.has(p[3]) && p[0]).length > 1, "joined to the alleys");
});
