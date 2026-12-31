// The Ranges behind the Lawn: rows of student rooms behind brick arcades, and four of the six Hotels between them.
//
// Hotels A, C and E and the arcades of the West Range have the sizes on the measured drawings of the Historic American
// Buildings Survey (HABS VA-193, students of the School of Architecture, 1984 to 1988, National Park Service; no known
// restrictions), in feet over the floor of the arcade. Where each stands comes from OpenStreetMap, and the line and height of
// each ridge from the USGS lidar of 2015, which fits the drawings within about 1 ft.
// No drawing of the East Range was found: its rows are taken to be like the West Range's, on their own outlines and
// ridges, and the front of Hotel D is drawn by eye. Hotels B and F are still plain buildings.
// Illustration, left out of Records: colours, windows and doors, and all of the East Range's arches.
//
// Sizes are (a, b, up): a runs out from the wall with the doors, b to its right as it looks out. Interface: RANGES
// (landmarks for scanned.mjs)
import {kit, materials, xy} from "./lawn.mjs";

// The rooms: how deep, how far out the arcade reaches, its cornice and ridge, and from one arch to the next.
const DEEP = 16.4, OUT = 9.9, EAVE = 12.8, RIDGE = 18, BAY = 7.1, MID = (OUT - DEEP) / 2;

/**
 * side: -1 for the West Range, 1 for the East. at: [u, v of the wall with the doors, height of the floor]. rows: [b0, b1, a free
 * end at b0?, at b1?]. hotel: at b, half its width, its depth, how far its arcade reaches (0 for none), [middles of its arches],
 * half an arch, eave, ridge, roof ("hip" with the ends of its ridge, or "gable"), chimneys [a, b, half along a, half along b, top],
 * porch: four columns on the side b+, [a, how far out]. annex: [b0, b1, a0, a1, eave, ridge].
 */
const PLAN = [
  {name: "Hotel A", way: 44528211, side: -1, at: [206, -359.4, 561], rows: [[-45.5, -17.1, 1, 0]],
    hotel: {b: 0, half: 17.1, depth: 53.2, out: 13.6, arches: [-8.6, 0, 8.6], r: 2.85, spring: 6.8, eave: 17.2, ridge: 25.2, lean: 14.5, roof: ["hip", -36.4, -17.9], chimneys: [[-27, 0, 3.2, 2.6, 30.8]], porch: [-26.8, 9.5]}},
  {name: "West Range", way: 44528279, side: -1, at: [98.5, -362.3, 563.5], rows: [[-44, 44, 1, 1]]},
  {name: "Hotel C (Jefferson Hall)", way: 44528636, side: -1, at: [-25.2, -362.7, 567.4], rows: [[-58.8, -17.1, 1, 0], [17.1, 61.9, 0, 1]],
    hotel: {b: 0, half: 17.1, depth: 42.3, out: 13.3, arches: [-8.8, 0, 8.8], r: 3.05, spring: 6.5, eave: 16.8, ridge: 26.3, lean: 14.4, roof: ["gable"], fan: [18, 3.5]}},
  {name: "West Range", way: 44528115, side: -1, at: [-167, -364.7, 571.75], rows: [[-64.5, 64.5, 1, 1]]},
  {name: "Hotel E", way: 44528089, side: -1, at: [-326.3, -366, 571.75], rows: [[18.9, 75.3, 0, 1]],
    hotel: {b: 0, half: 18.9, depth: 42.4, out: 13.3, arches: [-9.6, 0, 9.6], r: 3.75, spring: 6.4, eave: 18.4, ridge: 26.9, lean: 16.6, roof: ["hip", -23, -19], chimneys: [[-19, -9.6, 1.9, 1.9, 28], [-23, 9.2, 1.9, 1.9, 28]]},
    annex: [-77.6, -18.9, -42.5, -4, 18, 22.2]},
  {name: "East Range", way: 44528381, side: 1, at: [85, 438, 544.25], rows: [[-49, 49, 1, 1]], drawn: true},
  {name: "Hotel D", way: 44528358, side: 1, at: [-34.2, 437.2, 543.2], rows: [[-52.8, -23.4, 1, 0], [23.4, 53.4, 0, 1]], drawn: true,
    hotel: {b: 0, half: 23.4, depth: 33.6, front: 11, out: 0, eave: 18.6, ridge: 26, roof: ["hip", -14, -8], chimneys: [[-11, 0, 2.2, 2.2, 34]]}},
  {name: "East Range", way: 44528380, side: 1, at: [-175, 434.8, 542], rows: [[-69.4, 69.4, 1, 1]], drawn: true},
];

/** A brick wall with round arches in it. put(x, d, up): x along the wall and d from its outer face to its inner one, `thick`. */
function arcade(face, M, put, x0, x1, middles, r, spring, top, base, thick, trim = true) {
  const crown = spring + r;
  const block = (m, p, q, z0, z1, d0 = 0, d1 = thick) => {
    const mid = put((p + q) / 2, (d0 + d1) / 2, (z0 + z1) / 2);
    for (const d of [d0, d1]) face(m, [put(p, d, z0), put(q, d, z0), put(q, d, z1), put(p, d, z1)], mid);
    for (const x of [p, q]) face(m, [put(x, d0, z0), put(x, d1, z0), put(x, d1, z1), put(x, d0, z1)], mid);
    for (const z of [z0, z1]) face(m, [put(p, d0, z), put(q, d0, z), put(q, d1, z), put(p, d1, z)], mid);
  };
  const stops = [x0, ...middles.flatMap(c => [c - r, c + r]), x1];
  for (let k = 0; k < stops.length; k += 2) {
    block(M.brick, stops[k], stops[k + 1], base, spring);
    if (!trim) continue;
    block(M.trim, stops[k] - 0.15, stops[k + 1] + 0.15, base, 1.1, -0.15, thick + 0.15);
    block(M.brick, stops[k] - 0.14, stops[k + 1] + 0.14, spring - 0.45, spring, -0.14, thick + 0.14);
  }
  const wall = (p, q, zp, zq) => {
    for (const d of [0, thick]) face(M.brick, [put(p, d, zp), put(q, d, zq), put(q, d, top), put(p, d, top)], put((p + q) / 2, thick / 2, top));
  };
  for (let k = 0; k < stops.length; k += 2) wall(stops[k], stops[k + 1], spring, spring);
  const N = 10;
  for (const c of middles) for (let k = 0; k < N; k++) {
    const at = j => [c - r * Math.cos(Math.PI * j / N), spring + r * Math.sin(Math.PI * j / N)], [p, zp] = at(k), [q, zq] = at(k + 1);
    wall(p, q, zp, zq);
    face(M.brick, [put(p, 0, zp), put(q, 0, zq), put(q, thick, zq), put(p, thick, zp)]);
  }
  if (trim) for (const c of middles) face(M.trim, [[-0.4, crown - 0.1], [0.4, crown - 0.1], [0.55, crown + 1], [-0.55, crown + 1]].map(([x, z]) => put(c + x, -0.12, z)), put(c, thick, crown));
}

/** A roof on a0..a1 by b0..b1 with its ridge along b. An end with `hip` slopes too, by as much as that. */
function roofAlong(face, M, a0, a1, b0, b1, eave, ridge, hip0, hip1) {
  const m = (a0 + a1) / 2, r0 = b0 + hip0, r1 = b1 - hip1, from = [m, (b0 + b1) / 2, eave];
  for (const a of [a0, a1]) face(M.roof, [[a, b0, eave], [a, b1, eave], [m, r1, ridge], [m, r0, ridge]], from);
  face(hip0 ? M.roof : M.brick, [[a0, b0, eave], [a1, b0, eave], [m, r0, ridge]], from);
  face(hip1 ? M.roof : M.brick, [[a0, b1, eave], [a1, b1, eave], [m, r1, ridge]], from);
}

function range(THREE, S, P, base, mats, paints) {
  const M = materials(THREE, mats, paints, 0x8d949c), K = kit(S, M, base, mats), {face, box} = S, plain = P.drawn && !mats, W = 1.2;

  // The wall and the ceiling behind the arches lie in shade all day, so they are darker.
  const dim = (m, t) => ({...m, tint: (m.tint || [1, 1, 1]).map(v => v * t)}), shade = dim(M.brick, 0.5), ceiling = dim(M.trim, 0.55);
  const shaded = (out, b0, b1, top) => {
    if (!mats) return;
    face(shade, [[0.03, b0, 0], [0.03, b1, 0], [0.03, b1, top], [0.03, b0, top]], [-1, b0, 0]);
    face(ceiling, [[0, b0, top - 0.05], [out, b0, top - 0.05], [out, b1, top - 0.05], [0, b1, top - 0.05]], [out / 2, (b0 + b1) / 2, top + 1]);
  };

  // ---------- the rooms and their arcade ----------
  for (const [b0, b1, free0, free1] of P.rows) {
    const long = b1 - b0;
    box(M.brick, -DEEP, 0, b0, b1, base, EAVE - 1.2, null);
    K.slab(M.trim, -DEEP - W, OUT + W, b0 - (free0 ? W : 0), b1 + (free1 ? W : 0), EAVE - 0.7, EAVE);
    K.slab(M.trim, -DEEP - 0.4, OUT + 0.4, b0 - (free0 ? 0.4 : 0), b1 + (free1 ? 0.4 : 0), EAVE - 1.8, EAVE - 0.7);
    roofAlong(face, M, -DEEP - W, OUT + W, b0 - (free0 ? W : 0), b1 + (free1 ? W : 0), EAVE, RIDGE, free0 ? OUT + W - MID : 0, free1 ? OUT + W - MID : 0);
    if (plain) {
      box(M.brick, 0, OUT, b0, b1, base, EAVE - 1.2, null);
      continue;
    }
    box(M.floor, 0, OUT, b0, b1, base, 0);
    shaded(OUT - 1.6, b0, b1, EAVE - 1.8);
    const n = Math.max(1, Math.floor((long - 5) / BAY)), first = (b0 + b1) / 2 - (n - 1) * BAY / 2, middles = Array.from({length: n}, (_, k) => first + k * BAY);
    arcade(face, M, (x, d, z) => [OUT - d, x, z], b0, b1, middles, 2.67, 6.6, EAVE - 1.8, base, 1.6, !!mats);
    // The way through at each free end.
    for (const [free, b, s] of [[free0, b0, 1], [free1, b1, -1]]) if (free)
      arcade(face, M, (x, d, z) => [x, b + s * d, z], 0, OUT, [4.6], 2.9, 6.6, EAVE - 1.8, base, 1.3, !!mats);
    if (!mats) continue;
    for (let k = 0; k < n; k++) {
      if (k % 2 === 0) K.pane(0, middles[k], 0.9, 7.9, 3.1, 1);
      if (k % 2 === 0) back(K, S, M, -DEEP, middles[k], 3.4, 8.9, 3);
    }
    // Chimneys on the ridge, one for each pair of rooms.
    for (let k = 1; k < n; k += 4) box(M.brick, MID - 1, MID + 1, middles[k] - 1.5, middles[k] + 1.5, EAVE, RIDGE + 3.4, M.stone);
  }

  // ---------- the part behind Hotel E ----------
  if (P.annex) {
    const [b0, b1, a0, a1, eave, ridge] = P.annex;
    box(M.brick, a0, a1, b0, b1, base, eave - 1.2, null);
    K.slab(M.trim, a0 - W, a1 + W, b0 - W, b1, eave - 1.2, eave);
    roofAlong(face, M, a0 - W, a1 + W, b0 - W, b1, eave, ridge, 14, 0);
    if (mats) for (let b = b0 + 6; b < b1 - 3; b += 9.4) {
      K.pane(a1, b, 4, 11, 3.4, 0);
      back(K, S, M, a0, b, 4, 11, 3.4);
    }
  }

  // ---------- the Hotel ----------
  const h = P.hotel;
  if (!h) return;
  const {b: c, half: H, depth: D, out, eave, ridge, front: a1 = 0} = h, a0 = -D, e = 1.7;
  box(M.brick, a0, a1, c - H, c + H, base, eave - 1.8, null);
  K.slab(M.trim, a0 - 0.5, a1 + 0.5, c - H - 0.5, c + H + 0.5, eave - 1.8, eave - 0.8);
  K.slab(M.trim, a0 - e, a1 + e, c - H - e, c + H + e, eave - 0.8, eave, M.roof);
  if (h.roof[0] === "gable") {
    S.gable("a", M.roof, M.brick, a0 - e + 1, a1 + e - 1, c - H - e, c + H + e, eave, ridge);
    K.pediment(a1 + e - 1, H + e, eave, ridge);
    if (mats) K.fan(a1 + e - 1, ...h.fan);
  } else {
    const [, r0, r1] = h.roof, B = [c - H - e, c + H + e], from = [(a0 + a1) / 2, c, eave];
    for (const b of B) face(M.roof, [[a0 - e, b, eave], [a1 + e, b, eave], [r1, c, ridge], [r0, c, ridge]], from);
    face(M.roof, [[a1 + e, B[0], eave], [a1 + e, B[1], eave], [r1, c, ridge]], from);
    face(M.roof, [[a0 - e, B[0], eave], [a0 - e, B[1], eave], [r0, c, ridge]], from);
  }
  for (const [a, b, da, db, top] of h.chimneys || []) box(M.brick, a - da, a + da, c + b - db, c + b + db, eave, top, M.stone);
  if (out) {
    // Its own arcade stands further out, under a low roof that leans on the wall.
    const E = out + W, lo = EAVE;
    box(M.floor, 0, out, c - H, c + H, base, 0);
    shaded(out - 1.6, c - H + 1.6, c + H - 1.6, lo - 1.8);
    arcade(face, M, (x, d, z) => [out - d, x, z], c - H, c + H, h.arches.map(b => c + b), h.r, h.spring, lo - 1.8, base, 1.6, !!mats);
    for (const [b, s] of [[c - H, 1], [c + H, -1]]) arcade(face, M, (x, d, z) => [x, b + s * d, z], 0, out, [5], 2.9, 6.6, lo - 1.8, base, 1.6, !!mats);
    K.slab(M.trim, 0, out + 0.4, c - H - 0.4, c + H + 0.4, lo - 1.8, lo - 0.7);
    K.slab(M.trim, 0, E, c - H - W, c + H + W, lo - 0.7, lo);
    const from = [0, c, lo - 1], B = [c - H - W, c + H + W], T = [c - H + 6, c + H - 6];
    face(M.roof, [[E, B[0], lo], [E, B[1], lo], [0, T[1], h.lean], [0, T[0], h.lean]], from);
    face(M.roof, [[E, B[0], lo], [0, B[0], lo], [0, T[0], h.lean]], from);
    face(M.roof, [[E, B[1], lo], [0, B[1], lo], [0, T[1], h.lean]], from);
  }
  if (h.porch) {
    const [a, reach] = h.porch, w = 8.85, b = c + H;
    box(M.floor, a - w, a + w, b, b + reach + 0.8, base, 1);
    K.slab(M.trim, a - w, a + w, b, b + reach + 0.6, 10.3, 12);
    S.gable("b", M.roof, M.trim, b, b + reach + 1, a - w - 0.8, a + w + 0.8, 12, 15.8);
    for (const x of [-7.9, -3.6, 3.6, 7.9]) K.column(a + x, b + reach, 0.85, 1, 10.3);
    if (mats) K.pane(b, a, 1.2, 9.6, 4.4, 1, {side: 1});
  }
  if (!mats) return;
  const wide = out ? h.arches.at(-1) : 12;
  for (const s of [-1, 1]) {
    K.pane(a1, c + s * wide, 3.7, 10.5, 3.6, 0);
    back(K, S, M, a0, c + s * wide, 3.7, 10.5, 3.6);
    // The sides, clear of the rooms that join them and of the porch.
    for (const a of P.drawn ? [-26] : [a0 + 6.6, ...(D > 50 ? [-39.5, -19.5] : [-20.5])]) if (!(s > 0 && h.porch && Math.abs(a - h.porch[0]) < 11)) K.pane(c + s * H, a, 3.7, 10.5, 3.6, 0, {side: s});
  }
  K.pane(a1, c, 2.2, 10.6, 4.4, 1);
  for (let k = 0; k < 3; k++) box(M.stone, a1, a1 + 1.1 * (3 - k), c - 3, c + 3, base, 2.1 * (k + 1) / 3, M.stone);
  back(K, S, M, a0, c, 2.2, 10.6, 4.2);
}

/** A window that looks out at the back, towards a-: a casing, the glass, its bars and two shutters. */
function back(K, S, M, plane, b, lo, hi, w) {
  const strip = (m, b0, b1, z0, z1, out) => S.face(m, [[plane - out, b0, z0], [plane - out, b1, z0], [plane - out, b1, z1], [plane - out, b0, z1]], [plane + 1, b, z0]);
  strip(M.trim, b - w / 2 - 0.4, b + w / 2 + 0.4, lo - 0.35, hi + 0.4, 0.07);
  strip(M.glass, b - w / 2, b + w / 2, lo, hi, 0.13);
  for (const u of [-w / 6, w / 6]) strip(M.trim, b + u - 0.06, b + u + 0.06, lo, hi, 0.17);
  for (const t of [0.25, 0.5, 0.75]) strip(M.trim, b - w / 2, b + w / 2, lo + (hi - lo) * t - 0.06, lo + (hi - lo) * t + 0.06, 0.17);
  for (const s of [-1, 1]) strip(M.shutter, b + s * (w / 2 + 1.25) - 0.8, b + s * (w / 2 + 1.25) + 0.8, lo, hi, 0.12);
}

const HABS = "Historic American Buildings Survey, National Park Service, measured drawings by students of the School of Architecture, 1984 to 1988 (HABS VA-193, no known restrictions)";
export const RANGES = PLAN.map(P => ({
  ...P, struct: `OpenStreetMap way/${P.way}`, replaces: true, unit: 1, draw: range, top: P.hotel ? P.hotel.ridge : RIDGE,
  frame: {at: xy(P.at[0], P.at[1]), front: P.side < 0 ? 157.7046 : -22.2954, zero: P.at[2]}, stand: [18, 0], foot: 0, reach: 85,
  text: P.drawn ? "Outline: OpenStreetMap. Heights: USGS lidar of 2015 (public domain). No measured drawing was found, so its arches are drawn like those of the West Range."
    : `Shape: ${HABS}. Placed on the walk with OpenStreetMap and the USGS lidar of 2015.${P.hotel ? "" : " Its arches have the sizes on the drawings of the Hotels beside it."}`,
  about: P.hotel ? "One of the six Hotels in Thomas Jefferson's plan for the University, where students had their meals." : "A row of student rooms in Thomas Jefferson's plan for the University, behind the gardens of the Pavilions.",
  note: `From the ground in front to the top of the roof, without chimneys, ${P.drawn ? "from the lidar" : "from the measured drawings"}.`,
  ...(P.drawn && {byHand: ["arches, windows"]}),
  illustration: `Colours, chimneys on the rows, and the exact place of each door and window.${P.drawn ? " Also all of its arches." : ""}`,
}));
