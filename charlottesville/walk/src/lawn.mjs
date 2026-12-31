// The Lawn of the University of Virginia: the ten Pavilions, and the student rooms with their colonnades.
//
// Nine Pavilions are drawn from the measured drawings of the Historic American Buildings Survey (HABS VA-193, students
// of the School of Architecture, 1982 to 1990, published by the National Park Service; no known restrictions). Sizes are
// in feet, read from the scale bars of the sheet with the front and of a side, section or plan, as (a, b, up): a runs
// out of the front, b to its right as it looks out, and up is from the floor of the colonnade. Pavilion V has no
// such drawing: its width and depth are OpenStreetMap's, its heights the lidar's, and its front is drawn by eye.
// Where each stands comes from OpenStreetMap, and the height of each floor from the roof of the colonnade in the USGS
// lidar of 2015. The highest point of each roof on the drawings is within about 2 ft of that lidar.
// The rooms: outlines from OpenStreetMap, heights from the lidar, columns and doors spaced as on the drawing of Pavilion VI.
// Illustration, left out of Records: colours, railings, windows and doors, the columns of the rooms, and the front of
// Pavilion V. Additions at the back are plain boxes, as high as the lidar has them.
//
// scanned.mjs puts them in the walk. Interface: LAWN (landmarks to draw); onLawn(x, y): under a colonnade or in a room

// The Lawn's own directions: u runs up the middle towards the Rotunda, v to the east.
const AT = [-4200, -600], U = [0.379382, 0.92524], V = [0.92524, -0.379382];
export const xy = (u, v) => [AT[0] + U[0] * u + V[0] * v, AT[1] + U[1] * u + V[1] * v];
/** The frame of something whose front, at v, looks over the Lawn: west side rooms look east, and the other way round. */
const frame = (u, v, zero) => ({at: xy(u, v), front: v < 0 ? -22.2954 : 157.7046, zero});

// ---------- sizes ----------

const five = [-14.55, -7.3, 7.3, 14.55];
/**
 * One for each Pavilion. u is its middle and wall the front wall, floor is in feet over the sea, half and depth are of the
 * walls. eave: [half width, reach in front of the wall, underside, top]. roof: "gable", with its half width at the foot,
 * or "hip", with half its ridge along the front. tall: the great columns, [b...], how far out, radius, top of the capital.
 * low: the small columns of a colonnade that runs across the front. panes: windows and doors, [b, low, high, wide, door?].
 * back: plain parts behind, [b0, b1, how far back, to, height]. Heights are over the floor.
 */
const PAVILIONS = [
  {n: "I", way: 339379985, u: 197.6, wall: -76, floor: 578.4, half: 22.1, depth: 34.2, eave: [24.8, 15.6, 22.1, 27.8], roof: ["gable", 24.8], ridge: 38.5,
    tall: [[-21, -7, 7, 21], 11.9, 1.4, 22.1], fan: [29.3, 3.6], chimneys: [[-18, 0, 45.3]], tint: 0xc3bcbd,
    panes: [[-13.8, 4.9, 11.1, 3.6], [13.8, 4.9, 11.1, 3.6], [0, 2, 11.2, 4.1, 1], [-13.8, 14.6, 21.5, 3.6], [13.8, 14.6, 21.5, 3.6], [0, 13.3, 21.6, 4.2, 1]],
    back: [[-22.1, 22.1, 34.2, 61, 11.8]]},
  {n: "III", way: 339379983, u: 103.3, wall: -76.7, floor: 578.4, half: 18.7, depth: 41.7, eave: [20.4, 15.6, 22.1, 27], roof: ["gable", 13.3], ridge: 32.6,
    tall: [[-10.5, -3.5, 3.5, 10.5], 13.3, 1.15, 22.1, 13], fan: [27.6, 2.6], chimneys: [[-24, 0, 37]], tint: 0xd6d8d7,
    panes: [[14.9, 2.3, 11.5, 3.2], [7.1, 2.3, 11.5, 3.2], [0, 2, 11.5, 3.9, 1], [-7.2, 2.3, 11.5, 3.2], [-14.8, 2, 11.3, 3.2, 1],
      [14.8, 14.6, 21.6, 3], [7, 14.6, 21.6, 3], [0, 13.6, 21.6, 3.8, 1], [-7, 14.6, 21.6, 3], [-14.8, 14.6, 21.6, 3]]},
  {n: "V", way: 339377819, u: -27.3, wall: -80, floor: 578.2, half: 22, depth: 35, eave: [23.4, 13.2, 22.8, 27.8], roof: ["hip", 3], ridge: 33.8, drawn: true,
    tall: [[-20.5, -12.3, -4.1, 4.1, 12.3, 20.5], 10.7, 1.2, 22.8], chimneys: [[-18, 0, 40]], tint: 0x9ea2a8,
    panes: [...[-16.4, -8.2, 8.2, 16.4].flatMap(b => [[b, 2.3, 11.3, 3.2], [b, 14.6, 21.4, 3.1]]), [0, 2, 11.3, 4, 1], [0, 13.4, 21.4, 3.8, 1]],
    back: [[-20.2, 15.8, 35, 89, 22.4]]},
  {n: "VII", way: 339379986, u: -171.9, wall: -86, floor: 576.2, half: 17, depth: 49, eave: [18.4, 13, 21.5, 23.9], roof: ["gable", 18.4], ridge: 32.8,
    arcade: true, tall: [[-16.7, -9.95, -3.3, 3.3, 9.95, 16.7], 11.5, 0.75, 21.5, 0, 12.2], fan: [25.9, 3.2], chimneys: [[-14, 0, 38.6]], tint: 0x8d9297,
    panes: [[13.4, 2, 8.8, 3.7], [6.7, 2, 8.8, 3.7], [0, 2, 8.8, 4, 1], [-6.6, 2, 8.8, 3.7], [-13.4, 1.4, 8.8, 3, 1],
      [6.7, 14.6, 21.2, 3.8], [-6.7, 14.6, 21.2, 3.8], [0, 12.4, 19.4, 3.6, 1]],
    back: [[-61, 60.5, 49, 87, 13.8], [-26.5, 23.8, 87, 100, 12]]},
  {n: "IX", way: 339379984, u: -328.5, wall: -83, floor: 571, half: 20.2, depth: 40.8, eave: [21, 1.2, 24.1, 26.3], roof: ["hip", 3.9], ridge: 33.4,
    low: [[-19.7, -14.1, -8.5, -2.8, 2.8, 8.5, 14.1, 19.7], 10.6, 9.4, 11.9, 15.2, 21], niche: true, chimneys: [[-20, 0, 41]], tint: 0xb2948f,
    panes: [[11.7, 2, 11.5, 3.1], [-11.7, 2, 11.5, 3.1], [11.7, 14, 21.2, 3.1], [-11.7, 14, 21.2, 3.1]],
    back: [[-34, 35.6, 40.8, 49, 23]], sides: [[20.2, 33.8], [-34, -20.2]]},
  {n: "II", way: 339377823, u: 200, wall: 142.2, floor: 578.4, half: 17.2, depth: 40.5, eave: [18.8, 14.6, 21.9, 27], roof: ["gable", 18.8], ridge: 35.2,
    tall: [[-15.9, -5.3, 5.3, 15.9], 11.5, 1.2, 21.9], fan: [27.5, 3.4], chimneys: [[-20, 0, 41]], tint: 0xb4bbbf,
    panes: [[-10.6, 2.3, 11.5, 3.2], [10.6, 2.3, 11.5, 3.2], [0, 2, 11.5, 3.9, 1], [-10.6, 14.4, 20.9, 3.2], [10.6, 14.4, 20.9, 3.2], [0, 13.4, 20.9, 3.6, 1]],
    back: [[-17.2, 17.2, 40.5, 58, 14.6]]},
  {n: "IV", way: 339377824, u: 100.6, wall: 141.1, floor: 578.4, half: 18.2, depth: 40.6, eave: [20.8, 16.1, 22.3, 27.5], roof: ["gable", 20.8], ridge: 36.5,
    tall: [[-16.8, -5.6, 5.6, 16.8], 12.2, 1.45, 22.3], fan: [28.9, 3.7], chimneys: [[-23, 0, 43]], tint: 0xaab0b6,
    panes: [[11.1, 2, 12, 4, 1], [0, 2.3, 11.4, 3.1], [-11.4, 2.3, 11.4, 3.1], [11.2, 14.6, 21.3, 3.1], [0, 13.5, 21.3, 3.8, 1], [-11.4, 14.6, 21.3, 3.1]]},
  {n: "VI", way: 339377826, u: -30, wall: 138.6, floor: 578.4, half: 19, depth: 50.5, eave: [21.5, 2.4, 22.7, 27.6], roof: ["gable", 21.5], ridge: 37.8,
    low: [[-18.5, -11.1, -3.7, 3.7, 11.1, 18.5], 12.1, 9.5, 11.6, 16.7, 19.6], fan: [28.8, 4], chimneys: [[-16, 0, 44.7]], tint: 0xb9bfc4,
    panes: [...five.flatMap(b => [[b, 5.5, 11, 3.1], [b, 14.6, 21.9, 3.1]]), [0, 2, 11, 4, 1], [0, 13.4, 21.9, 3.8, 1]]},
  {n: "VIII", way: 341692884, u: -173.1, wall: 134, floor: 576.5, half: 18.8, depth: 53.2, eave: [20.3, 1.5, 21.1, 24.8], roof: ["hip", 0], ridge: 31.5,
    low: [[-18.6, -11.2, -3.9, 3.9, 11.2, 18.6], 10.2, 9.3, 11.7, 15.9, 19.8], recess: [9.9, 8, 3.65, 1, 19.7], chimneys: [[-24, 0, 39]], tint: 0x9a7f7b,
    panes: [[14.3, 4.5, 10.8, 3.2], [-14.3, 4.5, 10.8, 3.2], [14.3, 13.2, 19, 3.2], [-14.3, 13.2, 19, 3.2]],
    inner: [[-6.9, 4.5, 10.8, 3.2], [6.9, 4.5, 10.8, 3.2], [0, 2, 10.9, 4, 1], [-6.9, 13.2, 19, 3.2], [6.9, 13.2, 19, 3.2], [0, 12.4, 19, 3.8, 1]],
    back: [[-18.8, 18.8, 53.2, 69, 21], [-18.8, 18.8, 69, 81, 8]]},
  {n: "X", way: 339377827, u: -331, wall: 129.8, floor: 571, half: 21.7, depth: 30.5, eave: [25.1, 16, 22.8, 28.75], roof: ["gable", 17.4], ridge: 37.2,
    tall: [[-13.1, -5.6, 5.6, 13.1], 13.8, 1.45, 22.8, 15.8], fan: [28.9, 3.3], chimneys: [[-14, 0, 44]], tint: 0xb8bfc2,
    panes: [...[-16.8, -8.6, 8.6, 16.8].flatMap(b => [[b, 4.2, 10.5, 3.2], [b, 14.6, 22.2, 3.2]]), [0, 2, 10.5, 3.9, 1], [0, 13.2, 22.2, 4, 1]],
    back: [[-23.5, 24.2, 30.5, 45, 26.4], [-12, 11.3, 45, 65, 25.5]], sides: [[21.7, 37], [-36, -21.7]]},
];

/** The rows of rooms: the ends along the Lawn, the edge of the colonnade's roof, the wall with the doors, the back wall, the floor. */
const ROWS = [
  [339379991, 123, 175.5, -65.2, -77.7, -95.4, 578.4], [339379993, -4.5, 84.6, -68.4, -78.9, -96, 578.4],
  [339379992, -154.9, -49.3, -71.8, -81.5, -98, 574.8], [339379990, -294, -188.9, -73.8, -79.8, -99.5, 576.6],
  [339377833, 118.9, 182.8, 129.5, 139.7, 157.3, 578.4], [339377834, -11, 82.4, 127.7, 137.9, 156.3, 578.4],
  [339377828, -154.3, -49, 126.8, 137.1, 154.9, 575], [339377830, -309.3, -191.9, 125.7, 135, 152.4, 575],
].map(([way, u0, u1, edge, wall, back, floor]) => ({way, u0, u1, floor, wall, out: Math.max(8.5, Math.abs(wall) - Math.abs(edge)), deep: Math.abs(back) - Math.abs(wall)}));

// The colonnade: its flat roof, the top of its columns and of its railing, and from one column to the next. RIDGE is
// the top of the roof over the rooms.
const DECK = 11.6, CAP = 9.5, RAIL = 15, BAY = 7.2, RIDGE = 15.6;

// ---------- drawing ----------

/** One material for all that is painted, coloured by corner, so that a Pavilion is three meshes. */
const plain = {};
export function materials(THREE, mats, paints, roof) {
  const p = plain[mats ? "drawn" : "plain"] ||= paints(THREE, mats, {all: [0xffffff, 0xffffff]}, {vertexColors: true}).all;
  const tint = hex => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
  const flat = (hex, grey) => ({mat: p, tint: tint(mats ? hex : grey)});
  return {
    brick: mats ? {mat: mats.plain("brick"), tint: tint(0xf0dccf)} : flat(0, 0x9b9da3),
    roof: mats ? {mat: mats.roof, tint: tint(roof)} : flat(0, 0x7c7f87),
    trim: flat(0xf0ede4, 0xb9bbc0), rail: flat(0xf3f0e8, 0xaeb0b6), floor: flat(0x9c5f4b, 0xa2a4aa), stone: flat(0xbab2a4, 0xa2a4aa),
    glass: flat(0x46535f, 0x777a80), shutter: flat(0x2f4a3b, 0x777a80), door: flat(0xe6e1d4, 0x777a80), dark: flat(0x6b665e, 0x777a80),
  };
}

const arc = (r, up, from = 0, to = Math.PI, n = 12) => Array.from({length: n + 1}, (_, k) => {
  const t = from + (to - from) * k / n;
  return [r * Math.cos(t), up + r * Math.sin(t)];
});

/** Parts that both kinds of building share. */
export function kit(S, M, base, mats) {
  const {face, prism, box} = S;
  const K = {
    /** A slab that shows its underside. */
    slab(m, a0, a1, b0, b1, lo, hi, top = m) {
      box(m, a0, a1, b0, b1, lo, hi, top);
      face(m, [[a0, b0, lo], [a1, b0, lo], [a1, b1, lo], [a0, b1, lo]], [(a0 + a1) / 2, (b0 + b1) / 2, hi]);
    },
    column(a, b, r, lo, hi, foot = true) {
      const n = r > 1 ? 14 : 10, ring = (k, z) => Array.from({length: n}, (_, i) => [a + k * r * Math.cos(2 * Math.PI * i / n), b + k * r * Math.sin(2 * Math.PI * i / n), z]);
      const levels = [ring(1, lo), ring(0.99, lo + (hi - lo) / 3), ring(0.84, hi - r)], h = 1.25 * r;
      levels.slice(1).forEach((top, i) => top.forEach((p, k) => face(M.trim, [levels[i][k], levels[i][(k + 1) % n], top[(k + 1) % n], p], [a, b, lo + 1])));
      if (foot) { K.slab(M.trim, a - h, a + h, b - h, b + h, lo, lo + 0.4 * r); prism(M.trim, ring(1.18, 0).map(p => p.slice(0, 2)), lo + 0.4 * r, lo + 0.75 * r); }
      prism(M.trim, ring(1.05, 0).map(p => p.slice(0, 2)), hi - r, hi - 0.45 * r);
      K.slab(M.trim, a - h, a + h, b - h, b + h, hi - 0.45 * r, hi);
    },
    /** A flat shape on a wall that looks towards a+, or for `side` 1 and -1 towards b+ and b-: corners as [along, up]. */
    on(m, plane, at, corners, out, side = 0) {
      const lie = (u, z, k) => (side ? [at + u, plane + side * k, z] : [plane + k, at + u, z]);
      face(m, corners.map(([u, z]) => lie(u, z, out)), lie(0, corners[0][1], out - 1));
    },
    pane(plane, b, lo, hi, w, door, {shut = true, side = 0, round = false} = {}) {
      const rect = (h, z0, z1) => [[-h, z0], [h, z0], [h, z1], [-h, z1]], on = (m, c, out) => K.on(m, plane, b, c, out, side);
      const top = round ? hi - w / 2 : hi, shape = (h, z0) => (round ? [[-h, z0], [h, z0], ...arc(h, top)] : rect(h, z0, hi + h - w / 2));
      on(M.trim, shape(w / 2 + 0.4, lo - 0.35), 0.07);
      if (door) {
        // Two leaves with panels, over a sill.
        on(M.door, rect(w / 2, lo, hi), 0.13);
        on(M.dark, rect(0.05, lo, hi), 0.17);
        for (const u of [-w / 4, w / 4]) for (const [p, q] of [[0.06, 0.32], [0.38, 0.62], [0.68, 0.94]]) {
          const z0 = lo + (hi - lo) * p, z1 = lo + (hi - lo) * q, h = w * 0.15;
          on(M.stone, [[u - h, z0], [u + h, z0], [u + h, z1], [u - h, z1]], 0.16);
        }
      } else {
        on(M.glass, shape(w / 2, lo), 0.13);
        for (const u of [-w / 6, w / 6]) on(M.trim, [[u - 0.06, lo], [u + 0.06, lo], [u + 0.06, hi - (round ? 0.25 : 0)], [u - 0.06, hi - (round ? 0.25 : 0)]], 0.17);
        const rows = Math.max(2, Math.round((hi - lo) / 1.6));
        for (let k = 1; k < rows; k++) { const z = lo + (hi - lo) * k / rows; on(M.trim, rect(w / 2, z - 0.06, z + 0.06), 0.17); }
      }
      if (shut) for (const s of [-1, 1]) { const u = s * (w / 2 + 1.25); on(M.shutter, [[u - 0.8, lo], [u + 0.8, lo], [u + 0.8, top], [u - 0.8, top]], 0.12); }
    },
    /** The slanting cornice of a gable whose front stands at `a`, over -f to f, from z up to the ridge. */
    pediment(a, f, z, ridge) {
      for (const s of [-1, 1]) for (const [d, w] of [[0.55, 0.55], [1.1, 0.3]]) {
        const drop = d + 0.15;
        face(M.trim, [[a + w, s * f, z], [a + w, 0, ridge], [a + w, 0, ridge - drop], [a + w, s * (f - 2 * drop), z]], [a - 1, 0, z]);
        face(M.trim, [[a, s * (f - 2 * drop), z], [a + w, s * (f - 2 * drop), z], [a + w, 0, ridge - drop], [a, 0, ridge - drop]]);
        face(M.roof, [[a, s * f, z + 0.02], [a + w, s * f, z + 0.02], [a + w, 0, ridge + 0.02], [a, 0, ridge + 0.02]], [a, 0, 0]);
      }
    },
    fan(plane, up, r) {
      K.on(M.trim, plane, 0, arc(r + 0.5, up - 0.25), 0.05);
      K.on(M.glass, plane, 0, arc(r, up), 0.1);
      for (let k = 1; k < 6; k++) {
        const c = Math.cos(k * Math.PI / 6), s = Math.sin(k * Math.PI / 6);
        K.on(M.trim, plane, 0, [[-0.06 * s, up + 0.06 * c], [0.06 * s, up - 0.06 * c], [r * c + 0.06 * s, up + r * s - 0.06 * c], [r * c - 0.06 * s, up + r * s + 0.06 * c]], 0.14);
      }
    },
    /** A railing at `a` from b0 to b1, or along a for `side`: rails, posts, and crossed bars between them. */
    railing(b0, b1, a, lo, hi, step = BAY) {
      if (!mats) return;
      const n = Math.max(1, Math.round((b1 - b0) / step)), at = k => b0 + (b1 - b0) * k / n;
      const strip = (p, q, z0, z1, t) => face(M.rail, [[a, p, z0], [a, q, z1], [a, q, z1 + t], [a, p, z0 + t]]);
      for (let k = 0; k <= n; k++) box(M.rail, a - 0.2, a + 0.2, at(k) - 0.2, at(k) + 0.2, lo, hi);
      box(M.rail, a - 0.15, a + 0.15, b0, b1, hi - 0.25, hi);
      box(M.rail, a - 0.1, a + 0.1, b0, b1, lo + 0.3, lo + 0.5);
      for (let k = 0; k < n; k++) for (let j = 0; j < 3; j++) {
        strip(at(k + j / 3), at(k + (j + 1) / 3), lo + 0.5, hi - 0.4, 0.16);
        strip(at(k + j / 3), at(k + (j + 1) / 3), hi - 0.4, lo + 0.5, 0.16);
      }
    },
  };
  return K;
}

function pavilion(THREE, S, P, base, mats, paints) {
  const M = materials(THREE, mats, paints, P.tint), K = kit(S, M, base, mats), {face, prism, box, gable} = S;
  const {half: H, depth: D, eave: [eh, ef, lo, hi], roof: [kind, foot], ridge, tall, low} = P;

  // ---------- walls ----------
  if (P.recess) {
    // The middle of the front stands back behind two free columns.
    const [w, d] = P.recess;
    prism(M.brick, [[-d, -w], [0, -w], [0, -H], [-d, -H]], base, lo, null);
    prism(M.brick, [[0, w], [-d, w], [-d, H], [0, H]], base, lo, null);
    box(M.brick, -D, -d, -H, H, base, lo, null);
    box(M.floor, -d, 0, -w, w, base, 0);
  } else if (P.niche) {
    // A half round niche under a half dome, 5.9 ft in radius, over the door.
    const r = 5.9, up = 13, n = 14, t = k => Math.PI * k / n, q = (k, j) => [-r * Math.sin(t(k)) * Math.cos(j * Math.PI / 12), r * Math.cos(t(k)) * 1, up + r * Math.sin(j * Math.PI / 12)];
    box(M.brick, -D, -0.02, -H, -r, base, lo, null);
    box(M.brick, -D, -0.02, r, H, base, lo, null);
    box(M.brick, -D, -r - 0.5, -r, r, base, lo, null);
    for (let k = 0; k < n; k++) {
      const [p, s] = [q(k, 0), q(k + 1, 0)];
      face(M.trim, [[p[0], p[1], base], [s[0], s[1], base], s, p]);
      // The half dome: rings about the middle of the wall.
      for (let j = 0; j < 6; j++) {
        const at = (kk, jj) => { const e = jj * Math.PI / 12; return [-r * Math.sin(t(kk)) * Math.cos(e), r * Math.cos(t(kk)) * Math.cos(e), up + r * Math.sin(e)]; };
        face(M.trim, [at(k, j), at(k + 1, j), at(k + 1, j + 1), at(k, j + 1)]);
      }
      const [y0, y1] = [r * Math.cos(t(k)), r * Math.cos(t(k + 1))], z = y => up + Math.sqrt(Math.max(0, r * r - y * y));
      face(M.brick, [[-0.02, y0, z(y0)], [-0.02, y1, z(y1)], [-0.02, y1, lo], [-0.02, y0, lo]], [-1, 0, lo]);
    }
    box(M.stone, -r, 1.2, -r - 0.9, r + 0.9, base, 2);
    if (mats) {
      const ring = [...arc(r + 1, up), ...arc(r, up).reverse()];
      for (let k = 0; k < 12; k++) K.on(M.trim, 0, 0, [ring[k], ring[k + 1], ring[24 - k], ring[25 - k]], 0.1);
      K.pane(-r + 0.1, 0, 2, 11, 4, 1, {shut: false});
      for (const b of [-4.4, 4.4]) K.column(-0.9, b, 0.62, 2, 12.2);
      K.slab(M.trim, -1.6, -0.1, -r, r, 12.2, 13);
    }
  } else box(M.brick, -D, 0, -H, H, base, lo, null);
  for (const [b0, b1, a0, a1, top] of P.back || []) {
    box(M.brick, -a1, -a0, b0, b1, base, top - 0.8, null);
    K.slab(M.trim, -a1 - 0.8, -a0, b0 - 0.8, b1 + 0.8, top - 0.8, top, M.roof);
  }

  // ---------- frieze, cornice and roof ----------
  // `porch` is half the width of a portico narrower than the house, which then has a cornice of its own.
  const porch = tall?.[4] || 0, over = tall ? tall[1] + tall[2] : 0, mid = lo + (hi - lo) * 0.72;
  const band = (w, a0, a1) => {
    K.slab(M.trim, a0, a1, -w, w, lo, mid);
    K.slab(M.trim, a0 - 0.9, a1 + 0.9, -w - 0.9, w + 0.9, mid, mid + (hi - mid) * 0.5);
    K.slab(M.trim, a0 - (eh - H), a1 + (eh - H), -w - (eh - H), w + (eh - H), mid + (hi - mid) * 0.5, hi);
  };
  if (porch) { band(H, -D, 0); band(Math.max(...tall[0]) + tall[2], -1, over); } else band(H, -D, over);
  const back = -D - (eh - H), front = porch ? eh - H : ef;
  if (kind === "gable") {
    const f = Math.min(foot, eh);
    if (f < eh) for (const s of [-1, 1]) {
      const b = s * eh, c = s * f, z = hi + 0.6;
      face(M.roof, [[back, b, hi], [front, b, hi], [front, c, z], [back, c, z]], [0, 0, 0]);
    }
    const z = f < eh ? hi + 0.6 : hi;
    gable("a", M.roof, M.trim, back, ef, -f, f, z, ridge);
    // The slanting cornice over the front, and what is drawn in the triangle under it.
    K.pediment(ef, f, z, ridge);
    if (mats && P.fan) K.fan(ef, ...P.fan);
  } else {
    const deep = (back + ef) / 2, run = Math.min((ef - back) / 2, eh - foot), a0 = back + run, a1 = ef - run;
    const C = [[back, -eh, hi], [ef, -eh, hi], [ef, eh, hi], [back, eh, hi]], T = [[a0, -foot, ridge], [a1, -foot, ridge], [a1, foot, ridge], [a0, foot, ridge]];
    for (let k = 0; k < 4; k++) face(M.roof, [C[k], C[(k + 1) % 4], T[(k + 1) % 4], T[k]], [deep, 0, 0]);
    face(M.roof, T, [deep, 0, 0]);
  }
  for (const [a, b, top] of P.chimneys) {
    box(M.brick, a - 1.4, a + 1.4, b - 2.3, b + 2.3, hi, top - 1.2, null);
    K.slab(M.brick, a - 1.7, a + 1.7, b - 2.6, b + 2.6, top - 1.2, top, M.stone);
  }

  // ---------- the front ----------
  const reach = tall ? tall[1] + tall[2] * 1.3 : low[1] + 1.2, side = tall ? H : low[5];
  box(M.floor, 0, reach, -side, side, base, 0);
  if (P.arcade) {
    // Five arches carry the upper porch.
    const a = tall[1], r = 2.6, spring = 6.1, bs = tall[0], w = 0.8;
    for (const b of bs) box(M.trim, a - w, a + w, b - 0.85, b + 0.85, 0, spring);
    for (let i = 0; i + 1 < bs.length; i++) {
      const c = (bs[i] + bs[i + 1]) / 2, curve = arc(r, spring, 0, Math.PI, 10);
      curve.slice(1).forEach((q, k) => {
        const p = curve[k];
        for (const [x, back] of [[a + w, a], [a - w, a]]) face(M.trim, [[x, c + p[0], p[1]], [x, c + q[0], q[1]], [x, c + q[0], 10], [x, c + p[0], 10]], [back, c, 9]);
        face(M.trim, [[a - w, c + p[0], p[1]], [a + w, c + p[0], p[1]], [a + w, c + q[0], q[1]], [a - w, c + q[0], q[1]]]);
      });
      for (const s of [-1, 1]) { const x = c + s * r, y = s < 0 ? bs[i] : bs[i + 1]; for (const e of [a + w, a - w]) face(M.trim, [[e, x, spring], [e, y, spring], [e, y, 10], [e, x, 10]], [a, x, 9]); }
    }
    K.slab(M.trim, 0, a + 1.1, -H - 0.6, H + 0.6, 10, tall[5]);
    for (let i = 0; i + 1 < bs.length; i++) K.railing(bs[i] + 0.6, bs[i + 1] - 0.6, a, tall[5], RAIL + 0.2);
  } else if (tall) {
    // A balcony hangs behind the great columns, level with the walk on the colonnade.
    const a = Math.min(tall[1] - tall[2] - 0.4, 10);
    K.slab(M.trim, 0, a, -H, H, 12, 13.2);
    K.railing(-H, H, a - 0.25, 13.2, 16.1, H * 2 / 5);
  } else {
    const [bs, a, cap, deck, rail, w] = low;
    for (const b of bs) K.column(a, b, 0.72, 0, cap);
    K.slab(M.trim, 0, a + 0.8, -w + 0.5, w - 0.5, cap, deck - 0.6);
    K.slab(M.trim, 0, a + 1.4, -w, w, deck - 0.6, deck);
    if (rail > 15.5) box(M.trim, a - 0.5, a + 0.4, -w + 0.7, w - 0.7, deck, rail - 3.2);
    K.railing(-w + 0.7, w - 0.7, a, Math.max(deck, rail - 3.4), rail, (bs[1] - bs[0]));
  }
  if (tall && (mats || !P.drawn)) for (const b of tall[0]) K.column(tall[1], b, tall[2], tall[5] || 0, tall[3]);
  if (P.recess) for (const b of [-1, 1]) K.column(-1.6, b * P.recess[2], P.recess[3], 0, P.recess[4]);
  // The small end rooms of Pavilions IX and X, under the same colonnade.
  for (const [b0, b1] of P.sides || []) {
    room({S, K, M, base, mats}, b0, b1, 10.4, 18);
  }

  if (!mats) return;
  for (const [b, z0, z1, w, door] of P.panes) K.pane(0, b, z0, z1, w, door, {shut: !door, round: P.n === "VIII" && z0 < 11});
  for (const [b, z0, z1, w, door] of P.inner || []) K.pane(-P.recess[1], b, z0, z1, w, door, {shut: false, round: !door && z0 < 11});
  for (const [b, z0, , w, door] of [...P.panes, ...(P.inner || [])]) if (door && z0 < 5) {
    const a = P.inner ? -P.recess[1] : 0;
    for (let k = 0; k < 3; k++) box(M.stone, a, a + 1.2 * (3 - k), b - w / 2 - 1, b + w / 2 + 1, 0, z0 * (k + 1) / 3 - 0.02);
  }
  // Windows on the two sides: a drawing's usual spacing, clear of the rooms that join there.
  for (const s of [-1, 1]) for (let a = -D + 6; a < -7; a += 8.4) {
    K.pane(s * H, a, 14.6, 21.2, 3.1, 0, {side: s});
    if (a < -22) K.pane(s * H, a, 4, 10.6, 3.1, 0, {side: s});
  }
}

/** A stretch of rooms: brick, a low roof, the flat roof of the colonnade with its walk and railing, columns and doors. */
function room({S, K, M, base, mats}, b0, b1, out, deep) {
  const {box, gable} = S, n = Math.max(1, Math.round((b1 - b0) / BAY)), step = (b1 - b0) / n;
  box(M.brick, -deep, 0, b0, b1, base, DECK, null);
  gable("b", M.roof, M.brick, b0, b1, -deep - 0.8, 0.6, DECK, RIDGE);
  box(M.floor, 0, out - 0.3, b0, b1, base, 0);
  K.slab(M.trim, 0, out - 0.6, b0, b1, CAP, DECK - 0.6);
  K.slab(M.trim, 0, out, b0, b1, DECK - 0.6, DECK);
  K.railing(b0, b1, out - 1.3, DECK, RAIL, BAY);
  if (mats) for (let k = 0; k <= n; k++) if (n > 2 || k % n === 0) K.column(out - 1.45, Math.min(b1 - 0.9, Math.max(b0 + 0.9, b0 + k * step)), 0.72, 0, CAP);
  if (!mats) return;
  for (let k = 0; k < n; k += 2) {
    const b = b0 + (k + 0.5) * step;
    K.pane(0, b, 0.6, 7.6, 3.2, 1, {shut: false});
    // One shutter door on each side, folded back.
    for (const s of [-1, 1]) K.on(M.shutter, 0, b + s * 2.9, [[-0.75, 0.6], [0.75, 0.6], [0.75, 7.6], [-0.75, 7.6]], 0.12);
  }
  // A chimney for each pair of rooms.
  for (let k = 2; k < n; k += 4) { const b = b0 + k * step; box(M.brick, -deep / 2 - 1, -deep / 2 + 1, b - 1.4, b + 1.4, 13, 20); }
}

function row(THREE, S, R, base, mats, paints) {
  const M = materials(THREE, mats, paints, 0x8d949c), K = kit(S, M, base, mats);
  room({S, K, M, base, mats}, -R.long / 2, R.long / 2, R.out, R.deep);
}

// ---------- in the walk ----------

const HABS = "Historic American Buildings Survey, National Park Service, measured drawings by students of the School of Architecture, 1982 to 1990 (HABS VA-193, no known restrictions)";
export const LAWN = [
  ...PAVILIONS.map(P => ({
    ...P, struct: `OpenStreetMap way/${P.way}`, name: `Pavilion ${P.n}`, replaces: true, unit: 1, draw: pavilion, top: P.ridge,
    frame: frame(P.u, P.wall, P.floor), stand: [24, 0], foot: 0, reach: 80, byHand: P.drawn && ["details, colours"],
    text: P.drawn ? "Heights: USGS lidar of 2015 (public domain). Outline: OpenStreetMap. No measured drawing of this Pavilion was found, so its front is drawn by hand."
      : `Shape: ${HABS}. Placed on the walk with OpenStreetMap and the USGS lidar of 2015.`,
    about: "One of the ten Pavilions that Thomas Jefferson planned for the Lawn, with rooms for teaching below and a professor's home above. About 4,000 enslaved people worked at the University between 1817 and 1865, as its Memorial to Enslaved Laborers estimates. They helped to build these houses, and served in them.",
    note: P.drawn ? "From the Lawn to the top of the roof, from the lidar." : "From the Lawn to the top of the roof, without chimneys, from the measured drawings.",
    illustration: `Colours, railings, windows on the sides, and the plain parts at the back.${P.drawn ? " Also the whole front: its columns, windows and doors." : ""}`,
  })),
  ...ROWS.map(R => ({
    ...R, long: R.u1 - R.u0, struct: `OpenStreetMap way/${R.way}`, name: "Student rooms on the Lawn", replaces: true, unit: 1, draw: row, top: RIDGE,
    frame: frame((R.u0 + R.u1) / 2, R.wall, R.floor), stand: [24, 0], foot: 0, reach: 70,
    text: `Outline: OpenStreetMap. Heights: USGS lidar of 2015 (public domain). Columns and doors: spaced as on the drawing of Pavilion VI, ${HABS}.`,
    note: "From the Lawn to the ridge of the roof over the rooms.",
    illustration: "Colours, railings and chimneys, and the exact place of each column and door.",
  })),
];

/** Under a colonnade, in a room or in a Pavilion, where no bush grows. */
export function onLawn(x, y) {
  const dx = x - AT[0], dy = y - AT[1], u = dx * U[0] + dy * U[1], v = dx * V[0] + dy * V[1];
  return u > -370 && u < 224 && (v > 111 && v < 158 || v < -58 && v > -101);
}
