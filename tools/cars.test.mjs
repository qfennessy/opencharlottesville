// The car models of the walk: every file is there, every kind stands on a street, and each model has what cars.mjs asks of it.
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync, readdirSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {CARS, FT_PER_M, lengthFt, pick} from "../charlottesville/walk/src/cars.mjs";

const folder = fileURLToPath(new URL("../charlottesville/cars/", import.meta.url));
const FILES = CARS.flatMap(c => [c.name + ".glb", c.name + ".far.glb"]);
const model = file => {
  const b = readFileSync(folder + file);
  assert.equal(b.toString("latin1", 0, 4), "glTF", file);
  assert.equal(b.readUInt32LE(8), b.length, file + " is cut short");
  return JSON.parse(b.toString("utf8", 20, 20 + b.readUInt32LE(12)));
};

test("the folder holds a near and a far file for each kind, and no other", () => {
  assert.deepEqual(readdirSync(folder).filter(f => f.endsWith(".glb")).sort(), [...FILES].sort());
});
test("every kind stands on some street, as often as its share", () => {
  const all = CARS.reduce((n, c) => n + c.share, 0), seen = CARS.map(() => 0);
  for (let n = 0; n < all; n++) seen[pick(n).type]++;
  assert.deepEqual(seen, CARS.map(c => c.share));
  for (let n = -40; n < 400; n++) assert.ok(lengthFt(n) > 11 && lengthFt(n) < 19);
});
test("each model has paint, a plate and four wheels to turn, and the length that cars.mjs gives", () => {
  CARS.forEach(c => [".glb", ".far.glb"].forEach(end => {
    const file = c.name + end, g = model(file), names = g.nodes.map(n => (n.name || "").replace(/\./g, "")), materials = g.materials.map(m => m.name);
    for (const m of ["paint", "glass", "rubber", "whitewall"]) assert.ok(materials.includes(m), file + " has no " + m);
    assert.equal(names.filter(n => /wheel(front|rear)(left|right)$/.test(n)).length, 4, file);
    let lo = Infinity, hi = -Infinity;
    for (const n of g.nodes.filter(n => n.mesh !== undefined && !n.name)) for (const p of g.meshes[n.mesh].primitives) {
      const a = g.accessors[p.attributes.POSITION];
      if (Math.abs(n.translation[1]) < 0.45 && n.scale[0] < 0.5) continue; // a wheel, placed by its parent
      lo = Math.min(lo, a.min[2] / 32767 * n.scale[2] + n.translation[2]);
      hi = Math.max(hi, a.max[2] / 32767 * n.scale[2] + n.translation[2]);
    }
    assert.ok(Math.abs(hi - lo - c.m) < 0.1, `${file}: ${(hi - lo).toFixed(2)} m, cars.mjs says ${c.m}`);
  }));
});
test("the models are light enough and carry no needless extension", () => {
  for (const file of FILES) {
    const g = model(file), triangles = g.meshes.flatMap(m => m.primitives).reduce((n, p) => n + g.accessors[p.indices].count / 3, 0);
    assert.ok(triangles < (file.includes(".far.") ? 8000 : 40000), file + ": " + triangles);
    assert.deepEqual(g.extensionsRequired, ["KHR_mesh_quantization"]);
  }
});
