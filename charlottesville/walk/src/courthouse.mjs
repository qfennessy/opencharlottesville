// The Albemarle County Courthouse on Court Square, with the court offices joined to its west side.
//
// Measured: the courthouse, from the drawings of the Historic American Buildings Survey (HABS VA-976, 1976, in the
// public domain): its outline, columns, cornices, windows and doors. The offices, the passage between them, and the
// place and size of the cupola are from the USGS lidar of 2024, inside the City's outline. The roofs of the drawings
// are within 1 ft of that survey. Illustration, left out of Records: colours, shutters, and every window, door and
// band of the offices, after a photograph named in SOURCES.md.
//
// Sizes are in feet from the middle of the front wall, as (a, b, up): a runs out of the front, b to its right as it
// looks out, and up is from the floor of the porch. Interface: COURTHOUSE (landmarks for scanned.mjs)
import {kit, materials} from "./lawn.mjs";
import {turned} from "./halls.mjs";

const P = {
  name: "Albemarle County Courthouse", struct: "City BIN 4397378", at: [3395.9, -1833.4], front: -111.38, zero: 505.3,
  // The front of 1859: half its width, its depth, the cornice, and the ridge of the whole courthouse.
  bar: {half: 35.65, depth: 17.75, eave: [23.9, 25.6]}, ridge: 31.3,
  porch: {out: 11.1, half: 14.3, columns: [-12.4, -5.1, 5.1, 12.4], stand: 9.6, r: 0.8, top: 21.5, eave: 25.2},
  // The court room behind it, of 1803.
  arm: {half: 20.05, back: -86.6, eave: [20.2, 21.6]},
  cupola: {a: -51.6, half: 6.2, foot: 27, floor: 32, louvres: [33, 39.8], eave: 41.9, over: 1.2, top: 50.5, vane: 56},
  // The offices: two wings under gables that run across, a flat top between them, and a smaller gable at each end.
  offices: {wings: [-55.9, -127.7], half: 15.9, b: [52.6, 118.1], middle: [54.2, 115.8], flat: [69.3, 100.3], eave: 24.2, ridge: 36.4,
    ends: {b: 84.8, half: 16.9, a: [-30.3, -144.9], ridge: 32.3}, dormers: [-74.5, -92.5, -110.5]},
  passage: [[-72, -56.9, 21.6, 53.2], [-88.3, -72, 19, 34.2]], roof: 13.4,
};

function cupola(S, M, C, mats) {
  const {face, prism, box} = S, n = 8;
  const ring = (r, z) => Array.from({length: n}, (_, k) => { const t = (k + 0.5) * Math.PI / 4, q = r / Math.cos(Math.PI / 8); return z === undefined ? [C.a + q * Math.cos(t), q * Math.sin(t)] : [C.a + q * Math.cos(t), q * Math.sin(t), z]; });
  box(M.trim, C.a - C.half - 0.3, C.a + C.half + 0.3, -C.half - 0.3, C.half + 0.3, C.foot, C.floor, M.trim);
  prism(M.trim, ring(C.half), C.floor, C.eave - 1.3, null);
  const over = ring(C.half + C.over);
  prism(M.trim, over, C.eave - 1.3, C.eave, M.trim);
  face(M.trim, over.map(p => [...p, C.eave - 1.3]), [C.a, 0, C.eave]);
  // Its bell-shaped roof, in rings.
  const bell = [[C.half + C.over, C.eave], [4.6, C.eave + 1.6], [3.5, C.eave + 3.4], [3, C.eave + 5], [2.2, C.eave + 6.8], [0.9, C.eave + 8.2], [0.25, C.top]].map(([r, z]) => ring(r, z));
  bell.slice(1).forEach((top, i) => top.forEach((p, k) => face(M.bell, [bell[i][k], bell[i][(k + 1) % n], top[(k + 1) % n], p], [C.a, 0, C.eave])));
  prism(M.stone, ring(0.55), C.top - 0.2, C.top + 0.9);
  prism(M.dark, ring(0.12), C.top, C.vane);
  if (!mats) return;
  box(M.dark, C.a - 1.6, C.a + 1.6, -0.08, 0.08, C.vane - 1.9, C.vane - 1.5);
  for (let k = 0; k < n; k++) {
    // A louvre in each of the eight sides.
    const t = k * Math.PI / 4, c = Math.cos(t), s = Math.sin(t), at = (u, z, out) => [C.a + (C.half + out) * c - u * s, (C.half + out) * s + u * c, z];
    const rect = (h, z0, z1, out, m) => face(m, [at(-h, z0, out), at(h, z0, out), at(h, z1, out), at(-h, z1, out)], [C.a, 0, z0]);
    rect(1.45, ...C.louvres, 0.06, M.shutter);
    for (let z = C.louvres[0] + 0.5; z < C.louvres[1] - 0.2; z += 0.6) rect(1.45, z, z + 0.12, 0.1, M.dark);
  }
}

function courthouse(THREE, S, L, base, mats, paints) {
  const M = materials(THREE, mats, paints, 0x8b9197), K = kit(S, M, base, mats), {face, box, gable} = S;
  M.bell = {...M.stone};
  const {bar, porch, arm, ridge, offices: O} = L, D = bar.depth, W = 1.2;

  // ---------- the front, under a ridge that runs across ----------
  box(M.brick, -D, 0, -bar.half, bar.half, base, bar.eave[0], null);
  K.slab(M.trim, -D - 0.5, 0.5, -bar.half - 0.3, bar.half + 0.3, bar.eave[0], 24.7);
  K.slab(M.trim, -D - W, W, -bar.half - 0.7, bar.half + 0.7, 24.7, bar.eave[1], null);
  gable("b", M.roof, M.brick, -bar.half - 0.7, bar.half + 0.7, -D - W, W, bar.eave[1], ridge + 0.1);
  for (const s of [-1, 1]) box(M.brick, -D / 2 - 1.4, -D / 2 + 1.4, s * 34.3 - 1, s * 34.3 + 1, 28, 33, M.stone);

  // ---------- the court room behind ----------
  box(M.brick, arm.back, -D, -arm.half, arm.half, base, arm.eave[0], null);
  K.slab(M.trim, arm.back - W, -D, -arm.half - W, arm.half + W, arm.eave[0], arm.eave[1], null);
  gable("a", M.roof, M.brick, arm.back - W, -D / 2, -arm.half - 1.6, arm.half + 1.6, arm.eave[1], ridge);
  cupola(S, M, L.cupola, mats);

  // ---------- the porch: four columns under a pediment, two steps up ----------
  K.slab(M.trim, 0, porch.stand + 0.8, -13.6, 13.6, porch.top, 23.9);
  K.slab(M.trim, 0, porch.out, -porch.half, porch.half, 23.9, porch.eave);
  gable("a", M.roof, M.trim, -D / 2, porch.out - 0.3, -porch.half, porch.half, porch.eave, ridge);
  K.pediment(porch.out - 0.3, porch.half, porch.eave, ridge);
  box(M.stone, 0, porch.out, -14.6, 14.6, base, 0, M.floor);
  box(M.stone, 0, porch.out + 1.2, -15.8, 15.8, base, -0.8, M.stone);

  if (mats) courtWindows();
  if (L.early) return; // as on the map of 1907: the offices came later

  // ---------- the offices ----------
  const [b0, b1] = O.b, [m0, m1] = O.middle, [f0, f1] = O.flat, [w0, w1] = O.wings, E = O.eave, over = 0.8;
  const cornice = (a0, a1, c0, c1) => { K.slab(M.trim, a0 - over, a1 + over, c0 - over, c1 + over, E - 1.6, E, null); };
  for (const w of O.wings) {
    box(M.brick, w - O.half, w + O.half, b0, b1, base, E - 1.6, null);
    cornice(w - O.half, w + O.half, b0, b1);
    gable("b", M.roof, M.brick, b0 - over, b1 + over, w - O.half - over, w + O.half + over, E, O.ridge);
  }
  box(M.brick, w1 + O.half, w0 - O.half, m0, m1, base, E - 1.6, null);
  K.slab(M.trim, w1 + O.half, w0 - O.half, m0 - over, m1 + over, E - 1.6, E, null);
  for (const [edge, top] of [[m0 - over, f0], [m1 + over, f1]]) face(M.roof, [[w1, edge, E], [w0, edge, E], [w0, top, O.ridge], [w1, top, O.ridge]], [(w0 + w1) / 2, (m0 + m1) / 2, E]);
  face(M.roof, [[w1, f0, O.ridge], [w0, f0, O.ridge], [w0, f1, O.ridge], [w1, f1, O.ridge]], [w0, 80, 0]);
  const {b: mid, half: H, a: [front, back], ridge: low} = O.ends;
  for (const [a0, a1] of [[w0 + O.half - 9, front], [back, w1 - O.half + 9]]) {
    box(M.brick, a0, a1, mid - H, mid + H, base, E - 1.6, null);
    cornice(a0, a1, mid - H, mid + H);
    gable("a", M.roof, M.brick, a0, a1, mid - H - over, mid + H + over, E, low);
  }
  for (const [a0, a1, c0, c1] of L.passage) { box(M.brick, a0, a1, c0, c1, base, L.roof - 1, null); K.slab(M.trim, a0, a1, c0, c1, L.roof - 1, L.roof, M.roof); }
  if (mats) officeWindows();

  function courtWindows() {
  // ---------- windows and doors of the courthouse, where the drawings have them ----------
  for (const b of porch.columns) K.column(porch.stand - 0.9, b, porch.r, 0, porch.top);
  const lintel = (plane, at, z, w, side = 0) => K.on(M.trim, plane, at, [[-w / 2 - 0.5, z], [w / 2 + 0.5, z], [w / 2 + 1, z + 1.7], [-w / 2 - 1, z + 1.7]], 0.12, side);
  for (const b of [-28.7, -19.3, 19.3, 28.7]) for (const [z0, z1] of [[2.3, 8.7], [14, 20.1]]) { K.pane(0, b, z0, z1, 3.4, 0); lintel(0, b, z1 + 0.3, 3.4); }
  K.pane(0, 0.3, 14, 20.1, 3.4, 0); lintel(0, 0.3, 20.4, 3.4);
  K.pane(0, 0.3, 0, 7.6, 5.6, 1, {shut: false}); K.pane(0, 0.3, 8.1, 10.2, 5.6, 0, {shut: false}); lintel(0, 0.3, 10.5, 5.6);
  for (const b of [-8.1, 8.1]) K.on(M.stone, 0, b, [[-1.9, 19], [1.9, 19], [1.9, 21], [-1.9, 21]], 0.08);
  const rear = kit(turned(S, D), M, base, mats), end = kit(turned(S, -arm.back), M, base, mats);
  for (const b of [-28.7, 28.7]) for (const [z0, z1] of [[2.6, 9], [14.1, 20.3]]) rear.pane(0, b, z0, z1, 3.4, 0);
  for (const b of [-13, -4.2, 4.2, 13]) for (const [z0, z1] of [[4.2, 11.3], [15, 19.6]]) end.pane(0, b, z0, z1, 3.4, 0);
  for (const [s, doors] of [[-1, [-42.6, -80]], [1, [-32.8, -43.3]]]) {
    const wall = s * arm.half;
    for (const a of s < 0 ? [-23.8, -33.3, -42.6, -52.3, -61.7, -71.1, -80] : [-23.5, -32.8, -43.3, -53, -62.4]) {
      K.pane(wall, a, 15.2, 19.8, 3.4, 0, {side: s});
      if (!doors.includes(a)) { K.pane(wall, a, 4.6, 11.3, 3.4, 0, {side: s}); lintel(wall, a, 11.5, 3.4, s); continue; }
      K.pane(wall, a, 1.2, 8.4, 3.8, 1, {side: s, shut: false}); K.pane(wall, a, 8.8, 11, 3.8, 0, {side: s, shut: false}); lintel(wall, a, 11.2, 3.8, s);
      for (let k = 0; k < 4; k++) box(M.stone, a - 3, a + 3, ...[wall, wall + s * (3 + k)].sort((p, q) => p - q), base, 0.9 - k * 0.55, M.stone);
    }
  }
  }

  function officeWindows() {
  // ---------- windows, dormers and the arched door of the offices ----------
  const rows = [[2.4, 7.6], [13.6, 18.8]], plain = {shut: false};
  for (const s of [-1, 1]) {
    const wing = s < 0 ? b0 : b1, middle = s < 0 ? m0 : m1, floors = s < 0 ? rows : [...rows, [-7, -2.6]];
    for (const [z0, z1] of floors) {
      for (const w of O.wings) for (const d of [-9, 0, 9]) K.pane(wing, w + d, z0, z1, 3.4, 0, {...plain, side: s});
      for (const a of O.dormers) K.pane(middle, a, z0, z1, 3.4, 0, {...plain, side: s});
    }
    for (const w of O.wings) {
      K.on(M.trim, s < 0 ? b0 : b1, w, [[-O.half, 10], [O.half, 10], [O.half, 10.9], [-O.half, 10.9]], 0.1, s);
      const eye = Array.from({length: 16}, (_, k) => [1.7 * Math.cos(k * Math.PI / 8), 29 + 1.7 * Math.sin(k * Math.PI / 8)]);
      K.on(M.trim, wing + s * over, w, eye.map(([u, z]) => [u * 1.25, 29 + (z - 29) * 1.25]), 0.06, s);
      K.on(M.glass, wing + s * over, w, eye, 0.1, s);
    }
    // A dormer over each window of the middle: its front stands 3 ft in from the edge of the roof.
    for (const a of O.dormers) {
      const face0 = middle + s * over - s * 3, deep = face0 - s * 11;
      box(M.trim, a - 3, a + 3, ...[face0, deep].sort((p, q) => p - q), E, 31, null);
      gable("b", M.roof, M.trim, ...[face0 + s * 0.5, deep - s * 2].sort((p, q) => p - q), a - 3.6, a + 3.6, 31, 33.6);
      K.pane(face0, a, 26.8, 30.4, 3, 0, {...plain, side: s});
    }
  }
  const back2 = kit(turned(S, -back), M, base, mats);
  for (const [k, wall, m] of [[K, front, 1], [back2, 0, -1]]) {
    for (const d of [-11, -3.7, 3.7, 11]) { k.pane(wall, m * mid + d, ...rows[1], 3, 0, plain); if (Math.abs(d) > 5 || m < 0) k.pane(wall, m * mid + d, ...rows[0], 3, 0, plain); }
    k.on(M.trim, wall, m * mid, [[-H, 10.6], [H, 10.6], [H, 11.4], [-H, 11.4]], 0.1);
  }
  // The way in, an arch on the side of the square.
  const arch = r => [[-r, base], [r, base], ...Array.from({length: 13}, (_, k) => [r * Math.cos(Math.PI * k / 12), 4.4 + r * Math.sin(Math.PI * k / 12)])];
  K.on(M.trim, front, mid, arch(4.6), 0.08);
  K.on(M.dark, front, mid, arch(4), 0.12);
  }
}

export const COURTHOUSE = {...P, draw: courthouse, replaces: true, unit: 1, frame: {at: P.at, front: P.front, zero: P.zero},
  top: P.cupola.vane, stand: [22, 0], foot: -1.9, reach: 150,
  text: "Shape: Historic American Buildings Survey, measured drawings HABS VA-976, 1976 (Library of Congress, no known restrictions). Cupola and offices: USGS lidar of 2024, inside the City of Charlottesville's outline.",
  about: "The part at the back was built in 1803 and the front in 1859, says the survey of 1976. From 1762 to 1865 enslaved people were sold on Court Square, and the sales were recorded here.",
  note: "From the ground at the front to the tip of the weathervane, measured.",
  byHand: ["office windows"], illustration: "Colours, shutters, and the windows, doors and bands of the offices."};

/** The same courthouse without its offices, for the years of the old maps (then.mjs), which show its two parts. */
export const courthouseThen = year => ({...COURTHOUSE, early: true, text: `On the map of ${{1907: "October 1907, sheet 3", 1920: "February 1920, sheet 20"}[year]}. Its shape here is from the measured drawings of the Historic American Buildings Survey, HABS VA-976, 1976, and its cupola from USGS lidar of 2024. What was changed between ${year} and 1976 is not known.`,
  byHand: [], illustration: "Colours and shutters."});
