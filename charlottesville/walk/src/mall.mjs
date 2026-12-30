// The Downtown Mall's street furniture: where its lamp posts, planters, benches, bins, bike racks and cafe
// tables stand. Illustration throughout: no open record maps any of it. Two things are records and only
// steer it: the City's outline of the Mall, and the places OpenStreetMap names as somewhere to eat or
// drink (data/walk/signs.json), which get the cafe tables. Pure: life-props.mjs draws the pieces.
//
// The layout follows how the Mall is used. The middle stays open (OPEN_FT each side of the centre line) for
// people and the walk itself, furniture stands in a line on each side, and a clear way is left along the shops.
import {along, clearance, hash, nearestEdge} from "./life-streets.mjs";

const OPEN_FT = 11.5;  // from the centre line to the near side of the furniture
const HALF_FT = {lamp: 0.65, planter: 1.65, bench: 1.1, bin: 1.1, rack: 0.7, board: 0.8}; // from a piece's middle to its near side
const UMBRELLA_FT = 3.75;
const SHOP_FT = 9;     // left clear along the shop fronts
const STEP_FT = 17;    // one piece of furniture this often along a side
const CAFE_FT = 27;    // the length of a cafe's tables along the Mall
export const EATS = /^(amenity=(restaurant|cafe|bar|pub|ice_cream|fast_food)|shop=(bakery|tea|coffee|wine))/;
const ROW = ["planter", "bench", "lamp", "planter", "bin", "planter", "lamp", "bench", "planter", "rack", "lamp", "planter"];

/** The stretches of the Mall: the edges of the street graph that run along Main Street inside its outline. */
export const mallEdges = (g, onMall) => g.edges.filter(e => {
  if (e.cls !== "pedestrian" || !/\bMain Street$/.test(e.name)) return false;
  const p = along(e, e.len / 2);
  return e.len > 40 && onMall(p.x, p.y);
});

/**
 * {lamps, items} of the Mall. lamps are {x, y, u, v, kind: "post"}; items {kind, x, y, axis, u, v, seed}, with
 * (u, v) the unit vector toward the middle of the Mall. `eats` are [x, y] points in feet, `avoid` [x, y, r].
 */
export function mallPlan(g, {onMall, eats = [], avoid = [], clear = () => true}) {
  const lamps = [], items = [], keep = clearance(avoid);
  const driven = (x, y) => {
    let hit = false;
    g.index.near(x, y, 30, e => {
      if (hit || !(e.rank >= 1)) return;
      for (let s = 0; s <= e.len && !hit; s += 4) {
        const p = along(e, s);
        hit = Math.hypot(p.x - x, p.y - y) < e.width / 2 + 5;
      }
    });
    return hit;
  };
  const edges = new Set(mallEdges(g, onMall));
  // Where the Mall bends, a piece may stand nearer the next stretch of its centre line than its own.
  const open = (o, half) => {
    const hit = nearestEdge(g, o.x, o.y, 40, e => edges.has(e));
    return !hit || Math.hypot(hit.x - o.x, hit.y - o.y) >= OPEN_FT + half - 0.1;
  };
  for (const e of edges) {
    const s0 = g.nodes[e.a].edges.length > 2 ? 17 : 6, s1 = e.len - (g.nodes[e.b].edges.length > 2 ? 17 : 6);
    for (const side of [1, -1]) {
      // A spot `off` ft out from the centre line at s, or null where something else stands or cars cross.
      const at = (s, off, r = 1) => {
        const p = along(e, s), nx = p.dy * side, ny = -p.dx * side;
        const x = p.x + nx * off, y = p.y + ny * off;
        if (![[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].every(([a, b]) => onMall(x + a, y + b))) return null;
        if (!clear(x, y) || keep(x, y) || driven(x, y)) return null;
        return {x, y, u: -nx, v: -ny, axis: Math.atan2(p.dy, p.dx)};
      };
      const half = s => {
        const p = along(e, s);
        let off = 8;
        while (off < 48 && onMall(p.x + p.dy * side * off, p.y - p.dx * side * off)) off += 1;
        return off;
      };
      const put = (kind, s, off, k, r) => {
        const o = at(s, off, r);
        if (!o || !open(o, HALF_FT[kind])) return null;
        const seed = Math.floor(hash(e.id, side, k, 41) * 1e6);
        if ([...lamps, ...items].some(q => Math.hypot(q.x - o.x, q.y - o.y) < (q.kind === "cafe" ? 4.6 : 4))) return null;
        if (kind === "lamp") lamps.push({...o, kind: "post", edge: e.id});
        else items.push({kind, ...o, seed});
        return o;
      };
      // Cafe tables first, on the side of the Mall and at the spot where each place to eat stands.
      const taken = [];
      for (const [x, y] of eats) {
        let best = null;
        for (let s = 0; s <= e.len; s += 3) {
          const p = along(e, s), d = Math.hypot(p.x - x, p.y - y);
          if (!best || d < best.d) best = {d, s, out: (p.dy * (x - p.x) - p.dx * (y - p.y)) * side};
        }
        if (!best || best.out < 10 || best.d > 75) continue;
        const s = Math.max(s0 + CAFE_FT / 2, Math.min(s1 - CAFE_FT / 2, best.s)), room = half(s) - SHOP_FT;
        if (s1 - s0 < CAFE_FT || room < OPEN_FT + 5 || taken.some(t => Math.abs(t - s) < CAFE_FT + 5)) continue;
        taken.push(s);
        const mid = Math.max(OPEN_FT + UMBRELLA_FT, Math.min(OPEN_FT + 5, (OPEN_FT + room) / 2 + 1)), id = Math.round(x + y);
        // One colour of umbrella to a cafe, a planter at each end and a board by the way in.
        for (const k of [-1, 0, 1]) {
          const o = at(s + k * 8, mid + (k ? 0 : 0.8), 3);
          if (o && open(o, UMBRELLA_FT)) items.push({kind: "cafe", ...o, seed: Math.floor(hash(id, k) * 1e6), cafe: Math.floor(hash(id, 5) * 1e6)});
        }
        for (const d of [-1, 1]) put("planter", s + (d * CAFE_FT) / 2, mid - 1, id + d, 1.5);
        put("board", s + CAFE_FT / 2 - 3.4, OPEN_FT + HALF_FT.board, id, 1);
      }
      // Lamps on the two sides are half a turn apart, so they do not stand in pairs.
      const n = Math.floor((s1 - s0) / STEP_FT), shift = side > 0 ? 0 : 2;
      for (let k = 0; k <= n; k++) {
        const s = s0 + (s1 - s0 - n * STEP_FT) / 2 + k * STEP_FT, kind = ROW[(k + shift + e.id * 5) % ROW.length];
        const cafe = taken.some(t => Math.abs(t - s) < CAFE_FT / 2 + 3);
        if (cafe && kind !== "lamp" || half(s) < OPEN_FT + SHOP_FT) continue;
        for (const d of [0, 4.5, -4.5]) if (put(kind, s + d, OPEN_FT + HALF_FT[kind], k, 1.5)) break;
      }
    }
  }
  return {lamps, items};
}
