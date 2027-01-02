// Scott Stadium, from measurements: the two decks of seats, the light masts, the screen and the colonnade on the hill.
//
// The sizes are in stadium-sizes.mjs, made by build/stadium.py: heights from the USGS lidar of 2015, and the aisles, the
// field and the screen where OpenStreetMap maps them. Both modes draw the seats, the masts and the screen from them.
// Illustration, in Illustrated mode only: colours, the number of rows, what is under the upper deck (piers, walls and
// the way between the decks), the posts and slats of the colonnade, and the lines and goal posts on the field.
//
// scanned.mjs puts it in the walk. Interface: STADIUM; stadium(THREE, S, L, base, mats, paints); stadiumPosts(), the
// ground held under the seats and the field, [x, y, feet]; inStadium(x, y)
import SIZES from "./stadium-sizes.mjs";

const FLOOR = 555.6;   // the way round between the decks, measured
const BOXES = 562.2;   // the level in front of the upper deck, measured
const UPPER = 581;     // the way behind the upper deck, measured
const RIM = 610.5;     // the rail at the top, measured
const SLAB = 3.2, ROWS = {lower: 35, upper: 22};
const OUT = 1 + 14 / 43, WALK = 1 + 9 / 43; // how far the lower and the upper way go out past the last row, in depths of the deck

export const STADIUM = {
  struct: "OpenStreetMap way/44528259", name: "Scott Stadium", covers: ["OpenStreetMap way/339411151"], replaces: true, unit: 1,
  frame: {at: [-6985, -2045], front: 0, zero: 0}, top: RIM, stand: [0, 0], foot: SIZES.field, reach: 440,
};

const [CX, CY] = STADIUM.frame.at;
const P = (x, y, z) => [x - CX, CY - y, z];
const mix = (a, b, t) => a + (b - a) * t;
/** A point along a line of seats: 0 at the first row, 1 at the last. */
const on = (l, f) => [mix(l[0], l[2], f), mix(l[1], l[3], f)];
/** The measured height of the seats, 0 to 1 from the first row to the last. */
function height(rise, f) {
  const u = Math.min(0.99999, Math.max(0, f)) * (rise.length - 1), i = Math.floor(u);
  return mix(rise[i], rise[i + 1], u - i);
}

// ---------- round the bowl ----------

const NORTH = 130; // degrees from east: a direction in the open end, where the turn starts
const turn = (x, y) => (NORTH - Math.atan2(y - CY, x - CX) * 180 / Math.PI + 720) % 360; // clockwise from the north end
/** How far a ring of points is from the middle in a direction, or -1 where it is open. */
function reachOf(points) {
  const at = points.map(([x, y]) => turn(x, y));
  return t => {
    const a = (NORTH - t) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
    for (let i = 0; i + 1 < points.length; i++) {
      if (t < at[i] || t > at[i + 1]) continue;
      const [x0, y0] = [points[i][0] - CX, points[i][1] - CY], [dx, dy] = [points[i + 1][0] - points[i][0], points[i + 1][1] - points[i][1]];
      const d = c * dy - s * dx;
      return Math.abs(d) < 1e-9 ? Math.hypot(x0, y0) : (x0 * dy - y0 * dx) / d;
    }
    return -1;
  };
}
const front = reachOf(SIZES.lower.map(l => on(l, 0))), back = reachOf(SIZES.lower.map(l => on(l, 1)));
// The lower deck with 16 ft more at its two open ends, so that no post of the ground just past them pokes through.
const past = (a, b) => { const d = Math.hypot(a[0] - b[0], a[1] - b[1]); return a.map((v, i) => v + (a[i] - b[i]) * 16 / d); };
const LONG = [past(SIZES.lower[0], SIZES.lower[1]), ...SIZES.lower, past(SIZES.lower.at(-1), SIZES.lower.at(-2))];
/** How far up the lower deck a point is, 0 at the first row and 1 at the last, or -1 off it. */
function upSeats(x, y) {
  const side = (p, q) => (q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0]);
  for (let i = 0; i + 1 < LONG.length; i++) {
    const A = LONG[i], B = LONG[i + 1], row = f => side(on(A, f), on(B, f));
    // Between the two lines, and between the first row and the last: the deck turns clockwise, so inside is one sign.
    if (side(on(A, 0), on(A, 1)) > 0 || side(on(B, 0), on(B, 1)) < 0 || row(0) < 0 || row(1) > 0) continue;
    let f = 0, g = 1;
    for (let k = 0; k < 12; k++) row((f + g) / 2) < 0 ? g = (f + g) / 2 : f = (f + g) / 2;
    return f;
  }
  return -1;
}
const outer = reachOf(SIZES.upper.map(l => on(l, OUT)));

/** Feet along and across the field from its middle, as a point on the walk. */
function fieldFrame() {
  const [p, q, r, s] = SIZES.pitch, mid = [(p[0] + r[0]) / 2, (p[1] + r[1]) / 2], len = Math.hypot(r[0] - q[0], r[1] - q[1]), wide = Math.hypot(q[0] - p[0], q[1] - p[1]);
  const u = [(r[0] - q[0] + s[0] - p[0]) / 2 / len, (r[1] - q[1] + s[1] - p[1]) / 2 / len], n = [-u[1], u[0]];
  return {len, wide, u, n, at: (a, b) => [mid[0] + u[0] * a + n[0] * b, mid[1] + u[1] * a + n[1] * b],
    of: (x, y) => [(x - mid[0]) * u[0] + (y - mid[1]) * u[1], (x - mid[0]) * n[0] + (y - mid[1]) * n[1]]};
}

/** The goal posts, too thin for the drone's picture of the roofs (air.mjs): [from x, from y, to x, to y, height of the top]. */
export function goals() {
  const {at} = fieldFrame(), z = SIZES.field;
  return [-1, 1].flatMap(s => [[...at(s * 186.8, 0), ...at(s * 180, 0), z + 10.5], [...at(s * 180, -9.4), ...at(s * 180, 9.4), z + 10.5],
    ...[-9.25, 9.25].map(e => [...at(s * 180, e), ...at(s * 180, e), z + 35])]);
}

/** The posts of the 25 ft ground that would stand above the field, the seats or the way between the decks. */
export function stadiumPosts() {
  const out = [], F = fieldFrame();
  for (let x = Math.floor((CX - 480) / 25) * 25; x < CX + 480; x += 25)
    for (let y = Math.floor((CY - 480) / 25) * 25; y < CY + 480; y += 25) {
      const t = turn(x, y), r = Math.hypot(x - CX, y - CY), a = front(t), c = outer(t), f = upSeats(x, y), [u, v] = F.of(x, y);
      if (Math.abs(u) < F.len / 2 + 14 && Math.abs(v) < F.wide / 2 + 14 || a > 0 && r <= a) out.push([x, y, SIZES.field - 0.8]);
      // Level with the field under the first rows: a post there would lift the ground in front of them.
      else if (f >= 0) out.push([x, y, f < 0.3 ? SIZES.field - 0.8 : height(SIZES.rise.lower, f) - 2.5]);
      else if (c > 0 && r < c) out.push([x, y, FLOOR - 0.6]);
    }
  return out;
}

/** Whether a point is on the field, the seats or the way between the decks, where nothing grows. */
export function inStadium(x, y) {
  const t = turn(x, y), r = Math.hypot(x - CX, y - CY), [u, v] = fieldFrame().of(x, y);
  return r < 480 && (r < front(t) || upSeats(x, y) >= 0 || r < outer(t) || Math.abs(u) < 200 && Math.abs(v) < 95);
}

// ---------- the drawing ----------

export function stadium(THREE, S, L, base, mats, paints) {
  const M = paints(THREE, mats, {
    bench: [0xc6cbd0, 0xaeb0b6], riser: [0x8b9197, 0x8f9298], aisle: [0xaaa69c, 0x9b9da3], concrete: [0xc6c0b3, 0x9b9da3], under: [0x77756f, 0x85878c],
    navy: [0x232d4b, 0x9b9da3], orange: [0xd9762b, 0x9b9da3], brick: [0xf3e6dc, 0x9b9da3, "brick"], dark: [0x24272d, 0x6f7177], steel: [0x9aa0a6, 0x8a8c92],
    lamp: [0xf4f1e2, 0xaeb0b6], screen: [0x141b2c, 0x6f7177], white: [0xe9e6dd, 0xaeb0b6], turf: [0x6a8850, 0x9aa39a], turf2: [0x5f7d48, 0x9aa39a], line: [0xe8ebe4, 0xb9bfb9], yellow: [0xe2bd3a, 0x9b9da3],
  });
  const drawn = !!mats, up = SIZES.rise.upper, low = SIZES.rise.lower, first = up[0], last = up[up.length - 1], ground = SIZES.field - 2;
  const quad = (m, a, b, z0, z1, from = null) => S.face(m, [P(...a, z0), P(...b, z0), P(...b, z1), P(...a, z1)], from && P(...from));
  /** A post or a beam on a square foot: `u` is the way its long side runs. */
  const post = (m, [x, y], [ux, uy], long, thick, z0, z1, top = m) => {
    const a = long / 2, b = thick / 2, c = (s, t) => { const q = P(x + ux * s - uy * t, y + uy * s + ux * t, 0); return [q[0], q[1]]; };
    S.prism(m, [c(-a, -b), c(a, -b), c(a, b), c(-a, b)], z0, z1, top);
  };
  const way = (p, q) => { const d = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; return [(q[0] - p[0]) / d, (q[1] - p[1]) / d]; };

  /** A deck: a step for each row between two mapped aisles, and a sloped strip down each aisle. */
  function deck(lines, rise, rows) {
    for (let i = 0; i + 1 < lines.length; i++) {
      const at = (f, u) => { const [p, q] = [on(lines[i], f), on(lines[i + 1], f)]; return [mix(p[0], q[0], u), mix(p[1], q[1], u)]; };
      const half = f => { const [p, q] = [on(lines[i], f), on(lines[i + 1], f)]; return Math.min(0.3, 1.9 / Math.max(1, Math.hypot(q[0] - p[0], q[1] - p[1]))); };
      let under = rise[0];
      for (let r = 0; r < rows; r++) {
        const f = r / rows, g = (r + 1) / rows, z = height(rise, (r + 0.5) / rows);
        quad(M.riser, at(f, 0), at(f, 1), under, z);
        S.face(M.bench, [P(...at(f, 0), z), P(...at(f, 1), z), P(...at(g, 1), z), P(...at(g, 0), z)]);
        under = z;
      }
      // The aisle lies just over the rows, by half a step.
      const n = rise.length - 1, over = 0.55 * (rise[n] - rise[0]) / rows;
      for (let k = 0; k < n; k++) {
        const f = k / n, g = (k + 1) / n, a = half(f), b = half(g), z = rise[k] + over, y = rise[k + 1] + over;
        S.face(M.aisle, [P(...at(f, 0), z), P(...at(f, a), z), P(...at(g, b), y), P(...at(g, 0), y)]);
        S.face(M.aisle, [P(...at(f, 1 - a), z), P(...at(f, 1), z), P(...at(g, 1), y), P(...at(g, 1 - b), y)]);
      }
    }
  }
  /** The open end of a deck, closed by a wall from under the seats up to them. */
  function end(l, rise, down) {
    const n = rise.length - 1;
    for (let k = 0; k < n; k++) {
      const a = on(l, k / n), b = on(l, (k + 1) / n);
      S.face(M.concrete, [P(...a, down(rise[k])), P(...b, down(rise[k + 1])), P(...b, rise[k + 1] + 0.4), P(...a, rise[k] + 0.4)]);
    }
  }

  // The lower deck, on the ground, with the wall round the field.
  const lower = SIZES.lower, upper = SIZES.upper;
  deck(lower, low, ROWS.lower);
  for (const l of [lower[0], lower[lower.length - 1]]) end(l, low, () => ground);
  for (let i = 0; i + 1 < lower.length; i++) quad(M.navy, on(lower[i], 0), on(lower[i + 1], 0), ground, low[0] + (drawn ? 2.6 : 0));

  // The upper deck, a slab with a front edge and a rail at the top, and the way behind it.
  deck(upper, up, ROWS.upper);
  for (const l of [upper[0], upper[upper.length - 1]]) end(l, up, z => z - SLAB);
  for (let i = 0; i + 1 < upper.length; i++) {
    const A = upper[i], B = upper[i + 1], n = up.length - 1;
    for (let k = 0; k < n; k++)
      S.face(M.under, [P(...on(A, k / n), up[k] - SLAB), P(...on(B, k / n), up[k] - SLAB), P(...on(B, (k + 1) / n), up[k + 1] - SLAB), P(...on(A, (k + 1) / n), up[k + 1] - SLAB)]);
    quad(M.concrete, on(A, 0), on(B, 0), first - SLAB, first);
    quad(M.navy, on(A, 0), on(B, 0), first, first + 2.8);
    quad(M.concrete, on(A, 1), on(B, 1), last - SLAB, RIM);
    // The way behind the deck.
    S.face(M.concrete, [P(...on(A, 0.25), UPPER), P(...on(B, 0.25), UPPER), P(...on(B, WALK), UPPER), P(...on(A, WALK), UPPER)]);
    S.face(M.under, [P(...on(A, 0.25), UPPER - 1.6), P(...on(B, 0.25), UPPER - 1.6), P(...on(B, WALK), UPPER - 1.6), P(...on(A, WALK), UPPER - 1.6)]);
    quad(M.concrete, on(A, WALK), on(B, WALK), UPPER - 1.6, UPPER + 3.4);
    if (!drawn) { // records only: the deck comes down to the way under it, as any building's walls do
      quad(M.concrete, on(A, 1), on(B, 1), FLOOR, last - SLAB);
      quad(M.concrete, on(A, 0), on(B, 0), FLOOR, first - SLAB);
      continue;
    }
    // Under it: a low level in front with dark glass, a brick wall with openings, and piers.
    const near = -8 / 43, half = (p, q, t) => [mix(p[0], q[0], t), mix(p[1], q[1], t)], inside = [...half(on(A, 0.3), on(B, 0.3), 0.5), 565];
    quad(M.concrete, on(A, near), on(B, near), FLOOR, BOXES + 2.6);
    S.face(M.concrete, [P(...on(A, near), BOXES), P(...on(B, near), BOXES), P(...on(B, 0.15), BOXES), P(...on(A, 0.15), BOXES)]);
    quad(M.dark, on(A, 0.15), on(B, 0.15), BOXES, first - SLAB + 3);
    const wall = [on(A, 0.55), on(B, 0.55)], long = Math.hypot(wall[1][0] - wall[0][0], wall[1][1] - wall[0][1]), doors = Math.max(1, Math.round(long / 34));
    quad(M.brick, ...wall, FLOOR, UPPER - 1.6, inside);
    for (let k = 0; k < doors; k++) {
      const mid = (k + 0.5) / doors, h = 7 / long, d = 0.56;
      quad(M.dark, half(on(A, d), on(B, d), mid - h), half(on(A, d), on(B, d), mid + h), FLOOR, FLOOR + 11);
    }
    const piers = Math.max(1, Math.round(long / 22));
    for (let k = 0; k < piers; k++) {
      const t = k / piers, u = way(on(A, 1), on(B, 1));
      post(M.brick, half(on(A, WALK - 0.06), on(B, WALK - 0.06), t), u, 3.4, 3, FLOOR, UPPER - 1.6, null);
      post(M.concrete, half(on(A, 0.97), on(B, 0.97), t), u, 1.8, 2.4, UPPER, last - SLAB, null);
      const f = half(on(A, 0.12), on(B, 0.12), t), g = half(on(A, 0.97), on(B, 0.97), t);
      S.face(M.under, [P(...f, height(up, 0.12) - SLAB - 3), P(...g, height(up, 0.97) - SLAB - 4), P(...g, height(up, 0.97) - SLAB), P(...f, height(up, 0.12) - SLAB)]);
    }
  }

  // The floor between the decks, and the wall under it where the hill falls away.
  const from = Math.max(turn(...on(lower[0], 1)), turn(...on(upper[0], OUT))), to = Math.min(turn(...on(lower[lower.length - 1], 1)), turn(...on(upper[upper.length - 1], OUT)));
  const N = 132, ring = (reach, t) => { const a = (NORTH - t) * Math.PI / 180, r = reach(t); return [CX + r * Math.cos(a), CY + r * Math.sin(a)]; };
  for (let k = 0; k < N; k++) {
    const s = mix(from + 0.01, to - 0.01, k / N), t = mix(from + 0.01, to - 0.01, (k + 1) / N);
    S.face(M.aisle, [P(...ring(back, s), FLOOR), P(...ring(back, t), FLOOR), P(...ring(outer, t), FLOOR), P(...ring(outer, s), FLOOR)]);
    quad(M.brick, ring(outer, s), ring(outer, t), base, FLOOR, [CX, CY, FLOOR - 20]);
  }

  // The screen and the low building behind it.
  const B = SIZES.board, u = way(...B.ends), n = [u[1], -u[0]], mid = [(B.ends[0][0] + B.ends[1][0]) / 2, (B.ends[0][1] + B.ends[1][1]) / 2];
  const wide = Math.hypot(B.ends[1][0] - B.ends[0][0], B.ends[1][1] - B.ends[0][1]), beside = d => [mid[0] + n[0] * d, mid[1] + n[1] * d];
  S.prism(M.brick, B.house.map(([x, y]) => P(x, y, 0).slice(0, 2)), 540, B.roof, M.concrete);
  post(M.steel, beside(B.front - 11), u, wide, 7, B.roof, 606);
  post(M.navy, beside(B.front - 5), u, wide, 10, 600, B.top);
  if (drawn) {
    const face = beside(B.front + 0.2), side = s => [face[0] + u[0] * s, face[1] + u[1] * s];
    quad(M.screen, side(-wide / 2 + 2), side(wide / 2 - 2), 608, B.top - 2.5);
    quad(M.orange, side(-wide / 2 + 2), side(wide / 2 - 2), 604.6, 606);
  }

  // The four light masts: two poles each, and a rack of lamps that looks at the field.
  for (const [x, y, top, angle] of SIZES.masts) {
    const a = angle * Math.PI / 180, v = [Math.cos(a), Math.sin(a)], w = [-v[1], v[0]], look = (CX - x) * w[0] + (CY - y) * w[1] > 0 ? 1 : -1;
    for (const s of [-10, 10]) post(M.steel, [x + v[0] * s, y + v[1] * s], v, 2, 2, base, top);
    for (let r = 0; r < 7; r++) {
      const z = 686 + r * (top - 3 - 686) / 6;
      post(M.steel, [x, y], v, 22, 1, z - 0.4, z + 0.4);
      if (drawn) for (let k = 0; k < 7; k++) {
        const s = -9.6 + k * 3.2;
        post(M.lamp, [x + v[0] * s + w[0] * look * 1.6, y + v[1] * s + w[1] * look * 1.6], v, 2.1, 1.6, z - 1, z + 1.2);
      }
    }
  }
  if (!drawn) return;

  // The colonnade on the hill: two rows of posts, the beams on them and slats across.
  const C = SIZES.colonnade, top = SIZES.beams;
  C.forEach((c, i) => {
    const next = C[i + 1], across = way(c.slice(0, 2), c.slice(2)), along = [-across[1], across[0]];
    for (const j of [0, 2]) {
      post(M.white, c.slice(j, j + 2), along, 1.9, 1.9, 548, top - 2.4);
      if (next) {
        const p = c.slice(j, j + 2), q = next.slice(j, j + 2);
        post(M.white, [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], way(p, q), Math.hypot(q[0] - p[0], q[1] - p[1]) + 1, 1.3, top - 2.4, top - 1);
      }
    }
    if (next) for (let k = 0; k < 4; k++) {
      const p = c.map((v, m) => mix(v, next[m], k / 4)), d = way(p.slice(0, 2), p.slice(2));
      post(M.white, [(p[0] + p[2]) / 2, (p[1] + p[3]) / 2], d, Math.hypot(p[2] - p[0], p[3] - p[1]) + 5, 0.6, top - 1, top);
    }
  });

  // The field: 120 yards by 53, its lines and its goal posts.
  const F = fieldFrame(), z = SIZES.field, flat = (m, a0, a1, b0, b1, h) => S.face(m, [P(...F.at(a0, b0), h), P(...F.at(a1, b0), h), P(...F.at(a1, b1), h), P(...F.at(a0, b1), h)]);
  for (let k = 0; k < 12; k++) flat(k % 2 ? M.turf : M.turf2, -180 + k * 30, -150 + k * 30, -80, 80, z);
  for (let k = 0; k <= 20; k++) flat(M.line, -150 + k * 15 - 0.35, -150 + k * 15 + 0.35, -80, 80, z + 0.12);
  for (const s of [-1, 1]) {
    flat(M.line, -182, 182, s * 81 - 1, s * 81 + 1, z + 0.12);
    flat(M.line, s * 181 - 1, s * 181 + 1, -82, 82, z + 0.12);
    post(M.yellow, F.at(s * 186.5, 0), F.u, 0.8, 0.8, z - 1, z + 10);
    post(M.yellow, F.at(s * 183.4, 0), F.u, 6.8, 0.5, z + 9.4, z + 10);
    post(M.yellow, F.at(s * 180, 0), F.n, 18.8, 0.5, z + 10, z + 10.5);
    for (const e of [-9.25, 9.25]) post(M.yellow, F.at(s * 180, e), F.u, 0.4, 0.4, z + 10, z + 35);
  }
}
