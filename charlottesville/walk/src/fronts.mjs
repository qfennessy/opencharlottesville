// Fronts: how the Walk draws a Medford structure in Illustrated mode, worked out from its records.
// Pure functions, no three.js, so Node tests can run them.
//
// Records: the MassGIS outline, the City height when one is recorded, and the assessor style, storeys,
// year and use of the structure's rank 1 parcel (data/medford/walk/fronts/, medford_walk/fronts.py).
// Everything a plan adds is illustration: the roof form, wall finish, paint, storey lines, window bays,
// the door and stoop, and a shopfront. A roof is fitted inside the recorded height, never above it.
// A structure with no recorded height is raised from its parcel's assessor storeys only when it is the
// largest structure on that parcel; the plan says so (plan.drawnFrom), and Geometry mode never asks.
//
// Units are feet on the Medford grid: x east, y north, z up (NAVD88 from the terrain).

import {inRings} from "./geo.mjs";
import {wings} from "./wings.mjs";

export const STOREY_FT = 10.5;
export const BAY_FT = 8.1;

export function hash(n) {
  n = Math.imul((n | 0) ^ 0x9e3779b9, 0x85ebca6b);
  n ^= n >>> 13;
  n = Math.imul(n, 0xc2b2ae35);
  return (n ^ (n >>> 16)) >>> 0;
}

/** The fronts file as a lookup: get(source_row) -> assessor fields of the structure's parcel, or null. */
export function frontsTable(json) {
  const byRow = new Map();
  for (const [row, parcel, main, share] of json.structures) byRow.set(row, [parcel, main, share]);
  // The City records one use for a parcel. Where a parcel holds a parking garage and a row of shops, or a fire station
  // and a gym, the use belongs to the building whose name says so, and the others are `astray`: no use is known for them. So is a building with a name that says something else.
  const ONE = {"Parking Structure": /garage|parking/i, "Fire Station (Staffed)": /fire|rescue|station/i}, named = new Set();
  const saysSo = p => !!ONE[json.uses[p[7]]]?.test(p[11]);
  for (const p of json.parcels) if (saysSo(p)) named.add(p[0]);
  return {
    snapshot: json.snapshot,
    /** The year on record of a parcel's main building, or 0. A shed does not take the year of the house (time.mjs). */
    built(row) {
      const s = byRow.get(row);
      return s && s[1] && json.parcels[s[0]][4] || 0;
    },
    years: () => json.structures.map(s => s[2] && json.parcels[s[1]][4] || 0).filter(Boolean).sort((a, b) => a - b),
    get(row) {
      const s = byRow.get(row);
      if (!s) return null;
      const [loc, use, style, stories, year, units, front, useDesc, address, walls, roof, name] = json.parcels[s[0]];
      return {loc, use, address: address || "", walls: walls || "", roof: roof || "", name: name || "", style: json.styles[style], stories, year, units, front: json.fronts[front],
        useDesc: json.uses[useDesc], main: !!s[1], share: s[2],
        astray: !!ONE[json.uses[useDesc]] && (named.has(loc) || !!name) && !saysSo(json.parcels[s[0]])};
    },
  };
}

// ---------- geometry helpers ----------

/** The outer rings of a structure in feet, largest first, each counter-clockwise, with its area. */
export function outlines(b) {
  const out = [];
  for (const poly of b[5]) {
    const r = poly[0], pts = [];
    for (let k = 0; k < r.length; k += 2) pts.push([r[k] / 10, r[k + 1] / 10]);
    if (pts.length > 2 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]) pts.pop();
    let a = 0;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1];
    if (a < 0) pts.reverse();
    // Drop repeated and nearly collinear points so walls are whole runs.
    const clean = [];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[(i + pts.length - 1) % pts.length], q = pts[i], n = pts[(i + 1) % pts.length];
      const ax = q[0] - p[0], ay = q[1] - p[1], bx = n[0] - q[0], by = n[1] - q[1];
      const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
      if (la < 0.3) continue;
      if (lb > 0.3 && Math.abs(ax * by - ay * bx) / (la * lb) < 0.035 && ax * bx + ay * by > 0) continue;
      clean.push(q);
    }
    if (clean.length >= 3) out.push({pts: clean, area: Math.abs(a) / 2, holes: poly.length - 1});
  }
  return out.sort((p, q) => q.area - p.area);
}

/** The smallest rectangle around a ring: centre, long axis (unit), half length and half width, and fill. */
export function orientedBox(pts, area) {
  let best = null;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (len < 1e-6) continue;
    const ux = (q[0] - p[0]) / len, uy = (q[1] - p[1]) / len;
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const [x, y] of pts) {
      const a = x * ux + y * uy, b = -x * uy + y * ux;
      a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b);
    }
    const s = (a1 - a0) * (b1 - b0);
    if (!best || s < best.s) best = {s, ux, uy, a0, a1, b0, b1};
  }
  const {ux, uy, a0, a1, b0, b1, s} = best;
  const ca = (a0 + a1) / 2, cb = (b0 + b1) / 2;
  const cx = ca * ux - cb * uy, cy = ca * uy + cb * ux;
  let ax = ux, ay = uy, L = (a1 - a0) / 2, W = (b1 - b0) / 2;
  if (W > L) [ax, ay, L, W] = [-uy, ux, W, L];
  return {cx, cy, ax, ay, L, W, fill: s > 0 ? area / s : 0};
}

// ---------- the look, chosen from the assessor record (illustration) ----------

const PAINT = ["#f7f3e4", "#b3d3d0", "#d2c3a6", "#83a893", "#a9c0d4", "#e3d8ac", "#8fb0c8", "#f3ecd8", "#e8c8b0",
  "#a3b59c", "#dfe5df", "#6590ae", "#f6d68e", "#4f8093", "#86a67c", "#c6c39f", "#7298c4", "#efe2c6", "#c6d8bd",
  "#bd5f49", "#6f8f52", "#dba148", "#446e92", "#9c5a72", "#efcd6b", "#5a7a50", "#c4463a", "#36607f", "#e5b48e"];
// Quiet paints for the houses of a neighbourhood that is gone (then.mjs). No record gives their colours, so none of them is loud.
const QUIET = ["#f7f3e4", "#efe6d2", "#dfe5df", "#e6dcc0", "#d2c3a6", "#d9d4c4", "#c9c8b6"];
const TRIM = ["#efe8d6", "#ede6db", "#fbf8f0", "#e7e4dc", "#f4efe2", "#2f3a33", "#e9dfc5", "#4a3f36"];
const ACCENT = ["#3f5054", "#4f5a44", "#704738", "#354b57", "#745d50", "#454744", "#7a3b32", "#2f3f4f"];
const BRICK = ["#ffffff", "#f3e6dc", "#e8ddd8", "#fbeee2"];
const STUCCO = ["#e6dac0", "#dccba8", "#ece4d2", "#cdbfa2", "#d8caa6"];
const ROOFS = [[0.58, 0.58, 0.6], [0.5, 0.47, 0.45], [0.42, 0.44, 0.48], [0.62, 0.56, 0.5], [0.36, 0.37, 0.4]];

const lum = c => {
  const n = parseInt(c.slice(1), 16);
  return (0.3 * (n >> 16) + 0.59 * ((n >> 8) & 255) + 0.11 * (n & 255)) / 255;
};
/** Trim colour: mostly whites and creams; a dark trim only on a light wall, a light one on a dark wall. */
function trimFor(wall, seed) {
  const t = TRIM[seed % TRIM.length];
  return lum(t) < 0.4 && lum(wall) < 0.62 ? TRIM[(seed >>> 5) % 5] : t;
}

// Medford assessor styles in the words the shared Cambridge detail code reads (viewer/details.js period()).
const PERIOD_WORDS = [[/^Col|Garr|Tudor/i, "COLONIAL"], [/Cape/i, "CAPE"], [/Victorian/i, "VICTORIAN"],
  [/3 Family/i, "THREE-DECKER"], [/2 Family|Duplex|Conv 2/i, "TWO-FAMILY"], [/Convent/i, "CONVENTIONAL"],
  [/Modern|Contemp/i, "MODERN"], [/Mid\/Hi|Office/i, "CONDO-MID"], [/4-8|Apart|Garden|Dorm/i, "APARTMENTS"]];

/** Wall finish for the City assessor's ExternalWalls words (a record; the exact colour is illustration). */
const WALLS = [[/block|precast/i, "block"], [/^brick|masonry$/i, "brick"], [/stucco|drivet/i, "stucco"], [/stone/i, "tan"],
  [/asbestos|shingle|shakes/i, "shingle"], [/\S/, "boards"]];
/** Roof tint for the City assessor's Roof words. */
const COVERS = [[/metal/i, [[0.62, 0.65, 0.66], [0.44, 0.5, 0.47], [0.55, 0.36, 0.32]]], [/copper/i, [[0.42, 0.6, 0.53]]], [/slate/i, [[0.36, 0.39, 0.44]]],
  [/tile/i, [[0.66, 0.42, 0.32]]]];

export function periodStyle(style) {
  for (const [re, word] of PERIOD_WORDS) if (re.test(style || "")) return word;
  return String(style || "").toUpperCase();
}

/** A name that says a building is a church, and not a street named for one. One name in OpenStreetMap is misspelt. */
export const CHURCH = /\b(church|chapel|synagogue|chruch)\b(?! (st|street|rd|road|hill|ave|avenue|office|preschool)\b)/i;
/** A parcel's main building that the City records as a church, or whose name says so. */
export const isChurch = info => !!info?.main && (/church/i.test(info.useDesc || "") || CHURCH.test(info.name || ""));
/**
 * The drawing class of a structure: the parcel's front class for its largest structure, otherwise a
 * garage or shed when small, or a house-like secondary building.
 */
export function classOf(info, area) {
  if (!info) return area < 450 ? "outbuilding" : "other";
  if (info.astray) return area < 450 ? "outbuilding" : area < 12000 ? "shop" : "workplace";
  if (!info.main) return area < 900 ? "outbuilding" : info.front === "house" ? "house" : info.front;
  if (info.front === "house" && area < 300) return "outbuilding";
  if (CHURCH.test(info.name) && !info.style && info.front !== "civic") return "civic"; // beyond the city, where only its name says so
  return info.front;
}

// ---------- what is known of a roof (data/walk/roofs.json, build/roof_look.py) ----------

const FORMS = ["", "flat", "gable", "hip"];
// The mean brightness of the two roof textures, in linear light: a measured colour is divided by it, so the drawn roof
// comes out in that colour.
const SHINGLE_LIGHT = 0.5, FLAT_LIGHT = 0.54;

/**
 * The roofs file as a lookup: get(row) -> {colour, colourFrom, form, pitch, angle, shapeFrom, brick, wings}, or undefined.
 * `wings` is {from, pitch, tall: [the height of each wing's ridge as a share of the main one, -1 where not seen]}.
 */
export function roofsTable(json) {
  const table = new Map(json.rows.map(([row, colour, colourFrom, form, pitch, angle, shapeFrom, brick]) => [row, {
    colour: /^[0-9a-f]{6}$/i.test(colour) ? "#" + colour : "", colourFrom: ["", "photo 2018", "osm", "photo 2025"][colourFrom] || "", form: FORMS[form], pitch: pitch / 100,
    angle: angle < 0 ? null : angle, shapeFrom: ["", "lidar 2015", "lidar 2024", "osm"][shapeFrom], brick: !!brick}]));
  for (const [row, from, pitch, ...tall] of json.wings || [])
    table.set(row, {colour: "", colourFrom: "", form: "", pitch: 0, angle: null, shapeFrom: "", brick: false, ...table.get(row),
      wings: {from: ["", "lidar 2015", "lidar 2024"][from], pitch: pitch / 100, tall: tall.map(t => (t < 0 ? -1 : t / 100))}});
  return table;
}

/** "#rrggbb" in linear light. A white roof is held back a little, so it does not glare. */
export function linearColour(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255].map(v => {
    const c = Math.min(v, 225) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
}

/**
 * The roof of a building: the measured or tagged shape where there is one, else the guess of roofOf. `box` comes back
 * turned so that its long axis (ax, ay) runs along the ridge.
 */
export function knownRoof(known, cls, info, box, seed) {
  const guess = roofOf(cls, info, box, seed);
  if (!known?.form) return {...guess, box};
  if (known.form === "flat") return {form: "flat", from: known.shapeFrom, box};
  // A hip over an outline with a large notch would hang in the air over it.
  const form = known.form === "hip" && box.fill <= 0.86 ? "gable" : known.form;
  const turned = known.angle !== null && Math.abs(Math.cos(known.angle * Math.PI / 180) * box.ax + Math.sin(known.angle * Math.PI / 180) * box.ay) < 0.7;
  return {form, from: known.shapeFrom, pitch: known.pitch > 0 ? known.pitch : guess.pitch || 0.5,
    box: turned ? {...box, ax: -box.ay, ay: box.ax, L: box.W, W: box.L} : box};
}

/**
 * The look of a structure: wall finish (boards, shingle, brick, tan, stucco or block), paint, trim and
 * door colours, window shape and roof tint. All illustration; the assessor style and year only steer it.
 */
export function lookOf(row, cls, info, known = null, area = 0) {
  const seed = hash(row);
  const year = info?.year || 0;
  const style = periodStyle(info?.style);
  let finish;
  const r = (seed >>> 8) % 100;
  if (cls === "house" || cls === "threedecker" || cls === "outbuilding" || cls === "other")
    finish = cls === "outbuilding" ? (r < 70 ? "boards" : "stucco") :
      r < 66 ? "boards" : r < 84 ? "shingle" : year && year < 1950 && r < 93 ? "brick" : "stucco";
  else if (cls === "apartment") finish = r < 55 ? "brick" : r < 80 ? "tan" : "stucco";
  else if (cls === "shop") finish = r < 50 ? "brick" : r < 70 ? "tan" : "stucco";
  else if (cls === "office" || cls === "workplace" || cls === "civic") finish = r < 45 ? "brick" : r < 70 ? "tan" : "stucco";
  else finish = r < 60 ? "block" : r < 80 ? "brick" : "stucco";
  if (info?.walls && (cls !== "outbuilding" || info.then)) finish = WALLS.find(([re]) => re.test(info.walls))[1];
  else if (info && !info.walls && cls === "civic") finish = "brick"; // schools, churches and the University are mostly brick here: illustration
  // A club house or a hall beyond the city, of which no record says more than its outline: not a painted wooden house.
  else if (!info?.walls && !info?.style && area > 7000 && /^(house|other)$/.test(cls)) finish = "brick";
  // OpenStreetMap's word that a building is brick, where the City states no wall material.
  if (known?.brick && !info?.walls && cls !== "outbuilding") finish = "brick";
  const seen = known?.colour ? linearColour(known.colour) : null;
  const cover = info?.roof && COVERS.find(([re]) => re.test(info.roof));
  const masonry = finish === "brick" || finish === "tan";
  const own = info?.house ? hash(info.house) : seed; // the parts of one house have the same paint
  const wall = info?.house && !masonry ? QUIET[own % QUIET.length] : masonry ? BRICK[(seed >>> 4) % BRICK.length] :
    finish === "stucco" || finish === "block" ? STUCCO[(seed >>> 4) % STUCCO.length] : PAINT[(seed >>> 10) % PAINT.length];
  // An older masonry block (before 1950, or of no recorded year) keeps punched windows with stone sills
  // and lintels even where its assessor style reads as an office: the detail bays take an apartment
  // style word for it (bayStyle) and its far walls the single-window mask.
  const oldMasonry = masonry && cls !== "industrial" && (!year || year < 1950);
  const shape = info?.then ? (cls === "shop" ? "paired" : "single") : cls === "industrial" || ((cls === "office" || cls === "workplace") && !oldMasonry) || style === "MODERN" || style === "CONDO-MID" ||
    (year >= 1960 && cls !== "house") ? "modern" :
    cls === "threedecker" || cls === "apartment" || cls === "shop" || /COLONIAL/.test(style) ? "paired" : "single";
  const bayStyle = oldMasonry && /MODERN|CONTEMP|CONDO-?MID|OFFICE|LAB/.test(style) ? "APARTMENT" : style;
  return {
    seed, finish, wall, shape, year, style, bayStyle,
    kind: finish === "boards" || finish === "shingle" ? "wood" : masonry ? "brick" : "stucco",
    trim: trimFor(wall, own),
    accent: ACCENT[(own >>> 3) % ACCENT.length],
    cover: known?.colour || "",
    roofTint: seen ? seen.map(v => v / SHINGLE_LIGHT) : cover ? cover[1][(seed >>> 6) % cover[1].length] : ROOFS[(seed >>> 6) % ROOFS.length],
    flatTint: seen ? seen.map(v => v / FLAT_LIGHT) : Array(3).fill(0.62 + ((seed >>> 20) % 10) * 0.025),
  };
}

// The middle slope of the 6,400 houses here whose roof the laser measured, by the style the assessor records, or with none.
const housePitch = style => /Church/i.test(style) ? 0.7 : (/^[12]\.5 St|Cape/i.test(style) ? 0.72 : /Attached/i.test(style) ? 0.4 : /Ranch|Split|^1 St/i.test(style) ? 0.42 : /^2 St|Col|Convent|Family/i.test(style) ? 0.57 : 0.5);

/**
 * The roof of a house with wings, or null: a ridge for each part (wings.mjs). Where they run is a guess, unless the laser
 * confirms it (`measured`, from build/wing_roofs.py), which also gives the slope and how high each wing goes.
 */
export function wingedRoof(main, info, box, measured = null) {
  const style = info?.style || "";
  if (box.fill > 0.86 && !isChurch(info) || /Built Up|Rubber|Roll/.test(info?.roof || "") || /Modern|Contemp/i.test(style)) return null;
  const parts = wings(main.pts, box, isChurch(info) ? 32 : undefined);
  if (!parts || measured?.tall.length !== parts.length - 1) return parts && {form: "gable", pitch: housePitch(isChurch(info) ? "Church" : style), box, parts};
  measured.tall.forEach((t, i) => { if (t >= 0) parts[i + 1].tall = t; });
  return {form: "gable", from: measured.from, pitch: measured.pitch, box, parts};
}

/** Roof form and pitch (rise over half span), from the class and assessor style. Illustration. */
export function roofOf(cls, info, box, seed) {
  const style = info?.style || "";
  const rect = box.fill > 0.86;
  if (cls === "threedecker" || cls === "apartment" || cls === "shop" || cls === "office" || cls === "workplace" || cls === "industrial")
    return {form: "flat"};
  if (cls === "civic") return /Church/i.test(style) && box.W < 40 ? {form: "gable", pitch: 1.0} : {form: "flat"};
  if (/Built Up|Rubber|Roll/.test(info?.roof || "")) return {form: "flat"};
  if (box.W > 24 || box.fill < 0.6) return {form: "flat"};
  if (cls === "outbuilding") return rect && box.W < 14 ? {form: "gable", pitch: 0.45} : {form: "flat"};
  if (/Modern|Contemp/i.test(style)) return {form: "flat"};
  let pitch = housePitch(style);
  // An irregular outline under one ridge would make a steep tower of a roof: keep it low.
  if (!rect) pitch *= 0.6;
  const hip = rect && ((/Ranch|Bungalow|^1 St/i.test(style) && seed % 3 === 0) || (/Col|Convent|Family|^2 St/i.test(style) && seed % 7 === 0));
  return {form: hip ? "hip" : "gable", pitch};
}

// ---------- the plan ----------

/**
 * A structure's drawing plan, or null when it is drawn as a plain marker.
 *   b      walk tile structure [row, struct, imageryDate, imagery, type, rings]
 *   box    {base, top, height} from meshes.boxOf (height null when none is recorded)
 *   info   fronts table entry or null
 *   ground (x, y) -> z
 *   known  what roofsTable knows of its roof, or null: a measured or tagged colour and shape take the place of guesses
 *   index  the street index (streetIndex), when known: a masonry block's ground storey is set to the
 *          street it fronts
 * Returns {row, cls, look, roof, base, floor, eave, top, levels, storey, rings, walls, drawnFrom, ...}.
 * walls: [{x0, y0, x1, y1, len, nx, ny, z0, z1, body}] where z0/z1 are the tops at each end (a gable end
 * rises to its peak), and body is true for a wall that carries storeys of windows.
 */
export function plan(b, box, info, ground, index = null, known = null) {
  // Only the tallest of a building's measured roof levels (meshes.mjs roofParts) has the storeys on record.
  if (b.whole && info && b.part < b.levels.parts.length - 1) info = {...info, stories: 0};
  // A wall between two parts looks into the building, so no door or shopfront goes on it.
  const parent = b.whole || b.row?.[5]; // a home in a row of houses (rowhouses.mjs) shares walls with the next
  const inner = w => !!parent && parent.some(poly => inRings(((w.x0 + w.x1) / 2 + w.nx * 1.5) * 10, ((w.y0 + w.y1) / 2 + w.ny * 1.5) * 10, poly));
  const shapes = outlines(b);
  if (!shapes.length) return null;
  const main = shapes[0];
  const area = shapes.reduce((a, s) => a + s.area, 0);
  const decks = parkingDecks(info, area, box.height);
  let cls = decks ? "industrial" : classOf(info, area);
  const store = !decks && storeOf(b, info, cls, area, box.height);
  if (store) cls = "shop";
  let top = box.top, drawnFrom = 0, shed = false;
  if (box.height === null) {
    // Height not recorded: only the largest structure on its parcel, with assessor storeys, is raised.
    const st = info && info.main && info.stories > 0 && area >= 250 ? info.stories : 0;
    // A small outbuilding with neither (a garage or shed) is drawn as one low storey under a roof, as
    // labelled illustration, rather than as a pale sheet on the lawn.
    if (!st && cls === "outbuilding" && area >= 60 && area <= 900) shed = true;
    else if (!st) return null;
    else drawnFrom = st;
  }
  const obb = orientedBox(main.pts, main.area);
  let hiGround = -Infinity, loGround = Infinity;
  for (const s of shapes)
    for (const [x, y] of s.pts) {
      const g = ground(x, y);
      hiGround = Math.max(hiGround, g);
      loGround = Math.min(loGround, g);
    }
  const look = lookOf(b[0], cls, info, known, area);
  if (b.unit) { // each home has its own paint and door, under the roof of the row
    const own = lookOf(b[0] + 100003 * b.unit, cls, info, known);
    Object.assign(look, {seed: own.seed, wall: own.wall, trim: own.trim, accent: own.accent});
  }
  // The ridge runs along the row, not along the longer side of one home.
  if (b.row && known?.form !== "flat") known = {...known, form: known?.form && known.form !== "hip" ? known.form : "gable", pitch: known?.pitch || 0.4, angle: b.along, shapeFrom: known?.shapeFrom || "", wings: null};
  const low = shed || cls === "outbuilding" ? 0.35 : look.kind === "wood" ? 1.75 : COMMERCIAL.has(cls) || cls === "industrial" ? 0.35 : 0.9;
  // Where the first floor meets a slope. A wood house sits on a foundation above its highest ground.
  // A shop or office stands at the foot of its street wall, and each shopfront along that wall then
  // steps up with the pavement (frontSegments). Any other masonry building stands above the highest
  // ground along its front, and lets the slope behind cover no more than SILL_FT, so no window or door
  // is under the ground. Where a wall stands well above its ground, shell.mjs draws a lower storey.
  const street = look.kind === "wood" ? null : frontGround(main.pts, index, ground, inner);
  const low1 = Math.max(box.base + 0.3, (street ? street.lo : Math.min(hiGround, loGround + 2.5)) + low);
  let floor, roof = b.whole ? {form: "flat", box: obb} : knownRoof(shed && !known?.form ? null : known, cls, info, obb, look.seed); // a measured level is flat
  if ((cls === "house" || cls === "civic" && isChurch(info)) && !b.whole && !b.row && !known?.form && shapes.length === 1 && !main.holes) roof = wingedRoof(main, info, obb, known?.wings) || roof;
  const rbox = roof.box, span = roof.parts ? roof.parts[0].half : rbox.W; // from the main ridge to the eave
  if (look.kind === "wood") {
    floor = Math.max(box.base + 0.3, hiGround + low);
    // A low house keeps a sloped roof: its foundation is lower, so that the roof has room over the storey.
    if (cls === "house" && roof.form !== "flat" && box.height !== null)
      floor = Math.max(box.base + 0.3, hiGround + 0.5, Math.min(floor, top - 7.5 - Math.min(4, span * roof.pitch)));
  }
  else {
    const want = COMMERCIAL.has(cls) || cls === "industrial" ? (street ? street.hi - STEP_FT : hiGround - SILL_FT)
      : Math.max(street ? street.hi : loGround, hiGround - SILL_FT);
    // The roof stays at its recorded height, so the floor never rises so far that a storey is lost.
    const wall = 7.7 * Math.max(1, info && info.main ? Math.floor((info.stories || 1) + 0.01) : 1) + 0.4;
    const need = roof.form === "flat" ? wall + 1.2 : Math.min(wall + span * roof.pitch, wall / 0.52);
    const room = box.height === null ? Infinity : top - need;
    floor = Math.max(low1, Math.min(want + low, room));
  }
  if (shed) {
    const eave = floor + 8.5;
    top = roof.form !== "flat" ? eave + Math.min(rbox.W * roof.pitch, 5) : eave + 1;
  } else if (drawnFrom) {
    const levels = Math.max(1, Math.floor(drawnFrom + 0.01));
    const attic = drawnFrom - levels > 0.2;
    const eave = floor + levels * (cls === "shop" || cls === "industrial" ? 12 : 10);
    if (roof.form !== "flat") top = eave + Math.min(span * roof.pitch, attic ? 12 : 9);
    else top = eave + 2;
  }
  if (top - floor < 6) return null;
  // Fit the roof inside the height: the eave keeps at least one 7.5 ft storey under it.
  let rise = 0;
  if (roof.form !== "flat" && shapes.length === 1 && !main.holes) {
    // A shop keeps the height of a shopfront under its eave.
    rise = Math.min(span * roof.pitch, 0.48 * (top - floor), top - floor - (COMMERCIAL.has(cls) ? SHOP_FT + 2.5 : 7.5));
    if (rise < (cls === "house" ? 1.5 : 2.5)) roof = {form: "flat"};
  } else roof = {form: "flat", from: roof.form === "flat" ? roof.from : undefined}; // a measured or tagged flat roof keeps its source
  const eave = roof.form === "flat" ? top : top - rise;
  // Storeys: the assessor count when it fits the wall, else the height over 10.5 ft.
  const wallH = eave - floor - (roof.form === "flat" ? 1.6 : 0.4);
  let levels = info && info.main && info.stories >= 1 ? Math.floor(info.stories + 0.01) : 0;
  if (!levels || wallH / levels < 7.6 || wallH / levels > 14.5)
    levels = Math.max(1, Math.round(wallH / (cls === "industrial" && !decks ? 14 : STOREY_FT)));
  if (wallH / levels > 14.5) levels = Math.ceil(wallH / 13);
  if (store) levels = 1;
  let storey = wallH / levels, groundH = storey;
  if (COMMERCIAL.has(cls)) {
    // A shop or office block: a tall ground storey for the shopfronts, the upper storeys share the rest.
    if (levels === 1) groundH = wallH;
    else {
      groundH = Math.min(15, Math.max(13.5, storey));
      if ((wallH - groundH) / (levels - 1) < 8.5) groundH = Math.max(storey, wallH - (levels - 1) * 8.5);
      // Where the street climbs along the front, the shops need a taller ground storey to reach its high
      // end. The room comes from the storeys over them, down to 7.6 ft each, or from a storey that no
      // record gives.
      const need = street ? street.hi + 0.35 + SHOP_FT - floor : 0;
      if (need > groundH) {
        const recorded = info && info.main ? Math.floor((info.stories || 0) + 0.01) : 0;
        while (levels > Math.max(1, recorded) && wallH - need < (levels - 1) * 7.6) levels--;
        groundH = levels === 1 ? wallH : Math.max(groundH, Math.min(need, wallH - (levels - 1) * 7.6));
      }
      if (levels > 1) storey = (wallH - groundH) / (levels - 1);
    }
  }
  const walls = [];
  const rings = [];
  for (const s of shapes) {
    let pts = s.pts;
    const tops = [];
    if (roof.form === "gable" && s === main && !roof.parts) {
      // Insert the points where the outline crosses the ridge line, so each wall is planar.
      const side = ([x, y]) => -(x - rbox.cx) * rbox.ay + (y - rbox.cy) * rbox.ax;
      const out = [];
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i], q = pts[(i + 1) % pts.length], sp = side(p), sq = side(q);
        out.push(p);
        if ((sp > 0.05 && sq < -0.05) || (sp < -0.05 && sq > 0.05)) {
          const t = sp / (sp - sq);
          out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
        }
      }
      pts = out;
      for (const p of pts) tops.push(eave + rise * Math.max(0, 1 - Math.abs(side(p)) / rbox.W));
    } else for (let i = 0; i < pts.length; i++) tops.push(eave);
    rings.push({pts, tops, main: s === main});
    for (let i = 0; i < pts.length; i++) {
      const j = (i + 1) % pts.length;
      const [x0, y0] = pts[i], [x1, y1] = pts[j];
      const len = Math.hypot(x1 - x0, y1 - y0);
      if (len < 0.05) continue;
      // Counter-clockwise ring: the outward normal is to the right of the direction of travel.
      walls.push({x0, y0, x1, y1, len, nx: (y1 - y0) / len, ny: -(x1 - x0) / len, z0: tops[i], z1: tops[j],
        body: !shed && len >= 5.5 && wallH >= 6.5, g: Math.min(ground(x0, y0), ground(x1, y1)), ring: rings.length - 1});
    }
    if (parent) for (const w of walls) w.inner = inner(w);
    if (!shed) facets(walls.filter(w => w.ring === rings.length - 1), wallH, ground);
  }
  return {row: b[0], cls, look, roof: {...roof, rise, span, box: rbox}, base: box.base, floor, eave, top, levels, storey,
    ground: groundH, wallH, rings, walls, drawnFrom, shed, area, info,
    decks: decks && levels > 1, store: store && "row", trade: decks || info?.astray ? null : tradeOf(info?.useDesc, cls, area), surface: ground};
}

/**
 * Whether a building is a big store: a shop or a cinema of 14,000 sq ft or more with no second storey on record. It is
 * drawn one storey high, with no windows but its shopfronts. Its plan says store: "row", for a row of shops, and
 * buildings.mjs makes it "box", for a single store, where OpenStreetMap maps no such row in it.
 */
const STORE_SQFT = 14000;
function storeOf(b, info, cls, area, height) {
  if (!info || info.stories >= 1.5 || !(height >= 12 && height <= 70)) return false;
  if (cls !== "shop" && !/cinema/i.test(info.useDesc || "")) return false;
  const whole = b.whole ? b.whole.reduce((a, poly) => a + Math.abs(ringSqft(poly[0])), 0) : area;
  return whole >= STORE_SQFT;
}
const ringSqft = r => {
  let a = 0;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) a += r[j] * r[i + 1] - r[i] * r[j + 1];
  return a / 200;
};

/**
 * The wall of a big store that looks at its own parking, or -1: `lot(x, y)` says whether a point in feet is on a mapped
 * lot. The entrance of such a store is there, more often than on the street.
 */
export function lotWall(p, lot) {
  let best = -1, most = 0;
  p.walls.forEach((w, k) => {
    if (!w.body || w.inner || w.facet || w.len < 40) return;
    const mx = (w.x0 + w.x1) / 2, my = (w.y0 + w.y1) / 2;
    const score = Math.min(w.len, 300) * [30, 60, 90, 130, 170].filter(d => lot(mx + w.nx * d, my + w.ny * d)).length;
    if (score > most) [most, best] = [score, k];
  });
  if (best >= 0) p.walls[best].street = true;
  return best;
}

const SILL_FT = 2.5; // the foot of a window over its floor: ground this high against a wall covers no glass
const STEP_FT = 4;   // how far the shopfronts along one street wall may step up from its lowest one
const SHOP_MAX_FT = 18; // a taller ground storey is a shopfront with windows over it
const SHOP_FT = 8.4; // the least height of a shopfront: a door, its transom and a sign board

/** For each window bay of a wall, whether the slope outside covers the glass of a storey whose floor is at `floor`. */
export function coveredBays(p, w, floor = p.floor) {
  const {n, slot, inset} = bays(w);
  return Array.from({length: n}, (_, i) => !w.facet && !!p.surface &&
    groundAlong(p.surface, w, inset + slot * i, inset + slot * (i + 1)) > floor + SILL_FT + 0.5);
}

/** The lowest drawn ground along a wall, a foot out from its face. */
function groundUnder(ground, w) {
  let z = Infinity;
  const n = Math.max(1, Math.ceil(w.len / 5));
  for (let k = 0; k <= n; k++) z = Math.min(z, ground(w.x0 + (w.x1 - w.x0) * k / n + w.nx, w.y0 + (w.y1 - w.y0) * k / n + w.ny));
  return z;
}

/**
 * How one wall meets its own ground: {foot, rows}. A building has one floor level, and where the ground falls
 * away under a wall that would leave tall blank stone below the first windows. So the wall gets its own storeys
 * from `foot` up to the floor over the first storey: rows of {z, h}, lowest first. On masonry the first storey
 * itself reaches down. A wood house keeps its floor and foundation, and a drop of a whole storey becomes a
 * lower one. Illustration, like every window: the height of the building is not changed.
 */
export function wallRows(p, w) {
  if (w.rows) return w.rows;
  const plain = {foot: p.floor, rows: [{z: p.floor, h: p.ground}]};
  if (!p.surface || !w.body || p.shed) return plain;
  const lo = w.runLo ?? groundUnder(p.surface, w), hi = w.runHi ?? groundAlong(p.surface, w), wood = p.look.kind === "wood";
  const low = COMMERCIAL.has(p.cls) || p.cls === "industrial" ? 0.35 : 0.9;
  const foot = Math.max(p.base + 0.3, hi - lo > 8 ? lo + low : Math.max(lo + low, hi + low - SILL_FT)), gap = p.floor - foot;
  if (gap < (wood ? 7 : 0.6)) return (w.rows = plain);
  const over = wood ? gap : gap + p.ground, n = wood ? Math.max(1, Math.round(gap / 9.5)) : over <= 17 ? 1 : Math.ceil(over / 12.5);
  const rows = Array.from({length: n}, (_, k) => ({z: foot + over * k / n, h: over / n}));
  if (wood) rows.push(plain.rows[0]);
  return (w.rows = {foot, rows});
}

/** The highest drawn ground along a wall between u0 and u1 feet, a foot out from its face. */
export function groundAlong(ground, w, u0 = 0, u1 = w.len) {
  let z = -Infinity;
  const n = Math.max(1, Math.ceil((u1 - u0) / 5));
  for (let k = 0; k <= n; k++) {
    const t = (u0 + (u1 - u0) * k / n) / w.len;
    z = Math.max(z, ground(w.x0 + (w.x1 - w.x0) * t + w.nx, w.y0 + (w.y1 - w.y0) * t + w.ny));
  }
  return z;
}

/** Classes whose street walls carry shopfronts on a tall ground storey. */
export const COMMERCIAL = new Set(["shop", "office"]);

/** Height above the floor of storey `level`, and that storey's height. */
export function levelZ(p, level) {
  return level <= 0 ? 0 : p.ground + (level - 1) * p.storey;
}
export function storeyH(p, level) {
  return level <= 0 ? p.ground : p.storey;
}

/**
 * Curved and many-sided runs: consecutive short walls (under 9 ft) that turn less than 45 degrees
 * between them. Each wall in a run of at least 10 ft is a facet: it carries the run's window rhythm
 * (w.run = [offset along the run, run length]) in the painted far walls, so a rounded corner keeps
 * its windows and storey lines instead of going blank.
 */
function facets(ring, wallH, ground) {
  const n = ring.length;
  if (n < 3 || wallH < 6.5) return;
  const short = w => w.len < 9;
  const turn = (a, b) => Math.acos(Math.max(-1, Math.min(1, a.nx * b.nx + a.ny * b.ny)));
  const joined = i => short(ring[i]) && short(ring[(i + 1) % n]) && turn(ring[i], ring[(i + 1) % n]) < Math.PI / 4;
  // Start at a wall that does not continue the previous one.
  let start = -1;
  for (let i = 0; i < n; i++) if (!joined((i + n - 1) % n)) { start = i; break; }
  if (start < 0) start = 0; // a fully round ring: one run all the way round
  for (let k = 0; k < n;) {
    const run = [ring[(start + k) % n]];
    while (k + run.length < n && joined((start + k + run.length - 1) % n)) run.push(ring[(start + k + run.length) % n]);
    k += run.length;
    const total = run.reduce((a, w) => a + w.len, 0);
    if (run.length < 2 || total < 10) continue;
    let u = 0;
    const lo = Math.min(...run.map(w => groundUnder(ground, w))), hi = Math.max(...run.map(w => groundAlong(ground, w)));
    for (const w of run) {
      [w.runLo, w.runHi] = [lo, hi]; // one row of windows all the way round
      w.run = [u, total];
      w.facet = true;
      w.body = true;
      u += w.len;
    }
  }
}

/** Every body wall that faces a street within 60 ft of its centreline: shopfront walls on a corner block. */
export function streetWalls(p, index) {
  if (!index) return [];
  const out = [];
  p.walls.forEach((w, k) => {
    if (!w.body || w.inner || w.facet || w.len < 9) return;
    if (k === p.front) return void out.push(k);
    const f = facing(index, w);
    if (f && f.d < 60) {
      w.street = true;
      w.streetD ??= f.d;
      out.push(k);
    }
  });
  return out;
}

// ---------- streets: which wall faces one ----------

/** A grid of street centreline segments (feet) from data.streets.paths (tenths). */
export function streetIndex(paths, cell = 120) {
  const grid = new Map();
  for (const [name, line, major] of paths || []) {
    for (let k = 0; k + 3 < line.length; k += 2) {
      const s = {x0: line[k] / 10, y0: line[k + 1] / 10, x1: line[k + 2] / 10, y1: line[k + 3] / 10, name, major};
      const i0 = Math.floor(Math.min(s.x0, s.x1) / cell), i1 = Math.floor(Math.max(s.x0, s.x1) / cell);
      const j0 = Math.floor(Math.min(s.y0, s.y1) / cell), j1 = Math.floor(Math.max(s.y0, s.y1) / cell);
      for (let i = i0; i <= i1; i++)
        for (let j = j0; j <= j1; j++) {
          const key = i + "," + j;
          if (!grid.has(key)) grid.set(key, []);
          grid.get(key).push(s);
        }
    }
  }
  return {
    near(x, y, r) {
      const out = new Set();
      for (let i = Math.floor((x - r) / cell); i <= Math.floor((x + r) / cell); i++)
        for (let j = Math.floor((y - r) / cell); j <= Math.floor((y + r) / cell); j++)
          for (const s of grid.get(i + "," + j) || []) out.add(s);
      return out;
    },
  };
}

/** Distance from a wall's midpoint, straight out along its normal, to the first street centreline. */
export function facing(index, w, max = 75) {
  const mx = (w.x0 + w.x1) / 2, my = (w.y0 + w.y1) / 2;
  let best = null;
  for (const s of index.near(mx + w.nx * max / 2, my + w.ny * max / 2, max / 2 + 10)) {
    const ex = s.x1 - s.x0, ey = s.y1 - s.y0;
    const den = w.nx * ey - w.ny * ex;
    if (Math.abs(den) < 1e-6) continue;
    const t = ((s.x0 - mx) * ey - (s.y0 - my) * ex) / den;
    const u = ((s.x0 - mx) * w.ny - (s.y0 - my) * w.nx) / den;
    if (t <= 0 || t > max || u < -0.02 || u > 1.02) continue;
    const el = Math.hypot(ex, ey);
    const along = Math.abs(w.nx * ex + w.ny * ey) / el; // 0 when the street runs along the wall
    if (along > 0.55) continue;
    if (!best || t < best.d) best = {d: t, name: s.name, major: s.major, square: 1 - along};
  }
  return best;
}

/**
 * The ground at the foot of the wall of an outline `pts` that a front door would go on (frontWall's
 * choice, made on the bare outline before a plan exists): {lo, hi}, its lower end and the highest ground
 * along it. Null when no wall looks at a street within 70 ft, or without a street index.
 */
export function frontGround(pts, index, ground, inner = () => false) {
  if (!index || !pts || pts.length < 3) return null;
  let best = null, score = -Infinity;
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % pts.length];
    const len = Math.hypot(x1 - x0, y1 - y0);
    if (len < 7.5) continue;
    const w = {x0, y0, x1, y1, len, nx: (y1 - y0) / len, ny: -(x1 - x0) / len};
    const f = facing(index, w);
    if (!f || f.d > 70 || inner(w)) continue;
    const sc = Math.min(len, 40) * 0.6 - f.d * 0.5 + (f.name ? 6 : 0) + f.major * 4 + f.square * 8;
    if (sc > score) [score, best] = [sc, w];
  }
  return best && {lo: Math.min(ground(best.x0, best.y0), ground(best.x1, best.y1)), hi: groundAlong(ground, best)};
}

/** The wall a front door or shopfront goes on: the longest-facing, nearest wall that looks at a street. */
export function frontWall(p, index) {
  if (!index) return -1;
  let best = -1, score = -Infinity;
  p.walls.forEach((w, k) => {
    if (!w.body || w.inner || w.len < 7.5) return;
    const f = facing(index, w);
    if (!f || f.d > 70) return;
    const s = Math.min(w.len, 40) * 0.6 - f.d * 0.5 + (f.name ? 6 : 0) + f.major * 4 + f.square * 8;
    if (s > score) [score, best, w.streetD] = [s, k, f.d];
  });
  if (best >= 0) p.walls[best].street = true;
  return best;
}

/**
 * The window bays of a body wall: n bays of equal width, centred in the run. Shared by the painted far
 * walls and the near relief, so a window sits in the same place in both.
 */
export function bays(w) {
  if (w.run) {
    const n = Math.max(1, Math.round(w.run[1] / BAY_FT));
    return {n, slot: w.run[1] / n, inset: 0};
  }
  // Keep windows clear of the corners: a margin at each end, and no window at all on a wall too short
  // to hold a whole one (no slivers against a corner board or a step in the outline).
  const inset = w.len >= 12 ? 0.9 : 0.55, usable = w.len - 2 * inset;
  if (usable < 4.4) return {n: 0, slot: w.len, inset: 0};
  const n = Math.max(1, Math.round(usable / BAY_FT));
  return {n, slot: usable / n, inset};
}

// ---------- commercial frontage: a row of storefront buildings (illustration) ----------

const SEG_BRICK = ["#ffffff", "#e9d3c6", "#d7b9a8", "#f6e5d6", "#cfae9b", "#fff2e6"];
const SEG_PAINT = ["#f0e2c0", "#e0c89a", "#bcd6c0", "#f3e8cf", "#aecbd6", "#ecc894", "#e0b79c", "#f8efda"];
const SEG_ACCENT = ["#1f5a40", "#8a2326", "#1f4377", "#2f2e2c", "#6b4a26", "#2f6650", "#a0651c", "#513a5c", "#14676a"];
const SEG_TRIM = ["#e9e1cf", "#d8cfbf", "#c9c0b0", "#efe9dc"];

/**
 * A long street wall of a shop or office record drawn as a row of storefront buildings, 25 to 40 ft
 * each: its own finish and tone, shop colour, cornice profile and parapet step, with a pier between.
 * The two end segments keep the structure's own finish so the corners match its side walls. Each shopfront
 * stands on the pavement in front of it: `floor` to `shopTop`. It fills the first storey, or the next one up
 * where the building's first storey is under this street. A taller gap gets rows of windows (`mids`) over the
 * shop. The building's own storeys go on from `line`, at level `from`. Returns
 * [{u0, u1, floor, shopTop, mids, line, from, shut, finish, wall, accent, trim, cornice, parapet, awning, seed}]; illustration throughout.
 */
export function frontSegments(p, w, wi) {
  const L = p.look;
  const seed0 = hash(p.row * 131 + wi * 7 + 3);
  const target = 25 + (seed0 % 16);
  let m = w.len < 34 ? 1 : Math.max(1, Math.round(w.len / target));
  // Uneven widths: each cut moves up to a fifth of a segment.
  let cuts = [0];
  for (let i = 1; i < m; i++) cuts.push((i + (((hash(seed0 + i) % 1000) / 1000) - 0.5) * 0.4) * w.len / m);
  cuts.push(w.len);
  // A single big store has one wide entrance in the middle of its front, and plain walls beside it.
  const box = p.store === "box", wide = box && wi === p.front ? Math.max(30, Math.min(64, w.len * 0.3)) : 0;
  if (box) cuts = !wide || w.len < wide + 16 ? [0, w.len] : [0, (w.len - wide) / 2, (w.len + wide) / 2, w.len];
  if (box) m = cuts.length - 1;
  const open = i => !box || !!wide && i === (m >> 1);
  const out = [];
  const zG = p.floor + p.ground;
  for (let i = 0; i < m; i++) {
    const h = hash(seed0 * 17 + i * 101);
    // Where no storey leaves room for a shopfront, `shut` leaves the wall plain.
    const foot = p.surface ? groundAlong(p.surface, w, cuts[i], cuts[i + 1]) + 0.35 : p.floor;
    let from = 1, line = zG;
    while (from < p.levels && foot > line - SHOP_FT + 0.8) line = zG + p.storey * from++;
    const shut = foot > line - SHOP_FT + 0.8 || !open(i);
    if (shut) [from, line] = [1, zG];
    const floor = shut ? p.floor : Math.min(line - SHOP_FT, foot), room = line - floor, mids = [];
    let shopTop = line;
    if (!shut && room > SHOP_MAX_FT) {
      const n = Math.ceil((room - SHOP_MAX_FT) / 11), h = Math.max(7, Math.min(11, (room - 11) / n));
      shopTop = line - n * h;
      for (let k = 0; k < n; k++) mids.push({z: shopTop + k * h, h, blank: !!p.store}); // a big store has plain wall there
    }
    const end = i === 0 || i === m - 1;
    const r = h % 100;
    const finish = end && m > 1 ? L.finish : m === 1 ? L.finish : r < 45 ? "brick" : r < 62 ? "tan" : r < 90 ? "stucco" : "block";
    const masonry = finish === "brick" || finish === "tan";
    out.push({
      u0: cuts[i], u1: cuts[i + 1], floor, shopTop, mids, line, from, shut, finish, seed: h,
      wall: finish === L.finish && end ? L.wall : masonry ? SEG_BRICK[(h >>> 5) % SEG_BRICK.length] : SEG_PAINT[(h >>> 5) % SEG_PAINT.length],
      accent: SEG_ACCENT[(h >>> 9) % SEG_ACCENT.length],
      trim: SEG_TRIM[(h >>> 13) % SEG_TRIM.length],
      cornice: p.roof.form === "flat" ? (h >>> 17) % 3 : 1,
      parapet: p.roof.form !== "flat" ? 0 : m > 1 ? [0, 1, 2, 3, 1.5][(h >>> 19) % 5] : [0, 0, 1.5, 2.5][(h >>> 19) % 4],
      // A crown over the cornice: 0 none, 1 a raised centre panel with its own cap, 2 corner blocks.
      crown: p.roof.form === "flat" && cuts[i + 1] - cuts[i] >= 18 ? [0, 1, 2, 0, 1][(h >>> 26) % 5] : 0,
      awning: (h >>> 21) % 5 < 2,
      shape: end ? L.shape : ["paired", "single", "modern", "paired"][(h >>> 23) % 4],
    });
    // The shops of one long building share its wall, its trim and one shop colour.
    if (p.store) Object.assign(out.at(-1), {finish: L.finish, wall: L.wall, accent: SEG_ACCENT[(L.seed >>> 9) % SEG_ACCENT.length], trim: SEG_TRIM[(L.seed >>> 13) % SEG_TRIM.length],
      cornice: 1, crown: 0, awning: !box && (L.seed >>> 21) % 5 < 2, parapet: p.roof.form !== "flat" ? 0 : box ? (open(i) ? 4 : 0) : [0, 0, 2.5][(h >>> 19) % 3]});
  }
  return out;
}

/** Upper-storey window bays inside one shop-row segment (fronts.mjs frontSegments): shared by the
 * painted mask in the shell and the relief windows so the two line up. */
export const SEG_INSET = 0.9;
export function segBays(sg) {
  const usable = sg.u1 - sg.u0 - 2 * SEG_INSET;
  const n = Math.max(1, Math.round(usable / BAY_FT));
  return {n, slot: usable / n};
}

/**
 * Storeys of front porch on the front wall of a wood house or three-decker, or 0. Medford's two-families
 * and three-deckers often carry stacked porches; this is illustration, and only drawn with room to the
 * street (the wall is at least 30 ft from the centreline), and where the ground does not climb over its floor.
 */
export function porchLevels(p, ground) {
  const k = porchAsked(p);
  if (k) {
    const w = p.walls[p.front], {cu, wide} = porchSpan(p, w), D = porchDepth(p), ex = (w.x1 - w.x0) / w.len, ey = (w.y1 - w.y0) / w.len;
    for (const side of [-1, 0, 1]) for (const out of [0.5, D]) {
      const u = cu + side * wide / 2;
      if (ground(w.x0 + ex * u + w.nx * out, w.y0 + ey * u + w.ny * out) > p.floor + PORCH_SILL) return 0;
    }
  }
  return k > 1 && roomAt(p) < k * p.storey + PORCH_ROOF - PORCH_CUT ? k - 1 : k; // one storey less, where the roof of the house comes down too low
}
function porchAsked(p) {
  if (p.front < 0 || p.look.kind !== "wood" || (p.cls !== "house" && p.cls !== "threedecker")) return 0;
  const w = p.walls[p.front];
  if (!w || w.len < 15 || !(w.streetD >= 25) || bays(w).n < 2) return 0;
  if (p.cls === "threedecker") return Math.min(3, p.levels);
  if (/TWO-FAMILY|CONVENTIONAL/.test(p.look.style) && p.levels >= 2) return p.look.seed % 3 ? 2 : 1;
  return p.look.seed % 4 === 0 ? 0 : 1;
}

/** Porch depth: up to 6.5 ft, less where the house stands close to its street. */
export function porchDepth(p) {
  const w = p.walls[p.front];
  return Math.max(4.5, Math.min(6.5, (w.streetD || 30) - 19));
}

/** The bay that holds the front door on a front wall (index), chosen so it repeats. */
export function doorBay(p, w) {
  const {n} = bays(w);
  if (n <= 1) return 0;
  if (n === 3 && /COLONIAL|CAPE/.test(p.look.style)) return 1;
  return p.look.seed % 2 ? 0 : n - 1;
}

// The roof of a porch stays under the edge of the roof of its house (from Open Belmont). Feet: how far it stands over the top storey of
// the porch, how much of that can be given up, and the least and the usual fall of it.
const PORCH_SILL = 0.25; // feet that the ground may stand over the floor of a porch
const PORCH_ROOF = 0.9, PORCH_CUT = 1.2, FALL = [0.35, 1.2];
/** The porch on the two bays at the front door: its middle along the wall and its width. */
export function porchSpan(p, w) {
  const db = doorBay(p, w), other = db === 0 ? 1 : db - 1, {slot, inset} = bays(w);
  return {cu: inset + slot * ((db + other) / 2 + 0.5), wide: Math.min(2 * slot - 0.4, 17), side: db < other ? -1 : 1};
}
/** From the floor to the lowest edge of the house's roof over the porch. */
function roomAt(p) {
  const w = p.walls[p.front], {cu, wide} = porchSpan(p, w), at = u => w.z0 + (w.z1 - w.z0) * Math.max(0, Math.min(1, u / w.len));
  return Math.min(at(cu - wide / 2 - 0.4), at(cu + wide / 2 + 0.4)) - p.floor;
}
/** The roof of a porch: how far over the floor it meets the wall, how far it falls, and how far over the floor the edge of the house's roof is. */
export function porchRoof(p, levels) {
  const room = roomAt(p), full = levels * p.storey + PORCH_ROOF, top = Math.min(full, Math.max(room, 6.8));
  return {top, fall: Math.max(FALL[0], FALL[1] - (full - top)), room};
}

/** Interior kind of a shopfront from the OpenStreetMap tag of its sign: 0 home-like (a cafe or
 * restaurant), 1 shop, 2 office. Illustration steered by a record. */
export function signRoom(tag) {
  if (/^amenity=(restaurant|cafe|fast_food|bar|pub|ice_cream)/.test(tag)) return 0;
  if (/^(office=|amenity=(bank|dentist|clinic|doctors|post_office|library))/.test(tag)) return 2;
  return 1;
}

/**
 * Assessor Style values that name a trade or building type, and the storefront each steers (illustration).
 * show: the window display (relief.mjs shopDisplay, walls.mjs MEDFORD_GLASS): 0 shelves, 1 flowers or
 * produce, 2 a clothes rail, 3 a cafe curtain, 4 blinds, 5 posters, 6 bread shelves over a pastry case;
 * -1 an office room. word: the trade as the record writes it (only the abbreviations in ABBREV spelled
 * out), lettered on a board only where OpenStreetMap records no business name; "" leaves the board plain.
 * front: also give a storefront to an industrial record (a service station office, a car wash).
 * awning: "warm" always hangs a warm awning. Styles not listed here keep the seeded fronts.
 */
export const TRADES = {
  "Bank": {trade: "bank", word: "Bank", show: 4},
  "Convenience Market": {trade: "convenience store", word: "", show: 1},
  "Fast Food Restaurant": {trade: "restaurant", word: "", show: 3},
  "Market": {trade: "market", word: "", show: 1},
  "Service Repair Garage": {trade: "repair garage", word: "", show: -1, front: true, doors: "#d9d6cc"},
  "Automotive Center": {trade: "repair garage", word: "", show: -1, front: true, doors: "#d9d6cc"},
  "Fire Station (Staffed)": {trade: "fire station", word: "", show: -1, front: true, civic: true, doors: "#a02a22"},
  "Mini-Mart Convenience Store": {trade: "convenience store", word: "", show: 1},
  "Bar/Tavern": {trade: "bar", word: "", show: 3},
  "Laundromat": {trade: "laundromat", word: "Laundromat", show: 0},
  "Barber Shop": {trade: "barber shop", word: "Barber Shop", show: 4},
  "Medical Office": {trade: "medical office", word: "", show: 4},
  "Bakery": {trade: "bakery", word: "Bakery", show: 6, awning: "warm"},
  "Restaurant": {trade: "restaurant", word: "", show: 3, awning: "warm"},
  "Fast Food Rest": {trade: "restaurant", word: "", show: 3},
  "Branch Bank": {trade: "bank", word: "Bank", show: 4},
  "Pharmacy": {trade: "pharmacy", word: "Pharmacy", show: 5},
  "Convenience Store": {trade: "convenience store", word: "Convenience Store", show: 1},
  "Supermarket": {trade: "supermarket", word: "Supermarket", show: 1},
  "Gas Mart": {trade: "convenience store", word: "", show: 5},
  "Dry Cln/Laundr": {trade: "dry cleaner", word: "Dry Cleaning", show: 2},
  "Dept/Disc Store": {trade: "department store", word: "", show: 2},
  "Dispensary": {trade: "dispensary", word: "Dispensary", show: 4},
  "Serv Sta 1-Bay": {trade: "service station", word: "Service Station", show: -1, front: true},
  "Serv Sta 2-bay": {trade: "service station", word: "Service Station", show: -1, front: true},
  "Serv Sta 3-Bay": {trade: "service station", word: "Service Station", show: -1, front: true},
  "Car Wash": {trade: "car wash", word: "Car Wash", show: -1, front: true},
};
/** Assessor abbreviations spelled out in a board word; the test checks every word against these. */
export const ABBREV = {"Serv Sta": "Service Station", "Dry Cln": "Dry Cleaning"};

/** The trade an assessor use names, with the use itself, or null. A fire station is civic, and its sheds stay sheds. */
export function tradeOf(style, cls, area = Infinity) {
  const t = TRADES[style || ""];
  return t && (COMMERCIAL.has(cls) || cls === "industrial" || t.civic && cls === "civic" && area > 3000) ? {...t, style} : null;
}

// A name that says a building is a garage for parking, as in "Water Street Garage" and "Central Grounds Parking".
const GARAGE = /\b(garage|parking|parking (deck|structure))$/i;

/** Whether a building is drawn as open parking decks: the City's use or OpenStreetMap says so, or its name does. */
export function parkingDecks(info, area, height) {
  if (!info || info.astray || info.front === "house" || !(height > 16)) return false;
  return /^Parking Structure$|(building|amenity)=parking$/.test(info.useDesc) ? area > 6000 : GARAGE.test(info.name) && area > 15000;
}

/** One wall of parking decks, for the shell and for the sign near the walker: {decks, way}. Each deck is {z, h}, and
 * `way` is [u0, u1], the way in for cars where a mapped street leads to it (garageWay), or null. */
export function deckWall(p, w, wi) {
  const {rows} = wallRows(p, w), decks = [...rows];
  for (let k = 1; k < p.levels; k++) decks.push({z: p.floor + levelZ(p, k), h: storeyH(p, k)});
  return {decks, way: p.way?.wall === wi ? [p.way.u - 11, p.way.u + 11] : null};
}
/** Where cars drive into a parking garage: {wall, u}, where a mapped street crosses a wall or ends at it, or null where none does.
 * `lines`: [[x, y, x, y…]] in ft. The front wall goes first, then the one whose street comes nearest. */
export function garageWay(p, lines, near = 14) {
  let best = null;
  p.walls.forEach((w, wall) => {
    if (w.inner || w.facet || w.len < 30) return;
    const ux = (w.x1 - w.x0) / w.len, uy = (w.y1 - w.y0) / w.len;
    const at = (x, y) => [(x - w.x0) * ux + (y - w.y0) * uy, (x - w.x0) * w.nx + (y - w.y0) * w.ny]; // along the wall, and out from it
    for (const g of lines) for (let i = 2; i < g.length; i += 2) {
      let a = at(g[i - 2], g[i - 1]), b = at(g[i], g[i + 1]);
      if (a[1] < b[1]) [a, b] = [b, a];
      const end = i === 2 || i === g.length - 2;
      if (a[1] < 6 || b[1] > (end ? near : 0) || a[1] - b[1] < Math.abs(a[0] - b[0]) * 0.5) continue; // it comes from outside, and straight enough
      const t = b[1] > 0 ? 1 : a[1] / (a[1] - b[1]), u = a[0] + (b[0] - a[0]) * t, far = Math.max(0, b[1]) + (wall === p.front ? 0 : 20);
      if (u < 2 || u > w.len - 2 || best?.far <= far) continue;
      best = {wall, u: Math.max(12, Math.min(w.len - 12, u)), far};
    }
  });
  return best && {wall: best.wall, u: best.u};
}

/** The height of the sign board over a shopfront H ft tall, and the height of that shopfront. */
export const signH = H => Math.min(2.5, Math.max(1.25, H * 0.17));
export const shopH = sg => Math.min(15.6, Math.max(8, sg.shopTop - sg.floor - 0.4));

/** The bays of one shopfront segment: a door for people at one end where there is room, and m bays of s feet from a0.
 * In a repair garage or a fire station the bays are roll-up doors, but a wide garage keeps one for its office. */
export function shopBays(p, sg) {
  const DW = 4.8, entry = sg.u1 - sg.u0 - 1.4 - DW >= 7.4, atLeft = (sg.seed >>> 13) % 2 === 0;
  let a0 = sg.u0 + 0.7, a1 = sg.u1 - 0.7, eu = 0;
  if (entry) {
    if (atLeft) { eu = a0 + DW / 2; a0 += DW; } else { eu = a1 - DW / 2; a1 -= DW; }
  }
  const m = Math.max(1, Math.round((a1 - a0) / 13)), s = (a1 - a0) / m;
  const office = m > 1 && !p.trade?.civic ? (atLeft ? 0 : m - 1) : -1;
  return {DW, entry, atLeft, a0, a1, eu, m, s, doorTop: Math.min(12, shopH(sg) - 0.8 - signH(shopH(sg))), rolls: j => !!p.trade?.doors && s >= 7.2 && !sg.shut && j !== office};
}

/**
 * The one shop-row segment of a plan that carries its trade word: the longest segment of the front wall
 * when that is a shop wall, otherwise of the longest shop wall. "wall:segment", or "" for none.
 */
export function tradeSegment(p, any = false) {
  if (!(any || p.trade?.word) || !p.shopWalls?.length) return "";
  const wi = p.shopWalls.includes(p.front) ? p.front : p.shopWalls.reduce((a, b) => (p.walls[b].len > p.walls[a].len ? b : a));
  let best = -1, bl = 0;
  frontSegments(p, p.walls[wi], wi).forEach((sg, si) => {
    if (!sg.shut && sg.u1 - sg.u0 > bl) [best, bl] = [si, sg.u1 - sg.u0];
  });
  return best < 0 ? "" : wi + ":" + best;
}

// Words that say a recorded name is a building's or an institution's, not the business in it.
const PLACE = /\b(buil\w*ing|house|home|hall|garage|parking|apartments?|condominiums?|plaza|place|cent(er|re)|studios|station|school|hotel|market|court|mill|plant|unit|university|uva|uva\W.*|manor|old|society|foundation|corrections|services|hospital|associates|main|avenue|north|south)\b|^\d+$/i;
// Two plain words over an office can be a person's name, so one of them has to be a word of trade.
const PAIR = /^[A-Z][a-z]+ [A-Z][a-z]+$/, TRADEWORD = /\b(insurance|jewelers|health|books?hop|barber\w*|motors|printing|brewing|realty|arts|concrete|hardware|imports|supply|solutions|graphics|yoga|maids|dental|farm|bank|auto\w*|design|pasta|pizza|cafe|coffee)\b/i;
/** Whether the name recorded for a shop or office building, by the City or OpenStreetMap, goes on its sign, where OpenStreetMap maps no business in it. */
export function buildingName(p) {
  const name = p.info?.name;
  return !!name && name.length < 44 && !p.info.address.startsWith(name) && COMMERCIAL.has(p.cls) && !PLACE.test(name) && (p.cls === "shop" || !PAIR.test(name) || TRADEWORD.test(name)) && !!tradeSegment(p, true);
}

/**
 * The lettering on a sign board, or null for a plain one: a business name recorded in OpenStreetMap
 * first; otherwise, on the plan's trade segment only, the trade word from the assessor Style. Never a
 * name made up here. Returns {text, from: "osm" | "assessor"}.
 */
export function boardText(sign, trade, isTradeSegment) {
  if (sign && sign.name) return {text: sign.name, from: "osm"};
  if (trade && trade.word && isTradeSegment) return {text: trade.word, from: "assessor"};
  return null;
}

/**
 * Business names recorded in OpenStreetMap, each on the shop-row segment nearest its point: a segment
 * of a street wall of a shop or office record within 70 ft, one name per segment (the nearest wins).
 * signs: [[x, y, name, tag, osm]] in tenths of a foot (data/medford/walk/fronts/signs.json.gz).
 * Sets p.signs, a Map from "wall:segment" to {name, tag, osm}, on each plan and returns the count.
 */
export function matchSigns(plans, signs, keep = () => true) {
  const segs = [];
  for (const p of plans) {
    p.signs = new Map();
    for (const wi of p.shopWalls || []) {
      const w = p.walls[wi], ex = (w.x1 - w.x0) / w.len, ey = (w.y1 - w.y0) / w.len;
      frontSegments(p, w, wi).forEach((sg, si) => {
        if (sg.shut || sg.u1 - sg.u0 < 9) return;
        segs.push({p, key: wi + ":" + si, ax: w.x0 + ex * sg.u0, ay: w.y0 + ey * sg.u0, bx: w.x0 + ex * sg.u1, by: w.y0 + ey * sg.u1});
      });
    }
  }
  const best = new Map();
  for (const s of signs) {
    const x = s[0] / 10, y = s[1] / 10;
    if (!keep(x, y)) continue;
    let pick = null, d = 70;
    for (const g of segs) {
      const dx = g.bx - g.ax, dy = g.by - g.ay, l2 = dx * dx + dy * dy;
      const t = l2 ? Math.max(0, Math.min(1, ((x - g.ax) * dx + (y - g.ay) * dy) / l2)) : 0;
      const e = Math.hypot(x - g.ax - dx * t, y - g.ay - dy * t);
      if (e < d) [d, pick] = [e, g];
    }
    if (pick && !(best.get(pick)?.d <= d)) best.set(pick, {d, name: s[2], tag: s[3], osm: s[4]});
  }
  for (const [g, v] of best) g.p.signs.set(g.key, {name: v.name, tag: v.tag, osm: v.osm});
  return best.size;
}
