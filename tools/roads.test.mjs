// The edge of the pavement (charlottesville/walk/src/roads.mjs).
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {test} from "node:test";
import {convexPieces, roadSurface, sideAt} from "../charlottesville/walk/src/roads.mjs";
import {convex, edgeGrid, ringArea} from "../charlottesville/walk/src/streets.mjs";

const {ShapeUtils, Vector2} = createRequire(new URL("../viewer/package.json", import.meta.url))("three");
const pts = r => Array.from({length: r.length / 2}, (_, k) => new Vector2(r[2 * k], r[2 * k + 1]));
const triangles = (ring, holes) => {
  const a = pts(ring), h = holes.map(pts), all = [...a, ...h.flat()];
  return ShapeUtils.triangulateShape(a, h).map(t => t.flatMap(i => [all[i].x, all[i].y]));
};
const area = list => list.reduce((n, r) => n + Math.abs(ringArea(r)), 0);

test("an outline is cut into few convex pieces that fill it", () => {
  const cross = [400, 0, 600, 0, 600, 400, 1000, 400, 1000, 600, 600, 600, 600, 1000, 400, 1000, 400, 600, 0, 600, 0, 400, 400, 400];
  const got = convexPieces(triangles(cross, []));
  assert.ok(got.every(r => convex(r)) && got.length <= 5, got.length + " pieces");
  assert.equal(area(got), Math.abs(ringArea(cross)));
  const holed = convexPieces(triangles([0, 0, 1000, 0, 1000, 1000, 0, 1000], [[400, 400, 400, 600, 600, 600, 600, 400]]));
  assert.ok(holed.every(r => convex(r)));
  assert.equal(area(holed), 1000 * 1000 - 200 * 200);
});

// A street 30 ft wide going north, with a sidewalk 5 ft off its east edge.
const street = roadSurface(triangles);
street.set("a", [{g: [[100, 100, 400, 100, 400, 2400, 100, 2400]]}]);
const walks = edgeGrid([[[450, 100, 500, 100, 500, 2400, 450, 2400]]]);

test("a kerb and grass lie beside the road where a sidewalk stands behind them", () => {
  const e = street.edges(25, 125, 400, walks, () => false);
  assert.equal(e.kerbs.length, 1);
  assert.ok(e.kerbs[0].every((v, k) => k & 1 || v === 400), "the kerb is on the east edge");
  assert.ok(e.verges.every(([r]) => r.every((v, k) => k & 1 || (v >= 400 && v <= 455))) && ringArea(e.verges[0][0]) > 0);
  assert.ok(e.shoulders.length > 20 && !e.drops.length && !e.mouths.length);
});
test("the kerb is low at a driveway, and asphalt reaches a parking lot that stops short of the road", () => {
  assert.equal(street.edges(25, 125, 400, walks, (x, y) => x > 400 && y > 1000 && y < 1200).drops.length, 1);
  const e = street.edges(25, 125, 400, walks, (x, y) => x < 70 && y > 1000 && y < 1200);
  assert.ok(e.mouths.length >= 2 && e.mouths.every(q => ringArea(q) > 0));
});
test("a sidewalk behind grass has no kerb of its own, and one at the road keeps it", () => {
  assert.equal(street.atRoad([450, 500, 450, 700]).length, 0);
  assert.equal(street.atRoad([403, 500, 403, 700]).length, 1);
  assert.equal(street.atRoad([900, 500, 900, 700]).length, 1, "far from any outline nothing is known");
});
test("a widened piece of street gives way to the outline only where both its ends are in it", () => {
  assert.equal(street.covers([[80, 500, 420, 500, 420, 650, 80, 650]]), true);
  assert.equal(street.covers([[80, 2300, 420, 2300, 420, 2600, 80, 2600]]), false);
});
test("the edge at a place along a street", () => {
  assert.equal(sideAt([20, 30, 0, 32], 10, 1), 15);
  assert.equal(sideAt([20, 30, 0, 32], 50, -1), 0);
  assert.equal(sideAt([20, 30, 0, 32], 900, 1), 16);
  assert.equal(sideAt(undefined, 10, 1), 0);
});

test("a spot in the middle of a large outline is in it, and one in a hole or beyond the edge is not", () => {
  // A lot of 400 by 300 ft with a building in the middle: whole squares of the grid have no edge in them.
  const lot = [[0, 0, 4000, 0, 4000, 3000, 0, 3000], [1400, 1000, 2600, 1000, 2600, 2000, 1400, 2000]], small = [[9100, 100, 9200, 100, 9200, 200, 9100, 200]];
  const grid = edgeGrid([small, lot]);
  for (const [x, y, p] of [[750, 750, 1], [3450, 2450, 1], [20, 20, 1], [1950, 1550, -1], [1420, 1020, -1], [4100, 1500, -1], [-900, 1500, -1], [9150, 150, 0], [9250, 150, -1], [90000, 90000, -1]])
    assert.equal(grid.within(x, y), p, `${x}, ${y}`);
  // Every spot, asked twice, gives what the outline itself gives.
  const inLot = (x, y) => x > 0 && x < 4000 && y > 0 && y < 3000 && !(x > 1400 && x < 2600 && y > 1000 && y < 2000);
  for (let round = 0; round < 2; round++) for (let x = -395; x < 4500; x += 90) for (let y = -395; y < 3500; y += 90) assert.equal(grid.within(x, y) >= 0, inLot(x, y), `${x}, ${y}`);
});
