// Famous fronts, each drawn by hand from one shared set of parts, so that they match each other and the streets
// round them: the Paramount Theater, the Jefferson Theater, Miller's, the Whiskey Jar, Mudhouse, the Twisted Branch
// Tea Bazaar and the Anderson Brothers Building.
//
// How the drawings stay in one style: every front is made only of the parts in kit() below, which come from the
// same boxes, brick, glass, rooms and sign letters as every other building (relief.mjs, walls.mjs, lettering.mjs),
// and takes its colours from the one list TONE. To add a front, write a recipe from these parts. Don't add a new
// material or a photograph.
//
// What is measured: the tops, the cornices, the ledges, the marquee's deck and depth, the tall sign, the awnings, the
// canopy and the balcony, from the USGS lidar of 2024, or of 2015 (`survey`) where the 2024 tile does not reach (feet
// over the pavement at the door). What is illustration: everything else. It follows openly
// licensed photographs, used as a guide only and named in SOURCES.md; no photograph is in the site.
//
// Interface: drawnWalls(plan) -> Map of wall index -> {facade, first} for shell.mjs; facadeOf(row);
//   LETTERED, the places named on them; facadeGroup(THREE, facade, mats, opts) -> Group, opts {sky, phone, lantern}
import {assemble} from "./relief.mjs";
import {HOME, SHOP, OFFICE} from "../../../viewer/rooms.js";

const TONE = {
  stone: "#d8cfbf", pale: "#e9e1cf", shade: "#c0b6a4", column: "#b3a794", white: "#f2ede0", granite: "#4a4744",
  iron: "#2f3134", bronze: "#4a2c1c", dark: "#241f1d", red: "#6b1f24", orange: "#d9622b", board: "#f3ead6", bulb: "#ffedbd", soffit: "#c4a06a",
  brass: "#c9b27a", ink: "#24403a", glass: "#2a3640",
  // Laid over the brick picture, so lighter than the wall looks.
  brick: "#ead9cf", brickBack: "#d8c4b8", brickOld: "#c9a79a", brickRed: "#a39fb4", brickDark: "#8e9bab",
  buff: "#d8c39c", tanBrick: "#fff4ea", tan: "#b08d6c", awning: "#13694d", faded: "#a07462", sky: "#a3c4d8", pink: "#e6bcc4",
  redwall: "#8c4a3a", maroon: "#57303a", paint: "#ecece6", paintShade: "#c9cbc6", canvas: "#dedcd4", leaf: "#4c6b36",
};
const BULB = 0.24;

/** The parts. Everything is placed by x along the front (viewer's left to right), y over the pavement and z out from the wall, in feet. */
function kit(out, F, [ox, oy] = [F.x0, F.y0], [nx, ny] = [F.nx, F.ny], phone = false) {
  const ex = -ny, ey = nx, at = (x, z) => [ox + ex * x + nx * z, oy + ey * x + ny * z];
  const K = {
    phone,
    /** A box about its centre; `turn` leans it in the plane of the front, in radians. */
    box(x, y, z, w, h, d, c, turn = 0, to = out.blocks) {
      to.push([...at(x, z), F.pavement + y, nx, ny, w, h, d, c, null, null, turn ? [0, 0, turn] : null]);
    },
    /** A box from edge to edge. */
    slab: (x0, x1, y0, y1, z0, z1, c) => K.box((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, x1 - x0, y1 - y0, z1 - z0, c),
    /** A bar from one point of the front to another. */
    bar(x0, y0, x1, y1, z, thick, d, c) {
      K.box((x0 + x1) / 2, (y0 + y1) / 2, z, Math.hypot(x1 - x0, y1 - y0), thick, d, c, Math.atan2(y1 - y0, x1 - x0));
    },
    /** Glass that opens onto a room, as in every other window. */
    glass(x, y, z, w, h, room = HOME, seed = 1) {
      out.glass.push([...at(x, z), F.pavement + y, nx, ny, w, h, 0.01, TONE.glass, [Math.max(w, 9), 11, seed * 7.31, room], [0, Math.max(4.6, h / 2), w, h], null]);
    },
    /** The same parts on another face: turned to look along the wall, `side` -1 to the left and 1 to the right, about a point. */
    side: (x, z, side) => kit(out, F, at(x, z), [ex * side, ey * side], phone),
    text(x, y, z, w, h, text, fg, face = 1) {
      const [X, Y] = at(x, z);
      out.labels.push({X, Y, H: F.pavement + y, nx, ny, w, h, text, fg, face});
    },
    /** A round shaft, drawn with eight sides. */
    shaft(x, y0, y1, z, d, c) {
      const [X, Y] = at(x, z);
      for (let k = 0; k < 4; k++) {
        const a = k * Math.PI / 4, cos = Math.cos(a), sin = Math.sin(a);
        out.blocks.push([X, Y, F.pavement + (y0 + y1) / 2, nx * cos - ny * sin, nx * sin + ny * cos, d, y1 - y0, d * 0.4142, c, null, null, null]);
      }
    },
    /** A flat disc on the front. */
    disc(x, y, z, r, d, c) {
      for (let k = 0; k < 4; k++) K.box(x, y, z, 2 * r, 2 * r * 0.4142, d, c, k * Math.PI / 4);
    },
    /** A half ring over an opening, from its springing line. */
    arch(x, y, z, r, thick, d, c, n = 11) {
      const mid = r + thick / 2, long = 2 * (r + thick) * Math.tan(Math.PI / n / 2) + 0.02;
      for (let k = 0; k < n; k++) {
        const a = Math.PI * (k + 0.5) / n;
        K.box(x + mid * Math.cos(a), y + mid * Math.sin(a), z, long, thick, d, c, a - Math.PI / 2);
      }
    },
    /** A window with a round head: strips of glass whose ends the arch covers, a casing, bars and a sill. */
    round(x, y0, spring, w, {trim = TONE.pale, frame = TONE.white, ring = 0.7, bars = 2, fan = false, legs = true, seed = 1, room = HOME} = {}) {
      const r = w / 2, n = 5;
      K.glass(x, (y0 + spring) / 2, 0.08, w, spring - y0, room, seed);
      for (let k = 0; k < n; k++) {
        const lo = r * k / n, hi = r * (k + 1) / n;
        K.glass(x, spring + (lo + hi) / 2, 0.08, 2 * Math.min(r, Math.sqrt(r * r - lo * lo) + 0.12), hi - lo, room, seed);
      }
      K.arch(x, spring, 0.2, r - 0.06, ring, 0.5, trim);
      if (legs) for (const s of [-1, 1]) K.slab(x + s * (r + ring / 2) - ring / 2, x + s * (r + ring / 2) + ring / 2, y0, spring, 0, 0.45, trim);
      for (let k = 0; k <= bars; k++) {
        const u = x - r + w * k / bars;
        K.box(u, (y0 + spring) / 2, 0.14, 0.2, spring - y0, 0.14, frame);
      }
      K.box(x, spring, 0.14, w, 0.2, 0.14, frame);
      if (fan) for (const a of [36, 72, 108, 144]) K.bar(x, spring, x + r * Math.cos(a * Math.PI / 180), spring + r * Math.sin(a * Math.PI / 180), 0.13, 0.09, 0.1, frame);
      else K.bar(x, spring, x, spring + r, 0.13, 0.14, 0.12, frame);
    },
    /** A square-headed window with a casing and glazing bars. */
    sash(x, y0, y1, w, {trim = TONE.pale, frame = TONE.white, across = 2, up = 2, seed = 1, room = HOME, casing = 0.45} = {}) {
      K.glass(x, (y0 + y1) / 2, 0.08, w, y1 - y0, room, seed);
      for (let k = 0; k <= across; k++) K.box(x - w / 2 + w * k / across, (y0 + y1) / 2, 0.13, k % across ? 0.1 : 0.22, y1 - y0, 0.12, frame);
      for (let k = 0; k <= up; k++) K.box(x, y0 + (y1 - y0) * k / up, 0.13, w, k % up ? 0.1 : 0.22, 0.12, frame);
      if (!casing) return;
      for (const s of [-1, 1]) K.box(x + s * (w / 2 + casing / 2), (y0 + y1) / 2, 0.18, casing, y1 - y0, 0.36, trim);
      K.box(x, y1 + casing / 2, 0.22, w + 2 * casing + 0.2, casing, 0.44, trim);
      K.box(x, y0 - 0.18, 0.3, w + 2 * casing + 0.4, 0.36, 0.6, trim);
    },
    /** A scrolled bracket under a cornice, from its top down. */
    bracket(x, top, w, h, d, c) {
      K.slab(x - w / 2, x + w / 2, top - h * 0.45, top, 0, d, c);
      K.slab(x - w / 2, x + w / 2, top - h * 0.75, top - h * 0.45, 0, d * 0.66, c);
      K.slab(x - w / 2, x + w / 2, top - h, top - h * 0.75, 0, d * 0.36, c);
    },
    /** A cloth awning with closed ends: from y1 at the wall down to y0 at its front edge, `deep` ft out, then a scalloped edge. */
    awning(x0, x1, y0, y1, deep, c, drop = 1, scallops = true) {
      const x = (x0 + x1) / 2, rise = (y0 - y1) / deep, n = K.phone ? 5 : 9, cover = (y1 - y0) / n + 0.3;
      out.blocks.push([...at(x, deep / 2), F.pavement + (y0 + y1) / 2, nx, ny, x1 - x0, 0.14, deep, c, null, null, [0, rise, 0]]);
      K.slab(x0, x1, y0 - drop, y0 + 0.05, deep - 0.08, deep, c);
      for (let k = 0, m = scallops ? Math.round((x1 - x0) / (K.phone ? 1.6 : 0.8)) : 0; k < m; k++) K.disc(x0 + (x1 - x0) * (k + 0.5) / m, y0 - drop, deep - 0.04, (x1 - x0) / m * 0.46, 0.07, c);
      for (const e of [x0 + 0.05, x1 - 0.05]) {
        out.blocks.push([...at(e, deep / 2), F.pavement + (y0 + y1) / 2 - cover / 2, nx, ny, 0.13, cover, deep, c, null, null, [0, rise, 0]]);
        for (let k = 0; k < n; k++) K.slab(e - 0.05, e + 0.05, y0 - drop, y1 + rise * deep * (k + 1) / n, deep * k / n, deep * (k + 1) / n, c);
      }
    },
    /** A row of small blocks under a cornice. */
    dentils(x0, x1, y, z, c, step = 0.9) {
      const n = Math.round((x1 - x0) / (phone ? step * 2 : step));
      for (let k = 0; k < n; k++) K.box(x0 + (x1 - x0) * (k + 0.5) / n, y, z, (x1 - x0) / n * 0.5, 0.42, 0.4, c);
    },
    /** A low iron railing across a window. */
    railing(x, y, w, h = 2.6) {
      for (const v of [y + 0.1, y + h]) K.box(x, v, 0.75, w, 0.12, 0.12, TONE.iron);
      for (const s of [-1, 1]) {
        K.box(x + s * w / 2, y + h / 2, 0.75, 0.12, h, 0.12, TONE.iron);
        K.box(x + s * w / 2, y + h, 0.4, 0.1, 0.1, 0.7, TONE.iron);
      }
      K.bar(x - w / 2, y, x + w / 2, y + h, 0.75, 0.09, 0.07, TONE.iron);
      K.bar(x - w / 2, y + h, x + w / 2, y, 0.75, 0.09, 0.07, TONE.iron);
      K.disc(x, y + h / 2, 0.76, 0.45, 0.08, TONE.iron);
    },
    /** An iron railing of crossing ovals, as on a balcony, `z` out from the wall. */
    ovals(x0, x1, y0, y1, z, c) {
      const step = K.phone ? 2.2 : 1.25, n = Math.max(1, Math.round((x1 - x0) / step)), cell = (x1 - x0) / n, y = (y0 + y1) / 2, h = (y1 - y0) / 2;
      for (const v of [y0, y1]) K.box((x0 + x1) / 2, v, z, x1 - x0, 0.16, 0.16, c);
      for (let k = 0; k <= n; k++) {
        const x = x0 + cell * k;
        for (const s of [-1, 1]) {
          const u = Math.min(x1, Math.max(x0, x + s * cell * 0.55));
          if (u === x) continue;
          for (const v of [-1, 1]) {
            K.bar(x, y + v * h, u, y + v * h * 0.45, z, 0.09, 0.09, c);
            K.bar(u, y + v * h * 0.45, u, y, z, 0.09, 0.09, c);
          }
        }
      }
    },
    /** A line of light bulbs, lit at dusk. */
    bulbs(x0, y0, x1, y1, z, step = 0.95) {
      const n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / (phone ? step * 2 : step)));
      for (let k = 0; k < n; k++) K.bulb(x0 + (x1 - x0) * (k + 0.5) / n, y0 + (y1 - y0) * (k + 0.5) / n, z);
    },
    bulb(x, y, z) {
      K.box(x, y, z, BULB, BULB, BULB, TONE.bulb);
      K.box(x, y, z, BULB * 1.25, BULB * 1.25, BULB * 1.25, TONE.bulb, 0, out.lit);
    },
    /** A bulb-lit scroll: a ring with a lit eye. */
    scroll(x, y, z, r) {
      K.disc(x, y, z, r, 0.24, TONE.orange);
      K.disc(x, y, z + 0.1, r * 0.55, 0.12, TONE.dark);
      K.bulb(x, y, z + 0.25);
      for (let k = 0; k < (phone ? 4 : 7); k++) {
        const a = 2 * Math.PI * k / (phone ? 4 : 7);
        K.bulb(x + r * 0.78 * Math.cos(a), y + r * 0.78 * Math.sin(a), z + 0.2);
      }
    },
    /** A fan of bulb-lit rays standing on (x, y). */
    fan(x, y, z, r, rays = 7) {
      for (let k = 0; k < rays; k++) {
        const a = Math.PI * (0.1 + 0.8 * k / (rays - 1)), long = r * (0.72 + 0.28 * Math.sin(a));
        K.bar(x, y, x + long * Math.cos(a), y + long * Math.sin(a), z, 0.42, 0.24, TONE.orange);
        K.bulbs(x + 0.3 * long * Math.cos(a), y + 0.3 * long * Math.sin(a), x + long * Math.cos(a), y + long * Math.sin(a), z + 0.18, 0.9);
      }
    },
    /** A framed letter board with bulbs round it. */
    letters(x, y0, y1, z, w, lines) {
      const h = y1 - y0, y = (y0 + y1) / 2;
      K.box(x, y, z, w, h, 0.3, TONE.orange);
      K.box(x, y, z + 0.12, w - 1.1, h - 1.1, 0.2, TONE.board);
      K.box(x, y, z + 0.13, w - 1.1, h - 1.1, 0.2, TONE.board, 0, out.lit);
      const row = (h - 1.3) / lines.length;
      lines.forEach((t, k) => K.text(x, y1 - 0.65 - row * (k + 0.5), z + 0.27, w - 1.6, row * 0.86, t, TONE.dark, 3));
      for (const s of [-1, 1]) {
        K.bulbs(x - w / 2, y + s * (h / 2 - 0.27), x + w / 2, y + s * (h / 2 - 0.27), z + 0.22);
        K.bulbs(x + s * (w / 2 - 0.27), y0 + 0.5, x + s * (w / 2 - 0.27), y1 - 0.5, z + 0.22);
      }
    },
    /** A glazed street door in a frame. */
    door(x, w, h, c = TONE.bronze, room = OFFICE, seed = 3) {
      K.glass(x, h / 2, 0.1, w, h, room, seed);
      for (const s of [-1, 0, 1]) K.box(x + s * w / 2, h / 2, 0.16, s ? 0.3 : 0.36, h, 0.2, c);
      for (const y of [0.45, h - 0.15]) K.box(x, y, 0.16, w, y < 1 ? 0.9 : 0.3, 0.18, c);
      for (const s of [-1, 1]) K.box(x + s * 0.42, 3.4, 0.3, 0.08, 1.3, 0.1, TONE.brass);
    },
    /** A poster case with plain panels: no event is named. */
    poster(x, y, z, w = 2.4, h = 3.6) {
      K.box(x, y, z, w, h, 0.24, TONE.shade);
      K.box(x, y, z + 0.08, w - 0.36, h - 0.36, 0.2, TONE.dark);
      K.box(x, y + h * 0.12, z + 0.1, w - 0.8, h * 0.46, 0.2, TONE.red);
      K.box(x, y - h * 0.27, z + 0.1, w - 0.8, h * 0.16, 0.2, TONE.pale);
    },
  };
  return K;
}

// ---------- the Paramount Theater ----------
// Measured: gable 48.4 ft at its peak and 43.6 at its ends, the wing's cornice 43.5, the marquee's deck 14 ft up and
// 12.4 ft deep, its crest 20.5, and the tall sign from 23 to 56.3 ft, 3 to 9 ft out, 13.5 ft along the front.
const PARAMOUNT = {
  row: 5861, name: "The Paramount Theater", signs: ["way/253277742"], from: [2577.9, -2208.8], to: [2619.1, -2226.6], pavement: 462.6,
  // Brick behind the parts, as [finish, colour, out from the wall, outline]. The gable stands free over the roof behind it.
  fields: [
    ["brick", TONE.brick, 0, [[0, -3], [22.2, -3], [22.2, 43], [11.1, 48], [0, 43]]],
    ["brick", TONE.brickBack, -1.4, [[0, 28], [22.2, 28], [22.2, 43], [11.1, 48], [0, 43]]],
    ["brick", TONE.brick, 0, [[22.2, -3], [44.9, -3], [44.9, 45.5], [22.2, 45.5]]],
  ],
  draw(K) {
    const T = TONE;
    // The gable front: two flat piers, a plain band and a gable, all in limestone.
    K.slab(-0.05, 0.25, 28, 43, -1.4, 0.1, T.shade);
    for (const x of [2, 20.2]) {
      K.slab(x - 1.6, x + 1.6, 0, 36, 0, 0.7, T.stone);
      for (let y = 17; y < 35; y += 3.6) K.slab(x - 1.6, x + 1.6, y, y + 0.09, 0.62, 0.72, T.shade);
      K.slab(x - 1.75, x + 1.75, 36, 38.2, 0, 0.9, T.pale);
      for (let k = 0; k < 6; k++) K.box(x - 1.35 + k * 0.54, 37.1, 0.95, 0.2, 1.7, 0.14, T.shade);
      K.slab(x - 1.9, x + 1.9, 38.2, 38.7, 0, 1.1, T.pale);
    }
    K.slab(0.1, 22.1, 38.7, 41.8, 0, 0.8, T.stone);
    K.slab(0, 22.2, 38.7, 39.1, 0, 0.95, T.pale);
    for (const x of [2, 20.2]) {
      K.disc(x, 40.5, 0.86, 0.95, 0.16, T.pale);
      K.disc(x, 40.5, 0.92, 0.6, 0.16, T.shade);
    }
    K.dentils(0.4, 21.8, 42.05, 0.95, T.shade);
    K.slab(-0.3, 22.5, 42.3, 43.2, 0, 1.5, T.pale);
    const rise = 4.6, half = 11.4;
    for (let k = 0; k < 6; k++) { // the panel in the gable, stepped under its sloping edges
      const lo = rise * k / 6, w = half * (1 - (k + 0.9) / 6) - 0.4;
      if (w > 0.4) K.slab(11.1 - w, 11.1 + w, 43.2 + lo, 43.2 + lo + rise / 6, 0, 0.5, T.stone);
    }
    K.disc(11.1, 45, 0.6, 1, 0.24, T.pale);
    for (const s of [-1, 1]) {
      K.bar(11.1 + s * half, 43.3, 11.1, 43.3 + rise, 0.5, 0.95, 1.9, T.pale);
      K.bar(11.1 + s * (half - 2.2), 43.35, 11.1, 43.3 + rise - 0.9, 0.62, 0.3, 0.5, T.shade);
    }
    // The blind arch between the piers.
    K.arch(11.1, 31.2, 0.25, 5.1, 0.85, 0.5, T.stone, 15);
    for (const s of [-1, 1]) {
      K.slab(11.1 + s * 5.52 - 0.42, 11.1 + s * 5.52 + 0.42, 13, 31.2, 0, 0.45, T.stone);
      K.bar(11.1 + s * 6.5, 37.4, 11.1 + s * 3.6, 37.4, 0.12, 0.3, 0.24, T.stone);
      K.bar(11.1 + s * 6.5, 37.4, 11.1 + s * 6.5, 34.2, 0.12, 0.3, 0.24, T.stone);
      K.bar(11.1 + s * 6.5, 34.2, 11.1 + s * 3.6, 37.4, 0.12, 0.3, 0.24, T.stone);
    }
    K.slab(10.4, 11.8, 36.3, 38.9, 0, 1, T.pale);
    // The wing: three bays, round heads over square ones, with iron railings.
    for (const [k, x] of [26.9, 33.6, 40.3].entries()) {
      K.round(x, 30.2, 36.9, 3.9, {trim: T.pale, frame: T.bronze, ring: 0.6, seed: 11 + k});
      K.railing(x, 30.4, 3.7);
      K.sash(x, 18.4, 27.9, 3.9, {trim: T.pale, frame: T.bronze, up: 3, seed: 21 + k});
      K.railing(x, 18.6, 3.7);
    }
    K.slab(22.3, 45, 29.1, 30, 0, 0.6, T.pale);
    K.slab(22.3, 45, 40.9, 41.6, 0, 0.6, T.stone);
    K.slab(22.3, 45.2, 41.6, 43.5, 0, 1.2, T.pale);
    K.slab(22.3, 45.2, 43.1, 43.5, 0, 1.6, T.pale);
    K.slab(22.2, 45.1, 45.3, 45.8, -0.3, 0.4, T.shade);
    // The street floor: the lobby doors under the marquee, and a limestone shopfront in the wing.
    K.slab(0.4, 23.2, 0, 1.3, 0, 0.8, T.granite);
    K.slab(3.6, 18.6, 0, 11.4, 0, 0.06, T.dark);
    for (const [k, x] of [6.2, 11.1, 16].entries()) K.door(x, 4.2, 8.2, T.bronze, OFFICE, 31 + k);
    K.slab(3.6, 18.6, 8.4, 11.4, 0, 0.5, T.bronze);
    for (const x of [2, 20.2]) K.poster(x, 5.6, 0.85);
    K.slab(23.4, 44.8, 0, 14.6, 0, 0.55, T.stone);
    K.slab(23.4, 44.8, 0, 1.2, 0, 0.75, T.granite);
    K.slab(23.3, 44.9, 14.4, 15.1, 0, 0.85, T.pale);
    K.slab(26.2, 42.2, 1.2, 11.6, 0.4, 0.62, T.bronze);
    for (const [x, w] of [[29.2, 5.2], [39.2, 5.2]]) K.glass(x, 5.9, 0.66, w, 8.2, SHOP + 0.24, x);
    K.glass(34.2, 5.4, 0.66, 2.9, 7.4, SHOP, 5);
    for (const x of [29.2, 34.2, 39.2]) K.glass(x, 10.8, 0.66, x === 34.2 ? 2.9 : 5.2, 1, SHOP, 6);
    // The marquee: a dark box over the pavement with a lit letter board on each open side.
    const [a, b, deep] = [0.4, 25, 12.4], mid = (a + b) / 2;
    K.slab(a, b, 11, 14, 0.8, deep - 0.2, T.dark);
    K.slab(a + 0.3, b - 0.3, 10.9, 11, 1, deep - 0.5, T.soffit);
    for (let x = a + 1.6; x < b - 1; x += K.phone ? 4.4 : 2.2) for (let z = 2.2; z < deep - 1; z += K.phone ? 4.4 : 2.2) K.bulb(x, 10.85, z);
    const crest = (F, w, top, name) => { // the dark panel over a board: a stepped, bulb-lit crown between two scrolls
      F.box(0, 17.1, -0.25, w, 1.6, 0.4, T.dark);
      F.box(0, 18.3, -0.25, w * 0.72, 1.4, 0.4, T.dark);
      F.box(0, 19.2, -0.25, w * 0.4, 1.2, 0.4, T.dark);
      if (name) F.text(0, 17.75, 0.02, w * 0.66, 2.1, name, T.board, 3);
      F.fan(0, name ? 18.8 : 17.2, 0, top - (name ? 18.8 : 17.2), name ? 7 : 5);
      for (const s of [-1, 1]) {
        F.scroll(s * (w / 2 - 1.1), 17.5, 0, 1.15);
        F.bar(s * (w / 2 - 2), 18.6, s * w * 0.2, 19.6, 0, 0.36, 0.24, T.orange);
        F.bulbs(s * (w / 2 - 2), 18.6, s * w * 0.2, 19.6, 0.18);
      }
    };
    const front = K.at(mid, deep);
    front.letters(0, 11, 16.4, 0, b - a, ["THE PARAMOUNT THEATER", "215 EAST MAIN STREET"]);
    crest(front, b - a, 20.9, "PARAMOUNT");
    for (const s of [-1, 1]) {
      const side = K.side(s < 0 ? a : b, deep / 2 + 0.3, s);
      side.letters(0, 11, 16.4, 0, deep - 0.6, ["BUILT", "1931"]);
      crest(side, deep - 0.6, 20.2, "");
      K.bar(mid + s * 9, 20, mid + s * 9, 14, 6, 0.12, 0.12, T.iron);
    }
    // The tall sign on its brackets, square to the front, with its name on both faces.
    for (const y of [26, 40]) K.slab(13.1, 13.9, y, y + 1, 0, 3.4, T.dark);
    for (const s of [-1, 1]) {
      const B = K.side(13.5, 6, s);
      B.box(0, 39, 0.35, 5.1, 30, 0.7, T.red);
      for (const e of [-1, 1]) {
        B.box(e * 2.1, 39, 0.72, 0.75, 30, 0.14, T.orange);
        B.bulbs(e * 2.1, 24.6, e * 2.1, 53.4, 0.85);
        B.disc(e * 1.95, 53.6, 0.42, 0.95, 0.9, T.orange);
        B.disc(e * 1.6, 24.4, 0.42, 0.9, 0.9, T.orange);
        B.bulb(e * 1.95, 53.6, 0.98);
        B.bulb(e * 1.6, 24.4, 0.98);
      }
      B.disc(0, 54, 0.4, 1.5, 0.86, T.orange);
      B.fan(0, 53.6, 0.8, 2.7, 5);
      B.disc(0, 23.9, 0.4, 0.9, 0.86, T.orange);
      [..."PARAMOUNT"].forEach((c, k) => B.text(0, 51 - k * 3.05, 0.74, 3.6, 3.5, c, T.board, 1));
    }
  },
};
// The kit's own frame moved along the front, for a face parallel to it.
const moved = (K, x, z) => {
  const out = {...K};
  for (const [name, i] of [["box", 2], ["glass", 2], ["text", 2], ["disc", 2], ["bulb", 2], ["scroll", 2], ["fan", 2]])
    out[name] = (...v) => (v[0] += x, v[i] += z, K[name](...v));
  out.bar = (x0, y0, x1, y1, d, ...v) => K.bar(x0 + x, y0, x1 + x, y1, d + z, ...v);
  out.bulbs = (x0, y0, x1, y1, d, ...v) => K.bulbs(x0 + x, y0, x1 + x, y1, d + z, ...v);
  out.letters = (u, y0, y1, d, ...v) => K.letters(u + x, y0, y1, d + z, ...v);
  return out;
};

// ---------- the Jefferson Theater ----------
// Measured: the ledge over the doors 13.3 ft up and 3 ft deep, the cornice 43 ft up and 3.8 ft deep, the parapet 46.3.
const JEFFERSON = {
  row: 5887, name: "The Jefferson Theater", signs: ["node/2725854711"], from: [2342.5, -2187.1], to: [2307.4, -2173.5], pavement: 461.4,
  fields: [
    ["brick", TONE.brickOld, 0, [[0, -4], [37.6, -4], [37.6, 43], [0, 43]]],
    ["brick", TONE.brickOld, -1.2, [[0, 40], [37.6, 40], [37.6, 46], [0, 46]]],
  ],
  draw(K) {
    const T = TONE, W = 37.6, columns = [1.8, 13.1, 24.5, 35.8];
    // The street floor: stone piers in courses, the open lobby and a second door.
    K.slab(0, W, 0, 12, 0, 0.05, T.dark);
    for (const [x0, x1] of [[0, 4.4], [21.6, 26.6], [33.2, W]]) {
      K.slab(x0, x1, -3, 12, 0, 0.9, T.pale);
      for (let y = 1.6; y < 11.5; y += 1.65) K.slab(x0, x1, y, y + 0.12, 0.85, 0.94, T.shade);
    }
    for (const [k, x] of [7.6, 18.4].entries()) K.door(x, 5.2, 8.6, T.dark, OFFICE, 41 + k);
    for (const x of [7.6, 18.4]) K.glass(x, 10.2, 0.24, 5.2, 2, OFFICE, 43);
    for (const x of [11.4, 14.6]) K.slab(x - 0.45, x + 0.45, 0, 12, 0, 1.2, T.pale);
    K.poster(13, 5.4, 1.1, 2.9, 5.2);
    K.door(29.9, 4.4, 8.6, T.bronze, SHOP + 0.24, 47);
    K.glass(29.9, 10.2, 0.24, 4.4, 2, SHOP, 48);
    K.bulbs(4.8, 11.6, 21.2, 11.6, 1.1);
    // The ledge, with the street number.
    K.slab(-0.1, W + 0.1, 11.9, 12.7, 0, 2.4, T.pale);
    K.slab(-0.2, W + 0.2, 12.7, 13.3, 0, 3, T.white);
    K.text(W / 2, 12.3, 2.45, 2.2, 0.75, "110", T.dark, 0);
    // Four round columns with scrolled heads.
    for (const x of columns) {
      K.slab(x - 1.7, x + 1.7, 13.3, 13.9, 0, 3, T.stone);
      K.shaft(x, 13.9, 14.7, 1.35, 3, T.stone);
      K.shaft(x, 14.7, 26, 1.35, 2.5, T.column);
      K.shaft(x, 26, 36.2, 1.35, 2.3, T.column);
      for (let y = 18.4; y < 35; y += 3.8) K.shaft(x, y, y + 0.08, 1.35, 2.56, T.shade);
      K.shaft(x, 36.2, 36.8, 1.35, 2.6, T.stone);
      for (const s of [-1, 1]) {
        K.disc(x + s * 1.25, 37, 1.5, 0.62, 2.4, T.stone);
        K.disc(x + s * 1.25, 37, 2.72, 0.26, 0.1, T.shade);
      }
      K.slab(x - 1.6, x + 1.6, 37.4, 38, 0, 2.9, T.stone);
    }
    // Three bays: a tall round-headed window over white panels, a carved panel and a small window.
    for (const [k, x] of [7.45, 18.8, 30.15].entries()) {
      K.slab(x - 2.7, x + 2.7, 13.4, 20.2, 0, 0.3, T.white);
      for (const s of [-1, 1]) for (const [lo, hi] of [[14, 17.2], [17.8, 19.6]]) {
        K.slab(x + s * 1.3 - 0.95, x + s * 1.3 + 0.95, lo, hi, 0.28, 0.4, T.pale);
        K.slab(x + s * 1.3 - 0.75, x + s * 1.3 + 0.75, lo + 0.2, hi - 0.2, 0.34, 0.44, T.white);
      }
      for (const s of [-1, 1]) K.slab(x + s * 3.05 - 0.4, x + s * 3.05 + 0.4, 13.4, 20.2, 0, 0.45, T.shade);
      K.round(x, 20.2, 26, 5.4, {trim: T.shade, ring: 0.8, bars: 4, fan: true, seed: 51 + k});
      for (const y of [22, 23.9]) K.box(x, y, 0.13, 5.4, 0.1, 0.1, T.white);
      K.box(x, 23.1, 0.16, 0.5, 5.8, 0.2, T.white);
      K.slab(x - 0.45, x + 0.45, 28.4, 30.4, 0, 0.9, T.stone);
      K.slab(x - 2.1, x + 2.1, 31.4, 33.2, 0, 0.3, T.stone);
      K.disc(x, 32.3, 0.32, 0.6, 0.2, T.pale);
      for (const s of [-1, 1]) K.bar(x + s * 0.8, 32.3, x + s * 1.7, 32.6, 0.32, 0.4, 0.16, T.pale);
      K.sash(x, 34, 37.7, 3.7, {trim: T.white, across: 4, up: 4, seed: 61 + k, casing: 0.3});
    }
    // The white band with the name, the cornice and the parapet.
    K.slab(-0.05, W + 0.05, 38, 38.8, 0, 2.6, T.pale);
    K.slab(-0.05, W + 0.05, 38.8, 41.2, 0, 2.3, T.white);
    K.text(W / 2, 40, 2.36, 21, 1.9, "THE  JEFFERSON", T.ink, 0);
    for (const x of [1.8, 35.8]) {
      K.disc(x, 40, 2.36, 0.85, 0.12, T.pale);
      K.disc(x, 40, 2.42, 0.6, 0.12, T.white);
    }
    K.dentils(0.2, W - 0.2, 41.45, 2.6, T.pale);
    K.slab(-0.3, W + 0.3, 41.7, 42.4, 0, 3.4, T.white);
    K.slab(-0.5, W + 0.5, 42.4, 43, 0, 3.8, T.white);
    K.slab(0, W, 43, 45.8, -1.2, 1.2, T.white);
    K.slab(-0.1, W + 0.1, 45.8, 46.3, -1.4, 1.5, T.pale);
    for (const [x0, x1] of [[-0.1, 3.6], [12.8, 24.8], [34, W + 0.1]]) K.slab(x0, x1, 43, 46.3, 1, 1.55, T.white);
  },
};

// ---------- Miller's ----------
// Measured: the cornice 36.9 ft up and about 1 ft past the outline, and the awning from 13 ft at the wall to 8.7 ft at its
// edge, 4.9 ft out. The places of the windows were worked out from a photograph and the length of the wall.
const MILLERS = {
  row: 5878, name: "Miller's Downtown", signs: ["node/2725380311"], from: [2148.3, -2042.5], to: [2167.3, -2050.1], pavement: 457.1,
  fields: [
    ["brick", TONE.brickRed, 0, [[0, -3], [20.5, -3], [20.5, 36], [0, 36]]],
    ["brick", TONE.brickBack, -1, [[0, 28], [20.5, 28], [20.5, 36.5], [0, 36.5]]],
  ],
  draw(K) {
    const T = TONE, W = 20.5;
    // Two storeys of three plain windows with white frames.
    for (const [k, x] of [4.6, 10.2, 15.6].entries()) for (const [j, y] of [15.9, 26.2].entries()) {
      K.sash(x, y + 0.2, y + 5.9, 2.7, {across: 1, casing: 0, seed: 71 + 3 * j + k});
      for (const s of [-1, 1]) K.box(x + s * 1.48, y + 3.05, 0.12, 0.3, 6.1, 0.24, T.white);
      for (const v of [y + 0.05, y + 6.05]) K.box(x, v, 0.12, 3.2, 0.3, 0.24, T.white);
      K.box(x, y + 3, 0.2, 2.7, 0.24, 0.14, T.white);
    }
    // What is left of an old painted sign.
    K.text(14.4, 14.8, 0.03, 9, 0.95, "DRUG STORE", T.faded, 0);
    // The white cornice on its brackets, with the two gutter pipes under its ends.
    K.slab(0, W, 34.2, 34.7, 0, 0.35, T.white);
    K.slab(0, W, 34.7, 36, 0, 0.2, T.pale);
    for (let k = 0; k < 10; k++) K.bracket(0.6 + k * (W - 1.2) / 9, 36.05, 0.55, 1.5, 0.95, T.white);
    if (!K.phone) for (let k = 0; k < 9; k++) K.dentils(1.15 + k * (W - 1.2) / 9, 0.05 + (k + 1) * (W - 1.2) / 9, 35.5, 0.2, T.shade, 0.3);
    K.slab(-0.15, W + 0.15, 36, 36.5, -1, 1.15, T.white);
    K.slab(-0.3, W + 0.3, 36.5, 36.9, -1, 1.4, T.pale);
    for (const x of [0.35, W - 0.35]) {
      K.slab(x - 0.42, x + 0.42, 33.3, 34.2, 0, 0.75, T.white);
      K.slab(x - 0.18, x + 0.18, 14.4, 33.3, 0.05, 0.42, T.white);
      K.slab(x - 0.18, x + 0.18, -0.5, 12.8, 0.05, 0.42, T.white);
      for (const y of [18.5, 24.5, 30]) K.slab(x - 0.26, x + 0.26, y, y + 0.14, 0, 0.46, T.white);
    }
    // The street floor: two dark show windows on marble, and a door set back between them.
    K.slab(0.7, 18.7, 0, 13, 0, 0.06, T.dark);
    for (const [x0, x1] of [[0.8, 7.4], [11.8, 18.6]]) {
      K.slab(x0, x1, -0.5, 1.9, 0, 0.5, T.pale);
      K.slab(x0, x1, 1.9, 2.15, 0, 0.6, T.dark);
      K.glass((x0 + x1) / 2, 6.7, 0.42, x1 - x0, 9, HOME, x0);
      for (const x of [x0, x1]) K.box(x, 6.7, 0.42, 0.22, 9.2, 0.24, T.dark);
      K.box((x0 + x1) / 2, 11.3, 0.42, x1 - x0, 0.3, 0.24, T.dark);
    }
    K.door(9.6, 3.4, 7.6, T.dark, OFFICE, 77);
    K.glass(9.6, 9.6, 0.12, 3.4, 3, OFFICE, 78);
    // The white band over the green awning.
    K.slab(-0.1, W + 0.1, 12.9, 13.5, 0, 0.5, T.white);
    K.slab(-0.2, W + 0.2, 13.5, 14.1, 0, 0.85, T.white);
    K.awning(0.1, W - 0.1, 8.7, 13, 4.9, T.awning);
    K.text(14.6, 8.3, 4.94, 3.2, 0.85, "Miller's", T.white, 2);
    for (const s of [-1, 1]) K.side(s < 0 ? 0.1 : W - 0.1, 2.9, s).text(s * -0.4, 8.5, 0.05, 2.6, 0.8, "Miller's", T.white, 2);
  },
};

// ---------- the Whiskey Jar ----------
// Measured, in the 2015 lidar: the cornice 32.7 ft up and 2.3 ft deep, and the ledge over the street floor 13.2 ft up.
// The pavement falls 1.6 ft along the front, from the right to the left. A photograph shows the right half well and the
// left half at a sharp slant, so the left half has more of a guess in it.
const WHISKEY = {
  row: 5857, name: "The Whiskey Jar", survey: 2015, signs: ["node/3894530762", "node/10608571184"], from: [1852.6, -1904.7], to: [1879.9, -1935.7], pavement: 451.4,
  fields: [
    ["brick", TONE.brickDark, 0, [[0, -4], [41.3, -4], [41.3, 32], [0, 32]]],
    ["brick", TONE.brickBack, -1.2, [[0, 20], [41.3, 20], [41.3, 32], [0, 32]]],
    ...[[0, 2.6], [16.7, 19.1], [38.9, 41.3]].map(([a, b]) => ["tan", TONE.tanBrick, 0.37, [[a, 12], [b, 12], [b, 31], [a, 31]]]),
    ["tan", TONE.tanBrick, 0.21, [[0, 28.6], [41.3, 28.6], [41.3, 31.4], [0, 31.4]]],
    ...[[0, 1.2], [4.9, 7.2], [16.6, 20.6], [34.8, 36.7], [40.3, 41.3]].map(([a, b]) => ["tan", TONE.tanBrick, 0.37, [[a, -4], [b, -4], [b, 11.6], [a, 11.6]]]),
  ],
  draw(K) {
    const T = TONE, W = 41.3;
    // Pale brick piers over the whole height, and a pale band under the cornice.
    for (const [a, b] of [[0, 2.6], [16.7, 19.1], [38.9, W]]) K.slab(a, b, 12, 31, 0, 0.35, T.buff);
    K.slab(0, W, 28.6, 31.4, 0, 0.2, T.buff);
    // Upstairs: round-headed windows, two on the left and three on the right, under plain panels.
    for (const [k, x] of [7.4, 12.2, 24.4, 29.3, 34.2].entries()) {
      K.round(x, 15.6, 20.2, 3.2, {trim: T.buff, ring: 0.85, bars: 2, legs: false, seed: 81 + k});
      for (const s of [-1, 1]) K.slab(x + s * 1.98 - 0.44, x + s * 1.98 + 0.44, 19.4, 20.25, 0, 0.42, T.buff);
      for (const y of [17.1, 18.6]) K.box(x, y, 0.13, 3.2, 0.09, 0.1, T.white);
      K.slab(x - 2, x + 2, 14.9, 15.55, 0, 0.5, T.pale);
    }
    for (const [a, b] of [[5.4, 14.2], [22.4, 26.4], [27.3, 31.3], [32.2, 36.2]]) K.slab(a, b, 25, 26.9, 0, 0.12, T.buff);
    // The cornice.
    K.dentils(0.1, W - 0.1, 31.2, 0.5, T.buff, 0.7);
    K.slab(-0.1, W + 0.1, 31.4, 31.7, 0, 0.9, T.pale);
    for (const x of [1.3, 9.8, 17.9, 24.4, 29.3, 34.2, 40.1]) K.bracket(x, 32, 0.7, 1.7, 1.9, T.pale);
    K.slab(-0.2, W + 0.2, 31.9, 32.3, -1.2, 2.1, T.pale);
    K.slab(-0.3, W + 0.3, 32.3, 32.7, -1.2, 2.4, T.stone);
    // The ledge over the street floor.
    K.slab(0, W, 11.5, 12.3, 0, 0.7, T.tan);
    K.slab(-0.05, W + 0.05, 12.3, 12.8, 0, 1.1, T.tan);
    K.slab(-0.1, W + 0.1, 12.8, 13.2, 0, 1.5, T.tan);
    // The street floor: a wide dark opening in each half, with small panes over it, and a door at each end.
    for (const [a, b] of [[0, 1.2], [4.9, 7.2], [16.6, 20.6], [34.8, 36.7], [40.3, W]]) K.slab(a, b, -3, 11.6, 0, 0.35, T.buff);
    for (const [a, b, low] of [[7.2, 16.6, -1.2], [20.6, 34.8, 0]]) {
      const n = Math.round((b - a) / 3.55);
      K.slab(a, b, low - 1.5, 11.5, 0, 0.05, T.dark);
      K.slab(a, b, 8.8, 9.8, 0, 0.32, T.tan);
      for (let k = 0; k < n; k++) {
        const x = a + (b - a) * (k + 0.5) / n, w = (b - a) / n;
        K.glass(x, 10.6, 0.12, w - 0.3, 1.5, HOME, low + 93);
        K.glass(x, (low + 8.8) / 2, 0.12, w - 0.2, 8.6 - low, HOME, low + 93);
        for (const e of [x - w / 2, x + w / 2]) {
          K.box(e, 10.65, 0.18, 0.22, 1.7, 0.24, T.tan);
          K.box(e, (low + 8.8) / 2, 0.16, 0.3, 8.8 - low, 0.2, T.dark);
        }
        K.box(x, low + 0.4, 0.16, w, 0.8, 0.18, T.dark);
      }
    }
    for (const [x, c, low, seed] of [[38.5, T.sky, 0, 97], [3.05, T.dark, -1.4, 98]]) {
      K.door(x, 3.2, 7.2, c, OFFICE, seed);
      if (low) K.slab(x - 1.85, x + 1.85, low - 1, 0, 0, 0.7, T.granite);
      K.slab(x - 1.85, x + 1.85, 7.2, 7.7, 0, 0.5, c);
      K.glass(x, 9.5, 0.12, 3.2, 3.6, HOME, seed);
      K.slab(x - 1.85, x + 1.85, 11.2, 11.5, 0, 0.45, c);
      for (const s of [-1, 1]) K.slab(x + s * 1.7 - 0.17, x + s * 1.7 + 0.17, 0, 11.5, 0, 0.45, c);
    }
    K.text(38.5, 9.9, 0.16, 2.9, 0.95, "BRIGHTSIDE", T.pink, 0);
    K.text(38.5, 8.9, 0.16, 2.2, 0.6, "BEACH PUB", T.board, 0);
    // The hanging sign, square to the front, on its iron arm, and a bare arm over the door on the right.
    for (const [x, y] of [[18, 10.9], [39.6, 18.6]]) {
      const B = K.side(x, 0, 1);
      B.bar(0.3, y, 3.6, y, 0, 0.13, 0.13, T.iron);
      B.bar(0.3, y - 1, 1.4, y, 0, 0.1, 0.1, T.iron);
    }
    K.slab(17.9, 18.1, 7.9, 10.5, 0.9, 3.6, T.pink);
    for (const s of [-1, 1]) {
      const B = K.side(18 + s * 0.1, 2.25, s);
      ["THE", "WHISKEY", "JAR"].forEach((t, k) => B.text(0, 10.05 - k * 0.85, 0.03, k === 1 ? 2.4 : 1.4, 0.75, t, T.dark, 1));
    }
  },
};

// ---------- Mudhouse ----------
// Measured, in the 2015 lidar: the top 29 ft up, and the awning's edge about 9 ft up and 4.5 ft out. The photograph is
// of 2008 and stops at the upper windows, so the brick above them is a plain band.
const MUDHOUSE = {
  row: 5855, name: "Mudhouse", survey: 2015, signs: ["node/12117959542"], from: [1935.6, -1956.6], to: [1952.8, -1963.1], pavement: 453.3,
  fields: [
    ["brick", TONE.brickRed, 0, [[0, -3], [18.4, -3], [18.4, 29], [0, 29]]],
    ...[[0, 2.3], [17.5, 18.4]].map(([a, b]) => ["brick", TONE.brickRed, 0.3, [[a, -3], [b, -3], [b, 13.3], [a, 13.3]]]),
    ...[[0, 1], [6.9, 8], [12.6, 13.4], [17.4, 18.4]].map(([a, b]) => ["brick", TONE.brickRed, 0.22, [[a, 15.1], [b, 15.1], [b, 27.4], [a, 27.4]]]),
  ],
  draw(K) {
    const T = TONE, W = 18.4;
    // Three round-headed windows upstairs in heavy white surrounds.
    for (const [k, x] of [4.5, 10.45, 15.4].entries()) {
      K.round(x, 17.8, 23.6, 2.8, {trim: T.white, ring: 0.8, bars: 2, seed: 101 + k});
      K.box(x, 20.8, 0.15, 2.8, 0.22, 0.14, T.white);
      K.slab(x - 2.2, x + 2.2, 17.1, 17.8, 0, 0.7, T.white);
      for (const s of [-1, 1]) K.slab(x + s * 1.95 - 0.3, x + s * 1.95 + 0.3, 17.8, 19, 0, 0.45, T.white);
      K.slab(x - 0.4, x + 0.4, 25.6, 26.7, 0, 0.7, T.white);
    }
    K.dentils(0.1, W - 0.1, 27.8, 0.2, T.redwall);
    K.slab(-0.05, W + 0.05, 28.4, 29, -0.8, 0.5, T.shade);
    // The white cornice over the street floor.
    K.slab(0, W, 13.3, 13.9, 0, 0.4, T.pale);
    for (let k = 0; k < 7; k++) K.bracket(0.7 + k * (W - 1.4) / 6, 14.5, 0.45, 1.1, 0.8, T.white);
    K.slab(-0.05, W + 0.05, 14.5, 15.1, 0, 0.95, T.white);
    // The street floor: two red doors set back on the left, and two tall windows in a white frame.
    K.slab(2.3, 17.5, -1, 13.3, 0, 0.05, T.pale);
    for (const [x, w, seed] of [[3.8, 2.3, 111], [7.1, 2.8, 112]]) {
      K.door(x, w, 8, T.red, OFFICE, seed);
      K.slab(x - w / 2 - 0.3, x + w / 2 + 0.3, 8, 8.4, 0, 0.45, T.white);
    }
    for (const x of [9.35, 11.95, 15.75]) {
      const w = x === 9.35 ? 0.9 : 3.3;
      K.slab(x - w / 2 - 0.2, x + w / 2 + 0.2, 0, 1.6, 0, 0.45, T.pale);
      K.glass(x, 6.6, 0.12, w, 10, SHOP, x);
    }
    K.awning(2.1, 18.2, 9.8, 13.2, 4.5, T.canvas, 1.4, false);
    K.text(7.2, 9.1, 4.54, 6.4, 1.1, "MUDHOUSE", T.dark, 0);
  },
};

// ---------- the Twisted Branch Tea Bazaar ----------
// Measured, in the 2024 lidar: the cornice 39 ft up and the balcony about 10.5 ft up and 4 ft deep. The places of the
// windows were worked out from a photograph taken at a slant, so they are the roughest part.
const TEA = {
  row: 5447, name: "Twisted Branch Tea Bazaar", signs: ["node/3894472539"], from: [3001.1, -2450.1], to: [2979.4, -2441.6], pavement: 470.8,
  fields: [["brick", TONE.brickRed, -0.5, [[0, -3], [23.3, -3], [23.3, 38], [0, 38]]]],
  draw(K) {
    const T = TONE, W = 23.3;
    // The painted brick upstairs, with flat strips between the bays.
    K.slab(0, W, 10, 37.4, -0.5, 0.02, T.maroon);
    for (const [a, b] of [[0, 1.2], [15, 16.2], [22.1, W]]) K.slab(a, b, 10, 36, 0, 0.3, T.maroon);
    // Two storeys of three windows: square heads under white hoods, then round heads.
    for (const [k, x] of [5.3, 11.2, 19.1].entries()) {
      K.sash(x, 13.6, 22.4, 3.3, {trim: T.pale, across: 1, up: 2, seed: 121 + k});
      K.slab(x - 1.3, x + 1.3, 13, 13.6, 0.5, 1, T.leaf);
      K.round(x, 25.6, 31.4, 3, {trim: T.pale, ring: 0.6, bars: 2, seed: 124 + k});
      K.slab(x - 2.2, x + 2.2, 24.9, 25.5, 0, 0.6, T.pale);
    }
    for (const [a, b] of [[3, 13.5], [16.8, 21.4]]) {
      K.slab(a, b, 23, 23.6, 0, 0.5, T.pale);
      K.slab(a - 0.2, b + 0.2, 23.6, 24, 0, 0.9, T.pale);
      for (const x of [a + 0.3, b - 0.3]) K.bracket(x, 23, 0.45, 1.3, 0.6, T.pale);
    }
    K.slab(9.9, 12.5, 18.4, 21.4, 0.14, 0.2, T.awning);
    for (const [t, y] of [["TEA", 20.5], ["BAZAAR", 19.3]]) K.text(11.2, y, 0.23, 2.3, 0.9, t, T.board, 1);
    // The cornice on its brackets.
    K.slab(0, W, 35.2, 35.8, 0, 0.5, T.pale);
    for (let k = 0; k < 8; k++) K.bracket(0.6 + k * (W - 1.2) / 7, 37.6, 0.6, 1.8, 1.4, T.pale);
    K.dentils(0.2, W - 0.2, 37.1, 0.3, T.pale);
    K.slab(-0.1, W + 0.1, 37.6, 38.2, -0.8, 1.7, T.pale);
    K.slab(-0.2, W + 0.2, 38.2, 39, -0.8, 2.1, T.white);
    // The street floor: white carved piers, a shop window, the door and two more windows.
    K.slab(0, W, -2, 10, 0, 0.05, T.dark);
    for (const x of [1, W - 1]) {
      K.slab(x - 0.8, x + 0.8, -1, 9.2, 0, 0.6, T.white);
      K.slab(x - 0.45, x + 0.45, 2, 7.6, 0.55, 0.7, T.pale);
      K.slab(x - 1, x + 1, 9.2, 10, 0, 0.8, T.white);
    }
    K.slab(0, W, 8.8, 10.2, 0, 0.3, T.pale);
    K.slab(2, 9.6, -1, 1.4, 0, 0.4, T.granite);
    K.glass(5.8, 5.1, 0.12, 7.4, 7.2, SHOP + 0.24, 131);
    K.door(12, 3.2, 7.6, T.white, SHOP, 132);
    K.glass(12, 8.2, 0.12, 3.2, 1.1, SHOP, 133);
    K.text(12, 8.2, 0.18, 1.4, 0.7, "412", T.board, 0);
    for (const [x, w] of [[16, 3], [19.7, 3.6]]) K.glass(x, 4.9, 0.12, w, 7.6, SHOP, x);
    for (const x of [2.2, 9.6, 14, 17.7, 21.7]) K.box(x, 4.8, 0.2, 0.25, 8, 0.25, T.white);
    // The white balcony on its brackets and two thin posts, with its iron railing.
    K.slab(-0.1, W + 0.1, 10.1, 10.8, 0, 4.1, T.white);
    for (const x of [1.2, 8, 15, 22.1]) K.bracket(x, 10.1, 0.35, 1.3, 2.6, T.white);
    for (const x of [9.4, 15.6]) K.shaft(x, -0.5, 10.1, 3.8, 0.35, T.white);
    K.ovals(0, W, 11, 14.2, 4, T.pale);
    for (const s of [-1, 1]) K.side(s < 0 ? 0.05 : W - 0.05, 2, s).ovals(-2, 2, 11, 14.2, 0, T.pale);
    // The sign hung under the front of the balcony.
    K.slab(4.6, 8, 5.6, 10.1, 3.85, 3.95, T.red);
    K.slab(4.8, 7.8, 6.6, 9.2, 3.95, 4, T.leaf);
    K.disc(6.3, 7.9, 4.02, 0.8, 0.04, T.brass);
    K.text(6.3, 9.65, 4.03, 3.2, 0.6, "TWISTED BRANCH", T.board, 0);
    K.text(6.3, 6.1, 4.03, 3.2, 0.65, "TEA BAZAAR", T.board, 0);
  },
};

// ---------- the Anderson Brothers Building ----------
// Measured, in the 2015 lidar: the top 47.8 ft up, the ledges 16.8 and 28.7, the canopy 12.4 ft up and 6 ft deep, and the
// roof behind the front, which falls from 44 ft to 39 about 52 ft back. The footprint is one with its neighbours and
// carries one height, so the roof and the two brick sides are drawn here. The front is 46 ft of that longer wall.
const ANDERSON = {
  row: 9760, name: "The Anderson Brothers Building", survey: 2015, signs: ["node/2633347589"], from: [-3139.9, -727.6], to: [-3115.2, -766.4], pavement: 515.5,
  fields: [
    ["brick", TONE.brickBack, -0.6, [[0, -3], [46, -3], [46, 45], [0, 45]]],
    ["brick", TONE.brickOld, 46, [[0, 17], [54, 17], [54, 39], [0, 45]], 1],
    ["brick", TONE.brickOld, 0, [[0, 24], [54, 24], [54, 39], [0, 45]], -1],
  ],
  draw(K) {
    const T = TONE, W = 46, bay = (W - 1.2) / 7;
    K.slab(0, W, 16, 45.4, -0.6, 0.02, T.paint);
    K.slab(0, W, 38.6, 39, -54, -0.6, T.granite); // the roof behind
    K.slab(0, W, 24, 39, -54, -53.6, T.redwall);
    // Two storeys of seven tall windows, each between slender columns.
    for (let k = 0; k < 7; k++) {
      const x = 0.6 + bay * (k + 0.5);
      for (const [j, [sill, head]] of [[19.2, 26.6], [30.8, 38]].entries()) {
        K.sash(x, sill, head, 2.7, {trim: T.paint, across: 1, up: 2, seed: 141 + 7 * j + k});
        for (const s of [-1, 1]) {
          const u = x + s * 2.35;
          K.shaft(u, sill + 0.6, head, 0.45, 0.6, T.paint);
          K.slab(u - 0.45, u + 0.45, sill - 1.7, sill + 0.6, 0, 0.8, T.paint);
          K.slab(u - 0.25, u + 0.25, sill - 1.3, sill - 0.2, 0.8, 0.86, T.paintShade);
          K.slab(u - 0.45, u + 0.45, head, head + 0.7, 0, 0.85, T.paintShade);
        }
        K.slab(x - 1.7, x + 1.7, head + 0.7, head + 1, 0, 0.5, T.paint);
      }
    }
    for (const y of [16.2, 27.8]) {
      K.slab(-0.1, W + 0.1, y, y + 0.6, 0, 0.8, T.paint);
      K.slab(-0.2, W + 0.2, y + 0.6, y + 1, 0, 1.1, T.paint);
    }
    // The cornice, the name, and the two raised pieces on the top.
    K.dentils(0.2, W - 0.2, 39.6, 0.2, T.paintShade, 0.8);
    for (let k = 0; k <= 14; k++) K.bracket(0.4 + k * (W - 0.8) / 14, 42.2, 0.55, 2, 1.3, T.paint);
    K.slab(-0.2, W + 0.2, 42.2, 43, -0.6, 1.8, T.paint);
    K.slab(0, W, 43, 45.4, -0.6, 0.3, T.paint);
    K.slab(-0.1, W + 0.1, 45.4, 45.9, -0.8, 0.8, T.paint);
    for (let k = 0; k < (K.phone ? 14 : 28); k++) K.disc(0.8 + (W - 1.6) * (k + 0.5) / (K.phone ? 14 : 28), 43.35, 0.34, 0.24, 0.12, T.paintShade);
    for (const [x, word] of [[9.5, "ANDERSON"], [W - 9.5, "BROTHERS"]]) {
      K.text(x, 44.55, 0.36, 8.8, 1.6, word, T.granite, 0);
      K.slab(x - 4.6, x + 4.6, 45.9, 47.2, -0.6, 0.5, T.paint);
      K.slab(x - 2.8, x + 2.8, 47.2, 47.8, -0.6, 0.6, T.paint);
      for (let u = x - 3.8; u < x + 4; u += 0.95) K.box(u, 46.55, 0.55, 0.45, 0.7, 0.1, T.paintShade);
    }
    // The street floor: white piers, wide windows with red panels, and an arched doorway on the right.
    K.slab(0, W, -3, 1.5, 0, 0.3, T.redwall);
    K.slab(0, W, 1.5, 16.2, 0, 0.05, T.paint);
    for (const [a, b] of [[1.2, 15], [23.5, 37]]) {
      K.glass((a + b) / 2, 6.6, 0.1, b - a, 10, SHOP + 0.24, a);
      for (let k = 0; k <= 4; k++) K.box(a + (b - a) * k / 4, 6.6, 0.16, 0.2, 10.2, 0.2, T.iron);
      K.slab(a, b, 1.7, 4.2, 0.12, 0.2, T.red);
      K.text((a + b) / 2, 3, 0.23, 7, 1.2, "CVS/pharmacy", T.board, 0);
    }
    K.door(17.4, 3.4, 8.6, T.iron, SHOP, 161);
    K.door(20.9, 3.4, 8.6, T.iron, SHOP, 162);
    K.glass(19.15, 10.2, 0.12, 6.9, 2.6, SHOP, 163);
    K.round(41.5, 1.5, 9, 4.2, {trim: T.paint, frame: T.iron, ring: 0.7, bars: 2, seed: 164, room: OFFICE});
    // The flat canopy, hung on chains, and the shop's signs.
    K.slab(0, 40, 11.8, 12.8, 0, 6, T.paint);
    K.text(14, 12.3, 6.04, 7, 0.85, "CVS/pharmacy", T.red, 0);
    for (let k = 0; k < 5; k++) K.side(1 + k * 9.6, 0, 1).bar(-5.8, 12.8, -0.1, 16.3, 0, 0.14, 0.14, T.iron);
    for (const s of [-1, 1]) {
      const B = K.side(17 + s * 0.12, 3, s);
      B.disc(0, 10, 0, 1.5, 0.1, T.white);
      B.text(0, 10.2, 0.07, 2.2, 1.1, "CVS", T.red, 0);
    }
    // The painted sign high on the brick side.
    const B = K.side(W, 0, 1);
    B.slab(2, 36, 33, 42.4, 0, 0.06, T.dark);
    [..."BOOKS"].forEach((c, k) => B.text(4, 41.2 - k * 1.7, 0.09, 1.7, 1.7, c, T.shade, 0));
    B.slab(6, 6.25, 33.4, 42, 0.06, 0.1, T.shade);
    ["UNIVERSITY", "TEXT BOOKS", "ANDERSON BROS"].forEach((t, k) => B.text(21, 40.6 - k * 2.9, 0.09, [20, 26, 28][k], 2.6, t, T.shade, 0));
  },
};

export const FACADES = [PARAMOUNT, JEFFERSON, MILLERS, WHISKEY, MUDHOUSE, TEA, ANDERSON];
for (const f of FACADES) {
  const dx = f.to[0] - f.from[0], dy = f.to[1] - f.from[1], len = Math.hypot(dx, dy);
  Object.assign(f, {x0: f.from[0], y0: f.from[1], len, nx: dy / len, ny: -dx / len});
}
/** The OpenStreetMap places whose names a drawn front already carries, so no other sign board takes them. */
export const LETTERED = new Set(FACADES.flatMap(f => f.signs));
export const facadeOf = row => FACADES.find(f => f.row === row);

/** Where a wall stands against a front: feet along it at each end, or null when it looks another way or stands apart. */
function along(f, w) {
  if (w.nx * f.nx + w.ny * f.ny < 0.99) return null;
  const on = (x, y) => [(x - f.x0) * -f.ny + (y - f.y0) * f.nx, (x - f.x0) * f.nx + (y - f.y0) * f.ny];
  const [a, da] = on(w.x0, w.y0), [b, db] = on(w.x1, w.y1);
  return Math.abs(da) < 2 && Math.abs(db) < 2 ? [a, b] : null;
}
/** A City footprint can join several buildings under one long wall. It is cut where a front begins and ends. */
function cut(p, f) {
  for (let k = p.walls.length - 1; k >= 0; k--) {
    const w = p.walls[k], at = along(f, w);
    if (!at) continue;
    const [a, b] = at, parts = [0, ...[0, f.len].filter(u => u > a + 1 && u < b - 1).map(u => (u - a) / (b - a)), 1];
    if (parts.length === 2) continue;
    const mix = (from, to, t) => from + (to - from) * t;
    p.walls.splice(k, 1, ...parts.slice(1).map((t, i) => ({...w, len: w.len * (t - parts[i]),
      x0: mix(w.x0, w.x1, parts[i]), y0: mix(w.y0, w.y1, parts[i]), x1: mix(w.x0, w.x1, t), y1: mix(w.y0, w.y1, t),
      z0: mix(w.z0, w.z1, parts[i]), z1: mix(w.z0, w.z1, t)})));
  }
}
/** The walls of a plan that a drawn front covers: wall index -> {facade, first}, where the front begins on the first.
    It may cut a long wall of the plan first, so ask before anything keeps a wall's index. */
export function drawnWalls(p) {
  const f = facadeOf(p.row), out = new Map();
  if (!f) return out;
  cut(p, f);
  p.walls.forEach((w, k) => {
    const at = along(f, w);
    if (at && at[0] > -1 && at[1] < f.len + 1) out.set(k, {facade: f, first: at[0] < 1});
  });
  return out;
}

export function facadeGroup(THREE, facade, {mats, sky, phone, lantern, year = 0}) {
  const out = {blocks: [], glass: [], labels: [], lit: []};
  const K = kit(out, facade, undefined, undefined, phone);
  K.at = (x, z) => moved(K, x, z);
  facade.draw(K);
  const run = assemble(THREE, {...out, mats, sky, lantern, name: facade.name,
    illustration: `${facade.name}: its colours, windows, stonework, doors, signs and lights, drawn after photographs`});
  let step;
  do step = run.next(); while (!step.done);
  step.value.userData.row = facade.row;
  // The building's year, so stone, frames and signs take its colour when buildings are coloured by age (time.mjs).
  // Glass stays dark, as in every other building.
  for (const {geometry: g, material} of step.value.children) if (material === mats.solid) {
    const n = g.attributes.position.count;
    g.setAttribute("era", new THREE.BufferAttribute(new Float32Array(2 * n).map((_, i) => (i % 2 ? 0 : year || 1)), 2));
  }
  return step.value;
}
