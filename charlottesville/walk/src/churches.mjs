// Churches drawn as churches: tall arched windows and an arched door in place of rows of house windows. Illustration.
//
// A record says that the building is a church (the City's use, or OpenStreetMap's), or it has a measured steeple. Nothing says what its
// windows look like. In a large church only the walls near its steeple get them, because the rest is often a hall or a
// school. Every wall keeps its recorded height.
//
// Interface: churchWalls(plan, steeple) marks the walls and returns them as straight runs, or [];
//   churchGroup(THREE, plan, runs, record, mats)
import {CHURCH, groundAlong} from "./fronts.mjs";
import {materials} from "./lawn.mjs";
import {paints, shapes} from "./scanned.mjs";

const SMALL = 9000, NEAR = 100;            // square feet; feet from the steeple
const APART = 13, SILL = 4.5, LEAST = 6.5, MOST = 17; // feet: between windows, up to the sill, and the height of a window

export function churchWalls(p, steeple = null) {
  if (!p.info?.main || !(steeple || /church/i.test(p.info.useDesc || "") || CHURCH.test(p.info.name || "")) || p.area < 900 || p.wallH < LEAST + SILL || p.drawn?.size) return [];
  if (p.area > SMALL && !steeple) return [];
  const fits = w => w.body && !w.inner && !w.facet && (p.area <= SMALL || Math.hypot((w.x0 + w.x1) / 2 - steeple.x, (w.y0 + w.y1) / 2 - steeple.y) < NEAR);
  // A gable end is two walls that meet under the ridge: one run.
  const runs = [];
  p.walls.forEach((w, k) => {
    const last = runs.at(-1);
    if (last && last.ring === w.ring && last.nx * w.nx + last.ny * w.ny > 0.999 && Math.hypot(last.walls.at(-1).x1 - w.x0, last.walls.at(-1).y1 - w.y0) < 0.1) {
      last.walls.push(w);
      last.len += w.len;
      last.front ||= k === p.front;
    } else runs.push({walls: [w], len: w.len, ring: w.ring, nx: w.nx, ny: w.ny, x: w.x0, y: w.y0, front: k === p.front});
  });
  return runs.filter(r => {
    if (r.len < 11 || !r.walls.every(fits)) return false;
    r.foot = Math.max(p.floor, p.surface ? groundAlong(p.surface, {x0: r.x, y0: r.y, x1: r.walls.at(-1).x1, y1: r.walls.at(-1).y1, nx: r.nx, ny: r.ny, len: r.len}) + 0.3 : p.floor);
    r.door = r.front && topAt(r, r.len / 2) - r.foot > 12;
    r.windows = [];
    const n = Math.max(1, Math.floor((r.len - 4) / APART)), step = r.len / n;
    for (let k = 0; k < n; k++) {
      const c = step * (k + 0.5), room = Math.min(topAt(r, c - 2.5), topAt(r, c + 2.5)) - 2.4 - r.foot - SILL;
      if (room >= LEAST && !(r.door && Math.abs(c - r.len / 2) < 6.5)) r.windows.push([c, Math.min(room, MOST)]);
    }
    if (!r.windows.length && !(r.door && r.len < 30)) return false; // too low: it keeps its rows of windows
    for (const w of r.walls) w.body = false; // so shell.mjs and relief.mjs leave it plain
    return true;
  });
}

/** The top of a run, `u` feet along it. */
function topAt(r, u) {
  let from = 0;
  for (const w of r.walls) {
    if (u <= from + w.len + 0.01) return w.z0 + (w.z1 - w.z0) * (u - from) / w.len;
    from += w.len;
  }
  return r.walls.at(-1).z1;
}

export function churchGroup(THREE, p, runs, record, mats) {
  const S = shapes(THREE, {world: (x, y, z) => [x, z, -y]}), M = materials(THREE, mats, paints, 0x8d949c);
  const pointed = p.info.year ? p.info.year < 1905 : p.look.seed % 2 === 0;
  for (const r of runs) {
    const ex = -r.ny, ey = r.nx, put = (u, z, out) => [r.x + ex * u + r.nx * out, r.y + ey * u + r.ny * out, z];
    const flat = (m, pts, out) => S.face(m, pts.map(([u, z]) => put(u, z, out)), put(r.len / 2, r.foot, -2));
    const strip = (m, u0, u1, z0, z1, out) => flat(m, [[u0, z0], [u1, z0], [u1, z1], [u0, z1]], out);
    /** An outline with an arched head: a half circle, or two arcs that meet in a point. */
    const arch = (c, lo, hi, h) => {
      const rise = pointed ? h * 1.7 : h, spring = hi - rise, pts = [[c - h, lo], [c + h, lo]], R = (h * h + rise * rise) / (2 * h), end = Math.atan2(rise, R - h);
      for (let k = 0; k <= 7; k++) { const t = end * k / 7; pts.push([c + h - R + R * Math.cos(t), spring + R * Math.sin(t)]); }
      for (let k = 6; k >= 0; k--) { const t = end * k / 7; pts.push([c - h + R - R * Math.cos(t), spring + R * Math.sin(t)]); }
      return {pts, spring};
    };
    const mid = r.len / 2;
    for (const [c, high] of r.windows) {
      const lo = r.foot + SILL, hi = lo + high, h = Math.min(1.9, (hi - lo) / 4);
      flat(M.trim, arch(c, lo - 0.3, hi + 0.35, h + 0.35).pts, 0.08);
      const {pts, spring} = arch(c, lo, hi, h);
      flat(M.glass, pts, 0.14);
      for (const u of [-h / 3, h / 3]) strip(M.trim, c + u - 0.05, c + u + 0.05, lo, spring, 0.19);
      for (let z = lo + 2.2; z < spring - 0.6; z += 2.2) strip(M.trim, c - h, c + h, z - 0.05, z + 0.05, 0.19);
      strip(M.trim, c - h, c + h, spring - 0.09, spring + 0.09, 0.19);
      strip(M.stone, c - h - 0.6, c + h + 0.6, lo - 0.75, lo - 0.25, 0.22);
    }
    if (r.door) {
      const top = Math.min(r.foot + 11, topAt(r, mid) - 1.5);
      flat(M.trim, arch(mid, r.foot, top + 0.6, 3.6).pts, 0.1);
      const {pts, spring} = arch(mid, r.foot, top, 3);
      flat(M.glass, pts, 0.16);
      for (const s of [-1, 1]) strip(M.door, mid + s * 1.5 - 1.4, mid + s * 1.5 + 1.4, r.foot, Math.min(spring, r.foot + 7.6), 0.2);
      // A round window over the door, where a gable leaves room.
      const eye = Math.min(topAt(r, mid) - 6.5, top + 9);
      if (eye - 3 > top + 1.2 && topAt(r, mid) - topAt(r, 0) > 4) for (const [m, R, out] of [[M.trim, 2.7, 0.1], [M.glass, 2.3, 0.16]])
        flat(m, Array.from({length: 20}, (_, k) => [mid + R * Math.cos(k * Math.PI / 10), eye + R * Math.sin(k * Math.PI / 10)]), out);
    }
  }
  const g = S.group("Church windows", record);
  for (const m of g.children) m.userData.illustration = "windows and doors of churches";
  return g;
}
