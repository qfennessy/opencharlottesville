// Monticello and the Lawn are drawn from measured drawings instead, in monticello.mjs and lawn.mjs, as are the courthouse and five old buildings, in courthouse.mjs and oldhouses.mjs, and the halls at
// the south end of the Lawn, Scott Stadium and the Ting Pavilion from lidar, in halls.mjs, stadium.mjs and tent.mjs.
// Landmarks drawn from the University of Virginia Library's laser scans (CC0), as the Rotunda is (landmarks.mjs):
// The Haven, Woolen Mills Chapel and the seats of McIntire Amphitheatre.
//
// Shape and sizes come from the scans, read by build/landmark_scans.py, which also places each on the USGS lidar.
// Each is measured in metres as (a, b, up): a runs towards the front, b to the right of it, seen from above, and up
// is the scan's own height. No scan or mesh cut from one is published: only these sizes.
// Illustration, in Illustrated mode only: colours, glazing, and the windows and doors, whose places were read by eye
// from pictures of the scans.
//
// Interface: SCANNED: struct -> landmark; landmarkGroup(THREE, landmark, record, ground, mats) -> Group;
// POSTS: ground posts held lower, [x, y, feet] (data.mjs)
import {MONTICELLO, monticello} from "./monticello.mjs";
import {ARENAS} from "./arenas.mjs";
import {COURTHOUSE} from "./courthouse.mjs";
import {HALLS} from "./halls.mjs";
import {LAWN} from "./lawn.mjs";
import {OLD_HOUSES} from "./oldhouses.mjs";
import {RANGES} from "./ranges.mjs";
import {STADIUM, stadium, stadiumPosts} from "./stadium.mjs";
import {TENT, tent} from "./tent.mjs";
import {eraMaterial} from "./time.mjs";

const METRE = 3.280833, DEG = Math.PI / 180;

/** A landmark's own frame on the walk. `at` is in feet, `front` in degrees from east towards north, `zero` the height of its up = 0. */
export function frame({at, front, zero}, FT = METRE) {
  const c = Math.cos(front * DEG), s = Math.sin(front * DEG);
  const xy = (a, b) => [at[0] + FT * (c * a + s * b), at[1] + FT * (s * a - c * b)];
  return {
    xy,
    /** Feet up to the scan's metres. */
    up: ft => (ft - zero) / FT,
    world: (a, b, up) => { const [x, y] = xy(a, b); return [x, zero + FT * up, -y]; },
  };
}

// ---------- the shapes ----------

/**
 * Flat faces gathered by material: face(material, corners as [a, b, up]), then one mesh for each material. A material
 * with a picture (the walk's own brick, shingles and trim) also takes a tint and where on the picture each corner is.
 */
export function shapes(THREE, at) {
  const by = new Map();
  const face = (material, corners, from = null) => { // `from`: a point behind the face, which then looks away from it
    const mat = material.mat || material;
    let out = by.get(mat);
    if (!out) by.set(mat, out = {pos: [], uv: [], col: []});
    const p = corners.map(c => at.world(...c));
    if (from) {
      const [o, u, v, w] = [p[0], p[1], p[2], at.world(...from)].map(q => new THREE.Vector3(...q));
      if (u.sub(o).cross(v.sub(o)).dot(w.sub(o)) > 0) p.reverse();
    }
    // On the picture: along the face's level direction, and up it, in feet.
    const n = new THREE.Vector3(...p[1]).sub(new THREE.Vector3(...p[0])).cross(new THREE.Vector3(...p[2]).sub(new THREE.Vector3(...p[0]))).normalize();
    const along = new THREE.Vector3(-n.z, 0, n.x);
    if (along.lengthSq() < 1e-4) along.set(1, 0, 0);
    along.normalize();
    const up = new THREE.Vector3().crossVectors(n, along);
    if (up.y < 0) up.negate();
    for (let k = 1; k + 1 < p.length; k++)
      for (const q of [p[0], p[k], p[k + 1]]) {
        const v = new THREE.Vector3(...q);
        out.pos.push(...q);
        out.uv.push(v.dot(along) / 8, v.dot(up) / 10);
        out.col.push(...(material.tint || [1, 1, 1]));
      }
  };
  /** Walls and a flat top on a footprint of [a, b] corners. */
  const prism = (wall, foot, lo, hi, top = wall) => {
    const from = [...[0, 1].map(i => foot.reduce((s, p) => s + p[i], 0) / foot.length), (lo + hi) / 2];
    foot.forEach((p, k) => {
      const q = foot[(k + 1) % foot.length];
      face(wall, [[...p, lo], [...q, lo], [...q, hi], [...p, hi]], from);
    });
    if (top) face(top, foot.map(p => [...p, hi]), from);
  };
  const box = (wall, a0, a1, b0, b1, lo, hi, top) => prism(wall, [[a0, b0], [a1, b0], [a1, b1], [a0, b1]], lo, hi, top);
  /** A pitched roof on a box: its ridge runs along `axis`, from u0 to u1, over v0 to v1. */
  const gable = (axis, roof, wall, u0, u1, v0, v1, eave, ridge, mid = (v0 + v1) / 2) => {
    const P = (u, v, z) => (axis === "a" ? [u, v, z] : [v, u, z]), from = P((u0 + u1) / 2, mid, eave);
    for (const v of [v0, v1]) face(roof, [P(u0, v, eave), P(u1, v, eave), P(u1, mid, ridge), P(u0, mid, ridge)], from);
    for (const u of [u0, u1]) face(wall, [P(u, v0, eave), P(u, v1, eave), P(u, mid, ridge)], from);
  };
  /** A pointed roof: a square one, or with `sides` corners around the middle. */
  const spire = (material, a, b, half, lo, hi, sides = 4) => {
    const r = half / Math.cos(Math.PI / sides);
    const ring = Array.from({length: sides}, (_, k) => [a + r * Math.cos((2 * k + 1) * Math.PI / sides), b + r * Math.sin((2 * k + 1) * Math.PI / sides), lo]);
    ring.forEach((p, k) => face(material, [p, ring[(k + 1) % sides], [a, b, hi]], [a, b, lo]));
  };
  /**
   * A window or door on a wall. `side` is the way the wall faces ("a+", "a-", "b+", "b-"), `plane` where it stands,
   * `u` its middle along the wall. Its head is a pointed arch, or a circle for `round`.
   */
  const opening = (material, side, plane, u, lo, hi, wide, out = 0.04, round = false) => {
    const d = plane + (side[1] === "+" ? out : -out), h = wide / 2, pts = [];
    if (round) for (let k = 0; k < 20; k++) pts.push([u + h * Math.cos(k * Math.PI / 10), (lo + hi) / 2 + h * Math.sin(k * Math.PI / 10)]);
    else {
      // Two arcs from the springing line meet at the point.
      const spring = hi - Math.min(wide * 0.75, hi - lo), rise = hi - spring, r = (h * h + rise * rise) / (2 * h), end = Math.asin(rise / r);
      pts.push([u - h, lo], [u + h, lo]);
      for (let k = 0; k <= 6; k++) pts.push([u + h - r + r * Math.cos(end * k / 6), spring + r * Math.sin(end * k / 6)]);
      for (let k = 5; k >= 0; k--) pts.push([u - h + r - r * Math.cos(end * k / 6), spring + r * Math.sin(end * k / 6)]);
    }
    face(material, pts.map(([v, z]) => (side[0] === "a" ? [d, v, z] : [v, d, z])));
  };
  const group = (name, record) => {
    const g = new THREE.Group();
    g.name = name;
    for (const [material, part] of by) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(part.pos, 3));
      geo.setAttribute("uv", new THREE.Float32BufferAttribute(part.uv, 2));
      geo.setAttribute("color", new THREE.Float32BufferAttribute(part.col, 3));
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, material);
      m.receiveShadow = true;
      m.castShadow = !material.userData.noShadow;
      m.userData = {kind: "structures", starts: [0], records: [record]};
      g.add(m);
    }
    return g;
  };
  return {face, prism, box, gable, spire, opening, group};
}

/**
 * Materials by name. Each is [illustrated colour, records colour, picture]: with a picture, Illustrated uses the
 * walk's own brick, shingles or trim (walls.mjs), tinted by the colour, so a landmark is drawn like its neighbours.
 */
export function paints(THREE, mats, colours, more = {}) {
  const out = {};
  for (const [key, [hex, plain, picture]] of Object.entries(colours)) {
    if (mats && picture) {
      const mat = picture === "brick" ? mats.plain("brick") : mats[picture], c = new THREE.Color(hex);
      out[key] = {mat, tint: [c.r, c.g, c.b]};
    } else out[key] = eraMaterial(new THREE.MeshLambertMaterial({color: mats ? hex : plain, side: THREE.DoubleSide, ...more}));
  }
  return out;
}

/** A window: its frame, and the glass in front of it. */
const windowOn = (S, M) => (side, plane, u, lo, hi, wide, round = false) => {
  S.opening(M.trim, side, plane, u, lo - 0.1, hi + 0.1, wide + 0.2, 0.03, round);
  S.opening(M.glass, side, plane, u, lo, hi, wide, 0.06, round);
};

const scanText = (what, when, id) => `${what}: University of Virginia Library laser scan by Will Rourk and others, ${when} (CC0, https://doi.org/10.18130/V3/${id}), ` +
  "placed on the walk with the USGS lidar.";

// ---------- The Haven ----------

// The front faces Market Street. Its nave, the cross wing near the back, the two towers, and the flat-roofed annex
// to the west. Sizes in metres in the frame below.
const HAVEN = {
  struct: "City BIN 245671", name: "The Haven", replaces: true,
  stand: [15.8, 3], foot: -4.5, // a point just outside the front, and the ground there
  frame: {at: [2244.6, -1904.7], front: 68.5, zero: 490.26},
  top: 14.1, // the tip of the east spire
  nave: {a: [-14.2, 10.6], b: [-3.4, 9.4], eave: 0.6, ridge: 6.75, mid: 3},
  bay: {a: 14.05, b: [0.3, 5.75], eave: 4.5, ridge: 7.1},
  cross: {a: [-11.1, -1.8], b: [-7.4, 13.8], eave: 0.6, ridge: 6.85},
  // [b from, b to, top of the brick, half width of the spire, spire from, spire tip, pinnacle tips]
  towers: [[5.75, 9.5, 9.1, 1.15, 9.1, 14.1, 10.9], [-3.5, 0.3, 6.0, 0.95, 6.0, 11.0, 7.6]],
  towerA: [10.6, 14.3],
  annex: [[-4, 4.4, -20.4, -8.7, 5.65], [-3.6, 3.7, -8.7, -3.4, 5.65], [-13.6, -9, -11.9, -3.4, -1.35]], // [a0, a1, b0, b1, roof]
};

function haven(THREE, S, H, base, mats) {
  const M = paints(THREE, mats, {brick: [0xf3e6dc, 0x9b9da3, "brick"], trim: [0xd8d1c1, 0xaeb0b6, "trim"], roof: [0xb8938a, 0x7c7f87, "roof"],
    spire: [0xc4c0b4, 0xb9bbc0, "roof"], glass: [0x3d4a55, 0x777a80], door: [0xcfa73f, 0x777a80]});
  const {nave, bay, cross, towers, towerA: [t0, t1], annex} = H;

  // Walls and roofs.
  S.box(M.brick, nave.a[0], nave.a[1], ...nave.b, base, nave.eave, null);
  S.gable("a", M.roof, M.brick, ...nave.a, ...nave.b, nave.eave, nave.ridge, nave.mid);
  S.box(M.brick, nave.a[1], bay.a, ...bay.b, base, bay.eave, null);
  S.gable("a", M.roof, M.brick, nave.a[1], bay.a, ...bay.b, bay.eave, bay.ridge);
  S.box(M.brick, ...cross.a, ...cross.b, base, cross.eave, null);
  S.gable("b", M.roof, M.brick, ...cross.b, ...cross.a, cross.eave, cross.ridge);
  for (const [a0, a1, b0, b1, top] of annex) S.box(M.brick, a0, a1, b0, b1, base, top, M.roof);
  for (const [b0, b1, top, half, from, tip, pinnacle] of towers) {
    const a = (t0 + t1) / 2, b = (b0 + b1) / 2;
    S.box(M.brick, t0, t1, b0, b1, base, top, M.trim);
    S.spire(M.spire, a, b, half, from, tip, 4);
    for (const pa of [t0 + 0.4, t1 - 0.4])
      for (const pb of [b0 + 0.4, b1 - 0.4]) S.spire(M.spire, pa, pb, 0.45, top, pinnacle);
  }

  if (!mats) return;
  const win = windowOn(S, M);
  // Stone bands round the towers.
  for (const [b0, b1, top] of towers)
    for (const z of [1.3, 2.7, 5.2, 8.1]) if (z < top) S.box(M.trim, t0 - 0.06, t1 + 0.06, b0 - 0.06, b1 + 0.06, z, z + 0.18, null);
  // The front: the great window, four lancets, the two doors and their steps, and the tower windows.
  win("a+", bay.a, 2.98, 1.3, 4.1, 2.35);
  for (const b of [4.4, 3.4, 2.5, 1.55]) win("a+", bay.a, b, -2.4, -0.45, 0.55);
  for (const [b, hi] of [[7.6, -1.3], [-1.6, -1.7]]) {
    S.opening(M.trim, "a+", t1, b, -3.7, hi + 0.3, 1.8, 0.03);
    S.opening(M.door, "a+", t1, b, -3.7, hi, 1.25, 0.06);
    S.box(M.trim, t1, t1 + 0.8, b - 1.3, b + 1.3, base, -3.75);
    S.box(M.trim, t1 + 0.8, t1 + 1.5, b - 1.3, b + 1.3, base, -4.15);
  }
  for (const b of [8.2, 6.97, -1, -2.2]) win("a+", t1, b, 1.6, 3.2, 0.52);
  for (const b of [8.05, 7.1]) S.opening(M.glass, "a+", t1, b, 5.4, 7, 0.6);
  // The sides of the east tower, and the nave windows on both sides.
  S.opening(M.glass, "b+", towers[0][1], 12.4, -3.2, -1.25, 1.45);
  for (const a of [11.8, 13]) win("b+", towers[0][1], a, 1.4, 3.2, 0.55);
  for (const a of [11.9, 12.85]) S.opening(M.glass, "b+", towers[0][1], a, 5.4, 7, 0.6);
  for (const a of [0.25, 4.4, 8.65]) win("b+", nave.b[1], a, -3.2, -0.2, 1.4);
  for (const a of [4.6, 8.8]) win("b-", nave.b[0], a, -3.2, -0.2, 1.4);
  // The ends of the cross wing.
  win("b+", cross.b[1], -6.45, -3.5, 1.65, 3);
  win("b+", cross.b[1], -6.45, 3.4, 4.4, 1, true);
  win("a-", cross.a[0], 11.5, -3.4, -0.3, 1.2);
  win("a-", cross.a[0], -5.7, -3.4, -0.3, 1.2);
  // The back.
  for (const b of [-1.55, 1.7, 4.05, 7.3]) win("a-", nave.a[0], b, -3.6, -2.1, 0.7);
  for (const b of [-0.15, 5.95]) win("a-", nave.a[0], b, -1, 1.25, 1.05);
  win("a-", nave.a[0], 2.9, 3.7, 4.7, 1, true);
  S.opening(M.glass, "a-", nave.a[0], 2.9, -7.0, -4.85, 1.6);
  // The annex.
  for (const b of [-4.4, -5.9, -7.5]) win("a+", annex[1][1], b, 2.6, 4.3, 0.75);
  for (const b of [-11.5, -14.5, -17.5]) for (const z of [-3.3, 0, 3]) win("a+", annex[0][1], b, z, z + 1.7, 0.85);
}

// ---------- Woolen Mills Chapel ----------

// White boards on a brick basement. In this frame `a` runs away from East Market Street, so the front faces a-.
// A wing runs back on the right, a lower one crosses on the left with a small gable to the front, and an
// eight-sided tower with the spire stands between them.
const CHAPEL = {
  struct: "City BIN 242249", name: "Woolen Mills Chapel", replaces: true,
  stand: [-3.6, 5], foot: -7.25,
  frame: {at: [9461.2, -5362.1], front: 41, zero: 364.64},
  top: 9.4, // the tip of the spire, under its finial
  floor: -7.25, // where the boards meet the brick basement
  right: {a: [-1.4, 11.2], b: [0.9, 9.1], eave: -2.55, ridge: 1.8},
  left: {a: [1.5, 8.5], b: [-9.4, 4], eave: -2.3, ridge: 1.15},
  bay: {a: [-0.7, 4], b: [-9.25, -4.2], eave: -2.4, ridge: 0.1},
  porch: {a: [-2.35, -1.4], b: [3.25, 7.1], eave: -5.2, ridge: -2.3},
  tower: {a: -1.9, b: 1.6, half: 1.5, eave: -2.3, belfry: 0.35, gable: 2},
  chimney: {a: 5.6, b: -3.8, half: 0.32, top: 1.5},
};

function chapel(THREE, S, C, base, mats) {
  const M = paints(THREE, mats, {boards: [0xeceae2, 0xaeb0b6, "trim"], brick: [0xf3e6dc, 0x9b9da3, "brick"], tin: [0xbda9a8, 0x7c7f87, "roof"],
    slate: [0x8d8a94, 0x7c7f87, "roof"], spire: [0xa29da6, 0xb9bbc0, "roof"], trim: [0xf3f1ea, 0xc4c6cc, "trim"],
    glass: [0x5b6670, 0x777a80], dark: [0x26372f, 0x777a80]});
  const {floor, right, left, bay, porch, tower, chimney} = C;
  const walls = (a, b, eave) => {
    S.box(M.brick, ...a, ...b, base, floor, null);
    S.box(M.boards, ...a, ...b, floor, eave, null);
  };
  for (const w of [right, left, bay]) walls(w.a, w.b, w.eave);
  S.gable("a", M.tin, M.boards, ...right.a, ...right.b, right.eave, right.ridge);
  S.gable("b", M.tin, M.boards, ...left.b, ...left.a, left.eave, left.ridge);
  S.gable("a", M.tin, M.boards, ...bay.a, ...bay.b, bay.eave, bay.ridge);
  walls(porch.a, porch.b, porch.eave);
  S.gable("a", M.tin, M.boards, ...porch.a, ...porch.b, porch.eave, porch.ridge);
  const {a, b, half} = tower, ring = (r, z) => Array.from({length: 8}, (_, k) => {
    const t = (2 * k + 1) * Math.PI / 8;
    return [a + r * Math.cos(t) / Math.cos(Math.PI / 8), b + r * Math.sin(t) / Math.cos(Math.PI / 8), z];
  });
  S.prism(M.brick, ring(half, 0).map(p => [p[0], p[1]]), base, floor, null);
  S.prism(M.boards, ring(half, 0).map(p => [p[0], p[1]]), floor, tower.eave, null);
  // The belfry stands on a skirt that flares over the boards.
  const skirt = ring(half + 0.15, tower.eave), foot = ring(half - 0.12, tower.eave + 0.45);
  skirt.forEach((p, k) => S.face(M.slate, [p, skirt[(k + 1) % 8], foot[(k + 1) % 8], foot[k]]));
  S.prism(M.slate, ring(half - 0.12, 0).map(p => [p[0], p[1]]), tower.eave + 0.45, tower.belfry, M.slate);
  S.spire(M.spire, a, b, half - 0.2, tower.belfry, C.top, 8);
  // A small gable on each of the four faces that look square.
  for (const [da, db] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
    const d = half - 0.1, w = 0.5, at = (out, across, z) => [a + da * out - db * across, b + db * out + da * across, z];
    S.face(M.trim, [at(d, -w, tower.belfry), at(d, w, tower.belfry), at(d, 0, tower.gable)]);
    for (const s of [-w, w]) S.face(M.slate, [at(d, s, tower.belfry), at(d, 0, tower.gable), at(d - 0.8, 0, tower.gable)]);
  }
  S.box(M.brick, chimney.a - chimney.half, chimney.a + chimney.half, chimney.b - chimney.half, chimney.b + chimney.half, left.eave, chimney.top);

  if (!mats) return;
  const win = (side, plane, u, lo, hi, wide) => {
    S.opening(M.dark, side, plane, u, lo - 0.12, hi + 0.14, wide + 0.26, 0.03);
    S.opening(M.glass, side, plane, u, lo, hi, wide, 0.06);
  };
  // The front: the two doors, the windows between them, the tall lancets and louvres of the tower.
  const door = (plane, u, lo, hi, wide) => {
    S.opening(M.trim, "a-", plane, u, lo, hi + 0.15, wide + 0.3, 0.03);
    S.opening(M.dark, "a-", plane, u, lo, hi, wide, 0.06);
  };
  door(porch.a[0], 5.1, floor, -4, 1.8);
  door(bay.a[0], -6.9, floor, -3.3, 1.75);
  S.opening(M.dark, "a-", bay.a[0], -6.8, -1.7, -0.95, 0.45);
  for (const u of [-2.9, -1]) win("a-", left.a[0], u, -6.2, -3.35, 1);
  for (const u of [1.05, 2.15]) S.opening(M.dark, "a-", a - half, u, -6.4, -3.5, 0.55);
  for (const u of [0.95, 1.6, 2.25]) S.opening(M.trim, "a-", a - half + 0.12, u, -1.4, -0.05, 0.5);
  // The sides and the back.
  for (const u of [2.75, 4.9, 7]) win("b-", left.b[0], u, -6.1, -3.35, 1.2);
  S.opening(M.dark, "b-", left.b[0], 5, -1.65, -0.7, 0.55);
  for (const u of [0.6, 4.85, 9.05]) win("b+", right.b[1], u, -6.1, -3.3, 1.15);
  for (const u of [-0.8, -2.7, -6.1, -8]) win("a+", left.a[1], u, -6.1, -3.3, 1.05);
  // The basement.
  for (const [u, lo, wide] of [[4.9, -8.7, 1], [9.3, -9.5, 0.9]]) {
    S.box(M.trim, u - wide / 2, u + wide / 2, right.b[1], right.b[1] + 0.06, lo, -7.4, M.trim);
  }
  for (const [u, lo] of [[-2.3, -9.5], [-5.9, -8.75]]) {
    S.box(M.trim, left.a[1], left.a[1] + 0.06, u - 0.5, u + 0.5, lo, -7.4, M.trim);
  }
}

// ---------- McIntire Amphitheatre ----------

// The curved seats: the lawn's edge, then eight stone steps and the wall behind them, round one middle. The stage
// building keeps its mapped outline. `front` is the way the middle of the seats lies from their centre.
const AMPHITHEATRE = {
  struct: "OpenStreetMap way/44528583", name: "McIntire Amphitheatre",
  frame: {at: [-4747.6, -1099.9], front: 64.52, zero: 133.97},
  top: 126.8, // the wall behind the seats
  lawn: 123.0, // the lawn at the foot of the seats
  // Radius of each step's face, and the top of each: the last is the wall, from radii[8] to radii[9].
  radii: [27.97, 28.75, 29.46, 30.24, 31.02, 31.76, 32.53, 33.02, 33.45],
  tops: [123.62, 123.98, 124.36, 124.73, 125.1, 125.48, 125.86, 126.8],
  half: 98, // degrees of arc to either side of the middle
};

function amphitheatre(THREE, S, A, base, mats) {
  const M = paints(THREE, mats, {stone: [0xbcb3a2, 0x9b9da3], tread: [0xcfc8b8, 0xaeb0b6], wall: [0xf3e6dc, 0x9b9da3, "brick"]});
  const N = 64, turn = k => (-A.half + 2 * A.half * k / N) * DEG;
  const P = (r, t, z) => [r * Math.cos(t), -r * Math.sin(t), z];
  A.tops.forEach((top, i) => {
    const r0 = A.radii[i], r1 = A.radii[i + 1], side = i === A.tops.length - 1 ? M.wall : M.stone;
    for (let k = 0; k < N; k++) {
      const s = turn(k), t = turn(k + 1);
      S.face(side, [P(r0, s, base), P(r0, t, base), P(r0, t, top), P(r0, s, top)]);
      S.face(M.tread, [P(r0, s, top), P(r0, t, top), P(r1, t, top), P(r1, s, top)]);
    }
    for (const t of [turn(0), turn(N)]) S.face(side, [P(r0, t, base), P(r1, t, base), P(r1, t, top), P(r0, t, top)]);
  });
  const end = A.radii[A.radii.length - 1];
  for (let k = 0; k < N; k++) S.face(M.wall, [P(end, turn(k), base), P(end, turn(k + 1), base), P(end, turn(k + 1), A.top), P(end, turn(k), A.top)]);
}

/**
 * The ground is the USGS survey every 25 ft, too coarse to follow steps under 3 ft apart: it would bury the lower
 * ones. These posts round the seats are held lower, worked out by build/landmark_scans.py so that the drawn ground
 * stays below the foot of every step while the lawn dips by about a foot at most. [east ft, north ft, height ft]
 */
export const POSTS = [
  [-4675, -1050, 536.8], [-4700, -1025, 536.8], [-4725, -1025, 537.2], [-4775, -1025, 537.4], [-4825, -1075, 537.3],
  [-4675, -1025, 536.8], [-4675, -1150, 536.7], [-4650, -1100, 537.4], [-4650, -1075, 537.4], [-4800, -1025, 536.4],
  [-4825, -1050, 536.7], [-4725, -1000, 537.4], [-4750, -1000, 537.4], [-4650, -1125, 537.4], [-4650, -1050, 537.4],
  [-4700, -1000, 537.6], [-4775, -1000, 537.4], [-4850, -1075, 537.6], [-4650, -1150, 538.6], [-4650, -1025, 540.6],
  [-4675, -1000, 541.2], [-4825, -1025, 540.5],
  ...stadiumPosts(),
];

// ---------- in the walk ----------

const LIST = [
  {...HAVEN, draw: haven, when: "9 October 2024", id: "RU30B5", what: "Walls, roofs, towers and spires",
    note: "From the ground at the front to the tip of the east spire, measured.",
    illustration: "Colours, windows, doors, steps and stone bands. Their places were read by eye from pictures of the scan."},
  {...CHAPEL, draw: chapel, when: "29 May 2025", id: "5YHLJK", what: "Walls, roofs, the tower and its spire, and the chimney",
    note: "From the ground at the front to the tip of the spire, without its finial, measured.",
    illustration: "Colours, windows and doors. Their places were read by eye from pictures of the scan."},
  {...MONTICELLO, draw: monticello,
    text: "Shape: Historic American Buildings Survey, measured drawings HABS VA-241, National Park Service, 1989 to 1992 (Library of Congress, no known restrictions), placed on the walk with the USGS lidar of 2024.",
    about: "Thomas Jefferson's home, on a plantation where more than 400 people were enslaved in his lifetime, as the Thomas Jefferson Foundation counts them. They worked in the rooms under the two terraces and along Mulberry Row.",
    note: "From the lawn at the East Front to the top of the dome, from the measured drawings.",
    illustration: "Colours, and the pattern of the railings. Windows and doors stand where the drawings have them."},
  {...STADIUM, draw: stadium,
    text: "Shape: heights from the USGS lidar of 2015 (public domain), along the aisles that OpenStreetMap maps. Work done since 2015 is not in it.",
    note: "From the field to the rail at the top of the upper deck, measured.",
    illustration: "Colours, the number of rows, what is under the upper deck, the posts of the colonnade, and the lines and goal posts on the field."},
  ...LAWN,
  ...HALLS,
  ...ARENAS, COURTHOUSE, ...OLD_HOUSES,
  ...RANGES,
  {...TENT, draw: tent,
    text: "Shape: heights of the cloth and the arch from the USGS lidar of 2024 (public domain), inside the City's outline.",
    note: "From the ground under the tent to the top of the steel arch, measured.",
    illustration: "Colours, the thin bars of the arch, the poles at the edge, and the stage."},
  {...AMPHITHEATRE, draw: amphitheatre, when: "May and June 2019", id: "K0BUXJ", what: "The curved stone seats and the wall behind them",
    illustration: "The colours of the amphitheatre’s seats and wall."},
];
export const SCANNED = new Map(LIST.map(l => [l.struct, l]));
/** Buildings that are part of a landmark's drawing, so they are not drawn or listed again. */
export const COVERED = new Set(LIST.flatMap(l => l.covers || []));
const unit = L => L.unit || METRE;

/** Feet from the ground in front to the top, for a landmark that replaces its building. */
export function landmarkHeight(L, ground) {
  return Math.round(L.frame.zero + unit(L) * L.top - ground(...frame(L.frame, unit(L)).xy(...L.stand)));
}

/** `mats` are the walk's wall materials (walls.mjs) in Illustrated, and null in Geometry. */
export function landmarkGroup(THREE, L, record, ground, mats) {
  const at = frame(L.frame, unit(L)), S = shapes(THREE, at);
  // Walls and steps go down to a little under the lowest ground round them.
  let low = Infinity;
  const reach = L.reach || (L.replaces ? 22 : 35), step = L.reach ? 10 : 3;
  for (let a = -reach; a <= reach; a += step) for (let b = -reach; b <= reach; b += step) if (L.reach || Math.hypot(a, b) < reach) low = Math.min(low, ground(...at.xy(a, b)));
  L.draw(THREE, S, L, at.up(low) - 0.5, mats, paints);
  record.name = L.name;
  record.measured = {text: L.text || scanText(L.what, `scanned ${L.when}`, L.id)};
  if (L.about) record.measured.about = L.about;
  if (L.byHand) record.measured.byHand = L.byHand;
  if (L.replaces) Object.assign(record.measured, {height: landmarkHeight(L, ground), note: L.note});
  if (mats && !String(record.illustration || "").includes(L.illustration)) record.illustration = [L.replaces ? "" : record.illustration, L.illustration].filter(Boolean).join(" ");
  return S.group(L.name, record);
}

/** What has moved from under a landmark, as sentences (tools/floors.mjs). `rows` are the tile rows, `ground` with POSTS. */
export function landmarkFaults(rows, ground) {
  const faults = [];
  for (const L of SCANNED.values()) {
    const at = frame(L.frame, unit(L)), b = rows.find(r => r[1] === L.struct);
    if (!b) {
      faults.push(`${L.name}: no building ${L.struct}`);
      continue;
    }
    const ring = b[5][0][0], mid = [0, 1].map(i => ring.filter((_, k) => k % 2 === i).reduce((s, v) => s + v, 0) * 2 / ring.length / 10);
    const away = Math.hypot(mid[0] - L.frame.at[0], mid[1] - L.frame.at[1]);
    if (away > 100) faults.push(`${L.name}: its building is ${Math.round(away)} ft from where it was measured`);
    if (L.replaces) {
      const off = ground(...at.xy(...L.stand)) - (L.frame.zero + unit(L) * L.foot);
      if (Math.abs(off) > 4) faults.push(`${L.name}: the ground at its front is ${off.toFixed(1)} ft from the measured ground`);
      continue;
    }
    let over = 0, under = 0;
    for (let off = -L.half; off <= L.half; off += 1) {
      const t = -off * DEG, xy = r => at.xy(r * Math.cos(t), r * Math.sin(t));
      L.tops.forEach((top, i) => {
        const mid = (L.radii[i] + L.radii[i + 1]) / 2;
        over = Math.max(over, ground(...xy(mid)) - (L.frame.zero + METRE * top));
      });
      under = Math.max(under, L.frame.zero + METRE * L.lawn - ground(...xy(L.radii[0] - 2)));
    }
    if (over > 0) faults.push(`${L.name}: the ground covers a step by ${over.toFixed(1)} ft`);
    if (under > 2) faults.push(`${L.name}: the lawn is ${under.toFixed(1)} ft under the foot of the steps`);
  }
  return faults;
}
