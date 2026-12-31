// How far it is on foot from a home to the nearest bus stop, park and school, along the streets and paths
// OpenStreetMap maps. The walk's own layers make the graph. Lines meet only where they share a point, so a path under
// a bridge does not join it. No browser is needed (tools/near.test.mjs).
//
// Interface: createNear(lines, {stops, parks, schools}) -> {from(x, y) -> {stop, park, school}}, feet in and out.
//   lines    [x, y, x, y, ...] in tenths of a foot
//   stops    [{name, x, y}] in feet
//   parks, schools  [{name, rings: [[x, y, ...]]}] in tenths of a foot; a ring of one point is a point
//   each answer is {name, ft}, or null when no mapped way reaches one
const STEP = 40;   // ft: longer pieces are split, so a street alongside a park has points along its edge
const CELL = 200;  // ft
const EDGE = 60;   // ft: a mapped way this close to a park's or school's outline reaches it
const FAR = 300;   // ft: the farthest a stop, an outline or a home may be from a mapped way

/** The lines of the walk's layers that a person on foot may use. */
export function walkLines(layers) {
  const out = [], flat = g => (!g.length ? [] : typeof g[0] === "number" ? [g] : g.flatMap(flat));
  for (const key of ["osm:streets", "osm:paths", "osm:sidewalks", "osm:crossings", "osm:crossings-line"])
    for (const f of layers[key] || []) {
      const t = f.tags || {};
      if (f.kind !== "line" || /^(motorway|motorway_link|construction|proposed)$/.test(t.highway) || /^(no|private)$/.test(t.foot || t.access)) continue;
      out.push(...flat(f.g));
    }
  return out;
}

function inside(x, y, r) {
  let hit = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2)
    if (r[i + 1] > y !== r[j + 1] > y && x < ((r[j] - r[i]) * (y - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) hit = !hit;
  return hit;
}
function toSegment(x, y, ax, ay, bx, by) {
  const ux = bx - ax, uy = by - ay, l2 = ux * ux + uy * uy, t = l2 ? Math.max(0, Math.min(1, ((x - ax) * ux + (y - ay) * uy) / l2)) : 0;
  return {t, d: Math.hypot(ax + ux * t - x, ay + uy * t - y)};
}

export function createNear(lines, {stops, parks, schools}) {
  const X = [], Y = [], next = [], ids = new Map(), grid = new Map(), ends = [];
  const node = (x, y) => {
    const key = Math.round(x * 10) + "," + Math.round(y * 10);
    let n = ids.get(key);
    if (n === undefined) {
      ids.set(key, (n = X.length));
      X.push(x);
      Y.push(y);
      next.push([]);
    }
    return n;
  };
  for (const line of lines)
    for (let k = 2; k < line.length; k += 2) {
      const ax = line[k - 2] / 10, ay = line[k - 1] / 10, bx = line[k] / 10, by = line[k + 1] / 10, len = Math.hypot(bx - ax, by - ay);
      const steps = Math.max(1, Math.ceil(len / STEP));
      let a = node(ax, ay);
      for (let s = 1; s <= steps; s++) {
        const b = s === steps ? node(bx, by) : node(ax + ((bx - ax) * s) / steps, ay + ((by - ay) * s) / steps);
        if (a === b) continue;
        next[a].push(b, len / steps);
        next[b].push(a, len / steps);
        const e = ends.push([a, b]) - 1, key = Math.floor((X[a] + X[b]) / 2 / CELL) + "," + Math.floor((Y[a] + Y[b]) / 2 / CELL);
        if (!grid.has(key)) grid.set(key, []);
        grid.get(key).push(e);
        a = b;
      }
    }

  /** The piece of a mapped way nearest to a point, within FAR ft: {a, b, da, db, d} or null. */
  function snap(x, y) {
    let best = null;
    const reach = Math.ceil(FAR / CELL) + 1, cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
    for (let i = cx - reach; i <= cx + reach; i++)
      for (let j = cy - reach; j <= cy + reach; j++)
        for (const e of grid.get(i + "," + j) || []) {
          const [a, b] = ends[e], s = toSegment(x, y, X[a], Y[a], X[b], Y[b]);
          if (s.d <= FAR && (!best || s.d < best.d)) {
            const len = Math.hypot(X[b] - X[a], Y[b] - Y[a]);
            best = {a, b, da: s.t * len, db: (1 - s.t) * len, d: s.d};
          }
        }
    return best;
  }

  // The points of the graph that reach each outline: those inside it or near its edge, or else the nearest one.
  function reach(places) {
    return places.map(p => {
      const rings = p.rings.map(r => r.map(v => v / 10)), xs = rings.flatMap(r => r.filter((_, i) => !(i % 2))), ys = rings.flatMap(r => r.filter((_, i) => i % 2));
      const x0 = Math.min(...xs) - FAR, x1 = Math.max(...xs) + FAR, y0 = Math.min(...ys) - FAR, y1 = Math.max(...ys) + FAR;
      let at = [], nearest = null, nd = FAR;
      for (let n = 0; n < X.length; n++) {
        const x = X[n], y = Y[n];
        if (x < x0 || x > x1 || y < y0 || y > y1) continue;
        let d = Infinity;
        for (const r of rings) {
          if (r.length > 4 && inside(x, y, r)) d = 0;
          else for (let k = 0; k < r.length && d; k += 2) d = Math.min(d, toSegment(x, y, r[k], r[k + 1], r[(k + 2) % r.length], r[(k + 3) % r.length]).d);
          if (!d) break;
        }
        if (d <= EDGE) at.push(n);
        else if (d < nd) [nearest, nd] = [n, d];
      }
      if (!at.length && nearest !== null) at = [nearest];
      return {name: p.name, at};
    });
  }
  const atStops = stops.map(s => ({name: s.name, s: snap(s.x, s.y)})).filter(s => s.s);
  const atParks = reach(parks), atSchools = reach(schools);

  /** Feet along the graph from a piece of it to every point of it. */
  function spread(start) {
    const dist = new Float64Array(X.length).fill(Infinity), heap = [];
    const push = (d, n) => {
      let i = heap.push([d, n]) - 1;
      for (let up; i && heap[(up = (i - 1) >> 1)][0] > d; i = up) heap[i] = heap[up];
      heap[i] = [d, n];
    };
    const pop = () => {
      const top = heap[0], last = heap.pop();
      let i = 0;
      for (let c; (c = 2 * i + 1) < heap.length; i = c) {
        if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++;
        if (heap[c][0] >= last[0]) break;
        heap[i] = heap[c];
      }
      if (heap.length) heap[i] = last;
      return top;
    };
    for (const [n, d] of [[start.a, start.da], [start.b, start.db]]) if (d < dist[n]) push((dist[n] = d), n);
    while (heap.length) {
      const [d, n] = pop();
      if (d > dist[n]) continue;
      for (let k = 0; k < next[n].length; k += 2) {
        const m = next[n][k], e = d + next[n][k + 1];
        if (e < dist[m]) push((dist[m] = e), m);
      }
    }
    return dist;
  }

  function from(x, y) {
    const start = snap(x, y), none = {stop: null, park: null, school: null};
    if (!start) return none;
    const dist = spread(start);
    const best = (list, ft) => list.reduce((b, p) => {
      const d = ft(p);
      return d < (b ? b.ft : Infinity) ? {name: p.name, ft: d} : b;
    }, null);
    const along = p => p.at.reduce((d, n) => Math.min(d, dist[n]), Infinity);
    const stop = p => {
      const s = p.s;
      if (s.a === start.a && s.b === start.b) return Math.abs(s.da - start.da);
      return Math.min(dist[s.a] + s.da, dist[s.b] + s.db);
    };
    return {stop: best(atStops, stop), park: best(atParks, along), school: best(atSchools, along)};
  }

  return {from, size: X.length};
}
