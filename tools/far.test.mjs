// A click on something far away (charlottesville/walk/src/far.mjs).
import assert from "node:assert/strict";
import {test} from "node:test";
import {distanceWords, hitBox, hitGround, nearestBox, pickRecord} from "../charlottesville/walk/src/far.mjs";

const ray = (x, y, z, tx, ty, tz) => { const d = Math.hypot(tx - x, ty - y, tz - z); return {x, y, z, dx: (tx - x) / d, dy: (ty - y) / d, dz: (tz - z) / d}; };
const box = (x, y, more = {}) => ({x, y, z: 0, hl: 30, hw: 10, turn: 0, ft: 20, ...more});

test("a ray meets a box at its wall, and a turned box where it stands", () => {
  assert.ok(Math.abs(hitBox(ray(0, 0, 10, 100, 0, 10), box(100, 0)) - 70) < 1e-6);
  assert.ok(Math.abs(hitBox(ray(0, 0, 10, 100, 0, 10), box(100, 0, {turn: 90})) - 90) < 1e-6);
  assert.equal(hitBox(ray(0, 0, 10, 100, 0, 10), box(100, 25)), Infinity);
  assert.equal(hitBox(ray(0, 0, 10, -100, 0, 10), box(100, 0)), Infinity);
  assert.equal(hitBox(ray(0, 0, 50, 100, 0, 50), box(100, 0)), Infinity);
});

test("the nearest box wins, and one beside the click only when none is hit", () => {
  const a = box(3000, 0), b = box(2000, 0), c = box(1000, 22);
  assert.equal(nearestBox(ray(0, 0, 10, 100, 0, 10), [a, b, c], 0.02).box, b);
  assert.equal(nearestBox(ray(0, 0, 10, 100, 0, 10), [c], 0.02).box, c);
  assert.equal(nearestBox(ray(0, 0, 10, 100, 0, 10), [c], 0.001), null);
  assert.equal(nearestBox(ray(0, 0, 10, 100, 0, 10), []), null);
});

test("the ground is met where a hill rises into the ray, and the sky never", () => {
  const hill = x => (x > 5000 ? 400 : 0);
  assert.ok(Math.abs(hitGround(ray(0, 0, 200, 1000, 0, 200), hill) - 5000) < 2);
  assert.ok(Math.abs(hitGround(ray(0, 0, 100, 1000, 0, 0), () => 0) - Math.hypot(1000, 100)) < 1);
  assert.equal(hitGround(ray(0, 0, 200, 1000, 0, 400), () => 0), Infinity);
});

test("of the parts of a building the one under the click is taken, else the nearest", () => {
  const part = (x0, x1) => ({bbox: [x0, 0, x1, 50], rings: [[[x0 * 10, 0, x1 * 10, 0, x1 * 10, 500, x0 * 10, 500, x0 * 10, 0]]]}), a = part(0, 50), b = part(50, 100);
  assert.equal(pickRecord([a, b], 70, 20), b);
  assert.equal(pickRecord([a, b], -4, 20), a);
  assert.equal(pickRecord([], 0, 0), null);
});

test("how far away, in words", () => {
  assert.equal(distanceWords(780), "800 ft away");
  assert.equal(distanceWords(2100), "0.4 miles away");
  assert.equal(distanceWords(5280), "1 mile away");
  assert.equal(distanceWords(980), "1,000 ft away");
});
