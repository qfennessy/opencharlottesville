// Two sports halls of the University: Memorial Gymnasium on Emmet Street, and John Paul Jones Arena.
//
// Measured: the outlines (OpenStreetMap), and from the USGS lidar of 2015 every level and slope of the roofs, the five
// gables on each side of the gymnasium, and the round end of the arena. No measured drawing of them was found.
// Illustration, left out of Records: columns, windows, doors, bands, beams and colours. They follow openly licensed
// photographs, used as a guide only and named in SOURCES.md.
//
// Sizes are in feet from the middle of the outline, as (a, b, up): a runs out of the front, b to its right as it looks
// out, and up is from the ground at the front. Interface: ARENAS (landmarks for scanned.mjs)
import {turned} from "./halls.mjs";
import {kit, materials} from "./lawn.mjs";

const GYM = {name: "Memorial Gymnasium", way: 44528512, at: [-5153.7, 295.5], front: 67.41, zero: 519.4, half: 49,
  hall: [-100, 91], ends: [[-163, -100], [91, 155]], flat: 29.7, eave: 44, ridge: 63,
  gables: [-62, -32, -2, 28, 58], gable: 13, peak: 51.8, porch: [155, 163.5, 21, 35.2], chimneys: [[19, 27], [-33, -25]], chimney: 65.9};

function gymnasium(THREE, S, P, base, mats, paints) {
  const M = materials(THREE, mats, paints, 0x8f959b), K = kit(S, M, base, mats), {face, box, gable} = S;
  const {half: H, hall: [h0, h1], ends, flat, eave, ridge, gables, gable: G, peak, porch: [p0, p1, pb, pt]} = P;
  const cornice = 3.2;

  // ---------- the low ends, with a flat roof ----------
  for (const [a0, a1] of ends) {
    box(M.brick, a0, a1, -H, H, base, flat - cornice, null);
    K.slab(M.trim, a0 - 0.8, a1 + 0.8, -H - 0.8, H + 0.8, flat - cornice, flat - 1.4);
    K.slab(M.trim, a0 - 1.6, a1 + 1.6, -H - 1.6, H + 1.6, flat - 1.4, flat, M.roof);
  }

  // ---------- the high hall ----------
  box(M.brick, h0, h1, -H, H, base, eave - cornice, null);
  K.slab(M.trim, h0, h1, -H - 0.8, H + 0.8, eave - cornice, eave - 1.4);
  K.slab(M.trim, h0, h1, -H - 1.8, H + 1.8, eave - 1.4, eave, null);
  gable("a", M.roof, M.brick, h0, h1, -H - 1.8, H + 1.8, eave, ridge);
  // Five gables on each side run back into the main roof.
  const pitch = (ridge - eave) / (H + 1.8), meet = z => H + 1.8 - (z - eave) / pitch, out = H + 2.4;
  for (const s of [-1, 1]) for (const c of gables) {
    const top = [[c, s * out, peak], [c, s * meet(peak), peak]];
    for (const t of [-1, 1]) face(M.roof, [[c + t * G, s * out, eave], top[0], top[1], [c + t * G, s * (H + 1.8), eave]], [c, s * (H - 6), eave - 4]);
    face(M.brick, [[c - G, s * (out - 0.5), eave], [c + G, s * (out - 0.5), eave], [c, s * (out - 0.5), peak]], [c, 0, eave]);
    // Its slanting white edge.
    for (const t of [-1, 1]) face(M.trim, [[c + t * (G + 0.4), s * out, eave], [c, s * out, peak + 0.2], [c, s * out, peak - 1.4], [c + t * (G - 2), s * out, eave]], [c, 0, eave]);
  }
  for (const [b0, b1] of P.chimneys) box(M.brick, h0 - 2, h0 + 2.5, b0, b1, flat, P.chimney, M.stone);

  // ---------- the porch at its north end ----------
  K.slab(M.trim, p0 - 2, p1, -pb, pb, 23.6, flat);
  box(M.trim, p0, p1 - 1.2, -16, 16, flat, pt, M.stone);
  box(M.stone, p0, p1 + 0.6, -pb - 0.6, pb + 0.6, base, 2.6, M.stone);
  if (!mats) return;
  for (let k = 0; k < 6; k++) K.column(p1 - 2.4, -18.5 + 7.4 * k, 1.45, 2.6, 23.6);
  for (let k = 0; k < 4; k++) box(M.stone, p1 + 0.6, p1 + 0.6 + 1.3 * (4 - k), -pb, pb, base, 2.6 - (k + 1) * 0.52, M.stone);
  for (const b of [-11.1, -3.7, 3.7, 11.1]) K.pane(p0, b, 16, 22, 4.4, 0, {shut: false});
  for (const b of [-7.4, 7.4]) K.pane(p0, b, 2.8, 12, 5, 0, {shut: false});
  K.pane(p0, 0, 2.7, 11.5, 6, 1, {shut: false});
  for (const b of [-42, -29, 29, 42]) for (const [z0, z1] of [[5.5, 13.5], [18, 23.5]]) K.pane(p0, b, z0, z1, 5, 0, {shut: false});

  // ---------- windows, belts and the great columns ----------
  for (const s of [-1, 1]) {
    const wall = s * H, strip = (m, a0, a1, z0, z1, k) => box(m, a0, a1, ...[wall, wall + s * k].sort((p, q) => p - q), z0, z1, m);
    strip(M.trim, ends[0][0], ends[1][1], 1.6, 3.4, 0.5);
    for (const a of [-153, -138, -123, -110, 102, 114, 129, 144]) {
      for (const [z0, z1] of [[5.5, 13.5], [18, 23.5]]) K.pane(wall, a, z0, z1, 5, 0, {side: s, shut: false});
      K.pane(wall, a, -5, -1, 4, 0, {side: s, shut: false});
    }
    for (let k = 0; k <= gables.length; k++) K.column(gables[0] - 15 + 30 * k, wall + s * 1.2, 1.9, 3.4, eave - cornice);
    for (const c of gables) {
      for (const d of [-7.6, 0, 7.6]) K.pane(wall, c + d, 6, 26, 5, 0, {side: s, shut: false});
      strip(M.trim, c - 12.4, c + 12.4, 28, 30, 0.5);
      // The half-round window over each bay, up into its gable.
      const half = (r, z) => Array.from({length: 15}, (_, i) => [r * Math.cos(Math.PI * i / 14), z + r * Math.sin(Math.PI * i / 14)]);
      const plane = s * (out - 0.5);
      strip(M.brick, c - 11, c + 11, 31, eave, 1.9);
      K.on(M.trim, plane, c, half(9.9, 38), 0.06, s);
      K.on(M.glass, plane, c, half(9.1, 38.4), 0.1, s);
      for (const u of [-3, 3]) K.on(M.trim, plane, c, [[u - 0.4, 38.4], [u + 0.4, 38.4], [u + 0.4, 46.6], [u - 0.4, 46.6]], 0.14, s);
    }
  }
  // A great half-round window at each end of the hall, over the flat roof.
  for (const [T, plane] of [[S, h1], [turned(S, 0), -h0]]) {
    const k = kit(T, M, base, mats);
    k.on(M.trim, plane, 0, Array.from({length: 21}, (_, i) => [18.4 * Math.cos(Math.PI * i / 20), 32 + 18.4 * Math.sin(Math.PI * i / 20)]), 0.08);
    k.on(M.glass, plane, 0, Array.from({length: 21}, (_, i) => [17 * Math.cos(Math.PI * i / 20), 33 + 17 * Math.sin(Math.PI * i / 20)]), 0.14);
    for (const u of [-6, 6]) k.on(M.trim, plane, 0, [[u - 0.6, 33], [u + 0.6, 33], [u + 0.6, 48.5], [u - 0.6, 48.5]], 0.2);
    k.pediment(plane, H + 1.8, eave, ridge);
  }
}

const ARENA = {name: "John Paul Jones Arena", way: 44528080, at: [-5011.5, 3417], front: 150.78, zero: 539.7,
  middle: 3, rim: 201, side: 170, back: -130, eave: 49.8, edge: 54, inner: 186, insideSide: 155, insideBack: -112, top: 58.4,
  monitor: [-102, 76, 37, 66.6, 69.8], hall: [31.3, 128, 182], beams: 238, low: [-238, -153, 127.5, -12.7], rear: 31};

function arena(THREE, S, P, base, mats, paints) {
  const M = materials(THREE, mats, paints, 0x767d85), K = kit(S, M, base, mats), {face, prism, box} = S, c = P.middle;
  const on = (r, t) => [c + r * Math.cos(t), r * Math.sin(t)];
  /** The plan of the roof: straight sides and back, and a round front, always with the same number of corners. */
  const plan = (r, side, back) => { const t = Math.asin(side / r), n = 32; return [[back, -side], ...Array.from({length: n + 1}, (_, k) => on(r, -t + 2 * t * k / n)), [back, side]]; };
  const rim = plan(P.rim, P.side, P.back), edge = plan(P.inner, P.insideSide, P.insideBack), [m0, m1, mb, mz, mt] = P.monitor;
  // ---------- the bowl under its roof ----------
  const wall = plan(P.rim - 3, P.side - 0.5, P.back + 2);
  prism(M.brick, wall, base, 41, null);
  prism(M.glass, plan(P.rim - 6, P.side - 4, P.back + 5), 40, P.eave - 3, null);
  prism(M.trim, rim, P.eave - 3, P.eave, M.roof);
  face(M.trim, rim.map(p => [...p, P.eave - 3]), [0, 0, P.eave]);
  prism(M.trim, edge, P.eave, P.edge, null);
  // From the edge the roof rises gently to the raised part in the middle.
  const inner = edge.map(([a, b]) => { const k = Math.min((m1 - (m0 + m1) / 2) / Math.max(1e-6, Math.abs(a - (m0 + m1) / 2)), mb / Math.max(1e-6, Math.abs(b))); return [(m0 + m1) / 2 + (a - (m0 + m1) / 2) * Math.min(1, k), b * Math.min(1, k)]; });
  edge.forEach((p, k) => { const j = (k + 1) % edge.length; face(M.roof, [[...p, P.edge], [...edge[j], P.edge], [...inner[j], P.top], [...inner[k], P.top]], [0, 0, 0]); });
  box(M.trim, m0, m1, -mb, mb, P.top - 1, mz, null);
  S.gable("a", M.roof, M.trim, m0 - 1, m1 + 1, -mb - 1, mb + 1, mz, mt);
  // ---------- the round hall at the front, and what stands at the back ----------
  const [hz, hb, ha] = P.hall, t = Math.asin(hb / 220), ring = (r, n = 26, f = t) => Array.from({length: n + 1}, (_, k) => on(r, -f + 2 * f * k / n));
  const outer = ring(220);
  for (let k = 0; k < 26; k++) {
    face(M.brick, [[...outer[k], base], [...outer[k + 1], base], [...outer[k + 1], hz - 3], [...outer[k], hz - 3]], [0, 0, 0]);
    face(M.stone, [[...outer[k], hz - 3], [...outer[k + 1], hz - 3], [...outer[k + 1], hz], [...outer[k], hz]], [0, 0, 0]);
  }
  face(M.roof, [...outer.map(p => [...p, hz]), [100, hb, hz], [100, -hb, hz]], [100, 0, 0]);
  for (const s of [-1, 1]) {
    box(M.brick, 100, ha, ...[s * hb, s * P.side].sort((p, q) => p - q), base, hz, M.roof);
    box(M.brick, P.back - 23, P.back + 4, ...[s * 88, s * P.side].sort((p, q) => p - q), base, P.rear, M.roof);
  }
  box(M.brick, P.back - 12, P.back + 4, -88, 88, base, P.rear, M.roof);
  const [l0, l1, lb, lz] = P.low;
  box(M.brick, l0, l1 + 12, -lb, lb, base, lz, M.roof);
  if (!mats) return;

  // ---------- the colonnade: white columns, a round beam, and beams that reach out over it ----------
  const far = 0.56, posts = 14, at = k => -far + 2 * far * k / (posts - 1);
  for (let k = 0; k < posts; k++) K.column(...on(P.beams - 5, at(k)), 2.1, 0, 23.5, false);
  const curve = (m, r0, r1, z0, z1, n = 40) => {
    const p = ring(r0, n, far + 0.02), q = ring(r1, n, far + 0.02);
    for (let k = 0; k < n; k++) for (const f of [[[...p[k], z0], [...p[k + 1], z0], [...p[k + 1], z1], [...p[k], z1]], [[...q[k], z0], [...q[k + 1], z0], [...q[k + 1], z1], [...q[k], z1]],
      [[...p[k], z1], [...p[k + 1], z1], [...q[k + 1], z1], [...q[k], z1]], [[...p[k], z0], [...p[k + 1], z0], [...q[k + 1], z0], [...q[k], z0]]]) face(m, f, [...on((r0 + r1) / 2, -far + 2 * far * (k + 0.5) / n), (z0 + z1) / 2]);
  };
  curve(M.trim, P.beams - 7, P.beams - 3, 23.5, 27.5);
  for (let k = 0; k < posts * 2 - 1; k++) {
    const u = -far + 2 * far * k / (posts * 2 - 2), side = [-Math.sin(u) * 0.6, Math.cos(u) * 0.6], p = on(222, u), q = on(P.beams + 5, u);
    const foot = [p, q].flatMap((v, i) => (i ? [[v[0] + side[0], v[1] + side[1]], [v[0] - side[0], v[1] - side[1]]] : [[v[0] - side[0], v[1] - side[1]], [v[0] + side[0], v[1] + side[1]]]));
    prism(M.trim, foot, 27.5, hz);
  }
  // Glass doors and windows between brick piers.
  const bays = 27;
  for (let k = 0; k < bays; k++) {
    const mid = -t + 2 * t * (k + 0.5) / bays, w = t / bays * 0.68, flat = (m, z0, z1, r) => face(m, [[...on(r, mid - w), z0], [...on(r, mid + w), z0], [...on(r, mid + w), z1], [...on(r, mid - w), z1]], [0, 0, z0]);
    flat(M.trim, 0, 15.4, 220.15); flat(M.glass, 0.2, 9, 220.3); flat(M.glass, 9.8, 12, 220.3);
    flat(M.glass, 17.6, 23, 220.3);
  }
  // Tall glass bays in the long sides, and a row of small windows.
  for (const s of [-1, 1]) {
    const plane = s * (P.side - 0.5), ground = s > 0 ? -39 : -15, rect = (u0, u1, z0, z1) => [[u0, z0], [u1, z0], [u1, z1], [u0, z1]];
    for (const [a, w] of [[-86, 18], [4, 30], [84, 18]]) {
      K.on(M.stone, plane, a, rect(-w / 2 - 1, w / 2 + 1, ground, 40), 0.1, s);
      K.on(M.glass, plane, a, rect(-w / 2, w / 2, ground + 2, 33), 0.2, s);
      for (let z = ground + 9; z < 33; z += 7) K.on(M.trim, plane, a, rect(-w / 2, w / 2, z - 0.15, z + 0.15), 0.28, s);
      for (let u = -w / 2 + 6; u < w / 2 - 1; u += 6) K.on(M.trim, plane, a, rect(u - 0.15, u + 0.15, ground + 2, 33), 0.28, s);
    }
    for (const a of [-60, -48, -36, -24, 32, 44, 56, 68]) K.on(M.glass, plane, a, rect(-1.2, 1.2, 8, 12), 0.12, s);
  }
}

const text = "Heights: USGS lidar of 2015 (public domain). Outline: OpenStreetMap. No measured drawing was found, so its fronts are drawn by hand, after photographs.";
export const ARENAS = [
  {...GYM, draw: gymnasium, top: GYM.ridge, stand: [176, 0], foot: 0, reach: 170,
    about: "Built in 1924 as a memorial to people of the University who died in the First World War. It was the home of its basketball teams until 1965.",
    note: "From the ground at the porch to the ridge of the roof, measured.",
    byHand: ["columns, windows"], illustration: "Colours, columns, windows, doors, bands and steps."},
  {...ARENA, draw: arena, top: ARENA.monitor[4], stand: [255, 0], foot: 0, reach: 250,
    about: "The University's basketball arena and concert hall, opened in 2006. It is named for a 1948 graduate of the School of Law, not for the naval captain.",
    note: "From the plaza to the top of the roof, measured. The ground behind it is about 40 ft lower.",
    byHand: ["columns, windows"], illustration: "Colours, columns, beams, windows and doors."},
].map(P => ({...P, struct: `OpenStreetMap way/${P.way}`, replaces: true, unit: 1, frame: {at: P.at, front: P.front, zero: P.zero}, text}));
