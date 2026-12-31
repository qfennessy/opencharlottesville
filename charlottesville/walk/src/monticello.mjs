// Monticello, drawn from the measured drawings of the Historic American Buildings Survey (HABS VA-241, National Park
// Service, 1989 to 1992, Library of Congress; no known restrictions).
//
// Sizes are in feet, read from the dimensions and the scale bars of sheets 3, 7, 9, 12, 14, 15, 16, 19 and 20, as
// (a, b, up): a runs out of the East Front, b to its right, seen from above, which is towards the south wing, and up
// is from the first floor. The house is taken as the same on both sides of its middle, as it was meant to be: the
// drawings differ from that by a few inches. Where it stands comes from the USGS lidar of 2024.
// Illustration: colours, and the lattice of the railings, which is simpler than the real one. In Records, only the
// masses are drawn, without windows, doors and railings.
// Left out: skylights, cisterns, the inside of the two arcades, and the garden.
//
// scanned.mjs puts it in the walk. Interface: MONTICELLO (its frame and sizes); monticello(THREE, S, M, base, mats, paints)

const HOUSE = {
  half: [[24.2, 12], [24.2, 41], [19.1, 46], [-19.1, 46], [-24.25, 41], [-24.25, 12]], // the walls to one side of the hall
  hall: 18.5, // the wall behind the east portico
  jog: [-26.25, 33.8], // the west wall by the parlour stands 2 ft farther out, to this far from the middle
  parlour: [[-26, 14.3], [-34.1, 14.3], [-42.4, 5.9], [-42.4, -5.9], [-34.1, -14.3], [-26, -14.3]],
  arcade: [11.9, 54.9], // the piazza on the north side and the conservatory on the south
  eaves: [[26.3, 42], [19.9, 48.2], [-20, 48.2], [-26.5, 42]],
  deck: {a: [-10.9, 8.4], b: 29.4, up: 28.2}, // the flat top of the roof, with its railing
  gables: {east: 36.9, west: -52.9, wide: 16.1, ridge: 26.4, side: 56.6, sideWide: 13.6, sideRidge: 25.8},
  frieze: 15.3, cornice: 17.8, eave: 18.9,
  drum: {a: -26.7, top: 30.2, // half sizes along a and b, and half the length of the side that faces a and b
    tiers: [[16.7, 15.3, 7, 8, 30.2, 31.3], [15.6, 14.2, 6.3, 7.4, 31.3, 32.6], [14.7, 13.2, 5.9, 7, 32.6, 33.9], [13.55, 12, 5.3, 6.4, 33.9, 35.2]],
    dome: [[1, 35.2], [0.9, 36.4], [0.72, 37.8], [0.46, 39.2], [0.2, 40.2]], half: [11.75, 10.55, 4.35, 5.6], tip: 40.7},
};

/** What stands in the walk, and where. `at` is the middle of the house. */
export const MONTICELLO = {
  struct: "VGIN 1899046", name: "Monticello", replaces: true, unit: 1,
  covers: ["VGIN 1899047", "VGIN 1899049", "VGIN 1899043", "VGIN 1899044"], // the two wings and their pavilions
  stand: [48, 0], foot: -3.4, reach: 150,
  frame: {at: [10653.3, -9566.7], front: 23.9, zero: 870},
  top: HOUSE.drum.tip,
  house: HOUSE,
};

export function monticello(THREE, S, L, base, mats, paints) {
  const M = paints(THREE, mats, {brick: [0xf3dfd2, 0x9b9da3, "brick"], trim: [0xefece3, 0xb9bbc0], tin: [0xc9ccd0, 0x7c7f87, "roof"], dome: [0xe9e7e0, 0xaeb0b6],
    stone: [0xa79d8e, 0x9b9da3], floor: [0xb7aea0, 0xaeb0b6], shingle: [0x8b8378, 0x7c7f87, "roof"], glass: [0x3d4a55, 0x777a80], dark: [0x2b2a2a, 0x777a80], door: [0x7a4a2c, 0x777a80], rail: [0xefece3, 0xaeb0b6]},
    {shadowSide: THREE.BackSide}); // the faces look outward, so none throws a shadow on itself
  const {face, prism, box, gable, spire} = S, H = HOUSE, ground = -3.05;
  const other = ps => ps.map(([a, b]) => [a, -b]).reverse();
  /** A convex slab that shows its underside too, as a cornice does. */
  const slab = (m, foot, lo, hi, top = m) => { prism(m, foot, lo, hi, top); face(m, foot.map(p => [...p, lo]), [foot[0][0], foot[0][1], hi]); };
  const plank = (m, a0, a1, b0, b1, lo, hi, top) => slab(m, [[a0, b0], [a1, b0], [a1, b1], [a0, b1]], lo, hi, top);
  /** Both sides of the house. */
  const both = f => { f(1); f(-1); };
  const across = (m, a0, a1, b0, b1, lo, hi, top) => both(s => box(m, a0, a1, Math.min(s * b0, s * b1), Math.max(s * b0, s * b1), lo, hi, top));

  // ---------- the house ----------
  const [out, side] = H.arcade, {east, west, wide, ridge, side: far, sideWide, sideRidge} = H.gables;
  for (const foot of [H.half, other(H.half)]) prism(M.brick, foot, base, H.frieze, null);
  box(M.brick, -26, H.hall, -12, 12, base, H.frieze, null);
  box(M.brick, H.jog[0], -24, -H.jog[1], H.jog[1], base, H.frieze, null);
  prism(M.brick, H.parlour, base, H.frieze, null);
  across(M.brick, -out, out, 45.5, side, base, H.frieze, null);

  // The frieze and the cornice go all round, also over the columns.
  const E = H.eaves, ring = [...E, ...other(E)];
  const band = (lo, hi, inset) => {
    const shrink = ([a, b]) => [a - Math.sign(a) * inset, b - Math.sign(b) * inset];
    slab(M.trim, ring.map(shrink), lo, hi);
    plank(M.trim, -28.3 + inset, 0, -35.8 + inset, 35.8 - inset, lo, hi);
    both(s => plank(M.trim, -sideWide + inset, sideWide - inset, ...[s * 40, s * (far - inset)].sort((p, q) => p - q), lo, hi));
    plank(M.trim, 20, east - inset, -wide + inset, wide - inset, lo, hi);
    plank(M.trim, west + inset, -24, -wide + inset, wide - inset, lo, hi);
  };
  band(H.frieze, H.cornice, 1.8);
  band(H.cornice, H.eave, 0);

  // The roof: from the eaves up to the flat deck, with a gable over each portico and arcade.
  const D = H.deck, z = H.eave;
  both(s => {
    const T = D.a.map(a => [a, s * D.b, D.up]), P = E.map(([a, b]) => [a, s * b, z]);
    face(M.tin, [P[0], P[1], T[1]], [0, 0, 10]);
    face(M.tin, [P[1], P[2], T[0], T[1]], [0, 0, 10]);
    face(M.tin, [P[2], P[3], T[0]], [0, 0, 10]);
    face(M.tin, [P[3], [E[3][0], s * 35.8, z], T[0]], [0, 0, 10]);
    face(M.tin, [[E[3][0], s * 35.8, z], [-28.3, s * 35.8, z], T[0]], [0, 0, 10]);
    gable("b", M.tin, M.trim, s * 34, s * far, -sideWide, sideWide, z, sideRidge);
  });
  face(M.tin, [[E[0][0], -42, z], [E[0][0], 42, z], [D.a[1], D.b, D.up], [D.a[1], -D.b, D.up]], [0, 0, 10]);
  face(M.tin, [[-28.3, -35.8, z], [-28.3, 35.8, z], [D.a[0], D.b, D.up], [D.a[0], -D.b, D.up]], [0, 0, 10]);
  face(M.tin, [[D.a[0], -D.b, D.up], [D.a[1], -D.b, D.up], [D.a[1], D.b, D.up], [D.a[0], D.b, D.up]], [0, 0, 10]);
  gable("a", M.tin, M.trim, 9, east, -wide, wide, z, ridge);
  gable("a", M.tin, M.trim, west, -20, -wide, wide, z, ridge);

  // The dome room: eight sides, longer from front to back, three steps and the dome.
  const eight = (ha, hb, ca, cb) => [[ha, -ca], [ha, ca], [cb, hb], [-cb, hb], [-ha, ca], [-ha, -ca], [-cb, -hb], [cb, -hb]].map(([a, b]) => [H.drum.a + a, b]);
  prism(M.trim, eight(15.6, 14.2, 6.3, 7.4), 18, H.drum.top, null);
  H.drum.tiers.forEach(([ha, hb, ca, cb, lo, hi], i) => slab(i ? M.dome : M.trim, eight(ha, hb, ca, cb), lo, hi));
  const curve = H.drum.dome.map(([k, up]) => eight(...H.drum.half.map(v => v * k)).map(p => [...p, up]));
  curve.slice(1).forEach((hi, i) => hi.forEach((p, k) => face(M.dome, [curve[i][k], curve[i][(k + 1) % 8], hi[(k + 1) % 8], p], [H.drum.a, 0, 30])));
  prism(M.trim, eight(...H.drum.half.map(v => v * 0.2)), 40.2, H.drum.tip, M.glass);

  // Chimneys, and the weathervane over the east portico.
  for (const [a, b, da, db, lo, hi] of [[15.4, 28, 2.9, 1.8, 20, 35.5], [15.4, -28, 2.9, 1.8, 20, 35.5], [-3.4, 14.3, 1.7, 1.7, 28, 40], [-3.4, -14.3, 1.7, 1.7, 28, 40], [-4, 31.4, 1.5, 0.95, 20, 33.9]]) {
    box(M.brick, a - da, a + da, b - db, b + db, lo, hi - 1, null);
    plank(M.brick, a - da - 0.4, a + da + 0.4, b - db - 0.4, b + db + 0.4, hi - 1, hi);
  }
  spire(M.rail, 26.7, 0, 1.3, 25, 35, 4);

  // The porticoes: floor, steps, and eight columns.
  box(M.floor, 18, 35.7, -14.7, 14.7, base, 0, M.floor);
  for (let k = 0; k < 4; k++) box(M.floor, 35.7 + 1.6 * k, 37.3 + 1.6 * k, -14.7, 14.7, base, -0.75 * (k + 1) + 0.05, M.floor);
  box(M.floor, -57.8, -26, -14.7, 14.7, base, 0, M.floor);
  both(s => box(M.floor, -66.1, -57.8, Math.min(s * 13.2, s * 14.7), Math.max(s * 13.2, s * 14.7), base, 0, M.floor));
  for (let k = 0; k < 5; k++) box(M.floor, -57.8 - 1.65 * (k + 1), -57.8 - 1.65 * k, -13.2, 13.2, base, -0.6 * (k + 1), M.floor);
  const column = (a, b) => {
    const round = r => Array.from({length: 12}, (_, k) => [a + r * Math.cos(k * Math.PI / 6), b + r * Math.sin(k * Math.PI / 6)]);
    box(M.trim, a - 1.25, a + 1.25, b - 1.25, b + 1.25, 0, 0.7);
    prism(M.trim, round(1.15), 0.7, 1.2, M.trim);
    prism(M.trim, round(0.93), 1.2, 14.4, null);
    prism(M.trim, round(1.15), 14.3, 14.7, M.trim);
    plank(M.trim, a - 1.3, a + 1.3, b - 1.3, b + 1.3, 14.7, H.frieze);
  };
  for (const b of [-13.4, -4.45, 4.45, 13.4]) for (const a of [34.4, -50.6]) column(a, b);
  for (const b of [-13.4, 13.4]) column(-41.4, b);

  // The four corner porches, each with a flight of steps between two walls.
  for (const t of [1, -1]) both(s => {
    const lay = (m, a0, a1, b0, b1, hi) => box(m, Math.min(t * a0, t * a1), Math.max(t * a0, t * a1), Math.min(s * b0, s * b1), Math.max(s * b0, s * b1), base, hi, m);
    lay(M.floor, 11.9, 19.1, 46, 54.9, 0);
    lay(M.brick, 11.9, 24.3, 54, 54.9, 0.3);
    for (let k = 0; k < 4; k++) lay(M.floor, 19.1 + 1.3 * k, 20.4 + 1.3 * k, 46, 54, -0.6 * (k + 1));
  });

  // ---------- the wings ----------
  // Below the lawn's level beside the house: a covered way out to the terrace, whose deck is level with the first floor.
  // Kitchen, stables and other rooms are under the terrace, open to the slope behind a row of posts.
  const wing = (s, W) => {
    const B = (b0, b1) => (s > 0 ? [b0, b1] : [-b1, -b0]);
    const deck = (a0, a1, b0, b1) => plank(M.trim, a0, a1, ...B(b0, b1), -1.1, 0, M.shingle);
    deck(W.way[0], W.way[1], side, W.near + 0.5);
    box(M.stone, W.way[0] + 0.8, W.way[1] - 0.8, ...B(side, W.near + 0.5), base, -1.1, null);
    deck(W.end, W.way[1], W.near, W.far);
    box(M.stone, W.end, W.way[1] - 0.8, ...B(W.near + 0.8, W.far - 6), base, -1.1, null);
    for (let a = W.way[1] - 10; a > W.end; a -= 10) box(M.trim, a - 0.6, a + 0.6, ...B(W.far - 1.6, W.far - 0.5), base, -1.1, null);
    // The pavilion at the end.
    const P = W.pavilion;
    box(M.stone, P[0], P[1], ...B(P[2], P[3]), base, -2, null);
    box(M.brick, P[0], P[1], ...B(P[2], P[3]), -2, 10.4, null);
    plank(M.trim, P[0] - 1, P[1] + 1, ...B(P[2] - 1, P[3] + 1), 10.1, 10.7);
    gable("a", M.shingle, M.trim, P[0] - 1, P[1] + 1, ...B(P[2] - 1, P[3] + 1), 10.7, 16);
    const mid = s * (P[2] + P[3]) / 2;
    box(M.brick, P[0] + 0.6, P[0] + 3.4, mid - 1.4, mid + 1.4, 12, 20.8, M.brick);
    for (const [a, b] of W.chimneys) box(M.brick, a - 1.4, a + 1.4, s * b - 1.4, s * b + 1.4, 0, 4.5, M.brick);
    const V = W.privy;
    box(M.stone, V[0], V[1], ...B(V[2], V[3]), base, 0, M.stone);
    for (const [k, up] of [[1, 0.5], [2.2, 1], [3.4, 1.6]]) box(M.shingle, V[0] + k, V[1] - k, ...B(V[2] + k, V[3] - k), 0, up, M.shingle);
    if (!mats) return;
    pane2([(P[0] + P[1]) / 2, s * P[2]], [0, -s], 1.8, 8.8, 3.2);
    pane2([(P[0] + P[1]) / 2, s * P[3]], [0, s], 1.8, 8.8, 3.2);
    for (const k of [-6, 6]) pane2([P[0], mid + k], [-1, 0], 1.8, 8.8, 3.2);
    lattice([[W.way[0], s * side], [W.way[0], s * W.near], [P[1], s * W.near]], 0, 3);
    lattice([[P[1], s * W.far], [W.way[1], s * W.far], [W.way[1], s * side]], 0, 3);
  };

  // ---------- windows, doors and railings ----------
  /** A flat shape on a wall: its middle [a, b], the way the wall faces, and corners as [along, up]. */
  const on = (m, [a, b], [na, nb], corners, off) => face(m, corners.map(([u, up]) => [a + na * off - nb * u, b + nb * off + na * u, up]));
  const arc = (r, up, from = 0, to = Math.PI, n = 12, tall = r) => Array.from({length: n + 1}, (_, k) => {
    const t = from + (to - from) * k / n;
    return [r * Math.cos(t), up + tall * Math.sin(t)];
  });
  const rect = (h, lo, hi) => [[-h, lo], [h, lo], [h, hi], [-h, hi]];
  /** A sash window with its white frame, bars and the small cornice over it. */
  const pane2 = (p, n, lo, hi, w, head = false) => {
    on(M.trim, p, n, rect(w / 2 + 0.45, lo - 0.45, hi + 0.45), 0.06);
    on(M.glass, p, n, rect(w / 2, lo, hi), 0.12);
    for (const u of [-w / 6, w / 6]) on(M.trim, p, n, [[u - 0.05, lo], [u + 0.05, lo], [u + 0.05, hi], [u - 0.05, hi]], 0.16);
    const rows = Math.max(2, Math.round((hi - lo) / 1.6));
    for (let k = 1; k < rows; k++) { const up = lo + (hi - lo) * k / rows; on(M.trim, p, n, rect(w / 2, up - 0.05, up + 0.05), 0.16); }
    if (head) on(M.trim, p, n, rect(w / 2 + 0.9, hi + 0.7, hi + 1.2), 0.3);
  };
  /** An arched opening: glazed, or dark where it is open. */
  const arch = (p, n, h, spring, glazed) => {
    on(M.trim, p, n, [[-h - 0.7, 0], [h + 0.7, 0], ...arc(h + 0.7, spring)], 0.05);
    on(glazed ? M.glass : M.dark, p, n, [[-h, 0], [h, 0], ...arc(h, spring)], 0.1);
    if (!glazed) return;
    for (const u of [-h / 3, h / 3]) on(M.trim, p, n, [[u - 0.05, 0], [u + 0.05, 0], [u + 0.05, spring], [u - 0.05, spring]], 0.15);
    for (let k = 1; k < 6; k++) on(M.trim, p, n, rect(h, spring * k / 5 - 0.05, spring * k / 5 + 0.05), 0.15);
  };
  const fan = (p, n, r, up) => {
    on(M.trim, p, n, arc(r + 0.35, up - 0.1), 0.05);
    on(M.glass, p, n, arc(r, up), 0.1);
    for (const t of [0.25, 0.5, 0.75]) {
      const c = Math.cos(t * Math.PI), s = Math.sin(t * Math.PI);
      on(M.trim, p, n, [[-0.05 * s, up], [0.05 * s, up], [r * c + 0.05 * s, up + r * s], [r * c - 0.05 * s, up + r * s]], 0.14);
    }
  };
  /** A railing along [a, b] points: posts, two rails and crossed bars. */
  function lattice(line, lo, hi) {
    const strip = (p, q, z0, z1, t) => face(M.rail, [[...p, z0], [...q, z1], [...q, z1 + t], [...p, z0 + t]]);
    line.slice(1).forEach((q, i) => {
      const p = line[i], len = Math.hypot(q[0] - p[0], q[1] - p[1]), n = Math.max(1, Math.round(len / 7.5));
      const at = k => [p[0] + (q[0] - p[0]) * k / n, p[1] + (q[1] - p[1]) * k / n];
      for (let k = 0; k <= n; k++) { const [a, b] = at(k); box(M.rail, a - 0.17, a + 0.17, b - 0.17, b + 0.17, lo, hi, M.rail); }
      strip(p, q, hi - 0.25, hi - 0.25, 0.25);
      strip(p, q, lo + 0.25, lo + 0.25, 0.2);
      for (let k = 0; k < n; k++) for (const [j, l] of [[0, 0.5], [0.5, 1]]) {
        strip(at(k + j), at(k + l), lo + 0.4, hi - 0.4, 0.14);
        strip(at(k + j), at(k + l), hi - 0.4, lo + 0.4, 0.14);
      }
    });
  }
  /** The balustrade on the eaves: a low base, turned balusters drawn square, a rail, and a post at each corner. */
  function balustrade(line) {
    line.slice(1).forEach((q, i) => {
      const p = line[i], len = Math.hypot(q[0] - p[0], q[1] - p[1]), d = [(q[0] - p[0]) / len, (q[1] - p[1]) / len], w = 0.45;
      const run = (m, u0, u1, h, z0, z1, top) => slab(m, [[u0, -h], [u1, -h], [u1, h], [u0, h]].map(([u, v]) => [p[0] + d[0] * u - d[1] * v, p[1] + d[1] * u + d[0] * v]), z0, z1, top);
      run(M.trim, 0, len, w, 19, 20.7);
      run(M.trim, 0, len, w + 0.1, 23.3, 23.9);
      const n = Math.max(1, Math.round(len / 8));
      for (let k = 0; k <= n; k++) { const u = Math.min(len - 0.5, Math.max(0.5, len * k / n)); run(M.trim, u - 0.8, u + 0.8, w + 0.05, 20.7, 23.3); }
      for (let u = 1.6; u < len - 1; u += 0.95) if (Math.abs((u * n / len) % 1 - 0.5) < 0.5 - 1.1 * n / len) run(M.trim, u - 0.2, u + 0.2, 0.2, 20.7, 23.3);
    });
  }

  wing(-1, {way: [-12.2, -2.3], near: 125.2, far: 147.6, end: -123.9, pavilion: [-144.5, -123.9, 125.4, 146.3], chimneys: [], privy: [2.4, 12.9, 137, 147.5]});
  wing(1, {way: [-12.5, -1.7], near: 124.7, far: 147.3, end: -123.4, pavilion: [-143.7, -123.4, 125.5, 146], chimneys: [[-98, 135.4], [-41.6, 135.4]], privy: [3.4, 13.6, 136.7, 147]});
  if (!mats) return;

  both(s => {
    // West side.
    pane2([H.jog[0], s * 23.8], [-1, 0], 0.5, 10.3, 3.2, true);
    pane2([-24.25, s * 37.4], [-1, 0], 3.6, 10.3, 3.2, true);
    pane2([-21.7, s * 43.5], [-0.7, s * 0.714], 3.6, 10.3, 3.2, true);
    pane2([H.jog[0], s * 23.8], [-1, 0], -2.7, -1.2, 3);
    pane2([-38.25, s * 10.1], [-0.711, s * 0.703], 0.5, 10.1, 3.2, true);
    pane2([-30.2, s * 14.3], [0, s], 0.5, 10.1, 3.2, true);
    // East side: two rows of windows drawn as one, as from outside they read as one tall window.
    for (const b of [20.7, 37.2]) {
      pane2([24.2, s * b], [1, 0], 3.6, 10.2, 3.2, true);
      pane2([24.2, s * b], [1, 0], 12, 14.8, 3.2);
      pane2([24.2, s * b], [1, 0], -2.6, -1.1, 3);
    }
    // The ends: the library and tea room, then the arcade, open to the north and glazed to the south.
    pane2([15.5, s * 46], [0, s], 0.4, 10.2, 3.2, true);
    pane2([-15.5, s * 46], [0, s], 0.4, 10.2, 3.2, true);
    for (const a of [-7.35, 0, 7.35]) arch([a, s * side], [0, s], 2.6, 8, s > 0);
    for (const t of [1, -1]) arch([t * out, s * 50.4], [t, 0], 2.6, 7.9, s > 0);
    fan([0, s * far], [0, s], 2.7, 20.1);
    lattice([[D.a[1], 0], [D.a[1], s * D.b], [D.a[0], s * D.b], [D.a[0], s * 9]], D.up, 31.2);
    balustrade([[35.4, s * 5.5], [35.4, s * 14.2], [24.9, s * 14.2], [24.9, s * 41.4], [19.2, s * 46.8], [12.3, s * 46.8], [12.3, s * 55.1], [5, s * 55.1]]);
    balustrade([[-5, s * 55.1], [-12.3, s * 55.1], [-12.3, s * 46.8], [-19.3, s * 46.8], [-25.1, s * 41.4], [-25.1, s * 34.6], [-26.9, s * 34.6], [-26.9, s * 14.2], [-51.4, s * 14.2], [-51.4, s * 5.5]]);
    // Round windows in the slanting and side walls of the dome room.
    for (const [a, na] of [[H.drum.a - 11.5, -0.74], [H.drum.a, 0], [H.drum.a + 11.5, 0.74]]) {
      const p = [a, s * (na ? 10.25 : 14.2)], n = [na, s * (na ? 0.67 : 1)];
      on(M.dome, p, n, arc(2.6, 26.4, 0, 2 * Math.PI, 20), 0.05);
      on(M.glass, p, n, arc(2.1, 26.4, 0, 2 * Math.PI, 20), 0.1);
      on(M.trim, p, n, rect(2.1, 26.33, 26.47), 0.14);
      on(M.trim, p, n, [[-0.07, 24.3], [0.07, 24.3], [0.07, 28.5], [-0.07, 28.5]], 0.14);
    }
  });
  fan([H.drum.a - 15.6, 0], [-1, 0], 2.3, 27.2);
  fan([west, 0], [-1, 0], 3, 19.9);
  fan([east, 0], [1, 0], 3, 19.9);
  // The garden door, and the three arches of the entrance, in a wall painted like stone, with the clock over them.
  on(M.trim, [-42.4, 0], [-1, 0], rect(3.3, 0, 11), 0.05);
  on(M.trim, [-42.4, 0], [-1, 0], [[-3.6, 11], [3.6, 11], [0, 14]], 0.12);
  on(M.door, [-42.4, 0], [-1, 0], rect(2.4, 0, 9.8), 0.1);
  on(M.floor, [H.hall, 0], [1, 0], rect(12, 0, 10.4), 0.03);
  for (const b of [-7.3, 0, 7.3]) arch([H.hall, b], [1, 0], 2.15, 10.3, true);
  on(M.dark, [H.hall, 0], [1, 0], rect(1.2, 13.9, 15.3), 0.06);
}
