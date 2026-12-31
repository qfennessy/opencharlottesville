// The guess of how the roof of a house with wings runs (charlottesville/walk/src/wings.mjs): node --test tools/*.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import {wings} from "../charlottesville/walk/src/wings.mjs";

const box = {cx: 0, cy: 0, ax: 1, ay: 0}, size = p => (p.wall.hi[0] - p.wall.lo[0]) * (p.wall.hi[1] - p.wall.lo[1]);

test("a wing at right angles runs in under the main ridge, and is lower", () => {
  const [main, wing, ...more] = wings([[0, 0], [60, 0], [60, 28], [20, 28], [20, 46], [0, 46]], box);
  assert.equal(more.length, 0);
  assert.deepEqual([main.axis, main.half, main.open], [0, 14, [false, false]]);
  assert.equal(wing.axis, 1);
  assert.equal(wing.lo[1], 14); // the middle of the main part
  assert.deepEqual(wing.open, [true, false]);
  assert.ok(wing.tall < main.tall);
});

test("the bar of a T has its ridge along the bar", () => {
  const parts = wings([[0, 0], [50, 0], [50, -12], [66, -12], [66, 40], [50, 40], [50, 28], [0, 28]], box), bar = parts.find(p => p.half === 8);
  assert.equal(bar.axis, 1);
});

test("the parts cover the outline and do not overlap", () => {
  const u = [[0, 0], [70, 0], [70, 50], [48, 50], [48, 24], [22, 24], [22, 50], [0, 50]];
  assert.equal(wings(u, box).reduce((s, p) => s + size(p), 0), 70 * 24 + 2 * 22 * 26);
});

test("a jog of 2 ft makes no part of its own", () => assert.equal(wings([[0, 0], [30, 0], [30, 2], [60, 2], [60, 28], [0, 28]], box).length, 1));

test("no guess for walls that do not meet square, or for a very wide building", () => {
  assert.equal(wings([[0, 0], [60, 0], [20, 60]], box), null);
  assert.equal(wings([[0, 0], [100, 0], [100, 60], [40, 60], [40, 90], [0, 90]], box), null);
});
