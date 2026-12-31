// The guess of how the roof of a house with wings runs (charlottesville/walk/src/wings.mjs): node --test tools/*.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import {roofsTable, wingedRoof} from "../charlottesville/walk/src/fronts.mjs";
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

test("ridges that the laser confirms take its slope and heights, and one it did not see keeps the guess", () => {
  const main = {pts: [[0, 0], [60, 0], [60, 28], [20, 28], [20, 46], [0, 46]]}, L = {...box, fill: 0.7};
  const known = t => roofsTable({rows: [], wings: [[7, 2, 43, ...t]]}).get(7).wings, guess = wingedRoof(main, null, L);
  const seen = wingedRoof(main, null, L, known([60]));
  assert.deepEqual([seen.from, seen.pitch, seen.parts[1].tall], ["lidar 2024", 0.43, 0.6]);
  assert.equal(wingedRoof(main, null, L, known([-1])).parts[1].tall, guess.parts[1].tall);
  // A church may be wider than a house, and has a ridge even with no wing.
  const nave = {pts: [[0, 0], [90, 0], [90, 56], [0, 56]]}, whole = {...box, fill: 1};
  assert.equal(wingedRoof(nave, null, whole), null);
  assert.equal(wingedRoof(nave, {main: true, name: "Example Baptist Church"}, whole).parts.length, 1);
  // Made for other parts than these: not used, and not called measured.
  assert.equal(wingedRoof(main, null, L, known([60, 40])).from, undefined);
});
