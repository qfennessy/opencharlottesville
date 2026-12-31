// The published map files hold steps (steps.mjs): the walk must get back exactly the positions in data/.
import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {TABLES, fromSteps, inColumns, inSteps} from "../charlottesville/walk/src/steps.mjs";

const read = path => JSON.parse(readFileSync(new URL("../" + path, import.meta.url)));

test("every map file comes back unchanged", () => {
  const m = read("data/walk/manifest.json");
  for (const {path} of [...m.osm.layers, ...m.city.layers]) {
    const doc = read(path), sent = JSON.parse(JSON.stringify(inSteps(doc)));
    assert.equal(sent.differences, 1);
    assert.deepEqual(fromSteps(sent), doc, path);
  }
});

test("a file with plain positions is left alone, also the terrain, which has steps of its own", () => {
  const plain = {features: [{g: [[10, 20, 30, 40]]}]}, terrain = {differences: 1, values: [[5, 1, 1]]};
  assert.equal(fromSteps(plain), plain);
  assert.equal(fromSteps(terrain), terrain);
});

test("every long table comes back unchanged from its columns", () => {
  for (const [file, key, steps] of TABLES) {
    const doc = read(`data/walk/${file}.json`), sent = JSON.parse(JSON.stringify({...doc, [key]: inColumns(doc[key], steps)}));
    assert.ok(sent[key].columns.length);
    assert.deepEqual(fromSteps(sent)[key], doc[key], file);
  }
});

test("points, lines and outlines with holes", () => {
  const doc = {features: [{g: [5, 7]}, {g: [[0, 0, 3, 4, 3, 4]]}, {g: [[[0, 0, 9, 0], [1, 1, 2, 2]]]}, {g: []}]};
  assert.deepEqual(inSteps(doc).features.map(f => f.g), [[5, 7], [[0, 0, 3, 4, 0, 0]], [[[0, 0, 9, 0], [1, 1, 1, 1]]], []]);
  assert.deepEqual(fromSteps(inSteps(doc)), doc);
});
