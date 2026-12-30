// Street furniture on the Corner and West Main Street: where the lamp posts, planters, benches, bike racks, cafe
// tables and folding boards stand. Illustration throughout: no open record maps any of it. Three things are
// records and only steer it: the City's sidewalk outlines, which give the room there is, the structures behind
// them, and the shops and places to eat that OpenStreetMap names (data/walk/signs.json), which get the boards and
// tables. Pure: life-props.mjs draws the pieces.
//
// A sidewalk is laid out from the kerb: furniture in the first few feet, then a clear path for people
// (life.mjs walks them down PATH_FT), then tables and boards along the shop fronts where the sidewalk is deep enough.
import {along, clearance, hash, kerbOffset, nearestEdge} from "./life-streets.mjs";
import {EATS} from "./mall.mjs";

const PATH_FT = 5.2;      // from the kerb to the middle of the clear path, on a deep enough sidewalk
const PATH_FAR_FT = 7;    // tables and boards start beyond this
const STEP_FT = 14;       // one piece of furniture this often along the kerb
const END_FT = 14;        // left clear at a corner
const SHOP = /^shop=/;
// Feet of sidewalk a piece needs, so that at least four feet stay open beside it, and from the kerb to its middle.
const ROOM = {planter: 7, bench: 7.5, bin: 6.5, rack: 7, meter: 5, newsbox: 6.5, mailbox: 7};
const OUT = {planter: 1.6, bench: 1.7, bin: 1.5, rack: 1.5, meter: 1.2, newsbox: 1.5, mailbox: 1.6};
const ROWS = {
  corner: ["rack", "planter", "newsbox", "bench", "planter", "bin", "rack", "planter", "meter", "bench", "mailbox", "planter"],
  west: ["planter", "bench", "meter", "planter", "bin", "rack", "planter", "meter", "newsbox", "planter", "bench", "rack"],
};

/** "corner" or "west" for a block of the Corner or of West Main Street, else null. */
export function shopStreet(e) {
  const p = along(e, e.len / 2);
  if (e.name === "West Main Street") return p.x < -2660 ? "corner" : p.x < 1210 ? "west" : null;
  if (e.name === "University Avenue") return p.x > -3570 && p.x < -2950 ? "corner" : null;
  if (e.name === "14th Street Northwest") return p.y < -660 ? "corner" : null;
  return e.name === "Elliewood Avenue" ? "corner" : null;
}

/** The City sidewalk beside edge e at s: {kerb, depth}, feet from the centre line and feet deep up to a wall, or null. */
export function sidewalkAt(walks, e, s, side, inside = () => false) {
  const p = along(e, s), nx = p.dy * side, ny = -p.dx * side;
  const on = off => walks.hit(p.x + nx * off, p.y + ny * off, 0) && !inside(p.x + nx * off, p.y + ny * off);
  const kerb = kerbOffset(walks, e, p.x, p.y, nx, ny);
  if (!on(kerb + 0.5)) return null;
  let depth = 0.5;
  while (depth < 30 && (on(kerb + depth + 0.5) || on(kerb + depth + 1))) depth += 0.5;
  return {kerb, depth};
}

// Feet from a piece's middle to its end along the street, and to its edge across it.
const LONG = {cafe: 2.6, table: 2.4, planter: 1.4, bench: 3, bin: 1.1, rack: 3, meter: 0.3, newsbox: 0.8, mailbox: 0.9, board: 0.7};
const DEEP = {cafe: 2.6, table: 0.9, planter: 1.4, bench: 1.1, bin: 1, rack: 0.6, meter: 0.2, newsbox: 0.7, mailbox: 0.8, board: 0.9};
/** Whether the whole of a piece stands on the City's sidewalk: its middle, its ends and its corners. */
export function onWalk(walks, o) {
  const k = o.scale || 1, c = Math.cos(o.axis), s = Math.sin(o.axis);
  return [[0, 0], [1, 0], [-1, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]].every(([a, b]) => {
    const l = a * LONG[o.kind] * k, d = b * DEEP[o.kind] * k;
    return walks.hit(o.x + c * l - s * d, o.y + s * l + c * d, 0.3);
  });
}

/** Feet from the kerb to the line people walk on a sidewalk this deep. */
export const pathAt = depth => Math.min(PATH_FT, (3.2 + depth) / 2);

/**
 * The pieces along `sides` (from frontage): [{kind, x, y, axis, u, v, seed}], (u, v) pointing at the shops, as
 * kerbsidePlan gives them. `names` are [x, y, name, tag] in feet, `avoid` [x, y, r]. A side is planned whole and
 * once: its slot goes in `taken`, so two tiles never fill it twice.
 */
export function shopStreetPlan(g, sides, {walks, names = [], avoid = [], drives = null, clear = () => true, inside = () => false, taken = new Set(), added = []}) {
  const items = [], keep = clearance(avoid);
  for (const {e, side} of sides) {
    const row = ROWS[shopStreet(e)], slot = "shops:" + e.id + ":" + side;
    if (!row || !walks || taken.has(slot)) continue;
    taken.add(slot);
    added.push(slot);
    const end = n => g.nodes[n].edges.length > 2 ? END_FT : 3, s0 = end(e.a), s1 = e.len - end(e.b);
    const at = s => s < s0 || s > s1 ? null : sidewalkAt(walks, e, s, side, inside);
    // A spot `off` ft behind the kerb at s, or null where something else stands or a driveway crosses.
    const put = (kind, s, off, k, r, more) => {
      const w = at(s);
      if (!w) return null;
      const p = along(e, s), nx = p.dy * side, ny = -p.dx * side, d = w.kerb + (off < 0 ? w.depth + off : off);
      const x = p.x + nx * d, y = p.y + ny * d;
      if (keep(x, y) || !clear(x, y) || (drives && drives.hit(x, y, 2)) || inside(x, y)) return null;
      if (items.some(q => Math.hypot(q.x - x, q.y - y) < r + q.r)) return null;
      const o = {kind, x, y, axis: Math.atan2(p.dy * side, p.dx * side), u: nx, v: ny, seed: Math.floor(hash(e.id, side, k, 41) * 1e6), r, ...more};
      if (!onWalk(walks, o)) return null;
      items.push(o);
      return o;
    };
    // The named places whose nearest block is this side of this street, in order along it.
    const here = [];
    for (const [x, y, , tag] of names) {
      if (!EATS.test(tag) && !SHOP.test(tag)) continue;
      const hit = nearestEdge(g, x, y, 90, o => !!shopStreet(o));
      if (!hit || hit.e !== e) continue;
      const p = along(e, hit.s);
      if ((p.dy * (x - hit.x) - p.dx * (y - hit.y)) * side > 0) here.push({s: hit.s, eats: EATS.test(tag), id: Math.round(x * 7 + y)});
    }
    here.sort((a, b) => a.s - b.s);
    // Tables first: under umbrellas where the sidewalk is deep, else small ones against the wall.
    const spans = [], free = (a, b) => spans.every(([c, d]) => b < c || a > d);
    for (const {s: near, eats, id} of here) {
      if (!eats) continue;
      const room = (s, half) => Math.min(...[-half, -half / 2, 0, half / 2, half].map(d => at(s + d)?.depth ?? 0));
      const cafe = Math.floor(hash(id, 5) * 1e6);
      for (const [kind, half, need, off, r, gaps] of [["cafe", 12, PATH_FAR_FT + 7.8, -3.9, 3.6, [-8, 0, 8]], ["table", 7, PATH_FAR_FT + 2.4, -1.35, 1.6, [-4, 4]]]) {
        const s = [0, 5, -5, 10, -10, 16, -16].map(d => near + d).find(s => room(s, half) >= need && free(s - half - 2, s + half + 2));
        if (s === undefined) continue;
        const n = gaps.filter(d => put(kind, s + d, off, id + d, r, {cafe})).length;
        if (!n) continue;
        spans.push([s - half - 2, s + half + 2]);
        if (kind === "cafe") for (const d of [-1, 1]) put("planter", s + d * (half + 1.4), -1.9, id + d, 1.4, {scale: 0.85});
        break;
      }
    }
    // A folding board outside about two named shops in three.
    for (const {s, id} of here)
      if (hash(id, 9) < 0.66 && (at(s + 5)?.depth ?? 0) >= PATH_FAR_FT + 1.9) put("board", s + 5, -1.2, id, 1.2);
    const n = Math.floor((s1 - s0) / STEP_FT);
    for (let k = 0; k <= n; k++) {
      const slot = row[(k + e.id * 5 + (side > 0 ? 0 : 6)) % row.length], kind = slot === "mailbox" && hash(e.id, side, k, 3) > 0.35 ? "planter" : slot, s = s0 + (s1 - s0 - n * STEP_FT) / 2 + k * STEP_FT;
      for (const d of [0, 3.5, -3.5]) {
        if ((at(s + d)?.depth ?? 0) < ROOM[kind] || !free(s + d - 1, s + d + 1)) continue;
        if (put(kind, s + d, OUT[kind], k, 1.8, kind === "planter" ? {scale: 0.78} : null)) break;
      }
    }
  }
  return items;
}
