// Five old buildings, drawn from the measured drawings of the Historic American Buildings Survey (in the public domain):
// Inge's Store on West Main Street (HABS VA-1015, 1979), the filling station at Fry's Spring (HABS VA-1021, 1981), the
// Carter-Gilmer House (HABS VA-1079, 1982) and the Farm (HABS VA-1335, 1993) on East Jefferson Street, and the old
// county jail north of Court Square (HABS VA-1349, 1996), which has no outline of its own in the City's records.
//
// Measured: walls, roofs, parapets, chimneys, porches, windows and doors, from the drawings. Additions made since, and
// parts that the drawings leave out, are plain blocks with heights from the USGS lidar of 2015 or 2024. The drawings
// fit the lidar within about 1.5 ft. Illustration, left out of Records: colours, shutters where the drawings show none,
// and the doors of the garage. Later changes to a shopfront are not known here, so the cards give the year of the survey.
//
// Sizes are in feet from the middle of the front wall, as (a, b, up): a runs out of the front, b to its right as it
// looks out, and up is from the floor at the front door, or from the ground. Interface: OLD_HOUSES (scanned.mjs)
import {turned} from "./halls.mjs";
import {kit, materials} from "./lawn.mjs";

/** A roof that slopes on four sides: its ridge runs from r0 to r1 along a, or along b when `across`. */
function hip(S, m, a0, a1, b0, b1, eave, ridge, r0, r1, across = false) {
  if (across) {
    const turn = ([b, a, z]) => [a, b, z];
    return hip({face: (m, corners, from) => S.face(m, corners.map(turn), turn(from))}, m, b0, b1, a0, a1, eave, ridge, Math.min(r0, r1), Math.max(r0, r1));
  }
  const mid = (b0 + b1) / 2, from = [(a0 + a1) / 2, mid, eave - 1];
  for (const b of [b0, b1]) S.face(m, [[a0, b, eave], [a1, b, eave], [r1, mid, ridge], [r0, mid, ridge]], from);
  S.face(m, [[a0, b0, eave], [a0, b1, eave], [r0, mid, ridge]], from);
  S.face(m, [[a1, b0, eave], [a1, b1, eave], [r1, mid, ridge]], from);
}

/** A block under one slope: z0 at a0 and z1 at a1, or along b when `across`. */
function shed(S, wall, roof, a0, a1, b0, b1, base, z0, z1, across = false) {
  const z = (a, b) => z0 + (z1 - z0) * (across ? (b - b0) / (b1 - b0) : (a - a0) / (a1 - a0)), at = (a, b, up) => [a, b, up ?? z(a, b)];
  const corners = [[a0, b0], [a1, b0], [a1, b1], [a0, b1]], from = [(a0 + a1) / 2, (b0 + b1) / 2, base];
  corners.forEach((p, k) => { const q = corners[(k + 1) % 4]; S.face(wall, [at(...p, base), at(...q, base), at(...q), at(...p)], from); });
  S.face(roof, corners.map(p => at(...p)), from);
}

const circle = (r, z, n = 20) => Array.from({length: n}, (_, k) => [r * Math.cos(2 * Math.PI * k / n), z + r * Math.sin(2 * Math.PI * k / n)]);
const rect = (h, z0, z1) => [[-h, z0], [h, z0], [h, z1], [-h, z1]];
const plain = {shut: false};

// ---------- Inge's Store ----------

const INGE = {name: "Inge's Store", struct: "City BIN 245331", front: 252.8, zero: 486.5};

function inge(THREE, S, L, base, mats, paints) {
  const M = materials(THREE, mats, paints, 0x7f8b86), K = kit(S, M, base, mats), {box, face} = S, H = 23, D = 23.9, R = -D / 2;
  // The store of 1820: two storeys of brick, with stepped gables.
  box(M.brick, -D, 0, -H, H, base, 17, null);
  K.slab(M.brick, -D - 0.4, 0.4, -H + 0.8, H - 0.8, 17, 18, null);
  S.gable("b", M.roof, M.brick, -H + 0.9, H - 0.9, -D - 0.5, 0.5, 18, L.top - 3.7);
  const step = (b, a0, a1, z) => { box(M.brick, a0, a1, b - 0.45, b + 0.45, 16.6, z - 0.3, null); K.slab(M.brick, a0 - 0.15, a1 + 0.15, b - 0.6, b + 0.6, z - 0.3, z); };
  step(H - 0.45, -24.5, 0.5, 22.1); step(H - 0.45, -19.3, -4.5, 24.6); step(H - 0.45, -14.3, -9.5, 27.6);
  step(-H + 0.45, -16.9, 0.5, 22.4); step(-H + 0.45, -16.9, -3.2, 24.6);
  box(M.brick, -9.7, -6.7, -H - 1.8, -H + 0.4, 18, 27.5, M.stone);
  box(M.brick, -10.2, -6.3, -H - 1.8, -H, base, 18, null);
  box(M.brick, R - 1.5, R + 1.5, 4, 6.3, 21, 27.9, M.stone);
  // The wing behind it, the lean-to at its side, and what was added later, by lidar.
  box(M.stone, -38.9, -D, -H, 3, base, 17.8, null);
  K.slab(M.trim, -39.9, -D, -H - 0.9, 3.9, 17.8, 18.8, null);
  hip(S, M.roof, -39.9, R, -H - 0.9, 3.9, 18.8, L.top - 3.75, -27, R);
  box(M.brick, -38.4, -36.2, -14, -11, 18, 23.6, M.stone);
  shed(S, M.brick, M.roof, -38.9, -D, 3, H, base, 9.8, 11);
  box(M.brick, -51.8, -38.9, -H, 23.4, base, 10.4, M.roof);
  box(M.brick, -58.4, -51.8, -H, 5.2, base, 9.6, M.roof);
  shed(S, M.brick, M.roof, -33.5, -5.4, -43.8, -H - 1.8, base, 1.6, 9, true);
  // The metal canopy over the sidewalk.
  const edge = 6.9, slope = [[0, 10.5], [edge - 0.7, 8.6], [edge, 8]];
  for (const [[p, y], [q, z]] of [[slope[0], slope[1]], [slope[1], slope[2]]]) for (const d of [0, -0.12]) face(M.roof, [[p, -22.7, y + d], [q, -22.7, z + d], [q, 22.7, z + d], [p, 22.7, y + d]]);
  if (!mats) return;
  for (const b of [-22.5, -7.4, 0, 7.7, 22.5]) box(M.dark, edge - 0.15, edge, b - 0.08, b + 0.08, base, 8.2);
  for (const b of [17.1, 9, -2.2, -9.7, -17.1]) K.pane(0, b, 11.5, 16.3, 3, 0, plain);
  // The two shopfronts.
  K.on(M.trim, 0, 14.5, [[-7.4, 0], [9.5, 0], [9.5, 8.2], [-7.4, 8.2]], 0.05);
  K.on(M.trim, 0, -16.7, rect(4.9, 0, 8.2), 0.05); K.on(M.trim, 0, -7, rect(3.5, 0, 8.2), 0.05);
  for (const [b, w, z0] of [[19, 4.3, 1.7], [15.9, 1.2, 1.7], [5.5, 4, 1.7], [-7, 4.4, 1.6], [-18.7, 4.7, 1.8]]) { K.on(M.glass, 0, b, rect(w / 2, z0, 6.7), 0.12); K.on(M.glass, 0, b, rect(w / 2, 7.1, 8), 0.12); }
  for (const [b, w] of [[13.5, 2], [11.2, 2], [-0.9, 2.6], [-13, 2.2]]) { K.on(M.shutter, 0, b, rect(w / 2 + 0.1, 0.05, 7.2), 0.12); K.on(M.glass, 0, b, rect(w / 2 - 0.3, 2.8, 6.7), 0.16); }
  for (const a of [-7.5, -16.6]) K.pane(H, a, 11.7, 16.5, 3, 0, {...plain, side: 1});
  const rear = kit(turned(S, D), M, base, mats);
  for (const b of [-9, -17]) rear.pane(0, b, 11.8, 16.6, 2.8, 0, plain);
}

// ---------- the filling station at Fry's Spring ----------

const STATION = {name: "Fry's Spring Filling Station", struct: "City BIN 243276", front: 291.58, zero: 520.4};

function station(THREE, S, L, base, mats, paints) {
  const M = materials(THREE, mats, paints, 0xb06a4e), K = kit(S, M, base, mats), {box, face, prism} = S, H = 16, D = 17.9, ridge = 16.8;
  M.roof2 = materials(THREE, mats, paints, 0xa9adaf).roof;
  // The shop, with a low gable wall at each end and a tiled roof between them.
  box(M.brick, -D, 0, -H, H, base, 11.8, null);
  K.slab(M.trim, -D - 0.8, 0.8, -H + 1.2, H - 1.2, 11.8, 12.3, null);
  S.gable("b", M.roof, M.brick, -H + 1.2, H - 1.2, -D - 0.8, 0.8, 12.3, ridge);
  const wall = [[-D, 11.8], [-D, 14.2], [-16.2, 14.2], [-10.8, 17.6], [-7.1, 17.6], [-1.7, 14.2], [0, 14.2], [0, 11.8]];
  for (const s of [-1, 1]) {
    const [b0, b1] = [s * H, s * (H - 1.25)], from = [-D / 2, s * (H - 0.6), 12];
    for (const b of [b0, b1]) face(M.brick, wall.map(([a, z]) => [a, b, z]), from);
    wall.slice(1, -1).forEach(([a, z], k) => { const q = wall[k + 2]; if (k < 5) face(M.stone, [[a, b0, z], [q[0], b0, q[1]], [q[0], b1, q[1]], [a, b1, z]], from); });
  }
  // The canopy where cars stopped, on two round columns.
  const out = 28.4, C = 11.3;
  K.slab(M.trim, 0, 27.7, -9.9, 9.9, 10.1, 11.7);
  K.slab(M.trim, 0, out, -C, C, 11.7, 12.4, null);
  hip(S, M.roof, -D / 2, out, -C, C, 12.4, ridge, -D / 2, 17);
  // The garage beside and behind it, and the block at the back, by lidar.
  const G = [-54.4, -6.7, -41.6, 10.8];
  box(M.brick, G[0], -D, G[2], G[3], base, 15.2, M.roof2); box(M.brick, -D, G[1], G[2], -H, base, 15.2, M.roof2);
  for (const [a0, a1, b0, b1] of [[G[0], G[1], G[2], G[2] + 0.7], [G[0], G[0] + 0.7, G[2], G[3]], [G[0], -D, G[3] - 0.7, G[3]], [G[1] - 0.7, G[1], G[2], -H], [-D - 0.7, -D, -H, G[3]]]) box(M.brick, a0, a1, b0, b1, 15.2, 16.2, M.stone);
  box(M.brick, -74.2, G[0], -12, 10.8, base, 13.8, M.roof2);
  prism(M.stone, [[26.8 - 1.6, -11], [26.8 + 1.6, -11], [26.8 + 1.6, 11], [26.8 - 1.6, 11]], base, 0.5);
  for (const b of [-9.2, 9.2]) K.column(26.8, b, 0.95, 0.5, 10.1);
  if (!mats) return;
  for (const s of [-1, 1]) for (let a = 2; a < out; a += 2.75) box(M.trim, a - 0.25, a + 0.25, ...[s * 9.9, s * 11.2].sort((p, q) => p - q), 11.1, 11.7);
  for (const s of [-1, 0, 1]) {
    const arch = r => [[-r, 1.2], [r, 1.2], ...Array.from({length: 13}, (_, k) => [r * Math.cos(Math.PI * k / 12), 6.9 + r * Math.sin(Math.PI * k / 12)])].map(([u, z]) => [u, !s && z === 1.2 ? 0 : z]);
    K.on(M.stone, 0, s * 5.2, arch(2.7), 0.06); K.on(M.glass, 0, s * 5.2, arch(1.85), 0.12);
    K.on(M.trim, 0, s * 5.2, rect(1.85, 6.75, 7), 0.16);
  }
  K.on(M.shutter, 0, 0, rect(1.6, 0, 6.6), 0.15); K.on(M.glass, 0, 0, rect(1.25, 3, 6.1), 0.19);
  for (const s of [-1, 1]) {
    K.pane(0, s * 12.5, 3.4, 7.1, 2.2, 0, plain); K.on(M.stone, 0, s * 12.5, rect(1.6, 7.4, 8), 0.1);
    if (s > 0) for (const a of [-13, -4.9]) { K.pane(H, a, 2.8, 8, 3.1, 0, {...plain, side: 1}); K.on(M.stone, H, a, rect(2.1, 8.3, 8.9), 0.1, 1); }
    K.on(M.stone, s * H, -8.9, circle(1.6, 12.7), 0.06, s); K.on(M.dark, s * H, -8.9, circle(1.1, 12.7), 0.1, s);
  }
  // Doors of the garage: a guess, because the drawings leave them out.
  for (const b of [-35, -22.5]) { K.on(M.trim, G[1], b, rect(5.3, 0, 10.4), 0.06); for (let k = 0; k < 4; k++) K.on(M.glass, G[1], b, rect(5, 0.2 + 2.5 * k, 2.5 + 2.5 * k), 0.12); }
  for (const a of [-25, -34, -43, -51]) K.pane(G[3], a, 3.4, 8.6, 4.6, 0, {...plain, side: 1});
}

// ---------- the Carter-Gilmer House ----------

const CARTER = {name: "Carter-Gilmer House", struct: "City BIN 245583", front: 70.08, zero: 490.2};

function carter(THREE, S, L, base, mats, paints) {
  const M = materials(THREE, mats, paints, 0x6b777d), K = kit(S, M, base, mats), {box, face} = S, H = 14.05, D = 36, W = 1.4;
  box(M.brick, -D, 0, -H, H, base, 34.6, null);
  K.slab(M.trim, -D - 0.3, 0.3, -H - 0.3, H + 0.3, 34.3, 34.8);
  K.slab(M.trim, -D - W, W, -H - W, H + W, 34.8, 35.4, null);
  hip(S, M.roof, -D - W, W, -H - W, H + W, 35.4, 38.6, -24.4, -11.6);
  for (const a of [-26.4, -10.1]) box(M.brick, a - 1.9, a + 1.9, -H, -H + 1.8, 35, 41, M.stone);
  // The low wing to the west and the lean-to at the back, by lidar.
  const end = -30.2;
  box(M.brick, -36, -16, end, -H, base, 14.2, null);
  const from = [-26, -20, 14];
  face(M.roof, [[-15.5, end - 0.5, 14], [-15.5, -H, 14], [-26, -H, 18.3], [-26, end - 0.5, 18.3]], from);
  face(M.roof, [[-36, end - 0.5, 14.5], [-36, -H, 14.5], [-26, -H, 18.3], [-26, end - 0.5, 18.3]], from);
  face(M.brick, [[-16, end, 14.2], [-26, end, 18.3], [-36, end, 14.2]], [-26, 0, 15]);
  shed(S, M.brick, M.roof, -46, -36, end, 16.4, base, 13.1, 14.5);
  // A landing with steps at each door.
  box(M.brick, 0, 6.4, 4.4, H, base, 4.7, M.floor);
  box(M.brick, -23.2, -14.8, H, 20, base, 5, M.floor);
  for (let k = 0; k < 7; k++) { box(M.stone, 1.5, 6.4, 4.4 - (k + 1) * 0.95, 4.4 - k * 0.95, base, 4.1 - k * 0.6); box(M.stone, -14.8 + k * 1, -13.8 + k * 1, H + 1.5, 20, base, 4.3 - k * 0.6); }
  if (!mats) return;
  const head = (plane, at, z, side = 0) => { K.on(M.trim, plane, at, rect(2.5, z, z + 0.55), 0.1, side); for (const s of [-1, 1]) K.on(M.trim, plane, at, rect(0.32, z - 0.05, z + 0.6).map(([u, y]) => [u + s * 2.3, y]), 0.18, side); };
  for (const b of [-9.5, 0, 9.5]) {
    K.pane(0, b, 29, 34, 3, 0); K.pane(0, b, 18.9, 24, 3, 0); head(0, b, 24.6);
    if (b < 5) { K.pane(0, b, 8.8, 13.9, 3, 0); head(0, b, 14.5); K.pane(0, b, 0.9, 3.7, 2.8, 0, plain); }
  }
  K.pane(0, 9.5, 5, 12, 3.4, 1, plain); K.pane(0, 9.5, 12.4, 13.6, 3.4, 0, plain); K.on(M.trim, 0, 9.5, [[-2.9, 14.3], [2.9, 14.3], [2.9, 14.9], [0, 15.2], [-2.9, 14.9]], 0.15);
  // The side on Eighth Street has a wide door between narrow lights.
  const E = {side: 1, shut: false};
  K.on(M.trim, H, -19.2, rect(3.4, 5.1, 14.3), 0.06, 1); K.pane(H, -19.2, 5.1, 12, 3.2, 1, E);
  for (const u of [-2.5, 2.5]) K.on(M.glass, H, -19.2, rect(0.55, 6.6, 11.8).map(([x, y]) => [x + u, y]), 0.12, 1);
  K.on(M.glass, H, -19.2, rect(3, 12.6, 13.7), 0.12, 1);
  K.pane(H, -10.6, 10, 13.5, 3.1, 0, E); K.pane(H, -10.6, 21.2, 24.6, 3.1, 0, E); K.pane(H, -18.3, 28, 31.4, 2.2, 0, E);
  K.pane(H, -19.2, 18.6, 25, 2.7, 0, {side: 1}); head(H, -19.2, 25.5, 1);
  K.pane(H, -25.5, 0.6, 3.9, 3, 0, E);
  K.pane(-H, -4, 4.6, 10.8, 3, 0, {side: -1}); head(-H, -4, 11.3, -1);
  K.pane(H + 2.35, -41, 4, 9, 3, 0, E);
  // Railings of the two landings and their steps.
  K.railing(4.4, H, 6.3, 4.7, 7.7, 1.2);
  box(M.dark, -23.2, -14.8, 19.8, 19.95, 7.8, 8); for (let a = -23; a <= -14.8; a += 1.02) box(M.dark, a - 0.05, a + 0.05, 19.8, 19.95, 5, 8);
}

// ---------- the old county jail ----------

const JAIL = {name: "Old Albemarle County Jail", struct: "City BIN 4397389", front: -111.3, zero: 483.4};

function jail(THREE, S, L, base, mats, paints) {
  const M = materials(THREE, mats, paints, 0x8b9196), K = kit(S, M, base, mats), {box, face} = S, green = materials(THREE, mats, paints, 0x8cc4ab).roof, yard = Math.min(base, -3.6);
  // The jail: the stone part of 1876 and the brick part of 1880, under one roof.
  box(M.stone, -58.6, -35.4, 24.2, 68.3, yard, 19.6, null);
  box(M.brick, -59.8, -34.3, -8.5, 24.2, yard, 19.6, null);
  K.slab(M.trim, -61, -33.1, -10, 69.8, 19.5, 20, null);
  hip(S, M.roof, -61, -33.1, -10, 69.8, 20, 26.2, 55.7, 4.4, true);
  for (const [a0, a1] of [[-34.4, -33.1], [-61, -59.7]]) box(M.brick, a0, a1, 8.1, 11.3, yard, 20, null);
  box(M.brick, -36.6, -33.8, 8.4, 12.1, 19, 26, M.stone); box(M.brick, -60.3, -57.5, 8.4, 12.1, 19, 26, M.stone);
  box(M.brick, -69.5, -59.8, 15, 31.4, yard, 7, M.roof);
  // The keeper's house of 1886, with its porch.
  box(M.brick, -19.4, 0, -17.6, 17.6, base, 20, null);
  K.slab(M.trim, -20.9, 1.5, -19.1, 19.1, 19.9, 20.4, null);
  hip(S, green, -20.9, 1.5, -19.1, 19.1, 20.4, L.top - 3.1, -7, 7, true);
  for (const s of [-1, 1]) box(M.brick, -11, -8.5, s * 17 - 0.8, s * 17 + 0.8, 20, 25.3, M.stone);
  box(M.brick, -28.8, -19.4, -17.2, 20.3, base, 12.4, green);
  box(M.trim, -55.7, -20.7, -27.5, -17.3, base, 11.8, green);
  K.slab(M.trim, 0, 8.6, -17.6, 17.6, 10.1, 10.9);
  for (const [corners] of [[[[8.7, -17.7, 10.9], [8.7, 17.7, 10.9], [0, 9, 13.2], [0, -9, 13.2]]], [[[0, 17.7, 10.9], [8.7, 17.7, 10.9], [0, 9, 13.2]]], [[[0, -17.7, 10.9], [8.7, -17.7, 10.9], [0, -9, 13.2]]]]) face(green, corners, [2, 0, 10]);
  box(M.stone, 0, 8.2, -17, 17, base, 0.9);
  for (const b of [-16.5, -5.4, 5.4, 16.5]) box(M.trim, 7.4, 8, b - 0.3, b + 0.3, 0.9, 10.1);
  // The gatehouse beside it, and the brick wall round the yard with its piers.
  shed(S, M.brick, green, -17.3, -1, 17.6, 32.8, base, 13, 8.8, true);
  const wall = (a0, a1, b0, b1) => box(M.brick, a0, a1, b0, b1, yard - 1, 13.7, M.stone), pier = (a0, a1, b0, b1, top = 15.8) => box(M.brick, a0, a1, b0, b1, yard - 1, top, M.stone);
  wall(-18.7, -17.6, 30.6, 84.6); wall(-78.9, -77.9, -17.4, 84.6); wall(-78.9, -17.6, 83.6, 84.6); wall(-78.9, -28.8, -17.3, -16.2);
  for (const b of [82.6, 66.2, 49]) pier(-19.2, -17.2, b - 2.2, b + 2.2);
  pier(-19.4, -17, 30.4, 34.7, 17.3);
  for (const b of [82.6, 67, 51, 35, 19, 2.5, -15.2]) pier(-79.4, -77.4, b - 2.1, b + 2.1);
  for (const a of [-57.8, -38.7]) { pier(a - 2.2, a + 2.2, 83.1, 85.1); }
  if (!mats) return;
  const bars = (plane, at, lo, hi, w, side = 0) => {
    K.on(M.trim, plane, at, rect(w / 2 + 0.9, hi, hi + 1), 0.08, side); K.on(M.trim, plane, at, rect(w / 2 + 0.6, lo - 0.7, lo), 0.08, side);
    K.on(M.glass, plane, at, rect(w / 2, lo, hi), 0.05, side);
    for (const u of [-0.3, 0, 0.3]) K.on(M.dark, plane, at, rect(0.05, lo, hi).map(([x, z]) => [x + u * w, z]), 0.12, side);
  };
  const [rear, rs, rb] = [kit(turned(S, 0), M, base, mats), 58.6, 59.8];
  for (const b of [59.3, 32.8]) { bars(-35.4, b, 0.7, 5.6, 1.8); bars(-35.4, b, 12.2, 17.1, 1.8); }
  bars(-35.4, 45.9, 12.2, 17.1, 1.8); K.on(M.dark, -35.4, 45.9, rect(1.5, -2.6, 4.6), 0.08);
  for (const b of [20.4, 13.5, 6.6, -0.6]) { bars(-34.3, b, 11.6, 17.1, 2); if (b < 20) bars(-34.3, b, 0.5, 6, 2); }
  K.on(M.dark, -34.3, 19, rect(1.5, -2.6, 4.6), 0.08);
  for (const b of [59.3, 45.9, 32.8]) rear.on(M.dark, rs, -b, rect(0.9, 12.2, 17.1), 0.08);
  for (const b of [13.5, -0.6]) rear.on(M.dark, rb, -b, rect(1, 11.6, 17.1), 0.08);
  for (const b of [11.5, 0, -11.5]) for (const s of [-1.25, 1.25]) { K.pane(0, b + s, 13.8, 18.1, 1.9, 0, plain); if (b) K.pane(0, b + s, 3.9, 9.2, 1.9, 0, plain); }
  K.pane(0, 0, 1.3, 7.7, 2.9, 1, plain); K.on(M.glass, 0, 0, rect(1.3, 8, 9.1), 0.15);
  const arch = r => [[-r, base], [r, base], ...Array.from({length: 13}, (_, k) => [r * Math.cos(Math.PI * k / 12), 4 + r * Math.sin(Math.PI * k / 12)])];
  K.on(M.stone, -1, 23.8, arch(5.8), 0.06); K.on(M.trim, -1, 23.8, arch(5), 0.1); K.on(M.dark, -1, 23.8, rect(0.08, base, 8.9), 0.14);
}

// ---------- the Farm ----------

const FARM = {name: "The Farm", struct: "City BIN 244631", front: -115.8, zero: 409.4};

function farm(THREE, S, L, base, mats, paints) {
  const M = materials(THREE, mats, paints, 0x565e64), K = kit(S, M, base, mats), {box, face} = S, H = 23.95, D = 41.8, W = 16.95, B = -52.4;
  /** A roof cut off flat: from one rectangle [a0, a1, b0, b1] up to another. */
  const cut = (lo, z0, hi, z1) => {
    const ring = ([a0, a1, b0, b1], z) => [[a0, b0, z], [a1, b0, z], [a1, b1, z], [a0, b1, z]], p = ring(lo, z0), q = ring(hi, z1), from = [(lo[0] + lo[1]) / 2, (lo[2] + lo[3]) / 2, z0 - 1];
    p.forEach((c, k) => face(M.roof, [c, p[(k + 1) % 4], q[(k + 1) % 4], q[k]], from));
    face(M.roof, q, from);
  };
  box(M.brick, -D, 0, -H, H, base, 25.6, null); box(M.brick, B, -D, -W, W, base, 25.6, null);
  K.slab(M.trim, -D - 0.2, 0.2, -H - 0.2, H + 0.2, 25.2, 27.2, null); K.slab(M.trim, B - 0.2, -D, -W - 0.2, W + 0.2, 25.2, 27.2, null);
  K.slab(M.trim, -D - 1.2, 1.2, -H - 1.2, H + 1.2, 27.2, 28, null); K.slab(M.trim, B - 1.2, -D, -W - 1.2, W + 1.2, 27.2, 28, null);
  cut([B - 1.2, -30, -W - 1.2, W + 1.2], 28, [B + 7.1, -31, -9.7, 9.7], 32.2);
  cut([-D - 1.2, 1.2, -H - 1.2, H + 1.2], 28, [-24.6, -18.1, -6.1, 6.1], 36.1);
  cut([-24.6, -18.1, -6.1, 6.1], 36.1, [-23, -19.7, -3.1, 3.1], 37.2);
  for (const s of [-1, 1]) box(M.brick, -23.4, -19.4, s * 12 - 2.25, s * 12 + 2.25, 30, L.top, M.stone);
  // The porch on the front, with a balcony over it, and the smaller one at the back.
  box(M.brick, 0, 12.4, -11.3, 11.3, base, 3.6, null); K.slab(M.trim, 0, 12.6, -11.5, 11.5, 3.6, 4);
  K.slab(M.trim, 0, 12.4, -11, 11, 12.7, 15); K.slab(M.trim, 0, 13.4, -12, 12, 15, 15.9);
  for (const b of [-10.3, -4.95, 4.95, 10.3]) K.column(11.4, b, 0.85, 4, 12.7);
  for (let k = 0; k < 5; k++) box(M.stone, 12.4 + k * 0.9, 13.3 + k * 0.9, -4.1, 4.1, base, 3.2 - k * 0.7);
  box(M.brick, B - 7.6, B, -8, 8, base, 3.4, M.floor); K.slab(M.trim, B - 8, B, -4.6, 4.6, 14, 17.3);
  for (const b of [-3.4, 3.4]) K.column(B - 7, b, 0.55, 3.4, 14);
  if (!mats) return;
  for (const b of [-14, 14]) { K.pane(0, b, 18.2, 24.6, 3.4, 0); K.pane(0, b, 4.2, 13.4, 3.4, 0); K.pane(0, b, 0.3, 1.9, 3.2, 0, plain); }
  K.pane(0, 0, 18, 24.6, 3.3, 1, plain);
  const fan = Array.from({length: 13}, (_, k) => [3.6 * Math.cos(Math.PI * k / 12), 11.2 + 2.3 * Math.sin(Math.PI * k / 12)]);
  K.on(M.trim, 0, 0, [[-4.2, 4], [4.2, 4], [4.2, 11.2], ...fan.map(([u, z]) => [u * 1.17, 11.2 + (z - 11.2) * 1.25]), [-4.2, 11.2]], 0.06);
  K.on(M.glass, 0, 0, fan, 0.12); K.pane(0, 0, 4, 10.7, 3.4, 1, plain);
  for (const u of [-3, 3]) K.on(M.glass, 0, u, rect(0.5, 6.4, 10.6), 0.14);
  for (const s of [-1, 1]) {
    for (const a of [-10.7, -31.2]) { K.pane(s * H, a, 18.2, 24.6, 3.4, 0, {side: s}); K.pane(s * H, a, a > -20 ? 4.2 : 6.8, 13.4, 3.4, 0, {side: s}); }
    for (const [lo, hi] of [[18.2, 24.6], [6.8, 13.4]]) K.pane(s * W, -47.5, lo, hi, 3.3, 0, {shut: false, side: s});
  }
  const rear = kit(turned(S, -B), M, base, mats);
  for (const b of [-7.9, 0, 7.9]) { rear.pane(0, b, 18.2, 24.6, 3.3, 0, plain); rear.pane(0, b, b ? 6.8 : 3.4, b ? 13.4 : 10.6, 3.3, b ? 0 : 1, plain); }
  // The balcony's rail, and that of the porch behind it.
  const rail = (a0, a1, b0, b1) => { box(M.rail, a0, a1, b0, b1, 17.8, 18.1); box(M.rail, a0, a1, b0, b1, 16.2, 16.4); };
  rail(11.8, 12, -10.8, 10.8); for (const s of [-1, 1]) rail(0, 12, s * 10.7 - 0.1, s * 10.7 + 0.1);
  for (const b of [-10.7, -5.2, 5.2, 10.7]) box(M.rail, 11.6, 12.2, b - 0.35, b + 0.35, 15.9, 18.2);
  for (let b = -10.2; b < 10.2; b += 0.75) box(M.rail, 11.85, 11.95, b - 0.05, b + 0.05, 16.3, 17.9);
}

const survey = (id, year, more) => `Shape: Historic American Buildings Survey, measured drawings HABS ${id}, ${year} (Library of Congress, no known restrictions), placed on the walk with the USGS lidar. ${more}`;
export const OLD_HOUSES = [
  {...INGE, at: [839.4, -2149.7], draw: inge, top: 27.6, stand: [12, 0], foot: 0, reach: 60,
    text: survey("VA-1015", "1979", "Parts added since are plain blocks."),
    about: "Built about 1820 as a house. George P. Inge, who was born enslaved, opened a grocery here in 1891. His family ran it until 1979, and it is drawn as it stood that year. The City gives 1900 as its year.",
    note: "From the sidewalk to the top of the stepped gable, from the measured drawings.", byHand: ["colours"], illustration: "Colours."},
  {...STATION, at: [-7389.5, -3821.5], draw: station, top: 17.6, stand: [4, 0], foot: 0, reach: 80,
    text: survey("VA-1021", "1981", "The garage behind it has its height from the lidar, and its doors are a guess."),
    about: "A filling station from 1931 to 2009, now a place to eat. It is drawn as it stood in 1981. The City gives 1920 as its year.",
    note: "From the ground to the top of the gable walls, from the measured drawings.", byHand: ["garage doors"], illustration: "Colours, and the doors and windows of the garage."},
  {...CARTER, at: [3997.2, -2091.6], draw: carter, top: 41, stand: [16, -5], foot: 0, reach: 60,
    text: survey("VA-1079", "1982", "The low wing and the lean-to have their heights from the lidar of 2024."),
    about: "Built in 1820 as a house of two storeys, for a doctor named Charles Carter, and made higher later.",
    note: "From the ground at the front to the top of the chimneys, from the measured drawings.", byHand: ["colours"], illustration: "Colours."},
  {...JAIL, at: [3415.1, -1463.3], draw: jail, top: 25.4, stand: [12, 0], foot: 0, reach: 110,
    text: survey("VA-1349", "1996", "The keeper's house has an outline from the City. The jail behind it has none, so the drawings and the lidar place it."),
    about: "The stone jail was built in 1876, partly with stones from the jail before it. The brick part came in 1880 and the keeper's house in 1886. It held people until 1974.",
    note: "From the ground at the keeper's house to the top of its chimneys, from the measured drawings.", byHand: ["colours"], illustration: "Colours."},
  {...FARM, at: [5897.4, -2855], draw: farm, top: 42.4, stand: [18, 0], foot: 0, reach: 80,
    text: survey("VA-1335", "1993", ""),
    about: "Built in 1826 for John A. G. Davis, who taught law at the University. A student shot and killed him at the University in 1840. General Custer used the house as his headquarters for a short time in March 1865.",
    note: "From the ground at the front to the top of the chimneys, from the measured drawings.", byHand: ["colours"], illustration: "Colours."},
].map(L => ({...L, replaces: true, unit: 1, frame: {at: L.at, front: L.front, zero: L.zero}}));
