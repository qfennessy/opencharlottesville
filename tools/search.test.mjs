// The shop search (charlottesville/walk/src/search.mjs) on the published names.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import {createSearch, norm, rankShops, shopIndex, streetBy, trade} from "../charlottesville/walk/src/search.mjs";
import {streetGraph} from "../charlottesville/walk/src/streets.mjs";

const shops = shopIndex(JSON.parse(readFileSync(new URL("../data/walk/signs.json", import.meta.url))).signs), mall = {x: 2000, y: -2000};
const find = (text, limit = 8) => rankShops(shops, norm(text), limit, mall);

test("a shop is found by its name, the nearest first", () => {
  assert.equal(find("Mudhouse")[0].name, "Mudhouse");
  const all = find("starbucks", 50), far = all.map(s => Math.hypot(s.x - mall.x, s.y - mall.y));
  assert.ok(all.length > 5 && all.every(s => s.name === "Starbucks") && far.every((d, k) => !k || d >= far[k - 1]));
});
test("a shop is found by what it is, after those with the word in their name", () => {
  assert.ok(find("gas station").every(s => s.what === "Gas station"));
  const got = find("coffee", 60), last = got.findLastIndex(s => /coffee/i.test(s.name)), first = got.findIndex(s => !/coffee/i.test(s.name));
  assert.ok(first > 0 && last < first, "names first");
});
test("nonsense finds nothing, and an empty shop is not offered", () => {
  assert.equal(find("zzqx").length, 0);
  assert.equal(shopIndex([[0, 0, "Old name", "shop=vacant", "node/1"]]).length, 0);
});
test("every kind of business has a plain word", () => {
  for (const s of shops) assert.match(s.what, /^[A-Z][A-Za-z -]+$/, s.name + ": " + s.what);
  assert.equal(trade("office=architect")[0], "Architect office");
});
test("the street beside a shop is the nearest one with a name", () => {
  assert.equal(streetBy([["", [0, 0, 100, 0]], ["Far Street", [0, 900, 100, 900]], ["Near Street", [0, 100, 100, 100]]], 5, 2), "Near Street");
});
test("a place comes first when its name is typed, with or without The", async () => {
  const read = path => JSON.parse(readFileSync(new URL("../" + path, import.meta.url))), was = globalThis.fetch;
  globalThis.fetch = async path => ({ok: true, json: async () => (path.endsWith("signs.json") ? read(path) : {addresses: []})});
  try {
    const {places} = read("data/walk/manifest.json"), paths = streetGraph(read("data/osm/streets.json").features);
    const search = createSearch({data: {manifest: {places}, streets: {paths}}, get: () => ({position: () => mall})});
    for (const {name} of places) for (const typed of [name, name.replace(/^The /, "")]) assert.equal((await search.find(typed))[0].name, name, typed);
    assert.match((await search.find("rotunda drive"))[0].name, /^Rotunda Dr/);
  } finally {
    globalThis.fetch = was;
  }
});
test("a neighborhood is found by its name, and a street that is not in one still is", async () => {
  const was = globalThis.fetch;
  globalThis.fetch = async () => ({ok: true, json: async () => ({signs: [], addresses: []})});
  try {
    const paths = [["Fifeville Lane", [0, 0, 100, 0], 0, 1, 2], ["Page Street", [0, 0, 0, 100], 0, 1, 3]], neighborhoods = [["Fifeville", 1, 2], ["10th & Page", 3, 4]];
    const search = createSearch({data: {manifest: {places: [], neighborhoods}, streets: {paths}}, get: () => ({position: () => mall})}), first = async text => (await search.find(text))[0]?.name;
    assert.deepEqual([await first("fifeville"), await first("10th and Page"), await first("10th & page"), await first("page")], ["Fifeville", "10th & Page", "10th & Page", "Page Street"]);
  } finally {
    globalThis.fetch = was;
  }
});
