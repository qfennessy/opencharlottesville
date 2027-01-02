// Tries to run somebody over, many times, with the walk's own street life and the visitor's own car: nothing is drawn, so each try takes a few milliseconds.
// It runs in the page (tools/check.mjs, the place `walkers`), and counts the steps in which the car moves while somebody is inside its outline. That must be 0.
//
//   runOver({tries, ms, seed}) -> {kind, tries, steps, moved, entered, met, over, cases, first}
//     moved    steps in which the car moved with a walker's circle (0.8 ft) inside its outline, before or after the step
//     entered  steps in which somebody came inside the outline
//     met      tries in which the car stood still for somebody, over: tries that began with somebody under the car
export async function runOver({tries = 200, ms = 50000, seed = 1} = {}) {
  const W = cvilleWalk, d = W.modules.flight.car(), life = W.modules.life, frames = Object.entries(W.modules).filter(([k]) => k === "life" || k === "flight").map(([, m]) => m), road = () => d.road();
  const SIZE = {hatch16: [6.95, 2.95], pickup94: [8.45, 3.05], van19: [9.15, 3.35]}, CASES = ["stands", "ahead", "back", "ahead, turning", "back, turning", "stands, then ahead", "stands, then back"], out = {tries: 0, steps: 0, moved: 0, entered: 0, met: 0, over: 0, cases: {}, first: null, kind: d.state().kind};
  const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646, rest = () => new Promise(requestAnimationFrame);
  const gap = (c, p, [a, b] = SIZE[c.kind]) => { const s = Math.sin(c.h), o = Math.cos(c.h), x = p.x - c.x, y = p.y - c.y; return Math.hypot(Math.max(0, Math.abs(x * s + y * o) - a), Math.max(0, Math.abs(x * o - y * s) - b)); };
  const near = c => life.inStreet(c.x, c.y, 60).people;
  const until = performance.now() + ms, home = d.state();
  for (let turn = 0, held = performance.now(); out.tries < tries && performance.now() < until;) {
    if (performance.now() - held > 200) await rest(), (held = performance.now()); // the city loads and people come between the tries
    const all = life.inStreet(home.x, home.y, 260).people;
    if (!all.length) { await rest(); continue; }
    // Somebody, more often one who crosses, and the car on any side of them, pointing any way.
    const some = all.filter(p => p.road), from = some.length && rand() < 0.6 ? some : all, q = from[Math.floor(rand() * from.length)] || all[0], what = CASES[turn++ % CASES.length];
    let c = null;
    for (let k = 0; k < 40 && !c; k++) {
      // On any side of them, or where they are about to walk.
      const on = k % 2 && Math.hypot(q.vx, q.vy) > 0.5, a = on ? Math.atan2(q.vx, q.vy) + rand() * 0.6 - 0.3 : rand() * 2 * Math.PI, r = on ? 8 + rand() * 24 : rand() * 32, x = q.x + r * Math.sin(a), y = q.y + r * Math.cos(a), z = road().level(x, y, W.ctx.data.terrain.surface(x, y)), t = {x, y, z, h: rand() * 2 * Math.PI, steer: 0};
      if (Math.hypot(x - home.x, y - home.y) < 300 && road().ok({...t}, {...t}) || r < 6 && road().at(x, y, z)) c = t;
    }
    if (!c) continue;
    const way = /ahead/.test(what) ? 1 : /back/.test(what) ? -1 : 0, later = what.startsWith("stands,") ? 1 + rand() * 3 : 0, long = later ? later + 5 : 3.5, dt = [1 / 60, 1 / 60, 1 / 30, 1 / 12][Math.floor(rand() * 4)], side = what.endsWith("turning") ? (rand() < 0.5 ? "left" : "right") : null;
    d.held.clear();
    d.put({...c, wait: 1, v: later ? 0 : way * rand() * (way > 0 ? 30 : 12)});
    if (way && !later) d.held.add(way > 0 ? "go" : "brake");
    if (side) d.held.add(side);
    let was = d.state(), people = near(was), met = false, bad = 0;
    if (people.some(p => gap(was, p) < 0.8)) out.over++;
    for (let t = 0, now = performance.now(); t < long; t += dt) {
      now += dt * 1000;
      if (later && t >= later) d.held.add(way > 0 ? "go" : "brake");
      for (const m of frames) m.frame(dt, now);
      const s = d.state(), list = near(s), step = Math.hypot(s.x - was.x, s.y - was.y) + Math.abs(s.h - was.h), now0 = list.filter(p => gap(s, p) < 0.8).length, before = people.filter(p => gap(was, p) < 0.8).length;
      if (step > 1e-6 && (now0 || before)) {
        bad++;
        out.first ??= {what, kind: s.kind, at: [was.x, was.y, was.h * 180 / Math.PI].map(v => +v.toFixed(1)).join(), v: +s.v.toFixed(1), step: +step.toFixed(2), dt: +dt.toFixed(3), t: +t.toFixed(1), now0, before};
      }
      if (now0 > before) out.entered++;
      if (s.held === "person") met = true;
      was = s;
      people = list;
      out.steps++;
    }
    out.tries++;
    out.moved += bad;
    if (met) out.met++;
    (out.cases[what] ??= [0, 0])[0]++;
    out.cases[what][1] += bad;
  }
  d.held.clear();
  d.put({...home, v: 0});
  return out;
}
