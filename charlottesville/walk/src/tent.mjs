// The tent of the Ting Pavilion, at the east end of the Downtown Mall. The cloth, the edge and the steel arch over it have
// the shape that the USGS lidar of 2024 measured, about one point in every square foot (build/tent.py, tent-sizes.mjs).
// Illustration, in Illustrated only: the bars between the tubes of the arch, the poles at the edge, the stage, and colours.
//
// scanned.mjs puts it in the walk. Interface: TENT (its frame and sizes); tent(THREE, S, L, base, mats, paints)
import {SIZES} from "./tent-sizes.mjs";

const [CX, CY, PEAK] = SIZES.mid, ZERO = 459;
const P = (x, y, z) => [x - CX, CY - y, z - ZERO];

export const TENT = {
  struct: "City BIN 4397341", name: "Ting Pavilion", replaces: true, unit: 1,
  stand: [0, 0], foot: 0, reach: 110,
  frame: {at: [CX, CY], front: 0, zero: ZERO},
  top: Math.max(...SIZES.arch.map(a => a[2])) - ZERO,
};

export function tent(THREE, S, L, base, mats, paints) {
  const {face, prism} = S, {rim, cloth, arch, half} = SIZES, n = rim.length, steps = cloth[0].length;
  // The cloth lets some daylight through, so its underside is not dark.
  const {cloth: white} = paints(THREE, mats, {cloth: [0xf1f0ea, 0xaeb0b6]}, {emissive: mats ? 0x4a4a46 : 0});
  const M = paints(THREE, mats, {steel: [0xd9dadb, 0x8f9298], deck: [0x4b4540, 0x7c7f87], drape: [0x1f2125, 0x7c7f87], stone: [0xa79d8e, 0x9b9da3]});
  const at = (k, j) => (j ? P(CX + (rim[k][0] - CX) * j / steps, CY + (rim[k][1] - CY) * j / steps, cloth[k][j - 1]) : P(CX, CY, PEAK));
  // A thin sheet draws fine lines of its own shadow on itself, so an unseen copy a foot lower throws the shadow for it.
  (white.mat || white).userData.noShadow = true;
  const unseen = new THREE.MeshBasicMaterial({colorWrite: false, depthWrite: false, side: THREE.DoubleSide});
  const lower = p => [p[0], p[1], p[2] - 1];
  rim.forEach((_, k) => {
    const next = (k + 1) % n;
    for (let j = 0; j < steps; j++) {
      const [a, b, c, d] = [at(k, j), at(k, j + 1), at(next, j + 1), at(next, j)];
      for (const f of j ? [[a, b, c], [a, c, d]] : [[a, b, c]]) { face(white, f); face(unseen, f.map(lower)); }
    }
  });

  /** A tube between two points, with four sides. */
  const tube = (p, q, r) => {
    const d = new THREE.Vector3(...q).sub(new THREE.Vector3(...p)).normalize(), u = new THREE.Vector3(0, 0, 1).cross(d);
    if (u.lengthSq() < 0.01) u.set(1, 0, 0);
    u.normalize();
    const v = d.clone().cross(u), ring = o => [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([s, t]) => [0, 1, 2].map(i => o[i] + r * (s * u.getComponent(i) + t * v.getComponent(i))));
    const [a, b] = [ring(p), ring(q)];
    for (let k = 0; k < 4; k++) face(M.steel, [a[k], b[k], b[(k + 1) % 4], a[(k + 1) % 4]], [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2]);
  };
  // The arch: two tubes on top, and one under them. Its feet go down to the ground.
  const places = arch.map(([x, y, z]) => ({l: P(x - half + 0.6, y, z - 0.5), r: P(x + half - 0.6, y, z - 0.5), m: P(x, y, z - 7.5)}));
  places.slice(1).forEach((q, k) => {
    const p = places[k];
    for (const s of ["l", "r", "m"]) tube(p[s], q[s], 0.45);
    if (!mats) return;
    tube(q.l, q.r, 0.2);
    tube(k % 2 ? p.l : p.r, k % 2 ? q.r : q.l, 0.2);
    for (const s of ["l", "r"]) { tube(p[s], q.m, 0.2); tube(p.m, q[s], 0.2); }
  });
  for (const [e, s] of [[places[0], places[1]], [places.at(-1), places.at(-2)]]) {
    const run = Math.sign(e.m[1] - s.m[1]), foot = [e.m[0], e.m[1] + run * 7, base + 2];
    for (const k of ["l", "r", "m"]) tube(e[k], foot, 0.45);
  }
  if (!mats) return;

  // A pole under each tip of the edge, leaning out a little.
  rim.forEach(([x, y], k) => {
    const [p, q] = [rim[(k + n - 1) % n], rim[(k + 1) % n]], a = Math.atan2(p[1] - y, p[0] - x), b = Math.atan2(q[1] - y, q[0] - x);
    let turn = Math.abs(a - b); if (turn > Math.PI) turn = 2 * Math.PI - turn;
    const out = Math.hypot(x - CX, y - CY);
    if (turn > 2.45 || out < Math.hypot(p[0] - CX, p[1] - CY) - 0.5 || out < Math.hypot(q[0] - CX, q[1] - CY) - 0.5) return;
    const u = [(x - CX) / out, (y - CY) / out], z = cloth[k][steps - 1];
    tube(P(x, y, z + 1.5), P(x + 3 * u[0], y + 3 * u[1], ZERO + base), 0.4);
  });
  // The stage at the low end, under the east side, with a dark cloth behind it.
  const box = (m, x0, x1, y0, y1, lo, hi) => prism(m, [P(x0, y0, 0), P(x1, y0, 0), P(x1, y1, 0), P(x0, y1, 0)].map(q => q.slice(0, 2)), lo, hi);
  box(M.deck, 3704, 3746, -2714, -2646, base, 1.5);
  box(M.drape, 3744.5, 3745.5, -2712, -2648, 1.5, 24);
}
