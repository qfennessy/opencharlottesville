// Trees and greenery, the pure part: which City tree records the Walk draws near the walker and how
// (branched, or a cheaper crown of cards), the illustrative crown habit each recorded species gets,
// shrubs along the edges of mapped parks, and the merge of generated tree buffers into one batch.
// No three.js object here, so node tests can run it. green.mjs draws.
//
// Units: feet east and north on the Medford grid. Trunk diameter is the City's diameter at breast
// height in inches; 0 means the City records none, and the tree is then drawn at an assumed 11 in.
import {treeForm} from "../../../viewer/tree-records.mjs";

/** Distance budgets, as the Cambridge walk uses them (viewer/walk.js blockTrees). */
export const BUDGET = {
  desktop: {near: 85, distant: 300, reach: 520, shrubs: 160, shrubReach: 300},
  phone: {near: 50, distant: 150, reach: 460, shrubs: 80, shrubReach: 220},
};
/** The walker moves this far from the last centre before the trees are chosen again. */
export const STRIDE = 110;
/** Trunk diameter drawn when the City records none, in inches (viewer/walk.js uses the same). */
export const UNRECORDED_DBH = 11;

// Medford's inventory names trees "Maple, Norway", "Pear, Callery". viewer/tree-records.mjs treeForm
// reads the Cambridge labels ("Maple", "Pear") and keys habits by genus; these are the Medford heads it
// does not know, mapped to the habit of their genus in the same table.
const HEADS = {
  plum: "compact", apple: "compact", crabapple: "compact", hawthorn: "compact", redbud: "compact",
  cherry: "compact", lilac: "compact", serviceberry: "compact", dogwood: "compact", magnolia: "compact",
  redcedar: "cone", cedar: "cone", hemlock: "cone", spruce: "cone", pine: "cone", fir: "cone", arborvitae: "cone",
  juniper: "cone", "dawn redwood": "cone", baldcypress: "cone",
  sweetgum: "spire", tupelo: "spire", "tulip tree": "spire", cottonwood: "spire", poplar: "spire", aspen: "spire",
  hornbeam: "spire", hophornbeam: "spire", pear: "spire",
  birch: "airy", "tree of heaven": "airy", "kentucky coffeetree": "airy", yellowwood: "airy", "pagoda tree": "airy",
  honeylocust: "airy", locust: "airy", ash: "airy",
  basswood: "rounded", boxelder: "rounded", maple: "rounded", linden: "rounded",
  walnut: "spreading", hickory: "spreading", hackberry: "spreading", catalpa: "spreading", willow: "spreading",
  oak: "spreading", beech: "spreading", horsechestnut: "spreading", buckeye: "spreading",
  zelkova: "vase", elm: "vase", planetree: "plane", sycamore: "plane", ginkgo: "fan",
};

/** The illustrative crown habit of a recorded common name ("" draws the generic broadleaf). */
export function habit(name) {
  const full = String(name || "").trim();
  if (!full) return "";
  const head = full.split(",")[0].trim();
  return treeForm(head) || HEADS[head.toLowerCase()] || treeForm(full) || "";
}

/** Live trees in a compact form for selection: {x, y, dbh, form, id, name, i}. */
export function treeTable(records) {
  const out = [];
  for (const t of records) {
    if (t.kind !== "tree") continue;
    out.push({x: t.x, y: t.y, dbh: t.dbh, form: habit(t.name), id: t.id, name: t.name, i: out.length});
  }
  return out;
}

/** A coarse grid over the table, so choosing around the walker does not scan 9,000 records. */
export function gridOf(items, cell = 250) {
  const cells = new Map();
  for (const it of items) {
    const k = Math.floor(it.x / cell) + "_" + Math.floor(it.y / cell);
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(it);
  }
  return {cell, cells};
}
/** Adds items to a grid that is already made. */
export function addTo(grid, items) {
  for (const [k, c] of gridOf(items, grid.cell).cells) grid.cells.has(k) ? grid.cells.get(k).push(...c) : grid.cells.set(k, c);
}
export function around(grid, x, y, r) {
  const {cell, cells} = grid, out = [];
  for (let i = Math.floor((x - r) / cell); i <= Math.floor((x + r) / cell); i++)
    for (let j = Math.floor((y - r) / cell); j <= Math.floor((y + r) / cell); j++) {
      const c = cells.get(i + "_" + j);
      if (c) for (const it of c) if ((it.x - x) ** 2 + (it.y - y) ** 2 <= r * r) out.push(it);
    }
  return out;
}

/**
 * Choose the trees around (x, y): the nearest `near` get branches, the next `distant` within `reach` a
 * crown of cards. Returns arguments for viewer/green.js tree(x, z, dbh, distant, form, record) in scene
 * coordinates (z is minus north), nearest first, with the record index as `record`.
 */
export function chooseTrees(grid, x, y, budget) {
  const list = around(grid, x, y, budget.reach);
  const d = t => (t.x - x) ** 2 + (t.y - y) ** 2;
  list.sort((a, b) => d(a) - d(b));
  const near = list.slice(0, budget.near), distant = list.slice(budget.near, budget.near + budget.distant);
  const point = (t, far) => [t.x, -t.y, t.dbh > 0 ? t.dbh : UNRECORDED_DBH, far, t.form, t.i];
  return {near: near.map(t => point(t, false)), distant: distant.map(t => point(t, true))};
}

// ---------- shrubs along park edges ----------

function hash2(x, y) {
  let h = (Math.round(x * 7.3) * 374761393 + Math.round(y * 3.1) * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * Shrubs set just inside the outer edge of mapped parks and open space near (x, y), about every 26 ft
 * with gaps, placed by position alone so they stay put as the walker moves. `lawns` are polygons in
 * tenths of a foot ([outer ring, ...holes] or one flat ring), as streetSection returns them. Returns
 * viewer/green.js shrub(x, z, width, height) arguments, nearest first. Illustration: no record maps a
 * shrub.
 */
export function chooseShrubs(lawns, x, y, budget, boxes) {
  const r = budget.shrubReach, out = [];
  for (let k = 0; k < lawns.length; k++) {
    const ring = Array.isArray(lawns[k][0]) ? lawns[k][0] : lawns[k];
    const b = boxes ? boxes[k] : null;
    if (b && (b[0] / 10 > x + r || b[1] / 10 < x - r || b[2] / 10 > y + r || b[3] / 10 < y - r)) continue;
    // Which way is inside: the sign of the ring's area.
    let area = 0;
    for (let i = 0; i < ring.length; i += 2) {
      const j = (i + 2) % ring.length;
      area += ring[i] * ring[j + 1] - ring[j] * ring[i + 1];
    }
    if (Math.abs(area) / 200 < 900) continue; // under 900 sq ft: a traffic island or a strip, not a park
    const side = area > 0 ? 1 : -1;
    for (let i = 0; i < ring.length; i += 2) {
      const j = (i + 2) % ring.length;
      const ax = ring[i] / 10, ay = ring[i + 1] / 10, bx = ring[j] / 10, by = ring[j + 1] / 10;
      const len = Math.hypot(bx - ax, by - ay);
      if (len < 12) continue;
      const ux = (bx - ax) / len, uy = (by - ay) / len;
      // Inward normal: left of the edge for a counter-clockwise ring.
      const nx = -uy * side, ny = ux * side;
      for (let s = 8; s < len - 6; s += 26) {
        const px = ax + ux * s + nx * 4.5, py = ay + uy * s + ny * 4.5;
        if ((px - x) ** 2 + (py - y) ** 2 > r * r) continue;
        const h = hash2(px, py);
        if (h < 0.3) continue;
        const w = 3.2 + 3.4 * hash2(py, px), tall = 2.4 + 2.2 * h;
        out.push([px, py, w, tall]);
      }
    }
  }
  out.sort((a, b) => (a[0] - x) ** 2 + (a[1] - y) ** 2 - ((b[0] - x) ** 2 + (b[1] - y) ** 2));
  return out.slice(0, budget.shrubs).map(([px, py, w, h]) => ["shrub", px, -py, w, h]);
}

/**
 * [round 4] Foundation shrubs: low shrubs along the street-facing walls of small buildings (houses of 300
 * to 2,600 sq ft), about 2 ft out from the wall, every 4.3 ft with gaps, where `front(x, y, nx, ny)` says
 * the wall faces a street and the strip in front of it is planted (not a driveway, walk or road). `rings`
 * are flat footprint rings in tenths of a foot. Returns shrub arguments as chooseShrubs does, nearest
 * first. Illustration: no record maps a shrub.
 */
export function foundationShrubs(rings, x, y, budget, front) {
  const r = budget.shrubReach, out = [];
  for (const ring of rings) {
    if (ring.length < 6 || Math.hypot(ring[0] / 10 - x, ring[1] / 10 - y) > r + 60) continue;
    let area = 0;
    for (let i = 0; i < ring.length; i += 2) {
      const j = (i + 2) % ring.length;
      area += ring[i] * ring[j + 1] - ring[j] * ring[i + 1];
    }
    const sq = Math.abs(area) / 200;
    if (sq < 300 || sq > 2600) continue;
    const side = area > 0 ? 1 : -1;
    for (let i = 0; i < ring.length; i += 2) {
      const j = (i + 2) % ring.length;
      const ax = ring[i] / 10, ay = ring[i + 1] / 10, bx = ring[j] / 10, by = ring[j + 1] / 10;
      const len = Math.hypot(bx - ax, by - ay);
      if (len < 8) continue;
      const ux = (bx - ax) / len, uy = (by - ay) / len, nx = uy * side, ny = -ux * side; // outward
      if (!front((ax + bx) / 2 + nx * 3, (ay + by) / 2 + ny * 3, nx, ny)) continue;
      for (let s = 2.2; s < len - 1.8; s += 4.3) {
        const px = ax + ux * s + nx * 2.2, py = ay + uy * s + ny * 2.2;
        if ((px - x) ** 2 + (py - y) ** 2 > r * r) continue;
        const h = hash2(px, py);
        if (h < 0.18) continue;
        out.push([px, py, 2.8 + 1.8 * hash2(py, px), 2.3 + 1.6 * h]);
      }
    }
  }
  out.sort((a, b) => (a[0] - x) ** 2 + (a[1] - y) ** 2 - ((b[0] - x) ** 2 + (b[1] - y) ** 2));
  return out.slice(0, budget.shrubs).map(([px, py, w, h]) => ["shrub", px, -py, w, h]);
}

/** Distance (ft) from (x, y) to the nearest street centre line within r, or Infinity. */
export function streetDistance(sg, x, y, r) {
  let bd = Infinity;
  for (const s of around(sg.grid, x, y, r + sg.reach)) {
    const dx = s.bx - s.ax, dy = s.by - s.ay;
    const u = Math.max(0, Math.min(1, ((x - s.ax) * dx + (y - s.ay) * dy) / (s.len * s.len)));
    bd = Math.min(bd, Math.hypot(s.ax + u * dx - x, s.ay + u * dy - y));
  }
  return bd <= r ? bd : Infinity;
}

// ---------- merging generated batches ----------

/**
 * Concatenate viewer/green.js batches ({pos, uv, col, ix, ranges?, crownOffset?, leafTone?}) into one,
 * so a block of trees made a few at a time is still one draw call per material. Ranges are face
 * ranges and are shifted with the faces.
 */
export function mergeBatches(parts) {
  parts = parts.filter(Boolean);
  if (!parts.length) return null;
  const sum = k => parts.reduce((a, p) => a + (p[k] ? p[k].length : 0), 0);
  const verts = sum("pos") / 3;
  const out = {
    pos: new Float32Array(sum("pos")), uv: new Float32Array(sum("uv")), col: new Float32Array(sum("col")),
    ix: verts > 65535 ? new Uint32Array(sum("ix")) : new Uint16Array(sum("ix")),
  };
  const leaf = parts.every(p => p.crownOffset);
  if (leaf) {
    out.crownOffset = new Float32Array(sum("crownOffset"));
    out.leafTone = new Float32Array(sum("leafTone"));
  }
  const ranges = [];
  let v = 0, f = 0, o = {pos: 0, uv: 0, col: 0, ix: 0, crownOffset: 0, leafTone: 0};
  for (const p of parts) {
    for (const k of ["pos", "uv", "col"].concat(leaf ? ["crownOffset", "leafTone"] : [])) {
      out[k].set(p[k], o[k]);
      o[k] += p[k].length;
    }
    for (let i = 0; i < p.ix.length; i++) out.ix[o.ix + i] = p.ix[i] + v;
    o.ix += p.ix.length;
    if (p.ranges) for (let i = 0; i < p.ranges.length; i += 3) ranges.push(p.ranges[i] + f, p.ranges[i + 1] + f, p.ranges[i + 2]);
    v += p.pos.length / 3;
    f += p.ix.length / 3;
  }
  if (ranges.length) out.ranges = new Uint32Array(ranges);
  return out;
}

/**
 * The illustrative scale of a tree against viewer/green.js, which draws every trunk under 8 in as a
 * 4 in trunk with a 7.4 ft crown above 14.5 ft of bare stem. A young street tree is smaller: 2 in draws
 * at 0.55 (about 16 ft tall), 4 in at 0.7, 8 in and over at full size. Scaling the whole tree keeps the
 * recorded trunk diameter (a 2 in tree's drawn trunk is then about 2 in across).
 */
export function youngScale(dbh) {
  return Math.min(1, Math.max(0.5, 0.4 + 0.075 * dbh));
}

/**
 * Seat each tree on the ground as one rigid piece: every vertex of a tree's faces is scaled about the
 * trunk by `place(record).s` and rises by the ground height at the trunk, `place(record).y`, so a crown
 * on a slope is not sheared. Vertices outside any range (shrubs, painted shade) rise by the ground under
 * themselves, `under(x, z)`.
 */
export function seat(batch, place, under) {
  if (!batch) return;
  const done = new Uint8Array(batch.pos.length / 3), P = batch.pos;
  const r = batch.ranges || [];
  for (let k = 0; k < r.length; k += 3) {
    const {x, z, y, s} = place(r[k + 2]);
    for (let f = r[k] * 3; f < r[k + 1] * 3; f++) {
      const v = batch.ix[f];
      if (done[v]) continue;
      done[v] = 1;
      P[3 * v] = x + (P[3 * v] - x) * s;
      P[3 * v + 1] = P[3 * v + 1] * s + y;
      P[3 * v + 2] = z + (P[3 * v + 2] - z) * s;
    }
  }
  for (let v = 0; v < done.length; v++) if (!done[v]) P[3 * v + 1] += under(P[3 * v], P[3 * v + 2]);
}

// ---------- tree pits ----------

function inRing(ring, x, y) {
  let inside = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const xi = ring[i], yi = ring[i + 1], xj = ring[j], yj = ring[j + 1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Street graph lines (viewer/navigation.mjs paths, tenths) as segments on a grid, for nearestSegment. */
export function segmentGrid(paths) {
  const segs = [];
  let reach = 0;
  for (const p of paths) {
    const l = p[1];
    for (let i = 0; i + 3 < l.length; i += 2) {
      const ax = l[i] / 10, ay = l[i + 1] / 10, bx = l[i + 2] / 10, by = l[i + 3] / 10;
      const len = Math.hypot(bx - ax, by - ay);
      if (len < 1) continue;
      reach = Math.max(reach, len / 2);
      segs.push({x: (ax + bx) / 2, y: (ay + by) / 2, ax, ay, bx, by, len, major: !!p[2]});
    }
  }
  return {grid: gridOf(segs), reach};
}
/**
 * [round 4] A lookup over polygons in tenths of a foot ([outer ring, ...] or one flat ring): on(x, y) is
 * true when the point (feet) lies inside one of them. Used with the carriageway the Walk draws, so a
 * lidar crown whose top falls on the roadway is left undrawn rather than moved.
 */
export function polygonTest(polys, cell = 100) {
  if (!polys || !polys.length) return () => false;
  const pg = polygonGrid(polys, cell);
  return (x, y) => {
    for (const k of pg.cells.get(Math.floor(x / cell) + "_" + Math.floor(y / cell)) || []) {
      const p = polys[k];
      if (inRing(Array.isArray(p[0]) ? p[0] : p, x * 10, y * 10)) return true;
    }
    return false;
  };
}

/**
 * [round 4] Why a tree is left undrawn, or null. A lidar crown (no City record) whose top falls on the
 * carriageway the Walk draws is "carriageway": the lidar gives the crown top, not the trunk, and moving the
 * tree would put a guessed trunk on the ground, so it is not drawn (its row stays in canopy.json.gz and in
 * the Geometry markers). A City tree there is "city on carriageway" and is still drawn: the record says
 * where its trunk stands, and the drawn carriageway is illustration.
 */
export function dropReason(t, onRoad, onFoot = null) {
  // A lidar crown over a mapped sidewalk or path is left out the same way: drawn there, its guessed trunk
  // would stand in the middle of the walk. A City tree stays: its record places the trunk.
  if (onFoot && t.lidarOnly && onFoot(t.x, t.y)) return "path";
  if (!onRoad(t.x, t.y)) return null;
  return t.lidarOnly ? "carriageway" : "city on carriageway";
}

/** True when a disc of radius r at (x, y) touches none of the tests (each (x, y) -> boolean). */
export function clearOf(tests, x, y, r) {
  const pts = [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]];
  return !tests.some(t => pts.some(([dx, dy]) => t(x + dx, y + dy)));
}

/**
 * [round 4] The card for one tree. `lidar` is true only for a crown with no City record, and its title names
 * no species (the lidar records none). A City tree keeps the City's species and object, and, when a lidar
 * crown was found within 20 ft of it, that crown's height and width.
 */
export function treeCard(t) {
  if (!t) return null;
  const sized = t.lidar != null ? {height: Math.round(t.h), crown: Math.round(t.w), year: t.year || 0} : {};
  if (t.lidarOnly) return {lidar: true, name: "Tree crown (species not recorded)", x: t.x, y: t.y, habit: t.form || "broadleaf", ...sized};
  return {lidar: false, id: t.id, name: t.name || "Tree (species not recorded)", dbh: t.dbh, x: t.x, y: t.y, habit: t.form || "broadleaf", ...sized};
}

/** The direction [ux, uy] of the street segment nearest (x, y) within r feet, or null. */
export function nearestSegment(sg, x, y, r) {
  let best = null, bd = r;
  for (const s of around(sg.grid, x, y, r + sg.reach)) {
    const dx = s.bx - s.ax, dy = s.by - s.ay;
    const u = Math.max(0, Math.min(1, ((x - s.ax) * dx + (y - s.ay) * dy) / (s.len * s.len)));
    const d = Math.hypot(s.ax + u * dx - x, s.ay + u * dy - y);
    if (d < bd) [bd, best] = [d, [dx / s.len, dy / s.len]];
  }
  return best;
}

/**
 * Polygons (tenths of a foot) on a grid of `cell` ft: every cell a polygon's box overlaps lists it, so a
 * point finds the polygons that may hold it by its own cell alone.
 */
export function polygonGrid(polys, cell = 100) {
  const cells = new Map();
  polys.forEach((p, k) => {
    const ring = Array.isArray(p[0]) ? p[0] : p;
    let l = Infinity, r = -Infinity, s = Infinity, n = -Infinity;
    for (let j = 0; j < ring.length; j += 2) {
      l = Math.min(l, ring[j]); r = Math.max(r, ring[j]);
      s = Math.min(s, ring[j + 1]); n = Math.max(n, ring[j + 1]);
    }
    for (let i = Math.floor(l / 10 / cell); i <= Math.floor(r / 10 / cell); i++)
      for (let j = Math.floor(s / 10 / cell); j <= Math.floor(n / 10 / cell); j++) {
        const key = i + "_" + j;
        if (!cells.has(key)) cells.set(key, []);
        cells.get(key).push(k);
      }
  });
  return {cell, cells};
}

/**
 * A planting pit for each tree that stands in a mapped sidewalk. The long side follows the street when
 * one runs within 60 ft (`streets`, a segmentGrid), else the nearest long edge of the sidewalk polygon.
 * `walks` are polygons in tenths of a foot and `walkGrid` their polygonGrid. Returns [x, y, ux, uy,
 * length, width] in feet, where (ux, uy) is the long direction. Illustration: the City maps the tree,
 * not the pit.
 */
export function treePits(trees, walks, walkGrid, streets = null) {
  const out = [];
  for (const t of trees) {
    const X = t.x * 10, Y = t.y * 10;
    let best = null;
    const here = walkGrid.cells.get(Math.floor(t.x / walkGrid.cell) + "_" + Math.floor(t.y / walkGrid.cell)) || [];
    for (const k of here) {
      const ring = Array.isArray(walks[k][0]) ? walks[k][0] : walks[k];
      if (!inRing(ring, X, Y)) continue;
      for (let i = 0; i < ring.length; i += 2) {
        const j = (i + 2) % ring.length;
        const ax = ring[i], ay = ring[i + 1], dx = ring[j] - ax, dy = ring[j + 1] - ay;
        const l2 = dx * dx + dy * dy;
        if (l2 < 150 * 150) continue; // a long edge: the kerb or the property line, not a corner cut
        const u = Math.max(0, Math.min(1, ((X - ax) * dx + (Y - ay) * dy) / l2));
        const d = Math.hypot(ax + u * dx - X, ay + u * dy - Y);
        if (!best || d < best.d) best = {d, ux: dx / Math.sqrt(l2), uy: dy / Math.sqrt(l2)};
      }
      break;
    }
    if (!best) continue;
    // The long side follows the street when one runs within 60 ft: sidewalk polygons are often cut at
    // corners and driveways, the street line is not.
    const street = streets ? nearestSegment(streets, t.x, t.y, 60) : null;
    if (street) [best.ux, best.uy] = street;
    // A pit fits the walk: no wider than twice the distance to the nearest edge, nor under 2.5 ft.
    // [round 4] Sized to the tree: a young tree's pit is about 4.5 by 3.5 ft.
    const width = Math.max(2.5, Math.min(t.dbh > 0 && t.dbh <= 6 ? 3.5 : 4, (best.d / 10) * 2 - 0.3));
    out.push([t.x, t.y, best.ux, best.uy, pitLength(t), width]);
  }
  return out;
}
const pitLength = t => (t.dbh > 14 ? 7 : t.dbh > 0 && t.dbh <= 6 ? 4.5 : 5.5);

/**
 * [round 4] A pit for each City tree whose record falls on the carriageway the Walk draws (the fitted
 * road runs over the verge there): the tree is kept where recorded, in a planting pit along the street
 * rather than in bare asphalt. Illustration, like every pit.
 */
export function roadPits(trees, streets) {
  const out = [];
  for (const t of trees) {
    const [ux, uy] = (streets && nearestSegment(streets, t.x, t.y, 80)) || [1, 0];
    out.push([t.x, t.y, ux, uy, pitLength(t) + 1, t.dbh > 0 && t.dbh <= 6 ? 3.5 : 4]);
  }
  return out;
}

// ---------- lidar crowns (round 2) ----------

/** The year of the laser survey behind a crown, 0 for the satellite height map: rules.SURVEYS, which a row's last column indexes. */
export const SURVEY_YEARS = [0, 2015, 2025];

/**
 * The crowns by squares, so that a visitor downloads only those near them: {name of a file of walk tiles: {columns}}.
 * A file of walk tiles holds 4 by 4 tiles. A crown just outside every one goes to the nearest. bundle.mjs writes them.
 */
export const SQUARE_FT = 4000;
export const squareOf = name => name.match(/-?\d+/g).map(v => v * SQUARE_FT);
/** Feet from a point to a square, 0 inside it. */
export const toSquare = (name, x, y) => {
  const [w, s] = squareOf(name);
  return Math.hypot(Math.max(w - x, 0, x - w - SQUARE_FT), Math.max(s - y, 0, y - s - SQUARE_FT));
};
export function crownSquares(doc, names) {
  const known = new Set(names), out = new Map(names.map(n => [n, []]));
  const [e, n] = doc.columns;
  let x = 0, y = 0;
  e.forEach((dx, i) => {
    x += dx;
    y += n[i];
    const own = Math.floor(x / 10 / SQUARE_FT) + "_" + Math.floor(y / 10 / SQUARE_FT);
    out.get(known.has(own) ? own : names.reduce((a, b) => (toSquare(b, x / 10, y / 10) < toSquare(a, x / 10, y / 10) ? b : a)))
      .push([x, y, ...doc.columns.slice(2).map(c => c[i])]);
  });
  return new Map([...out].map(([name, rows]) => [name, {columns: doc.columns.map((_, k) => rows.map((r, i) => (k < 2 && i ? r[k] - rows[i - 1][k] : r[k])))}]));
}

/** Rows of data/walk/canopy.json in feet: {x, y, h, w, city, year}. "columns" (build/county.py, lidar_trees.py) hold east and north as steps from the tree before. */
export function canopyRows(doc) {
  if (doc && Array.isArray(doc.columns)) {
    const [e, n, h, w, city, clear, from = []] = doc.columns;
    let x = 0, y = 0;
    return e.map((dx, i) => ({x: (x += dx) / 10, y: (y += n[i]) / 10, h: h[i] / 10, w: w[i] / 10, city: city[i], clear: clear[i] == null ? 60 : clear[i] / 10, year: SURVEY_YEARS[from[i] || 0]}));
  }
  if (!doc || !Array.isArray(doc.rows)) return [];
  return doc.rows.map(([e, n, h, w, city, clear, from]) => ({x: e / 10, y: n / 10, h: h / 10, w: w / 10, city, clear: clear == null ? 60 : clear / 10, year: SURVEY_YEARS[from || 0]}));
}

/**
 * The illustrative habit of a lidar crown, which carries no species: a crown much narrower than it is
 * tall is drawn as a spire, the rest as one of three broadleaf habits chosen by position (so a crown
 * keeps its habit as the walker comes and goes).
 */
export function lidarForm(c) {
  if (c.w < 0.42 * c.h) return "spire";
  return ["", "rounded", "spreading", "", "vase"][Math.floor(hash2(c.x, c.y) * 5)];
}
/** Illustrative trunk diameter (in) for a lidar crown: about half the crown width in feet. */
export function lidarDbh(c) {
  return Math.round(Math.min(30, Math.max(5, 0.45 * c.w)));
}

/**
 * Join the lidar crowns to the City tree table. A crown linked to a City tree (by OBJECTID) gives that
 * tree its height and crown width, if the City's trunk is large enough to make the match plausible
 * (6 in or more, or not recorded); the tallest linked crown wins. Unlinked crowns, and every crown when
 * the City layers are off (no table), become entries of their own with lidar: true. Mutates and extends
 * `table`; returns the number of lidar entries added.
 */
export function joinCanopy(table, rows, cityClear = []) {
  const byId = new Map();
  for (const t of table) if (t.id != null) byId.set(t.id, t);
  // How far each City tree stands from the nearest structure (canopy.json.gz city_clear), in feet.
  for (const [id, c] of cityClear) {
    const t = byId.get(id);
    if (t) t.clear = c / 10;
  }
  let added = 0;
  for (let k = 0; k < rows.length; k++) {
    const c = rows[k], t = c.city ? byId.get(c.city) : null;
    if (t) {
      if ((t.dbh === 0 || t.dbh >= 6) && !(t.h >= c.h)) Object.assign(t, {h: c.h, w: c.w, year: c.year, lidar: k, clear: Math.min(t.clear ?? 60, c.clear)});
      continue;
    }
    table.push({x: c.x, y: c.y, dbh: lidarDbh(c), form: lidarForm(c), h: c.h, w: c.w, clear: c.clear, year: c.year, lidar: k, lidarOnly: true, i: table.length});
    added++;
  }
  return added;
}

/** Crown base (ft) the Walk draws for a tree of height h and habit form: illustration, street pruned. */
export function crownBase(h, form) {
  const ratio = form === "cone" ? 0.1 : form === "spire" || form === "compact" ? 0.2 : 0.26;
  return Math.min(13, Math.max(4.5, ratio * h), h - 4);
}

/**
 * Fit each generated tree to its size. Every vertex of a record's faces (wood and leaves) is first
 * scaled about the trunk by `s` (youngScale, which keeps the recorded trunk diameter), then the tree is
 * re-proportioned: the bare stem below the generated crown (14.5 ft and more in viewer/green.js) is
 * shortened to crownBase, the crown is stretched up to the target height, and the crown (not the lower
 * trunk) is widened or narrowed to the target width. Targets come from place(record):
 * {x, z, y, s, h?, w?, form}. With h and w (a lidar crown) they are the record; without them the height
 * stays the generated one and a young tree's crown is kept fuller than its scale. Vertices outside any
 * range rise by under(x, z). Returns Map record -> {base, h, w} as drawn.
 */
const NO_SHIFT = [0, 0];
export function fit(batches, place, under) {
  const leaves = batches.leaves, out = new Map();
  if (!leaves) return out;
  // Per record: the generated crown's lowest and highest leaf, its widest reach from the trunk, and
  // its leaf cards (five consecutive vertices each): how far their centres reach and how big they are.
  const sizes = new Map();
  const r = leaves.ranges || [], P = leaves.pos;
  for (let k = 0; k < r.length; k += 3) {
    const rec = r[k + 2], p = place(rec);
    let lo = Infinity, hi = -Infinity, far = 0, v0 = Infinity, v1 = -1;
    for (let f = r[k] * 3; f < r[k + 1] * 3; f++) {
      const v = leaves.ix[f], y = P[3 * v + 1];
      if (y < lo) lo = y;
      if (y > hi) hi = y;
      const d = (P[3 * v] - p.x) ** 2 + (P[3 * v + 2] - p.z) ** 2;
      if (d > far) far = d;
      if (v < v0) v0 = v;
      if (v > v1) v1 = v;
    }
    let rc = 0, hc = 0, n = 0;
    for (let c = v0; c + 4 <= v1; c += 5, n++) {
      let cx = 0, cz = 0;
      for (let i = c; i < c + 4; i++) { cx += P[3 * i] / 4; cz += P[3 * i + 2] / 4; }
      rc = Math.max(rc, Math.hypot(cx - p.x, cz - p.z));
      let e = 0;
      for (let i = c; i < c + 4; i++) e = Math.max(e, Math.hypot(P[3 * i] - cx, P[3 * i + 2] - cz));
      hc += e;
    }
    hc = n ? hc / n : 0;
    const s = p.s || 1, b = Math.max(2, lo * s), T = hi * s, R = Math.max(1, Math.sqrt(far) * s);
    const H = p.h > 0 ? p.h : T;
    // A crown is drawn no wider than twice its distance to the nearest structure, plus a little, so its
    // branches stop at the wall instead of passing through it (at least 7 ft across).
    const W0 = p.w > 0 ? p.w : 2 * R * (s < 1 ? Math.sqrt(s) / s : 1);
    const tight = p.clear != null ? Math.max(7, 2 * p.clear + 3) : Infinity;
    // [round 4] A tall tree beside a house (40 ft and more) carries its crown over the roof, as such trees
    // do: its crown starts above the eaves (28 ft at most) and keeps at least 60% of its recorded width.
    const over = tight < W0 && H >= 40;
    const W = over ? Math.min(W0, Math.max(tight, 0.6 * W0)) : Math.min(W0, tight);
    const B = over ? Math.max(crownBase(H, p.form), Math.min(0.55 * H, 28)) : crownBase(H, p.form), up = (H - B) / Math.max(1, T - b);
    // Card centres spread by kx and cards scaled by cf, so that centres plus card reach the width.
    // [round 4] Cards grow at most 1.45 times (they streaked when seen edge-on at 1.9); the spread does the rest.
    let kx = Math.min(3.2, Math.max(0.3, W / 2 / R)), cf = s;
    for (let it = 0; it < 3; it++) {
      cf = s * Math.min(1.45, Math.max(0.55, Math.sqrt(kx * up))) * (p.h > 0 ? 1.12 : 1);
      kx = Math.min(3.2, Math.max(0.3, (W / 2 - cf * hc) / Math.max(1, rc * s)));
    }
    sizes.set(rec, {p, s, b, T, B, H, kx, up, cf});
    out.set(rec, {base: B, h: H, w: 2 * (kx * rc * s + cf * hc)});
  }
  // A trunk set back from a street (standOff) stands upright to its crown base; only the crown leans
  // toward the recorded top, from the crown base to halfway up the crown (place caps the lean).
  const map = (z, X, Y, Z, out3) => {
    const {p, s, b, B, H, kx, up} = z, y = Y * s;
    const g = y <= 0.5 * b ? 1 : y >= b ? kx : 1 + ((kx - 1) * (y - 0.5 * b)) / (0.5 * b);
    const y2 = y <= b ? (y * B) / b : B + (y - b) * up;
    const t = p.lean ? Math.min(1, Math.max(0, (y2 - 0.8 * B) / (0.2 * B + 0.5 * (H - B)))) : 0;
    const e = t * t * (3 - 2 * t), sh = p.shift || NO_SHIFT;
    out3[0] = p.x + sh[0] + (X - p.x) * s * g + (p.lean ? p.lean[0] * e : 0);
    out3[1] = y2 + p.y;
    out3[2] = p.z + sh[1] + (Z - p.z) * s * g + (p.lean ? p.lean[1] * e : 0);
  };
  const o3 = [0, 0, 0];
  // Wood: every vertex through the map.
  if (batches.wood) {
    const W = batches.wood, done = new Uint8Array(W.pos.length / 3), Q = W.pos, rr = W.ranges || [];
    for (let k = 0; k < rr.length; k += 3) {
      const z = sizes.get(rr[k + 2]);
      if (!z) continue;
      for (let f = rr[k] * 3; f < rr[k + 1] * 3; f++) {
        const v = W.ix[f];
        if (done[v]) continue;
        done[v] = 1;
        map(z, Q[3 * v], Q[3 * v + 1], Q[3 * v + 2], o3);
        Q[3 * v] = o3[0]; Q[3 * v + 1] = o3[1]; Q[3 * v + 2] = o3[2];
      }
    }
    for (let v = 0; v < done.length; v++) if (!done[v]) Q[3 * v + 1] += under(Q[3 * v], Q[3 * v + 2]);
  }
  // Leaves: viewer/green.js writes each leaf card as five consecutive vertices (four corners and a
  // raised middle). A card's centre goes through the map; the card itself is scaled evenly, a little
  // larger where the crown was stretched, so a widened crown stays full instead of thinning out.
  const Q = leaves.pos, done = new Uint8Array(Q.length / 3);
  for (let k = 0; k < r.length; k += 3) {
    const z = sizes.get(r[k + 2]);
    if (!z) continue;
    let v0 = Infinity, v1 = -1;
    for (let f = r[k] * 3; f < r[k + 1] * 3; f++) {
      const v = leaves.ix[f];
      if (v < v0) v0 = v;
      if (v > v1) v1 = v;
    }
    const cf = z.cf;
    // Each tree its own leaf tone, by position (illustration): darker or lighter, bluer or yellower, so
    // a street of crowns does not read as one tree repeated.
    const h1 = hash2(z.p.x, z.p.z), h2 = hash2(z.p.z, z.p.x), lum = 0.8 + 0.32 * h1, warm = (h2 - 0.5) * 0.22;
    const tint = [lum * (1 + warm), lum, lum * (1 - 1.4 * warm)];
    const C = leaves.col;
    for (let c = v0; c + 4 <= v1; c += 5) {
      let cx = 0, cy = 0, cz = 0;
      for (let i = c; i < c + 4; i++) { cx += Q[3 * i]; cy += Q[3 * i + 1]; cz += Q[3 * i + 2]; }
      cx /= 4; cy /= 4; cz /= 4;
      map(z, cx, cy, cz, o3);
      for (let i = c; i < c + 5; i++) {
        Q[3 * i] = o3[0] + (Q[3 * i] - cx) * cf;
        Q[3 * i + 1] = o3[1] + (Q[3 * i + 1] - cy) * cf;
        Q[3 * i + 2] = o3[2] + (Q[3 * i + 2] - cz) * cf;
        if (C) for (let q = 0; q < 3; q++) C[3 * i + q] *= tint[q];
        done[i] = 1;
      }
    }
  }
  for (let v = 0; v < done.length; v++) if (!done[v]) Q[3 * v + 1] += under(Q[3 * v], Q[3 * v + 2]);
  return out;
}

/**
 * Trees beyond the drawn crowns, out to `to` ft, for the cheap far canopy: nearest first, at most
 * `max`, skipping the records in `drawn` (a Set of table indices).
 */
export function farTrees(grid, x, y, to, max, drawn) {
  const list = around(grid, x, y, to).filter(t => !drawn.has(t.i));
  const d = t => (t.x - x) ** 2 + (t.y - y) ** 2;
  list.sort((a, b) => d(a) - d(b));
  return list.slice(0, max);
}
/** Far canopy reach (ft) and count. */
export const FAR = {desktop: {to: 1500, max: 4000}, phone: {to: 1000, max: 1600}};
