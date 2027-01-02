// The air over the city, for anything that flies there (drone.mjs, and the jet pack to come): what is solid, how low and how near it may
// come, where the map ends, and what the far ground looks like from above.
//
// Interface: createAir(ctx, roofMap) -> {spot(x, y), floor(x, y, z), update(x, y), covers(x, y), inside(x, y), wet(x, y)}
//   spot(x, y)      {land, column(z)}: the ground, and at height z the lowest and highest that a flyer may be: {floor, ceiling, solid}
//   floor(x, y, z)  the height of what is right below: the ground, a bridge or a roof
import {TILE_FT, tileKey, tileOf} from "./geo.mjs";
import {goals} from "./stadium.mjs";

// Nothing flies lower over the ground, a bridge or a roof than the eyes of a person who stands there, or nearer to a wall.
export const LOW_FT = 5.5, SIDE_FT = 2.5;
const STATION_FT = 10, EDGE_FT = 1500, UNDER_FT = 6, HALL_FT = 1.5; // ft kept from the end of the ground, and from the top of a bridge down to the air below it, and from the underside of a bridge between buildings

/**
 * The lowest and highest place at height z, of `decks` (heights) over the ground at `land` and a roof at `top`. Heights are feet.
 * `posts` [[foot, head]] are solid between those heights: the piers under a deck. `halls` [[under, roof]] are bridges between buildings.
 */
export function layers(land, decks, top, z, posts = [], halls = []) {
  let floor = land, ceiling = Infinity;
  for (const [under, roof] of halls) {
    if (z >= roof + LOW_FT - 0.5) floor = Math.max(floor, roof);
    else if (z < under - HALL_FT) ceiling = Math.min(ceiling, under - HALL_FT);
    else return {floor, ceiling, solid: true};
  }
  for (const [foot, head] of posts) {
    if (z > foot && z < head) return {floor, ceiling, solid: true};
    if (z <= foot) ceiling = Math.min(ceiling, foot);
  }
  for (const d of [...decks].sort((a, b) => a - b)) {
    if (z >= d - UNDER_FT / 2) floor = Math.max(floor, d);
    else {
      ceiling = Math.min(ceiling, d - UNDER_FT);
      break;
    }
  }
  if (ceiling - floor < LOW_FT + 1) return {floor, ceiling, solid: true}; // too low to fly under
  if (top <= floor + 1) return {floor, ceiling, solid: false};
  // Within half a foot of the lowest height over a roof is over it. Below that is the building.
  return z >= top + LOW_FT - 0.5 ? {floor: top, ceiling, solid: false} : {floor, ceiling, solid: true};
}

const TALL_FT = 6.2, STEP_FT = 2, ROOM_FT = 1.2; // a person: with a helmet, the highest step, and from the middle to the side

/**
 * The same for a person whose feet are at z. `rim` is the highest roof or wall within ROOM_FT of them, `top` the roof right under them.
 * `over` is how far the rim stands above a step: more than nothing is a wall, or a roof too steep to walk up.
 */
export function footing(land, decks, top, rim, z, posts = [], halls = []) {
  let floor = land, ceiling = Infinity, solid = false;
  for (const [under, roof] of halls) {
    if (z >= roof - STEP_FT) floor = Math.max(floor, roof);
    else if (z + TALL_FT < under) ceiling = Math.min(ceiling, under - TALL_FT);
    else solid = true;
  }
  for (const [foot, head] of posts) {
    if (z >= head - 0.5) floor = Math.max(floor, head === Infinity ? -Infinity : head);
    else if (z + TALL_FT > foot) solid = true;
    else ceiling = Math.min(ceiling, foot - TALL_FT);
  }
  for (const d of [...decks].sort((a, b) => a - b)) {
    if (z >= d - STEP_FT) floor = Math.max(floor, d);
    else {
      ceiling = Math.min(ceiling, d - UNDER_FT + 1 - TALL_FT);
      break;
    }
  }
  if (ceiling < floor) solid = true; // too low to stand under
  if (top > z + STEP_FT) solid = true;
  else if (top > floor) floor = top;
  return {floor, ceiling, over: rim - z - STEP_FT, solid};
}

/** What stands under a deck near a place on it (as draw in decks.mjs has it): [[foot, head]] of a pier's beam or of one of its posts. */
export function piersAt({d, z, k, off}) {
  const out = [], wide = d.left + d.right - 3, n = Math.max(1, Math.round(wide / 16)), deep = 4;
  for (const s of d.piers) {
    const far = Math.abs(k - s / 10) * STATION_FT;
    if (far > 1.6 + SIDE_FT) continue;
    out.push([z - deep - 2.6 - 1.5, z - deep]);
    for (let c = 0; c < n; c++) if (Math.abs(off - (d.left - 1.5 - wide * (c + 0.5) / n)) < 1.4 + SIDE_FT) out.push([-Infinity, z - deep]);
  }
  return out;
}

/** The rail or barrier along the edge of a deck, and the side of the deck under it, for a person near it: [[foot, head]] or nothing. */
export function railAt({d, z, off, open}) {
  const inset = d.kind === "rail" ? 0 : 0.5, left = Math.abs(d.left - inset - off), right = Math.abs(d.right - inset + off), walk = d.walks?.[left < right ? 0 : 1];
  if (Math.min(left, right) > 0.8) return [];
  return [[open ? z - UNDER_FT + 1 : -Infinity, z + (d.kind === "rail" ? (open ? 1.1 : 0.05) : walk ? 4 : d.kind === "path" ? 3.6 : 2.7)]]; // as decks.mjs draws them
}

/**
 * The top edges of all upright faces of a group, as lines. Seen from right above, a thin wall, a rail or a parapet has no width at all
 * and is missing in the picture of the roofs. A line is always drawn. With `ground`, of a bridge, only the walls and piers that stand on it count:
 * what hangs over a street is not in the way of somebody below.
 */
function ridges(THREE, group, ground) {
  const out = [], v = [0, 1, 2].map(() => new THREE.Vector3()), a = new THREE.Vector3(), b = new THREE.Vector3();
  group.updateWorldMatrix(true, true);
  group.traverse(o => {
    if (!o.isMesh || o.isInstancedMesh || !o.visible || !o.geometry.attributes.position?.array) return;
    const {position} = o.geometry.attributes, {index, drawRange} = o.geometry, count = Math.min(index ? index.count : position.count, drawRange.count);
    for (let i = 0; i + 2 < count; i += 3) {
      for (let k = 0; k < 3; k++) v[k].fromBufferAttribute(position, index ? index.getX(i + k) : i + k).applyMatrix4(o.matrixWorld);
      a.subVectors(v[1], v[0]).cross(b.subVectors(v[2], v[0]));
      if (a.y * a.y > 0.04 * a.lengthSq()) continue;
      const low = v[0].y <= v[1].y && v[0].y <= v[2].y ? 0 : v[1].y <= v[2].y ? 1 : 2, p = v[(low + 1) % 3], q = v[(low + 2) % 3];
      if (ground && v[low].y > ground(v[low].x, -v[low].z) + 1) continue;
      out.push(p.x, p.y, p.z, q.x, q.y, q.z);
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(out), 3));
  const lines = new THREE.LineSegments(geometry);
  lines.frustumCulled = false;
  return lines;
}

/** Whether a point is inside a ring of points, or within `more` ft of it. */
export function near(ring, x, y, more = 0) {
  let odd = false;
  for (let k = 0, e = ring.length - 1; k < ring.length; e = k++) {
    const [ax, ay] = ring[k], [bx, by] = ring[e], dx = bx - ax, dy = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    if (more && Math.hypot(x - ax - dx * t, y - ay - dy * t) <= more) return true;
    if (ay > y !== by > y && x < ax + dx * (y - ay) / (by - ay)) odd = !odd;
  }
  return odd;
}

export function createAir(ctx, roofMap, {person = false} = {}) {
  const {data, W} = ctx, roofs = roofMap(ctx.renderer, {size: person ? 1024 : 512}); // squares of 1.25 ft, so that a light mast is found too, and of 0.6 ft for feet at the edge of a roof
  const known = new Set(data.manifest.tiles.map(t => tileKey(...t.tile)));
  const lines = new Map(); // by group: what ridges() made of it
  let key = 0, porch = 0, more = false;
  const since = new Map(); // by tile: the picture of the roofs that is the first to have it
  ctx.on("tile", t => since.set(t, ++key));
  ctx.on("untile", t => (since.delete(t), key++));
  ctx.on("block", b => b?.relief && (porch = ++key)); // porches and steps, which are drawn only near the camera
  const around = [-SIDE_FT, -SIDE_FT / 2, 0, SIDE_FT / 2, SIDE_FT], square = around.flatMap(dx => around.map(dy => [dx, dy]));

  const land = (x, y) => data.terrain.surface(x, y);
  let waters = null, watersOf = null;
  /** Whether a point lies in mapped water. */
  function wet(x, y) {
    const px = x * 10, py = y * 10;
    if (watersOf !== data.streets.water) waters = (watersOf = data.streets.water).map(poly => {
      const rings = Array.isArray(poly[0]) ? poly : [poly], box = [Infinity, Infinity, -Infinity, -Infinity];
      for (const r of rings) for (let k = 0; k < r.length; k += 2) (box[0] = Math.min(box[0], r[k])), (box[1] = Math.min(box[1], r[k + 1])), (box[2] = Math.max(box[2], r[k])), (box[3] = Math.max(box[3], r[k + 1]));
      return {rings, box};
    });
    return waters.some(({rings, box}) => {
      if (px < box[0] || py < box[1] || px > box[2] || py > box[3]) return false;
      let odd = false;
      for (const r of rings)
        for (let k = 0, e = r.length - 2; k < r.length; e = k, k += 2)
          if (r[k + 1] > py !== r[e + 1] > py && px < r[k] + (r[e] - r[k]) * (py - r[k + 1]) / (r[e + 1] - r[k + 1])) odd = !odd;
      return odd;
    });
  }
  // Bridges between buildings (skywalks.mjs): people and cars pass under them, and so does a flyer.
  const halls = [...(data.skywalks?.bridges.values() || [])].flat().flatMap(({outline, under, roof}) => outline.map(([ring]) => {
    const p = Array.from({length: ring.length / 2}, (_, k) => [ring[2 * k] / 10, ring[2 * k + 1] / 10]), xs = p.map(q => q[0]), ys = p.map(q => q[1]);
    return {p, under, roof, x0: Math.min(...xs) - HALL_FT, x1: Math.max(...xs) + HALL_FT, y0: Math.min(...ys) - HALL_FT, y1: Math.max(...ys) + HALL_FT};
  }));
  /** The one over a point, or within HALL_FT of it, for the picture of the roofs is made of squares. */
  const hallAt = (x, y) => halls.find(h => x > h.x0 && x < h.x1 && y > h.y0 && y < h.y1 && near(h.p, x, y, HALL_FT));

  // Things too thin for the picture of the roofs. The ones in the buildings are the goal posts of the stadium; lamps, wires and trees do not stop a flyer.
  const sticks = goals().map(([ax, ay, bx, by, head]) => ({head, ring: [[ax, ay], [bx, by]], x: (ax + bx) / 2, y: (ay + by) / 2}));

  const beside = Array.from({length: 8}, (_, k) => [ROOM_FT * Math.sin(k * Math.PI / 4), ROOM_FT * Math.cos(k * Math.PI / 4)]);

  const edge = [[0.35, 0], [-0.35, 0], [0, 0.35], [0, -0.35]];

  function at(x, y, person = false) {
    const low = land(x, y), bridges = ctx.get("decks"), decks = [], posts = [], over = new Map();
    let under = low + bridges.underBank(x, y), top = -Infinity; // a bank is ground
    for (const h of bridges.at(x, y, person ? ROOM_FT : SIDE_FT)) {
      if (!h.open) under = !person || (h.off < h.d.left && h.off > -h.d.right) ? Math.max(under, h.z) : under;
      else {
        if (!person || (h.off < h.d.left && h.off > -h.d.right)) decks.push(h.z);
        if (ctx.state.mode !== "geometry") posts.push(...piersAt(h));
      }
      if (person && ctx.state.mode !== "geometry" && bridges.railed(h)) posts.push(...railAt(h));
    }
    // The highest roof within SIDE_FT, so that nothing comes nearer to a wall than that.
    for (const [dx, dy] of person ? beside : square) {
      const high = roofs.top(x + dx, y + dy), hall = high > -Infinity && halls.length ? hallAt(x + dx, y + dy) : null;
      if (hall && high < hall.roof + 3) over.set(hall, [hall.under, hall.roof]);
      else top = Math.max(top, high);
    }
    if (ctx.state.mode !== "geometry") for (const t of sticks) if (Math.abs(x - t.x) < 15 && Math.abs(y - t.y) < 15 && near(t.ring, x, y, SIDE_FT)) top = Math.max(top, t.head);
    return {low, under, decks, posts, halls: [...over.values()], top};
  }
  return {
    spot(x, y) {
      const s = at(x, y);
      return {land: s.low, column(z) {
        const c = layers(s.under, s.decks, s.top, z, s.posts, s.halls);
        return {...c, floor: c.floor + LOW_FT - 0.4}; // 0.4: from the middle of a drone to its feet (GEAR in viewer/drone.mjs)
      }};
    },
    /** The same for a person on their feet (the jet pack): see footing. */
    body(x, y) {
      const s = at(x, y, true);
      let top = roofs.slope(x, y);
      for (const [dx, dy] of edge) { // at the very edge of a roof there is still a foot on it
        const high = roofs.top(x + dx, y + dy);
        if (high > top + 1) top = high;
      }
      if (s.halls.length) top = s.top;
      let water = null;
      return {land: s.low, column: z => {
        const c = footing(s.under, s.decks, top, Math.max(s.top, top), z, s.posts, s.halls);
        return c.floor < s.low + 0.5 && (water ??= wet(x, y)) ? {...c, wet: true} : c;
      }};
    },
    floor(x, y, z) {
      const s = at(x, y);
      return layers(s.under, s.decks, s.halls.length ? s.top : roofs.top(x, y), z, [], s.halls).floor;
    },
    /** Measures the roofs round a point again when it has moved on, or when a building has come. */
    update(x, y) {
      const [i, j] = tileOf(x, y), groups = [], bridges = [];
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
        const {buildings, decks} = W.tiles.get(tileKey(i + a, j + b))?.parts || {};
        if (buildings) groups.push(buildings);
        if (decks) bridges.push(decks);
      }
      const porches = ctx.get("buildings").near3d();
      if (porches) groups.push(porches);
      if (person) {
        // The lines of one more tile in each frame, those of the porches whenever they change.
        for (const [g] of lines) if (!groups.includes(g) && !bridges.includes(g)) (lines.get(g).geometry.dispose(), lines.delete(g));
        const next = [...groups, ...bridges].find(g => !lines.has(g) || (g === porches && lines.get(g).porch !== porch));
        more = !!next;
        if (next) {
          lines.get(next)?.geometry.dispose();
          lines.set(next, Object.assign(ridges(ctx.THREE, next, bridges.includes(next) ? land : null), {porch, since: ++key}));
        }
        groups.push(...lines.values());
      }
      roofs.update(groups, x, y, key);
    },
    /** Whether what stands at a point is known: its tile is drawn and its roofs are measured. */
    covers(x, y) {
      const k = tileKey(...tileOf(x, y)), {buildings} = W.tiles.get(k)?.parts || {};
      if (!roofs.covers(x, y)) return false;
      if (!W.tiles.has(k)) return !known.has(k);
      return Math.max(since.get(k) || 0, person && buildings ? lines.get(buildings)?.since ?? Infinity : 0) <= roofs.key;
    },
    /** Whether the picture of the roofs has everything that is drawn now, for the checks. */
    fresh: () => !more && roofs.key === key,
    roofs: (x, y) => roofs.top(x, y), // for the checks
    /** Whether the map goes on here. */
    inside(x, y) {
      const b = data.terrain.bounds, [i, j] = tileOf(x, y);
      if (x < b.west + EDGE_FT || x > b.east - EDGE_FT || y < b.south + EDGE_FT || y > b.north - EDGE_FT) return false;
      for (let a = -1; a <= 1; a++) for (let c = -1; c <= 1; c++) if (known.has(tileKey(i + a, j + c))) return true;
      return false;
    },
    wet,
  };
}

const SHEET = 16; // tiles each way that the picture of the far ground covers

/**
 * The streets, parks and water farther off than the tiles reach, painted as one picture on the distant ground (distance.mjs).
 * From the street nobody sees that far down. frame(x, y) paints a few tiles at a time and starts anew when the flyer has moved on.
 */
export function farPicture(ctx) {
  const {THREE} = ctx, res = ctx.phone() ? 64 : 128, paint = ctx.get("ground").paint, far = ctx.get("distance").air;
  const sheet = () => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = SHEET * res;
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    return {canvas, map, pen: canvas.getContext("2d")};
  };
  const tile = document.createElement("canvas"), pen = tile.getContext("2d");
  tile.width = tile.height = res;
  let now = sheet(), next = sheet(), at = null, job = null, mode = "";
  return {
    frame(x, y) {
      const [i, j] = tileOf(x, y);
      if (ctx.state.mode !== "illustrated") return void (far.on.value = 0);
      if (!job && (!at || mode !== ctx.state.mode || Math.hypot(i - at[0], j - at[1]) > 3)) job = {i, j, n: 0};
      if (!job) return;
      const west = job.i - SHEET / 2, south = job.j - SHEET / 2, until = performance.now() + 2;
      do {
        const a = job.n % SHEET, b = Math.floor(job.n / SHEET);
        paint(pen, res, west + a, south + b);
        next.pen.drawImage(tile, a * res, (SHEET - 1 - b) * res);
      } while (++job.n < SHEET * SHEET && performance.now() < until);
      if (job.n < SHEET * SHEET) return;
      next.map.needsUpdate = true;
      far.map.value = next.map;
      far.box.value.set(west * TILE_FT, south * TILE_FT, SHEET * TILE_FT);
      far.on.value = 1;
      [now, next, at, mode, job] = [next, now, [job.i, job.j], ctx.state.mode, null];
    },
    dispose() {
      far.on.value = 0;
      far.map.value = null;
      for (const s of [now, next]) s.map.dispose();
    },
  };
}
