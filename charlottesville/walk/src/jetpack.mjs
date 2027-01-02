// A jet pack: climb, hover, land on a roof and walk about on it. How it flies is Open Brookline's (viewer/jetpack.mjs, MIT). Here are the
// rules of this city, the person with the pack, and the buttons. It is a game: it is no record, and no weather moves it.
//
// - One stands only where there is something underfoot: the ground, a bridge, or a roof as it is drawn, slope and all (body in air.mjs).
// - Nobody gets into a building, and while the pack is on, every window has its blind down (viewer/rooms.js ocShut).
// - Leaves, wires and lamp posts let one through. Nobody stands on water.
// - At most 600 ft over the ground. Where the city below has not loaded yet, one waits in the air.
//
// The person is one of the people of the street (viewer/street-people.mjs), and the pack is drawn here. Both are ours.
// It is a file of its own, which flight.mjs loads when it is chosen. Interface: createJetpack(ctx) -> {start(), stop(), flying(), frame(dt, now), leave(), ...}
import * as THREE from "three";
import {droneCamera} from "../../../viewer/drone.mjs";
import {roofMap} from "../../../viewer/drone-model.mjs";
import {HIGH, LEAP, flyFrame, flyJet, jetStick, suit} from "../../../viewer/jetpack.mjs";
import {LOW_FT, createAir} from "./air.mjs";
import {createCockpit, keysElsewhere, savePicture, stick} from "./cockpit.mjs";
import {panelOpen, somethingOpen} from "./keys.mjs";

const KEYS = {KeyW: "ahead", ArrowUp: "ahead", KeyS: "back", ArrowDown: "back", KeyA: "left", KeyD: "right", ArrowLeft: "turnLeft", ArrowRight: "turnRight",
  Space: "up", PageUp: "up", KeyQ: "down", PageDown: "down", ShiftLeft: "fast", ShiftRight: "fast"};
const LOOKS = [[0, 0], [0, 0.35], [0.7, 0], [-0.7, 0], [0, 0.7], [1.4, 0], [-1.4, 0], [2.2, 0], [-2.2, 0], [Math.PI, 0]]; // round the person and up, in radians, the best first
const RAD = Math.PI / 180, EYE_FT = 5.5, MPH = 15 / 22, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), near = (v, to, rate, dt) => to + (v - to) * Math.exp(-rate * dt);

// ---------- the person and the pack ----------

const PART = {can: 0xd9dbd6, cap: 0xd9622b, frame: 0x2d3238, steel: 0x868d90, strap: 0x23272b};
/** The pack, in feet, as it sits on the chest bone: +z is ahead, +y up. `grip` is where a hand holds on. */
function pack(grip) {
  const parts = [], m = new THREE.Matrix4();
  const add = (g, colour) => parts.push([g.toNonIndexed(), new THREE.Color(colour)]);
  const rod = (a, b, r, colour) => {
    const p = new THREE.Vector3(...a), q = new THREE.Vector3(...b), d = q.clone().sub(p), g = new THREE.CylinderGeometry(r, r, d.length(), 8);
    add(g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())).translate((p.x + q.x) / 2, (p.y + q.y) / 2, (p.z + q.z) / 2), colour);
  };
  for (const s of [-1, 1]) {
    const x = s * 0.3, z = -0.68;
    add(new THREE.CylinderGeometry(0.23, 0.23, 1.15, 18).translate(x, 0.28, z), PART.can);
    add(new THREE.SphereGeometry(0.23, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2).translate(x, 0.855, z), PART.cap);
    add(new THREE.CylinderGeometry(0.235, 0.235, 0.09, 18).translate(x, -0.06, z), PART.cap);
    add(new THREE.CylinderGeometry(0.12, 0.21, 0.32, 16).translate(x, -0.45, z), PART.steel);
    rod([s * 0.34, 0.02, -0.5], [s * 0.66, -0.12, -0.05], 0.05, PART.frame); // the arm rest, and the grip at its end
    rod([s * 0.66, -0.12, -0.05], [s * grip[0], grip[1] - 0.1, grip[2] - 0.02], 0.05, PART.frame);
    rod([s * grip[0], grip[1] - 0.12, grip[2]], [s * grip[0], grip[1] + 0.2, grip[2] + 0.03], 0.055, PART.cap);
    for (const [y0, z0, y1, z1] of [[0.74, -0.42, 0.79, 0.05], [0.79, 0.05, 0.2, 0.42], [0.2, 0.42, -0.2, 0.36]]) rod([s * 0.33, y0, z0], [s * 0.33, y1, z1], 0.055, PART.strap);
  }
  add(new THREE.BoxGeometry(0.5, 0.95, 0.24).translate(0, 0.25, -0.52), PART.frame);
  add(new THREE.BoxGeometry(0.86, 0.12, 0.08).translate(0, -0.18, 0.4), PART.strap);
  const count = parts.reduce((n, [g]) => n + g.attributes.position.count, 0), at = new Float32Array(count * 3), normal = new Float32Array(count * 3), colour = new Float32Array(count * 3);
  let n = 0;
  for (const [g, c] of parts) {
    at.set(g.attributes.position.array, n * 3);
    normal.set(g.attributes.normal.array, n * 3);
    for (let k = 0; k < g.attributes.position.count; k++) c.toArray(colour, (n + k) * 3);
    n += g.attributes.position.count;
    g.dispose();
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(at, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(normal, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colour, 3));
  const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({vertexColors: true}));
  mesh.castShadow = true;
  // Two flames: a pale one inside a wider one.
  const flames = [-1, 1].flatMap(s => [[0.15, 1.5, 0xff8a2a, 0.55], [0.08, 0.9, 0xfff0c0, 0.9]].map(([r, h, c, opacity]) => {
    const f = new THREE.Mesh(new THREE.ConeGeometry(r, h, 12, 1, true).rotateX(Math.PI).translate(0, -h / 2, 0),
      new THREE.MeshBasicMaterial({color: c, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false}));
    f.position.set(s * 0.3, -0.6, -0.68);
    mesh.add(f);
    return f;
  }));
  return {mesh, flames};
}

function pilot(createNPC) {
  const npc = createNPC("walk", 7, {preset: {age: "adult", body: "f", height: 5.5, build: 1, look: {coat: true, top: 0x2f5d78, bottom: 0x2b3038, legs: "trousers", dress: false, hat: "none",
    hairStyle: "short", glasses: false, scarf: false, pack: "none", hood: false, phone: false, headwear: null, shoe: 0x2a2a2e}}}), {me, bones} = npc, bone = name => bones.find(b => b.name === name);
  npc.curious = false;
  const grip = [me.shX + 0.02, -0.1, 0.92], {mesh, flames} = pack(grip);
  bone("chest").add(mesh);
  // A plain round helmet with a stripe.
  for (const [r, half, colour] of [[1, Math.PI, 0xe8e6df], [1.03, 0.2, PART.cap]]) {
    const shell = new THREE.SphereGeometry(r, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.62);
    if (half < 1) shell.scale(half, 1, 1); // the stripe, from the front to the back
    const m = new THREE.Mesh(shell.scale(0.35 * me.hs, 0.4 * me.hs, 0.4 * me.hs).rotateX(-0.3).translate(0, 0.36 * me.hs, -0.02 * me.hs), new THREE.MeshLambertMaterial({color: colour}));
    m.castShadow = true;
    bone("head").add(m);
  }
  // The arms reach for the grips: two bones of known length, the elbow back.
  const down = me.shY - me.chestY - grip[1], far = Math.hypot(down, grip[2]), to = Math.atan2(grip[2], down);
  const inside = Math.acos(clamp((me.ua ** 2 + far ** 2 - me.reach ** 2) / (2 * me.ua * far), -1, 1)), upper = to - inside;
  const fore = Math.atan2(grip[2] - me.ua * Math.sin(upper), down - me.ua * Math.cos(upper)) - upper;
  const about = (x, z = 0) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, 0, z));
  const aloft = {armL: about(-upper, 0.02), armR: about(-upper, -0.02), foreL: about(-fore), foreR: about(-fore), spine: about(0.02), chest: about(0.02), hips: about(0.05),
    thighL: about(0.1, 0.05), thighR: about(-0.12, -0.05), shinL: about(0.42), shinR: about(0.62), footL: about(0.5), footR: about(0.5)};
  // The soft shadow right below, which tells how high one is.
  const dot = document.createElement("canvas"), pen = dot.getContext("2d");
  dot.width = dot.height = 64;
  const soft = pen.createRadialGradient(32, 32, 2, 32, 32, 31);
  soft.addColorStop(0, "#000c");
  soft.addColorStop(1, "#0000");
  pen.fillStyle = soft;
  pen.fillRect(0, 0, 64, 64);
  const shade = new THREE.Mesh(new THREE.PlaneGeometry(5, 5).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({map: new THREE.CanvasTexture(dot), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2}));
  const group = new THREE.Group();
  group.add(npc.object, shade);
  npc.object.rotation.order = "YXZ";
  let loft = 0, tilt = 0, roll = 0;
  return {group,
    pose(d, {dt, floor, normal, seat, thrust, turn}) {
      const high = d.z - floor, fast = Math.hypot(d.vx, d.vy), forward = Math.sin(d.heading) * d.vx + Math.cos(d.heading) * d.vy;
      loft = near(loft, d.landed ? 0 : clamp(high / 2.5, 0.25, 1), 7, dt);
      tilt = near(tilt, d.landed || d.falling ? 0 : clamp(forward * 0.007, -0.35, 0.5), 5, dt);
      roll = near(roll, d.landed ? 0 : clamp(turn, -1, 1) * 0.22, 5, dt);
      npc.place(d.x, d.y, d.heading, d.z).update(dt, {speed: d.landed ? fast : 0});
      npc.object.rotation.x = -tilt;
      npc.object.rotation.z = -roll;
      // The hands stay on the grips on foot, too.
      for (const b of bones) if (aloft[b.name]) b.quaternion.slerp(aloft[b.name], /^(arm|fore)/.test(b.name) ? 1 : loft);
      for (const [k, f] of flames.entries()) {
        f.visible = thrust > 0.02;
        f.scale.set(0.8 + 0.3 * thrust, thrust * (0.85 + 0.3 * Math.random()) * (k % 2 ? 0.9 : 1), 0.8 + 0.3 * thrust);
      }
      npc.object.visible = !seat;
      shade.position.set(d.x, floor + 0.12, -d.y);
      shade.quaternion.setFromUnitVectors(shade.up, normal);
      shade.material.opacity = 0.5 * clamp(1 - high / 160, 0, 1);
      shade.scale.setScalar(1 + high / 60);
    }};
}

// ---------- the flight ----------

export function createJetpack(ctx) {
  const {camera, scene, data, W} = ctx, $ = id => document.getElementById(id);
  const air = createAir(ctx, roofMap, {person: true}), move = () => ctx.get("movement"), say = (t, ms) => ctx.get("ui").notice(t, ms);
  const seat = createCockpit(ctx, {id: "jet", label: "Fly with a jet pack", turn: by => craft && (craft.heading += by),
    pads: `<div data-stick="move"><i></i><small>fly · turn</small></div><p><button type="button" data-lift="up">Up</button><button type="button" data-lift="down">Down</button></p>`,
    help: `Hold Up to fly, let go to hover. Round pad: fly and turn, at its edge fast.<span class="more"> Land on a roof and walk about.</span>`,
    keys: "Space up · Q down · W A S D fly · arrows turn · Shift fast · J stop<br>With a mouse, hold Up and drag the round pad. At its edge it is fast.",
    acts: [["Land", "Land", "Come down here"], ["Home", "Home", "Back to where you put the pack on"], ["Eye", "Look ahead", "See what you see from up there (V)"], ["Picture", "Picture", "Save a picture"]]});
  const held = new Set(), pads = {}, normal = new THREE.Vector3(0, 1, 0);
  let who = null, craft = null, view = null, from = null, waiting = false, edge = false, toldAt = 0, wetAt = 0, trackAt = 0, still = 0, shownZ = 0, look = [0, 0], flew = false;

  const flying = () => !!craft;
  const under = (x, y, z) => air.body(x, y).column(z).floor;
  /** Whether what one stands on is a roof, and not the ground or a bridge. */
  const onRoof = () => under(craft.x, craft.y, craft.z) > Math.max(data.terrain.surface(craft.x, craft.y), ...ctx.get("decks").at(craft.x, craft.y).map(h => h.z)) + 1;
  /** A place to stand: here, or the nearest with nothing in the way. */
  function spot(x, y, z) {
    for (let r = 0; r <= 60; r += 3) for (let k = 0; k < (r ? 12 : 1); k++) {
      const px = x + r * Math.sin(k * Math.PI / 6), py = y + r * Math.cos(k * Math.PI / 6);
      if (!air.covers(px, py)) continue;
      const c = air.body(px, py).column(z);
      if (!c.solid && c.over <= 0 && c.floor < z + 2) return [px, py, c.floor];
    }
    return null;
  }
  function start() {
    if (craft) return;
    const s = ctx.state;
    move().setView("street");
    from = {x: s.x, y: s.y, heading: s.heading, feet: camera.position.y - EYE_FT};
    view = {orbit: 0, elevation: -0.05, zoom: 1.6, seat: false};
    craft = suit(s.x, s.y, from.feet, s.heading * RAD);
    waiting = true;
    edge = flew = false;
    who ??= pilot(W.createNPC);
    who.group.userData = {illustration: "the jet pack", kind: "jetpack"};
    who.group.traverse(o => {
      o.userData.illustration = "the jet pack";
      o.raycast = () => {};
    });
    seat.enter({
      look(dx, dy) { // as on a phone: a drag turns the person too
        craft.heading -= dx * 0.005;
        view.elevation = clamp(view.elevation + dy * 0.004, -0.6, 1.3);
      },
      zoom(k) { view.zoom = clamp(view.zoom / k, 0.9, 5); }});
    eye(false);
    say("Your pack is on. Hold Up or Space to fly.", 6000);
    ctx.emit("say", "You wear a jet pack. Hold Space to go up and Q to go down. W, A, S and D fly, the left and right arrows turn, Shift is faster. J or the button Stop flying brings you back to the street. The buttons Land, Home, Look ahead and Picture follow.");
  }
  function stop(go = null) {
    if (!craft) return;
    craft = null;
    held.clear();
    for (const k in pads) delete pads[k];
    scene.remove(who.group);
    seat.leave(go);
  }
  const home = () => stop(() => move().goTo(from.x, from.y, from.heading));
  ctx.on("jump", () => stop());
  ctx.on("view", v => v === "roof" && stop());

  /** The way out: on foot from right here on the ground, or from the street below. */
  function leave() {
    if (!craft) return;
    if (waiting) return home();
    const {x, y, heading, landed} = craft, here = landed && !onRoof() && !air.wet(x, y);
    stop(() => (here ? move().goTo(x, y, heading / RAD) : move().goStreet(x, y)));
    say("You are back on the street.", 3000);
  }
  /** Down onto whatever is below, and up again from there. */
  function land() {
    if (!craft || waiting) return;
    if (craft.landed) Object.assign(craft, {landed: false, falling: false, vz: LEAP});
    else craft.dropping = !craft.dropping;
  }
  function eye(on = !view.seat) {
    view.seat = on;
    view.elevation = on ? 0 : -0.05;
    camera.near = on ? 0.4 : 1; // one may stand close to a wall
    camera.updateProjectionMatrix();
    $("jetEye").setAttribute("aria-pressed", String(on));
    $("jetEye").textContent = on ? "See yourself" : "Look ahead";
  }

  // ---------- keys, the stick and the buttons ----------

  const busy = e => keysElsewhere(e) || (e.code === "Space" && e.target.closest?.("button, a, summary"));
  addEventListener("keydown", e => {
    if (!craft || e.metaKey || e.ctrlKey || e.altKey || busy(e)) return;
    if (/^Key/.test(e.code) && $("letters")?.checked === false) return; // Settings: letter keys off. Space, Page Down and the arrow keys are left.
    if (e.code === "KeyV" && !e.repeat) return somethingOpen() ? undefined : eye();
    const k = KEYS[e.code];
    if (!k) return;
    e.preventDefault();
    held.add(k);
  });
  addEventListener("keyup", e => held.delete(KEYS[e.code]));
  addEventListener("blur", () => held.clear());
  for (const [id, go] of [["jetStop", leave], ["jetLand", land], ["jetHome", home], ["jetEye", () => eye()], ["jetPicture", () => savePicture(ctx)]])
    $(id).addEventListener("click", () => {
      go();
      if (craft && matchMedia("(pointer:fine)").matches) ctx.renderer.domElement.focus({preventScroll: true});
    });
  stick(seat.pads.querySelector("[data-stick]"), at => {
    if (at) pads.stick = at;
    else if (pads.stick) {
      delete pads.stick;
      seat.used("stick", 2);
    }
  });
  for (const b of seat.pads.querySelectorAll("[data-lift]")) {
    const way = b.dataset.lift, off = () => pads[way] && (delete pads[way], seat.used("lift", 2));
    b.addEventListener("pointerdown", e => {
      e.preventDefault();
      b.setPointerCapture(e.pointerId);
      pads[way] = true;
    });
    for (const end of ["pointerup", "pointercancel", "lostpointercapture"]) b.addEventListener(end, off);
    b.addEventListener("contextmenu", e => e.preventDefault());
  }

  // ---------- each frame ----------

  const put = (id, text) => $(id).textContent !== text && ($(id).textContent = text);
  function frame(dt, now) {
    if (!craft) return;
    air.update(craft.x, craft.y);
    seat.frame(craft.x, craft.y);
    if (waiting) {
      if (!air.covers(from.x, from.y)) return; // the roofs are measured first, in a frame or two; the view stays the walker's
      const at = spot(from.x, from.y, from.feet);
      if (!at) {
        say("There is no room for a jet pack here. Try an open street.", 5000);
        return stop();
      }
      craft = suit(...at, craft.heading);
      shownZ = at[2];
      waiting = false;
      scene.add(who.group);
    }
    const pad = navigator.getGamepads?.().find?.(g => g?.connected && g.axes.length >= 4) ?? null, by = jetStick(held, pads, pad);
    if (pad && Math.abs(pad.axes[3]) > 0.14) view.elevation = clamp(view.elevation + pad.axes[3] * 1.4 * dt, -0.6, 1.3);
    if (W.nearby) by.fast = false; // the city below comes first
    const waits = panelOpen();
    if (waits) held.clear();
    const before = craft;
    if (waits) craft = {...before, vx: 0, vy: 0, vz: 0}; // the keys are the panel's
    else if (air.covers(before.x, before.y)) {
      craft = flyFrame(craft, by, dt, air.body);
      still = 0;
    } else {
      craft = {...before, vx: 0, vy: 0, vz: 0};
      if ((still += dt) > 1.5 && now - toldAt > 6000) {
        toldAt = now;
        say("Loading that part of the city…", 3000);
      }
    }
    if (!air.inside(craft.x, craft.y)) {
      Object.assign(craft, {x: before.x, y: before.y, vx: 0, vy: 0});
      if (!edge) say("That is the edge of the map.", 4000);
      edge = true;
    } else if (Math.hypot(craft.vx, craft.vy) > 1) edge = false;
    if (craft.capped && !before.capped) say(HIGH + " ft is as high as the pack goes.", 4000);
    if (craft.falling && !before.falling) say("You fall! Hold Up or Space.", 2500);
    if (craft.wet && now - wetAt > 5000) {
      wetAt = now;
      say(craft.landed ? "That is water. Fly over it." : "That is water. Land beside it.", 4000);
    }
    if (craft.landed && !before.landed) {
      const roof = onRoof();
      if (!flew && roof) say("You stand on a roof. Walk about, or step off the edge.", 4000);
      flew ||= roof;
    }
    pose(dt, by);
    seat.seen(dt);
    if (now - trackAt > 250) {
      trackAt = now;
      move().over(craft.x, craft.y, craft.heading / RAD);
      put("jetHigh", String(Math.max(0, Math.round(craft.z - data.terrain.surface(craft.x, craft.y)))));
      put("jetFast", String(Math.round(Math.hypot(craft.vx, craft.vy, craft.landed ? 0 : craft.vz) * MPH)));
      put("jetLand", craft.landed ? "Take off" : craft.dropping ? "Stop landing" : "Land");
    }
  }
  function pose(dt, by) {
    const floor = under(craft.x, craft.y, craft.z), {x, y} = craft;
    shownZ = craft.landed ? near(shownZ, craft.z, 18, dt) : craft.z; // a walk up a roof is no flight of stairs
    if (Math.abs(shownZ - craft.z) > 1.5) shownZ = craft.z;
    const slope = [under(x - 1.5, y, craft.z) - under(x + 1.5, y, craft.z), under(x, y + 1.5, craft.z) - under(x, y - 1.5, craft.z)].map(v => (Math.abs(v) < 4 ? v / 3 : 0));
    normal.set(slope[0], 1, slope[1]).normalize();
    const shown = {...craft, z: shownZ};
    const thrust = craft.landed || craft.falling || craft.dropping ? 0 : clamp(0.5 + by.lift * 0.4 + Math.hypot(craft.vx, craft.vy) * 0.003, 0.15, 1.1);
    who.pose(shown, {dt, floor: craft.landed ? shownZ : floor, normal, seat: view.seat, thrust, turn: by.turn + by.side * 0.7});
    const head = {x, y, z: shownZ + EYE_FT, yaw: craft.heading};
    if (view.seat) {
      who.group.visible = true;
      const tilt = clamp(-view.elevation, -1.3, 0.6), s = Math.sin(craft.heading), c = Math.cos(craft.heading), h = Math.cos(tilt);
      camera.position.set(x, head.z, -y);
      ctx.get("green").clear(5);
      camera.lookAt(x + s * h, head.z + Math.sin(tilt), -y - c * h);
      return;
    }
    const behind = ([orbit, more]) => droneCamera(head, {yaw: craft.heading, orbit, elevation: Math.min(1.3, view.elevation + more), zoom: view.zoom * Math.max(1, 0.76 * seat.crowd())}, (a, b, z) => {
      if (Math.hypot(a - x, b - y) < 4.5) return air.roofs(a, b) > z - 0.5; // the steeple that one leans on is beside the camera, too
      const c = air.body(a, b).column(z - 3);
      return c.solid || c.over > 0 || c.floor > z - 1 || c.ceiling < z - 3;
    }), far = ({eye: e}) => Math.hypot(e[0] - x, e[1] - y, e[2] - head.z);
    // With a wall or a steeple right behind, the camera looks from over it or from the side.
    const from = LOOKS.find(l => far(behind(l)) > 9) ?? LOOKS[0];
    look = look.map((v, k) => near(v, from[k], 4, dt));
    const back = behind(look), {eye: e, target} = back;
    who.group.visible = far(back) > 4;
    e[2] += Math.max(0, air.floor(e[0], e[1], head.z) + LOW_FT - e[2]); // the camera stays as high as a person's eyes
    camera.position.set(e[0], e[2], -e[1]);
    ctx.get("green").clear(Math.hypot(e[0] - x, e[1] - y, e[2] - head.z) + 4); // no leaf hides the person
    camera.lookAt(target[0], target[2], -target[1]);
  }

  return {start, stop: home, flying, frame, leave, land, eye, air, held, pads, onRoof: () => craft && onRoof(),
    state: () => craft && {...craft, waiting, view: {...view}, home: from},
    /** One step of a flight that nobody sees, for the checks. */
    fly: (c, by, dt) => flyJet(c, {ahead: 0, side: 0, turn: 0, lift: 0, fast: false, drop: false, ...by}, dt, air.body),
    /** Puts the person somewhere in the air, for the checks. */
    put(to) { Object.assign(craft, {vx: 0, vy: 0, vz: 0, landed: false, falling: false, dropping: false}, to); }};
}
(window.cvilleWalk.flyers ??= {}).jetpack = createJetpack;
