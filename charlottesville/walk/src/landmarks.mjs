// One landmark drawn from measurements: the Rotunda of the University of Virginia.
//
// Shape and sizes: the University of Virginia Library's laser scan of 2019 to 2021 (CC0,
// https://doi.org/10.18130/V3/C1HNCH), read by build/rotunda_scan.py. The scan was made from the ground and from
// inside, so the outside of the dome, the porch roofs and where the building stands come from the 2015 USGS lidar.
// Outline of the terraces: OpenStreetMap relation 4809573. Measurements are in metres as (along, across, up):
// along runs north, across runs west, up is from the porch floor.
// Illustration, in Illustrated mode only: colours, glazing, capitals, the number of steps, and the side of the
// drum that the scan sample does not show (the windows there follow the spacing of the others).
//
// Interface: rotunda(THREE, record, ground, illustrated) -> Group; notched(b) -> its structure row, as measured
import {eraMaterial} from "./time.mjs";

export const ROTUNDA = "OpenStreetMap relation/4809573";
const FT = 3.280833, AT = [-4061.6, -347.4], NORTH = 66.4 * Math.PI / 180, FLOOR = 178.9; // FLOOR: metres above sea level, NAVD88
const N = [Math.cos(NORTH), Math.sin(NORTH)], W = [-N[1], N[0]];
const R = 11.8, COLUMNS = [-6.82, -4.09, -1.36, 1.36, 4.09, 6.82];
const P = (along, across) => [AT[0] + FT * (N[0] * along + W[0] * across), AT[1] + FT * (N[1] * along + W[1] * across)];
// The dome's seven steps, as [radius, top], then the smooth cap, a sphere cut off at the skylight.
const STEPS = [[10.55, 15.84], [10, 16.29], [9.55, 16.62], [9.05, 17.02], [8.65, 17.4], [8.2, 17.83], [7.7, 18.19]];
const CAP = {centre: 8.62, radius: 11.93, from: 7, to: 2.65}, SKYLIGHT = {rim: 20.8, tip: 21.7};
// Each porch: side it faces, front column row, further side columns, roof ridge, and flights of steps as
// [along from, along to, up from, up to, half width].
const PORCHES = [
  {s: -1, row: 19.7, sides: [16.97, 14.2], ridge: 13.86, deck: 20.73, flights: [[20.73, 25.6, 0, -2.6, 7.8]]},
  {s: 1, row: 15.12, sides: [], ridge: 13.72, deck: 16.2, flights: [[17, 22.7, -0.75, -4, 7.4], [27, 32.2, -4.1, -7.2, 7.4]]},
];
export const HEIGHT_FT = Math.round((SKYLIGHT.tip + 2.6) * FT); // from the Lawn at the foot of the south steps

/** The terraces at their measured height, with the opening for the north steps cut into the north side of their outline. */
export function notched(b) {
  const ring = b[5][0][0], out = [], across = p => (p[0] - AT[0]) * W[0] / FT + (p[1] - AT[1]) * W[1] / FT;
  for (let k = 0; k < ring.length; k += 2) {
    out.push(ring[k], ring[k + 1]);
    if (k + 3 >= ring.length) break;
    const p = [ring[k] / 10, ring[k + 1] / 10], q = [ring[k + 2] / 10, ring[k + 3] / 10], bp = across(p), bq = across(q);
    const along = ((p[0] + q[0]) / 2 - AT[0]) * N[0] + ((p[1] + q[1]) / 2 - AT[1]) * N[1];
    if (along < 50 || bp * bq > 0) continue;
    const at = c => p.map((v, i) => v + (q[i] - v) * (bp - c) / (bp - bq)), side = 7.4 * Math.sign(bp);
    for (const [x, y] of [at(side), P(16.2, side), P(16.2, -side), at(-side)]) out.push(Math.round(x * 10), Math.round(y * 10));
  }
  const row = b.slice();
  row.top = FLOOR * FT; // the terraces are level with the porch floor in the scan and the lidar
  row[5] = [[out, ...b[5][0].slice(1)], ...b[5].slice(1)];
  return row;
}

export function rotunda(THREE, record, ground, illustrated) {
  const group = new THREE.Group();
  group.name = "The Rotunda";
  const paint = (hex, plain) => eraMaterial(new THREE.MeshLambertMaterial({color: illustrated ? hex : plain, side: THREE.DoubleSide}));
  const brick = paint(0x8f5644, 0x9b9da3), white = paint(0xf1eee4, 0xaeb0b6), dome = paint(0xe9e7df, 0xb9bbc0), glass = paint(0x3d4a55, 0x777a80);
  const add = (geometry, material, along, across, up, turn = 0) => {
    const m = new THREE.Mesh(geometry, material), [x, y] = P(along, across);
    m.position.set(x, (FLOOR + up) * FT, -y);
    m.rotation.y = turn;
    m.scale.setScalar(FT);
    m.castShadow = m.receiveShadow = true;
    m.userData.landmark = true; // no year on the City's records (time.mjs)
    group.add(m);
    return m;
  };
  const facing = t => Math.PI / 2 + NORTH + t; // turns a shape's front (+z) to the direction t, measured from north towards west
  const ring = (r, from, to, mat, r2 = r) => add(new THREE.CylinderGeometry(r2, r, to - from, 96), mat, 0, 0, (from + to) / 2);
  const box = (along, across, up, long, wide, high, mat) => add(new THREE.BoxGeometry(wide, high, long), mat, along, across, up, facing(0));

  // The drum: brick wall, the band that carries on round from the porches, and the top cornice.
  ring(11.86, -4.2, -0.75, brick);
  ring(R, -0.75, 14.5, brick);
  ring(11.92, -0.75, 0, white);
  ring(11.95, 8.5, 10, white);
  ring(12.05, 10, 10.6, white, 12.56);
  ring(11.95, 13.75, 14.25, white);
  ring(12.15, 14.25, 14.96, white, 12.45);
  let low = 14.9;
  for (const [r, top] of STEPS) {
    ring(r, low, top, dome);
    low = top;
  }
  const a0 = Math.asin(CAP.to / CAP.radius), a1 = Math.asin(CAP.from / CAP.radius);
  add(new THREE.SphereGeometry(CAP.radius, 96, 16, 0, Math.PI * 2, a0, a1 - a0), dome, 0, 0, CAP.centre);
  ring(CAP.to, SKYLIGHT.rim - 0.75, SKYLIGHT.rim, white);
  ring(CAP.to, SKYLIGHT.rim, SKYLIGHT.tip, glass, 0.05);

  // Windows round the drum: five on each side, on three floors, 18 degrees apart.
  const opening = (along, across, t, from, to, wide, arch) => {
    const place = (g, mat) => add(g, mat, along, across, 0, facing(t));
    const shape = (w, lo, hi, depth) => {
      const s = new THREE.Shape(), h = w / 2;
      s.moveTo(-h, lo).lineTo(h, lo).lineTo(h, arch ? hi - h : hi);
      if (arch) s.absarc(0, hi - h, h, 0, Math.PI, false);
      s.lineTo(-h, arch ? hi - h : hi);
      const g = new THREE.ExtrudeGeometry(s, {depth, bevelEnabled: false, curveSegments: 16});
      return g.translate(0, 0, -depth / 2);
    };
    place(shape(wide, from, to, 0.24), white);
    place(shape(wide - 0.44, from + 0.2, to - 0.22, 0.32), glass);
  };
  if (illustrated)
    for (const side of [-1, 1])
      for (const deg of [53.3, 71.6, 89.9, 108.2, 126.5])
        for (const [from, to, wide] of [[-2.9, -0.95, 1.6], [0.75, 4.25, 1.75], [5.4, 8.05, 1.65]]) {
          const t = side * deg * Math.PI / 180;
          opening(R * Math.cos(t), R * Math.sin(t), t, from, to, wide);
        }

  // The porches: Corinthian columns under a pediment. The south one, on the Lawn, is deeper than the north one.
  const chevron = (half, rise, inner) => {
    const s = new THREE.Shape([[-half, 0], [half, 0], [0, rise]].map(p => new THREE.Vector2(...p)));
    if (inner) s.holes.push(new THREE.Path([[-inner * half, 0.35], [0, rise * inner + 0.05], [inner * half, 0.35]].map(p => new THREE.Vector2(...p))));
    return s;
  };
  for (const {s, row, sides, ridge, deck, flights} of PORCHES) {
    const face = row + 0.5, eave = 10.5, turn = facing(s < 0 ? Math.PI : 0);
    const span = (from, to, half, lo, hi, mat) => box(s * (from + to) / 2, 0, (lo + hi) / 2, to - from, 2 * half, hi - lo, mat);
    span(8.5, 11.79, 7.33, -4.2, eave, brick);
    span(11, deck, 7.8, -4.2, -0.35, brick);
    span(11, deck, 7.8, -0.35, 0, white);
    for (const across of COLUMNS)
      for (const along of Math.abs(across) > 6 ? [row, ...sides] : [row]) {
        const c = (g, up) => add(g, white, s * along, across, up, turn);
        c(new THREE.BoxGeometry(1.36, 0.2, 1.36), 0.1);
        c(new THREE.CylinderGeometry(0.5, 0.62, 0.25, 24), 0.32);
        c(new THREE.CylinderGeometry(0.43, 0.476, 7.4, 24), 4.12);
        c(new THREE.CylinderGeometry(0.72, 0.43, 0.68, 24), 8.14);
        c(new THREE.BoxGeometry(1.35, 0.14, 1.35), 8.53);
      }
    span(11.7, face, 7.33, 8.6, 10, white);
    span(11.7, face + 0.7, 8.1, 10, eave, white);
    const roof = (shape, from, to) => add(new THREE.ExtrudeGeometry(shape, {depth: to - from, bevelEnabled: false}), white, s * from, 0, eave, turn);
    roof(chevron(8.35, ridge - eave), 9.5, face);
    roof(chevron(8.35, ridge - eave, 0.86), face, face + 0.75);
    if (illustrated) {
      const wall = s * 11.79, t = s < 0 ? Math.PI : 0;
      for (const across of [-3.72, 3.72]) opening(wall, across, t, 0.75, 4.4, 1.75);
      for (const across of [-3.72, 0, 3.72]) opening(wall, across, t, 5.4, 8.1, 1.55);
      if (s > 0) opening(wall, 0, t, 0, 4.9, 2.4, true);
      else opening(wall, 0, t, 0, 4.4, 2.4);
    }
    // The landing above the north steps sits a little below the porch floor.
    if (s > 0) span(deck, 17, 7.4, -4.2, -0.75, white);
    for (const [from, to, hi, lo, half] of flights) {
      const n = Math.round((hi - lo) / 0.165), tread = (to - from) / n;
      for (let k = 0; k < n; k++) span(from + k * tread, from + (k + 1) * tread, half, lo - 1.2, hi - (k + 1) * (hi - lo) / n, white);
    }
    if (s > 0) span(22.7, 27, 7.4, -6, -4, white);
  }

  record.measured = {height: HEIGHT_FT, text: "Drum, dome, porches, columns, windows and outside steps: University of Virginia Library laser scan, 2019 to 2021 (CC0), " +
    "with the outside of the dome, the porch roofs and the position from the 2015 USGS lidar. The terraces keep the mapped outline."};
  if (illustrated) record.illustration += " On the Rotunda itself, only the colours, glass, column capitals, number of steps and the middle of each side of the drum are illustration.";
  for (const m of group.children) m.userData = {kind: "structures", starts: [0], records: [record]};
  return group;
}
