// Positional sound effects for the Walk street view.
//
// Engines, tires, horns, the traffic din and the fire truck siren are
// synthesized with the Web Audio API. Cars, buses, trains, birds and
// splashes use the short AI-generated clips in audio/sfx/ (see
// audio/sfx/SOURCES.md) once they have loaded, and synthesis until then or if
// a clip fails. Nothing is created, fetched or played before start(), which
// Walk calls only from a click, tap or key press, and nothing at all while the
// visitor has switched sound effects off.
//
// Units match the viewer: survey feet, x east, y north, yaw 0 = north and
// clockwise (as in parkway-traffic.mjs). Audio space uses the three.js axes:
// x east, y up, z = -north.
//
// The pure helpers at the top have no DOM or audio dependency so they run
// under `node --test`.

export const SPEED_OF_SOUND = 1125; // ft/s in air near 20 °C
export const SFX_KEY = "open-cambridge.sfx.v1";
export const HEARING_FT = 400; // vehicles beyond this get no voice
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// Observed frequency ratio for a moving source and listener.
// f' = f (c - vL·u) / (c - vS·u), u = unit vector from source to listener.
export function dopplerFactor(src, srcVel, lis, lisVel, c = SPEED_OF_SOUND) {
  const dx = lis.x - src.x,
    dy = lis.y - src.y,
    d = Math.hypot(dx, dy);
  if (d < 1e-6) return 1;
  const ux = dx / d,
    uy = dy / d;
  const towardListener = srcVel.x * ux + srcVel.y * uy;
  const awayFromSource = lisVel.x * ux + lisVel.y * uy;
  return clamp((c - awayFromSource) / (c - towardListener), 0.5, 2);
}

// Express a point in a vehicle's own axes. yaw 0 faces north.
export function vehicleFrame(p, v) {
  const fx = Math.sin(v.yaw),
    fy = Math.cos(v.yaw);
  const dx = p.x - v.x,
    dy = p.y - v.y;
  return { along: dx * fx + dy * fy, side: dx * fy - dy * fx, fx, fy };
}

// Player circle against a vehicle's oriented box. Returns null or the push
// direction (unit, world axes) and the overlap depth in feet. Walk does not
// use collisions; the standalone prototype in sound/ does.
export function hitTest(player, v) {
  const { along, side, fx, fy } = vehicleFrame(player, v);
  const halfL = v.length / 2 + player.r,
    halfW = v.width / 2 + player.r;
  // Written so that NaN coordinates never count as a hit.
  if (!(Math.abs(along) <= halfL && Math.abs(side) <= halfW)) return null;
  const s = side >= 0 ? 1 : -1;
  const rx = fy * s,
    ry = -fx * s;
  const nose = clamp(along / (v.length / 2), 0, 1);
  const nx = rx + fx * nose * 0.8,
    ny = ry + fy * nose * 0.8,
    n = Math.hypot(nx, ny);
  return { nx: nx / n, ny: ny / n, depth: halfW - Math.abs(side) };
}

// True when the player stands in a vehicle's path and contact is near.
export function threatens(player, v, seconds = 2.2, margin = 2.5) {
  if (!(v.speed >= 3)) return false;
  const length = v.length ?? (v.bus ? 40 : 15),
    width = v.width ?? (v.bus ? 8.5 : 6.2);
  const { along, side } = vehicleFrame(player, v);
  const ahead = along - length / 2;
  return ahead > 0 && Math.abs(side) < width / 2 + margin && ahead / v.speed < seconds;
}

// A traffic din level from nearby cars. Each car counts by 1/(1+(d/r0)^2) so
// a car at 40 ft counts half and one at 120 ft about a tenth.
export function trafficLevel(cars, x, y, range = 260, r0 = 40) {
  let weight = 0,
    count = 0,
    ex = 0;
  for (const c of cars) {
    const d = Math.hypot(c.x - x, c.y - y);
    if (d > range) continue;
    count++;
    const w = ((c.bus ? 2.2 : 1) * (c.fade ?? 1)) / (1 + (d / r0) ** 2);
    weight += w;
    ex += w * (c.x - x);
  }
  // Saturate so a jammed avenue is loud but not ten times louder.
  return { count, weight, level: 1 - Math.exp(-weight / 1.6), pan: weight ? clamp(ex / weight / 60, -1, 1) : 0 };
}

export function pointInPolygon(x, y, ring) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i],
      [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

// The clips in audio/sfx/, by the sound they stand for.
export const CLIPS = {
  bus: ["bus-loop"],
  car: ["car-loop"],
  traffic: ["traffic-loop"],
  train: ["train-loop"],
  crow: ["crow-1", "crow-2", "crow-3", "crow-4"],
  goose: ["goose-1", "goose-2", "goose-3", "goose-4"],
  song: ["songbird-1", "songbird-2", "songbird-3", "songbird-4"],
  splash: ["splash-1", "splash-2"],
};
export const CLIP_FILES = Object.values(CLIPS).flat();
// Loops carry this much periodic padding at each end (audio/sfx/cut.py).
export const LOOP_PAD = 0.1;

// One clip name for a kind of sound, or null for a kind with no clips.
export function pickClip(kind, rand = Math.random) {
  const list = CLIPS[kind];
  if (!list) return null;
  return list[clamp(Math.floor(rand() * list.length), 0, list.length - 1)];
}

// The saved switch. Older prototype settings stored {muted}.
export function readSfx(storage = globalThis.localStorage) {
  try {
    const saved = JSON.parse(storage?.getItem(SFX_KEY)) || {};
    return { on: typeof saved.on === "boolean" ? saved.on : saved.muted !== true };
  } catch {
    return { on: true };
  }
}

// ---------------------------------------------------------------------------
// Audio graph

// options.AudioContext, options.fetch, options.storage and options.doc exist
// for tests; Walk uses the browser globals.
export function createStreetSound({
  mobile = false,
  voices = mobile ? 3 : 5,
  trainVoices = mobile ? 1 : 2,
  base = "audio/sfx/",
  level = 0.8,
  AudioContext: Ctx = globalThis.AudioContext || globalThis.webkitAudioContext,
  fetch: get = globalThis.fetch?.bind(globalThis),
  storage = globalThis.localStorage,
  doc = globalThis.document,
} = {}) {
  let ctx = null,
    master,
    sfx,
    bed,
    bedPan,
    bedFilter,
    bedSynth,
    bedClip = null,
    noise = {},
    created = 0,
    loading = null,
    updates = 0,
    steps = 0;
  let on = readSfx(storage).on;
  const carVoices = [],
    railVoices = [],
    buffers = new Map(),
    requested = [];
  let siren = null;
  const hornUntil = new Map();
  const log = [];

  const n = (node) => {
    created++;
    return node;
  };

  function noiseBuffer(color) {
    if (noise[color]) return noise[color];
    const len = ctx.sampleRate * 2,
      b = ctx.createBuffer(1, len, ctx.sampleRate),
      s = b.getChannelData(0);
    let last = 0,
      b0 = 0,
      b1 = 0,
      b2 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (color === "brown") {
        last = (last + 0.02 * w) / 1.02;
        s[i] = last * 3.5;
      } else if (color === "pink") {
        b0 = 0.99765 * b0 + w * 0.099046;
        b1 = 0.963 * b1 + w * 0.2965164;
        b2 = 0.57 * b2 + w * 1.0526913;
        s[i] = (b0 + b1 + b2 + w * 0.1848) * 0.18;
      } else s[i] = w;
    }
    return (noise[color] = b);
  }

  function noiseLoop(color) {
    const src = n(ctx.createBufferSource());
    src.buffer = noiseBuffer(color);
    src.loop = true;
    src.start(0, Math.random() * 1.5);
    return src;
  }

  // A looping clip from its padded middle, started at a random phase so two
  // voices on the same clip do not phase.
  function clipLoop(name) {
    const buffer = buffers.get(name);
    if (!buffer) return null;
    const src = n(ctx.createBufferSource()),
      end = Math.max(LOOP_PAD + 0.05, buffer.duration - LOOP_PAD);
    src.buffer = buffer;
    src.loop = true;
    src.loopStart = LOOP_PAD;
    src.loopEnd = end;
    src.start(0, LOOP_PAD + Math.random() * (end - LOOP_PAD));
    return src;
  }

  function panner(x = 0, y = 0, h = 3, { ref = 18, rolloff = 1.1, max = 1200 } = {}) {
    const p = n(ctx.createPanner());
    // HRTF convolves per source. Equal power is cheaper on phones.
    p.panningModel = mobile ? "equalpower" : "HRTF";
    p.distanceModel = "inverse";
    p.refDistance = ref;
    p.rolloffFactor = rolloff;
    p.maxDistance = max;
    place(p, x, y, h, 0);
    return p;
  }

  function place(p, x, y, h, glide = 0.03) {
    const t = ctx.currentTime;
    if (p.positionX) {
      if (glide) {
        p.positionX.setTargetAtTime(x, t, glide);
        p.positionY.setTargetAtTime(h, t, glide);
        p.positionZ.setTargetAtTime(-y, t, glide);
      } else {
        p.positionX.value = x;
        p.positionY.value = h;
        p.positionZ.value = -y;
      }
    } else p.setPosition(x, h, -y);
  }

  function onVisibility() {
    if (!ctx) return;
    if (doc.hidden) ctx.suspend();
    else if (on) ctx.resume();
  }

  function build() {
    if (!Ctx) return false;
    ctx = new Ctx({ latencyHint: "interactive" });
    // Ask iOS 17+ to keep playing with the ringer switch on silent. Untested
    // on a device.
    try {
      if (globalThis.navigator?.audioSession) globalThis.navigator.audioSession.type = "playback";
    } catch {}
    const limiter = n(ctx.createDynamicsCompressor());
    limiter.threshold.value = -10;
    limiter.ratio.value = 12;
    master = n(ctx.createGain());
    master.gain.value = on ? level : 0;
    sfx = n(ctx.createGain());
    sfx.connect(master);
    master.connect(limiter).connect(ctx.destination);

    // Traffic din, panned toward the busier side.
    bed = n(ctx.createGain());
    bed.gain.value = 0;
    bedFilter = n(ctx.createBiquadFilter());
    bedFilter.type = "lowpass";
    bedFilter.frequency.value = 320;
    bedPan = n(ctx.createStereoPanner());
    // Traffic din: brown noise until the recorded street bed loads.
    bedSynth = n(ctx.createGain());
    noiseLoop("brown").connect(bedFilter).connect(bedSynth).connect(bed);
    bed.connect(bedPan).connect(sfx);

    // A small pool of road vehicle voices, reassigned to the nearest vehicles.
    for (let i = 0; i < voices; i++) {
      const osc = n(ctx.createOscillator()),
        sub = n(ctx.createOscillator()),
        tire = noiseLoop("white"),
        tireFilter = n(ctx.createBiquadFilter()),
        tone = n(ctx.createBiquadFilter()),
        engine = n(ctx.createGain()),
        gain = n(ctx.createGain()),
        tireGain = n(ctx.createGain()),
        clipGain = n(ctx.createGain()),
        carGain = n(ctx.createGain()),
        p = panner(0, 0, 2);
      osc.type = "sawtooth";
      sub.type = "triangle";
      tone.type = "lowpass";
      tone.frequency.value = 520;
      tireFilter.type = "bandpass";
      tireFilter.frequency.value = 900;
      tireFilter.Q.value = 0.7;
      gain.gain.value = 0;
      tireGain.gain.value = 0.25;
      clipGain.gain.value = 0;
      carGain.gain.value = 0;
      osc.connect(tone);
      sub.connect(tone);
      tone.connect(engine).connect(gain);
      tire.connect(tireFilter).connect(tireGain).connect(gain);
      clipGain.connect(gain);
      carGain.connect(gain);
      gain.connect(p).connect(sfx);
      osc.start();
      sub.start();
      carVoices.push({ osc, sub, tone, engine, gain, tireGain, clipGain, clip: null, carGain, carClip: null, p, id: null, bus: false, doppler: 1 });
    }

    // Trains: a looped clip, or a synthesized rumble until it loads. A muffle
    // filter closes for underground cars.
    for (let i = 0; i < trainVoices; i++) {
      const rumble = noiseLoop("brown"),
        rumbleFilter = n(ctx.createBiquadFilter()),
        synth = n(ctx.createGain()),
        clipGain = n(ctx.createGain()),
        muffle = n(ctx.createBiquadFilter()),
        gain = n(ctx.createGain()),
        p = panner(0, 0, 3, { ref: 35, rolloff: 1 });
      rumbleFilter.type = "lowpass";
      rumbleFilter.frequency.value = 420;
      synth.gain.value = 1;
      clipGain.gain.value = 0;
      muffle.type = "lowpass";
      muffle.frequency.value = 12000;
      gain.gain.value = 0;
      rumble.connect(rumbleFilter).connect(synth).connect(muffle);
      clipGain.connect(muffle);
      muffle.connect(gain).connect(p).connect(sfx);
      railVoices.push({ synth, clipGain, clip: null, muffle, gain, p, id: null, underground: false, doppler: 1 });
    }
    doc?.addEventListener?.("visibilitychange", onVisibility);
    return true;
  }

  // Fetch and decode every clip once. A missing clip leaves its synthesized
  // stand-in in place.
  function loadClips() {
    if (loading || !get) return loading;
    loading = Promise.all(
      CLIP_FILES.map(async (name) => {
        const url = `${base}${name}.mp3`;
        requested.push(url);
        try {
          const response = await get(url);
          if (!response.ok) return;
          const data = await response.arrayBuffer();
          buffers.set(name, await ctx.decodeAudioData(data));
        } catch {}
      }),
    ).then(attachLoops);
    return loading;
  }

  function attachLoops() {
    if (!ctx) return;
    const t = ctx.currentTime;
    if (!bedClip && (bedClip = clipLoop(pickClip("traffic")))) {
      bedClip.connect(bed);
      bedSynth.gain.setTargetAtTime(0, t, 0.3);
    }
    for (const v of carVoices) {
      if (!v.clip && (v.clip = clipLoop(pickClip("bus")))) v.clip.connect(v.clipGain);
      if (!v.carClip && (v.carClip = clipLoop(pickClip("car")))) v.carClip.connect(v.carGain);
    }
    for (const v of railVoices)
      if (!v.clip && (v.clip = clipLoop(pickClip("train")))) {
        v.clip.connect(v.clipGain);
        v.clipGain.gain.setTargetAtTime(1, t, 0.3);
        v.synth.gain.setTargetAtTime(0, t, 0.3);
      }
  }

  // Call from a click, tap or key handler. Browsers start an AudioContext
  // suspended until a user gesture resumes it. Does nothing while off.
  async function start() {
    if (!on) return "off";
    if (!ctx && !build()) return "unsupported";
    if (ctx.state !== "running") await ctx.resume();
    loadClips();
    return ctx.state;
  }

  function setOn(next) {
    on = !!next;
    try {
      storage?.setItem(SFX_KEY, JSON.stringify({ on }));
    } catch {}
    if (!ctx) return on ? start() : undefined;
    master.gain.setTargetAtTime(on ? level : 0, ctx.currentTime, 0.05);
    if (!on) {
      setTimeout(() => !on && ctx.suspend(), 300);
      return;
    }
    return start();
  }

  function setListener(x, y, yaw, h = 5.75) {
    if (!on || !ctx || ctx.state !== "running") return;
    if (!Number.isFinite(x + y + yaw + h)) return;
    const L = ctx.listener,
      fx = Math.sin(yaw),
      fz = -Math.cos(yaw),
      t = ctx.currentTime;
    if (L.positionX) {
      L.positionX.setTargetAtTime(x, t, 0.02);
      L.positionY.setTargetAtTime(h, t, 0.02);
      L.positionZ.setTargetAtTime(-y, t, 0.02);
      L.forwardX.setTargetAtTime(fx, t, 0.02);
      L.forwardY.value = 0;
      L.forwardZ.setTargetAtTime(fz, t, 0.02);
      L.upX.value = 0;
      L.upY.value = 1;
      L.upZ.value = 0;
    } else {
      // Firefox exposes only the deprecated setters on the listener.
      L.setPosition(x, h, -y);
      L.setOrientation(fx, 0, fz, 0, 1, 0);
    }
  }

  const finite = (v) => Number.isFinite(v.x + v.y + (v.yaw ?? v.heading ?? 0) + (v.speed ?? 0));

  // Silence every located source, for a frame with no street view.
  function quiet() {
    if (!ctx || ctx.state !== "running") return;
    const t = ctx.currentTime;
    bed.gain.setTargetAtTime(0, t, 0.2);
    for (const v of [...carVoices, ...railVoices]) {
      v.gain.gain.setTargetAtTime(0, t, 0.1);
      v.id = null;
    }
    if (siren) dropSiren();
  }

  // world: {
  //   player: { x, y, vx, vy },
  //   vehicles: [{ id, x, y, yaw, speed, bus, siren, fade }],   simulated or live road
  //   trains: [{ id, x, y, heading, speed, underground }],
  // }
  // Returns false and does nothing while off, hidden or not yet started.
  function update(world) {
    if (!on || !ctx || ctx.state !== "running") return false;
    const { player } = world;
    // A non-finite value throws inside setTargetAtTime. Skip the frame.
    if (!Number.isFinite(player.x + player.y + (player.vx ?? 0) + (player.vy ?? 0))) return false;
    updates++;
    const vehicles = (world.vehicles || []).filter(finite),
      trains = (world.trains || []).filter(finite);
    const t = ctx.currentTime,
      lisVel = { x: player.vx ?? 0, y: player.vy ?? 0 };

    const tl = trafficLevel(vehicles, player.x, player.y);
    bed.gain.setTargetAtTime((bedClip ? 0.45 : 0.55) * tl.level, t, 0.25);
    bedFilter.frequency.setTargetAtTime(220 + 380 * tl.level, t, 0.3);
    bedPan.pan.setTargetAtTime(tl.pan * 0.6, t, 0.3);

    // Nearest vehicles get voices. The siren has its own voice.
    const ranked = vehicles
      .filter((v) => !v.siren && (v.fade ?? 1) > 0.02)
      .map((v) => ({ v, d: Math.hypot(v.x - player.x, v.y - player.y) }))
      .filter((r) => r.d < HEARING_FT)
      .sort((a, b) => a.d - b.d)
      .slice(0, carVoices.length);
    carVoices.forEach((voice, i) => {
      const r = ranked[i];
      if (!r) {
        voice.gain.gain.setTargetAtTime(0, t, 0.1);
        voice.id = null;
        return;
      }
      const { v } = r,
        speed = v.speed ?? 0,
        vel = { x: Math.sin(v.yaw) * speed, y: Math.cos(v.yaw) * speed };
      const f = dopplerFactor(v, vel, player, lisVel);
      const jump = voice.id !== v.id;
      voice.id = v.id;
      voice.bus = !!v.bus;
      voice.doppler = f;
      place(voice.p, v.x, v.y, v.bus ? 3 : 2, jump ? 0 : 0.03);
      // Engine firing frequency rises with road speed. The pass-by "zroom"
      // comes from the Doppler drop.
      const base = v.bus ? 38 + speed * 0.55 : 55 + speed * 1.1;
      voice.osc.frequency.setTargetAtTime(base * f, t, jump ? 0 : 0.04);
      voice.sub.frequency.setTargetAtTime(base * 0.5 * f, t, jump ? 0 : 0.04);
      voice.tone.frequency.setTargetAtTime((v.bus ? 700 : 480) + speed * 6, t, 0.1);
      // Recorded engine loops replace the oscillators once they load: the bus
      // loop for buses, the car loop for everything else.
      const busClip = v.bus && voice.clip,
        carClip = !v.bus && voice.carClip,
        recorded = busClip || carClip;
      voice.engine.gain.setTargetAtTime(recorded ? 0 : 1, t, 0.05);
      voice.tireGain.gain.setTargetAtTime(recorded ? 0 : Math.min(0.5, speed / 90), t, 0.1);
      voice.clipGain.gain.setTargetAtTime(busClip ? 0.9 : 0, t, 0.05);
      voice.carGain.gain.setTargetAtTime(carClip ? 1 : 0, t, 0.05);
      const rate = f * (0.85 + Math.min(speed, 60) / 200);
      if (voice.clip) voice.clip.playbackRate.setTargetAtTime(rate, t, 0.04);
      if (voice.carClip) voice.carClip.playbackRate.setTargetAtTime(rate, t, 0.04);
      const loud = speed < 1 ? (v.bus ? 0.25 : 0.05) : v.bus ? 0.5 : 0.22;
      voice.gain.gain.setTargetAtTime(loud * (v.fade ?? 1), t, jump ? 0.02 : 0.15);
    });

    const nearTrains = trains
      .map((v) => ({ v, d: Math.hypot(v.x - player.x, v.y - player.y) }))
      .filter((r) => r.d < HEARING_FT)
      .sort((a, b) => a.d - b.d)
      .slice(0, railVoices.length);
    railVoices.forEach((voice, i) => {
      const r = nearTrains[i];
      if (!r) {
        voice.gain.gain.setTargetAtTime(0, t, 0.2);
        voice.id = null;
        return;
      }
      const { v } = r,
        speed = v.speed ?? 0,
        heading = v.heading ?? v.yaw ?? 0,
        vel = { x: Math.sin(heading) * speed, y: Math.cos(heading) * speed };
      const f = dopplerFactor(v, vel, player, lisVel);
      const jump = voice.id !== v.id;
      voice.id = v.id;
      voice.doppler = f;
      voice.underground = !!v.underground;
      // Underground cars are heard from below, through the street, as a low
      // muffled rumble only.
      place(voice.p, v.x, v.y, v.underground ? -25 : 3, jump ? 0 : 0.05);
      voice.muffle.frequency.setTargetAtTime(v.underground ? 220 : 12000, t, 0.1);
      if (voice.clip) voice.clip.playbackRate.setTargetAtTime(f * (0.8 + Math.min(speed, 90) / 300), t, 0.05);
      const loud = (speed < 2 ? 0.15 : 0.7) * (v.underground ? 0.35 : 1);
      voice.gain.gain.setTargetAtTime(loud, t, jump ? 0.05 : 0.3);
    });

    const s = vehicles.find((v) => v.siren);
    if (s && !siren) siren = sirenVoice();
    if (siren) {
      // A truck that fades for a moment at the visitor keeps its siren.
      if (!s) {
        if (t - siren.seen > 1) dropSiren();
      } else {
        siren.seen = t;
        const vel = { x: Math.sin(s.yaw) * s.speed, y: Math.cos(s.yaw) * s.speed };
        const f = dopplerFactor(s, vel, player, lisVel);
        siren.doppler = f;
        // US "wail": a slow sweep between about 650 and 1500 Hz.
        const phase = (t - siren.t0) / 4.2;
        const wail = 650 + 850 * (0.5 - 0.5 * Math.cos(2 * Math.PI * phase));
        siren.pitch = wail * f;
        siren.osc.frequency.setTargetAtTime(wail * f, t, 0.015);
        place(siren.p, s.x, s.y, 7, 0.03);
      }
    }

    // Honk once per vehicle per approach.
    for (const v of vehicles) {
      if (v.siren || (v.fade ?? 1) < 0.5 || !threatens(player, v)) continue;
      if ((hornUntil.get(v.id) || 0) > t) continue;
      hornUntil.set(v.id, t + 3);
      horn(v.x, v.y, v.bus);
    }
    return true;
  }

  function sirenVoice() {
    const osc = n(ctx.createOscillator()),
      shape = n(ctx.createBiquadFilter()),
      gain = n(ctx.createGain()),
      p = panner(0, 0, 7, { ref: 40, rolloff: 0.9, max: 3000 });
    osc.type = "square";
    shape.type = "lowpass";
    shape.frequency.value = 3200;
    gain.gain.value = 0;
    gain.gain.setTargetAtTime(0.32, ctx.currentTime, 0.2);
    osc.connect(shape).connect(gain).connect(p).connect(sfx);
    osc.start();
    event("siren");
    return { osc, gain, p, t0: ctx.currentTime, seen: ctx.currentTime, doppler: 1, pitch: 0, stop: () => osc.stop() };
  }

  function dropSiren() {
    siren.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.3);
    const old = siren;
    setTimeout(() => old.stop(), 1500);
    siren = null;
  }

  function event(name, x = null, y = null) {
    log.push({ name, at: +ctx.currentTime.toFixed(2), x, y });
    if (log.length > 40) log.shift();
  }

  const ready = () => on && ctx && ctx.state === "running";

  function oneShot(x, y, h, opts) {
    const p = panner(x, y, h, opts);
    p.connect(sfx);
    return p;
  }

  function playClip(kind, dest, rate = 1, gain = 1) {
    const name = pickClip(kind),
      buffer = name && buffers.get(name);
    if (!buffer) return false;
    const src = n(ctx.createBufferSource()),
      g = n(ctx.createGain());
    src.buffer = buffer;
    src.playbackRate.value = rate;
    g.gain.value = gain;
    src.connect(g).connect(dest);
    src.start();
    return true;
  }

  function burst(dest, color, at, dur, { type = "bandpass", f0 = 1000, f1 = f0, q = 1, gain = 1 } = {}) {
    const src = n(ctx.createBufferSource()),
      filter = n(ctx.createBiquadFilter()),
      g = n(ctx.createGain());
    src.buffer = noiseBuffer(color);
    filter.type = type;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(f0, at);
    filter.frequency.exponentialRampToValueAtTime(f1, at + dur);
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(gain, at + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0008, at + dur);
    src.connect(filter).connect(g).connect(dest);
    src.start(at, Math.random());
    src.stop(at + dur + 0.05);
  }

  function tone(dest, type, at, dur, f0, f1, gain) {
    const o = n(ctx.createOscillator()),
      g = n(ctx.createGain());
    o.type = type;
    o.frequency.setValueAtTime(f0, at);
    o.frequency.exponentialRampToValueAtTime(f1, at + dur);
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(gain, at + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0008, at + dur);
    o.connect(g).connect(dest);
    o.start(at);
    o.stop(at + dur + 0.05);
  }

  function horn(x, y, bus = false) {
    if (!ready()) return;
    event("horn", x, y);
    const t = ctx.currentTime,
      p = oneShot(x, y, 3, { ref: 25 }),
      g = n(ctx.createGain()),
      lp = n(ctx.createBiquadFilter());
    lp.type = "lowpass";
    lp.frequency.value = 2400;
    g.gain.value = 0;
    g.connect(lp).connect(p);
    // Two detuned reeds near 420 and 500 Hz, like a typical dual-note horn.
    for (const f of bus ? [262, 330] : [415, 498]) {
      const o = n(ctx.createOscillator());
      o.type = "square";
      o.frequency.value = f;
      o.connect(g);
      o.start(t);
      o.stop(t + 0.75);
    }
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.22, t + 0.02);
    g.gain.setValueAtTime(0.22, t + 0.18);
    g.gain.linearRampToValueAtTime(0.0, t + 0.22);
    g.gain.linearRampToValueAtTime(0.22, t + 0.28);
    g.gain.setValueAtTime(0.22, t + 0.66);
    g.gain.linearRampToValueAtTime(0, t + 0.72);
  }

  // For the standalone prototype only.
  function crash(x, y) {
    if (!ready()) return;
    event("crash", x, y);
    const t = ctx.currentTime,
      p = oneShot(x, y, 3, { ref: 30 });
    tone(p, "sine", t, 0.45, 95, 38, 0.9);
    burst(p, "white", t, 0.5, { f0: 900, f1: 300, q: 0.8, gain: 0.9 });
    burst(p, "brown", t, 0.8, { type: "lowpass", f0: 600, f1: 120, gain: 0.8 });
    for (let i = 0; i < 14; i++) {
      const at = t + 0.05 + Math.random() * 0.7;
      burst(p, "white", at, 0.05 + Math.random() * 0.12, {
        type: "highpass",
        f0: 4500 + Math.random() * 3000,
        gain: 0.25 * Math.random(),
      });
    }
  }

  // size 1 for a full step into water, about 0.35 for sloshing while in it.
  function splash(x, y, size = 1) {
    if (!ready()) return;
    event(size > 0.6 ? "splash" : "slosh", x, y);
    const t = ctx.currentTime,
      p = oneShot(x, y, 0.5, { ref: 12 });
    if (playClip("splash", p, size > 0.6 ? 1 : 1.15, Math.min(1, size))) return;
    burst(p, "white", t, 0.35 * size + 0.1, { f0: 2600, f1: 500, q: 0.9, gain: 0.7 * size });
    burst(p, "brown", t, 0.5 * size, { type: "lowpass", f0: 500, f1: 120, gain: 0.6 * size });
    const bubbles = Math.round(10 * size) + 2;
    for (let i = 0; i < bubbles; i++) {
      const at = t + 0.06 + Math.random() * 0.6 * size,
        f = 380 + Math.random() * 600;
      tone(p, "sine", at, 0.04 + Math.random() * 0.05, f, f * 2.4, 0.12 * Math.random());
    }
  }

  // A soft footfall, for a passer-by close to the visitor: a low heel thud and
  // a little grit. Synthesized; there is no footstep clip. Not logged as an
  // event (they come several a second); stats() counts them.
  function step(x, y, gain = 1) {
    if (!ready()) return;
    steps++;
    const t = ctx.currentTime,
      p = oneShot(x, y, 0.2, { ref: 6, rolloff: 1.4, max: 80 }),
      g = clamp(gain, 0, 1);
    burst(p, "brown", t, 0.09, { type: "lowpass", f0: 900, f1: 160, gain: 0.55 * g });
    burst(p, "white", t + 0.012, 0.05, { f0: 2600, f1: 1500, q: 1.2, gain: 0.07 * g });
  }

  // kind: "song" | "crow" | "goose"
  function bird(x, y, h, kind = "song") {
    if (!ready()) return;
    event(kind, x, y);
    const t = ctx.currentTime,
      p = oneShot(x, y, h, { ref: 20, rolloff: 0.9 });
    if (playClip(kind, p, 0.94 + Math.random() * 0.12, kind === "song" ? 0.7 : 0.55)) return;
    if (kind === "song") {
      const notes = 2 + Math.floor(Math.random() * 4),
        f = 2600 + Math.random() * 1600;
      for (let i = 0; i < notes; i++)
        tone(p, "sine", t + i * 0.11, 0.08, f * (1 + 0.15 * Math.sin(i)), f * 1.35, 0.06);
    } else {
      // A crow's caw or a goose honk: a buzzy fundamental through a formant.
      const crowCall = kind === "crow",
        bp = n(ctx.createBiquadFilter());
      bp.type = "bandpass";
      bp.frequency.value = crowCall ? 1300 : 900;
      bp.Q.value = 2.5;
      bp.connect(p);
      const calls = crowCall ? 2 + Math.floor(Math.random() * 2) : 1;
      for (let i = 0; i < calls; i++) {
        const at = t + i * (crowCall ? 0.42 : 0.3);
        tone(bp, "sawtooth", at, crowCall ? 0.3 : 0.22, crowCall ? 620 : 420, crowCall ? 470 : 360, 0.35);
      }
    }
  }

  function stats() {
    const busy = carVoices.filter((v) => v.id !== null);
    return {
      on,
      state: ctx ? ctx.state : "not started",
      sampleRate: ctx?.sampleRate ?? null,
      panningModel: mobile ? "equalpower" : "HRTF",
      muted: !on,
      nodesCreated: created,
      updates,
      clipsRequested: requested.length,
      clipsLoaded: buffers.size,
      vehicleVoices: busy.length,
      busVoices: busy.filter((v) => v.bus).length,
      recordedCars: busy.filter((v) => !v.bus && v.carClip).length,
      trafficBed: bedClip ? "clip" : "synth",
      voicePool: carVoices.length,
      voiceDoppler: busy.map((v) => +v.doppler.toFixed(3)),
      trainVoices: railVoices.filter((v) => v.id !== null).map((v) => ({ id: v.id, underground: v.underground })),
      sirenActive: !!siren,
      sirenDoppler: siren ? +siren.doppler.toFixed(3) : null,
      sirenPitchHz: siren ? Math.round(siren.pitch) : null,
      trafficGain: bed ? +bed.gain.value.toFixed(3) : 0,
      steps,
      events: log.length,
      lastEvent: log.at(-1)?.name ?? "none",
      log: log.slice(),
    };
  }

  return {
    start,
    setOn,
    get on() {
      return on;
    },
    // Prototype names.
    setMuted: (m) => setOn(!m),
    get muted() {
      return !on;
    },
    setListener,
    update,
    quiet,
    horn,
    crash,
    splash,
    bird,
    step,
    stats,
    /** For a sound made elsewhere (the walk's car): where it goes, and the noise there is. Null while nothing plays. */
    out: () => (ctx && on && ctx.state === "running" ? { ctx, to: sfx, noise: noiseBuffer } : null),
  };
}

// The prototype's name for the factory.
export const createSoundscape = createStreetSound;
