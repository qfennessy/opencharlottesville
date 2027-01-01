// Shapes laid on the ground are cut along the ground's own triangles (cells in walk/src/geo.mjs).
import assert from "node:assert/strict";
import test from "node:test";
import {cells, terrain} from "../charlottesville/walk/src/geo.mjs";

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
