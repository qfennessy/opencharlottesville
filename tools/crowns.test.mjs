// The files that the build sends in parts hold the same as the published ones: node --test tools/crowns.test.mjs
import assert from "node:assert/strict";
import {readFileSync, readdirSync} from "node:fs";
import {test} from "node:test";
import {flatRows, steepRows, terrain} from "../charlottesville/walk/src/geo.mjs";
import {SQUARE_FT, addTo, around, canopyRows, crownSquares, gridOf, toSquare} from "../charlottesville/walk/src/green-plan.mjs";

const read = f => JSON.parse(readFileSync(new URL("../data/" + f, import.meta.url)));

test("the ground comes back from its shorter form", () => {
  const doc = read("layers/terrain.json"), sent = steepRows(doc);
  assert.deepEqual(flatRows(sent), {...doc, differences: 1});
  const a = terrain(doc), b = terrain(sent);
  for (const [x, y] of [[0, 0], [-2800, -9600], [12486, -2407], [11725, 37400]]) assert.equal(a.surface(x, y), b.surface(x, y));
});

test("the squares hold every tree crown once, near its square", () => {
  const doc = read("walk/canopy.json"), names = readdirSync(new URL("../data/walk/tiles", import.meta.url)).map(f => f.replace(".json", ""));
  const key = r => [r.x.toFixed(1), r.y.toFixed(1), r.h, r.w, r.clear].join(), got = [];
  for (const [name, square] of crownSquares(doc, names)) for (const r of canopyRows(square)) {
    assert.ok(toSquare(name, r.x, r.y) < 200, `a crown is ${toSquare(name, r.x, r.y)} ft outside ${name}`);
    got.push(key(r));
  }
  assert.deepEqual(got.sort(), canopyRows(doc).map(key).sort());
});

test("a grid that grows finds what was added", () => {
  const grid = gridOf([{x: 10, y: 10}]);
  addTo(grid, [{x: 20, y: 10}, {x: SQUARE_FT, y: 0}]);
  assert.equal(around(grid, 0, 0, 100).length, 2);
  assert.equal(around(grid, SQUARE_FT, 0, 5).length, 1);
});
