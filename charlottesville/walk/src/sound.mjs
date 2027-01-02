// Street sound effects for the Medford Walk, on the shared engine viewer/street-sound.mjs (the
// Cambridge Walk's): spatial sound that follows the camera, with Doppler for anything moving.
//   traffic   the illustrated cars (the car loop) and buses (the bus loop) near the walker, and the
//             street din that rises with them (life.mjs audible)
//   transit   the illustrated trains, or with Live vehicles on the MBTA's reported buses and trains
//   people    soft footfalls of the passers-by within a few steps, synthesized (there is no clip; the
//             crowd murmur was dropped for Cambridge too, as a short loop repeats too plainly)
//   birds     calls from overhead by setting: geese near mapped water (the Mystic and the lakes) and
//             now and then over the Fells, songbirds in parks and open space, crows on the streets
//   water     a little lapping now and then from the nearest mapped water or pool edge, a splash on
//             stepping into mapped water away from the streets, and sloshing while moving in it
// All of it is illustration: no sound is a recording of Medford, and none says where a real vehicle,
// person or bird is (live vehicles are heard where they are drawn). The clips are AI-generated
// (audio/sfx/SOURCES.md); the rest is synthesized in the browser.
//
// Sound is off until a visitor turns it on; their choice is then kept in this browser.
// Nothing is created or fetched before a click, tap or movement key in the Illustrated street view,
// and nothing at all while Sound effects is off (the switch and its setting open-cambridge.sfx.v1
// are shared with the Cambridge Walk), in Geometry, in Rooftops, while riding along, or when the
// system asks for reduced motion. With sound off, or before it has started, frame() returns at once.
//
// Interface: createSound(ctx, {doc, win, storage, AudioContext, fetch}) -> {frame(dt), mode(), wire(),
//   stats()}; the options exist for tests and default to the browser globals.
import {HEARING_FT, SFX_KEY, createStreetSound, readSfx} from "../../../viewer/street-sound.mjs";
import {BIKE_EYE_HEIGHT} from "../../../viewer/bike.mjs";
import {EYE_FT, inRings} from "./geo.mjs";

// The clips, relative to medford/walk/ where the bundle runs.
export const CLIP_BASE = "audio/sfx/";
export const RATE = 1 / 18; // s between audio updates, as in the Cambridge Walk
const STEP_FT = 40; // people heard within this many feet
const STEP_VOICES = 3; // and at most this many of them
const STRIDE_FT = 2.5; // one footfall per this many feet walked
const LAP_FT = 150; // water heard lapping within this many feet of its edge
const POOL_FT = 80; // a pool, nearer
const GOOSE_FT = 400; // geese where mapped water lies within this many feet
const PARK_FT = 60; // songbirds in, or this near, a park or open space
const WILD_SQFT = 1e7; // a park or open space this wide (about 230 acres) is a reservation: the Fells

// ---------- pure helpers ----------

/**
 * The bird for a setting: geese by the water, songbirds in parks, crows on the streets. In a wide
 * reservation (the Fells) one call in three is a goose flying over between its reservoirs.
 */
export function birdKind(wet, park, wild = false, rand = Math.random) {
  return wet ? "goose" : wild ? (rand() < 1 / 3 ? "goose" : "song") : park ? "song" : "crow";
}

/**
 * The edges of mapped areas (streets.mjs polygons: [outer, ...holes], flat rings in tenths of a foot),
 * for "how far is the nearest water". near(x, y, r) -> {x, y, d, inside, k} in feet, the nearest edge
 * point within r ft (inside: (x, y) lies in an area; k: the polygon of that edge, or of the area
 * (x, y) lies in), or null when there is neither. at(x, y): the polygon (x, y) lies in, or -1.
 * around(x, y, r): every polygon with an edge within r ft or holding (x, y). area(k): a polygon's outer
 * area in square feet.
 */
export function edgeIndex(polys, cell = 200) {
  const cells = new Map(), boxes = [];
  const key = (i, j) => i + "_" + j;
  polys.forEach((poly, k) => {
    let l = Infinity, r = -Infinity, s = Infinity, n = -Infinity;
    for (const ring of poly)
      for (let j = 0; j < ring.length - 1; j += 2) {
        const ax = ring[j] / 10, ay = ring[j + 1] / 10, nx = (j + 2) % ring.length, bx = ring[nx] / 10, by = ring[nx + 1] / 10;
        l = Math.min(l, ax); r = Math.max(r, ax); s = Math.min(s, ay); n = Math.max(n, ay);
        for (let i = Math.floor(Math.min(ax, bx) / cell); i <= Math.floor(Math.max(ax, bx) / cell); i++)
          for (let jj = Math.floor(Math.min(ay, by) / cell); jj <= Math.floor(Math.max(ay, by) / cell); jj++) {
            const c = key(i, jj);
            if (!cells.has(c)) cells.set(c, []);
            cells.get(c).push(ax, ay, bx, by, k);
          }
      }
    boxes.push([l, r, s, n, k]);
  });
  function at(x, y) {
    for (const [l, r, s, n, k] of boxes) if (x >= l && x <= r && y >= s && y <= n && inRings(x * 10, y * 10, polys[k])) return k;
    return -1;
  }
  function near(x, y, r) {
    if (!Number.isFinite(x + y) || !boxes.length) return null;
    let best = null, bd = r;
    for (let i = Math.floor((x - r) / cell); i <= Math.floor((x + r) / cell); i++)
      for (let j = Math.floor((y - r) / cell); j <= Math.floor((y + r) / cell); j++) {
        const segs = cells.get(key(i, j));
        if (!segs) continue;
        for (let q = 0; q < segs.length; q += 5) {
          const ax = segs[q], ay = segs[q + 1], ux = segs[q + 2] - ax, uy = segs[q + 3] - ay, L2 = ux * ux + uy * uy;
          const t = L2 ? Math.max(0, Math.min(1, ((x - ax) * ux + (y - ay) * uy) / L2)) : 0;
          const px = ax + t * ux, py = ay + t * uy, d = Math.hypot(px - x, py - y);
          if (d <= bd) {
            bd = d;
            best = {x: px, y: py, d, k: segs[q + 4]};
          }
        }
      }
    const k = at(x, y);
    if (!best && k < 0) return null;
    return best ? {...best, inside: k >= 0} : {x, y, d: 0, inside: true, k};
  }
  // Every polygon with an edge within r ft of (x, y), or holding it.
  function around(x, y, r) {
    const ks = new Set(), k0 = at(x, y);
    if (k0 >= 0) ks.add(k0);
    for (let i = Math.floor((x - r) / cell); i <= Math.floor((x + r) / cell); i++)
      for (let j = Math.floor((y - r) / cell); j <= Math.floor((y + r) / cell); j++) {
        const segs = cells.get(key(i, j));
        if (!segs) continue;
        for (let q = 0; q < segs.length; q += 5) {
          if (ks.has(segs[q + 4])) continue;
          const ax = segs[q], ay = segs[q + 1], ux = segs[q + 2] - ax, uy = segs[q + 3] - ay, L2 = ux * ux + uy * uy;
          const t = L2 ? Math.max(0, Math.min(1, ((x - ax) * ux + (y - ay) * uy) / L2)) : 0;
          if (Math.hypot(ax + t * ux - x, ay + t * uy - y) <= r) ks.add(segs[q + 4]);
        }
      }
    return [...ks];
  }
  function area(k) {
    const ring = polys[k] ? polys[k][0] : [];
    let a = 0;
    for (let j = 0; j < ring.length - 1; j += 2) {
      const nx = (j + 2) % ring.length;
      a += ring[j] * ring[nx + 1] - ring[nx] * ring[j + 1];
    }
    return Math.abs(a) / 200;
  }
  return {near, at, around, inside: (x, y) => at(x, y) >= 0, area, size: polys.length};
}

/**
 * Footfalls due this update for the people nearest (x, y): at most `voices` of those within `reach`
 * ft, one footfall each time a person has walked another STRIDE_FT. `phase` (a Map, id -> feet) carries
 * the stride between calls and forgets those no longer near. Returns [{x, y, gain}] for the engine.
 */
export function footfalls(people, x, y, span, phase, reach = STEP_FT, voices = STEP_VOICES) {
  const near = people.map(p => ({p, d: Math.hypot(p.x - x, p.y - y)})).filter(r => r.d < reach && r.p.speed > 0.3)
    .sort((a, b) => a.d - b.d).slice(0, voices);
  const keep = new Set(near.map(r => r.p.id)), out = [];
  for (const id of [...phase.keys()]) if (!keep.has(id)) phase.delete(id);
  for (const {p, d} of near) {
    // A new neighbour starts mid-stride, so two arriving together do not step in unison.
    let walked = (phase.has(p.id) ? phase.get(p.id) : ((p.id * 0.618) % 1) * STRIDE_FT) + p.speed * span;
    if (walked >= STRIDE_FT) {
      walked %= STRIDE_FT;
      out.push({x: p.x, y: p.y, gain: 1 - 0.5 * (d / reach)});
    }
    phase.set(p.id, walked);
  }
  return out;
}

// The shared engine takes a missing setting as on. Here a missing or unreadable one is off.
export const offAtFirst = store => ({
  getItem(key) {
    let kept = null;
    try {
      kept = store().getItem(key);
    } catch {}
    return kept ?? (key === SFX_KEY ? '{"on":false}' : null);
  },
  setItem: (key, value) => store().setItem(key, value),
});

// ---------- the module ----------

export function createSound(ctx, opts = {}) {
  const doc = opts.doc || globalThis.document, win = opts.win || globalThis;
  const storage = offAtFirst(() => "storage" in opts ? opts.storage : globalThis.localStorage);
  const reduced = win.matchMedia ? win.matchMedia("(prefers-reduced-motion: reduce)") : {matches: false};
  let engine = null, wait = 0, last = null, wet = false, sloshWait = 0, lapWait = 2, birdWait = 3;
  let setting = null, settingAt = -Infinity, clock = 0, water = null, pools = null, parks = null, indexed = null;
  const phase = new Map();
  const button = () => doc.getElementById && doc.getElementById("sfx");

  const illustrated = () => ctx.state && ctx.state.mode === "illustrated";
  // Sound plays only from the Illustrated street view, never with reduced motion asked for.
  const allowed = () => illustrated() && !reduced.matches;
  const hearing = () => {
    const mv = ctx.get("movement"), ride = ctx.W && ctx.W.ride;
    return allowed() && (!mv || !mv.view || mv.view() === "street") && !(ride && ride.on && (ride.air || !ride.where)); // in the car the street is heard
  };
  const on = () => (engine ? engine.on : readSfx(storage).on);
  const make = () => (engine ??= createStreetSound({mobile: ctx.phone(), base: CLIP_BASE, storage, doc,
    ...(opts.AudioContext ? {AudioContext: opts.AudioContext} : {}), ...(opts.fetch ? {fetch: opts.fetch} : {})}));

  // The mapped water, pools and parks, indexed once per layer set (data.streets is new on a City switch).
  function areas() {
    const s = ctx.data && ctx.data.streets;
    if (!s || indexed === s) return !!s;
    indexed = s;
    water = edgeIndex(s.water || []);
    pools = edgeIndex(s.pools || []);
    parks = edgeIndex(s.lawns || []);
    return true;
  }

  function sync() {
    const b = button(), yes = on();
    ctx.emit?.("sound", yes);
    if (!b) return;
    b.setAttribute("aria-pressed", String(yes));
    b.classList.toggle("on", yes);
    b.title = !yes ? "Sound effects off" : reduced.matches ? "Sound effects on, but silent while your system asks for reduced motion"
      : "Sound effects on: illustrated street sounds, not recordings";
  }

  // A trusted click, tap on the view or movement key starts the sound (browsers keep audio suspended
  // until one).
  function gesture(e) {
    if (!e.isTrusted || e.metaKey || e.altKey || e.ctrlKey) return;
    if (e.target && e.target.closest && e.target.closest("#sfx, a, input, textarea, select, [contenteditable]")) return;
    if (e.type === "pointerup" && e.target && e.target.tagName !== "CANVAS") return;
    if (e.type === "keydown" && !/^(Arrow|Key[WASDQE]|Enter|Space)/.test(e.code)) return;
    if (!on() || !allowed()) return;
    if (make().stats().state !== "running") engine.start();
  }

  function wire() {
    for (const type of ["click", "pointerup", "keydown"]) win.addEventListener(type, gesture);
    const b = button();
    if (b)
      b.addEventListener("click", toggle);
    win.addEventListener("storage", e => {
      if (e.key !== SFX_KEY) return;
      if (engine && engine.on !== readSfx(storage).on) engine.setOn(readSfx(storage).on);
      sync();
    });
    if (reduced.addEventListener) reduced.addEventListener("change", () => (reduced.matches && quiet(), sync()));
    sync();
  }
  /** Sound on or off, as the line of the Menu does. Returns whether it is on. */
  function toggle() {
    const next = !on();
    // Off always reaches the engine. On starts it only where sound may play; elsewhere the
    // choice is kept and the next gesture in the street view starts it.
    if (engine || (next && allowed())) make().setOn(next);
    else
      try {
        storage.setItem(SFX_KEY, JSON.stringify({on: next}));
      } catch {}
    if (!next) phase.clear();
    sync();
    return next;
  }

  function quiet() {
    if (engine) engine.quiet();
    last = null;
    phase.clear();
  }

  function birds(x, y) {
    if (clock - settingAt > 2 || !setting) {
      settingAt = clock;
      const shore = water.near(x, y, GOOSE_FT), park = parks.around(x, y, PARK_FT);
      setting = {shore, park: park.length > 0, wild: park.some(k => parks.area(k) > WILD_SQFT)};
    }
    setting.kind = birdKind(!!setting.shore, setting.park, setting.wild);
    // From 40 to 110 ft off and 35 to 80 ft up; geese over the water when it is near.
    const a = Math.random() * 2 * Math.PI, r = 40 + Math.random() * 70, s = setting.shore;
    const bx = s ? s.x + Math.cos(a) * 30 : x + Math.cos(a) * r, by = s ? s.y + Math.sin(a) * 30 : y + Math.sin(a) * r;
    engine.bird(bx, by, 35 + Math.random() * 45, setting.kind);
    return setting.kind === "song" ? 2 + Math.random() * 3 : 4 + Math.random() * 5;
  }

  function waterSounds(x, y, speed, span, riding) {
    const lake = water.near(x, y, LAP_FT), pool = pools.near(x, y, POOL_FT);
    // In mapped water away from the streets (a bridge carries a street over the river).
    const nav = ctx.data.nav, inArea = !!(lake && lake.inside || pool && pool.inside);
    const street = inArea && nav ? nav.nearest(x, y) : null;
    const now = inArea && !(street && street.dist <= 25);
    if (now && !wet) engine.splash(x, y, riding ? 1.2 : 1);
    else if (now && speed > 2 && (sloshWait -= span) <= 0) {
      engine.splash(x, y, 0.35);
      sloshWait = 0.7;
    } else if (!now && (lake || pool) && (lapWait -= span) <= 0) {
      const edge = pool && (!lake || pool.d < lake.d) ? pool : lake;
      engine.splash(edge.x, edge.y, edge === pool ? 0.45 : 0.3);
      lapWait = 2.5 + Math.random() * 3;
    }
    wet = now;
  }

  function frame(dt) {
    // Off, not started, or a hidden tab: no work at all.
    if (!engine || !engine.on || doc.hidden) return;
    if ((wait += dt) < RATE) return;
    const span = wait;
    wait = 0;
    clock += span;
    if (!hearing() || !areas()) return quiet();
    const cam = ctx.camera.position, x = cam.x, y = -cam.z, yaw = -ctx.camera.rotation.y;
    let vx = 0, vy = 0;
    if (last) {
      vx = (x - last.x) / span;
      vy = (y - last.y) / span;
      // A jump to another place is not motion.
      if (Math.hypot(vx, vy) > 80) vx = vy = 0;
    }
    last = {x, y};
    const mv = ctx.get("movement"), riding = !!(mv && mv.riding && mv.riding());
    engine.setListener(x, y, yaw, riding ? BIKE_EYE_HEIGHT : EYE_FT);
    const life = ctx.get("life");
    const heard = life && life.audible ? life.audible(x, y, HEARING_FT) : {vehicles: [], trains: [], people: []};
    engine.update({player: {x, y, vx, vy}, vehicles: heard.vehicles, trains: heard.trains});
    for (const f of footfalls(heard.people, x, y, span, phase)) engine.step(f.x, f.y, f.gain);
    // Birds are street life: the Street life switch silences them with the people and traffic.
    const lifeShown = ctx.world && ctx.world.getObjectByName("street life");
    if ((birdWait -= span) <= 0) birdWait = !lifeShown || lifeShown.visible ? birds(x, y) : 3;
    waterSounds(x, y, Math.hypot(vx, vy), span, riding);
  }

  function stats() {
    if (!engine) return {on: on(), state: "not started", voices: 0};
    const s = engine.stats();
    return {...s, voices: s.vehicleVoices + s.trainVoices.length, birds: setting ? setting.kind : null, wild: !!(setting && setting.wild), wet, hearing: hearing()};
  }

  return {frame, wire, stats, toggle, isOn: on, silent: () => !allowed(), out: () => (hearing() && engine?.out?.()) || null, mode: () => (illustrated() ? null : quiet()), get engine() {
    return engine;
  }};
}
