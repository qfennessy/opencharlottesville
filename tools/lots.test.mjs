// The stalls drawn beside mapped parking aisles (charlottesville/walk/src/lots.mjs): node --test tools/*.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import {createLots, inStall} from "../charlottesville/walk/src/lots.mjs";

const way = (service, ...g) => ({kind: "line", tags: {highway: "service", ...(service && {service})}, g: [g.map(v => v * 10)]});
const overlap = (a, b) => Math.abs((b.x - a.x) * a.ux + (b.y - a.y) * a.uy) < 8.9 && Math.abs((b.x - a.x) * a.nx + (b.y - a.y) * a.ny) < 17.9;

test("an aisle has a row of stalls on each side, and cars in some", () => {
  const all = createLots([way("parking_aisle", 0, 0, 180, 0)]).near(90, 0, 500);
  assert.equal(all.length, 40);
  const cars = all.filter(s => s.car);
  assert.ok(cars.length > 8 && cars.length < 30);
  assert.ok(all.every(s => Math.abs(s.y) === 21));
});

test("aisles side by side share the ground between them, with no stall on another", () => {
  for (const gap of [40, 48, 60]) {
    const all = createLots([way("parking_aisle", 0, 0, 180, 0), way("parking_aisle", 0, gap, 180, gap)]).near(90, 0, 500);
    assert.ok(all.length >= 40);
    for (const a of all) for (const b of all) assert.ok(a === b || !overlap(a, b), `two stalls overlap with aisles ${gap} ft apart`);
  }
});

test("no stall lies in a lane that crosses, on a sidewalk or outside the lot", () => {
  const all = createLots([way("parking_aisle", 0, 0, 180, 0), way("", 90, -200, 90, 200)], {inLot: (x, y) => y < 35, onWalk: x => x < 20}).near(90, 0, 500);
  assert.ok(all.length > 10);
  assert.ok(all.every(s => Math.abs(s.x - 90) > 12 && s.x > 20));
  assert.equal(createLots([way("parking_aisle", 0, 0, 180, 0)], {inLot: () => false}).near(90, 0, 500).length, 0);
});

test("the cars of a square stand in it", () => {
  const lots = createLots([way("parking_aisle", 0, 0, 390, 0)]), cars = lots.cars(1, 0);
  assert.ok(cars.length && cars.every(c => c.x >= 200 && c.x < 400 && c.y >= 0));
});

test("a stall makes way for a tree trunk", () => {
  const aisle = way("parking_aisle", 0, 0, 180, 0), all = createLots([aisle]).near(90, 0, 500), kept = createLots([aisle], {trunks: [[90, 21], [40, 200]]}).near(90, 0, 500);
  assert.ok(all.some(s => inStall(s, 90, 21)) && !kept.some(s => inStall(s, 90, 21)));
  assert.ok(all.length - kept.length <= 2);
});
