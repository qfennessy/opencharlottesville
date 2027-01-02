// Drives with the visitor's car (charlottesville/walk/src/drive.mjs), for tools/check.mjs, the places `drive`. All of it runs in the page, while somebody sits in
// the car: page.evaluate(drives, {...}), page.evaluate(route, {...}).

/**
 * Random drives from where the car stands, held against what is on record and what is drawn: no corner of the car may come into a
 * building, water, another car, a tree, a pole or a person, or onto the Mall, and it stays on the ground or its bridge. Returns what it met, and the faults.
 */
export function drives({n, seed, secs = 25, kind = undefined}) {
  const W = window.cvilleWalk, {ctx, tiles, modules} = W, {data} = ctx, d = modules.flight.car(), start = d.state(), ground = data.terrain.surface;
  const size = {hatch16: [13.9, 5.9], pickup94: [16.9, 6.1], van19: [18.3, 6.7]}[kind ?? start.kind], out = {steps: 0, ft: 0, bumps: 0, held: 0, slides: 0, walks: 0, decks: 0, back: 0, far: 0, faults: [], n: 0};
  let r = seed;
  const random = () => ((r = (r * 16807) % 2147483647) / 2147483647);
  const inside = (rings, x, y) => {
    let odd = false;
    for (const p of rings) for (let k = 0, e = p.length - 2; k < p.length; e = k, k += 2) if (p[k + 1] > y !== p[e + 1] > y && x < p[k] + (p[e] - p[k]) * (y - p[k + 1]) / (p[e + 1] - p[k + 1])) odd = !odd;
    return odd;
  };
  const houses = [...tiles.values()].flatMap(t => (t.data?.b || []).flatMap(b => b[5].map(rings => {
    const xs = rings[0].filter((_, k) => k % 2 === 0), ys = rings[0].filter((_, k) => k % 2);
    return {row: b[0], rings, x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys)};
  }))).filter(h => !modules.time.gone(h.row));
  const points = c => [[1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => {
    const f = a * (size[0] / 2 - 0.5), g = b * (size[1] / 2 - 0.5);
    return [c.x + Math.sin(c.h) * f + Math.cos(c.h) * g, c.y + Math.cos(c.h) * f - Math.sin(c.h) * g];
  });
  const fault = (what, c, was) => {
    out.n++;
    if (out.faults.length < 6) out.faults.push(`${what} at ${c.x.toFixed(1)},${c.y.toFixed(1)},${(c.h * 57.3).toFixed(0)} v ${c.v.toFixed(1)}, before ${was.x.toFixed(1)},${was.y.toFixed(1)}`);
  };
  for (let k = 0; k < n; k++) {
    let c = {...start, v: 0, u: 0, r: 0, steer: 0, held: null}, by = {go: 1}, until = 0, still = 0;
    const alone = k % 2 === 0; // the others stand still while this runs, so with them one does not get far
    for (let t = 0; t < secs; t += 1 / 30) {
      if (t > until) {
        until = t + 0.4 + 2.5 * random();
        const p = random();
        by = {go: p < 0.72 ? 1 : 0, brake: p > 0.84 ? 1 : 0, steer: random() < 0.3 ? 0 : (random() * 2 - 1) * (random() < 0.5 ? 0.25 : 1), hand: random() < 0.06};
      }
      if (still > 20) (until = t + 1.5), (by = {go: 0, brake: 1, steer: -Math.sign(by.steer || 0.5), hand: false}), (still = 0); // away from the curb
      const was = c;
      c = d.step(c, by, 1 / 30, {k: kind, alone});
      still = Math.abs(c.v) < 0.5 ? still + 1 : 0;
      out.steps++;
      const far = Math.hypot(c.x - was.x, c.y - was.y);
      out.ft += far;
      if (c.hit > 1) out.bumps++;
      if (c.held) out.held++;
      if (c.slide) out.slides++;
      if (c.v < -1) out.back++;
      out.far = Math.max(out.far, Math.hypot(c.x - start.x, c.y - start.y));
      const on = modules.decks.at(c.x, c.y), low = ground(c.x, c.y), deck = on.some(h => h.z > low + 3 && Math.abs(h.z - c.z) < 0.6);
      if (deck) out.decks++;
      const road = on.some(h => Math.abs(h.z - c.z) < 0.6 && h.d.kind === "street"); // a bridge's end lies on the ground, and its road goes on there
      if (!deck && !on.some(h => Math.abs(h.z - c.z) < 0.6) && Math.abs(c.z - low) > 0.6) fault("not on the ground or a bridge: " + (c.z - low).toFixed(1), c, was);
      if (Math.abs(c.z - was.z) > far * 0.5 + 0.35) fault("a step in height of " + (c.z - was.z).toFixed(1), c, was);
      if (far > 120 / 30 + 0.6) fault("a jump of " + far.toFixed(1), c, was);
      if (![c.x, c.y, c.h, c.v].every(Number.isFinite)) { fault("no number", c, was); break; }
      if (far < 0.001) continue;
      let walked = false;
      for (const [x, y] of points(c)) {
        // Half a foot of it, or a thin end between two places that the car asks for would count.
        for (const [what, there] of [["on the Mall", "onMall"], ["in water", "wet"]]) {
          const on = (a, b) => d.road()[there](a, b) && !d.road().at(a, b, c.z);
          if (!deck && !road && on(x, y) && [[0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]].every(([a, b]) => on(x + a, y + b))) fault(what, c, was);
        }
        if (d.road().onWalk(x, y) && !d.road().outlined(x, y)) walked = true;
        for (const h of houses) if (x * 10 > h.x0 && x * 10 < h.x1 && y * 10 > h.y0 && y * 10 < h.y1 && inside(h.rings, x * 10, y * 10)) fault("in building " + h.row, c, was);
      }
      if (walked) out.walks++;
      const {people, bodies, posts} = d.road().things(), hit = (o, half, wide) => points(c).concat([[c.x, c.y]]).some(([x, y]) => {
        const a = (x - o.x) * Math.sin(o.h || 0) + (y - o.y) * Math.cos(o.h || 0), b = (x - o.x) * Math.cos(o.h || 0) - (y - o.y) * Math.sin(o.h || 0);
        return Math.abs(a) < half - 0.3 && Math.abs(b) < wide - 0.3;
      });
      for (const p of people) if (Math.hypot(p.x - c.x, p.y - c.y) < 12) {
        const a = Math.abs((p.x - c.x) * Math.sin(c.h) + (p.y - c.y) * Math.cos(c.h)), b = Math.abs((p.x - c.x) * Math.cos(c.h) - (p.y - c.y) * Math.sin(c.h));
        if (a < size[0] / 2 && b < size[1] / 2) fault("over a person", c, was);
      }
      for (const b of [...bodies, ...posts]) if (Math.hypot(b.x - c.x, b.y - c.y) < 30 && hit(b, b.half, b.wide)) fault("in a car, a tree or a pole", c, was);
    }
  }
  for (const k of ["ft", "far"]) out[k] = Math.round(out[k]);
  return out;
}

/**
 * The car drives by itself from where it stands along the mapped streets to each of `points`, and keeps to the right and to one-way streets. With `live` it drives
 * with the pedals and the wheel, in the traffic that is there. Without, it drives ahead of the clock with nobody else in the street: 30 steps for each picture.
 */
export async function route({points, live = false, secs = 240, fast = 44, k = undefined}) {
  const W = window.cvilleWalk, {data} = W.ctx, d = W.modules.flight.car(), g = d.road().graph, decks = W.modules.decks, out = {reached: 0, ft: 0, stuck: [], lost: 0, decks: 0, steps: 0, unread: 0, met: 0, waits: 0, hits: []};
  const wrap = a => Math.atan2(Math.sin(a), Math.cos(a)), frame = () => new Promise(requestAnimationFrame);
  const usable = e => d.road().forCars(e);
  const nearest = (x, y, h = null) => {
    let best = null;
    for (const r of [80, 300, 900]) {
      g.index.near(x, y, r, e => {
        if (!usable(e)) return;
        for (let i = 2; i < e.pts.length; i += 2) {
          const ax = e.pts[i - 2], ay = e.pts[i - 1], dx = e.pts[i] - ax, dy = e.pts[i + 1] - ay, L = Math.hypot(dx, dy) || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L / L));
          let far = Math.hypot(ax + dx * t - x, ay + dy * t - y) + (h === null ? 0 : 20 * (1 - Math.abs(Math.sin(h) * dx + Math.cos(h) * dy) / L));
          if (e.rank < 0) far += 40; // an alley only where there is no street
          if (!best || far < best.far) best = {e, far, s: e.cum[i / 2 - 1] + t * L, way: h === null ? 1 : Math.sin(h) * dx + Math.cos(h) * dy < 0 ? -1 : 1};
        }
      });
      if (best) return best;
    }
    return null;
  };
  // The shortest way by the streets, as a line of points in the right lane. A street where the car found no way on is shut.
  const shut = new Set(), road = d.road();
  const plan = (c, to) => {
    const a = nearest(c.x, c.y, c.h), b = nearest(...to), cost = new Map(), came = new Map(), open = [], first = a.way > 0 ? a.e.b : a.e.a;
    const push = (n, far, by) => { if (!(cost.get(n) <= far)) cost.set(n, far), came.set(n, by), open.push([far, n]); };
    push(first, 0, null);
    push(a.way > 0 ? a.e.a : a.e.b, a.e.oneway ? 3000 : 400, null); // or it turns round first, out of a street with no other way even against a one-way sign
    while (open.length) {
      let i = 0;
      for (let j = 1; j < open.length; j++) if (open[j][0] < open[i][0]) i = j;
      const [far, n] = open.splice(i, 1)[0];
      if (far > cost.get(n)) continue;
      if (n === b.e.a || n === b.e.b) { b.from = n; break; }
      const last = came.get(n)?.e ?? a.e;
      for (const id of g.nodes[n].edges) {
        const e = g.edges[id], way = e.a === n ? 1 : -1;
        if (!usable(e) || shut.has(e) || e === last || e.oneway && e.oneway !== way) continue;
        push(way > 0 ? e.b : e.a, far + e.len * (e.rank < 1 ? 3 : 1), {e, way, n});
      }
    }
    if (b.from === undefined) return null;
    const legs = [];
    for (let n = b.from, by; (by = came.get(n)); n = by.n) legs.unshift(by);
    const line = [], add = (e, way, s0, s1) => {
      const off = e.oneway ? 0 : Math.min(e.width / 4, 5), put = (x, y, ux, uy) => line.push([x + uy * way * off, y - ux * way * off, e, uy * way, -ux * way, off]);
      for (let s = s0; way > 0 ? s <= s1 : s >= s1; s += way * 8) {
        let i = 1;
        while (i < e.cum.length - 1 && e.cum[i] < s) i++;
        const q = (s - e.cum[i - 1]) / (e.cum[i] - e.cum[i - 1] || 1), ax = e.pts[2 * i - 2], ay = e.pts[2 * i - 1], dx = e.pts[2 * i] - ax, dy = e.pts[2 * i + 1] - ay, L = Math.hypot(dx, dy) || 1;
        put(ax + dx * q, ay + dy * q, dx / L, dy / L);
      }
    };
    const cut = 9; // ft cut off at a junction, for a round turn
    const begun = legs[0]?.n ?? b.from, out1 = begun === a.e.b ? 1 : -1;
    add(a.e, out1, a.s, out1 > 0 ? a.e.len - cut : cut);
    for (const {e, way} of legs) e.len > 2 * cut && add(e, way, way > 0 ? cut : e.len - cut, way > 0 ? e.len - cut : cut);
    const at = b.from === b.e.a ? 1 : -1;
    add(b.e, at, at > 0 ? cut : b.e.len - cut, b.s);
    return line;
  };
  let c = d.state(), still = 0;
  for (const to of points) {
    let line = plan(c, to), at = 0, replans = 0;
    if (!line) { out.stuck.push("no way to " + to); continue; }
    const t0 = performance.now();
    for (;;) {
      if (at >= line.length - 2) { out.reached++; break; }
      if (live ? performance.now() - t0 > secs * 1000 : out.steps > secs * 30) { out.stuck.push(`late at ${c.x.toFixed(0)},${c.y.toFixed(0)},${(c.h * 57.3).toFixed(0)}`); return out; }
      await frame();
      const seen = c;
      if (live) {
        c = d.state();
        out.ft += Math.hypot(c.x - seen.x, c.y - seen.y);
        // Nobody is under the car, and no other car in it.
        const {people, cars} = W.modules.life.inStreet(c.x, c.y, 60), [half, wide] = {hatch16: [6.9, 2.9], pickup94: [8.4, 3], van19: [9.1, 3.3]}[c.kind], s = Math.sin(c.h), o = Math.cos(c.h);
        const near = (x, y) => Math.abs((x - c.x) * s + (y - c.y) * o) < half - 0.3 && Math.abs((x - c.x) * o - (y - c.y) * s) < wide - 0.3;
        out.met = Math.max(out.met, people.length + cars.filter(b => b.v > 0).length);
        if (c.held === "person" || c.held === "car") out.waits++;
        const in2 = b => [-1, -0.5, 0, 0.5, 1].some(a => [-1, 0, 1].some(e => near(b.x + Math.sin(b.h) * a * (b.half - 0.3) + Math.cos(b.h) * e * (b.wide - 0.5), b.y + Math.cos(b.h) * a * (b.half - 0.3) - Math.sin(b.h) * e * (b.wide - 0.5))));
        const hit = people.some(p => near(p.x, p.y)) ? "a person" : cars.some(in2) ? "a car" : null;
        if (hit && out.hits.length < 8) out.hits.push(`${hit} at ${c.x.toFixed(0)},${c.y.toFixed(0)} v ${c.v.toFixed(1)}` + (hit === "a car" ? " its v " + cars.find(in2).v.toFixed(1) : ""));
      }
      for (let n = 0; n < (live ? 1 : 30); n++) {
        while (at < line.length - 1 && Math.hypot(line[at][0] - c.x, line[at][1] - c.y) < 10 + Math.abs(c.v) * 0.45) at++;
        // Round an island or a corner that lies on the line.
        const [lx, ly, , rx, ry] = line[at], clear = o => [-3.6, 0, 3.6].every(w => { const x = lx + rx * (o + w), y = ly + ry * (o + w); return !road.loaded(x, y) || road.at(x, y, c.z + (road.level(x, y, c.z) - c.z)); });
        const aside = [0, 3, -3, 6, -6, 9, -9, 12, -12, 16, -16].find(clear) ?? 0;
        const turn = wrap(Math.atan2(lx + rx * aside - c.x, ly + ry * aside - c.y) - c.h);
        // As fast as the bends ahead let it.
        let bend = Math.abs(turn);
        for (let i = at; i < Math.min(line.length - 1, at + 10); i++) bend = Math.max(bend, Math.abs(wrap(Math.atan2(line[i + 1][0] - line[i][0], line[i + 1][1] - line[i][1]) - c.h)) * (1 - (i - at) / 14));
        const want = bend > 0.9 ? 12 : bend > 0.45 ? 18 : bend > 0.2 ? 28 : fast, by = {go: c.v < want ? 1 : 0, brake: c.v > want + 4 ? 1 : 0, steer: Math.max(-1, Math.min(1, turn * (c.v > 25 ? 3 : 2.2)))};
        const was = c;
        if (live) {
          Object.assign(d.pads, {steer: by.steer});
          by.go ? (d.pads.go = true) : delete d.pads.go;
          by.brake ? (d.pads.brake = true) : delete d.pads.brake;
        } else c = d.step(c, by, 1 / 30, {alone: true, k});
        out.steps++;
        if (!live) out.ft += Math.hypot(c.x - was.x, c.y - was.y);
        if (c.held === "load") out.unread++;
        const low = data.terrain.surface(c.x, c.y), on = decks.at(c.x, c.y);
        if (on.some(h => h.z > low + 3 && Math.abs(h.z - c.z) < 1)) out.decks++;
        if (!on.some(h => Math.abs(h.z - c.z) < 1) && Math.abs(c.z - low) > 1) out.lost++;
        still = Math.abs(c.v) < 0.5 && c.held !== "load" ? still + 1 : 0;
        if (still > (live ? c.held ? 700 : 120 : 90)) {
          const why = `${c.x.toFixed(0)},${c.y.toFixed(0)},${(c.h * 57.3).toFixed(0)} held by ${c.held}`;
          out.stuck.push(why);
          if (++replans > 8) return out;
          // Back a little, and on.
          if (live) {
            delete d.pads.go;
            Object.assign(d.pads, {brake: true, steer: -by.steer});
            await new Promise(r => setTimeout(r, 2600));
            delete d.pads.brake;
            still = 0;
            continue;
          }
          for (let b = 0; b < 75; b++) c = d.step(c, {brake: 1, steer: -by.steer}, 1 / 30, {alone: true, k});
          still = 0;
          if (replans > 1) {
            shut.add(line[Math.min(at + 2, line.length - 1)][2]);
            const other = plan(c, to);
            if (!other) return out;
            line = other;
            at = 0;
          }
        }
      }
      if (!live) {
        const {x, y, z, h, v, u, r, steer, gone} = c;
        d.put({x, y, z, h, gone});
        Object.assign(c, {v, u, r, steer});
      }
    }
  }
  for (const k of ["go", "brake", "steer"]) delete d.pads[k];
  out.ft = Math.round(out.ft);
  return out;
}
