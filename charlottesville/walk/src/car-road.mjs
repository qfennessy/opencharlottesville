// Where the visitor's car can go (drive.mjs), and what is in its way. It goes over curbs, sidewalks, grass, yards and plazas. Walls, trees, poles, street furniture,
// other cars, water, the side of a bridge, a bank or cutting too steep for it, and the Downtown Mall stop it.
// It starts on the pavement on record: the City's outline of its streets, the width of a mapped street where that outline has none (the county,
// alleys), mapped parking lots, and the road on a bridge.
//
// Interface: yields(me, people, way, v, turn, need) -> how far a car can go before a person
//            createRoad(ctx, graph) -> {at(x, y, z), goes(x, y, z), paved(car), lift(x, y, z), soft(x, y, z), level(x, y, z, h), ok(car, old), inward(car), room(car, way), update(car), loaded(x, y), free(e, s, way, off, z), curb(x, y, z, h), wrongWay(x, y, h), low(car)}
import {tileKey, tileOf} from "./geo.mjs";
import {along, bodyGap, clash, nearestEdge} from "./life-streets.mjs";
import {piersAt} from "./air.mjs";
import {inStadium} from "./stadium.mjs";

const STEP = 4.5, SPARE = 0.9, NEAR = 1.5; // ft: how far a place under the car may lie from its middle in height, on the steepest street; room over the roof under a bridge; a deck this near in height is the one it drives onto
const STEEP = 0.55, SILL = 0.8, CURB = 0.34; // rise of the ground under a car for each foot from its middle, and ft more: what is steeper stops it. ft that sidewalks, yards and lots are drawn above the street (ground.mjs)
const SIDES = [[0.7, 0], [0, 0.7], [0.5, 0.5], [0.5, -0.5]];
export const START = 150; // ft of street ahead of a car that a visitor gets into
const TOUCH = 0.8, PERSON = 6, GAP = 3, UNREAD = 60; // ft: half a person's width; the car keeps from a person, from another car, and from a part of the city that is not here yet

/** How far a person at (x, y) is from a body, in ft: 0 where the body is over them. */
export const gapTo = (b, x, y) => bodyGap(b, x, y, [b.half, b.wide]);

/**
 * How far a car can go the way its wheels point before it comes to a person: {ft, what: "person", under}, or null when it is free for `need` ft.
 * me: {x, y, h, half, wide}, people: [{x, y, vx, vy, road}], way: 1 ahead, -1 back, v: its speed, turn: radians for each foot.
 * `under`: somebody touches the car, or will in the next tenth of a second while it moves. Then it stops on the spot, whichever way it would go.
 */
export function yields(me, people, way, v, turn, need) {
  const soon = Math.abs(v) > 1.5 ? 0.1 : 0, sx = Math.sin(me.h) * v * soon, sy = Math.cos(me.h) * v * soon;
  if (people.some(w => gapTo(me, w.x, w.y) < TOUCH || soon && gapTo(me, w.x + (w.vx || 0) * soon - sx, w.y + (w.vy || 0) * soon - sy) < TOUCH)) return {ft: -PERSON, what: "person", under: true};
  let {x, y, h} = me;
  for (let d = 0; d <= need + PERSON; d += 1.5) {
    const p = {x, y, h, half: me.half + 0.5, wide: me.wide}, t = Math.min(4, d / Math.max(6, Math.abs(v)));
    for (const w of people) {
      // Where they are now, and where somebody who walks will be when the car comes there.
      const gap = t => gapTo(p, w.x + (w.vx || 0) * t, w.y + (w.vy || 0) * t), f = ((w.x - me.x) * Math.sin(me.h) + (w.y - me.y) * Math.cos(me.h)) * way;
      // Beyond the bumper it keeps well away. Who is beside the car is in its way only where it would touch them, as its side swings out in a turn.
      if (f > me.half - 1 ? gap(0) < (w.road ? 3.3 : 1.2) || w.road && gap(t) < 3.3 + t || t < 1.2 && gap(t) < 1.4 : d > 0 && (gap(0) < TOUCH + 0.1 || t < 1.2 && gap(t) < TOUCH)) return {ft: d - (f > me.half - 1 ? PERSON : 1.5), what: "person"};
    }
    h += turn * 1.5 * way;
    x += Math.sin(h) * 1.5 * way;
    y += Math.cos(h) * 1.5 * way;
  }
  return null;
}

/**
 * Whether a point in feet lies in one of some polygons ([ring, hole, ...] of tenths): inside(x, y). edgeGrid (streets.mjs) knows a polygon only within 30 ft of
 * its edge, and the middle of a wide junction or of a large parking lot is farther in.
 */
export function areas(polys, cell = 500) {
  const cells = new Map();
  for (const rings of polys) {
    const box = [Infinity, Infinity, -Infinity, -Infinity], r = rings[0] || [];
    for (let k = 0; k < r.length; k += 2) (box[0] = Math.min(box[0], r[k])), (box[1] = Math.min(box[1], r[k + 1])), (box[2] = Math.max(box[2], r[k])), (box[3] = Math.max(box[3], r[k + 1]));
    for (let i = Math.floor(box[0] / cell); i <= box[2] / cell; i++) for (let j = Math.floor(box[1] / cell); j <= box[3] / cell; j++) {
      const key = i + "_" + j;
      cells.has(key) ? cells.get(key).push({rings, box}) : cells.set(key, [{rings, box}]);
    }
  }
  return (x, y) => {
    x *= 10;
    y *= 10;
    for (const {rings, box} of cells.get(Math.floor(x / cell) + "_" + Math.floor(y / cell)) || []) {
      if (x < box[0] || y < box[1] || x > box[2] || y > box[3]) continue;
      let odd = false;
      for (const r of rings) for (let k = 0, e = r.length - 2; k < r.length; e = k, k += 2)
        if (r[k + 1] > y !== r[e + 1] > y && x < r[k] + (r[e] - r[k]) * (y - r[k + 1]) / (r[e + 1] - r[k + 1])) odd = !odd;
      if (odd) return true;
    }
    return false;
  };
}

export function createRoad(ctx, graph) {
  const {data, W} = ctx, ground = (x, y) => data.terrain.surface(x, y), decks = () => ctx.get("decks");
  const made = new WeakMap(), indexed = (of, polys) => made.get(of) ?? (made.set(of, areas(polys())), made.get(of)); // for the life of what it was made of
  const rings = g => (typeof g[0] === "number" ? [g] : g);
  const tileAt = (x, y) => W.tiles.get(tileKey(...tileOf(x, y)));
  /** On the City's outline of its streets. */
  const outlined = (x, y) => {
    const r = tileAt(x, y)?.data?.r;
    return !!r?.length && indexed(r, () => r.map(f => rings(f.g)))(x, y);
  };
  const onWalk = (x, y) => { const {walks} = data.section(x, y); return indexed(walks, () => walks.map(rings))(x, y); };
  const inAny = (x, y, ...lists) => { const s = data.section(x, y); return lists.some(k => s[k]?.length && indexed(s[k], () => s[k].map(rings))(x, y)); };
  const inLot = (x, y) => inAny(x, y, "parking"), wet = (x, y) => inAny(x, y, "water", "pools"), onMall = (x, y) => data.section(x, y).onMall(x, y);
  const known = new Set(data.manifest.tiles.map(t => tileKey(...t.tile)));
  const inside = (x, y) => known.has(tileKey(...tileOf(x, y))), loaded = (x, y) => !!tileAt(x, y)?.data;
  const forCars = e => e.cls !== "pedestrian";

  /**
   * On the width of a mapped street. `across`: under a bridge, only a street that does not run the bridge's way counts. `walk`: where a sidewalk lies, only the
   * middle of a street does that runs on over it: 4th Street crosses the Mall, and in the county a mapped footpath crosses a street.
   */
  function mapped(x, y, {across = null, walk = false} = {}) {
    let hit = false;
    graph.index.near(x, y, 40, e => {
      if (hit || !forCars(e) || walk && !(e.rank > 0)) return;
      const {pts} = e;
      for (let k = 2; k < pts.length && !hit; k += 2) {
        const ax = pts[k - 2], ay = pts[k - 1], dx = pts[k] - ax, dy = pts[k + 1] - ay, l = Math.hypot(dx, dy) || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (l * l)));
        const px = ax + t * dx, py = ay + t * dy;
        if (Math.hypot(px - x, py - y) > e.width / 2 - (walk ? 3 : 0.3)) continue;
        if (across ? across.some(h => Math.abs(h.ux * dx + h.uy * dy) / l > 0.82) : outlined(px, py)) continue;
        hit = true;
      }
    });
    return hit;
  }

  /** What is under a place that a car at height z can drive on: {z, deck}, or null. */
  function at(x, y, z) {
    if (!loaded(x, y)) return null;
    const hits = decks().at(x, y).filter(h => h.d.kind !== "path"), low = ground(x, y);
    const on = hits.filter(h => h.d.kind !== "rail" && Math.abs(h.z - z) < STEP && Math.abs(h.off) <= (h.d.road / 2 || Math.min(h.d.left, h.d.right) - 2)).sort((a, b) => Math.abs(a.z - z) - Math.abs(b.z - z))[0];
    if (on && !(on.air < 0.3 && Math.abs(low - z) < Math.abs(on.z - z))) return {z: on.z, deck: on.d};
    if (Math.abs(low - z) > STEP || decks().underBank(x, y) > 1) return null;
    const over = hits.filter(h => h.air > NEAR);
    if (over.some(h => !h.open || h.air - 3 < tall || h.d.piers && piersAt(h).some(([foot, head]) => foot < low + tall && head > low))) return null;
    if (data.islands?.hit(x, y)) return null;
    const walk = onWalk(x, y); // the Mall is one, too
    const paved = (x, y) => outlined(x, y) || mapped(x, y, {walk}) || !walk && inLot(x, y);
    // Where the City's outline and a mapped street meet, they leave slivers between them. What is a foot wide and has pavement on both sides is pavement.
    const open = over.length ? mapped(x, y, {across: over}) && (!walk || outlined(x, y)) : paved(x, y) || !walk && SIDES.some(([a, b]) => paved(x + a, y + b) && paved(x - a, y - b));
    return open ? {z: low, deck: null} : null;
  }
  /** What is under a place that a car at height z can go over, pavement or not: {z, deck}, or null. */
  function goes(x, y, z) {
    if (!loaded(x, y)) return null;
    const near = decks().at(x, y, 2), low = ground(x, y), edge = h => Math.min(h.d.left - h.off, h.d.right + h.off);
    if (near.length) {
      const on = near.filter(h => h.d.kind === "street" && Math.abs(h.z - z) < STEP && edge(h) > 1).sort((a, b) => Math.abs(a.z - z) - Math.abs(b.z - z))[0];
      if (on && !(on.air < 0.3 && Math.abs(low - z) < Math.abs(on.z - z))) return {z: on.z, deck: on.d};
      // The rail along the side of a bridge, and what stands too low over the ground.
      if (near.some(h => h.air > 0.8 && h.d.kind !== "path" && Math.abs(h.z - z) < STEP)) return null;
      if (near.some(h => edge(h) >= 0 && h.air > NEAR && (!h.open || h.air - (h.d.kind === "path" ? 1 : 3) < tall || h.d.piers && piersAt(h).some(([foot, head]) => foot < low + tall && head > low)))) return at(x, y, z);
    }
    if (Math.abs(low - z) > STEP || decks().underBank(x, y) > 1) return null;
    return wet(x, y) || onMall(x, y) || inStadium(x, y) ? at(x, y, z) : {z: low, deck: null};
  }
  const street = (x, y) => outlined(x, y) || mapped(x, y, {walk: onWalk(x, y)});
  /** How far the ground is drawn above the street there: over a curb. With records only all of it is flat. */
  const lift = (x, y, z) => (ctx.state.mode === "geometry" || Math.abs(ground(x, y) - z) > STEP || decks().at(x, y).some(h => h.d.kind === "street" && Math.abs(h.z - z) < 1) || street(x, y) ? 0 : CURB);
  /** Grass or earth, where a car is slower. */
  const soft = (x, y, z) => !(decks().at(x, y).some(h => h.d.kind === "street" && Math.abs(h.z - z) < 1) || street(x, y) || onWalk(x, y) || inAny(x, y, "parking", "walkways", "plazas", "drives", "gravel", "courts", "footpaths"));
  /** Whether the bridge over the place in front of the car is too low for it. */
  function low(c) {
    // Its whole front, as it may come at the bridge from the side.
    return [0, 2, 4].some(a => [-1, 0, 1].some(b => {
      const f = size.half + a, r = (size.wide + 0.5) * b, x = c.x + Math.sin(c.h) * f + Math.cos(c.h) * r, y = c.y + Math.cos(c.h) * f - Math.sin(c.h) * r;
      return decks().at(x, y).some(h => h.d.kind !== "path" && h.open && h.air > NEAR && h.air - 3 < tall && h.z - c.z > NEAR);
    }));
  }
  /** The height under a place near the car, pavement or not: of the same bridge, or the ground. */
  function level(x, y, z) {
    let best = ground(x, y);
    for (const h of decks().at(x, y)) if (h.d.kind === "street" && Math.abs(h.z - z) <= Math.abs(best - z) + 0.1) best = h.z;
    return Math.abs(best - z) < STEP + 1 ? best : z;
  }

  // ---------- what stands or moves in the street ----------

  let size = {half: 7, wide: 3}, tall = 6.2, people = [], bodies = [], posts = [], stand = [], postsAt = null, rim = [];
  /** The places on the edge of the body that have to be on the pavement: [ahead, to the right]. */
  function use(k) {
    const a = k.long / 2 - 0.2, b = k.wide / 2 - 0.2;
    size = {half: k.long / 2, wide: k.wide / 2};
    tall = k.tall + SPARE;
    // About 2 ft apart, or the corner of a sidewalk would come in between two of them.
    rim = [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1].flatMap(f => [[a * f, -b], [a * f, b]]).concat([-0.5, 0, 0.5].flatMap(f => [[a, b * f], [-a, b * f]]));
  }
  /** How far a post is inside the outline of the car, in ft. */
  const depth = (me, p) => { const s = Math.sin(me.h), o = Math.cos(me.h), x = p.x - me.x, y = p.y - me.y; return Math.min(me.half - Math.abs(x * s + y * o), me.wide - Math.abs(x * o - y * s)); };
  const body = c => ({x: c.x, y: c.y, h: c.h, ...size});
  /** Looks round once in a frame. */
  function update(c, now, alone = false) {
    ({people, cars: bodies} = alone ? {people: [], cars: []} : ctx.get("life").inStreet(c.x, c.y, 260));
    if (!postsAt || Math.hypot(c.x - postsAt[0], c.y - postsAt[1]) > 40 || now - postsAt[2] > 1500) {
      postsAt = [c.x, c.y, now];
      const box = [c.x - 90, c.y - 90, c.x + 90, c.y + 90];
      stand = [...(ctx.get("green").trunks?.(box) || []).map(t => { const r = Math.max(0.5, Math.min(1.8, (t.dbh || 12) / 24)); return {x: t.x, y: t.y, h: 0, half: r, wide: r}; }), ...ctx.get("life").fixed(c.x, c.y, 90),
        // The corner of a building comes in between two places of the rim.
        ...(walls(c.x, c.y).corners?.(c.x, c.y, 90) || []).map(([x, y]) => ({x, y, h: 0, half: 0, wide: 0}))];
    }
    posts = stand.filter(p => Math.hypot(p.x - c.x, p.y - c.y) < 48);
    ahead = null;
  }
  const places = c => {
    const s = Math.sin(c.h), o = Math.cos(c.h);
    return rim.map(([a, b]) => [c.x + s * a + o * b, c.y + o * a - s * b, a, b]);
  };
  const walls = (x, y) => ctx.get("movement").walls(x, y);
  const fits = (x, y, a, b, z) => { const on = goes(x, y, z); return !!on && Math.abs(on.z - z) < STEEP * Math.hypot(a, b) + SILL; };
  /** How much of the car is where it can't be: places of its edge over water, a drop or the like, and ft inside walls. */
  function over(c) {
    const wall = walls(c.x, c.y);
    let n = 0, deep = 0;
    for (const [x, y, a, b] of places(c)) {
      const w = wall.probe(x, y);
      if (w.inside) deep += w.dist;
      if (!fits(x, y, a, b, c.z)) n++;
    }
    return {n, deep};
  }
  /** Whether the whole car stands on pavement. */
  const paved = c => places(c).every(([x, y]) => at(x, y, c.z));
  /** Whether the car can stand there with nothing in it. `old` is where it was: what it touched there already does not hold it, as long as it gets no deeper in. */
  function ok(c, old = null) {
    const now = over(c);
    if (now.n || now.deep) {
      const was = old && over(old);
      if (!was || now.n > was.n || now.deep > was.deep + 1e-9) return false;
    }
    const me = body(c), was = old && body(old);
    for (const b of bodies) if (clash(me, b) && !(was && clash(was, b) && Math.hypot(b.x - c.x, b.y - c.y) >= Math.hypot(b.x - old.x, b.y - old.y))) return false;
    for (const b of posts) if (clash(me, b) && !(was && clash(was, b) && depth(me, b) <= depth(was, b) + 1e-6)) return false;
    // It has braked long before. Should somebody be there all the same, it stands.
    return !people.some(p => gapTo(me, p.x, p.y) < TOUCH);
  }
  /** Away from what the car touches: {x, y, ahead, side}, where `side` is not 0 when only one side of the car touches, or null. */
  function inward(c) {
    let x = 0, y = 0, ahead = 0, n = 0, left = false, right = false;
    const wall = walls(c.x, c.y);
    for (const [px, py, a, b] of places(c)) {
      if (fits(px, py, a, b, c.z) && !wall.inside(px, py)) continue;
      n++;
      ahead += a;
      if (b <= 0) left = true;
      if (b >= 0) right = true;
      for (let k = 0; k < 16; k++) for (const r of [0.7, 2]) {
        const dx = Math.sin(k * Math.PI / 8), dy = Math.cos(k * Math.PI / 8);
        if (fits(px + dx * r, py + dy * r, a, b, c.z) && !wall.inside(px + dx * r, py + dy * r)) (x += dx), (y += dy);
      }
    }
    if (!n) {
      const me = body(c), b = bodies.find(o => clash(me, o)), post = !b && posts.find(o => clash(me, o));
      if (post) {
        // Off the side of the car that the post stands at, or off its end.
        const s = Math.sin(c.h), o = Math.cos(c.h), a = (post.x - c.x) * s + (post.y - c.y) * o, side = (post.x - c.x) * o - (post.y - c.y) * s, k = -Math.sign(side) || 1, e = -Math.sign(a) || 1;
        return size.wide - Math.abs(side) < size.half - Math.abs(a) ? {x: o * k, y: -s * k, ahead: a, side: 0} : {x: s * e, y: o * e, ahead: a, side: Math.sign(side)};
      }
      if (!b) return null;
      // Off the side of the other car, or off its end.
      const s = Math.sin(b.h), o = Math.cos(b.h), a = (c.x - b.x) * s + (c.y - b.y) * o, side = (c.x - b.x) * o - (c.y - b.y) * s;
      const flat = Math.abs(side) / (b.wide + size.wide) > Math.abs(a) / (b.half + size.half);
      return flat ? {x: o * Math.sign(side), y: -s * Math.sign(side), ahead: (b.x - c.x) * Math.sin(c.h) + (b.y - c.y) * Math.cos(c.h)} : {x: s * Math.sign(a), y: o * Math.sign(a), ahead: 0};
    }
    const l = Math.hypot(x, y);
    return l < 0.5 ? null : {x: x / l, y: y / l, ahead: ahead / n, side: right - left};
  }

  let ahead = null;
  /**
   * How far the car can go the way its wheels point before a person, another car or the edge of what has loaded: {ft, what}, or null when the way
   * is free as far as it needs to stop. Looked up once in a frame, and then counted down.
   */
  function room(c, way, kind) {
    if (!ahead || ahead.way !== way) {
      const turn = Math.tan(c.steer) / (kind.front + kind.rear), need = c.v * c.v / (1.2 * kind.brake) + 12, me = {...body(c)};
      const close = list => list.filter(b => Math.hypot(b.x - c.x, b.y - c.y) < need + 30), others = close(bodies).filter(b => !clash(me, b, 0.4)), person = yields(me, close(people), way, c.v, turn, need);
      ahead = {way, free: person?.under ? person : null, gone: c.gone};
      let {x, y, h} = c;
      for (let d = 0; d <= need + PERSON && !ahead.free; d += 1.5) {
        const p = {x, y, h, ...size};
        if (others.some(b => clash(p, b, 0.15))) ahead.free ??= {ft: d - GAP, what: "car"};
        const fx = x + Math.sin(h) * UNREAD * way, fy = y + Math.cos(h) * UNREAD * way;
        if (!loaded(fx, fy)) ahead.free ??= {ft: d, what: inside(fx, fy) ? "load" : "edge"};
        h += turn * 1.5 * way;
        x += Math.sin(h) * 1.5 * way;
        y += Math.cos(h) * 1.5 * way;
      }
      if (person && !(ahead.free?.ft < person.ft)) ahead.free = person;
    }
    return ahead.free && {...ahead.free, ft: ahead.free.ft - Math.abs(c.gone - ahead.gone)};
  }

  /** The street the car drives on, if it is one-way and the car goes against it. */
  function wrongWay(x, y, h) {
    const hit = nearestEdge(graph, x, y, 30, forCars);
    if (!hit || !hit.e.oneway || hit.d > hit.e.width / 2 + 4) return null;
    const p = along(hit.e, hit.s, {});
    return (p.dx * Math.sin(h) + p.dy * Math.cos(h)) * hit.e.oneway < -0.6 ? hit.e : null;
  }

  /**
   * How many feet of street lie ahead of a car in the lane `off` ft to the right of the middle of street `e`, at `s` on it and going `way`: as far as
   * `want`. It goes on over junctions where the next street runs on, and ends at the Mall, at a car parked in the lane and where the street does.
   */
  function free(e, s, way, off, z, want = START) {
    const a = {};
    let hx = 0, hy = 0, x = 0, y = 0, lane = off;
    for (let ft = 0, tried = 0; tried < 8; tried++) {
      for (let u = s; way > 0 ? u <= e.len : u >= 0; u += way * 5, ft += 5) {
        if (ft >= want) return want;
        along(e, u, a);
        (hx = a.dx * way), (hy = a.dy * way), (x = a.x + hy * lane), (y = a.y - hx * lane);
        if (!loaded(x, y)) return want; // not known yet
        z = level(x, y, z);
        // At a junction the lane may lead over a corner.
        if (ft > size.half && Math.min(u, e.len - u) > 20 && !at(x, y, z)) return ft;
        if (ft > size.half && bodies.some(b => !b.v && clash({x, y, h: Math.atan2(hx, hy), half: 2.5, wide: size.wide}, b))) return ft;
      }
      const n = way > 0 ? e.b : e.a;
      let best = null;
      for (const id of graph.nodes[n].edges) {
        const o = graph.edges[id], to = o.a === n ? 1 : -1;
        if (o === e || !forCars(o) || o.oneway && o.oneway !== to) continue;
        const q = along(o, to > 0 ? Math.min(3, o.len) : Math.max(0, o.len - 3), {}), on = (q.dx * hx + q.dy * hy) * to;
        if (on > 0.64 && !(best?.on >= on)) best = {o, to, on};
      }
      if (!best) return ft;
      (e = best.o), (way = best.to), (s = way > 0 ? 0 : e.len), (lane = e.oneway ? 0 : e.width / 4);
    }
    return want;
  }

  /**
   * Where somebody stands who gets out: {x, y, walk}. On a sidewalk, where one is near. Else at the edge of the pavement beside the car, and only
   * where there is no room for that on the ground beside it.
   */
  function curb(x, y, z, h) {
    const own = {x, y, h, half: size.half, wide: size.wide};
    const hits = (a, b) => decks().at(a, b).filter(d => d.d.kind !== "path"), dry = (a, b) => loaded(a, b) && !walls(a, b).inside(a, b) && !wet(a, b);
    const good = (a, b, walk) => {
      if (!dry(a, b)) return false;
      const over = hits(a, b);
      if (over.length) return over.some(d => d.d.kind === "street" && Math.abs(d.z - z) < 4 && d.d.walks?.[d.off > 0 ? 0 : 1] && Math.abs(d.off) > d.d.road / 2 + 1.5 && Math.min(d.d.left - d.off, d.d.right + d.off) > 1.5);
      if (Math.abs(ground(a, b) - z) > 8 || decks().underBank(a, b) > 0.5) return false;
      if (walk === "walk") return onWalk(a, b) && !outlined(a, b);
      const open = k => !!at(a + 3 * Math.sin(k * Math.PI / 4), b + 3 * Math.cos(k * Math.PI / 4), ground(a, b));
      if (walk === "edge") return !!at(a, b, ground(a, b)) && gapTo(own, a, b) > 1.5 && [0, 1, 2, 3, 4, 5, 6, 7].some(k => !open(k));
      return [0, 1, 2, 3, 4, 5, 6, 7].every(k => !at(a + 2.5 * Math.sin(k * Math.PI / 4), b + 2.5 * Math.cos(k * Math.PI / 4), ground(a, b)));
    };
    for (const [walk, far] of [["walk", 70], ["edge", 60], ["ground", 60], ["walk", 500], ["ground", 500]]) for (let r = size.wide + 2; r < far; r += r < 70 ? 1.5 : 10) for (let k = 0; k < 24; k++) {
      const a = h + Math.PI / 2 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * Math.PI / 12, px = x + r * Math.sin(a), py = y + r * Math.cos(a); // the right side first
      if (good(px, py, walk)) return {x: px, y: py, walk: walk === "walk"};
    }
    return null;
  }
  return {free, at, goes, paved, lift, soft, over, onMall, wet, level, outlined, onWalk, ok, inward, room, mapped, update, use, loaded, inside, curb, low, wrongWay, forCars, walls, things: () => ({people, bodies, posts})};
}
