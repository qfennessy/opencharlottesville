// The car models of the walk: every file is there, every type stands on a street, and each model has what cars.mjs asks of it.
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {FAR, MIX, SOURCES, pick} from "../charlottesville/walk/src/cars.mjs";

const file = url => fileURLToPath(new URL("../" + (url.startsWith("cars/") ? "charlottesville/" : "") + url, import.meta.url));
const model = url => {
  const b = readFileSync(file(url));
  assert.equal(b.toString("latin1", 0, 4), "glTF", url);
  assert.equal(b.readUInt32LE(8), b.length, url + " is cut short");
  return JSON.parse(b.toString("utf8", 20, 20 + b.readUInt32LE(12)));
};

test("every type has a near and a far model, and stands on some street", () => {
  assert.equal(SOURCES.length, FAR.length);
  assert.deepEqual([...new Set(MIX)].sort(), SOURCES.map((_, i) => i));
  for (let n = -40; n < 400; n++) assert.ok(SOURCES[pick(n).type]);
});
test("each model has paint, a plate and four wheels to turn", () => {
  for (const url of [...SOURCES, ...FAR]) {
    const g = model(url), names = g.nodes.map(n => (n.name || "").replace(/\./g, "")), materials = g.materials.map(m => m.name);
    for (const m of ["paint", "glass", "rubber", "whitewall"]) assert.ok(materials.includes(m), url + " has no " + m);
    assert.equal(names.filter(n => /wheel(front|rear)(left|right)$/.test(n)).length, 4, url);
  }
});
test("our own models are light enough and carry no needless extension", () => {
  for (const url of [...SOURCES, ...FAR].filter(u => u.startsWith("cars/"))) {
    const g = model(url), triangles = g.meshes.flatMap(m => m.primitives).reduce((n, p) => n + g.accessors[p.indices].count / 3, 0);
    assert.ok(triangles < (url.includes(".far.") ? 8000 : 32000), url + ": " + triangles);
    assert.deepEqual(g.extensionsRequired, ["KHR_mesh_quantization"]);
  }
});
