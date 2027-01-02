// Shapes laid on the ground are cut along the ground's own triangles (cells in walk/src/geo.mjs).
import assert from "node:assert/strict";
import test from "node:test";
import {cells, farGround, farLevel, terrain, trailing} from "../charlottesville/walk/src/geo.mjs";
import {boxOf, heightsTable} from "../charlottesville/walk/src/meshes.mjs";

const rough = terrain({grid: {west: -100, north: 200, step: 25}, values: Array.from({length: 16}, (_, r) => Array.from({length: 16}, (_, c) => ((r * 37 + c * 91) % 29) * 10)), min_ft: 0, max_ft: 29});
const area = p => p.reduce((sum, [x, y], i) => { const [u, v] = p[(i + 1) % p.length]; return sum + (x * v - u * y) / 2; }, 0);

test("every piece lies flat on the ground, and together they are the whole shape", () => {
  for (const shape of [[[-71, -33], [143, 12], [20, 139]], [[0, 0], [25, 0], [25, 25]], [[3, 4], [9, 4], [5, 11]], [[-50, 100], [-50, -50], [100, -50], [100, 100]]]) {
    const parts = cells(shape, rough);
    assert.ok(Math.abs(Math.abs(parts.reduce((sum, p) => sum + area(p), 0)) - Math.abs(area(shape))) < 1e-6);
    for (const p of parts) for (let k = 2; k < p.length; k++) {
      const three = [p[0], p[k - 1], p[k]], mid = [0, 1].map(i => three.reduce((sum, q) => sum + q[i], 0) / 3);
      assert.ok(Math.abs(three.reduce((sum, q) => sum + rough.surface(...q), 0) / 3 - rough.surface(...mid)) < 1e-6);
    }
  }
});

test("the edge of a road along the side of a cut is straight, whichever way the cut runs", () => {
  // A road and a bank 20 ft high beside it, at 45 degrees to the grid. If every square were split the same way, one of the two would roll.
  for (const way of [1, -1]) {
    const high = (x, y) => (x - way * y > 30 ? 200 : 0);
    const t = terrain({grid: {west: -500, north: 500, step: 25}, values: Array.from({length: 41}, (_, r) => Array.from({length: 41}, (_, c) => high(c * 25 - 500, 500 - r * 25))), min_ft: 0, max_ft: 20});
    for (let s = -200; s < 200; s += 5) {
      assert.equal(t.surface(s + 10, way * (s - 10)), 0);
      assert.equal(t.surface(s + 30, way * (s - 30)), 20);
      assert.ok(Math.abs(t.surface(s + 18.75, way * (s - 18.75)) - 10) < 1e-4);
    }
  }
});

test("a square with posts every 5 ft has them where the file says, and meets the squares beside it without a gap", () => {
  const plain = {grid: {west: 0, north: 200, step: 25}, values: Array.from({length: 9}, (_, r) => Array.from({length: 9}, (_, c) => ((r * 37 + c * 91) % 29) * 10)), min_ft: 0, max_ft: 29};
  // Two squares side by side, in the third row. Their north edge, and the west edge of the first, stay on the ground of 25 ft.
  const off = (k, r, c) => (r && (k || c) ? 10 + r * 3 + c : 0), run = [2, 3];
  for (const k of [0, 1]) for (let r = 0; r < 5; r++) for (let c = 0; c < 5; c++) run.push(off(k, r, c));
  const was = terrain(plain), now = terrain(plain, null, {squares: [run]}), near = (a, b) => assert.ok(Math.abs(a - b) < 1e-4, `${a} is not ${b}`);
  for (const k of [0, 1]) for (let r = 0; r < 5; r++) for (let c = 0; c < 5; c++) {
    const x = 75 + k * 25 + c * 5, y = 150 - r * 5;
    near(now.surface(x, y), was.surface(x, y) + off(k, r, c) / 10);
  }
  // Just inside and just outside each edge, and between the two squares, the ground has one height.
  for (let s = 0.5; s < 25; s++) for (const [x, y, dx, dy] of [[75 + s, 150, 0, 1], [100 + s, 150, 0, 1], [75 + s, 125, 0, 1], [75, 125 + s, 1, 0], [100, 125 + s, 1, 0], [125, 125 + s, 1, 0]])
    assert.ok(Math.abs(now.surface(x + dx * 1e-4, y + dy * 1e-4) - now.surface(x - dx * 1e-4, y - dy * 1e-4)) < 0.01, `a gap at ${x},${y}`);
  for (const [x, y] of [[60, 140], [140, 130], [90, 110], [90, 160]]) assert.equal(now.surface(x, y), was.surface(x, y));
  // A shape on it is cut along the small squares too, so that it lies flat on the ground.
  for (const p of cells([[70, 120], [120, 122], [110, 155]], now)) for (let k = 2; k < p.length; k++) {
    const three = [p[0], p[k - 1], p[k]], mid = [0, 1].map(i => three.reduce((sum, q) => sum + q[i], 0) / 3);
    near(three.reduce((sum, q) => sum + now.surface(...q), 0) / 3, now.surface(...mid));
  }
});

test("the far ground stands nowhere above the full ground", () => {
  const t = terrain({grid: {west: 0, north: 1000, step: 25}, values: Array.from({length: 41}, (_, r) => Array.from({length: 41}, (_, c) => ((r * 37 + c * 91) % 29) * 10)), min_ft: 0, max_ft: 29});
  for (const step of [100, 200]) {
    const far = farGround(t, step);
    for (let x = 1; x < 1000; x += 7) for (let y = 1; y < 1000; y += 7) assert.ok(farLevel(t, far, step, x, y) < t.surface(x, y) - 0.4);
  }
});

test("a measured roof stays where the laser saw it when the ground is set to the street", () => {
  const b = [7, "", "", "", "", [[[0, 0, 400, 0, 400, 400, 0, 400]]]], doc = {rows: [[7, 20, 1], [8, 20, 1]], ground: [[7, 35]]};
  assert.equal(boxOf(b, heightsTable(doc), () => 500).top, 523.5);
  assert.equal(boxOf(b, heightsTable(doc), () => 500).height, 20);
  assert.equal(boxOf([8, ...b.slice(1)], heightsTable(doc), () => 500).top, 520);
});

test("the walker turns a square corner without a jump", () => {
  // North along x = 0 to (0, 0), then east: a fifth of a foot each frame.
  let at = [0, -60], far = 0, side = 0;
  for (let s = -60; s < 60; s += 0.2) {
    const now = s < 0 ? {x: 0, y: s, dx: 0, dy: 1} : {x: s, y: 0, dx: 1, dy: 0}, next = trailing(at, now, 0.2);
    far = Math.max(far, Math.hypot(next[0] - at[0], next[1] - at[1]));
    side = Math.max(side, Math.min(Math.abs(next[0]), Math.abs(next[1])));
    at = next;
  }
  assert.ok(far < 0.5, `moved ${far} ft in one frame`);
  assert.ok(side < 3, `cut the corner by ${side} ft`);
  assert.ok(Math.abs(at[1]) < 0.1);
});
