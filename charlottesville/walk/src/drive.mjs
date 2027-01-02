// A car to drive. It is a game: how it drives (car-physics.mjs) is no record of any car, and no traffic rule is enforced. The streets are the record's.
//
// - It goes over curbs, sidewalks and grass, and stays on the level of the street it is on (car-road.mjs). Walls, trees, poles, other cars and water stop it, and it can always get away from them.
// - Nobody gets hurt: it brakes by itself for people and other cars, and stands until they have gone.
// - It waits where the city has not loaded, and goes slower while it loads.
// - Who gets out stands on the sidewalk, and the car stays where it is. The others drive round it.
// - Its sound is made here (car-sound.mjs), and is off until somebody turns on the walk's sound, in the card or the Menu.
//
// The cars are three of our own (charlottesville/cars, Open Cars). It is a file of its own, which flight.mjs loads when it is chosen.
// Interface: createDrive(ctx) -> {start(), stop(), flying(), frame(dt, now), leave(), ...}
import * as THREE from "three";
import {CARS, carAt, carStick, drive} from "./car-physics.mjs";
import {START, createRoad} from "./car-road.mjs";
import {createCarSound} from "./car-sound.mjs";
import {CARS as MODELS} from "./cars.mjs";
import {createCockpit, keysElsewhere, reachedByTab, savePicture, stick} from "./cockpit.mjs";
import {panelOpen, somethingOpen} from "./keys.mjs";
import {along, bodyGap, clash, driveGraphSteps} from "./life-streets.mjs";

const KEYS = {KeyW: "go", ArrowUp: "go", KeyS: "brake", ArrowDown: "brake", KeyA: "left", ArrowLeft: "left", KeyD: "right", ArrowRight: "right", Space: "hand", KeyH: "horn"};
const RAD = Math.PI / 180, MPH = 15 / 22, FT_PER_M = 3.28084, LOADING = 44, JAM = 20; // JAM: s that the car stands while somebody presses Go. LOADING: ft/s, 30 mph, the most while streets near the car load
const IDLE = {go: 0, brake: 0, steer: 0, hand: false}, ORDER = Object.keys(CARS);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), near = (v, to, rate, dt) => to + (v - to) * Math.exp(-rate * dt), wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

export function createDrive(ctx) {
  const {camera, scene, data, W} = ctx, $ = id => document.getElementById(id), life = () => ctx.get("life"), move = () => ctx.get("movement"), say = (t, ms) => ctx.get("ui").notice(t, ms);
  const seat = createCockpit(ctx, {id: "drive", label: "Drive a car", car: true,
    pads: `<div data-stick="steer"><i></i><small>steer</small></div><button type="button" class="horn">Horn</button><p><button type="button" data-foot="go">Go</button><button type="button" data-foot="brake">Brake</button></p>`,
    help: `Hold Go to drive. Hold Brake to stop, and longer to back up. Round pad: steer.<span class="more"> It brakes for people by itself. This is a game, not how a real car drives.</span>`,
    more: `<button type="button" class="ear" id="driveSound" aria-pressed="false" title="Sound of the whole walk"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9z"/><path class="on" d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/><path class="off" d="m16.5 9.5 5 5m0-5-5 5"/></svg><span>Sound</span></button>`,
    keys: "W go · S brake, then back up · A D steer · Space handbrake · H horn<br>It brakes for people by itself. This is a game, not how a real car drives.",
    acts: [["Kind", "Change car", "Take another car, while this one stands"], ["Back", "Back on street", "Put the car back on the nearest street (R)"], ["Eye", "From the seat", "See what the driver sees (V)"], ["Picture", "Picture", "Save a picture"]]});
  const held = new Set(), pads = {}, models = {}, noise = () => ctx.get("sound"), sound = createCarSound(() => noise()?.out());
  let road = null, steps = null, kind = ORDER[0], car = null, from = null, waiting = null, view = null, guest = null, left = null;
  let trackAt = 0, toldAt = 0, wrongFor = 0, stuckFor = 0, lookedAt = 0, hitAt = 0, warned = false, jammed = 0;
  const driving = () => !!waiting || !!car && !left;

  // ---------- the cars ----------

  const asked = {};
  /** The detailed model of a kind, loaded once. */
  const fetchModel = k => (asked[k] ??= life().bringCars().then(async f => {
    if (!await f.load(MODELS.findIndex(m => m.name === k))) throw new Error(k);
    const m = f.moving(CARS[k].seed);
    if (!m) throw new Error(k);
    m.object.userData = {illustration: "the car you drive", kind: "drive"};
    m.driver = null;
    m.front = [];
    m.wheels = []; // {o, y: where it sits in the model, turn: how a twist in the street moves it}
    m.object.traverse(o => {
      o.userData.illustration = "the car you drive";
      o.raycast = () => {};
      if (o.name === "driver") m.driver = o;
      if (/wheel.?front/.test(o.name)) (o.rotation.order = "YXZ"), m.front.push(o);
      if (/wheel(front|rear)(left|right)$/.test(o.name)) m.wheels.push({o, y: o.position.y, turn: /front/.test(o.name) === /right$/.test(o.name) ? 1 : -1});
    });
    m.eye = [-0.38 * FT_PER_M, (m.driver.position.y + 1.25) * FT_PER_M, (m.driver.position.z + 0.16) * FT_PER_M];
    return (models[k] = m);
  }));
  function show(k) {
    for (const m of Object.values(models)) scene.remove(m.object);
    if (k) scene.add(models[k].object);
  }

  // ---------- getting in and out ----------

  /** A free place in the right lane of the nearest street: the car, standing there, or null. */
  function lane(x, y, h) {
    const list = [];
    for (const r of [150, 500, 1200]) {
      road.graph.index.near(x, y, r, e => {
        if (!road.forCars(e) || e.len < 30 || list.some(o => o.e === e)) return;
        let best = null;
        for (let s = Math.min(12, e.len / 3); s < e.len; s += 8) {
          const p = along(e, s, {}), d = Math.hypot(p.x - x, p.y - y);
          if (!best || d < best.d) best = {e, s, d};
        }
        // An alley, a street with room for one car only, or one that ends at the Mall, only when one stands on it or it is much nearer.
        const poor = e.rank < 0 ? 60 : !e.oneway && e.width < 16 || [e.a, e.b].some(n => road.graph.nodes[n].edges.every(id => road.graph.edges[id] === e || !road.forCars(road.graph.edges[id]))) ? 130 : 0;
        list.push({...best, d: best.d + (best.d > e.width / 2 + 6 ? poor : 0)});
      });
      if (list.length) break;
    }
    // First in the middle of the right lane, with room to the cars before and behind it. Where there is none, wherever the car fits. And with a good piece
    // of street ahead: else the other way along it, or on the next street. Where no place has that, the one with the most.
    let most = null;
    for (const roomy of [true, false]) for (const {e, s} of list.sort((a, b) => a.d - b.d).slice(0, roomy ? 4 : 12)) for (const turned of e.oneway ? [false] : [false, true]) for (let k = 0; k < 24; k++) {
      const at = s + (k % 2 ? -1 : 1) * Math.ceil(k / 2) * 10;
      if (at < 8 || at > e.len - 8) continue;
      const p = along(e, at, {}), way = e.oneway || (p.dx * Math.sin(h) + p.dy * Math.cos(h) < 0 !== turned ? -1 : 1), dx = p.dx * way, dy = p.dy * way;
      if (!road.loaded(p.x, p.y)) continue;
      for (const off of e.oneway ? roomy ? [0] : [0, e.width / 5, -e.width / 5] : roomy ? [e.width / 4, e.width / 5] : [e.width / 4, e.width / 5, e.width / 8, 1, 0]) {
        const c = {...carAt(p.x + dy * off, p.y - dx * off, Math.atan2(dx, dy)), street: e.name};
        c.z = ctx.get("decks").level(c.x, c.y, dx, dy) ?? data.terrain.surface(c.x, c.y);
        road.update(c, performance.now());
        if (road.ok(c) && road.paved(c) && !(roomy && road.things().bodies.some(b => clash({...c, half: CARS[kind].long / 2 + 8, wide: CARS[kind].wide / 2}, b)))) {
          c.free = road.free(e, at, way, off, c.z);
          if (c.free >= START) return c;
          if (!(most?.free >= c.free)) most = c;
        }
      }
    }
    return most;
  }

  function start() {
    if (driving()) return;
    if (ctx.get("then")?.on()) return say("The cars here are of today. Turn back to today first, then drive.", 5000);
    const s = ctx.state;
    from = {x: s.x, y: s.y, heading: s.heading};
    move().setView("street");
    view = {orbit: 0, up: 0, zoom: 1, seat: false, yaw: s.heading * RAD, far: 20};
    waiting = {since: performance.now(), tried: 0};
    warned = false;
    say("Getting your car ready…", 120000); // until it is there, or what went wrong is said
    fetchModel(kind).catch(() => {
      if (!waiting) return;
      delete asked[kind];
      stop();
      say("The car could not load. Please try again.", 6000);
    });
    seat.enter({
      look(dx, dy) {
        lookedAt = performance.now();
        view.orbit = wrap(view.orbit + dx * 0.005);
        view.up = clamp(view.up + dy * 0.004, view.seat ? -0.5 : -0.12, view.seat ? 0.5 : 1);
      },
      zoom(k) { view.zoom = clamp(view.zoom / k, 0.6, 3); },
      where: () => (car ? [car.x, car.y, 0] : [from.x, from.y, 0])});
    eye(false);
  }
  /** The streets for cars. The street life has them, but with records only there is none, so they are worked out here, some each frame. */
  function streets() {
    if (road) return true;
    let g = life().graph();
    if (!g) {
      steps ??= driveGraphSteps(data.layers["osm:streets"] || [], data.sides);
      for (const until = performance.now() + 8; !g && performance.now() < until;) {
        const r = steps.next();
        if (r.done) g = r.value;
      }
    }
    if (g) (road = createRoad(ctx, g)).graph = g;
    return !!road;
  }
  function begin(now) {
    if (!streets() || !models[kind] || now - waiting.tried < 250) return;
    waiting.tried = now;
    road.use(CARS[kind]);
    // The car that was left near here is the one to get into again.
    const again = left && Math.hypot(left.x - from.x, left.y - from.y) < 200 ? left : null, c = again ?? lane(from.x, from.y, from.heading * RAD);
    if (!c) {
      if (now - waiting.since < 9000) return; // what stands in the street may still be loading, or drive on
      stop();
      return say("There is no street with room for a car near here. Try another street.", 6000);
    }
    car = {...c, v: 0, u: 0, r: 0, held: null};
    left = waiting = null;
    view.yaw = car.h;
    show(kind);
    guest = {at: {x: car.x, y: car.y, heading: car.h}, shown: car.h, v: 0, len: CARS[kind].long, wide: CARS[kind].wide / 2, kind: "car", bike: false, uid: 0, driven: true};
    life().guest(guest);
    const street = car.street || "the street";
    say(again ? "You are back in your car." : `Your car is on ${street}. Hold Go or W to drive.`, 6000);
    ctx.emit("say", `You sit in a car on ${street}. W goes, S brakes and then backs up, A and D steer, Space is the handbrake. R puts the car back on the street. It brakes for people by itself. The button Stop driving lets you get out.`);
  }
  /** Ends the drive. The car stays, if there is one. */
  function stop(go = null) {
    if (!driving()) return;
    if (waiting) say("Getting your car ready…", 300);
    waiting = null;
    sound.stop();
    held.clear();
    for (const k in pads) delete pads[k];
    if (car) {
      left = {...car, v: 0, u: 0, r: 0, steer: 0};
      guest.driven = false;
      guest.v = 0;
      models[kind].driver.visible = false; // nobody sits in a car that was left
      pose(left);
    }
    seat.leave(go);
  }
  ctx.on("jump", () => stop());
  ctx.on("view", v => v === "roof" && stop());
  // In the city of an old map there is no car.
  ctx.on("tile", () => {
    if (!left || !guest) return;
    const old = !!ctx.get("then")?.on();
    show(old ? null : kind);
    life().guest(old ? null : guest);
  });

  /** Out of the car, onto the sidewalk beside it, or the edge of the street. */
  function leave() {
    if (!driving()) return;
    if (!car || waiting) return stop(() => move().goTo(from.x, from.y, from.heading));
    const at = road.curb(car.x, car.y, car.z, car.h), {x, y, h} = car;
    stop(() => (at ? move().goTo(at.x, at.y, h / RAD) : move().goStreet(x, y)));
    say(at ? `You are on ${at.walk ? "the sidewalk" : "foot again"}. Your car stays here.` : "You are on foot again.", 4000);
  }
  function back() {
    if (!car || waiting) return;
    const c = lane(car.x, car.y, car.h);
    if (!c) return say("There is no free street near here.", 4000);
    car = c;
    view.yaw = c.h;
    say("Back on " + (c.street || "the street") + ".", 2500);
  }
  function another() {
    if (!car || waiting) return;
    if (Math.abs(car.v) > 1) return say("Stop first, then take another car.", 3500);
    const next = ORDER[(ORDER.indexOf(kind) + 1) % ORDER.length], was = kind;
    $("driveKind").disabled = true;
    fetchModel(next).then(() => {
      if (!car || left || waiting) return;
      road.use(CARS[next]);
      const here = road.ok({...car, steer: 0}) ? car : lane(car.x, car.y, car.h);
      if (!here) {
        road.use(CARS[was]);
        return say("There is no room here for the " + CARS[next].said + ".", 4000);
      }
      kind = next;
      car = {...carAt(here.x, here.y, here.h), z: here.z};
      guest.len = CARS[kind].long;
      guest.wide = CARS[kind].wide / 2;
      show(kind);
      eye(view.seat);
      say("Now you drive the " + CARS[kind].said + ".", 3500);
    }, () => {
      delete asked[next];
      say("That car could not load. Please try again.", 5000);
    }).finally(() => {
      $("driveKind").disabled = false;
      $("driveName").textContent = CARS[kind].name;
    });
  }
  function eye(on = !view.seat) {
    view.seat = on;
    view.orbit = view.up = 0;
    $("driveEye").setAttribute("aria-pressed", String(on));
    $("driveEye").textContent = on ? "From behind" : "From the seat";
  }

  // ---------- keys, the pad, the pedals and the buttons ----------

  const busy = e => keysElsewhere(e) || (e.code === "Space" && reachedByTab(e.target.closest?.("button, a, summary")));
  addEventListener("keydown", e => {
    if (!driving() || e.metaKey || e.ctrlKey || e.altKey || busy(e)) return;
    if (/^Key/.test(e.code) && $("letters")?.checked === false) return; // Settings: letter keys off. The arrow keys and Space are left.
    if ((e.code === "KeyV" || e.code === "KeyR") && !e.repeat) return somethingOpen() ? undefined : e.code === "KeyV" ? eye() : back();
    const k = KEYS[e.code];
    if (!k) return;
    e.preventDefault();
    held.add(k);
  });
  addEventListener("keyup", e => {
    if (held.delete(KEYS[e.code]) && e.code === "Space") e.preventDefault(); // or a button that has the keyboard is pressed as the key comes up
  });
  addEventListener("blur", () => held.clear());
  for (const [id, go] of [["driveStop", leave], ["driveKind", another], ["driveBack", back], ["driveEye", () => eye()], ["drivePicture", () => savePicture(ctx, "charlottesville-from-the-car.jpg")]])
    $(id).addEventListener("click", () => {
      go();
      if (driving() && matchMedia("(pointer:fine)").matches) ctx.renderer.domElement.focus({preventScroll: true});
    });
  // The sound of the whole walk, on and off.
  const ear = on => $("driveSound").setAttribute("aria-pressed", String(!!on));
  ctx.on("sound", ear);
  ear(noise()?.isOn());
  $("driveSound").addEventListener("click", () => {
    const on = noise().toggle();
    if (on && noise().silent()) say(ctx.state.mode === "geometry" ? "There is sound only in the Illustrated view." : "Your device asks for less motion, so the walk stays silent.", 5000);
    if (matchMedia("(pointer:fine)").matches) ctx.renderer.domElement.focus({preventScroll: true});
  });
  const horn = seat.pads.querySelector(".horn");
  horn.addEventListener("pointerdown", e => {
    e.preventDefault();
    horn.setPointerCapture(e.pointerId);
    pads.horn = true;
    if (!noise()?.isOn()) say("The sound is off. Turn it on with the button Sound.", 3500);
  });
  for (const end of ["pointerup", "pointercancel", "lostpointercapture"]) horn.addEventListener(end, () => delete pads.horn);
  horn.addEventListener("contextmenu", e => e.preventDefault());
  stick(seat.pads.querySelector("[data-stick]"), at => {
    if (at) pads.steer = at[0];
    else if ("steer" in pads) {
      delete pads.steer;
      seat.used("steer", 2);
    }
  });
  for (const b of seat.pads.querySelectorAll("[data-foot]")) {
    const foot = b.dataset.foot, off = () => pads[foot] && (delete pads[foot], seat.used("foot", 2));
    b.addEventListener("pointerdown", e => {
      e.preventDefault();
      b.setPointerCapture(e.pointerId);
      pads[foot] = true;
    });
    for (const end of ["pointerup", "pointercancel", "lostpointercapture"]) b.addEventListener(end, off);
    b.addEventListener("contextmenu", e => e.preventDefault());
  }

  // ---------- each frame ----------

  const wheels = (c, kind) => {
    const k = CARS[kind], w = k.wide / 2 - 0.5, s = Math.sin(c.h), o = Math.cos(c.h);
    return [[k.front, -w], [k.front, w], [-k.rear, -w], [-k.rear, w]].map(([a, b]) => [c.x + s * a + o * b, c.y + o * a - s * b]);
  };
  const rules = {
    ok(q) {
      q.z = road.level(q.x, q.y, q.z);
      return road.ok(q, car);
    },
    inward: q => road.inward(q),
    room: (q, way) => road.room(q, way, CARS[kind]),
    slope(q) {
      const s = Math.sin(q.h) * 5, c = Math.cos(q.h) * 5;
      return clamp((road.level(q.x + s, q.y + c, q.z) - road.level(q.x - s, q.y - c, q.z)) / 10, -0.6, 0.6);
    },
    soft: q => wheels(q, kind).filter(([x, y]) => road.soft(x, y, q.z)).length / 4,
  };
  const ahead = c => { const f = CARS[kind].long / 2 + 1.5; return [c.x + Math.sin(c.h) * f, c.y + Math.cos(c.h) * f]; };
  const put = (id, text) => $(id).textContent !== text && ($(id).textContent = text);
  function frame(dt, now) {
    seat.frame();
    if (waiting) return void begin(now);
    if (!car || left) return;
    const pad = navigator.getGamepads?.().find?.(g => g?.connected && g.axes.length >= 2) ?? null, waits = panelOpen();
    if (waits) held.clear();
    let by = carStick(held, pads, pad);
    if (pad && Math.abs(pad.axes[2]) > 0.14) (view.orbit = wrap(view.orbit - pad.axes[2] * 2 * dt)), (lookedAt = now);
    if (waits) by = {...IDLE, brake: car.v > 0.5 ? 1 : 0, hand: car.v < -0.5};
    if (W.nearby && car.v > LOADING) by = {...by, go: 0, brake: Math.max(by.brake, car.v > LOADING + 8 ? 0.5 : 0)}; // the streets ahead come first
    road.update(car, now);
    car = drive(car, kind, by, Math.min(dt, 0.25), rules);
    Object.assign(guest, {at: {x: car.x, y: car.y, heading: car.h}, shown: car.h, v: Math.abs(car.v), back: car.v < 0, stall: Math.abs(car.v) < 0.5 ? (guest.stall || 0) + dt : 0});
    if (car.held && now - toldAt > 9000 && (car.held === "load" || car.held === "edge" || !warned)) {
      toldAt = now;
      say({person: "Your car waits for people by itself.", car: "Your car keeps its distance by itself.", load: "Loading the street ahead…", edge: "That is the edge of the map."}[car.held], 3500);
      warned ||= car.held === "person" || car.held === "car";
    }
    stuckFor = by.go && !car.held && Math.abs(car.v) < 1 ? stuckFor + dt : 0;
    if (stuckFor > 2) {
      stuckFor = -6;
      say(road.low(car) ? `That bridge is too low for the ${CARS[kind].name.toLowerCase()}. Hold Brake to back up.` : road.onMall(...ahead(car)) ? "Cars stay off the Downtown Mall. Hold Brake to back up." : road.wet(...ahead(car)) ? "That is water. Hold Brake to back up." : "Something is in the way. Hold Brake to back up.", 4500);
    }
    // In a line of cars that does not move, or behind somebody who stays.
    jammed = Math.abs(car.v) > 2 ? 0 : by.go ? jammed + dt : jammed;
    if (jammed > JAM && (car.held === "car" || car.held === "person")) {
      jammed = 0;
      say("Nothing moves here. Back on street gets you out.", 6000);
    }
    sound.frame(car, kind, by, rules.soft(car));
    sound.horn(!waits && (held.has("horn") || !!pads.horn));
    if (car.hit > 3 && now - hitAt > 400) (hitAt = now), sound.crash(car.hit);
    pose(car, dt);
    follow(dt, now);
    if (now - trackAt > 250) {
      const against = Math.abs(car.v) > 4 && road.wrongWay(car.x, car.y, car.v < 0 ? car.h + Math.PI : car.h);
      wrongFor = against && car.v > 0 ? wrongFor + (now - trackAt) : 0;
      trackAt = now;
      move().over(car.x, car.y, car.h / RAD);
      put("driveFast", String(Math.round(Math.abs(car.v) * MPH)));
      if (wrongFor > 600) {
        wrongFor = -6000;
        say((against.name || "This street") + " is one-way, and you are driving against it.", 5000);
      }
    }
  }

  const lifts = [0, 0, 0, 0], bumped = [false, false, false, false], sink = {z: 0, v: 0}, bump = v => sound.bump(v); // ft that each wheel stands above the street, and how far the body bounces
  const f = new THREE.Vector3(), r = new THREE.Vector3(), u = new THREE.Vector3(), basis = new THREE.Matrix4(), turn = new THREE.Quaternion(), tip = new THREE.Quaternion(), tilt = new THREE.Euler();
  /** Sets the car on the street, all four wheels on it, its body leaning in a bend. */
  function pose(c, dt = 1) {
    const k = CARS[kind], s = Math.sin(c.h), o = Math.cos(c.h), m = models[kind], up = wheels(c, kind).map(([x, y]) => road.lift(x, y, c.z));
    // Each wheel climbs a curb, and the body on its springs follows.
    for (let n = 0; n < 4; n++) {
      const to = lifts[n] + clamp(up[n] - lifts[n], -6 * dt, 6 * dt);
      if (Math.abs(up[n] - lifts[n]) > 0.2 && Math.abs(c.v) > 1 && !bumped[n]) (bumped[n] = true), (sink.v += (up[n] > lifts[n] ? -1 : 1) * Math.min(2.2, Math.abs(c.v) / 9)), bump(Math.abs(c.v));
      else if (Math.abs(up[n] - lifts[n]) < 0.05) bumped[n] = false;
      lifts[n] = to;
    }
    for (let t = Math.min(dt, 0.1); t > 0; t -= 1 / 120) (sink.v += (-190 * sink.z - 9 * sink.v) / 120), (sink.z = clamp(sink.z + sink.v / 120, -0.3, 0.3));
    const z = (a, b) => road.level(c.x + s * a + o * b, c.y + o * a - s * b, c.z) + lifts[(a > 0 ? 0 : 2) + (b > 0 ? 1 : 0)];
    // Under each wheel. Three of them always stand on a plane. Where the street is twisted the springs give: two wheels come up a little and two go down.
    // Measured twice, because the wheels of a car that leans stand closer together on the map.
    let w = k.wide / 2 - 0.5, side = 0, front, rear, twist;
    const L = k.front + k.rear;
    for (let n = 0; n < 2; n++) {
      w = (k.wide / 2 - 0.5) / Math.hypot(1, side);
      const fl = z(k.front, -w), fr = z(k.front, w), rl = z(-k.rear, -w), rr = z(-k.rear, w);
      (front = (fl + fr) / 2), (rear = (rl + rr) / 2), (side = clamp((fr - fl + rr - rl) / (4 * w), -0.9, 0.9)), (twist = clamp((fr - fl - rr + rl) / 4, -0.7, 0.7));
    }
    f.set(s, clamp((front - rear) / L, -0.6, 0.6), -o).normalize();
    r.set(o, side, s);
    u.crossVectors(r, f).normalize();
    r.crossVectors(f, u).normalize();
    turn.setFromRotationMatrix(basis.makeBasis(r, u, f.clone().negate()));
    turn.multiply(tip.setFromEuler(tilt.set(c.dip, 0, c.lean)));
    m.pose(c.x, c.y, c.h, (front * k.rear + rear * k.front) / L + sink.z, c.gone, turn);
    for (const o of m.front) o.rotation.y = -c.steer;
    for (const {o, y, turn} of m.wheels) o.position.y = y + (turn * twist - sink.z) / FT_PER_M;
  }

  const eyeAt = new THREE.Vector3(), to = new THREE.Vector3();
  function follow(dt, now) {
    const m = models[kind], k = CARS[kind], narrow = innerHeight > innerWidth; // on a phone held upright the car would hide the street
    // A look round ends by itself once the car drives on.
    if (now - lookedAt > 1500 && Math.abs(car.v) > 6) (view.orbit = near(view.orbit, 0, 2.5, dt)), (view.up = near(view.up, 0, 2.5, dt));
    m.driver.visible = !view.seat;
    if (view.seat) {
      m.object.updateMatrixWorld(true);
      eyeAt.set(m.eye[0], m.eye[1] + (narrow ? 0.4 : 0), m.eye[2] - (narrow ? 1.1 : 0)).applyMatrix4(m.object.matrixWorld);
      to.set(Math.sin(view.orbit), -0.06 - view.up, -Math.cos(view.orbit)).transformDirection(m.object.matrixWorld);
      camera.position.copy(eyeAt);
      camera.up.set(0, 1, 0);
      camera.lookAt(eyeAt.add(to));
      ctx.get("green").clear(0);
      return;
    }
    view.yaw += wrap(car.h - view.yaw) * (1 - Math.exp(-4.5 * dt));
    const a = view.yaw - view.orbit, want = (k.long / 2 + (narrow ? 20 : 13)) * view.zoom, top = (k.tall > 7 ? 11 : 8.5) * (narrow ? 1.45 : 1), high = top + view.up * want;
    // Behind a corner or with its back to a wall the camera comes nearer, and before a truck or a bus that it would stand in.
    const tall = road.things().bodies.filter(b => Math.hypot(b.x - car.x, b.y - car.y) < want + 24).map(b => ({...b, tall: b.half > 10 ? 13 : b.half > 8.7 ? 9 : 6.5}));
    const hides = (x, y) => tall.some(b => bodyGap(b, x, y, [b.half, b.wide]) < 1.5 && Math.max(car.z + high, road.level(x, y, car.z) + 4.5) < road.level(b.x, b.y, car.z) + b.tall + 1);
    let far = want;
    for (let d = k.long / 2; d <= want; d += 1.5) {
      const x = car.x - Math.sin(a) * (d + 2), y = car.y - Math.cos(a) * (d + 2);
      if (road.walls(x, y).inside(x, y) || hides(x, y)) { far = Math.max(k.long / 2 + 1, d - 1.5); break; }
    }
    view.far = far < view.far ? far : near(view.far, far, 2, dt);
    const x = car.x - Math.sin(a) * view.far, y = car.y - Math.cos(a) * view.far;
    let z = Math.max(car.z + high, road.level(x, y, car.z) + 4.5, data.terrain.surface(x, y) < car.z + 20 ? data.terrain.surface(x, y) + 4.5 : -Infinity);
    for (const h of ctx.get("decks").at(x, y)) if (h.z > car.z + 7) z = Math.min(z, Math.max(car.z + 5, h.z - 5.5)); // under a bridge
    if (hides(x, y)) z = Math.max(z, road.level(x, y, car.z) + 14); // right behind the car: over it
    camera.position.set(x, z, -y);
    camera.up.set(0, 1, 0);
    camera.lookAt(car.x + Math.sin(a) * 9, car.z + 4.5, -car.y - Math.cos(a) * 9);
    ctx.get("green").clear(view.far + 6); // no leaf hides the car
  }

  return {start, stop: leave, flying: driving, frame, leave, eye, back, another, held, pads,
    sound,
    state: () => (car || waiting) && {...car, waiting: !!waiting, kind, view: {...view}, left: !!left},
    road: () => road,
    /** One step of a drive that nobody sees, for the checks. `alone`: with nobody else in the street. */
    step(c, by, dt, {k = kind, alone = false} = {}) {
      road.use(CARS[k]);
      road.update(c, performance.now(), alone);
      const next = drive(c, k, {...IDLE, ...by}, dt, {...rules, ok(q) { q.z = road.level(q.x, q.y, q.z); return road.ok(q, c); }, soft: q => wheels(q, k).filter(([x, y]) => road.soft(x, y, q.z)).length / 4, room: (q, way) => road.room(q, way, CARS[k])});
      road.use(CARS[kind]);
      return next;
    },
    /** Whether a car of that kind can stand there, for the checks. */
    fits(c, k = kind) {
      road.use(CARS[k]);
      const yes = road.ok(c);
      road.use(CARS[kind]);
      return yes;
    },
    /** A place to start from near a point, and the car there, for the checks. */
    lane, put(to) { Object.assign(car, {v: 0, u: 0, r: 0, steer: 0}, to); }};
}
(window.cvilleWalk.flyers ??= {}).drive = createDrive;
