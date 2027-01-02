// A click on something far away, where only plain boxes stand for the buildings (distance.mjs): which box the click means, and where it meets the ground.
//
// Interface: hitBox(ray, box, more) -> ft to the box, or Infinity. ray: {x, y, z, dx, dy, dz} in map feet, z up, of length 1. box: {x, y, z, hl, hw, turn, ft}:
//              middle, foot, half its length and width, degrees, height. more: ft that it is made larger on every side
//            nearestBox(ray, boxes, slack) -> {box, d} or null. slack: how far beside a box a click may be, in ft for each ft of distance
//            hitGround(ray, height, far) -> ft to the ground, or Infinity
//            pickRecord(records, x, y) -> the record whose outline holds the point, else the nearest
//            distanceWords(ft)
import {inRings} from "./geo.mjs";

export function hitBox(r, b, more = 0) {
  const a = b.turn * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), px = r.x - b.x, py = r.y - b.y;
  // Along the box, across it and up.
  const from = [px * c + py * s, -px * s + py * c, r.z - b.z], way = [r.dx * c + r.dy * s, -r.dx * s + r.dy * c, r.dz], low = [-b.hl - more, -b.hw - more, -more], high = [b.hl + more, b.hw + more, b.ft + more];
  let near = 0, far = Infinity;
  for (let k = 0; k < 3; k++) {
    if (Math.abs(way[k]) < 1e-9) {
      if (from[k] < low[k] || from[k] > high[k]) return Infinity;
      continue;
    }
    const t0 = (low[k] - from[k]) / way[k], t1 = (high[k] - from[k]) / way[k];
    near = Math.max(near, Math.min(t0, t1));
    far = Math.min(far, Math.max(t0, t1));
  }
  return near <= far ? near : Infinity;
}

export function nearestBox(r, boxes, slack = 0) {
  let best = null, beside = null;
  for (const b of boxes) {
    const x = b.x - r.x, y = b.y - r.y, z = b.z + b.ft / 2 - r.z, along = x * r.dx + y * r.dy + z * r.dz;
    if (along < 0) continue;
    const off = Math.sqrt(Math.max(0, x * x + y * y + z * z - along * along)), round = b.hl + b.hw + b.ft / 2;
    if (off > round + slack * along * 1.8) continue;
    const d = hitBox(r, b);
    if (d < Infinity) { if (!best || d < best.d) best = {box: b, d}; continue; }
    if (best || !slack) continue;
    // Far away a building is a few dots on the screen: beside it counts too.
    const d2 = hitBox(r, b, slack * along), miss = off / along;
    if (d2 < Infinity && !(beside?.miss <= miss)) beside = {box: b, d: along, miss};
  }
  return best || beside && {box: beside.box, d: beside.d};
}

export function hitGround(r, height, far = 30000) {
  let was = 0;
  for (let d = 0, step; d < far; d += step) {
    step = Math.max(20, d / 60);
    if (r.z + r.dz * d < height(r.x + r.dx * d, r.y + r.dy * d)) {
      let a = was, b = d;
      for (let k = 0; k < 14; k++) { const m = (a + b) / 2; r.z + r.dz * m < height(r.x + r.dx * m, r.y + r.dy * m) ? (b = m) : (a = m); }
      return b;
    }
    was = d;
  }
  return Infinity;
}

export function pickRecord(records, x, y) {
  let best = null, least = Infinity;
  for (const r of records) {
    if (!r.bbox) continue;
    const [x0, y0, x1, y1] = r.bbox, d = r.rings?.some(poly => inRings(x * 10, y * 10, poly)) ? -1 : Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(y0 - y, 0, y - y1));
    if (d < least) (best = r), (least = d);
  }
  return best;
}

export const distanceWords = ft => (ft < 1000 ? `${(Math.round(ft / 50) * 50).toLocaleString("en-US")} ft away` : `${(ft / 5280).toFixed(1)} miles away`).replace("1.0 miles", "1 mile");
