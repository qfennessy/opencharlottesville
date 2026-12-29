// Checks the ground floor of every building in the city against the drawn ground, without a browser:
//   node tools/floors.mjs
// A shopfront must stand on the ground in front of it, and the slope must not cover a drawn window.
import {readFileSync, readdirSync} from "node:fs";
import {terrain} from "../charlottesville/walk/src/geo.mjs";
import {boxOf} from "../charlottesville/walk/src/meshes.mjs";
import {streetSection} from "../charlottesville/walk/src/streets.mjs";
import {bays, COMMERCIAL, coveredBays, frontSegments, frontsTable, frontWall, groundAlong, plan, streetIndex, streetWalls} from "../charlottesville/walk/src/fronts.mjs";

const read = path => JSON.parse(readFileSync(new URL("../" + path, import.meta.url)));
const manifest = read("data/walk/manifest.json"), ground = terrain(read("data/layers/terrain.json")).surface;
const heights = new Map(read("data/walk/heights.json").rows.map(([row, ft]) => [row, {ft}]));
const raw = {};
for (const r of manifest.osm.layers) if (r.key !== "boundary") raw["osm:" + r.key] = read(r.path).features;
for (const r of manifest.city.layers) raw["city:" + r.key] = read(r.path).features;
const index = streetIndex(streetSection(raw, []).paths), fronts = frontsTable(read("data/walk/fronts.json"));

const SHOP = 1, WINDOW = 3.5; // feet of ground allowed over the foot of a shopfront, and over a floor with windows
let buildings = 0, shops = 0, plain = 0;
const bad = new Map();
const sunk = (b, what, ft) => ft > (bad.get(b[1])?.ft || 0) && bad.set(b[1], {what, ft, at: b[5][0][0].slice(0, 2).map(v => Math.round(v / 10))});
for (const file of readdirSync(new URL("../data/walk/tiles", import.meta.url)))
  for (const tile of Object.values(read("data/walk/tiles/" + file)))
    for (const b of tile.b) {
      const p = plan(b, boxOf(b, heights, ground), fronts.get(b[0]), ground, index);
      if (!p || p.shed) continue;
      buildings++;
      p.front = frontWall(p, index);
      const shopWalls = COMMERCIAL.has(p.cls) || p.trade?.front ? streetWalls(p, index).filter(k => p.walls[k].len >= 8) : [];
      p.walls.forEach((w, k) => {
        if (!w.body || w.facet) return;
        if (shopWalls.includes(k)) {
          for (const s of frontSegments(p, w, k)) {
            if (s.shut) {
              plain++;
              continue;
            }
            shops++;
            const ft = groundAlong(ground, w, s.u0, s.u1) - s.floor;
            if (ft > SHOP) sunk(b, "shopfront", ft);
          }
          return;
        }
        const {n, slot, inset} = bays(w), covered = coveredBays(p, w);
        for (let i = 0; i < n; i++) {
          const ft = groundAlong(ground, w, inset + slot * i, inset + slot * (i + 1)) - p.floor;
          if (!covered[i] && ft > WINDOW) sunk(b, "window", ft);
        }
      });
    }
console.log(`${buildings} buildings, ${shops} shopfronts, ${plain} stretches of shop wall left plain on a slope`);
for (const [id, {what, ft, at}] of [...bad].sort((a, b) => b[1].ft - a[1].ft).slice(0, 20)) console.log("FAIL", id, what, ft.toFixed(1) + " ft under the ground at", at.join(","));
console.log(bad.size ? `FAIL ${bad.size} buildings` : "ok   no shopfront or drawn window is under the ground");
process.exit(bad.size ? 1 : 0);
