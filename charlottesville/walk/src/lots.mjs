// Parking stalls in parking lots, and the cars in them. OpenStreetMap maps the lane between two rows of stalls (an
// "aisle"), not the stalls, so all of this is illustration: stalls 9 ft wide and 18 ft deep on both sides of each mapped
// aisle, wherever they fit. They keep off other lanes and streets, sidewalks, buildings, unpaved ground and tree trunks.
//
// Pure functions in feet, no three.js. Interface: createLots(streets, {inLot, onWalk, trunks}) -> {near(x, y, r), cars(i, j)}
//   near    the stalls within r of a point: [{x, y, ux, uy, nx, ny, ends}], (ux, uy) along the aisle, (nx, ny) into the
//           stall, `ends` the sides that need a painted line: [-1], [1] or both
//   cars    the parked cars of a 200 ft square, as life.mjs keeps them: [{x, y, h, seed, lot: true}]
import {grid, hash} from "./life-streets.mjs";
import {roadWidth} from "./style.mjs";

const WIDE = 9, DEEP = 18, LANE = 12, OUT = LANE + DEEP / 2; // a stall, half the lane, and from its middle to the stall's
const FULL = 0.42;                                           // the share of stalls with a car
export const CELL = 200;

/** True where a tree trunk at (x, y) would stand in stall s or on its lines. */
export const inStall = (s, x, y) => Math.abs((x - s.x) * s.ux + (y - s.y) * s.uy) < WIDE / 2 + 1.5 && Math.abs((x - s.x) * s.nx + (y - s.y) * s.ny) < DEEP / 2 + 1.5;

export function createLots(streets, {inLot = () => true, onWalk = () => false, trunks = []} = {}) {
  const parts = grid(120), aisles = grid(400), stems = grid(120), own = [];
  for (const t of trunks) stems.add(t, t[0], t[1], t[0], t[1]);
  let id = 0;
  for (const f of streets) {
    const t = f.tags || {}, half = roadWidth(t) / 2;
    if (f.kind !== "line" || !(half > 0) || /^(proposed|construction)$/.test(t.highway)) continue;
    const aisle = t.service === "parking_aisle" && !t.tunnel && !t.covered && !t.layer;
    for (const g of Array.isArray(f.g[0]) ? f.g : [f.g]) {
      const line = [];
      for (let k = 0; k < g.length; k += 2) line.push([g[k] / 10, g[k + 1] / 10]);
      const way = {id: ++id, aisle, half, line, stalls: null};
      line.slice(1).forEach((b, k) => {
        const a = line[k];
        parts.add({way, a, b}, Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1]));
      });
      if (!aisle) continue;
      own.push(way);
      const X = line.map(p => p[0]), Y = line.map(p => p[1]);
      aisles.add(way, Math.min(...X), Math.min(...Y), Math.max(...X), Math.max(...Y));
    }
  }
  /** From a point to a piece of a way: the distance, and whether the nearest point is an end of the piece. */
  const reach = (x, y, {a, b}) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], u = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    return {d: Math.hypot(a[0] + dx * u - x, a[1] + dy * u - y), end: u === 0 || u === 1};
  };
  function fits(s, way) {
    const at = (a, d) => [s.x + s.ux * a + s.nx * d, s.y + s.uy * a + s.ny * d];
    const corners = [[-4, -8.5], [4, -8.5], [4, 7.5], [-4, 7.5]].map(c => at(...c)), all = [[s.x, s.y], ...corners];
    if (!all.every(p => inLot(...p)) || all.some(p => onWalk(...p))) return false;
    let ok = true;
    // A trunk in a stall, or so near its line that it would stand on the paint.
    stems.near(s.x, s.y, 14, t => ((ok &&= !inStall(s, t[0], t[1]))));
    parts.near(s.x, s.y, 60, p => {
      if (!ok) return;
      const dx = p.b[0] - p.a[0], dy = p.b[1] - p.a[1], len = Math.hypot(dx, dy) || 1, along = Math.abs((dx * s.ux + dy * s.uy) / len) > 0.95;
      const mid = reach(s.x, s.y, p);
      if (p.way === way || (p.way.aisle && along && mid.end)) { // its own lane, or the lane that goes on from it
        if (mid.d < OUT - 1) ok = false;
        return;
      }
      const room = p.way.aisle ? LANE - 1 : p.way.half + 1;
      if (corners.some(c => reach(...c, p).d < room)) ok = false;
      // Between two aisles there is one stall, not two on top of each other: the first aisle has it.
      else if (p.way.aisle && mid.d < OUT + DEEP - 0.5 && p.way.id < way.id) ok = false;
    });
    return ok;
  }
  function stallsOf(way) {
    if (way.stalls) return way.stalls;
    const out = (way.stalls = []);
    way.line.slice(1).forEach((b, k) => {
      const a = way.line[k], len = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.floor(len / WIDE);
      if (n < 2) return;
      const ux = (b[0] - a[0]) / len, uy = (b[1] - a[1]) / len, from = (len - n * WIDE) / 2;
      for (const side of [1, -1]) {
        const nx = uy * side, ny = -ux * side, row = [];
        for (let i = 0; i < n; i++) {
          const u = from + (i + 0.5) * WIDE, s = {x: a[0] + ux * u + nx * OUT, y: a[1] + uy * u + ny * OUT, ux, uy, nx, ny, ends: [1]};
          row.push(fits(s, way) ? s : null);
        }
        row.forEach((s, i) => {
          if (!s) return;
          if (!row[i - 1] && !row[i + 1]) return; // one alone is left out
          if (!row[i - 1]) s.ends = [-1, 1];
          const seed = hash(Math.round(s.x), Math.round(s.y), 41);
          if (seed < FULL) {
            const back = hash(Math.round(s.x), Math.round(s.y), 43) < 0.15 ? -1 : 1; // a few back in
            s.car = {x: s.x + nx * (hash(s.x, s.y, 5) - 0.7), y: s.y + ny * (hash(s.x, s.y, 5) - 0.7), h: Math.atan2(nx * back, ny * back) + (hash(s.x, s.y, 7) - 0.5) * 0.04, seed: Math.floor(hash(s.x, s.y, 9) * 1e6), lot: true};
          }
          out.push(s);
        });
      }
    });
    return out;
  }
  const cells = new Map();
  const near = (x, y, r) => {
    const out = [];
    aisles.near(x, y, r + 40, way => {
      for (const s of stallsOf(way)) if (Math.hypot(s.x - x, s.y - y) < r) out.push(s);
    });
    return out;
  };
  return {
    near,
    cars(i, j) {
      const key = i + "," + j;
      if (!cells.has(key)) cells.set(key, near((i + 0.5) * CELL, (j + 0.5) * CELL, CELL).filter(s => s.car && Math.floor(s.car.x / CELL) === i && Math.floor(s.car.y / CELL) === j).map(s => s.car));
      return cells.get(key);
    },
  };
}
