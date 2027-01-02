// The edge of the pavement, from the City's outline of its streets (data/city/roads.json, cut into squares of 250 ft by
// build/road_edges.py, a record). Inside the outline the ground draws it in place of a middle line widened to a guess;
// a street that is not in it, such as a private drive or a street in the county, is still widened. Pure: no three.js, no DOM.
//
// Along each edge something is drawn (illustration):
//   kerbs      where a City sidewalk lies behind a strip of grass, a stone kerb. Where the sidewalk touches the
//              road, the kerb is the sidewalk's own (streets.mjs).
//   drops      the same at a driveway, but low.
//   verges     the grass between that kerb and the sidewalk.
//   mouths     asphalt across the last few feet to a mapped driveway or parking lot that stops short of the road.
//   shoulders  elsewhere, ground that rises gently from the road.
import {edgeGrid, ringArea} from "./streets.mjs";

const CELL = 2500; // tenths of a foot, the squares the outline was cut into
const PART = 80, VERGE = 120, SHOULDER = 50, MOUTH = [15, 30, 45, 60];

/** Triangles joined into convex pieces (Hertel and Mehlhorn), so a road cuts the lawns beside it with few cuts. */
export function convexPieces(triangles) {
  const rings = triangles.map(t => (ringArea(t) < 0 ? [t[4], t[5], t[2], t[3], t[0], t[1]] : t.slice())).filter(t => ringArea(t) > 1);
  const owner = new Map(), key = (ax, ay, bx, by) => ax + "," + ay + "|" + bx + "," + by;
  rings.forEach((r, i) => {
    for (let k = 0; k < r.length; k += 2) owner.set(key(r[k], r[k + 1], r[(k + 2) % r.length], r[(k + 3) % r.length]), i);
  });
  const convexAt = (r, k) => {
    const n = r.length, a = (k + n - 2) % n, b = k % n, c = (k + 2) % n;
    return (r[b] - r[a]) * (r[c + 1] - r[b + 1]) - (r[b + 1] - r[a + 1]) * (r[c] - r[b]) >= 0;
  };
  for (let i = 0; i < rings.length; i++) {
    for (let k = 0; rings[i] && k < rings[i].length;) {
      const r = rings[i], n = r.length, [ax, ay, bx, by] = [r[k], r[k + 1], r[(k + 2) % n], r[(k + 3) % n]], j = owner.get(key(bx, by, ax, ay));
      if (j === undefined || j === i || !rings[j]) {
        k += 2;
        continue;
      }
      // r runs a to b; the other runs b to a. Joined: b round r to a, then on round the other to b.
      const o = rings[j], turn = (ring, x, y) => {
        for (let q = 0; q < ring.length; q += 2) if (ring[q] === x && ring[q + 1] === y) return [...ring.slice(q), ...ring.slice(0, q)];
      };
      const joined = [...turn(r, bx, by), ...turn(o, ax, ay).slice(2, -2)];
      if (!convexAt(joined, 0) || !convexAt(joined, n - 2)) {
        k += 2;
        continue;
      }
      rings[i] = joined;
      rings[j] = null;
      for (let q = 0; q < joined.length; q += 2) owner.set(key(joined[q], joined[q + 1], joined[(q + 2) % joined.length], joined[(q + 3) % joined.length]), i);
      k = 0;
    }
  }
  return rings.filter(Boolean);
}

const seam = (ax, ay, bx, by) => (ax === bx && ax % CELL === 0) || (ay === by && ay % CELL === 0);
const boxOf = r => {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (let k = 0; k < r.length; k += 2) (b[0] = Math.min(b[0], r[k])), (b[1] = Math.min(b[1], r[k + 1])), (b[2] = Math.max(b[2], r[k])), (b[3] = Math.max(b[3], r[k + 1]));
  return b;
};

/** The road surface of the loaded tiles. `triangles(ring, holes)` gives flat triangles, in tenths of a foot. */
export function roadSurface(triangles) {
  const tiles = new Map();
  let grid = null, version = 0;
  const all = () => [...tiles.values()].flat();
  const near = (x, y, r) => all().filter(({box: b}) => b[0] < (x + r) * 10 && b[2] > (x - r) * 10 && b[1] < (y + r) * 10 && b[3] > (y - r) * 10);
  const within = (x, y) => (grid ??= edgeGrid(all().map(p => p.g))).within(x, y) >= 0;
  return {
    set(key, features) {
      tiles.set(key, features.map(f => ({g: f.g, box: boxOf(f.g[0])})));
      grid = null;
      version++;
    },
    drop(key) {
      if (tiles.delete(key)) (grid = null), version++;
    },
    version: () => version,
    /** Whether a street of one tile comes within r feet of a point. */
    reaches: (key, x, y, r) => (tiles.get(key) || []).some(({box: b}) => b[0] < (x + r) * 10 && b[2] > (x - r) * 10 && b[1] < (y + r) * 10 && b[3] > (y - r) * 10),
    within,
    /** The outline round a point in feet, as convex polygons. */
    pieces: (x, y, r) => near(x, y, r).flatMap(p => (p.pieces ??= convexPieces(triangles(p.g[0], p.g.slice(1))).map(q => [q]))),
    /** Whether a widened piece of a street (streets.mjs fitRoad: a quad across it, or a round joint) is inside the outline. */
    covers([q]) {
      if (q.length === 8) return within((q[0] + q[2]) / 2, (q[1] + q[3]) / 2) && within((q[4] + q[6]) / 2, (q[5] + q[7]) / 2);
      let x = 0, y = 0;
      for (let k = 0; k < q.length; k += 2) (x += q[k]), (y += q[k + 1]);
      return within((2 * x) / q.length, (2 * y) / q.length);
    },
    /**
     * What is drawn along the edges round a point: {kerbs, drops} as flat lines (drops where a driveway or a lot is behind), {verges} as polygons, and {shoulders, mouths} as
     * [ax, ay, bx, by, cx, cy, dx, dy] with a and b on the road. `walks` is the edgeGrid of the City's sidewalks and
     * `paved(x, y)` says whether a driveway or a parking lot is there.
     */
    edges(x, y, r, walks, paved) {
      const out = {kerbs: [], drops: [], verges: [], shoulders: [], mouths: []};
      for (const {g} of near(x, y, r)) for (const [h, ring] of g.entries()) {
        const n = ring.length, sign = (ringArea(ring) > 0) === (h === 0) ? 1 : -1;
        let run = null, kind = null, last = null;
        const end = () => (run && out[kind].push(run), (run = kind = null));
        for (let k = 0; k < n; k += 2) {
          const [ax, ay, bx, by] = [ring[k], ring[k + 1], ring[(k + 2) % n], ring[(k + 3) % n]], len = Math.hypot(bx - ax, by - ay);
          if (seam(ax, ay, bx, by) || len < 1) {
            if (len >= 1) end(), (last = null);
            continue;
          }
          const nx = (sign * (by - ay)) / len, ny = (-sign * (bx - ax)) / len, parts = Math.ceil(len / PART); // outward
          for (let i = 0; i < parts; i++) {
            const at = t => [ax + (bx - ax) * t, ay + (by - ay) * t], [px, py] = at(i / parts), [qx, qy] = at((i + 1) / parts), [mx, my] = at((i + 0.5) / parts);
            const to = d => [mx + nx * d, my + ny * d];
            let now = null, depth = SHOULDER;
            if (!walks || walks.within(...to(8)) < 0) {
              const d = walks ? walks.ray(...to(3), nx, ny, VERGE) : Infinity;
              const way = MOUTH.find(m => m < d && paved(...to(m)));
              now = d < Infinity ? (way ? "drops" : "kerbs") : way ? "mouths" : "shoulders";
              if (way) depth = way + 15; // well onto the lot or driveway, whose edge does not run quite along the street
              else if (d < Infinity) depth = d + 5;
            }
            const line = now === "kerbs" || now === "drops" ? now : null, e = [px + nx * depth, py + ny * depth, qx + nx * depth, qy + ny * depth];
            if (line !== kind) end();
            if (line) {
              if (!run) (run = [px, py]), (kind = line);
              run.push(qx, qy);
            }
            if (now) {
              // Anticlockwise, with the first two points on the road.
              const lay = (ax, ay, bx, by, cx, cy, dx, dy) => {
                const q = [ax, ay, bx, by, cx, cy, dx, dy].map(Math.round), turned = ringArea(q) < 0 ? [q[2], q[3], q[0], q[1], q[6], q[7], q[4], q[5]] : q;
                now === "kerbs" ? out.verges.push([turned]) : out[now === "drops" ? "mouths" : now].push(turned);
              };
              lay(px, py, qx, qy, e[2], e[3], e[0], e[1]);
              // The wedge at an outer corner.
              if (last && last.now === now && last.nx * ny - last.ny * nx > 0.02 === sign > 0 && last.nx * nx + last.ny * ny < 0.9998) lay(px, py, px, py, e[0], e[1], last.x, last.y);
            }
            last = now && {now, nx, ny, x: e[2], y: e[3]};
          }
        }
        end();
      }
      for (const k of ["kerbs", "drops"]) out[k] = out[k].map(l => l.map(Math.round));
      return out;
    },
    /** A line without its stretches along a strip of grass, where the kerb stands at the road instead. */
    atRoad(line) {
      const out = [];
      let run = null;
      for (let k = 2; k < line.length; k += 2) {
        const [ax, ay, bx, by] = [line[k - 2], line[k - 1], line[k], line[k + 1]], len = Math.hypot(bx - ax, by - ay) || 1, nx = -(by - ay) / len, ny = (bx - ax) / len;
        const mx = (ax + bx) / 2, my = (ay + by) / 2, side = d => within(mx + nx * d, my + ny * d) || within(mx - nx * d, my - ny * d);
        const back = !side(12) && [30, 50, 70, 90, 110, 130].some(side);
        if (back) run = null;
        else if (run) run.push(bx, by);
        else out.push((run = [ax, ay, bx, by]));
      }
      return out;
    },
  };
}

/** How far the road's edge is from the middle line, in feet, `s` feet along a line of data/walk/road-sides.json, or 0
 * where it is not known. side: 1 to the right of the line, -1 to the left. */
export function sideAt(sides, s, side, step = 40) {
  if (!sides) return 0;
  const n = sides.length / 2, k = Math.max(0, Math.min(n - 1, Math.floor(s / step)));
  return sides[2 * k + (side > 0 ? 1 : 0)] / 2;
}
