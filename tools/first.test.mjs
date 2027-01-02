// The records that the walk opens with are those of the whole walk, near the walker: node --test tools/first.test.mjs
import assert from "node:assert/strict";
import {readFileSync, readdirSync} from "node:fs";
import {test} from "node:test";
import {joined, squaresAt, squaresOf} from "../charlottesville/walk/src/first.mjs";
import {bucket, groundPosts, nearLayers, numbered, terrainOf, tileOf} from "../charlottesville/walk/src/geo.mjs";
import {POSTS} from "../charlottesville/walk/src/scanned.mjs";
import {fromSteps} from "../charlottesville/walk/src/steps.mjs";

const held = new Map(), read = f => held.get(f) || held.set(f, JSON.parse(readFileSync(new URL("../" + f, import.meta.url)))).get(f);
const manifest = read("data/walk/manifest.json"), layers = [...manifest.osm.layers, ...manifest.city.layers].filter(l => l.key !== "walkways").map(l => l.path);
const homeOf = new Map(), inTile = new Map();
for (const f of readdirSync(new URL("../data/walk/tiles", import.meta.url))) for (const [key, t] of Object.entries(read("data/walk/tiles/" + f))) {
  inTile.set(key, t.b.map(b => b[0]));
  for (const b of t.b) homeOf.set(b[0], key.split("_").map(Number));
}
const posts = groundPosts(read("data/layers/terrain.json"), read("data/layers/terrain-fine.json"), read("data/layers/terrain-walks.json"), POSTS), whole = terrainOf(posts);
const sent = JSON.parse(JSON.stringify((({squares, common}) => ({squares: [...squares], common}))(squaresOf({read, layers, homeOf, posts})))), squares = new Map(sent.squares);
const open = (x, y) => joined(sent.common, new Map(squaresAt(x, y, posts).map(k => [k, squares.get(k)])), posts);
const itemsOf = get => {
  const raw = Object.fromEntries(layers.map(p => [p, get(p).features])), items = new Map();
  numbered(raw);
  for (const [name, list] of Object.entries(raw)) bucket(list, items, name);
  return items;
};
const all = itemsOf(read), plain = near => JSON.parse(JSON.stringify(near, (k, v) => (k === "n" ? undefined : v)));

for (const {key} of manifest.places) test("the first street at " + key + " has every record of the full files", () => {
  const [x, y] = manifest.places.find(p => p.key === key).point.map(v => v / 10), near = open(x, y), [i, j] = tileOf(x, y);
  assert.deepEqual(plain(nearLayers(itemsOf(p => fromSteps(structuredClone(near.get(p)))), x, y)), plain(nearLayers(all, x, y)));
  const ground = terrainOf(posts, near.ground), rows = new Set();
  for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) {
    assert.ok(near.holds(a, b), `tile ${a}_${b} can be built`);
    for (const row of inTile.get(a + "_" + b) || []) rows.add(row);
    for (let u = 13; u < 1000; u += 97) for (let v = 7; v < 1000; v += 89) {
      const at = [a * 1000 + u, b * 1000 + v];
      assert.ok(Math.abs(ground.surface(...at) - whole.surface(...at)) < 0.03, "the ground at " + at);
    }
  }
  for (const [file, list] of [["heights", "rows"], ["levels", "rows"], ["roofs", "rows"], ["roofs", "wings"], ["rows", "rows"]]) {
    const own = doc => doc[list].filter(r => rows.has(r[0]));
    assert.deepEqual(own(near.get(`data/walk/${file}.json`)), own(read(`data/walk/${file}.json`)), file);
  }
  const facts = doc => doc.structures.filter(s => rows.has(s[0])).map(s => [s[0], doc.parcels[s[1]], ...s.slice(2)]);
  assert.deepEqual(facts(near.get("data/walk/fronts.json")), facts(read("data/walk/fronts.json")));
});

test("the corner of the map opens too, and a tile with a square missing is not built", () => {
  const near = open(posts.west + 10, posts.north - 10), [i, j] = tileOf(posts.west + 10, posts.north - 10);
  assert.ok(near.holds(i, j));
  assert.ok(!near.holds(i + 9, j));
});
