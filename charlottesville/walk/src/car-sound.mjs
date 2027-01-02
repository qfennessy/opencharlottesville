// How the visitor's car sounds (drive.mjs): engine, tires, curbs and bumps, and the horn. All of it is made here in the browser from tones and noise. Nothing is
// a recording, and no sound says how a real car of its kind sounds.
//
// Interface: turns(kind, v, go) -> {rpm, gear}: how fast the engine turns
//            squeal(car, kind, stick) -> 0 to 1: how loud the tires are
//            createCarSound(out) -> {frame(car, kind, stick, soft), bump(v), crash(v), horn(on), stop(), stats()}
//            out(): {ctx, to, noise(color)} of the walk's own sound (viewer/street-sound.mjs), or null while it is off
import {CARS} from "./car-physics.mjs";

const IDLE = 780, HIGH = 4600, GEARS = [0, 16, 30, 48, 72, 130]; // turns a minute; ft/s at which the next gear comes
const ENGINE = {hatch16: {pitch: 1, body: 420, loud: 0.9}, pickup94: {pitch: 0.72, body: 300, loud: 1.1}, van19: {pitch: 0.62, body: 250, loud: 1.15}}, HORN = {hatch16: [415, 523], pickup94: [349, 440], van19: [311, 392]};
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function turns(kind, v, go) {
  const fast = Math.abs(v), all = CARS[kind].top / CARS.hatch16.top;
  let gear = 1;
  while (v > 0 && gear < GEARS.length - 1 && fast > GEARS[gear] * all) gear++;
  const low = gear === 1 ? 0 : GEARS[gear - 1] * all * 0.55, part = clamp((fast - low) / (GEARS[gear] * all - low), 0, 1);
  return {gear, rpm: Math.max(IDLE + 500 * go * (1 - part), IDLE + (HIGH - IDLE) * part * (0.62 + 0.38 * go))};
}

export function squeal(c, kind, stick) {
  const fast = Math.abs(c.v), side = Math.abs(c.v * c.r) / (CARS[kind].grip * 32.2);
  if (fast < 9) return 0;
  return clamp(Math.max(c.slide ? 0.9 : 0, (side - 0.8) * 4, stick.hand ? 0.8 : 0, stick.brake > 0.8 && c.v > 20 ? 0.45 : 0), 0, 1);
}

export function createCarSound(out) {
  let made = null, horned = false;
  const told = {bumps: 0};
  function make(o) {
    const {ctx, to} = o, gain = (v, dest) => { const g = ctx.createGain(); g.gain.value = v; g.connect(dest); return g; }, filter = (type, f, q, dest) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.connect(dest); return b; };
    const all = gain(0, to), engine = gain(0.5, all), tone = filter("lowpass", 400, 0.8, engine), nodes = [];
    const osc = (type, level) => { const n = ctx.createOscillator(); n.type = type; n.connect(gain(level, tone)); n.start(); nodes.push(n); return n; };
    const hiss = (color, dest) => { const n = ctx.createBufferSource(); n.buffer = o.noise(color); n.loop = true; n.connect(dest); n.start(0, Math.random()); nodes.push(n); return n; };
    const m = {o, ctx, all, engine, tone, nodes, fire: osc("sawtooth", 0.34), half: osc("square", 0.16), over: osc("triangle", 0.2)};
    hiss("brown", (m.breath = gain(0, tone)));
    hiss("brown", filter("lowpass", 700, 0.4, (m.roll = gain(0, all))));
    hiss("white", filter("bandpass", 1250, 5, (m.tires = gain(0, all))));
    hiss("white", filter("bandpass", 1720, 9, m.tires));
    hiss("pink", filter("bandpass", 260, 0.7, (m.grass = gain(0, all))));
    m.horn = gain(0, filter("lowpass", 2200, 0.6, all));
    m.reeds = [0, 1].map(() => { const n = ctx.createOscillator(); n.type = "square"; n.connect(m.horn); n.start(); nodes.push(n); return n; });
    all.gain.setTargetAtTime(0.45, ctx.currentTime, 0.08);
    return m;
  }
  function stop() {
    if (!made) return;
    const {all, nodes, ctx} = made;
    made = null;
    horned = false;
    all.gain.cancelScheduledValues(ctx.currentTime);
    all.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
    for (const n of nodes) n.stop(ctx.currentTime + 0.4);
    setTimeout(() => all.disconnect(), 600);
  }
  const set = (p, v, glide = 0.05) => p.setTargetAtTime(v, made.ctx.currentTime, glide);
  /** One short low knock with some grit in it. */
  function knock(level, from, to, secs) {
    if (!made) return;
    const {ctx, all, o} = made, t = ctx.currentTime, g = ctx.createGain(), n = ctx.createOscillator(), h = ctx.createBufferSource(), f = ctx.createBiquadFilter(), k = ctx.createGain();
    n.frequency.setValueAtTime(from, t);
    n.frequency.exponentialRampToValueAtTime(to, t + secs);
    for (const [a, v] of [[g, level], [k, level * 0.5]]) {
      a.gain.setValueAtTime(0, t);
      a.gain.linearRampToValueAtTime(v, t + 0.008);
      a.gain.exponentialRampToValueAtTime(0.0008, t + secs);
    }
    h.buffer = o.noise("pink");
    f.type = "lowpass";
    f.frequency.value = from * 6;
    n.connect(g).connect(all);
    h.connect(f).connect(k).connect(all);
    n.start(t), h.start(t, Math.random());
    n.stop(t + secs + 0.05), h.stop(t + secs + 0.05);
    told.bumps++;
  }
  return {
    frame(c, kind, stick, soft = 0) {
      const o = out();
      if (!o) return stop();
      if (made && made.ctx !== o.ctx) stop();
      made ??= make(o);
      const back = c.v < -0.5 || stick.brake > 0 && !stick.go && c.v <= 0.5 && c.wait > 0.25, go = back ? stick.brake : stick.go, e = ENGINE[kind], {rpm} = turns(kind, c.v, go), f = rpm / 30 * e.pitch, fast = Math.abs(c.v);
      set(made.fire.frequency, f), set(made.half.frequency, f / 2), set(made.over.frequency, f * 2);
      set(made.tone.frequency, e.body + rpm * 0.12 + go * 650);
      set(made.engine.gain, (0.45 + 0.35 * go) * e.loud);
      set(made.breath.gain, (0.08 + 0.35 * go) * e.loud);
      set(made.roll.gain, Math.min(0.5, fast / 150) * (1 - soft));
      set(made.grass.gain, soft * Math.min(0.5, fast / 40));
      set(made.tires.gain, squeal(c, kind, stick) * 0.3 * (1 - 0.8 * soft), 0.03);
      if (HORN[kind][0] !== made.pitch) (made.pitch = HORN[kind][0]), made.reeds.forEach((n, i) => (n.frequency.value = HORN[kind][i]));
      Object.assign(told, {rpm: Math.round(rpm), go});
    },
    bump: v => knock(clamp(0.18 + v / 90, 0.18, 0.5), 95, 42, 0.16),
    crash: v => knock(clamp(0.25 + v / 50, 0.25, 0.8), 130, 38, 0.28),
    horn(on) {
      if (!made || on === horned) return;
      horned = on;
      set(made.horn.gain, on ? 0.34 : 0, 0.012);
    },
    stop,
    stats: () => ({on: !!made, horn: horned, ...told}),
    out: () => made?.all, // for the checks
  };
}
