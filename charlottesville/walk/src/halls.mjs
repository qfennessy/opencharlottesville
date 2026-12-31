// The three halls that close the south end of the Lawn: Old Cabell Hall in the middle, Rouss Hall to the east and
// Cocke Hall to the west. Each has a high middle block with six great columns under a gable, and two lower wings.
//
// Measured: the outlines (OpenStreetMap), and from the USGS lidar of 2015 the cornices, the ridges, how far each roof
// reaches over its columns, the round back of Old Cabell Hall and the height of each floor. No measured drawing of
// them was found. Illustration, left out of Records: the columns, windows, doors, bands and colours. They follow openly
// licensed photographs, used as a guide only and named in SOURCES.md.
//
// Sizes are in feet from the middle of the front wall, as (a, b, up): a runs out of the front, b to its right as it looks out,
// and up is from the floor behind the columns. Interface: HALLS (landmarks for scanned.mjs)
import {kit, materials, xy} from "./lawn.mjs";

/**
 * wall: half the width and the depth of the middle block. eave: the underside and the top of its cornice. ridge: of the
 * gable that runs from front to back, over `gable` to each side of the middle.
 * fronts: the great columns, [b...], how far out they stand, their radius; `edge`: how far the roof reaches out over
 * them; `back`: how far the wall behind them stands in; panes: [b, low, high, wide, door?]; blanks: white panels.
 * wings: [b0, b1, front, back, top of the cornice, ridge, windows on the front, windows on the back].
 */
const PLAN = [
  {name: "Old Cabell Hall", way: 339366928, at: [-760, 19.2], front: 67.7046, half: 58.6, depth: 55.3, eave: [27.6, 33], ridge: 40.5, gable: 24.5, tint: 0xaab0b6,
    fronts: [{columns: [-22.5, -13.5, -4.5, 4.5, 13.5, 22.5], out: 7.6, r: 1.55, edge: 9.8, back: 0, pilasters: [-56.6, -31, 31, 56.6], steps: 3,
      panes: [[-18, 3.4, 13.8, 3.6], [-9, 3.4, 13.8, 3.6], [0, 0.4, 12, 5, 1], [9, 3.4, 13.8, 3.6], [18, 3.4, 13.8, 3.6], ...[-18, -9, 0, 9, 18].map(b => [b, 20, 24.6, 3.8]),
        ...[-43.8, 43.8].flatMap(b => [[b, 0.4, 11.4, 5.6, 1], [b, 20, 24.6, 6]])]}],
    wings: [[-119.3, -58.6, -3, -55.3, 22.6, 29.5, 4, 4], [58.8, 116.4, -3, -55.3, 22.6, 29.5, 4, 4]],
    round: {r: 59, eave: 22.8, top: 38.5}, vents: [[-52, -42, -49, -35], [-52, -42, 35, 49]], ventTop: 38.5, low: {[-1]: [-14.5, -7]}, stand: [30, 0], foot: -3, reach: 120},
  {name: "Rouss Hall", way: 44528563, at: [-656.2, 166.4], front: 157.7046, half: 33.7, depth: 51.8, eave: [24.3, 29], ridge: 35, gable: 20, tint: 0x9d9a98,
    fronts: [{columns: [-17.5, -10.5, -3.5, 3.5, 10.5, 17.5], out: 1.1, r: 1.25, edge: 3.4, back: 5, pilasters: [-31.9, -21.4, 21.4, 31.9],
      panes: [-26.6, 26.6].map(b => [b, 0.4, 10.6, 4.4, 1]), blanks: [[-26.6, 15.5, 20.5, 7], [26.6, 15.5, 20.5, 7], ...[-14, -7, 0, 7, 14].map(b => [b, 18.5, 22, 4.6])]}],
    wings: [[-94.3, -33.7, -7, -42.5, 22.4, 26.8, 5, 5], [33.7, 90.6, -7, -42.5, 22.4, 26.8, 5, 5]], low: {1: [-5.4, -3]},
    behind: [-19.8, 19.5, 98.5], vents: [[-52, -32, -48.5, -33.7]], ventTop: 32.6, stand: [30, 0], foot: -3, reach: 100},
  {name: "Cocke Hall", way: 339366927, at: [-653.8, -125.2], front: -22.2954, half: 34.7, depth: 59.5, eave: [24.6, 29], ridge: 33.8, gable: 18.5, tint: 0x9d9a98,
    fronts: [{columns: [-17.5, -10.5, -3.5, 3.5, 10.5, 17.5], out: 1.1, r: 1.25, edge: 3.6, back: 5, pilasters: [-32.9, -21.4, 21.4, 32.9],
      panes: [-27.2, 27.2].flatMap(b => [[b, 0.4, 10.6, 4.4, 1], [b, 16.5, 21, 5]]), blanks: [-14, -7, 0, 7, 14].map(b => [b, 18.5, 22, 4.6])},
    {columns: [-17.2, -10.3, -3.4, 3.4, 10.3, 17.2], out: 7, r: 1.25, edge: 9.6, back: 0, pilasters: [-33, -21, 21, 33], stone: true,
      panes: [...[-13.8, -6.9, 0, 6.9, 13.8].flatMap(b => [[b, 2.5, 11.5, 3.6], [b, 15.5, 21.5, 3.6]]), ...[-27, 27].flatMap(b => [[b, 2.5, 11.5, 3.6], [b, 15.5, 21.5, 3.6], [b, -9.5, -4.5, 3.4]])]}],
    wings: [[-93.6, -34.7, 0, -39.3, 22.6, 27, 5, 5], [34.7, 92.6, 0, -39.3, 22.6, 27, 5, 5]], stone: -2,
    vents: [[-51, -41, -25, -18], [-51, -41, 18, 25], [-19, -9, 18, 25]], ventTop: 32.8, low: {[-1]: [-9.5, -4.5]}, stand: [30, 0], foot: -3, reach: 100},
];

/** The same shapes seen from the back: a and b run the other way, and a is 0 at `depth` behind the front. */
export function turned(S, depth) {
  const t = c => [-c[0] - depth, -c[1], ...c.slice(2)];
  return {
    face: (m, corners, from) => S.face(m, corners.map(t), from ? t(from) : null),
    prism: (m, foot, ...rest) => S.prism(m, foot.map(t), ...rest),
    box: (m, a0, a1, b0, b1, ...rest) => S.box(m, -a1 - depth, -a0 - depth, -b1, -b0, ...rest),
  };
}

function hall(THREE, S, P, base, mats, paints) {
  const M = materials(THREE, mats, paints, P.tint), K = kit(S, M, base, mats), {face, box, gable} = S;
  const {half: H, depth: D, eave: [lo, hi], ridge, gable: G, fronts} = P, W = 1.6, rear = kit(turned(S, D), M, base, mats);

  // ---------- the middle block ----------
  const cut = fronts[0].back, inner = fronts[0].columns.at(-1) + 2.2;
  box(M.brick, -D, -cut, -H, H, base, lo, null);
  if (cut) {
    for (const s of [-1, 1]) box(M.brick, -cut, 0, ...[s * inner, s * H].sort((p, q) => p - q), base, lo, null);
    box(M.stone, -cut, 0, -inner, inner, base, 0, M.floor);
  }
  const mid = lo + (hi - lo) * 0.62;
  const band = (a0, a1, w, reach) => {
    K.slab(M.trim, a0, a1, -w, w, lo, mid);
    K.slab(M.trim, a0 - reach * 0.5, a1 + reach * 0.5, -w - reach * 0.5, w + reach * 0.5, mid, mid + (hi - mid) * 0.5);
    K.slab(M.trim, a0 - reach, a1 + reach, -w - reach, w + reach, mid + (hi - mid) * 0.5, hi, M.roof);
  };
  band(-D, 0, H, W);
  // The roof over the columns goes on over the block as a gable.
  const ends = [fronts[0].edge, fronts[1] ? -D - fronts[1].edge : -D - (P.behind ? 0 : W)];
  if (P.behind) {
    const [b0, b1, back] = P.behind;
    box(M.brick, -back, -D, b0, b1, base, hi - 1, null);
    K.slab(M.trim, -back - 1, -D, b0 - 1, b1 + 1, hi - 1, hi, M.roof);
    ends[1] = -back - 1;
  }
  gable("a", M.roof, P.behind ? M.brick : M.trim, ends[1], ends[0], -G, G, hi, ridge);
  for (const [a0, a1, b0, b1] of P.vents || []) box(M.brick, a0, a1, b0, b1, hi - 6, P.ventTop, M.roof);

  // ---------- the round back ----------
  if (P.round) {
    const {r, eave, top} = P.round, n = 28, at = (k, q, z) => [-D - q * Math.sin(Math.PI * k / n), q * Math.cos(Math.PI * k / n), z], from = [-D, 0, 0];
    for (let k = 0; k < n; k++) {
      const wall = (m, q, z0, z1) => face(m, [at(k, q, z0), at(k + 1, q, z0), at(k + 1, q, z1), at(k, q, z1)], from);
      wall(M.brick, r, base, eave - 2);
      wall(M.trim, r + 0.7, eave - 2, eave);
      face(M.trim, [at(k, r, eave - 2), at(k + 1, r, eave - 2), at(k + 1, r + 0.7, eave - 2), at(k, r + 0.7, eave - 2)], [-D, 0, eave]);
      face(M.roof, [at(k, r + 0.7, eave), at(k + 1, r + 0.7, eave), [-D, 0, top]], from);
    }
  }

  // ---------- the wings ----------
  for (const [b0, b1, a1, a0, top, peak, here, there] of P.wings) {
    const out = b0 < 0 ? -1 : 1, end = out < 0 ? b0 : b1, deep = (a1 - a0) / 2, am = (a0 + a1) / 2, in_ = out < 0 ? b1 : b0;
    if (P.stone !== undefined) box(M.stone, a0 - 0.3, a1 + 0.3, b0 - (out < 0 ? 0.3 : 0), b1 + (out > 0 ? 0.3 : 0), base, P.stone, M.stone);
    box(M.brick, a0, a1, b0, b1, base, top - 1.8, null);
    const [e0, e1] = out < 0 ? [b0 - 1.2, b1] : [b0, b1 + 1.2];
    K.slab(M.trim, a0 - 0.6, a1 + 0.6, e0 + (out < 0 ? 0.6 : 0), e1 - (out > 0 ? 0.6 : 0), top - 1.8, top - 0.9);
    K.slab(M.trim, a0 - 1.2, a1 + 1.2, e0, e1, top - 0.9, top, M.roof);
    // A roof with a slope on its end too.
    const A = [a0 - 1.2, a1 + 1.2], tip = end + out * 1.2, hip = tip - out * (deep + 1.2), foot = [am, (in_ + tip) / 2, top];
    for (const a of A) face(M.roof, [[a, in_, top], [a, tip, top], [am, hip, peak], [am, in_, peak]], foot);
    face(M.roof, [[A[0], tip, top], [A[1], tip, top], [am, hip, peak]], foot);
    if (!mats) continue;
    const row = (k, plane, count, flip) => {
      for (let j = 0; j < count; j++) {
        const b = flip * (b0 + (b1 - b0) * (j + 0.5) / count), low = P.low?.[flip];
        k.pane(plane, b, 3, 13.5, 3.8, 0, {shut: false});
        k.on(M.trim, plane, b, [[-0.5, 13.6], [0.5, 13.6], [0.8, 15.4], [-0.8, 15.4]], 0.2); // a keystone
        if (low) k.pane(plane, b, ...low, 3.4, 0, {shut: false});
      }
    };
    row(K, a1, here, 1);
    row(rear, -a0 - D, there, -1);
    for (const a of [am - 9, am + 9]) K.pane(end, a, 3.5, 13.5, 3.8, 0, {side: out, shut: false});
  }
  if (P.stone !== undefined) box(M.stone, -D - 0.3, -40, -H - 0.3, H + 0.3, base, P.stone, M.stone);

  // ---------- the fronts ----------
  fronts.forEach((F, i) => {
    const T = i ? turned(S, D) : S, k = i ? rear : K, far = F.columns.at(-1) + F.r * 1.6;
    if (F.out > 3) {
      T.box(F.stone ? M.stone : M.brick, 0, F.edge - 0.4, -far, far, base, -0.9, null);
      k.slab(M.stone, 0, F.edge, -far - 0.4, far + 0.4, -0.9, 0, M.floor);
    }
    // The beam over the columns, and the cornice in front of the gable.
    k.slab(M.trim, -0.2, F.edge - W, -far, far, lo, mid);
    k.slab(M.trim, -0.2, F.edge - W / 2, -far - W / 2, far + W / 2, mid, mid + (hi - mid) * 0.5);
    k.slab(M.trim, -0.2, F.edge, -Math.max(G, far + W), Math.max(G, far + W), mid + (hi - mid) * 0.5, hi, M.roof);
    k.pediment(F.edge, G, hi, ridge);
    if (!mats) return;
    for (const b of F.columns) k.column(F.out, b, F.r, 0, lo);
    for (const b of F.pilasters) {
      T.box(M.trim, 0, 0.5, b - 1.3, b + 1.3, 0, lo, null);
      T.box(M.trim, 0, 0.8, b - 1.6, b + 1.6, lo - 1.3, lo, M.trim);
      T.box(M.trim, 0, 0.8, b - 1.6, b + 1.6, 0, 1.2, M.trim);
    }
    for (const s of [-1, 1]) T.box(M.stone, 0, 0.35, ...[s * (F.out > 3 ? far : inner), s * H].sort((p, q) => p - q), -1, 0.4, M.stone);
    for (const [b, z0, z1, w, door] of F.panes) {
      const plane = F.back && Math.abs(b) < inner ? -F.back : 0;
      if (door) {
        // A white frame with a flat hood.
        T.box(M.trim, plane, plane + 0.35, b - w / 2 - 1.1, b + w / 2 + 1.1, z0, z1 + 1.6, M.trim);
        k.slab(M.trim, plane, plane + 1.3, b - w / 2 - 1.7, b + w / 2 + 1.7, z1 + 1.6, z1 + 2.2);
        k.pane(plane + 0.35, b, z0, z1, w, door, {shut: false});
        if (Math.abs(b) > inner) for (let j = 0; j < 4; j++) T.box(M.stone, 0, 1.2 * (5 - j), b - w / 2 - 2, b + w / 2 + 2, base, z0 - 0.02 - (4 - j - 1) * 0.75, M.stone);
      } else k.pane(plane, b, z0, z1, w, 0, {shut: false});
    }
    for (const [b, z0, z1, w] of F.blanks || []) {
      const plane = F.back && Math.abs(b) < inner ? -F.back : 0;
      T.box(M.trim, plane, plane + 0.15, b - w / 2, b + w / 2, z0, z1, M.trim);
      T.box(M.stone, plane, plane + 0.2, b - w / 2 + 0.5, b + w / 2 - 0.5, z0 + 0.5, z1 - 0.5, M.stone);
    }
    for (let j = 0; j < (F.steps || 0); j++) T.box(M.stone, F.edge, F.edge + 1.3 * (F.steps - j), -far - 0.4, far + 0.4, base, -(j + 1) * 3 / (F.steps + 1), M.stone);
  });
}

export const HALLS = PLAN.map(P => ({
  ...P, struct: `OpenStreetMap way/${P.way}`, replaces: true, unit: 1, draw: hall, top: P.ridge, frame: {at: xy(...P.at), front: P.front, zero: 564},
  text: "Heights: USGS lidar of 2015 (public domain). Outline: OpenStreetMap. No measured drawing was found, so its fronts are drawn by hand, after photographs.",
  about: "One of three halls that the architect Stanford White designed to close the south end of the Lawn, after the Rotunda burned in 1895. They were built in the late 1890s.",
  note: "From the ground at the front to the top of the gable, measured.",
  byHand: ["columns, windows"], illustration: "Colours, columns, windows, doors, bands and steps.",
}));
