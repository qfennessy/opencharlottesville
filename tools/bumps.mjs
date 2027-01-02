// Drives the visitor's car into things at random, and out again (tools/check.mjs, the place `bumps`). It runs in the page, and nobody sees it: no picture is made, so a minute
// of driving takes about a second.
//
// After each bump somebody holds Brake for 4 seconds, and if that does not help, Go. One of them has to move the car 3 ft. Only a person or another car in the way is an excuse.
// And where the way behind or ahead is free and no steep bank, Brake or Go alone does it, however the wheel is turned.
// Returns {bumps, stuck: [...], asked, refused: [...], excused, backed, drove, off: share of the drive off the pavement, faults}.
export async function intoThings({bumps = 110, seed = 1, kind = "hatch16", ms = 40000} = {}) {
  const W = cvilleWalk, d = W.modules.flight.car(), road = d.road(), start = d.state(), out = {bumps: 0, stuck: [], asked: 0, refused: [], excused: 0, backed: 0, drove: 0, steps: 0, off: 0, places: new Set(), faults: []};
  if (!d.fits) kind = start.kind;
  let r = seed;
  const random = () => ((r = (r * 16807) % 2147483647) / 2147483647), until = performance.now() + ms, dt = 1 / 30, base = {v: 0, u: 0, r: 0, steer: 0, held: null, wait: 0};
  const say = c => `${c.x.toFixed(1)},${c.y.toFixed(1)},${(c.h * 180 / Math.PI).toFixed(0)}`;
  let pause = performance.now();
  for (let run = 0; out.bumps < bumps && performance.now() < until; run++) {
    let c = {...start, ...base}, by = {go: 1}, next = 0, alone = run % 3 > 0;
    for (let t = 0; t < 60 && out.bumps < bumps && performance.now() < until; t += dt) {
      if (performance.now() - pause > 150) await new Promise(requestAnimationFrame), (pause = performance.now());
      if (t > next) (next = t + 0.5 + 2 * random()), (by = {go: random() < 0.85 ? 1 : 0, brake: 0, steer: random() < 0.35 ? 0 : random() * 2 - 1}), by.go || (by.brake = 1);
      const was = c;
      c = d.step(c, by, dt, {k: kind, alone});
      out.steps++;
      if (!road.paved?.(c)) out.off++;
      if (Math.hypot(c.x - start.x, c.y - start.y) > 420) break; // the squares round the start are in
      if (Math.abs(c.z - was.z) > Math.hypot(c.x - was.x, c.y - was.y) * 0.75 + 0.35) out.faults.push(`a step in height of ${(c.z - was.z).toFixed(1)} at ${say(c)}`);
      if (Math.abs(c.v) > 0.5 || c.held || !(c.hit > 0.5) && t < next - 0.1) continue;
      if (!(Math.abs(was.v) > 0.5 || c.hit > 0.5)) continue;
      // It stands against something.
      out.bumps++;
      out.places.add(Math.round(c.x / 5) + "," + Math.round(c.y / 5));
      // Where the 4 ft straight behind it, or ahead of it, are free, that pedal alone gets it there, with the wheel turned either way too.
      for (const [pedal, way] of [["brake", -1], ["go", 1]]) {
        const clear = Array.from({length: 8}, (_, k) => ({...c, x: c.x + Math.sin(c.h) * way * (k + 1) / 2, y: c.y + Math.cos(c.h) * way * (k + 1) / 2})).every(q => { q.z = road.level(q.x, q.y, c.z); return d.fits ? d.fits(q, kind) : road.ok(q); });
        const hill = way * (road.level(c.x + 5 * Math.sin(c.h), c.y + 5 * Math.cos(c.h), c.z) - road.level(c.x - 5 * Math.sin(c.h), c.y - 5 * Math.cos(c.h), c.z)) / 10; // the tires do not hold on a steeper bank
        if (clear && hill < 0.4) for (const steer of [0, 1, -1]) {
          let b = {...c, wait: 0}, held = null;
          for (let s = 0; s < 4 && Math.hypot(b.x - c.x, b.y - c.y) < 3; s += dt) b = d.step(b, {[pedal]: 1, steer}, dt, {k: kind, alone}), (held ??= b.held);
          out.asked++;
          if (Math.hypot(b.x - c.x, b.y - c.y) < 3 && !held) out.refused.push(`${say(c)} ${pedal} ${steer}, a slope of ${hill.toFixed(2)}`);
        }
      }
      let free = null, excuse = null;
      for (const pedal of ["brake", "go"]) {
        let b = {...c, wait: 0};
        for (let s = 0; s < 4 && !free; s += dt) {
          b = d.step(b, {[pedal]: 1}, dt, {k: kind, alone});
          if (b.held) excuse = b.held;
          if (Math.hypot(b.x - c.x, b.y - c.y) >= 3) free = b;
        }
        if (free) { out[pedal === "go" ? "drove" : "backed"]++; break; }
      }
      if (free) c = free;
      else if (excuse) { out.excused++; break; }
      else { out.stuck.push(`${say(c)} ${JSON.stringify({...road.over?.(c), hill: +((road.level(c.x + 5 * Math.sin(c.h), c.y + 5 * Math.cos(c.h), c.z) - road.level(c.x - 5 * Math.sin(c.h), c.y - 5 * Math.cos(c.h), c.z)) / 10).toFixed(2), v: +was.v.toFixed(1)})}`); break; }
      (by = {brake: 1, steer: random() * 2 - 1}), (next = t + 0.3 + random());
    }
  }
  out.off = +(out.off / out.steps).toFixed(2);
  out.places = out.places.size;
  return out;
}
