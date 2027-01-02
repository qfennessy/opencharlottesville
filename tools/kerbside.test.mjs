// Where a car may stand or drive, in charlottesville/walk/src/life-streets.mjs: off painted crossings and traffic islands, and with every tire on the road.
import test from "node:test";
import assert from "node:assert/strict";
import {crossingIndex, driveGraph, overlaps, polygonIndex, roundIsland, truckPlace, wheelsDown} from "../charlottesville/walk/src/life-streets.mjs";
import {lanesOf} from "../charlottesville/walk/src/decks.mjs";
import {inAsphalt, pavedAt} from "../charlottesville/walk/src/drains.mjs";

const street = {id: "way/1", kind: "line", g: [[0, 0, 4000, 0]], tags: {highway: "residential", name: "Test Street", width: "9"}}; // 400 ft east, 29.5 ft wide

test("a parked car keeps off a crossing by all of its body", () => {
  const on = crossingIndex([{x: 2000, y: 0, ux: 0, uy: 1, half: 150, wide: 65}]), car = x => ({x, y: -11, h: Math.PI / 2});
  assert.ok(overlaps(on, car(200), 8) && overlaps(on, car(213), 8), "its tail is on the paint");
  assert.ok(!overlaps(on, car(215.5), 8));
  assert.ok(overlaps(on, car(215.5), 13), "a truck is longer");
});

test("a truck stands with all four tires on the road, or not at all", () => {
  const g = driveGraph([street]), car = {x: 200, y: -10.4, h: Math.PI / 2, seed: 6}, truck = truckPlace(g, null, car);
  assert.ok(Math.abs(truck.y + 9.4) < 0.01 && Math.abs(truck.x - 200) < 0.01, "a foot farther from the kerb");
  assert.equal(truckPlace(g, null, {...car, y: -12.5}), null);
  assert.equal(truckPlace(g, polygonIndex([{g: [[2100, -200, 2200, -200, 2200, -120, 2100, -120]]}]), car), null, "a sidewalk under one tire");
});

test("a moving car goes round an island and comes back", () => {
  const island = polygonIndex([{g: [[1500, -60, 2500, -60, 2500, 60, 1500, 60]]}]), wide = {...street, tags: {...street.tags, width: "18"}};
  const e = driveGraph([wide]).edges[0], at = (s, dir = 1) => roundIsland(island, e, s, dir, 5.5, 4.4, 29);
  for (const dir of [1, -1]) {
    assert.ok(at(200, dir) >= 10 && at(200, dir) < 12, "past the edge, 6 ft out");
    assert.equal(at(60, dir), 5.5);
    for (let s = 0; s < 399; s++) assert.ok(Math.abs(at(s + 1, dir) - at(s, dir)) < 0.35, `a jump at ${s}`);
  }
});

test("a storm drain in the middle of the pavement lies flat", () => {
  const s = {surface: {within: (x, y) => x > 0 && x < 300 && y > 0 && y < 300}, nearestStreet: (x, y) => ({edge: Math.abs(x - 50) - 15, mx: 500, my: y * 10})}, paved = (x, y) => pavedAt(s, x, y);
  assert.ok(inAsphalt(paved, 15, 15));
  assert.ok(!inAsphalt(paved, 1, 15), "at the edge of the road");
  assert.ok(inAsphalt(paved, 50, 15), "on a street that the outline leaves out");
});

test("a bridge has lane lines only where its street has a number of lanes on record, as the street itself", () => {
  assert.deepEqual([{}, {lanes: "2"}, {lanes: "two"}, {lanes: "1"}].map(lanesOf), [1, 2, 1, 1]);
});

test("a parked car stands only where all four of its wheels reach the ground", () => {
  assert.ok(wheelsDown(() => 10, 0, 0, 0.3));
  assert.ok(wheelsDown((x, y) => x / 12 + y / 5, 0, 0, 1.1), "a hill is no reason to leave a car out");
  // The ground falls away by 2 ft under its right front wheel, beside the edge of a street over a bank.
  assert.ok(!wheelsDown((x, y) => (x > 2 && y > 3 ? -2 : 0), 0, 0, 0));
});
