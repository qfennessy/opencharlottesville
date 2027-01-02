// Pure helpers for the Medford Walk: terrain, tiles, the address bar and point lookups.
// No DOM and no three.js, so Node tests can load them directly.

import {finish} from "./slices.mjs";
import {project, unproject} from "./vehicles.mjs";

export const TILE_FT = 1000;
export const EYE_FT = 5.5;
export const SLAB_FT = 1.5;
const STEEP = 2.02; // ft. Posts are on twentieths of a foot, so no square is ever exactly at it
const PARTS = 5; // a square with finer ground at a sidewalk has this many small squares each way

/**
 * The ground as the site sends it (bundle.mjs): each value is how much its step from the west differs from the same
 * step in the row before, an eighth less to download. flatRows() gives the steps of data/layers/terrain.json back.
 */
export function steepRows(json) {
  return {...json, differences: 2, values: json.values.map((row, r) => (r ? row.map((v, c) => v - json.values[r - 1][c]) : row))};
}
export function flatRows(json) {
  let last = null;
  return {...json, differences: 1, values: json.values.map(row => (last = last ? row.map((v, c) => v + last[c]) : row))};
}

/**
 * A terrain sampler over data/layers/terrain.json. Heights in feet NAVD88. `fine` (terrain-fine.json, build/fine_ground.py)
 * adds the posts halfway between, inside the city and along streets. Elsewhere those lie on the coarse surface, so there is one grid and no seam.
 * `walks` (terrain-walks.json, build/level_walks.py) gives some of its squares a post every 5 ft, so that a sidewalk below a bank lies level.
 */
export const terrain = (...all) => terrainOf(groundPosts(...all));

/** The heights of all posts, from the files: {v, rows, cols, west, north, step, min, max, walks, at(col, row)}. terrainOf() puts the finer ground in. */
export function groundPosts(json, fine = null, walks = null, lower = []) {
  let g = json.grid, rows = json.values.length, cols = json.values[0].length, v = new Float32Array(rows * cols);
  if (json.differences === 2) json = flatRows(json);
  // With "differences" each value after the first of a row is the step from the one before it (build/county.py).
  json.values.forEach((row, r) => {
    let sum = 0;
    row.forEach((x, c) => (v[r * cols + c] = (sum = json.differences ? sum + x : x) / 10));
  });
  if (fine) {
    const z = v, wide = cols, R = rows * 2 - 1, C = cols * 2 - 1;
    v = new Float32Array(R * C);
    for (let r = 0; r < R; r++)
      for (let c = 0; c < C; c++) {
        // The middle of a cell is on the edge that splits it, from its south-west to its north-east post.
        const a = r >> 1, b = c >> 1, odd = c & 1;
        v[r * C + c] = r & 1 ? (z[(a + 1) * wide + b] + z[a * wide + b + odd]) / 2 : (z[a * wide + b] + z[a * wide + b + odd]) / 2;
      }
    fine.values.forEach((row, k) => {
      const r = fine.row + k, skip = r & 1 ? 1 : 2, first = fine.col + skip - 1;
      row.forEach((off, n) => (v[r * C + first + n * skip] += off / 10));
    });
    // Along the streets of the county, a few posts in a row: [row, column, the same steps ...].
    for (const [r, c, ...row] of fine.more || []) row.forEach((off, n) => (v[r * C + c + n * (r & 1 ? 1 : 2)] += off / 10));
    [rows, cols, g] = [R, C, {...g, step: fine.step}];
  }
  // Where something measured finer than the grid lies lower than it (scanned.mjs), those posts give way.
  for (const [x, y, z] of lower) {
    const c = (x - g.west) / g.step, r = (g.north - y) / g.step;
    if (Number.isInteger(c) && Number.isInteger(r)) v[r * cols + c] = Math.min(v[r * cols + c], z);
  }
  return {v, rows, cols, west: g.west, north: g.north, step: g.step, min: json.min_ft, max: json.max_ft,
    walks: walks && walkRows(walks, cols), at: (c, r) => v[Math.min(rows - 1, Math.max(0, r)) * cols + Math.min(cols - 1, Math.max(0, c))]};
}

/** The squares of terrain-walks.json: {squares: row * cols + column of each, in order, off: the 25 posts of each, in tenths of a foot over the grid}. */
function walkRows({squares: runs}, cols) {
  const each = PARTS * PARTS, n = runs.reduce((sum, r) => sum + (r.length - 2) / each, 0), squares = new Int32Array(n), off = new Int16Array(n * each);
  let k = 0;
  for (const [r, c, ...row] of runs) {
    off.set(row, k * each);
    for (let m = 0; m < row.length / each; m++) squares[k++] = r * cols + c + m;
  }
  return {squares, off};
}

/**
 * The ground to walk on, from its posts. `part` is a piece of the grid, {v, wide, high, col, row}, for while the rest is on its way
 * (first.mjs): outside it the nearest post of the piece counts. fill({v, walks}) then gives all of them, and changes v.
 */
export function terrainOf({v, rows, cols, west, north, step, min, max, walks}, part = {v: v.slice(), wide: cols, high: rows, col: 0, row: 0, walks}) {
  const g = {west, north, step};
  let {v: z, wide, high, col, row} = part;
  const at = (c, r) => z[Math.min(high - 1, Math.max(0, r - row)) * wide + Math.min(wide - 1, Math.max(0, c - col))];
  const fill = all => {
    [z, wide, high, col, row] = [all.v, cols, rows, 0, 0];
    refine(all.walks);
  };
  // The squares with finer posts: {z: its 6 by 6 posts from the north-west, falls}. `which` gives the number of a square in that list, from 1 on, at
  // row * cols + column. It is a plain array because this is asked for every point of every street, wall and tree.
  let finer = [], which = null;
  const fineAt = (c, r) => (which !== null && c >= 0 && c < cols && r >= 0 && r < rows && which[r * cols + c] ? finer[which[r * cols + c] - 1] : undefined);
  function refine(walks) {
    [finer, which] = [[], null];
    if (!walks) return;
    const {squares, off} = walks, n = PARTS + 1, place = new Map();
    squares.forEach((s, k) => place.set(s, k));
    squares.forEach((s, k) => {
      const r = Math.floor(s / cols), c = s % cols, nw = at(c, r), ne = at(c + 1, r), sw = at(c, r + 1), se = at(c + 1, r + 1), down = falls(c, r), up = new Float32Array(n * n);
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const u = i / PARTS, w = j / PARTS; // east and south
        const flat = down ? (u >= w ? nw + u * (ne - nw) + w * (se - ne) : nw + w * (sw - nw) + u * (se - sw)) : u + w <= 1 ? nw + u * (ne - nw) + w * (sw - nw) : se + (1 - u) * (sw - se) + (1 - w) * (ne - se);
        // The posts on the east and south edge are those of the next square.
        const home = i < PARTS && j < PARTS ? k : place.get(s + (i === PARTS ? 1 : 0) + (j === PARTS ? cols : 0));
        up[j * n + i] = flat + (home === undefined ? 0 : off[home * PARTS * PARTS + (j % PARTS) * PARTS + i % PARTS] / 10);
      }
      finer.push({s, z: up, falls: down});
    });
    which = new Uint16Array(rows * cols);
    finer.forEach((f, k) => (which[f.s] = k + 1));
    // The posts of the grid move with the finer ground, once every square is made from them as they were.
    squares.forEach((s, k) => {
      const c = s % cols - col, r = Math.floor(s / cols) - row;
      if (c >= 0 && c < wide && r >= 0 && r < high) z[r * wide + c] += off[k * PARTS * PARTS] / 10;
    });
  }
  /** Ground height at a point in local feet, bilinear between grid posts, clamped at the edge. */
  function height(x, y) {
    const fc = (x - g.west) / g.step, fr = (g.north - y) / g.step;
    const c = Math.floor(fc), r = Math.floor(fr), tc = fc - c, tr = fr - r;
    if (fineAt(c, r)) return surface(x, y);
    const a = at(c, r), b = at(c + 1, r), d = at(c, r + 1), e = at(c + 1, r + 1);
    return a * (1 - tc) * (1 - tr) + b * tc * (1 - tr) + d * (1 - tc) * tr + e * tc * tr;
  }
  /**
   * Is the square south-east of post (c, r) split from its north-west to its south-east post? Most are split the other way.
   * On the side of a cut that would run up and down the bank, and the edge of a road there would roll like waves.
   * build/walk_ground.py does the same.
   */
  const falls = (c, r) => fineAt(c, r)?.falls ?? Math.abs(at(c, r + 1) - at(c + 1, r)) - Math.abs(at(c, r) - at(c + 1, r + 1)) > STEEP;
  /** Into how many small squares each way is the square south-east of post (c, r) cut? Each of them is split as falls() says. */
  const parts = (c, r) => (fineAt(c, r) ? PARTS : 1);
  /** The posts of the grid, each as far down as the finer ground beside it dips below the grid: no ground is lower than these (farGround). */
  function lowest() {
    if (!which) return at;
    const low = z.slice(), n = PARTS + 1; // all posts again, for a moment: farGround asks for each of them many times
    for (const f of finer) {
      const s = f.s;
      const c = s % cols, r = Math.floor(s / cols), nw = at(c, r), ne = at(c + 1, r), sw = at(c, r + 1), se = at(c + 1, r + 1);
      let dip = 0;
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const u = i / PARTS, w = j / PARTS;
        dip = Math.max(dip, (f.falls ? (u >= w ? nw + u * (ne - nw) + w * (se - ne) : nw + w * (sw - nw) + u * (se - sw)) : u + w <= 1 ? nw + u * (ne - nw) + w * (sw - nw) : se + (1 - u) * (sw - se) + (1 - w) * (ne - se)) - f.z[j * n + i]);
      }
      if (dip) for (const [a, b] of [[c, r], [c + 1, r], [c, r + 1], [c + 1, r + 1]]) {
        const k = (Math.min(high - 1, Math.max(0, b - row))) * wide + Math.min(wide - 1, Math.max(0, a - col));
        low[k] = Math.min(low[k], at(a, b) - dip);
      }
    }
    return (c, r) => low[Math.min(high - 1, Math.max(0, r - row)) * wide + Math.min(wide - 1, Math.max(0, c - col))];
  }
  /**
   * Height of the drawn ground mesh at a point: each square is two triangles, split as falls() says, as groundMesh
   * builds it. Overlays and the walker use this, so they sit exactly on the drawn surface.
   */
  function surface(x, y) {
    const fc = (x - g.west) / g.step, fs = (y - g.north) / g.step;
    const c = Math.floor(fc), s = Math.floor(fs);
    const u = fc - c, w = fs - s;
    const r = -s; // the post row of the cell's south edge, counted south from the north edge
    const f = fineAt(c, r - 1);
    if (f) {
      const n = PARTS + 1, i = Math.min(PARTS - 1, Math.floor(u * PARTS)), j = Math.min(PARTS - 1, Math.floor(w * PARTS)), k = (PARTS - j) * n + i;
      return split(f.z[k], f.z[k + 1], f.z[k - n], f.z[k - n + 1], u * PARTS - i, w * PARTS - j, f.falls);
    }
    return split(at(c, r), at(c + 1, r), at(c, r - 1), at(c + 1, r - 1), u, w, falls(c, r - 1));
  }
  surface.parts = (x, y) => parts(Math.floor((x - g.west) / g.step), Math.floor((g.north - y) / g.step)); // as parts(), for the square at a point
  /** The height in a square, from its posts SW, SE, NW and NE, at the shares u east and w north. */
  function split(za, zb, zc, zd, u, w, down) {
    if (down) return u + w <= 1 ? za + u * (zb - za) + w * (zc - za) : zd + (1 - u) * (zc - zd) + (1 - w) * (zb - zd);
    return u >= w ? za + u * (zb - za) + w * (zd - zb) : za + w * (zc - za) + u * (zd - zc);
  }
  const bounds = {west: g.west, north: g.north, east: g.west + (cols - 1) * g.step, south: g.north - (rows - 1) * g.step};
  refine(part.walks);
  return {height, surface, falls, parts, fill, post: at, lowest, step, west, north, bounds, min, max};
}

/**
 * The ground far away, a post every `step` ft (100, or 200 on a phone): {cols, rows, z, falls}, as distance.mjs draws it. Near the walker the
 * full ground is drawn over it, so it may stand nowhere above that, or a hill between two posts would cover a road in a cut. Each square
 * is split the way that keeps it lower, and then its posts give way, by as little as they can, until it is `under` ft below the full ground.
 */
export const farGround = (...all) => finish(farGroundSteps(...all));
export function* farGroundSteps(t, step, under = 0.5) {
  const post = t.lowest(), m = step / t.step, cols = Math.floor((t.bounds.east - t.west) / step) + 1, rows = Math.floor((t.north - t.bounds.south) / step) + 1;
  const z = new Float32Array(cols * rows), falls = new Uint8Array(cols * rows);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) z[r * cols + c] = post(c * m, r * m) - under;
  // The spots of a square to look at: each post of the full ground in it, and the middle of each small square that the line across the
  // large one runs through, because that may be split the other way. With each, the shares of the large square's posts (NW, NE, SW, SE).
  const spots = [];
  for (let j = 0; j <= 2 * m; j++) for (let i = 0; i <= 2 * m; i++) {
    if ((i | j) & 1 && !(i & 1 && j & 1 && (i === j || i + j === 2 * m))) continue;
    const u = i / 2 / m, w = 1 - j / 2 / m; // east and north of the south-west post
    spots.push([i >> 1, j >> 1, i & 1, u >= w ? [0, w, 1 - u, u - w] : [w - u, u, 1 - w, 0], u + w <= 1 ? [w, 0, 1 - u - w, u] : [1 - u, u + w - 1, 0, 1 - w]]);
  }
  const n = spots.length, rise = Float64Array.from(spots.flatMap(s => s[3])), fall = Float64Array.from(spots.flatMap(s => s[4])), here = new Float64Array(n);
  const look = (r, c) => {
    for (let k = 0; k < n; k++) {
      const a = c * m + spots[k][0], b = r * m + spots[k][1];
      here[k] = (spots[k][2] ? Math.min(post(a, b) + post(a + 1, b + 1), post(a + 1, b) + post(a, b + 1)) / 2 : post(a, b)) - under;
    }
  };
  const most = (part, a) => {
    let ft = 0;
    for (let k = 0, q = 0; k < n; k++, q += 4) ft = Math.max(ft, z[a] * part[q] + z[a + 1] * part[q + 1] + z[a + cols] * part[q + 2] + z[a + cols + 1] * part[q + 3] - here[k]);
    return ft;
  };
  const steep = [];
  for (let r = 0; r < rows - 1; r++) for (let c = 0; c < cols - 1; c++) {
    if (!c) yield;
    const a = r * cols + c;
    look(r, c);
    const up = most(rise, a), down = up && most(fall, a);
    if (down < up) falls[a] = 1;
    if (up && down) steep.push(a);
  }
  // The posts are shared with the squares beside, and only ever go down, so a square that is low enough stays so.
  let n2 = 0;
  for (const a of steep) {
    if (++n2 % 50 === 0) yield;
    look(Math.floor(a / cols), a % cols);
    const part = falls[a] ? fall : rise;
    for (let turn = 0; turn < 3; turn++) for (let k = 0, q = 0; k < n; k++, q += 4) {
      const [nw, ne, sw, se] = [part[q], part[q + 1], part[q + 2], part[q + 3]], ft = z[a] * nw + z[a + 1] * ne + z[a + cols] * sw + z[a + cols + 1] * se - here[k];
      if (ft <= 0) continue;
      const share = ft / (nw * nw + ne * ne + sw * sw + se * se);
      z[a] -= share * nw; z[a + 1] -= share * ne; z[a + cols] -= share * sw; z[a + cols + 1] -= share * se;
    }
  }
  return {cols, rows, z, falls};
}

/** The height of the far ground at a point of the walk. */
export function farLevel(t, {cols, rows, z, falls}, step, x, y) {
  const fc = (x - t.west) / step, fr = (t.north - y) / step, c = Math.max(0, Math.min(cols - 2, Math.floor(fc))), r = Math.max(0, Math.min(rows - 2, Math.floor(fr)));
  const a = r * cols + c, u = fc - c, w = 1 - fr + r, nw = z[a], ne = z[a + 1], sw = z[a + cols], se = z[a + cols + 1];
  if (falls[a]) return u + w <= 1 ? nw * w + sw * (1 - u - w) + se * u : nw * (1 - u) + ne * (u + w - 1) + se * (1 - w);
  return u >= w ? sw * (1 - u) + se * (u - w) + ne * w : sw * (1 - w) + nw * (w - u) + ne * u;
}

/**
 * A convex shape [[x, y], ...] cut along the edges of the triangles that terrain() is made of: the lines of its posts
 * both ways, and the line across each square. Each piece is flat on the ground.
 */
export function cells(shape, {west, north, step, falls, parts: fine = () => 1}) {
  const cut = (part, at, k) => {
    const below = [], above = [];
    part.forEach((p, i) => {
      const q = part[(i + 1) % part.length], a = at(p) - k, b = at(q) - k;
      if (a <= 1e-9) below.push(p);
      if (a >= -1e-9) above.push(p);
      if ((a < -1e-9 && b > 1e-9) || (a > 1e-9 && b < -1e-9)) {
        const t = a / (a - b), m = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
        below.push(m);
        above.push(m);
      }
    });
    return [below, above];
  };
  const east = ([x]) => (x - west) / step, south = ([, y]) => (north - y) / step;
  /** A shape cut along the lines of posts that stand 1 / m of a square apart. */
  const squares = (shape, m) => {
    let parts = [shape];
    for (const line of [east, south]) {
      const next = [], at = p => line(p) * m;
      for (let part of parts) {
        const d = part.map(at), last = Math.ceil(Math.max(...d) - 1e-6);
        for (let k = Math.floor(Math.min(...d) + 1e-6) + 1; k < last; k++) {
          const [below, above] = cut(part, at, k);
          if (below.length > 2) next.push(below);
          part = above;
        }
        if (part.length > 2) next.push(part);
      }
      parts = next;
    }
    return parts;
  };
  const middle = (part, m) => [east, south].map(at => Math.floor(part.reduce((sum, p) => sum + at(p), 0) / part.length * m));
  return squares(shape, 1).flatMap(part => {
    const [c, r] = middle(part, 1), m = fine(c, r), down = falls(c, r);
    return (m > 1 ? squares(part, m) : [part]).flatMap(small => {
      const [i, j] = m > 1 ? middle(small, m) : [c, r];
      return down ? cut(small, p => (east(p) - south(p)) * m, i - j) : cut(small, p => (east(p) + south(p)) * m, i + j + 1);
    }).filter(p => p.length > 2);
  });
}

export const tileOf = (x, y) => [Math.floor(x / TILE_FT), Math.floor(y / TILE_FT)];
export const tileKey = (i, j) => i + "_" + j;

/** Tiles whose square comes within r feet of (x, y), nearest first. */
export function tilesNear(x, y, r) {
  const out = [];
  const [i0, j0] = tileOf(x - r, y - r), [i1, j1] = tileOf(x + r, y + r);
  for (let i = i0; i <= i1; i++)
    for (let j = j0; j <= j1; j++) {
      const dx = Math.max(i * TILE_FT - x, 0, x - (i + 1) * TILE_FT);
      const dy = Math.max(j * TILE_FT - y, 0, y - (j + 1) * TILE_FT);
      const d = Math.hypot(dx, dy);
      if (d <= r) out.push({i, j, key: tileKey(i, j), d});
    }
  return out.sort((a, b) => a.d - b.d || a.i - b.i || a.j - b.j);
}

const MODES = ["illustrated", "geometry"];

/**
 * A link that any city project can read (docs/city-links.md): #at=latitude,longitude,heading&from=city.
 * Returns {x, y, heading, from} in local feet, or null.
 */
export function readAt(hash) {
  const q = new URLSearchParams(String(hash || "").replace(/^#/, "")), n = "(-?\\d+(?:\\.\\d+)?)";
  const m = new RegExp(`^${n},${n}(?:,${n})?$`).exec(q.get("at") || "");
  if (!m || Math.abs(m[1]) > 90 || Math.abs(m[2]) > 180) return null;
  const [x, y] = project(Number(m[2]), Number(m[1]));
  return {x, y, heading: ((Number(m[3] || 0) % 360) + 360) % 360, from: q.get("from")};
}

/** The same kind of link for a spot in local feet. */
export function writeAt(x, y, heading) {
  const [lon, lat] = unproject(x, y);
  return `#at=${lat.toFixed(5)},${lon.toFixed(5)},${((Math.round(heading) % 360) + 360) % 360}`;
}

/** Is a spot on the ground drawn here? A search for the nearest street from far outside it would never end. */
export const onGround = (b, x, y) => x >= b.west && x <= b.east && y >= b.south && y <= b.north;

/** View state from location.search and location.hash. Hash: #east,north,heading in local feet and degrees. */
/** A spot to face from the nearest street, from the parcel map's and atlas's "Open in the Walk" links:
 * #to=x,y in local feet. Returns {x, y} or null. */
export function readTarget(hash) {
  const m = /^#?to=(-?[\d.]+),(-?[\d.]+)$/.exec(String(hash || ""));
  if (!m) return null;
  const x = Number(m[1]), y = Number(m[2]);
  return Number.isFinite(x) && Number.isFinite(y) ? {x, y} : null;
}

export function readState(search, hash, places, start = {place: "downtown-mall", heading_deg: 0}, bounds = null) {
  const q = new URLSearchParams(String(search || "").replace(/^\?/, ""));
  const mode = MODES.includes(q.get("mode")) ? q.get("mode") : "illustrated";
  const city = q.get("city") !== "0";
  const parts = String(hash || "").replace(/^#/, "").split(",").map(Number);
  const first = places.find(p => p.key === start.place) || places[0];
  const home = {x: first.point[0] / 10, y: first.point[1] / 10, heading: start.heading_deg || 0, place: first.key};
  let view = home;
  const named = places.find(p => "#" + p.key === hash);
  const target = readTarget(hash), spot = readAt(hash);
  if (named) view = {x: named.point[0] / 10, y: named.point[1] / 10, heading: 0, place: named.key};
  else if (spot) view = {x: spot.x, y: spot.y, heading: spot.heading, place: null};
  // Load around the spot; the start moves to the nearest street once the streets are in.
  else if (target) view = {x: target.x, y: target.y, heading: 0, place: null};
  else if (parts.length >= 2 && parts.slice(0, 2).every(Number.isFinite)) {
    view = {x: parts[0], y: parts[1], heading: Number.isFinite(parts[2]) ? ((parts[2] % 360) + 360) % 360 : 0, place: null};
  }
  if (bounds && !onGround(bounds, view.x, view.y)) view = home;
  const year = /^\d{4}$/.test(q.get("year")) ? Number(q.get("year")) : null; // time.mjs
  return {mode, city, year, ages: q.get("ages") === "1", ...view};
}

/** The address for a view: query keeps the mode and the City switch, the hash keeps position and heading. */
export function writeState(s) {
  const q = new URLSearchParams();
  if (s.mode !== "illustrated") q.set("mode", s.mode);
  if (!s.city) q.set("city", "0");
  // --- light.mjs: keep a chosen light look in the link ---
  if (s.light && s.light !== "springAfterRain") q.set("light", s.light);
  if (s.light === "time" && s.date) q.set("date", s.date);
  if (s.light === "time" && s.time != null) q.set("time", String(Math.floor(s.time / 60)).padStart(2, "0") + ":" + String(s.time % 60).padStart(2, "0"));
  // --- end light.mjs ---
  // --- movement.mjs [gauntlet feel r4]: keep the pace and the Rooftops view in the link ---
  if (s.pace && s.pace !== 1) q.set("pace", s.pace);
  if (s.view === "roof") q.set("view", "roof");
  // --- end movement.mjs ---
  if (s.year) q.set("year", s.year);
  if (s.ages) q.set("ages", "1");
  if (s.then) q.set("then", s.then); // the year of an old map (then.mjs)
  if (s.proposal) q.set("proposal", s.proposal); // a street as the City proposed it (proposal.mjs)
  const qs = q.toString().replace(/%3A/g, ":");
  const h = ((Math.round(s.heading) % 360) + 360) % 360;
  return (qs ? "?" + qs : "") + "#" + s.x.toFixed(1) + "," + s.y.toFixed(1) + "," + h;
}

/** Puts a change of what is shown in the page's own address, {name: value or ""}, with the spot, so that a reload or a copied address opens the same. */
export function readdress(change, s) {
  const q = new URLSearchParams(location.search);
  for (const [name, value] of Object.entries(change)) value ? q.set(name, value) : q.delete(name);
  const text = q.toString().replace(/%3A/g, ":");
  history.replaceState(null, "", location.pathname + (text ? "?" + text : "") + "#" + writeState(s).split("#")[1]);
}

/** Even-odd point in rings given as flat [x0, y0, x1, y1, ...] lists. */
export function inRings(x, y, rings) {
  let inside = false;
  for (const r of rings)
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
      const xi = r[i], yi = r[i + 1], xj = r[j], yj = r[j + 1];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
  return inside;
}

/** Parcels of a walk tile that hold a point in tenths of a foot. A parcel cut at tile edges is one entry. */
export function parcelsAt(tile, x10, y10) {
  return tile.p.filter(p => p[3].some(poly => inRings(x10, y10, poly)));
}

/** source_row -> height in feet from data/medford/city/heights.csv. Rows with no height are left out. */
export function parseHeights(text) {
  const lines = text.trim().split(/\r?\n/);
  const head = lines[0].split(",");
  const row = head.indexOf("source_row"), h = head.indexOf("height_ft"), id = head.indexOf("struct_id");
  const out = new Map();
  for (let n = 1; n < lines.length; n++) {
    const f = lines[n].split(",");
    if (f[h] !== "" && Number(f[h]) > 0) out.set(Number(f[row]), {ft: Number(f[h]), struct: f[id]});
  }
  return out;
}

/** The City tree inventory as plain records, without the free-text fields. */
export function treeRecords(json) {
  const F = json.fields, S = json.strings;
  const col = name => F.indexOf(name);
  const [id, e, n, cn, dbh] = ["OBJECTID", "east", "north", "Common_Name", "Diameter_at_Breast_Height"].map(col);
  return json.trees.map(t => {
    const name = t[cn] == null ? "" : S[t[cn]];
    const kind = /^vacant site/i.test(name) ? "vacant" : /^stump/i.test(name) ? "stump" : "tree";
    // Diameter at breast height in inches as the City records it; 0 when not recorded.
    return {id: t[id], x: t[e] / 10, y: t[n] / 10, name, kind, dbh: dbh >= 0 && t[dbh] > 0 ? t[dbh] : 0};
  });
}

/** Bucket features into walk tiles by bounding box. Each feature is {g: rings or lines in tenths, ...}. */
export function bucket(features, into, layer) {
  for (const f of features) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const lines = typeof f.g[0] === "number" ? [f.g] : f.g;
    for (const l of lines)
      for (let k = 0; k < l.length; k += 2) {
        if (l[k] < x0) x0 = l[k];
        if (l[k] > x1) x1 = l[k];
        if (l[k + 1] < y0) y0 = l[k + 1];
        if (l[k + 1] > y1) y1 = l[k + 1];
      }
    const [i0, j0] = tileOf(x0 / 10, y0 / 10), [i1, j1] = tileOf(x1 / 10, y1 / 10);
    for (let i = i0; i <= i1; i++)
      for (let j = j0; j <= j1; j++) {
        const k = tileKey(i, j);
        if (!into.has(k)) into.set(k, []);
        into.get(k).push({layer, f});
      }
  }
  return into;
}

/** Marks each record with its place in its layer, so that nearLayers can keep the order. */
export const numbered = layers => Object.values(layers).forEach(list => list.forEach((f, n) => (f.n = n)));

/** The records of every layer in the tiles round a point in feet (from bucket), up to `side` tiles away: {layer: [record]}. */
export function nearLayers(items, x, y, side = 2) {
  const [i, j] = tileOf(x, y), found = new Map();
  for (let a = i - side; a <= i + side; a++)
    for (let b = j - side; b <= j + side; b++)
      for (const {layer, f} of items.get(tileKey(a, b)) || []) {
        const name = layer.replace(/-line$/, "");
        if (!found.has(name)) found.set(name, new Set());
        found.get(name).add(f);
      }
  return Object.fromEntries([...found].map(([name, set]) => [name, [...set].sort((a, b) => a.n - b.n)]));
}

/** Index of the building a triangle belongs to, from the first triangle of each building. */
export function rangeIndex(starts, tri) {
  let lo = 0, hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= tri) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** Median and 95th percentile of a list of frame times in milliseconds. */
export function frameStats(times) {
  if (!times.length) return {frames: 0, median: null, p95: null};
  const s = [...times].sort((a, b) => a - b);
  const q = p => s[Math.min(s.length - 1, Math.floor(p * s.length))];
  return {frames: s.length, median: +q(0.5).toFixed(2), p95: +q(0.95).toFixed(2)};
}

/**
 * Whether a walker of radius r at (x, y) in feet touches a structure. `structures` are records with
 * `bbox` [x0, y0, x1, y1] in feet and `rings` as polygons of flat rings in tenths of a foot.
 */
export function blocked(x, y, r, structures) {
  const x10 = x * 10, y10 = y * 10, r10 = r * 10;
  for (const s of structures) {
    const b = s.bbox;
    if (x < b[0] - r || x > b[2] + r || y < b[1] - r || y > b[3] + r) continue;
    for (const poly of s.rings) {
      if (inRings(x10, y10, poly)) return s;
      for (const ring of poly)
        for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
          const ax = ring[j], ay = ring[j + 1], dx = ring[i] - ax, dy = ring[i + 1] - ay;
          const t = Math.max(0, Math.min(1, ((x10 - ax) * dx + (y10 - ay) * dy) / (dx * dx + dy * dy || 1)));
          if (Math.hypot(ax + t * dx - x10, ay + t * dy - y10) < r10) return s;
        }
    }
  }
  return null;
}

/** Move from (x, y) by (dx, dy), sliding along a structure instead of entering it. */
export function step(x, y, dx, dy, r, structures) {
  if (blocked(x, y, r, structures)) return [x + dx, y + dy]; // already inside one: let the walker out
  if (!blocked(x + dx, y + dy, r, structures)) return [x + dx, y + dy];
  if (!blocked(x + dx, y, r, structures)) return [x + dx, y];
  if (!blocked(x, y + dy, r, structures)) return [x, y + dy];
  return [x, y];
}

const TRAIL = 9;   // ft: the walked point trails the centreline, rounding kinks and corners
const SIDE = 2.5;  // ft: it keeps within this of the centreline, side to side, so that round a corner it does not cut to the kerb

/**
 * Where the walker stands after the point on the centreline moved on by `moved` feet to `now` ({x, y, dx, dy}): a little behind it.
 * At a square corner that is still 9 ft back along the old street, far to the side of the new one, so the walker comes in to SIDE
 * over some feet of walking and not at once.
 */
export function trailing(from, now, moved) {
  const k = 1 - Math.exp(-moved / TRAIL), x = from[0] + (now.x - from[0]) * k, y = from[1] + (now.y - from[1]) * k;
  const side = (x - now.x) * now.dy - (y - now.y) * now.dx, cut = Math.sign(side) * Math.min(Math.max(0, Math.abs(side) - SIDE), moved * 0.6);
  return [x - now.dy * cut, y + now.dx * cut];
}
