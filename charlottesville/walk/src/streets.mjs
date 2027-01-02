// Medford layers in the shapes the shared Cambridge street modules expect (viewer/ground.js,
// viewer/navigation.mjs, viewer/green.js). Pure: no three.js, no DOM.
//
// Every coordinate is an integer in tenths of a US survey foot on the Medford grid (EPSG 2249 minus
// 763,000 E and 2,978,000 N). A polygon is [ring, ...holes], each ring a flat [x, y, x, y, ...].
// A line is a flat [x, y, ...]. Cambridge uses the same units on its own origin; the modules only
// ever see local tenths, so the origin does not matter to them.
//
// What is a record and what is illustration:
//   walks     City sidewalk outlines (record). Without City: OpenStreetMap sidewalk lines widened to
//             5 ft (the width is illustration).
//   drives    City driveway outlines (record).
//   markings  City paint lines (record) widened to 6 in (the width is illustration).
//   lawns     OpenStreetMap parks and City park, open space, cemetery and recreation outlines.
//   water     OpenStreetMap water areas and City ponds and Mystic River outlines.
//   roads     OpenStreetMap street centerlines widened to their mapped `width`, else a class
//             default (illustration: Medford maps no road edges).
//   footpaths OpenStreetMap paths widened to 5 ft (the width is illustration).
//   curbs     City sidewalk edges that face an OpenStreetMap street (illustration: derived).
//   paths     The street graph: [name, line, major, fromNode, toNode], split where streets share a
//             vertex, so viewer/navigation.mjs can follow streets and turn at junctions.
//   trees     City trees [x, y, diameter at breast height in inches or 0] (record).
//   islands, parking, lights: not mapped in Medford, always empty.
//
// Finish of the surfaces (ground.mjs reads these; every one is illustration unless it says record):
//   roads     each side of a centerline reaches the nearest City sidewalk edge when one lies within a
//             plausible distance (fitted to the kerb), else the class default width.
//   walkKinds per walk polygon: 1 concrete, 2 brick, 3 asphalt. Brick and asphalt only where an
//             OpenStreetMap sidewalk tagged surface=bricks/paving_stones or asphalt runs inside the
//             outline (record of the surface); concrete otherwise (illustration).
//   pathKinds per footpath: as walkKinds, plus 5 for dirt, gravel and other unpaved surfaces (from the
//             OpenStreetMap surface tag; untagged paths are drawn as asphalt, illustration).
//   gravel    City driveways typed UNPAVED (record), drawn as gravel.
//   plazas    OpenStreetMap parks and pitches tagged with a paved surface, drawn as paving.
//   wells     a 4 ft square tree pit at each City tree that stands in a City sidewalk (the pit is
//             illustration; the tree is a record).
//   markings  City paint lines (record). Widths are illustration: crosswalk bars 2 ft and their edges 1 ft, stop bars 1 ft,
//             parking stalls 4 in, other lines 6 in. markingPaint per marking is 1 where two City road
//             lines run side by side about a foot apart (a double centre line, drawn yellow:
//             illustration), else 0 (white). OpenStreetMap crossings tagged as marked (ways, or nodes on a
//             street) are painted full width as ladder or continental crosswalks, the City's thin lines
//             inside them giving way; stop bars only before crossings near a mapped signal; bike lane
//             lines only from cycleway=lane tags (patterns and positions are illustration). [ground r4]
//   aprons    the walk carried across each City driveway that splits a City sidewalk (illustration),
//             with a dropped kerb (apronKerbs) on the street side instead of a kerb across the walk.
//   ramps     a detectable warning panel where a mapped crossing meets a kerb (illustration).
//   bands     a 2.5 ft brick band inside the kerb of sidewalks 9 ft wide or more (illustration).
import {createLots} from "./lots.mjs";
import {finish} from "./slices.mjs";
import {AIR_FT, AISLE_FT, isAisle, roadWidth} from "./style.mjs";

export const ILLUSTRATION = {
  roads: "where the City gives no outline of a street, a road surface widened from OpenStreetMap centerlines",
  finish: "asphalt grain and cracks, concrete slab joints, granite kerbs and worn paint; walks carried across driveway aprons; kerb ramp panels at mapped crossings; a brick band inside the kerb of wide sidewalks",
  crossings: "full-width ladder and continental crosswalks on OpenStreetMap marked crossings (the paint pattern is illustration)",
  stopBars: "stop bars only on approaches to OpenStreetMap traffic signals (illustration)",
  lanes: "lane paint drawn from OpenStreetMap lane and cycleway tags, not surveyed",
  centreLines: "yellow on paired City road lines",
  curbs: "kerbs along City sidewalk and street edges, and the grass between them",
  markings: "paint line width",
  footpaths: "path width",
  walksFromLines: "sidewalk width from OpenStreetMap lines",
};

const MAJOR = /^(motorway|trunk|primary|secondary)(_link)?$/;
const DRIVEN = f => f.kind === "line" && roadWidth(f.tags || {}) > 0 && !/^(proposed|construction|raceway)$/.test(f.tags.highway);
const lines = g => (typeof g[0] === "number" ? [g] : g);

/** A closed copy of a flat ring without the repeated last point. */
function open(r) {
  const n = r.length;
  return n > 4 && r[0] === r[n - 2] && r[1] === r[n - 1] ? r.slice(0, n - 2) : r;
}

function inside(x, y, r) {
  let c = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2)
    if (r[i + 1] > y !== r[j + 1] > y && x < ((r[j] - r[i]) * (y - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) c = !c;
  return c;
}

/** Even-odd rings (flat tenths) grouped into polygons [outer, ...holes]. */
export function polygonsOf(rings) {
  const rs = rings.map(open).filter(r => r.length >= 6);
  if (rs.length < 2) return rs.map(r => [r]);
  const depth = rs.map((r, i) => rs.reduce((d, o, j) => d + (j !== i && inside(r[0], r[1], o) ? 1 : 0), 0));
  const outers = rs.filter((r, i) => depth[i] % 2 === 0).map(r => [r]);
  rs.forEach((r, i) => {
    if (depth[i] % 2 === 0) return;
    const host = outers.find(o => inside(r[0], r[1], o[0]));
    if (host) host.push(r);
  });
  return outers;
}

function octagon(x, y, r) {
  const o = [];
  for (let k = 0; k < 8; k++) o.push(Math.round(x + r * Math.cos((k * Math.PI) / 4)), Math.round(y + r * Math.sin((k * Math.PI) / 4)));
  return [o];
}

/** A line widened to w feet: one quad a segment, with octagon joins and ends when `joins`. */
export function widen(line, w, joins = true) {
  const out = [], h = w * 5; // half width in tenths
  for (let k = 2; k < line.length; k += 2) {
    const x0 = line[k - 2], y0 = line[k - 1], x1 = line[k], y1 = line[k + 1];
    const len = Math.hypot(x1 - x0, y1 - y0);
    if (len < 1) continue;
    const nx = (-(y1 - y0) / len) * h, ny = ((x1 - x0) / len) * h;
    out.push([[x0 + nx, y0 + ny, x0 - nx, y0 - ny, x1 - nx, y1 - ny, x1 + nx, y1 + ny].map(Math.round)]);
  }
  if (joins && w > 1.5) for (let k = 0; k < line.length; k += 2) out.push(octagon(line[k], line[k + 1], h));
  return out;
}

/**
 * A path without the piece of it that lies on a street. OpenStreetMap ends a path at the middle line of the street it
 * comes to; drawn so, a strip of concrete stops halfway over the road. edge(x, y): tenths of a foot to the nearest
 * street's edge, negative on it.
 */
export function offStreet(line, edge) {
  const cut = l => {
    if (!(edge(l[0], l[1]) < -40)) return l;
    for (let k = 2, gone = 0; k < l.length; k += 2) {
      const x = l[k - 2], y = l[k - 1], dx = l[k] - x, dy = l[k + 1] - y, len = Math.hypot(dx, dy);
      for (let d = 0; d < len; d += 5) {
        if (gone + d > 500) return l; // along the street, not up to it
        const at = [x + (dx * d) / len, y + (dy * d) / len];
        if (edge(...at) >= 0) return [...at.map(Math.round), ...l.slice(k)];
      }
      gone += len;
    }
    return l;
  };
  const turned = l => l.reduce((out, _, i) => (i & 1 ? out : [l[i], l[i + 1], ...out]), []);
  return turned(cut(turned(cut([...line]))));
}

/** Segments of a set of lines in a 50 ft grid, for nearest-street queries. */
function segmentIndex(items) {
  const cell = 500, grid = new Map();
  for (const {line, half} of items)
    for (let k = 2; k < line.length; k += 2) {
      const s = [line[k - 2], line[k - 1], line[k], line[k + 1], half];
      const i0 = Math.floor(Math.min(s[0], s[2]) / cell), i1 = Math.floor(Math.max(s[0], s[2]) / cell);
      const j0 = Math.floor(Math.min(s[1], s[3]) / cell), j1 = Math.floor(Math.max(s[1], s[3]) / cell);
      for (let i = i0; i <= i1; i++)
        for (let j = j0; j <= j1; j++) {
          const key = cellKey(i, j);
          let list = grid.get(key);
          if (!list) grid.set(key, (list = []));
          list.push(s);
        }
    }
  return {
    /** Distance in tenths from (x, y) to the nearest street edge (negative inside the carriageway). */
    edge(x, y) {
      let best = Infinity;
      const i = Math.floor(x / cell), j = Math.floor(y / cell);
      for (let a = i - 1; a <= i + 1; a++)
        for (let b = j - 1; b <= j + 1; b++)
          for (const [ax, ay, bx, by, half] of grid.get(cellKey(a, b)) || []) {
            const dx = bx - ax, dy = by - ay;
            const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
            const ex = ax + t * dx - x, ey = ay + t * dy - y;
            best = Math.min(best, Math.sqrt(ex * ex + ey * ey) - half);
          }
      return best;
    },
    /** The nearest street within about 50 ft: {edge, ux, uy, mx, my}, with the street on the right of (ux, uy) and (mx, my) on its middle line; else null. */
    nearest(x, y) {
      let best = null;
      const i = Math.floor(x / cell), j = Math.floor(y / cell);
      for (let a = i - 1; a <= i + 1; a++)
        for (let b = j - 1; b <= j + 1; b++)
          for (const [ax, ay, bx, by, half] of grid.get(cellKey(a, b)) || []) {
            const dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy) || 1;
            const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (l * l))), ex = ax + t * dx - x, ey = ay + t * dy - y;
            const edge = Math.hypot(ex, ey) - half, side = dy * ex - dx * ey >= 0 ? 1 : -1;
            if (!best || edge < best.edge) best = {edge, ux: (side * dx) / l, uy: (side * dy) / l, mx: ax + t * dx, my: ay + t * dy};
          }
      return best;
    },
    /** True when (x, y) lies on a street and the unit direction (ux, uy) runs across it. */
    across(x, y, ux, uy) {
      const i = Math.floor(x / cell), j = Math.floor(y / cell);
      for (let a = i - 1; a <= i + 1; a++)
        for (let b = j - 1; b <= j + 1; b++)
          for (const [ax, ay, bx, by, half] of grid.get(cellKey(a, b)) || []) {
            const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1;
            const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2));
            if (Math.hypot(ax + t * dx - x, ay + t * dy - y) > half + 50) continue;
            if (Math.abs((dx * ux + dy * uy) / Math.sqrt(l2)) < 0.35) return true;
          }
      return false;
    },
  };
}

/**
 * Kerb lines: runs of sidewalk outline edges whose middle lies within `reach` feet of a street edge.
 * Returns flat lines in tenths.
 */
export function kerbLines(walkPolys, streets, reach = 9, skip = null, owners = null) {
  const out = [];
  walkPolys.forEach((poly, pi) => {
    const r = poly[0], n = r.length / 2;
    let run = null;
    const flush = () => {
      if (run && run.length >= 4) out.push(run), owners && owners.push(pi);
      run = null;
    };
    for (let k = 0; k < n; k++) {
      const ax = r[2 * k], ay = r[2 * k + 1], bx = r[(2 * k + 2) % r.length], by = r[(2 * k + 3) % r.length];
      const d = skip && skip.has(pi * 65536 + k) ? Infinity : streets.edge((ax + bx) / 2, (ay + by) / 2);
      if (d <= reach * 10 && Math.hypot(bx - ax, by - ay) >= 3) {
        if (!run) run = [ax, ay];
        run.push(bx, by);
      } else flush();
    }
    flush();
  });
  return out;
}

/**
 * The street graph. OpenStreetMap ways share a vertex where streets meet; each way is split at every
 * shared vertex and its ends, so a path runs from one junction or end to the next.
 * Returns [[name, flat line, major 0 or 1, fromNode, toNode], ...].
 */
export function streetGraph(features) {
  return graphOf(streetsToWalk(features));
}
// Footways that Walk follows as it does a street, though no map of streets shows them: the walks under the colonnades of the
// Lawn and across it, and the steps from them to the alleys. Without them, Walk left the Lawn through a wall.
const LAWN_WALKS = new Set([267801594, 267801599, 267801639, 267801642, 267801636, 339366940, 339366933, 339366939].map(id => "way/" + id));
/** What Walk follows: the paths of streetGraph, in the same order, and after them the walks of the Lawn (`footways`: osm:paths), joined where they meet. */
export function walkGraph(paths, footways) {
  const walks = footways.filter(f => LAWN_WALKS.has(f.id)), nodes = new Map();
  for (const [, l, , a, b] of paths) nodes.set(l[0] + "," + l[1], a).set(l[l.length - 2] + "," + l[l.length - 1], b);
  const node = (id, x, y) => nodes.get(x + "," + y) ?? "walk " + id;
  return [...paths, ...graphOf(walks.flatMap(f => lines(f.g).map(line => ({f, line})))).map(([name, l, major, a, b]) => [name, l, major, node(a, l[0], l[1]), node(b, l[l.length - 2], l[l.length - 1])])];
}
function streetsToWalk(features) {
  // Named pedestrian streets (the Downtown Mall) are walked like any street, though no car drives them.
  return features.filter(f => DRIVEN(f) || (f.kind === "line" && f.tags.highway === "pedestrian" && f.tags.name)).flatMap(f => lines(f.g).map(line => ({f, line})));
}
function graphOf(ways) {
  const uses = new Map();
  for (const {line} of ways)
    for (let k = 0; k < line.length; k += 2) {
      const key = line[k] + "," + line[k + 1];
      uses.set(key, (uses.get(key) || 0) + (k === 0 || k === line.length - 2 ? 2 : 1));
    }
  const ids = new Map();
  const node = (x, y) => {
    const key = x + "," + y;
    if (!ids.has(key)) ids.set(key, ids.size + 1);
    return ids.get(key);
  };
  const paths = [];
  for (const {f, line} of ways) {
    const name = f.tags.name || "", major = MAJOR.test(f.tags.highway) ? 1 : 0;
    let start = 0;
    for (let k = 2; k < line.length; k += 2) {
      const last = k === line.length - 2;
      if (!last && uses.get(line[k] + "," + line[k + 1]) < 2) continue;
      const piece = line.slice(start, k + 2);
      if (piece.length >= 4) paths.push([name, piece, major, node(piece[0], piece[1]), node(piece[piece.length - 2], piece[piece.length - 1])]);
      start = k;
    }
  }
  return paths;
}

const cellKey = (i, j) => (i + 32768) * 65536 + (j + 32768);

/** A grid of polygon edges (tenths) for ray casts and point-in-polygon tests. */
export function edgeGrid(polys, cell = 300) {
  const grid = new Map();
  const add = (i, j, v) => {
    const key = cellKey(i, j);
    let list = grid.get(key);
    if (!list) grid.set(key, (list = []));
    list.push(v);
  };
  polys.forEach((poly, p) => {
    for (const r of poly)
      for (let k = 0; k < r.length; k += 2) {
        const ax = r[k], ay = r[k + 1], bx = r[(k + 2) % r.length], by = r[(k + 3) % r.length];
        const i0 = Math.floor(Math.min(ax, bx) / cell), i1 = Math.floor(Math.max(ax, bx) / cell);
        const j0 = Math.floor(Math.min(ay, by) / cell), j1 = Math.floor(Math.max(ay, by) / cell);
        for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) add(i, j, [ax, ay, bx, by, p]);
      }
  });
  const holds = (p, x, y) => {
    let c = false; // even-odd over the outline and its holes
    for (const r of polys[p]) if (inside(x, y, r)) c = !c;
    return c;
  };
  // What `within` asks of a square of the grid: the polygons with an edge in it, and those that cover all of it, which have none there.
  // Worked out once for each square that is asked about. The polygons to try come from a coarse grid of their boxes.
  const squares = new Map(), WIDE = 8;
  let coarse = null;
  function boxes() {
    coarse = new Map();
    polys.forEach((poly, p) => {
      const r = poly[0] || [];
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let k = 0; k < r.length; k += 2) [x0, y0, x1, y1] = [Math.min(x0, r[k]), Math.min(y0, r[k + 1]), Math.max(x1, r[k]), Math.max(y1, r[k + 1])];
      const at = v => Math.floor(Math.floor(v / cell) / WIDE);
      for (let i = at(x0); i <= at(x1); i++) for (let j = at(y0); j <= at(y1); j++) {
        const key = cellKey(i, j), list = coarse.get(key);
        list ? list.push(p) : coarse.set(key, [p]);
      }
    });
  }
  function square(i, j) {
    const key = cellKey(i, j);
    let s = squares.get(key);
    if (s) return s;
    if (!coarse) boxes();
    const some = [...new Set((grid.get(key) || []).map(e => e[4]))], x = (i + 0.5) * cell, y = (j + 0.5) * cell;
    const all = (coarse.get(cellKey(Math.floor(i / WIDE), Math.floor(j / WIDE))) || []).find(p => !some.includes(p) && holds(p, x, y)) ?? -1;
    squares.set(key, (s = {some, all}));
    return s;
  }
  return {
    /** Distance (tenths) along the unit ray (dx, dy) from (x, y) to the first edge within `max`, else Infinity. */
    ray(x, y, dx, dy, max) {
      const ex = x + dx * max, ey = y + dy * max;
      const i0 = Math.floor(Math.min(x, ex) / cell), i1 = Math.floor(Math.max(x, ex) / cell);
      const j0 = Math.floor(Math.min(y, ey) / cell), j1 = Math.floor(Math.max(y, ey) / cell);
      let best = Infinity;
      for (let i = i0; i <= i1; i++)
        for (let j = j0; j <= j1; j++)
          for (const [ax, ay, bx, by] of grid.get(cellKey(i, j)) || []) {
            const sx = bx - ax, sy = by - ay, den = dx * sy - dy * sx;
            if (Math.abs(den) < 1e-9) continue;
            const t = ((ax - x) * sy - (ay - y) * sx) / den, u = ((ax - x) * dy - (ay - y) * dx) / den;
            if (t > 0 && t < best && u >= 0 && u <= 1) best = t;
          }
      return best <= max ? best : Infinity;
    },
    /** Index of a polygon containing (x, y), or -1. */
    within(x, y) {
      const {some, all} = square(Math.floor(x / cell), Math.floor(y / cell));
      for (const p of some) if (holds(p, x, y)) return p;
      return all;
    },
  };
}

/**
 * A centerline widened to `w` feet, each side reaching out to the nearest kerb (`edges.ray`) where one
 * lies within 12 ft beyond the default half width (never narrower than the default: the raised
 * sidewalk covers any overlap). Sides without a kerb take the nearest
 * fitted value along the same side within 60 ft, else the default. One quad a sample step; the line's
 * ends get an octagon so junctions close.
 */
export function fitRoad(line, w, edges, trees = null) {
  const h = w * 5, lo = h * 0.45, hi = h + 120, step = 150;
  const pts = [];
  for (let k = 0; k < line.length; k += 2) {
    const x = line[k], y = line[k + 1];
    if (k) {
      const px = line[k - 2], py = line[k - 1], len = Math.hypot(x - px, y - py);
      if (len < 1) continue;
      const n = Math.ceil(len / step);
      for (let s = 1; s < n; s++) pts.push([px + ((x - px) * s) / n, py + ((y - py) * s) / n, k]);
    }
    pts.push([x, y, k, true]);
  }
  if (pts.length < 2) return [];
  // The direction at a sample: the segment it lies on, or the bisector at a vertex.
  const dir = i => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1;
    return [dx / len, dy / len];
  };
  const left = [], right = [], norms = [];
  for (let i = 0; i < pts.length; i++) {
    const [dx, dy] = dir(i), nx = -dy, ny = dx;
    norms.push([nx, ny]);
    const a = edges ? edges.ray(pts[i][0], pts[i][1], nx, ny, hi) : Infinity;
    const b = edges ? edges.ray(pts[i][0], pts[i][1], -nx, -ny, hi) : Infinity;
    left.push(a < Infinity && a >= lo ? Math.max(h, a + 6) : null);
    right.push(b < Infinity && b >= lo ? Math.max(h, b + 6) : null);
  }
  const fill = side => {
    const out = side.slice();
    for (let i = 0; i < side.length; i++) {
      if (side[i] != null) continue;
      let best = null, d = Infinity;
      for (let j = Math.max(0, i - 4); j <= Math.min(side.length - 1, i + 4); j++)
        if (side[j] != null && Math.abs(j - i) < d) (d = Math.abs(j - i)), (best = side[j]);
      out[i] = best ?? h;
    }
    // A short median keeps a missed ray from notching the edge.
    return out.map((v, i) => [out[Math.max(0, i - 1)], v, out[Math.min(out.length - 1, i + 1)]].sort((p, q) => p - q)[1]);
  };
  const L = fill(left), R = fill(right);
  // [integration r4] A City tree is a record of where a trunk stands. Where one stands between the default
  // half width and the fitted edge (the fit reaching over a grass verge to the City sidewalk), that side
  // is pulled in to 2.5 ft short of the trunk, never narrower than the default, so the tree stands on the
  // verge (the lawn shows there) instead of on drawn asphalt. Samples within 15 ft along of the trunk.
  if (trees)
    for (let i = 0; i < pts.length; i++) {
      const [nx, ny] = norms[i], tx = ny, ty = -nx, [px, py] = pts[i];
      for (const [x, y] of trees(px, py, Math.max(L[i], R[i]) + 160)) {
        const dx = x - px, dy = y - py;
        if (Math.abs(dx * tx + dy * ty) > 150) continue;
        const off = dx * nx + dy * ny, side = off > 0 ? L : R, d = Math.abs(off);
        if (d > h && d < side[i] + 10) side[i] = Math.max(h, Math.min(side[i], d - 25));
      }
    }
  const quads = [];
  const at = (i, side) => {
    const [nx, ny] = norms[i], d = side > 0 ? L[i] : -R[i];
    return [Math.round(pts[i][0] + nx * d), Math.round(pts[i][1] + ny * d)];
  };
  for (let i = 1; i < pts.length; i++) {
    const a = at(i - 1, 1), b = at(i - 1, -1), c = at(i, -1), d = at(i, 1);
    quads.push([[...a, ...b, ...c, ...d]]);
  }
  if (w > 1.5) {
    const first = 0, last = pts.length - 1;
    quads.push(octagon(pts[first][0], pts[first][1], Math.max(L[first], R[first])));
    quads.push(octagon(pts[last][0], pts[last][1], Math.max(L[last], R[last])));
    // Bends sharper than about 25 degrees get a joint so the outside corner stays closed.
    for (let i = 1; i < last; i++) if (pts[i][3]) quads.push(octagon(pts[i][0], pts[i][1], Math.min(L[i], R[i])));
  }
  return quads;
}

const BRICK = /^(bricks|paving_stones|sett|cobblestone|unhewn_cobblestone)$/;
const ASPHALT = /^asphalt$/;
const LOOSE = /^(dirt|ground|unpaved|gravel|fine_gravel|crushed_stone|compacted|earth|mud|sand|grass|woodchips|pebblestone)$/;
const PAVED_AREA = /^(paved|asphalt|concrete|paving_stones|bricks|concrete:plates)$/;
const HARD_COURT = /^(basketball|tennis|pickleball|hockey|four_square|volleyball|netball|handball|chess|multi)$/;

/** Kind of a surface tag: 1 concrete, 2 brick, 3 asphalt, 5 loose; `fallback` when untagged or other. */
export function surfaceKind(surface, fallback = 1) {
  if (!surface) return fallback;
  return BRICK.test(surface) ? 2 : ASPHALT.test(surface) ? 3 : LOOSE.test(surface) ? 5 : 1;
}

/** Per walk polygon, the kind recorded by OpenStreetMap sidewalk lines running inside it (else 1). */
export function walkKinds(walks, sidewalkLines, grid = edgeGrid(walks)) {
  const votes = walks.map(() => [0, 0, 0, 0, 0, 0]);
  for (const f of sidewalkLines) {
    const kind = surfaceKind(f.tags && f.tags.surface, 0);
    if (!kind || kind === 1) continue;
    for (const l of lines(f.g))
      for (let k = 2; k < l.length; k += 2) {
        const p = grid.within((l[k - 2] + l[k]) / 2, (l[k - 1] + l[k + 1]) / 2);
        if (p >= 0) votes[p][kind] += Math.hypot(l[k] - l[k - 2], l[k + 1] - l[k - 1]);
      }
  }
  return votes.map(v => {
    let best = 1, n = 0;
    for (const k of [2, 3, 5]) if (v[k] > n) (n = v[k]), (best = k === 5 ? 1 : k);
    return best;
  });
}

/** 1 where a road line runs beside another, about a foot apart, along most of its length. */
export function pairedLines(lineList) {
  const cell = 200, grid = new Map();
  lineList.forEach((l, id) => {
    for (let k = 2; k < l.length; k += 2) {
      const key = cellKey(Math.floor((l[k - 2] + l[k]) / 2 / cell), Math.floor((l[k - 1] + l[k + 1]) / 2 / cell));
      if (!grid.has(key)) grid.set(key, []);
      grid.get(key).push([l[k - 2], l[k - 1], l[k], l[k + 1], id]);
    }
  });
  return lineList.map((l, id) => {
    let total = 0, paired = 0;
    for (let k = 2; k < l.length; k += 2) {
      const ax = l[k - 2], ay = l[k - 1], bx = l[k], by = l[k + 1], len = Math.hypot(bx - ax, by - ay);
      if (len < 1) continue;
      total += len;
      const mx = (ax + bx) / 2, my = (ay + by) / 2, ux = (bx - ax) / len, uy = (by - ay) / len;
      const i = Math.floor(mx / cell), j = Math.floor(my / cell);
      let hit = false;
      for (let a = i - 1; a <= i + 1 && !hit; a++)
        for (let b = j - 1; b <= j + 1 && !hit; b++)
          for (const [cx, cy, dx, dy, other] of grid.get(cellKey(a, b)) || []) {
            if (other === id) continue;
            const sx = dx - cx, sy = dy - cy, sl = Math.hypot(sx, sy);
            if (sl < 1 || Math.abs((sx * ux + sy * uy) / sl) < 0.97) continue;
            const t = Math.max(0, Math.min(1, ((mx - cx) * sx + (my - cy) * sy) / (sl * sl)));
            const d = Math.hypot(cx + t * sx - mx, cy + t * sy - my);
            if (d >= 3 && d <= 16) {
              hit = true;
              break;
            }
          }
      if (hit) paired += len;
    }
    return total > 0 && paired / total > 0.6 ? 1 : 0;
  });
}

/** A square of side `s` tenths centred on (x, y), turned to the unit axis (u, v). */
function square(x, y, s, u = 1, v = 0) {
  const h = s / 2, r = [];
  for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) r.push(Math.round(x + (a * u - b * v) * h), Math.round(y + (a * v + b * u) * h));
  return [r];
}

/** City paint lines as polygons with illustrated widths, their paint (0 white, 1 yellow), and the road pads under them. */
export function paintMarkings(features, streetIndex, cleared = null) {
  const polys = [], paint = [], pads = [];
  const road = [];
  for (const f of features) for (const l of lines(f.g)) if ((f.p && f.p.Type) === "ROAD") road.push(l);
  const pairs = pairedLines(road);
  let r = 0;
  for (const f of features) {
    const type = (f.p && f.p.Type) || "ROAD";
    for (const l of lines(f.g)) {
      // [ground r4] A short City crosswalk bar under an illustrated full-width crossing gives way to it.
      if (cleared && type === "CROSSWALK" && l.length === 4 && cleared((l[0] + l[2]) / 2, (l[1] + l[3]) / 2)) continue;
      const len = l.length === 4 ? Math.hypot(l[2] - l[0], l[3] - l[1]) / 10 : Infinity;
      let w = 0.5, color = 0;
      if (type === "CROSSWALK") w = len <= 16 ? 2 : 1; // [ground r4] bolder: bars 2 ft, rails 1 ft
      else if (type === "PARKING") w = 0.33;
      else {
        color = pairs[r++];
        // A short line across the street at a junction approach: a stop bar.
        if (!color && streetIndex && len >= 8 && len <= 40) {
          const d = streetIndex.across((l[0] + l[2]) / 2, (l[1] + l[3]) / 2, (l[2] - l[0]) / (len * 10), (l[3] - l[1]) / (len * 10));
          if (d) w = 1;
        }
      }
      // Lines are mitred strips (no wedge or needle at a bend); short bars stay plain quads.
      for (const q of l.length > 4 ? strip(l, w) : widen(l, w, false)) {
        polys.push(q);
        paint.push(color);
      }
      // Paint lies on asphalt: a pad of road under every line closes wide junctions the centerline
      // widths miss.
      for (const q of widen(l, type === "CROSSWALK" ? 4 : 10, false)) pads.push(q);
    }
  }
  return {polys, paint, pads};
}

/**
 * Driveway aprons. The City cuts its sidewalk outlines wherever a driveway crosses them, so on the
 * ground each sidewalk would stop in a square slab at every drive. Where two sidewalk pieces face each
 * other across a City driveway (or across a hairline gap under 4 ft), the walk is carried across: the
 * apron is a quad joining the two facing end edges (illustration: the City records the driveway, not
 * the surface of its crossing). `kerbs` is the kerb-side edge of each apron (a dropped kerb), and
 * `skip` names the bridged end edges (polygon * 65536 + edge) so no kerb is drawn across the walk.
 */
export function aprons(walks, driveGrid, streets) {
  const ends = [], cell = 500, grid = new Map();
  walks.forEach((poly, p) => {
    const r = poly[0], n = r.length / 2;
    if (n < 3) return;
    const [u, v] = longSide(r);
    let cx = 0, cy = 0;
    for (let k = 0; k < r.length; k += 2) (cx += r[k]), (cy += r[k + 1]);
    cx /= n;
    cy /= n;
    for (let k = 0; k < n; k++) {
      const ax = r[2 * k], ay = r[2 * k + 1], bx = r[(2 * k + 2) % r.length], by = r[(2 * k + 3) % r.length];
      const len = Math.hypot(bx - ax, by - ay);
      if (len < 25 || len > 220 || Math.abs(((bx - ax) * u + (by - ay) * v) / len) > 0.8) continue;
      const mx = (ax + bx) / 2, my = (ay + by) / 2, s = Math.sign((mx - cx) * u + (my - cy) * v) || 1;
      const e = {p, k, ax, ay, bx, by, mx, my, ox: u * s, oy: v * s, len};
      ends.push(e);
      const key = cellKey(Math.floor(mx / cell), Math.floor(my / cell));
      if (!grid.has(key)) grid.set(key, []);
      grid.get(key).push(e);
    }
  });
  const polys = [], kerbs = [], skip = new Set(), used = new Set(), slopes = [];
  for (const e of ends) {
    if (used.has(e)) continue;
    let best = null, bd = Infinity;
    const i = Math.floor(e.mx / cell), j = Math.floor(e.my / cell);
    for (let a = i - 1; a <= i + 1; a++)
      for (let b = j - 1; b <= j + 1; b++)
        for (const f of grid.get(cellKey(a, b)) || []) {
          if (f.p === e.p || used.has(f)) continue;
          const dx = f.mx - e.mx, dy = f.my - e.my, d = Math.hypot(dx, dy);
          if (d < 2 || d > 450 || d >= bd) continue;
          if ((dx * e.ox + dy * e.oy) / d < 0.85 || e.ox * f.ox + e.oy * f.oy > -0.85) continue;
          if (Math.abs(dx * e.oy - dy * e.ox) > Math.max(30, 0.75 * Math.min(e.len, f.len))) continue;
          best = f;
          bd = d;
        }
    if (!best) continue;
    const mx = (e.mx + best.mx) / 2, my = (e.my + best.my) / 2;
    // A driveway must lie across the gap (at its middle, or 3 ft to either side across the walk).
    const lx = -e.oy * 30, ly = e.ox * 30;
    if (bd >= 40 && (!driveGrid || [[0, 0], [lx, ly], [-lx, -ly]].every(([a, b]) => driveGrid.within(mx + a, my + b) < 0))) continue;
    used.add(e);
    used.add(best);
    skip.add(e.p * 65536 + e.k);
    skip.add(best.p * 65536 + best.k);
    // Pair the end points that lie on the same side of the walk so the quad does not twist.
    const side = (x, y) => (x - mx) * -e.oy + (y - my) * e.ox;
    const straight = side(best.bx, best.by) - side(best.ax, best.ay) > 0 === side(e.ax, e.ay) - side(e.bx, e.by) > 0;
    const [qax, qay, qbx, qby] = straight ? [best.bx, best.by, best.ax, best.ay] : [best.ax, best.ay, best.bx, best.by];
    const quad = [e.ax, e.ay, e.bx, e.by, qbx, qby, qax, qay].map(Math.round);
    let kerb = null;
    if (streets) {
      const da = streets.edge(e.ax, e.ay), db = streets.edge(e.bx, e.by);
      if (Math.min(da, db) <= 90) kerbs.push((kerb = da < db ? [e.ax, e.ay, qax, qay].map(Math.round) : [e.bx, e.by, qbx, qby].map(Math.round)));
    }
    // [ground r4] The 3 ft of the apron next to a dropped kerb slopes down to it (a driveway flare):
    // the flat part and the sloped strip, with the strip's distance from the kerb per vertex.
    if (kerb) {
      const [ka, kb, kc, kd] = kerb, kl = Math.hypot(kc - ka, kd - kb);
      if (kl >= 30) {
        let nx = -(kd - kb) / kl, ny = (kc - ka) / kl;
        const cx = (quad[0] + quad[2] + quad[4] + quad[6]) / 4, cy = (quad[1] + quad[3] + quad[5] + quad[7]) / 4;
        if ((cx - ka) * nx + (cy - kb) * ny < 0) (nx = -nx), (ny = -ny);
        const ox = nx * 30, oy = ny * 30;
        // keepLeft of the line a->b keeps the side its left normal (-dy, dx) points to: (nx, ny) here.
        const toN = (-(kd - kb)) * nx + (kc - ka) * ny > 0;
        const flat = clipHalf(quad, ka + ox, kb + oy, kc + ox, kd + oy, toN);
        const strip = clipHalf(quad, ka + ox, kb + oy, kc + ox, kd + oy, !toN);
        if (flat.length >= 6 && strip.length >= 6) {
          polys.push([flat.map(Math.round)]);
          slopes.push(Object.assign([strip.map(Math.round)], {d: strip.filter((_, k) => k % 2 === 0).map((x, k) => Math.max(0, Math.min(30, (x - ka) * nx + (strip[2 * k + 1] - kb) * ny)))}));
          continue;
        }
      }
    }
    polys.push([quad]);
  }
  return {polys, kerbs, skip, slopes};
}

const MARKED = /^(marked|zebra|traffic_signals)/;

/**
 * [ground r4] Crossing paint from OpenStreetMap crossing ways tagged crossing=marked, zebra or
 * traffic_signals, or carrying crossing:markings (not "no"): a full-width crosswalk 10 ft wide across
 * the carriageway, drawn boldly so it reads from a block away. crossing:markings=ladder gives two 1 ft
 * rails with 2 ft bars between them, =lines the two rails alone, anything else continental bars 2 ft
 * wide every 4 ft. The pattern and sizes are illustration; the crossing is the record. Where the City
 * maps crosswalk paint inside the same footprint its thin lines give way to this one (`clears`).
 * No paint lies on a traffic island (`islands`, a polygonIndex in feet). Returns {polys, pads, rects, clears}; `rects` are the painted footprints for stop bars.
 */
export const crossingPaint = (...all) => finish(crossingSteps(...all));
export function* crossingSteps(crossings, cityCrosswalks, streets, ways = [], islands = null) {
  const polys = [], pads = [], rects = [];
  const none = {polys, pads, rects, clears: () => false};
  if (!streets) return none;
  const painted = t => {
    const marks = t["crossing:markings"] || "";
    return !(marks === "no" || marks === "surface" || /unmarked|^no$/.test(t.crossing || "") || (!MARKED.test(t.crossing || "") && !marks));
  };
  // [ground r4] A crossing mapped only as a node on the street: the way across is square to the street
  // there, kerb to kerb (the direction and length are derived, not mapped).
  const segs = new Map(), sc = 300;
  let n2 = 0;
  for (const f of ways) {
    if (++n2 % 200 === 0) yield;
    for (const l of lines(f.g))
      for (let k = 2; k < l.length; k += 2) {
        const key = cellKey(Math.floor((l[k - 2] + l[k]) / 2 / sc), Math.floor((l[k - 1] + l[k + 1]) / 2 / sc));
        if (!segs.has(key)) segs.set(key, []);
        segs.get(key).push([l[k - 2], l[k - 1], l[k], l[k + 1]]);
      }
  }
  const items = crossings.filter(f => f.kind === "line").map(f => ({f, ls: lines(f.g)}));
  for (const f of crossings) {
    if (f.kind !== "point" || !painted(f.tags || {})) continue;
    yield;
    const [x, y] = f.g;
    // Skip a node already served by a mapped crossing way (within 40 ft of the way).
    if (items.some(({ls}) => ls.some(l => {
      for (let k = 2; k < l.length; k += 2) {
        const dx = l[k] - l[k - 2], dy = l[k + 1] - l[k - 1], l2 = dx * dx + dy * dy || 1;
        const t = Math.max(0, Math.min(1, ((x - l[k - 2]) * dx + (y - l[k - 1]) * dy) / l2));
        if (Math.hypot(l[k - 2] + t * dx - x, l[k - 1] + t * dy - y) < 400) return true;
      }
      return false;
    }))) continue;
    let best = null, bd = 30;
    const i = Math.floor(x / sc), j = Math.floor(y / sc);
    for (let a = i - 1; a <= i + 1; a++)
      for (let b = j - 1; b <= j + 1; b++)
        for (const [ax, ay, bx, by] of segs.get(cellKey(a, b)) || []) {
          const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
          if (l2 < 100) continue;
          const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2));
          const d = Math.hypot(ax + t * dx - x, ay + t * dy - y);
          if (d < bd) (bd = d), (best = [dx / Math.sqrt(l2), dy / Math.sqrt(l2)]);
        }
    if (!best) continue;
    const nx = -best[1], ny = best[0];
    let a = 0, b = 0;
    while (a < 300 && streets.edge(x + nx * a, y + ny * a) < 0) a += 10;
    while (b < 300 && streets.edge(x - nx * b, y - ny * b) < 0) b += 10;
    if (a >= 300 || b >= 300) continue; // open junction paving, not a street with kerbs either side
    items.push({f, ls: [[Math.round(x - nx * (b + 30)), Math.round(y - ny * (b + 30)), Math.round(x + nx * (a + 30)), Math.round(y + ny * (a + 30))]]});
  }
  for (const {f, ls} of items) {
    const t = f.tags || {}, marks = t["crossing:markings"] || "";
    if (!painted(t)) continue;
    yield;
    for (const l of ls) {
      // The run of the way on or just beyond the carriageway (paint under a walk is hidden by it).
      const pts = [];
      for (let k = 2; k < l.length; k += 2) {
        const len = Math.hypot(l[k] - l[k - 2], l[k + 1] - l[k - 1]), n = Math.max(1, Math.ceil(len / 10));
        for (let s = 0; s <= n; s++) {
          const x = l[k - 2] + ((l[k] - l[k - 2]) * s) / n, y = l[k - 1] + ((l[k + 1] - l[k - 1]) * s) / n;
          if (streets.edge(x, y) < 40) pts.push([x, y]);
        }
      }
      if (pts.length < 2) continue;
      const [x0, y0] = pts[0], [x1, y1] = pts[pts.length - 1], len = Math.hypot(x1 - x0, y1 - y0) - 20;
      if (len < 60) continue;
      const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
      const ux = (x1 - x0) / (len + 20), uy = (y1 - y0) / (len + 20), vx = -uy, vy = ux;
      const rect = (cx, cy, a, b) => [[cx - ux * a - vx * b, cy - uy * a - vy * b, cx + ux * a - vx * b, cy + uy * a - vy * b,
        cx + ux * a + vx * b, cy + uy * a + vy * b, cx - ux * a + vx * b, cy - uy * a + vy * b].map(Math.round)];
      const ladder = /ladder/.test(marks), rails = ladder || marks === "lines";
      const grass = (d, s) => !!islands && islands.hit((mx + ux * d + vx * s) / 10, (my + uy * d + vy * s) / 10);
      if (rails) for (const s of [-45, 45]) {
        for (let d = -len / 2, from = null; d < len / 2; d += 10) {
          const to = Math.min(len / 2, d + 10), off = grass((d + to) / 2, s), end = off ? d : to;
          if (!off) from ??= d;
          if (from === null || !off && to < len / 2) continue;
          polys.push(rect(mx + ux * (from + end) / 2 + vx * s, my + uy * (from + end) / 2 + vy * s, (end - from) / 2, 5));
          from = null;
        }
      }
      if (marks !== "lines") {
        const n = Math.max(1, Math.round((len - 20) / 40));
        for (let s = 0; s <= n; s++) {
          const d = -len / 2 + 10 + ((len - 20) * s) / n;
          if (islands && [-10, 0, 10].some(a => [-45, -20, 0, 20, 45].some(b => grass(d + a, b)))) continue;
          polys.push(rect(mx + ux * d, my + uy * d, 10, rails ? 40 : 50));
        }
      }
      // The asphalt under the paint. By an island the City's own outline of the road is there already, and this would lie across the grass.
      if (!islands || !Array.from({length: Math.ceil(len / 20) + 1}, (_, k) => k * 20 - len / 2).some(d => grass(d, 0))) pads.push(rect(mx, my, len / 2 + 10, 70));
      rects.push({x: mx, y: my, ux, uy, half: len / 2 + 20, wide: 65});
    }
  }
  const clears = (x, y) => rects.some(r => {
    const dx = x - r.x, dy = y - r.y;
    return Math.abs(dx * r.ux + dy * r.uy) < r.half && Math.abs(-dx * r.uy + dy * r.ux) < r.wide;
  });
  return {polys, pads, rects, clears};
}

/**
 * [ground r4] Stop bars, only where OpenStreetMap maps a traffic signal: at each painted crossing
 * within 150 ft of a mapped signal, a bar 4 ft before the crossing on the side away from the junction
 * it guards (the nearest junction along the street, within 150 ft), across the lanes heading into
 * that junction; a oneway street gets a bar only if its traffic heads that way. A crossing with no
 * junction near (a mid-block signal) gets a bar on each approach. Bars 1.5 ft wide (illustration).
 * Returns flat polygons.
 */
export function stopBars(controls, streets, rects = [], index = null) {
  const out = [];
  if (!controls.length || !rects.length) return out;
  const cell = 300, grid = new Map(), nodes = new Map();
  for (const f of streets) {
    if (f.kind !== "line") continue;
    const half = roadWidth(f.tags || {}) / 2;
    if (!(half > 0)) continue;
    for (const l of lines(f.g))
      for (let k = 0; k < l.length; k += 2) {
        const key = l[k] + "," + l[k + 1];
        let e = nodes.get(key);
        if (!e) nodes.set(key, (e = {ways: new Set(), mid: false}));
        e.ways.add(f);
        if (k > 0 && k < l.length - 2) e.mid = true;
        if (k < 2) continue;
        const g = cellKey(Math.floor((l[k - 2] + l[k]) / 2 / cell), Math.floor((l[k - 1] + l[k + 1]) / 2 / cell));
        if (!grid.has(g)) grid.set(g, []);
        grid.get(g).push({f, l, k, half});
      }
  }
  const junction = (x, y) => {
    const e = nodes.get(x + "," + y);
    return !!e && (e.ways.size > 2 || (e.ways.size === 2 && e.mid));
  };
  // Distance along l from the point at parameter q on segment (k-2, k) to the first junction going
  // forward (dir 1) or back (dir -1), or Infinity within 150 ft.
  const toJunction = (l, k, q, dir) => {
    let x = l[k - 2] + (l[k] - l[k - 2]) * q, y = l[k - 1] + (l[k + 1] - l[k - 1]) * q, run = 0;
    for (let m = dir > 0 ? k : k - 2; m >= 0 && m < l.length; m += 2 * dir) {
      run += Math.hypot(l[m] - x, l[m + 1] - y);
      if (run > 1500) return Infinity;
      if (junction(l[m], l[m + 1])) return run;
      (x = l[m]), (y = l[m + 1]);
    }
    return Infinity;
  };
  for (const r of rects) {
    if (!controls.some(([x, y]) => Math.hypot(x - r.x, y - r.y) < 1500)) continue;
    // The street the crossing crosses: the nearest centreline segment, roughly square to it.
    let best = null, bd = 80;
    const i = Math.floor(r.x / cell), j = Math.floor(r.y / cell);
    for (let a = i - 1; a <= i + 1; a++)
      for (let b = j - 1; b <= j + 1; b++)
        for (const h of grid.get(cellKey(a, b)) || []) {
          const {l, k} = h, sx = l[k] - l[k - 2], sy = l[k + 1] - l[k - 1], sl = Math.hypot(sx, sy);
          if (sl < 1 || Math.abs((sx * r.ux + sy * r.uy) / sl) > 0.26) continue;
          const q = Math.max(0, Math.min(1, ((r.x - l[k - 2]) * sx + (r.y - l[k - 1]) * sy) / (sl * sl)));
          const d = Math.hypot(l[k - 2] + sx * q - r.x, l[k - 1] + sy * q - r.y);
          if (d < bd) (bd = d), (best = {...h, q, tx: sx / sl, ty: sy / sl, px: l[k - 2] + sx * q, py: l[k - 1] + sy * q});
        }
    if (!best) continue;
    const {f, l, k, q, tx, ty, px, py, half} = best, t = f.tags || {};
    const ow = /^(yes|1|true)$/.test(t.oneway || "") ? 1 : t.oneway === "-1" ? -1 : 0;
    const fwd = toJunction(l, k, q, 1), back = toJunction(l, k, q, -1);
    // Sides to put a bar on: -1 behind the crossing (traffic heading forward), 1 ahead of it.
    const sides = fwd === Infinity && back === Infinity ? [-1, 1] : [fwd <= back ? -1 : 1];
    for (const side of sides) {
      const hx = -side * tx, hy = -side * ty; // heading of the traffic the bar stops
      if (ow && ow !== -side) continue;
      const off = 50 + 40 + 7.5, cx = px + side * tx * off, cy = py + side * ty * off;
      // The bar runs parallel to the crossing, toward the right-hand side of the arriving traffic.
      let rx = r.ux, ry = r.uy;
      if (rx * hy - ry * hx < 0) (rx = -rx), (ry = -ry);
      const nx = -ry, ny = rx, h10 = half * 10;
      let [from, to] = ow ? [-h10 + 10, h10 - 10] : [6, h10 - 10];
      // Kept on the carriageway: each end pulled in until it lies inside the street.
      if (index) {
        while (to > from && index.edge(cx + rx * to, cy + ry * to) > -5) to -= 10;
        if (ow) while (from < to && index.edge(cx + rx * from, cy + ry * from) > -5) from += 10;
      }
      if (to - from < 40) continue;
      const a = 7.5;
      out.push([[cx + rx * from - nx * a, cy + ry * from - ny * a, cx + rx * to - nx * a, cy + ry * to - ny * a,
        cx + rx * to + nx * a, cy + ry * to + ny * a, cx + rx * from + nx * a, cy + ry * from + ny * a].map(Math.round)]);
    }
  }
  return out;
}

/**
 * Kerb ramps: where a crossing (City crosswalk rails longer than 16 ft, or an OpenStreetMap crossing
 * way) ends within 8 ft of a kerb, a 5 ft by 2 ft detectable warning panel lies on the walk at the kerb
 * (illustration: neither record maps the ramp). Panels closer than 6 ft merge. Returns flat polygons.
 */
export function rampPanels(curbs, crossingEnds, streets, walkGrid = null) {
  const cell = 300, grid = new Map();
  curbs.forEach(l => {
    for (let k = 2; k < l.length; k += 2) {
      const key = cellKey(Math.floor((l[k - 2] + l[k]) / 2 / cell), Math.floor((l[k - 1] + l[k + 1]) / 2 / cell));
      if (!grid.has(key)) grid.set(key, []);
      grid.get(key).push([l[k - 2], l[k - 1], l[k], l[k + 1]]);
    }
  });
  const spots = [];
  for (const [x, y] of crossingEnds) {
    let best = null, bd = 80;
    const i = Math.floor(x / cell), j = Math.floor(y / cell);
    for (let a = i - 1; a <= i + 1; a++)
      for (let b = j - 1; b <= j + 1; b++)
        for (const [ax, ay, bx, by] of grid.get(cellKey(a, b)) || []) {
          const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
          if (l2 < 100) continue;
          const t = Math.max(0.05, Math.min(0.95, ((x - ax) * dx + (y - ay) * dy) / l2));
          const px = ax + t * dx, py = ay + t * dy, d = Math.hypot(px - x, py - y);
          if (d < bd) (bd = d), (best = [px, py, dx / Math.sqrt(l2), dy / Math.sqrt(l2)]);
        }
    if (!best) continue;
    const old = spots.find(s => Math.hypot(s[0] - best[0], s[1] - best[1]) < 60);
    if (old) {
      old[0] = (old[0] + best[0]) / 2;
      old[1] = (old[1] + best[1]) / 2;
    } else spots.push(best);
  }
  const out = [];
  for (const [px, py, ux, uy] of spots) {
    let nx = -uy, ny = ux; // toward the walk: the side a City sidewalk lies on, else away from the street
    if (walkGrid) {
      // The whole panel must lie on one side's walk; otherwise (an island, a corner, no walk) no ramp.
      const on = d => [-20, 0, 20].every(t => walkGrid.within(px + ux * t + nx * 12 * d, py + uy * t + ny * 12 * d) >= 0);
      const a = on(1), b = on(-1);
      if (a === b) continue;
      if (b) (nx = -nx), (ny = -ny);
    } else if (streets && streets.edge(px + nx * 20, py + ny * 20) < streets.edge(px - nx * 20, py - ny * 20)) (nx = -nx), (ny = -ny);
    const a = [px - ux * 25 + nx * 3, py - uy * 25 + ny * 3], b = [px + ux * 25 + nx * 3, py + uy * 25 + ny * 3];
    out.push([[a[0], a[1], b[0], b[1], b[0] + nx * 20, b[1] + ny * 20, a[0] + nx * 20, a[1] + ny * 20].map(Math.round)]);
  }
  return out;
}

/**
 * A brick band 2.5 ft wide just inside the kerb of every sidewalk at least `minWidth` ft wide (a
 * commercial-width walk; the band is illustration). `owners` names the walk polygon of each kerb line.
 */
export function kerbBands(walks, kerbs, owners, minWidth = 9) {
  const width = new Map(), out = [];
  const wide = p => {
    if (!width.has(p)) {
      const r = walks[p][0];
      let area = 0, per = 0;
      for (let k = 0; k < r.length; k += 2) {
        const j = (k + 2) % r.length;
        area += r[k] * r[j + 1] - r[j] * r[k + 1];
        per += Math.hypot(r[j] - r[k], r[j + 1] - r[k + 1]);
      }
      width.set(p, per > 0 ? Math.abs(area) / 2 / per : 0);
    }
    return width.get(p) * 2 >= minWidth * 10; // area / perimeter is about half the width of a long strip
  };
  kerbs.forEach((l, i) => {
    const p = owners[i];
    if (!wide(p)) return;
    const ring = walks[p][0];
    for (let k = 2; k < l.length; k += 2) {
      const ax = l[k - 2], ay = l[k - 1], bx = l[k], by = l[k + 1], len = Math.hypot(bx - ax, by - ay);
      if (len < 10) continue;
      let nx = -(by - ay) / len, ny = (bx - ax) / len;
      if (!inside((ax + bx) / 2 + nx * 15, (ay + by) / 2 + ny * 15, ring)) (nx = -nx), (ny = -ny);
      const a = 3.5, b = 28.5;
      out.push([[ax + nx * a, ay + ny * a, bx + nx * a, by + ny * a, bx + nx * b, by + ny * b, ax + nx * b, ay + ny * b].map(Math.round)]);
    }
  });
  return out;
}

/**
 * The street section in Cambridge's shapes. `layers` maps "osm:streets", "city:sidewalks" and so on to
 * feature arrays; City keys are simply absent when the City set is off. `trees` are City tree records
 * ({x, y, dbh, kind} in feet) or []. `trunks` are the tree crowns whose trunks a parking stall would hit ([x, y] in feet, bundle.mjs).
 */
export function streetSection(layers, trees = [], trunks = [], city = (layers["city:sidewalks"] || []).length > 0, islands = null) {
  const once = make => { let v; return () => (v ??= make()); };
  const get = k => layers[k] || [];
  const shapes = f => f.kind !== "line" && f.kind !== "point";
  const areas = (keys, keep = () => true) => keys.flatMap(k => get(k).filter(f => shapes(f) && keep(f)).flatMap(f => polygonsOf(lines(f.g))));
  const streets = get("osm:streets").filter(DRIVEN);
  const index = once(() => segmentIndex(streets.flatMap(f => lines(f.g).map(line => ({line, half: roadWidth(f.tags) * 5})))));
  // Outside the city (c, set by build/county.py) no outline of a sidewalk exists, so a mapped line is drawn 5 ft wide.
  const walkLines = get("osm:sidewalks").filter(f => f.kind === "line" && (!city || f.c));
  const walks = once(() => [...(city ? areas(["city:sidewalks"]) : []), ...walkLines.flatMap(f => lines(f.g).flatMap(l => widen(offStreet(l, index().edge), 5)))]);
  // The finish (kerb fitting, surface kinds, tree pits, paint pairs) costs a few hundred milliseconds,
  // so each piece is worked out the first time a block asks for it.
  let grid;
  const walkGrid = () => (city ? (grid ??= edgeGrid(walks())) : null);
  // A street on a bridge (`deck`, set by data.mjs) is drawn by decks.mjs, over the ground.
  const roadLines = once(() => streets.filter(f => !f.deck).flatMap(f => lines(f.g).map(line => ({line, w: roadWidth(f.tags)}))));
  // [integration r4] City trees (tenths of a foot) by 30 ft cell, for the fitted carriageway to stand clear of.
  let treeCells;
  const treesNear = (x, y, r) => {
    if (!treeCells) {
      treeCells = new Map();
      for (const t of trees) {
        if (t.kind !== "tree") continue;
        const tx = Math.round(t.x * 10), ty = Math.round(t.y * 10), k = cellKey(Math.floor(tx / 300), Math.floor(ty / 300));
        if (!treeCells.has(k)) treeCells.set(k, []);
        treeCells.get(k).push([tx, ty]);
      }
    }
    const out = [];
    for (let i = Math.floor((x - r) / 300); i <= Math.floor((x + r) / 300); i++)
      for (let j = Math.floor((y - r) / 300); j <= Math.floor((y + r) / 300); j++) for (const p of treeCells.get(cellKey(i, j)) || []) out.push(p);
    return out;
  };
  // Fitting every street to its kerbs takes most of a second, so it is done for a block at a time.
  const fitted = new Map();
  const fitRoads = (x, y, r) => {
    const list = [];
    for (const rl of roadLines()) {
      if (!rl.box) rl.box = bounds(rl.line);
      const [l, s, e, n] = rl.box, a = x * 10, c = y * 10, d = r * 10;
      if (l > a + d || e < a - d || s > c + d || n < c - d) continue;
      if (!fitted.has(rl)) fitted.set(rl, fitRoad(rl.line, rl.w, walkGrid(), treesNear));
      for (const q of fitted.get(rl)) if (!out.surface?.covers(q)) list.push(q);
    }
    return out.surface ? [...out.surface.pieces(x, y, r), ...list] : list;
  };
  const illustration = {roads: ILLUSTRATION.roads, markings: ILLUSTRATION.markings, footpaths: ILLUSTRATION.footpaths,
    finish: ILLUSTRATION.finish, centreLines: ILLUSTRATION.centreLines, crossings: ILLUSTRATION.crossings, lanes: ILLUSTRATION.lanes,
    stopBars: ILLUSTRATION.stopBars};
  if (city) illustration.curbs = ILLUSTRATION.curbs;
  else illustration.walks = ILLUSTRATION.walksFromLines;
  const sidewalkLines = get("osm:sidewalks").filter(f => f.kind === "line");
  // The Downtown Mall: City sidewalk outline inside the City's own Mall outline, drawn as brick.
  const mall = once(() => (city ? get("city:sidewalks").filter(shapes).flatMap(f => polygonsOf(lines(f.g)).map(() => f.p.Type === "MALL")) : []));
  const kindsOfWalks = () => city ? walkKinds(walks(), sidewalkLines, walkGrid()).map((k, i) => (mall()[i] ? 2 : k))
    : sidewalkLines.flatMap(f => lines(f.g).flatMap(l => widen(offStreet(l, index().edge), 5).map(() => surfaceKind(f.tags.surface === "asphalt" || BRICK.test(f.tags.surface || "") ? f.tags.surface : null))));
  const footpaths = once(() => {
    const polys = [], kinds = [];
    for (const f of get("osm:paths")) {
      if (f.kind !== "line" || f.tags.highway === "steps" || f.deck) continue;
      const kind = surfaceKind(f.tags.surface, 3);
      for (const l of lines(f.g)) for (const q of widen(offStreet(l, index().edge), 5)) polys.push(q), kinds.push(kind);
    }
    return {polys, kinds};
  });
  const paved = f => (f.tags && f.tags.leisure === "plaza") || PAVED_AREA.test((f.tags && f.tags.surface) || "");
  // Hard courts: a pitch for a court sport is drawn as asphalt even when OpenStreetMap gives no
  // surface (the Tufts Park basketball court), unless its surface says grass, turf, sand or earth.
  const court = f => !!f.tags && f.tags.leisure === "pitch" && HARD_COURT.test(f.tags.sport || "")
    && !/grass|turf|sand|dirt|earth|clay/.test(f.tags.surface || "");
  let paint;
  const crossings = get("osm:crossings").filter(f => f.kind === "line");
  const cityCrosswalks = get("city:asphalt-paint").filter(f => f.p && f.p.Type === "CROSSWALK");
  const painted = () => {
    if (paint) return paint;
    // [ground r4] Bold crossings first: City crosswalk lines inside one give way to it.
    const osm = crossingPaint(get("osm:crossings"), cityCrosswalks, index(), streets, islands), own = paintMarkings(get("city:asphalt-paint"), index(), osm.clears);
    const controls = get("osm:signals").filter(f => f.kind === "point").map(f => [f.g[0], f.g[1]]);
    const bars = stopBars(controls, streets, osm.rects, index());
    const lane = out.lanes; // [ground r3]
    const extra = [...osm.polys, ...bars];
    return (paint = {polys: [...own.polys, ...extra, ...lane.polys], paint: [...own.paint, ...extra.map(() => 0), ...lane.paint],
      pads: [...own.pads, ...osm.pads, ...bars], lanes: lane.polys.length, stopBars: bars.length, crossings: osm.rects});
  };
  // Driveway aprons carry the walk across City driveways; their end edges get no kerb.
  let apr;
  let driveGrid;
  const drivesGrid = () => (driveGrid ??= edgeGrid([...out.drives, ...out.gravel]));
  const apronsOf = () => (apr ??= city ? aprons(walks(), drivesGrid(), index()) : {polys: [], kerbs: [], skip: null, slopes: []});
  const ramps = () => {
    const ends = [];
    for (const f of cityCrosswalks)
      for (const l of lines(f.g)) if (l.length === 4 && Math.hypot(l[2] - l[0], l[3] - l[1]) > 160) ends.push([l[0], l[1]], [l[2], l[3]]);
    for (const f of crossings) if ((f.tags || {}).crossing !== "no") for (const l of lines(f.g)) ends.push([l[0], l[1]], [l[l.length - 2], l[l.length - 1]]);
    return rampPanels(out.curbs, ends, index(), walkGrid());
  };
  // Tree pits: a City tree standing in a City sidewalk, squared to the walk's long side.
  const pits = () => {
    const wells = [], g = walkGrid();
    if (g)
      for (const t of trees) {
        if (t.kind !== "tree") continue;
        const x = Math.round(t.x * 10), y = Math.round(t.y * 10), p = g.within(x, y);
        if (p < 0) continue;
        const [u, v] = longSide(walks()[p][0]);
        wells.push(square(x, y, 40, u, v));
      }
    return wells;
  };
  const lazy = (o, key, make) => {
    let v;
    Object.defineProperty(o, key, {enumerable: true, get: () => (v ??= make()), set: given => (v = given)});
  };
  const out = {fitRoads, islands: [], lights: [], illustration};
  // Each list is made when it is first asked for. The one for the whole city (data.mjs) is asked for few of them.
  const lists = {
    roads: () => roadLines().flatMap(r => widen(r.line, r.w)),
    walks,
    drives: () => areas(["city:driveways"], f => !(f.p && f.p.Type === "UNPAVED")),
    gravel: () => areas(["city:driveways"], f => !!(f.p && f.p.Type === "UNPAVED")),
    parking: () => [...areas(["city:parking", "osm:parking", "osm:aeroway"]), ...get("osm:aeroway").filter(f => f.kind === "line").flatMap(f => lines(f.g).flatMap(l => widen(l, AIR_FT[f.tags.aeroway]))),
      ...get("osm:streets").filter(isAisle).flatMap(f => lines(f.g).flatMap(l => widen(l, AISLE_FT)))],
    walkways: () => areas(["city:walkways"]),
    footpaths: () => footpaths().polys,
    pathKinds: () => footpaths().kinds,
    plazas: () => areas(["osm:parks"], f => paved(f) && !court(f)),
    courts: () => areas(["osm:parks"], court),
    sand: () => areas(["osm:sand"]),
    lawns: () => [...areas(["osm:parks"], f => !paved(f) && !court(f)), ...areas(["city:parks-rec", "city:open-space", "city:cemeteries", "city:recreation"])],
    paths: () => streetGraph(get("osm:streets")),
    water: () => areas(["osm:water", "city:ponds", "city:mystic-river"]),
    pools: () => areas(["osm:pools"]),
    trees: () => trees.filter(t => t.kind === "tree").map(t => [Math.round(t.x * 10), Math.round(t.y * 10), t.dbh || 0]),
  };
  for (const [key, make] of Object.entries(lists)) lazy(out, key, make);
  out.surface = null; // the City's outline of the streets in the loaded tiles (roads.mjs), set by ground.mjs
  out.walkGrid = walkGrid;
  // For the storm drains (drains.mjs), in feet.
  out.onWalk = (x, y) => city && walkGrid().within(x * 10, y * 10) >= 0;
  out.nearestStreet = (x, y) => {
    const n = index().nearest(x * 10, y * 10);
    return n && {...n, edge: n.edge / 10};
  };
  lazy(out, "walkKinds", kindsOfWalks);
  lazy(out, "plazaKinds", () => get("osm:parks").filter(f => shapes(f) && paved(f) && !court(f)).flatMap(f => polygonsOf(lines(f.g)).map(() => surfaceKind(f.tags.surface))));
  // Trees stand in the paving of the Mall itself, so crowns over it are kept there.
  const mallGrid = once(() => edgeGrid(walks().filter((w, i) => mall()[i])));
  out.onMall = (x, y) => mallGrid().within(x * 10, y * 10) >= 0;
  lazy(out, "lotGrid", () => edgeGrid(out.parking));
  lazy(out, "lots", () => createLots(get("osm:streets"), {inLot: (x, y) => out.lotGrid.within(x * 10, y * 10) >= 0, onWalk: out.onWalk, trunks: [...trunks, ...trees.map(t => [t.x, t.y])]}));
  lazy(out, "markings", () => painted().polys);
  lazy(out, "markingPaint", () => painted().paint);
  lazy(out, "paintPads", () => painted().pads);
  lazy(out, "lanes", () => lanePaint(get("osm:streets").filter(f => !f.deck), get("city:asphalt-paint"), get("osm:crossings"), islands));
  lazy(out, "stopBars", () => painted().stopBars); // [ground r4] count of illustrated stop bars
  // [integration r4] The painted full-width crossings ({x, y, ux, uy, half, wide} in tenths of a foot, `ux, uy`
  // along the crossing), so street furniture can keep its posts out of them.
  lazy(out, "crossings", () => painted().crossings);
  /** The same for the whole city, in steps (life.mjs). */
  out.crossingSteps = function* () {
    return (yield* crossingSteps(get("osm:crossings"), cityCrosswalks, index(), streets)).rects;
  };
  lazy(out, "laneMarks", () => painted().lanes); // the last laneMarks markings are OpenStreetMap lane paint
  lazy(out, "wells", pits);
  let kerbOwners = [];
  lazy(out, "curbs", () => (city ? kerbLines(walks(), index(), 9, apronsOf().skip, (kerbOwners = [])) : []));
  lazy(out, "bands", () => (city ? kerbBands(walks(), out.curbs, kerbOwners) : []));
  lazy(out, "aprons", () => apronsOf().polys);
  lazy(out, "apronKerbs", () => apronsOf().kerbs);
  lazy(out, "apronSlopes", () => apronsOf().slopes); // [ground r4] [ring] with .d (ft x10 from the kerb per vertex): flare strips beside dropped kerbs
  lazy(out, "ramps", ramps);
  lazy(out, "driveGrid", () => (city ? drivesGrid() : null));
  return out;
}

function bounds(l) {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (let k = 0; k < l.length; k += 2) {
    a = Math.min(a, l[k]); c = Math.max(c, l[k]);
    b = Math.min(b, l[k + 1]); d = Math.max(d, l[k + 1]);
  }
  return [a, b, c, d];
}

/** Unit direction of the longest edge of a flat ring. */
function longSide(r) {
  let best = 0, u = 1, v = 0;
  for (let k = 0; k < r.length; k += 2) {
    const dx = r[(k + 2) % r.length] - r[k], dy = r[(k + 3) % r.length] - r[k + 1], l = Math.hypot(dx, dy);
    if (l > best) (best = l), (u = dx / l), (v = dy / l);
  }
  return [u, v];
}

// ---- ground round 3: ground that keeps off the carriageway ----

/** Signed area of a flat ring (tenths squared); positive counter-clockwise. */
export function ringArea(r) {
  let a = 0;
  for (let k = 0; k < r.length; k += 2) {
    const j = (k + 2) % r.length;
    a += r[k] * r[j + 1] - r[j] * r[k + 1];
  }
  return a / 2;
}

/** The part of ring `r` on the left of the directed line a->b (Sutherland-Hodgman, one edge). */
function clipHalf(r, ax, ay, bx, by, keepLeft) {
  const out = [], ex = bx - ax, ey = by - ay, n = r.length;
  const side = (x, y) => (keepLeft ? 1 : -1) * (ex * (y - ay) - ey * (x - ax));
  for (let k = 0; k < n; k += 2) {
    const px = r[k], py = r[k + 1], qx = r[(k + 2) % n], qy = r[(k + 3) % n];
    const sp = side(px, py), sq = side(qx, qy);
    if (sp >= 0) out.push(px, py);
    if ((sp >= 0) !== (sq >= 0)) {
      const t = sp / (sp - sq);
      out.push(px + (qx - px) * t, py + (qy - py) * t);
    }
  }
  return out;
}

/** True when a ring is convex (either orientation). */
export function convex(r) {
  let sign = 0;
  for (let k = 0; k < r.length; k += 2) {
    const n = r.length, ax = r[k], ay = r[k + 1], bx = r[(k + 2) % n], by = r[(k + 3) % n], cx = r[(k + 4) % n], cy = r[(k + 5) % n];
    const z = (bx - ax) * (cy - by) - (by - ay) * (cx - bx);
    if (Math.abs(z) < 1e-6) continue;
    if (sign && Math.sign(z) !== sign) return false;
    sign = Math.sign(z);
  }
  return true;
}

/**
 * Ring `r` minus convex ring `c`: the pieces of r outside c (each a flat ring). Piece k lies outside
 * edge k of c and inside every earlier edge, so the pieces do not overlap. Returns null when c does
 * not cut r (the overlap is under one square foot).
 */
export function cutConvex(r, c) {
  const ccw = ringArea(c) > 0, n = c.length;
  let inside = r;
  for (let k = 0; k < n && inside.length >= 6; k += 2) inside = clipHalf(inside, c[k], c[k + 1], c[(k + 2) % n], c[(k + 3) % n], ccw);
  if (inside.length < 6 || Math.abs(ringArea(inside)) < 100) return null;
  const pieces = [];
  let rest = r;
  for (let k = 0; k < n && rest.length >= 6; k += 2) {
    const ax = c[k], ay = c[k + 1], bx = c[(k + 2) % n], by = c[(k + 3) % n];
    const out = clipHalf(rest, ax, ay, bx, by, !ccw);
    if (out.length >= 6 && Math.abs(ringArea(out)) >= 25) pieces.push(out.map(Math.round));
    rest = clipHalf(rest, ax, ay, bx, by, ccw);
  }
  return pieces;
}

/**
 * Polygons trimmed off the carriageway: each polygon of `polys` with the convex pieces of `cutters`
 * (fitted road quads and joins) taken out. Parcel and park outlines are drawn a few inches above the
 * road, so where a mapped outline overruns the road it would sit on the travel lane as a patch of
 * lawn. Returns [{poly, from}] where `from` is the index of the source polygon. Cutters that are not
 * convex are ignored; polygons with holes pass through untouched unless offRoadSteps is given `split`.
 */
export function offRoad(polys, cutters, cell = 500) {
  const steps = offRoadSteps(polys, cutters, cell);
  let r = steps.next();
  while (!r.done) r = steps.next();
  return r.value;
}

/** The convex cutters of offRoad in a grid of `cell` tenths; yields every 2,000 cutters. */
export function* cutterIndex(cutters, cell = 500) {
  const grid = new Map(), boxes = [];
  for (let i = 0; i < cutters.length; i++) {
    if (i % 2000 === 1999) yield;
    const r = cutters[i][0];
    if (!r || r.length < 6 || !convex(r)) continue;
    const b = bounds(r);
    boxes[i] = b;
    for (let gi = Math.floor(b[0] / cell); gi <= Math.floor(b[2] / cell); gi++)
      for (let gj = Math.floor(b[1] / cell); gj <= Math.floor(b[3] / cell); gj++) {
        const key = cellKey(gi, gj);
        let list = grid.get(key);
        if (!list) grid.set(key, (list = []));
        list.push(i);
      }
  }
  return {grid, boxes, cutters, cell};
}

/**
 * offRoad a few polygons at a time: yields between them, returns the pieces. `cutters` is a list
 * of polygons or an index from cutterIndex (shared by several calls); `split` optionally breaks a
 * concave ring into convex rings (triangles) before it is cut.
 */
export function* offRoadSteps(polys, cutters, cell = 500, cap = 400, split = null) {
  const index = Array.isArray(cutters) ? yield* cutterIndex(cutters, cell) : cutters;
  const {grid, boxes} = index;
  cell = index.cell;
  cutters = index.cutters;
  const out = [];
  let work = 0;
  for (let from = 0; from < polys.length; from++) {
    const poly = polys[from];
    // An outline with holes is cut as its triangles when `split` can triangulate it; else it is kept whole.
    if (poly.length !== 1 && !split) {
      out.push({poly, from});
      continue;
    }
    const b = bounds(poly[0]), seen = new Set();
    for (let gi = Math.floor(b[0] / cell); gi <= Math.floor(b[2] / cell); gi++)
      for (let gj = Math.floor(b[1] / cell); gj <= Math.floor(b[3] / cell); gj++)
        for (const i of grid.get(cellKey(gi, gj)) || []) {
          const c = boxes[i];
          if (c[0] < b[2] && c[2] > b[0] && c[1] < b[3] && c[3] > b[1]) seen.add(i);
        }
    // Clipping a concave outline leaves zero-width bridges that are slow to triangulate; given
    // `split` (ring -> convex rings), a concave outline a cutter reaches is cut as its triangles.
    if (poly.length !== 1 && !seen.size) {
      out.push({poly, from});
      continue;
    }
    let pieces = split && seen.size && (poly.length !== 1 || !convex(poly[0]))
      ? split(poly[0], poly.slice(1)).map(r => [r, bounds(r)]) : [[poly[0], b]];
    for (const i of seen) {
      const c = cutters[i][0], cb = boxes[i], next = [];
      for (const piece of pieces) {
        const pb = piece[1];
        const cut = pb[0] < cb[2] && pb[2] > cb[0] && pb[1] < cb[3] && pb[3] > cb[1] ? cutConvex(piece[0], c) : null;
        if (cut) for (const q of cut) next.push([q, bounds(q)]);
        else next.push(piece);
      }
      pieces = next;
      work += pieces.length;
      if (pieces.length > cap) break; // a runaway outline: keep what is cut so far
      if (work > 1500) {
        work = 0;
        yield;
      }
    }
    for (const [p] of pieces) out.push({poly: [p], from});
    if (work > 1500) {
      work = 0;
      yield;
    }
  }
  return out;
}

// ---- ground round 3: lane paint from OpenStreetMap lane tags ----

/**
 * A line widened to w feet as one mitred strip: a quad a segment, sharing the mitred corner points,
 * so a bend has no wedge gap or needle. The mitre is clamped at sharp bends.
 */
export function strip(line, w) {
  const n = line.length / 2, h = w * 5, out = [];
  if (n < 2) return out;
  const unit = k => {
    const dx = line[2 * k + 2] - line[2 * k], dy = line[2 * k + 3] - line[2 * k + 1], l = Math.hypot(dx, dy) || 1;
    return [dx / l, dy / l];
  };
  const side = [];
  for (let i = 0; i < n; i++) {
    const a = unit(Math.max(0, i - 1)), b = unit(Math.min(n - 2, i));
    let nx = -(a[1] + b[1]), ny = a[0] + b[0];
    const l = Math.hypot(nx, ny);
    if (l < 1e-6) (nx = -b[1]), (ny = b[0]);
    else (nx /= l), (ny /= l);
    const k = h / Math.max(0.5, nx * -b[1] + ny * b[0]);
    side.push([line[2 * i] + nx * k, line[2 * i + 1] + ny * k, line[2 * i] - nx * k, line[2 * i + 1] - ny * k]);
  }
  for (let i = 1; i < n; i++) {
    const p = side[i - 1], q = side[i];
    if (Math.hypot(line[2 * i] - line[2 * i - 2], line[2 * i + 1] - line[2 * i - 1]) < 1) continue;
    out.push([[p[0], p[1], p[2], p[3], q[2], q[3], q[0], q[1]].map(Math.round)]);
  }
  return out;
}

/** A sampled line with its collinear points dropped (a bend of under about half a degree). */
function straighten(l) {
  const out = [l[0], l[1]];
  for (let k = 2; k < l.length - 2; k += 2) {
    const ax = l[k] - out[out.length - 2], ay = l[k + 1] - out[out.length - 1], bx = l[k + 2] - l[k], by = l[k + 3] - l[k + 1];
    if (Math.abs(ax * by - ay * bx) > 0.009 * Math.hypot(ax, ay) * Math.hypot(bx, by)) out.push(l[k], l[k + 1]);
  }
  out.push(l[l.length - 2], l[l.length - 1]);
  return out;
}

const LANE_CLASSES = /^(motorway|trunk|primary|secondary|tertiary)$/;

const BIKE = /^lane$/; // [ground r4]

/**
 * Lane paint drawn from OpenStreetMap tags where the City maps no road paint (illustration: "lane
 * paint drawn from OpenStreetMap lane tags, not surveyed"). Only classified streets (tertiary and
 * up): a double yellow centre line on a two-way street with two lanes or more, and dashed white lane
 * lines between lanes running the same way (a oneway street with `lanes` >= 2, or the halves of a
 * two-way street with four lanes or more). No paint where no tag supports it: residential and
 * service streets, untagged lanes. The paint stops short of junctions (the cross street's half width
 * plus 10 ft, where a stop bar would sit) and of crossings, and is left out wherever City road paint
 * or a crosswalk lies within 12 ft, and on a traffic island. Returns {polys, paint} (paint 1 yellow, 0 white).
 */
export function lanePaint(streets, cityPaint, crossings, islands = null) {
  const polys = [], paint = [];
  const ways = streets.filter(f => f.kind === "line" && LANE_CLASSES.test((f.tags || {}).highway || ""));
  if (!ways.length) return {polys, paint};
  // Junction nodes: a vertex where three ways meet, or where one way meets the middle of another
  // (two ways joined end to end are one street running on).
  const nodes = new Map();
  for (const f of streets) {
    if (f.kind !== "line") continue;
    const half = roadWidth(f.tags || {}) / 2;
    if (!(half > 0) || /^(proposed|construction|raceway)$/.test((f.tags || {}).highway || "")) continue;
    for (const l of lines(f.g))
      for (let k = 0; k < l.length; k += 2) {
        const key = l[k] + "," + l[k + 1], end = k === 0 || k === l.length - 2;
        let e = nodes.get(key);
        if (!e) nodes.set(key, (e = {ways: new Set(), mid: false, half: 0, x: l[k], y: l[k + 1]}));
        e.ways.add(f);
        if (!end) e.mid = true;
        e.half = Math.max(e.half, half);
      }
  }
  const junctions = [...nodes.values()].filter(e => e.ways.size > 2 || (e.ways.size === 2 && e.mid));
  // Points to keep clear: City road and crosswalk paint (every 5 ft), OSM crossing ways, junctions.
  const cell = 200, clear = new Map();
  const add = (x, y, r) => {
    const key = cellKey(Math.floor(x / cell), Math.floor(y / cell));
    let list = clear.get(key);
    if (!list) clear.set(key, (list = []));
    list.push([x, y, r]);
  };
  const dense = (l, r) => {
    for (let k = 2; k < l.length; k += 2) {
      const len = Math.hypot(l[k] - l[k - 2], l[k + 1] - l[k - 1]), n = Math.max(1, Math.ceil(len / 50));
      for (let s = 0; s <= n; s++) add(l[k - 2] + ((l[k] - l[k - 2]) * s) / n, l[k - 1] + ((l[k + 1] - l[k - 1]) * s) / n, r);
    }
  };
  // City road paint keeps a whole carriageway clear (radius set per street below, -1 here).
  for (const f of cityPaint) if (f.p && /^(ROAD|CROSSWALK)$/.test(f.p.Type)) for (const l of lines(f.g)) dense(l, f.p.Type === "ROAD" ? -1 : 120);
  for (const f of crossings) if (f.kind === "line") for (const l of lines(f.g)) dense(l, 80);
  for (const j of junctions) add(j.x, j.y, (j.half + 10) * 10);
  const blocked = (x, y, road) => {
    const i0 = Math.floor(x / cell), j0 = Math.floor(y / cell);
    for (let i = i0 - 2; i <= i0 + 2; i++)
      for (let j = j0 - 2; j <= j0 + 2; j++)
        for (const [px, py, r] of clear.get(cellKey(i, j)) || []) if (Math.hypot(px - x, py - y) < (r < 0 ? road : r)) return true;
    return false;
  };
  for (const f of ways) {
    const t = f.tags, lanes = parseInt(t.lanes, 10), oneway = /^(yes|1|-1|true)$/.test(t.oneway || "") || /^motorway$/.test(t.highway) && t.oneway !== "no";
    const w = roadWidth(t), offsets = [];
    if (!(lanes >= 1));
    else if (oneway) for (let k = 1; k < lanes; k++) offsets.push([-w / 2 + (k * w) / lanes, 0, true]);
    else if (lanes >= 2) {
      offsets.push([-0.42, 1, false], [0.42, 1, false]);
      const per = Math.floor(lanes / 2);
      for (let k = 1; k < per; k++) offsets.push([(k * w) / lanes, 0, true], [(-k * w) / lanes, 0, true]);
    }
    // [ground r4] A bike lane line 5 ft in from the edge, only on a side OpenStreetMap tags as
    // cycleway=lane (cycleway, cycleway:both, :left or :right). Offsets are to the left of the way.
    const bike = BIKE.test(t["cycleway:both"] || "") || BIKE.test(t.cycleway || "");
    const right = bike || BIKE.test(t["cycleway:right"] || ""), left = (bike && !oneway) || BIKE.test(t["cycleway:left"] || "");
    if (w / 2 - 5 >= 5) {
      if (right) offsets.push([-(w / 2 - 5), 0, false]);
      if (left) offsets.push([w / 2 - 5, 0, false]);
    }
    if (!offsets.length) continue;
    for (const l of lines(f.g)) {
      // Samples every 5 ft along the way, each with its normal and distance along.
      const pts = [];
      let along = 0;
      for (let k = 2; k < l.length; k += 2) {
        const dx = l[k] - l[k - 2], dy = l[k + 1] - l[k - 1], len = Math.hypot(dx, dy);
        if (len < 1) continue;
        const n = Math.max(1, Math.ceil(len / 50));
        for (let s = pts.length ? 1 : 0; s <= n; s++)
          pts.push({x: l[k - 2] + (dx * s) / n, y: l[k - 1] + (dy * s) / n, nx: -dy / len, ny: dx / len, d: along + (len * s) / n});
        along += len;
      }
      const road = Math.min(380, Math.max(120, w * 5 - 10));
      const on = pts.map(p => !blocked(p.x, p.y, road) && !islands?.hit(p.x / 10, p.y / 10, 1));
      for (const [off, color, dashed] of offsets) {
        let run = [];
        const flush = () => {
          if (run.length >= 4) for (const q of strip(straighten(run), 0.33)) polys.push(q), paint.push(color);
          run = [];
        };
        for (let i = 0; i < pts.length; i++) {
          const p = pts[i], dash = !dashed || (p.d / 10) % 40 < 10;
          if (on[i] && dash && !islands?.hit((p.x + p.nx * off * 10) / 10, (p.y + p.ny * off * 10) / 10, 0.5)) run.push(Math.round(p.x + p.nx * off * 10), Math.round(p.y + p.ny * off * 10));
          else flush();
        }
        flush();
      }
    }
  }
  return {polys, paint};
}
