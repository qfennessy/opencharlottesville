// Bridges: the deck of each street and path that crosses a railway, a street or a river, at its own height.
//
// The ground survey leaves bridges out, so without a deck a street dips into the cut it should cross. The place and
// width of a deck are records (OpenStreetMap, City outlines), and so is its height where the USGS lidar measured it
// (data/walk/decks.json, build/bridge_decks.py). Its thickness, sides, rails, piers and paint are illustration.
// Geometry mode draws only the measured decks, as a plain surface.
// A deck of kind "rail" is a stretch of the City's track that runs above the drawn ground (build/rail_bridges.py): a bridge
// where it is open below (`spans`), a bank of earth elsewhere. Nothing but trains and a walker off the street uses it.
//
// Interface:
//   deckIndex(doc, ground) -> {list, at(x, y), on(x, y, dx, dy, foot), level(...), rail(x, y)}   no browser needed (tools/floors.mjs)
//   createDecks(ctx) -> {tile(t), level(x, y, dx, dy), stand(x, y), rail(x, y), underBank(x, y), keep(x, y), at(x, y), may(from, to, height), cuts(x, y, r)}
import {TILE_FT} from "./geo.mjs";
import {roadWidth} from "./style.mjs";

const CELL = 100;        // ft, the squares the index looks a point up in
const ALONG = 0.82;      // cosine of the angle within which something is going the deck's way (35 degrees)
const RAISED = 2.5;      // ft over the ground from which a deck has a rail, and a prop beside it nothing to stand on
const TOUCH = 1.5;       // ft: a deck lower than this takes the place of the ground under it
const EASE = 4, EVERY = 4; // stations over which the end of a deck turns level, and feet between the places where its end is fitted to the ground
const BANKED = 0.25;     // a side that falls more steeply than 1 in 4 is a bank beside the street, not the street
const HEADROOM = 7;      // ft a walker needs to pass below
const WALK_UP = 0.39;    // the raise of a sidewalk in ground.mjs
const DEPTH = {street: 4, path: 1, rail: 3}, BANK = 1.5, BANK_FT = 60; // a bank falls 1 ft in 1.5, and is at most 60 ft wide
const RAIL = 3.6, BARRIER = 2.7;
const HIGHWAY = /^(motorway|trunk)/;

/** The number of lanes on record, or 1. */
export const lanesOf = tags => Math.max(1, parseInt(tags.lanes, 10) || 1);

/** Unit direction of the line at station k, and the side vector to its left. */
function directions(p, n) {
  return Array.from({length: n}, (_, k) => {
    const a = Math.max(0, k - 1), b = Math.min(n - 1, k + 1);
    const dx = p[2 * b] - p[2 * a], dy = p[2 * b + 1] - p[2 * a + 1], l = Math.hypot(dx, dy) || 1;
    return [dx / l, dy / l];
  });
}

/** The decks of decks.json in feet, with a lookup by place. `ground` is terrain.surface. */
export function deckIndex(doc, ground) {
  const cells = new Map(), list = doc.decks.map((r, id) => {
    const p = r.p.map(v => v / 10), n = r.z.length, dir = directions(p, n), d = {...r, id, p, n, dir, z: r.z.map(v => v / 10), road: r.road / 10, left: r.left / 10, right: r.right / 10};
    /** A point of the deck at station k, `off` ft left of its middle: [x, y, height]. */
    d.point = (k, off) => {
      const a = Math.min(n - 2, Math.floor(k)), t = k - a, [ux, uy] = dir[Math.round(k)] || dir[a];
      const x = p[2 * a] + (p[2 * a + 2] - p[2 * a]) * t - uy * off, y = p[2 * a + 1] + (p[2 * a + 3] - p[2 * a + 1]) * t + ux * off;
      return [x, y, Math.max(d.z[a] + (d.z[a + 1] - d.z[a]) * t - dip(d, k, off), ground(x, y))];
    };
    /** Feet of air under the middle of the deck at each station, and whether the bridge is open below there. */
    d.air = d.z.map((z, k) => z - ground(p[2 * k], p[2 * k + 1]));
    const spans = r.spans || [r.over];
    d.open = d.air.map((ft, k) => spans.some(([a, b]) => k >= a && k <= b) && ft > DEPTH[r.kind] + 1);
    const wide = Math.max(d.left, d.right);
    d.box = [Infinity, Infinity, -Infinity, -Infinity];
    for (let k = 0; k < n - 1; k++) {
      const x0 = Math.min(p[2 * k], p[2 * k + 2]) - wide, x1 = Math.max(p[2 * k], p[2 * k + 2]) + wide;
      const y0 = Math.min(p[2 * k + 1], p[2 * k + 3]) - wide, y1 = Math.max(p[2 * k + 1], p[2 * k + 3]) + wide;
      d.box = [Math.min(d.box[0], x0), Math.min(d.box[1], y0), Math.max(d.box[2], x1), Math.max(d.box[3], y1)];
      const by = r.kind === "rail" ? BANK_FT : 0; // so that its bank is found too
      for (let i = Math.floor((x0 - by) / CELL); i <= Math.floor((x1 + by) / CELL); i++)
        for (let j = Math.floor((y0 - by) / CELL); j <= Math.floor((y1 + by) / CELL); j++) {
          const key = i + "_" + j;
          if (!cells.has(key)) cells.set(key, []);
          cells.get(key).push(d, k);
        }
    }
    return d;
  });

  /**
   * Feet that a deck lies lower at station k, `off` ft left of its middle. A deck has one height across, but the street before it may
   * slope to one side: level there, it would stand over the low side of the street like a step. So each end is laid on the ground,
   * and turns level over the first 40 ft or more, before the bridge is open below.
   */
  function dip(d, k, off) {
    if (!d.ends) return 0;
    let ft = 0;
    for (const e of d.ends) {
      const far = Math.abs(k - e.k);
      if (far >= e.reach) continue;
      const i = Math.max(0, Math.min(e.gaps.length - 1, (off + d.right) / (d.left + d.right) * (e.gaps.length - 1))), a = Math.min(e.gaps.length - 2, Math.floor(i));
      ft += (e.gaps[a] + (e.gaps[a + 1] - e.gaps[a]) * (i - a)) * (1 - far / e.reach);
    }
    return ft;
  }
  const ends = list.map(d => d.kind === "rail" ? null : (d.join ? [d.n - 1] : [0, d.n - 1]).map(k => {
    const over = off => {
      const [x, y, z] = d.point(k, off);
      // The other half of a divided street, or the street it joins, carries on from here at the same height.
      const more = Math.abs(off) > 2 ? at(...d.point(k, off + Math.sign(off) * 1.5).slice(0, 2)).filter(h => h.d !== d && Math.abs(h.z - z) < 3).map(h => h.z) : [];
      return Math.max(0, z - Math.max(ground(x, y), ...more));
    };
    const half = d.road / 2 || Math.min(d.left, d.right), banked = s => over(s * half) > half * BANKED, sides = {1: banked(1), [-1]: banked(-1)};
    const parts = Math.max(2, Math.ceil((d.left + d.right) / EVERY)), offs = Array.from({length: parts + 1}, (_, i) => -d.right + (d.left + d.right) * i / parts);
    const gaps = offs.map(off => sides[Math.sign(off)] ? 0 : over(off));
    const open = d.open.map((o, i) => o ? Math.abs(i - k) : Infinity), room = Math.min(...open, d.n - 1);
    return {k, gaps, reach: Math.max(2, Math.min(room, Math.max(EASE, Math.ceil(Math.max(...gaps) * 1.5))))};
  }));
  list.forEach((d, i) => { d.ends = ends[i]; });

  /** Every deck over a point: [{d, z, k, off, ux, uy, air, open}], `off` ft left of its middle line. `more` ft are added to its sides. */
  function at(x, y, more = 0) {
    const here = cells.get(Math.floor(x / CELL) + "_" + Math.floor(y / CELL));
    if (!here) return [];
    const best = new Map();
    for (let c = 0; c < here.length; c += 2) {
      const d = here[c], k = here[c + 1], ax = d.p[2 * k], ay = d.p[2 * k + 1], dx = d.p[2 * k + 2] - ax, dy = d.p[2 * k + 3] - ay, l = Math.hypot(dx, dy) || 1;
      const raw = ((x - ax) * dx + (y - ay) * dy) / (l * l);
      // A little past a station still counts at a bend, but not past the end of the deck.
      if (raw < (k ? -0.4 : 0) || raw > (k < d.n - 2 ? 1.4 : 1)) continue;
      const t = Math.max(0, Math.min(1, raw)), off = ((y - ay) * dx - (x - ax) * dy) / l;
      if (off > d.left + more || -off > d.right + more) continue;
      const miss = Math.abs(raw - t);
      if (best.has(d) && best.get(d).miss <= miss) continue;
      const g = ground(x, y), z = Math.max(d.z[k] + (d.z[k + 1] - d.z[k]) * t - dip(d, k + t, off), g);
      best.set(d, {d, z, k: k + t, off, ux: dx / l, uy: dy / l, air: z - g, open: d.open[k] && d.open[k + 1], miss});
    }
    return [...best.values()];
  }

  /**
   * The deck, as one of `hits`, that something at (x, y) going (dx, dy) is on, or null when it is on the ground. A lane that runs
   * beside a bridge can lie under its edge, so a street counts only near the middle, and `foot` is for people on the sidewalk.
   */
  function on(x, y, dx, dy, foot = false, hits = at(x, y)) {
    const l = Math.hypot(dx, dy) || 1;
    let best = null;
    for (const h of hits) if (h.d.kind !== "rail" && Math.abs(h.ux * dx + h.uy * dy) / l > ALONG && (foot || h.d.kind === "path" || Math.abs(h.off) < h.d.road / 2 + 6) && (!best || Math.abs(h.off) < Math.abs(best.off) - 0.01 || (h.z > best.z && Math.abs(h.off) < Math.abs(best.off) + 0.01))) best = h;
    return best;
  }
  /** Height of that deck, or null. */
  const level = (...going) => on(...going)?.z ?? null;
  /** Height of the track bed whose middle passes nearest to a point on a track, or null where the track lies on the ground. */
  const rail = (x, y) => at(x, y).filter(h => h.d.kind === "rail").sort((a, b) => Math.abs(a.off) - Math.abs(b.off))[0]?.z ?? null;
  return {list, at, on, level, rail};
}

const COLOR = {concrete: 0xb9b3a7, under: 0x8f8a80, steel: 0x5b6460, wood: 0x8d765c, plank: 0xa08a6d, white: 0xeee9d9, yellow: 0xf2c23e, road: 0x77797c, plain: 0xb9a7d0, line: 0xc8571a, track: 0x6d2f94, ballast: 0x6b665f, girder: 0x4a4f4c, stone: 0xa39a8b, coping: 0xb7ae9e, grass: 0xffffff};

export function createDecks(ctx) {
  const {THREE, data} = ctx, tint = Object.fromEntries(Object.entries(COLOR).map(([k, c]) => [k, new THREE.Color(c)]));
  const ground = (x, y) => data.terrain.surface(x, y);
  const plain = new THREE.MeshLambertMaterial({vertexColors: true, side: THREE.DoubleSide});
  plain.userData.shared = true;
  // A footbridge of today does not stand in the city of an old map (then.mjs).
  const shown = d => (ctx.state.mode !== "geometry" || !!d.year) && !(d.kind === "path" && ctx.get("then")?.hides((d.box[0] + d.box[2]) / 2, (d.box[1] + d.box[3]) / 2));
  const at = (x, y, more) => (data.decks ? data.decks.at(x, y, more).filter(h => shown(h.d)) : []);
  const level = (x, y, dx, dy, foot = false) => (data.decks ? data.decks.level(x, y, dx, dy, foot, at(x, y)) : null);
  /** The deck that the street nearest to a point runs on there, or null. */
  function streetDeck(x, y) {
    const s = data.nav && data.nav.nearest(x, y, {maxDist: 90}), way = s && data.nav.sample(s);
    return (way && data.decks.on(way.x, way.y, way.dx, way.dy, false, at(way.x, way.y))?.d) || null;
  }

  // Something that stands still belongs to the nearest street: on the deck beside a street that crosses, else on the ground.
  function stand(x, y) {
    const hits = at(x, y);
    if (!hits.length) return ground(x, y);
    const d = streetDeck(x, y);
    return hits.find(h => h.d === d)?.z ?? ground(x, y);
  }
  const rail = (x, y) => data.decks?.rail(x, y) ?? ground(x, y);
  /** False for a post or a parked car that would hang in the air beside a bridge, stand on a highway bridge, or come up through one. */
  function keep(x, y, tall = 30) {
    if (underBank(x, y) > 1) return false;
    const hits = at(x, y, 28).filter(h => h.air > RAISED);
    if (!hits.length) return true;
    const d = streetDeck(x, y);
    for (const h of hits) {
      const inside = h.off <= h.d.left && -h.off <= h.d.right;
      if (h.d === d) {
        const side = h.d.walks[h.off > 0 ? 0 : 1];
        if (!inside || !side || Math.abs(h.off) < h.d.road / 2 || tall === 0) return false;
      } else if (inside && (!h.open || h.air < tall)) return false;
    }
    return true;
  }
  /** Whether a walker whose feet are at `height` can step from one point to another: not off a deck, nor into the side of one. */
  function may(from, to, height) {
    if (underBank(...to) > 1.5 && underBank(...from) <= 1.5 && Math.abs(ground(...to) - height) < 3) return false;
    const a = at(...from), b = at(...to);
    if (!a.length && !b.length) return true;
    const levels = [ground(...to), ...b.map(h => h.z)], next = levels.reduce((p, z) => (Math.abs(z - height) < Math.abs(p - height) ? z : p));
    if (Math.abs(next - height) > 3) return false;
    return next === levels[0] ? !b.some(h => h.air > 3 && (!h.open || h.air < HEADROOM)) : !b.some(h => h.z === next && h.air > RAISED && (h.off > h.d.left - 2 || -h.off > h.d.right - 2) && !beside(h.d, h.k, h.off));
  }
  /** True where another deck carries on from this edge: a side street, or the other half of a divided street. */
  function beside(d, k, off) {
    const [x, y, z] = d.point(k, off + Math.sign(off) * 1.5);
    return at(x, y).some(h => h.d !== d && Math.abs(h.z - z) < 3);
  }

  /** Whether the edge nearest to a place on a deck has a rail, a barrier or a girder, as draw() gives it one. */
  function railed({d, off, k, open}) {
    const n = Math.floor(k), edge = off > 0 ? d.left : -d.right;
    return !beside(d, n + 0.5, edge) && (open || Math.min(...[n, n + 1].map(e => d.point(Math.min(e, d.n - 1), edge)).map(p => p[2] - ground(p[0], p[1]))) >= RAISED);
  }

  // ---------- what the ground leaves to the decks ----------

  const boxOf = q => [Math.min(q[0], q[2], q[4], q[6]), Math.min(q[1], q[3], q[5], q[7]), Math.max(q[0], q[2], q[4], q[6]), Math.max(q[1], q[3], q[5], q[7])];
  let pieces = new Map(), lines = null;
  /** The decks that come near a box in feet, as quads in tenths of a foot: {q, touch, street} where `touch` lies on the ground and `street` has a street passing below. */
  function quads(west, south, east, north) {
    const all = {decks: [], under: []};
    lines ??= (data.layers["osm:streets"] || []).filter(f => f.kind === "line" && !f.deck).flatMap(f => (typeof f.g[0] === "number" ? [f.g] : f.g).map(g => ({g, w: roadWidth(f.tags)}))).filter(o => o.w);
    for (const d of data.decks.list) {
      if (d.kind === "rail" || d.box[0] > east || d.box[2] < west || d.box[1] > north || d.box[3] < south) continue;
      if (!pieces.has(d)) pieces.set(d, quadsOf(d));
      all.decks.push(...pieces.get(d).decks);
      all.under.push(...pieces.get(d).under);
    }
    return all;
  }
  function quadsOf(d) {
    const made = {decks: [], under: []};
    const own = [], below = [];
    for (const {g, w} of lines)
      for (let i = 2; i < g.length; i += 2) {
        const ax = g[i - 2] / 10, ay = g[i - 1] / 10, bx = g[i] / 10, by = g[i + 1] / 10;
        if (Math.max(ax, bx) < d.box[0] || Math.min(ax, bx) > d.box[2] || Math.max(ay, by) < d.box[1] || Math.min(ay, by) > d.box[3]) continue;
        const l = Math.hypot(bx - ax, by - ay) || 1, steps = Math.ceil(l / 10), nx = -(by - ay) / l * w / 2, ny = (bx - ax) / l * w / 2;
        for (let s = 0; s < steps; s++) {
          const x0 = ax + (bx - ax) * s / steps, y0 = ay + (by - ay) * s / steps, x1 = ax + (bx - ax) * (s + 1) / steps, y1 = ay + (by - ay) * (s + 1) / steps;
          const hit = data.decks.at((x0 + x1) / 2, (y0 + y1) / 2).find(h => h.d === d);
          if (!hit || !hit.open || Math.abs(hit.ux * (bx - ax) + hit.uy * (by - ay)) / l > ALONG) continue;
          below.push([hit.k, w / 2 + 14]);
          own.push([x0 + nx, y0 + ny, x0 - nx, y0 - ny, x1 - nx, y1 - ny, x1 + nx, y1 + ny].map(v => Math.round(v * 10)));
        }
      }
    made.under.push(...own.map(q => ({d, q, box: boxOf(q)})));
    for (let k = 0; k < d.n - 1; k++) {
      const [a, b, c, e] = [d.point(k, d.left), d.point(k, -d.right), d.point(k + 1, -d.right), d.point(k + 1, d.left)];
      const q = [a, b, c, e].flatMap(v => [Math.round(v[0] * 10), Math.round(v[1] * 10)]);
      made.decks.push({d, k, q, box: boxOf(q), touch: Math.min(d.air[k], d.air[k + 1]) < TOUCH, street: below.some(([at, r]) => Math.abs(at - k - 0.5) * 10 < r + 5)});
    }
    return made;
  }
  /**
   * What to cut out of the street block round (x, y), as convex rings in tenths of a foot, or null with no deck near:
   * `touch` where a deck lies on the ground, `walks` where the mapped sidewalks are the deck's own, `paint` its whole footprint.
   */
  function cuts(x, y, r) {
    const near = p => p.box[0] < (x + r) * 10 && p.box[2] > (x - r) * 10 && p.box[1] < (y + r) * 10 && p.box[3] > (y - r) * 10;
    if (!data.decks || ctx.state.mode === "geometry") return null;
    const all = quads(x - r - 200, y - r - 200, x + r + 200, y + r + 200), d = all.decks.filter(near);
    if (!d.length) return null;
    const under = all.under.filter(near);
    return {touch: d.filter(p => p.touch).map(p => [p.q]), walks: [...d.filter(p => p.touch || !p.street).map(p => [p.q]), ...under.map(p => [p.q])], paint: d.map(p => [p.q])};
  }

  // ---------- drawing ----------

  /** Triangles for one material. Points are [east, north, height]. */
  class Sheet {
    constructor(f = null) {
      Object.assign(this, {f, pos: [], uv: [], rgb: [], ix: []});
    }
    quad(a, b, c, d, color, axis = [1, 0]) {
      const j = this.pos.length / 3;
      for (const [x, y, z] of [a, b, c, d]) {
        this.pos.push(x, z, -y);
        this.rgb.push(color.r, color.g, color.b);
        if (this.f) this.uv.push((x * axis[0] + y * axis[1]) / this.f.w, (y * axis[0] - x * axis[1]) / this.f.h);
      }
      this.ix.push(j, j + 1, j + 2, j, j + 2, j + 3);
    }
    /** A square bar from a to b (its top middle), `w` wide and `h` deep. */
    bar(a, b, w, h, color) {
      const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, nx = -dy / l * w / 2, ny = dx / l * w / 2;
      const c = (p, s, z) => [p[0] + nx * s, p[1] + ny * s, p[2] - z];
      this.quad(c(a, 1, 0), c(a, -1, 0), c(b, -1, 0), c(b, 1, 0), color);
      this.quad(c(a, 1, h), c(a, 1, 0), c(b, 1, 0), c(b, 1, h), color);
      this.quad(c(a, -1, 0), c(a, -1, h), c(b, -1, h), c(b, -1, 0), color);
      this.quad(c(a, -1, h), c(a, 1, h), c(b, 1, h), c(b, -1, h), color);
    }
    /** An upright post, square to the direction [ux, uy]. */
    post([x, y, z], bottom, w, color, [ux, uy], deep = w) {
      const at = (s, t, h) => [x + ux * s * deep / 2 - uy * t * w / 2, y + uy * s * deep / 2 + ux * t * w / 2, h], ring = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
      ring.forEach(([s, t], i) => {
        const [q, v] = ring[(i + 1) % 4];
        this.quad(at(s, t, bottom), at(q, v, bottom), at(q, v, z), at(s, t, z), color);
      });
      this.quad(...ring.map(([s, t]) => at(s, t, z)), color);
    }
    mesh(material, name, illustration, walk = false) {
      if (!this.ix.length) return null;
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
      g.setAttribute("color", new THREE.Float32BufferAttribute(this.rgb, 3));
      if (this.f) {
        g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
        // The shade field of the street block (surfaces.mjs) does not reach a deck: its corner is plain white.
        g.setAttribute("uv1", new THREE.Float32BufferAttribute(new Float32Array(this.uv.length), 2));
        if (walk) g.setAttribute("pavingType", new THREE.Float32BufferAttribute(new Float32Array(this.pos.length / 3).fill(1), 1));
      }
      g.setIndex(this.ix);
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, material);
      m.name = name;
      m.receiveShadow = true;
      m.castShadow = !this.f && !!illustration;
      if (illustration) m.userData.illustration = illustration;
      return m;
    }
  }
  const up = (p, h) => [p[0], p[1], p[2] + h];

  function draw(d, stations) {
    const geometry = ctx.state.mode === "geometry", mats = geometry ? null : ctx.get("ground").surfaces();
    const road = new Sheet(mats && mats.pave), walk = new Sheet(mats && mats.walk), body = new Sheet(), sides = new Sheet(), grass = new Sheet(mats && mats.grass), half = d.kind === "street" ? d.road / 2 : 0;
    const highway = HIGHWAY.test(d.tags.highway || ""), white = new THREE.Color(0xffffff), deep = DEPTH[d.kind];
    const edges = [[d.left, 1, d.walks[0]], [d.right, -1, d.walks[1]]];
    // A side street comes up under the edge of the deck it joins, a hair lower, so the two do not flicker.
    const low = d.join ? -0.05 : 0, lift = 0.03 + low;
    for (const k of stations) {
      const [ux, uy] = d.dir[k], at = (s, off, h = 0) => up(d.point(s, off), h);
      if (geometry) {
        // No record gives the width of the track's bed, so of a railway only the line is drawn.
        if (d.kind !== "rail") body.quad(at(k, d.left, 0.05), at(k, -d.right, 0.05), at(k + 1, -d.right, 0.05), at(k + 1, d.left, 0.05), tint.plain);
        body.quad(at(k, 1.1, 0.12), at(k, -1.1, 0.12), at(k + 1, -1.1, 0.12), at(k + 1, 1.1, 0.12), d.kind === "rail" ? tint.track : tint.line);
        continue;
      }
      if (d.kind === "rail") {
        track(body, sides, grass, d, k, at);
        continue;
      }
      // The top: asphalt between the curbs, a raised sidewalk where the outline leaves room for one.
      if (d.kind === "path") body.quad(at(k, d.left, 0.08), at(k, -d.right, 0.08), at(k + 1, -d.right, 0.08), at(k + 1, d.left, 0.08), k % 2 ? tint.plank : tint.wood);
      else {
        const l = d.walks[0] ? half : d.left, r = d.walks[1] ? half : d.right;
        // In two halves, so a road over a crowned or sloping street lies on it.
        for (const [a, b] of [[l, 0], [0, -r]]) road.quad(at(k, a, lift), at(k, b, lift), at(k + 1, b, lift), at(k + 1, a, lift), white);
        for (const [edge, s, has] of edges) if (has) {
          const top = [at(k, s * edge, WALK_UP), at(k, s * half, WALK_UP), at(k + 1, s * half, WALK_UP), at(k + 1, s * edge, WALK_UP)];
          if (s < 0) top.reverse();
          walk.quad(...top, white, [ux, uy]);
          body.quad(at(k, s * half, WALK_UP), at(k, s * half, -0.1), at(k + 1, s * half, -0.1), at(k + 1, s * half, WALK_UP), tint.concrete);
          body.bar(at(k, s * (half + 0.25), WALK_UP + 0.03), at(k + 1, s * (half + 0.25), WALK_UP + 0.03), 0.5, 0.1, tint.concrete);
        }
        paint(body, d, k, at, half, highway, lift + 0.05);
      }
      // The sides: a wall down to the ground where the street stands on earth, the depth of the deck where it is open below.
      const open = d.open[k] && d.open[k + 1];
      for (const [edge, s, has] of edges) {
        const a = at(k, s * edge), b = at(k + 1, s * edge), foot = p => (open ? p[2] - deep : Math.min(p[2], ground(p[0], p[1])) - 1);
        const air = Math.min(a[2] - ground(a[0], a[1]), b[2] - ground(b[0], b[1]));
        const joined = beside(d, k + 0.5, s * edge);
        if (!joined || open) sides.quad([a[0], a[1], foot(a)], up(a, has ? WALK_UP : 0.05), up(b, has ? WALK_UP : 0.05), [b[0], b[1], foot(b)], tint.concrete);
        if (joined || (!open && air < RAISED)) continue;
        const rise = has ? WALK_UP : 0, line = (h, w, t, c) => body.bar(at(k, s * (edge - 0.5), rise + h), at(k + 1, s * (edge - 0.5), rise + h), w, t, c);
        if (d.kind === "street" && !has) line(BARRIER, highway ? 0.9 : 0.7, BARRIER, tint.concrete);
        else {
          const c = d.kind === "path" ? tint.wood : tint.steel;
          if (d.kind === "street") line(0.8, 0.9, 0.8, tint.concrete);
          for (const h of [RAIL, RAIL * 0.72, RAIL * 0.46]) line(h, 0.25, 0.22, c);
          for (const t of [0, 0.5]) body.post(at(k + t, s * (edge - 0.5), rise + RAIL), at(k + t, s * (edge - 0.5), rise)[2], 0.32, c, [ux, uy]);
        }
      }
      if (open) body.quad(at(k, d.left, -deep), at(k + 1, d.left, -deep), at(k + 1, -d.right, -deep), at(k, -d.right, -deep), tint.under);
      // The abutment, where the open part meets the earth, and the end of a deck.
      for (const [end, other] of [[k, k - 1], [k + 1, k + 1]]) {
        if (!open || (other >= 0 && other < d.n - 1 && d.open[other] && d.open[other + 1])) continue;
        const cols = [d.left, half, 0, -half, -d.right];
        for (let c = 1; c < cols.length; c++) {
          const a = at(end, cols[c - 1], -0.1), b = at(end, cols[c], -0.1);
          body.quad([a[0], a[1], Math.min(a[2], ground(a[0], a[1])) - 1], a, b, [b[0], b[1], Math.min(b[2], ground(b[0], b[1])) - 1], tint.under);
        }
      }
    }
    if (!geometry) for (const s of d.piers) {
      const k = s / 10;
      if (!stations.includes(Math.floor(k))) continue;
      const a = d.point(k, d.left - 1.5), b = d.point(k, 1.5 - d.right), wide = d.left + d.right - 3, n = Math.max(1, Math.round(wide / 16));
      body.bar(up(a, -deep), up(b, -deep), 3.2, 2.6, tint.concrete);
      for (let c = 0; c < n; c++) {
        const p = d.point(k, d.left - 1.5 - wide * (c + 0.5) / n);
        body.post(up(p, -deep - 2), ground(p[0], p[1]) - 1, 2.8, tint.concrete, d.dir[Math.floor(k)]);
      }
    }
    const group = new THREE.Group(), about = "thickness, sides, rails, piers and paint of a bridge";
    for (const m of [road.mesh(mats?.pave.mat || plain, "Bridge roadway", geometry ? null : "asphalt texture"), walk.mesh(mats?.walk.mat || plain, "Bridge sidewalk", geometry ? null : "paving texture", true),
      grass.mesh(mats?.grass.mat || plain, "Railway bank", geometry ? null : "bank beside a track"), body.mesh(plain, geometry ? "Bridge deck" : "Bridge body", geometry ? null : about), sides.mesh(plain, "Bridge sides", about)]) if (m) group.add(m);
    // The sun strikes a long side at a low angle, where the deck's own shadow would show as stripes.
    for (const m of group.children) if (m.name === "Bridge sides") m.receiveShadow = false;
    group.name = "bridge " + (d.name || d.ways[0] || d.id);
    group.userData = {kind: "bridge", source: d.year ? "USGS" : "OSM", record: {bridge: d.id}, describe: () => card(d)};
    return group;
  }

  /** The streets on the ground near a track, as [ax, ay, bx, by, feet from the middle to clear of the sidewalk]. */
  function streetsBy(d) {
    if (d.streets) return d.streets;
    d.streets = [];
    for (const f of data.layers["osm:streets"] || []) {
      const w = f.kind === "line" && !f.deck && roadWidth(f.tags);
      if (w) for (const g of typeof f.g[0] === "number" ? [f.g] : f.g) for (let i = 2; i < g.length; i += 2) {
        const [ax, ay, bx, by] = [g[i - 2], g[i - 1], g[i], g[i + 1]].map(v => v / 10);
        if (Math.max(ax, bx) > d.box[0] - 70 && Math.min(ax, bx) < d.box[2] + 70 && Math.max(ay, by) > d.box[1] - 70 && Math.min(ay, by) < d.box[3] + 70) d.streets.push([ax, ay, bx, by, w / 2 + 6]);
      }
    }
    return d.streets;
  }
  const inStreet = (d, x, y) => streetsBy(d).some(([ax, ay, bx, by, r]) => {
    const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(ax + dx * t - x, ay + dy * t - y) < r;
  });
  /** Where the bank beside a track ends, from the edge of its bed on side s at station k: on the ground, or on a wall short of a street. */
  function toe(d, k, s) {
    const known = (d.toes ||= new Map()), key = s * (k + 1);
    if (known.has(key)) return known.get(key);
    const edge = s > 0 ? d.left : d.right, z = d.point(k, s * edge)[2];
    let last = null;
    for (let o = 0; ; o += 1.5) {
      const [x, y] = d.point(k, s * (edge + o)), g = ground(x, y), h = z - o / BANK, wall = g < h && inStreet(d, x, y);
      if (wall && last) break;
      last = [x, y, Math.min(h, g + 0.02), g];
      if (wall || g >= h || o >= BANK_FT) break;
    }
    known.set(key, last);
    return last;
  }
  /** The height of a triangle over a point, or null beside it. */
  function over([a, b, c], x, y) {
    const all = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
    const u = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / all, v = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / all;
    return all && u > -1e-6 && v > -1e-6 && u + v < 1 + 1e-6 ? u * a[2] + v * b[2] + (1 - u - v) * c[2] : null;
  }
  /** Feet of a railway's bank over the drawn ground at a point beside its bed, or 0: the height of the two triangles that track() draws there. */
  function underBank(x, y) {
    let most = 0;
    if (ctx.state.mode !== "geometry") for (const h of at(x, y, BANK_FT)) {
      const {d} = h, s = Math.sign(h.off), edge = s > 0 ? d.left : d.right, n = Math.floor(h.k);
      if (d.kind !== "rail" || Math.abs(h.off) <= edge) continue;
      for (const k of [n - 1, n, n + 1]) { // at a bend the piece before or after may lie here
        if (k < 0 || k > d.n - 2 || (d.open[k] && d.open[k + 1])) continue;
        const a = d.point(k, s * edge), b = d.point(k + 1, s * edge), p = toe(d, k, s), q = toe(d, k + 1, s);
        for (const face of s > 0 ? [[a, b, q], [a, q, p]] : [[b, a, p], [b, p, q]]) most = Math.max(most, (over(face, x, y) ?? -Infinity) - ground(x, y));
      }
    }
    return most;
  }
  /** One piece of a track above the ground: a steel bridge between stone walls where it is open below, else a bank of earth. */
  function track(body, sides, grass, d, k, at) {
    const deep = DEPTH.rail, open = d.open[k] && d.open[k + 1], [ux, uy] = d.dir[k];
    body.quad(at(k, d.left, 0.03), at(k, -d.right, 0.03), at(k + 1, -d.right, 0.03), at(k + 1, d.left, 0.03), tint.ballast);
    for (const [edge, s] of [[d.left, 1], [d.right, -1]]) {
      if (beside(d, k + 0.5, s * edge)) continue; // the next track carries on from here
      const a = at(k, s * edge), b = at(k + 1, s * edge);
      if (!open) {
        const p = toe(d, k, s), q = toe(d, k + 1, s);
        const face = (sheet, a, b, c, e, color, axis) => sheet.quad(...(s > 0 ? [a, b, c, e] : [b, a, e, c]), color, axis);
        // Cut short by a street, a bank is a stone wall.
        const steep = [[a, p], [b, q]].some(([e, t]) => e[2] - t[3] > 1.5 && Math.hypot(e[0] - t[0], e[1] - t[1]) < (e[2] - t[3]) * 0.6);
        face(steep ? sides : grass, up(a, 0.03), up(b, 0.03), q, p, steep ? tint.stone : tint.grass, [ux, uy]);
        if (p[2] - p[3] > 0.5 || q[2] - q[3] > 0.5) face(sides, p, q, [q[0], q[1], q[3] - 1], [p[0], p[1], p[3] - 1], tint.stone);
        continue;
      }
      // A plate girder: its web, a flange along the top and the foot, and ribs.
      sides.quad(up(a, -deep), up(a, 1), up(b, 1), up(b, -deep), tint.girder);
      for (const h of [1.1, 0.3 - deep]) body.bar(at(k, s * edge, h), at(k + 1, s * edge, h), 1.1, 0.22, tint.girder);
      for (const t of [0.25, 0.75]) body.post(at(k + t, s * (edge + 0.12), 1), at(k + t, s * edge, -deep)[2], 0.3, tint.girder, [ux, uy], 0.18);
    }
    if (!open) return;
    body.quad(at(k, d.left, -deep), at(k + 1, d.left, -deep), at(k + 1, -d.right, -deep), at(k, -d.right, -deep), tint.under);
    for (const [end, other] of [[k, k - 1], [k + 1, k + 1]]) {
      if (other >= 0 && other < d.n - 1 && d.open[other] && d.open[other + 1]) continue;
      const foot = p => [p[0], p[1], Math.min(p[2], ground(p[0], p[1])) - 1], l = at(end, d.left, 0.03), r = at(end, -d.right, 0.03), m = at(end, 0, 0.03);
      sides.quad(foot(l), l, m, foot(m), tint.stone);
      sides.quad(foot(m), m, r, foot(r), tint.stone);
      // The wall runs on beside the bank, down with its slope, under a coping.
      for (const [edge, s] of [[d.left, 1], [d.right, -1]]) {
        if (beside(d, end, s * edge)) continue;
        const a = at(end, s * edge, 0.4), t = toe(d, end, s), b = [t[0], t[1], t[2] + 0.4];
        sides.quad(foot(a), a, b, foot(b), tint.stone);
        body.bar(up(a, 0.25), up(b, 0.25), 1.4, 0.6, tint.coping);
        body.post(up(b, 0.25), b[2] - 1.5, 1.4, tint.coping, [ux, uy], 1.4);
      }
    }
  }

  // Yellow down the middle of a two-way street, white between lanes and at the edges of a highway. As on the streets beside it (lanePaint in
  // streets.mjs), there is no line between lanes where OpenStreetMap does not give their number, or a line would begin and end with the bridge.
  function paint(body, d, k, at, half, highway, lift) {
    const t = d.tags, main = /^(motorway|trunk|primary|secondary|tertiary)/.test(t.highway || "");
    if (!main) return;
    const stripe = (off, c) => body.quad(at(k, off + 0.17, lift), at(k, off - 0.17, lift), at(k + 1, off - 0.17, lift), at(k + 1, off + 0.17, lift), c);
    const oneway = t.oneway === "yes" || t.highway === "motorway", lanes = lanesOf(t);
    if (!oneway && lanes > 1) for (const s of [-0.3, 0.3]) stripe(s, tint.yellow);
    if (k % 4 === 0) for (let i = 1; i < lanes; i++) if (oneway || i !== lanes / 2) stripe(half - (2 * half * i) / lanes, tint.white);
    if (highway) for (const s of [-1, 1]) stripe(s * (half - 1), s > 0 && oneway ? tint.yellow : tint.white);
  }

  const esc = s => String(s).replace(/[&<>"]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"}[c]));
  function card(d) {
    const top = Math.max(...d.air), name = d.name || (d.kind === "path" ? "Footbridge" : "Bridge");
    if (d.kind === "rail") return `<h2>${d.name ? "Railway over " + esc(d.name) : "Railway bank"}</h2><dl><dt>Height</dt><dd>${d.year ? `up to ${Math.round(top)} ft above the ground as drawn, from the ${esc(data.decks.sources[d.year])}`
      : `not measured. It is drawn as ${esc(data.decks.sources[""])}, up to ${Math.round(top)} ft above the ground below`}</dd><dt>Place</dt><dd>City of Charlottesville rail line</dd></dl>` +
      (ctx.state.mode === "geometry" ? "" : `<p class="small illus">${d.name ? "The steel, the stone walls, the banks" : "The bank"} and the track are drawn.</p>`);
    if (d.join) return `<h2>${esc(name)}</h2><p>This street comes up to a bridge here. The ground survey leaves the slope out, so the slope is estimated as a straight line. It is not a record.</p>`;
    return `<h2>${esc(name)}${d.name && !/bridge/i.test(name) ? ", bridge" : ""}</h2><dl><dt>Height</dt><dd>${d.year ? `up to ${Math.round(top)} ft above the ground below, from the ${esc(data.decks.sources[d.year])}`
      : `not measured. It is drawn as ${esc(data.decks.sources[""])}, up to ${Math.round(top)} ft above the ground below`}</dd>` +
      `<dt>Place</dt><dd>OpenStreetMap</dd><dt>Width</dt><dd>${d.city ? "City of Charlottesville bridge outline" : "not recorded; drawn from the kind of street or path"}</dd></dl>` +
      (ctx.state.mode === "geometry" ? "" : `<p class="small illus">The thickness, sides, rails, piers and paint are drawn.</p>`);
  }

  /** The parts of each deck whose middle lies in this tile. */
  function tile(t) {
    if (!data.decks) return null;
    const group = new THREE.Group(), x0 = t.i * TILE_FT, y0 = t.j * TILE_FT;
    for (const d of data.decks.list) {
      if (!shown(d) || d.box[0] > x0 + TILE_FT || d.box[2] < x0 || d.box[1] > y0 + TILE_FT || d.box[3] < y0) continue;
      const stations = [];
      for (let k = 0; k < d.n - 1; k++) {
        const x = (d.p[2 * k] + d.p[2 * k + 2]) / 2, y = (d.p[2 * k + 1] + d.p[2 * k + 3]) / 2;
        if (Math.floor(x / TILE_FT) === t.i && Math.floor(y / TILE_FT) === t.j) stations.push(k);
      }
      if (stations.length) group.add(draw(d, stations));
    }
    return group.children.length ? group : null;
  }

  for (const event of ["layers", "whole"]) ctx.on(event, () => (pieces = new Map(), lines = null));
  return {tile, at, railed, level, stand, rail, underBank, keep, may, cuts};
}
