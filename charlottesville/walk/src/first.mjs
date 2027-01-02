// What the walk needs to draw the first street, and no more. The full files hold the whole city, and a phone is busy for seconds
// with them. So bundle.mjs also writes their records by squares of 2,000 ft, in data/walk/first/, and the walk opens with the squares
// round the walker. The full files come once the street is on screen (data.mjs), and then these are not used any more.
//
// Each square is {ground: [the posts of the ground, row by row from the north, each as a step from the last, in twentieths of a foot],
// lists: {"path key": [[the place of each record in the full list, as steps], [the records]]}}. common.json holds the rest of each
// file ("heads") and the files that are small enough to come whole ("whole").
//
// Pure. squaresOf(...) is for bundle.mjs; squaresAt(x, y) and joined(common, squares) are for the walk.
import {TILE_FT, bucket, tileOf} from "./geo.mjs";
import {inSteps} from "./steps.mjs";

export const SQUARE_FT = 2 * TILE_FT, FOLDER = "data/walk/first/";
const SIDE = 2; // tiles on each side of the walker's own: what the street section there is made of (nearLayers)
const UNIT = 20;
const squareKey = (i, j) => Math.floor(i / 2) + "_" + Math.floor(j / 2);
/** Files that come whole with common.json. */
export const WHOLE = ["data/osm/boundary.json", "data/layers/service-shapes.json", "data/layers/bus-routes.json", "data/walk/skywalks.json", "data/walk/steeples.json", "data/walk/trail.json"];
/** The tables beside the map layers: [file, list, how a row is placed]. "row" is a building's number, "at" the two columns with its position. */
const TABLES = [["data/walk/heights.json", "rows", "row"], ["data/walk/heights.json", "ground", "row"], ["data/walk/levels.json", "rows", "row"],
  ["data/walk/roofs.json", "rows", "row"], ["data/walk/roofs.json", "wings", "row"], ["data/walk/rows.json", "rows", "row"],
  ["data/walk/fronts.json", "structures", "row"], ["data/walk/signs.json", "signs", [0, 1]], ["data/city/trees.json", "trees", [1, 2]], ["data/city/storm-drains.json", "rows", [0, 1]]];

/** The first and last square of the map, east and north: [west, south, east, north]. `grid` is the ground's {west, north, step, cols, rows}. */
function edges({west, north, step, cols, rows}) {
  const [i0, j1] = tileOf(west, north), [i1, j0] = tileOf(west + (cols - 1) * step, north - (rows - 1) * step);
  return [i0, j0, i1, j1].map(v => Math.floor(v / 2));
}
const inside = ([w, s, e, n], key) => {
  const [i, j] = key.split("_").map(Number);
  return i >= w && i <= e && j >= s && j <= n;
};

/** The squares that the first view needs round a point in feet. */
export function squaresAt(x, y, grid) {
  const [i, j] = tileOf(x, y), keys = new Set(), map = edges(grid);
  for (let a = i - SIDE; a <= i + SIDE; a++) for (let b = j - SIDE; b <= j + SIDE; b++) if (inside(map, squareKey(a, b))) keys.add(squareKey(a, b));
  return [...keys];
}

/**
 * The squares and common.json. `read(path)` gives a file of data/, `layers` the paths of the map layers, `homeOf` the tile of each
 * building, and `posts` the ground (geo.mjs, groundPosts).
 */
export function squaresOf({read, layers, homeOf, posts}) {
  const squares = new Map(), common = {heads: {}, whole: Object.fromEntries(WHOLE.map(p => [p, read(p)]))};
  const {west, north, step} = posts, per = SQUARE_FT / step, [w, s, e, top] = edges(posts);
  for (let I = w; I <= e; I++) for (let J = s; J <= top; J++) {
    const c = (I * SQUARE_FT - west) / step, r = (north - (J + 1) * SQUARE_FT) / step, ground = [];
    let last = 0;
    for (let b = 0; b < per; b++) for (let a = 0; a < per; a++) {
      const v = Math.round(posts.at(c + a, r + b) * UNIT);
      ground.push(v - last);
      last = v;
    }
    squares.set(I + "_" + J, {ground, walks: [], lists: {}});
  }
  // The finer ground at sidewalks: for each square of the grid its place in this one, then its 25 posts.
  posts.walks?.squares.forEach((at, k) => {
    const x = at % posts.cols + (west - w * SQUARE_FT) / step, y = Math.floor(at / posts.cols) + ((top + 1) * SQUARE_FT - north) / step, I = Math.floor(x / per), J = Math.floor(y / per);
    squares.get((w + I) + "_" + (top - J)).walks.push((y - J * per) * per + x - I * per, ...posts.walks.off.subarray(k * 25, k * 25 + 25));
  });
  const put = (keys, path, list, n, record) => {
    for (const key of keys) {
      const into = squares.get(key)?.lists;
      if (!into) continue;
      const l = (into[path + " " + list] ??= [[], []]);
      l[0].push(n);
      l[1].push(record);
    }
  };
  const head = (path, ...lists) => (common.heads[path] = Object.fromEntries(Object.entries(read(path)).filter(([k]) => !lists.includes(k))));
  const ways = new Map();
  for (const path of layers) if (!WHOLE.includes(path)) {
    const doc = read(path), sent = inSteps(doc).features, where = new Map();
    for (const [key, list] of bucket(doc.features, new Map(), "")) for (const {f} of list) where.set(f, (where.get(f) || new Set()).add(squareKey(...key.split("_").map(Number))));
    doc.features.forEach((f, n) => put(where.get(f) || [], path, "features", n, sent[n]));
    Object.assign(head(path, "features"), {differences: 1});
    if (path.endsWith("osm/streets.json")) for (const [f, keys] of where) ways.set(f.id.replace("way/", ""), keys);
  }
  for (const [path, list, how] of TABLES) {
    const doc = read(path);
    (doc[list] || []).forEach((r, n) => {
      const tile = how === "row" ? homeOf.get(r[0]) : tileOf(r[how[0]] / 10, r[how[1]] / 10);
      if (tile) put([squareKey(...tile)], path, list, n, r);
    });
    head(path, ...TABLES.filter(t => t[0] === path).map(t => t[1]), "parcels");
  }
  // A parcel goes with each of its buildings.
  const fronts = read("data/walk/fronts.json");
  for (const sq of squares.values()) {
    const list = sq.lists["data/walk/fronts.json structures"];
    if (!list) continue;
    const n = [...new Set(list[1].map(s => s[1]))].sort((a, b) => a - b);
    sq.lists["data/walk/fronts.json parcels"] = [n, n.map(k => fronts.parcels[k])];
  }
  const sides = Object.entries(read("data/walk/road-sides.json").sides);
  sides.forEach(([id, s], n) => put(ways.get(id) || [], "data/walk/road-sides.json", "sides", n, [id, s]));
  head("data/walk/road-sides.json", "sides");
  read("data/walk/decks.json").decks.forEach((d, n) => {
    const keys = new Set();
    for (let k = 0; k < d.p.length; k += 2) keys.add(squareKey(...tileOf(d.p[k] / 10, d.p[k + 1] / 10)));
    put(keys, "data/walk/decks.json", "decks", n, d);
  });
  head("data/walk/decks.json", "decks");
  for (const {lists} of squares.values()) for (const l of Object.values(lists)) l[0] = l[0].map((n, k) => n - (k ? l[0][k - 1] : 0));
  return {squares, common};
}

/**
 * The squares as the walk uses them: {get(path), holds(i, j), ground}. `get` gives a file with the records that are in the squares, in
 * the order of the full file, or undefined. `holds` says whether a tile and all those beside it are in them. `ground` is a part of the
 * grid for geo.mjs (terrainOf). `squares` is a Map from key to square, and `grid` the manifest's {west, north, step, cols, rows}.
 */
export function joined(common, squares, grid) {
  const lists = new Map();
  for (const sq of squares.values()) for (const [name, [steps, records]] of Object.entries(sq.lists)) {
    if (!lists.has(name)) lists.set(name, new Map());
    let n = 0;
    steps.forEach((s, k) => lists.get(name).set((n += s), records[k]));
  }
  const list = (path, key) => [...lists.get(path + " " + key) || []].sort((a, b) => a[0] - b[0]);
  const plain = (path, key) => list(path, key).map(e => e[1]);
  function get(path) {
    if (common.whole[path]) return common.whole[path];
    const doc = common.heads[path];
    if (!doc) return;
    if (path.endsWith("fronts.json")) {
      const parcels = list(path, "parcels"), place = new Map(parcels.map(([n], k) => [n, k]));
      return {...doc, parcels: parcels.map(e => e[1]), structures: plain(path, "structures").map(s => s.with(1, place.get(s[1])))};
    }
    if (path.endsWith("road-sides.json")) return {...doc, sides: Object.fromEntries(plain(path, "sides"))};
    if (path.endsWith("decks.json")) return {...doc, decks: plain(path, "decks")};
    const own = TABLES.filter(t => t[0] === path);
    return own.length ? {...doc, ...Object.fromEntries(own.map(([, key]) => [key, plain(path, key)]))} : {...doc, features: plain(path, "features")};
  }
  const map = edges(grid), holds = (i, j) => [-1, 0, 1].every(a => [-1, 0, 1].every(b => squares.has(squareKey(i + a, j + b)) || !inside(map, squareKey(i + a, j + b))));
  // The ground of all the squares as one piece of the grid. Past its edge the last post counts on (terrainOf).
  const at = [...squares.keys()].map(k => k.split("_").map(Number)), I = at.map(k => k[0]), J = at.map(k => k[1]), per = SQUARE_FT / grid.step;
  const i0 = Math.min(...I), j1 = Math.max(...J), wide = (Math.max(...I) - i0 + 1) * per, high = (j1 - Math.min(...J) + 1) * per, v = new Float32Array(wide * high);
  const fine = [], col = (i0 * SQUARE_FT - grid.west) / grid.step, row = (grid.north - (j1 + 1) * SQUARE_FT) / grid.step;
  for (const [key, {ground, walks}] of squares) {
    const [a, b] = key.split("_").map(Number), c = (a - i0) * per, r = (j1 - b) * per;
    for (let k = 0, sum = 0; k < ground.length; k++) v[(r + Math.floor(k / per)) * wide + c + k % per] = (sum += ground[k]) / UNIT;
    for (let k = 0; k < walks.length; k += 26) fine.push([(row + r + Math.floor(walks[k] / per)) * grid.cols + col + c + walks[k] % per, walks.slice(k + 1, k + 26)]);
  }
  return {get, holds, ground: {v, wide, high, col, row, walks: {squares: fine.map(f => f[0]), off: fine.flatMap(f => f[1])}}};
}
