// The parts of every house with wings whose roof has no measured shape, as the walk draws them: node build/wing_parts.mjs <data>
// build/wing_roofs.py runs this, so the laser points are laid on the very parts that charlottesville/walk/src/wings.mjs makes.
import {readFileSync, readdirSync} from "node:fs";
import {classOf, frontsTable, isChurch, orientedBox, outlines, roofsTable, wingedRoof} from "../charlottesville/walk/src/fronts.mjs";

const data = process.argv[2], read = p => JSON.parse(readFileSync(`${data}/walk/${p}`, "utf8"));
const fronts = frontsTable(read("fronts.json")), roofs = roofsTable(read("roofs.json")), heights = new Set(read("heights.json").rows.map(r => r[0])), out = [];
for (const file of readdirSync(`${data}/walk/tiles`).sort()) for (const t of Object.values(read("tiles/" + file))) for (const b of t.b) {
  const [s, ...more] = outlines(b), info = fronts.get(b[0]);
  if (!s || more.length || s.holes || !heights.has(b[0]) || roofs.get(b[0])?.form || classOf(info, s.area) !== "house" && !isChurch(info)) continue;
  const box = orientedBox(s.pts, s.area), roof = wingedRoof(s, info, box);
  if (roof) out.push({row: b[0], year: info?.year || 0, box: [box.cx, box.cy, box.ax, box.ay], parts: roof.parts.map(({lo, hi, axis, half, tall, wall}) => ({lo, hi, axis, half, tall, wall}))});
}
process.stdout.write(JSON.stringify(out.sort((a, b) => a.row - b.row)));
