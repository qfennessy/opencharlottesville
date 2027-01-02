// A small camera drone over the city. How it flies, its shape and its camera are Open Cambridge's (viewer/drone*.mjs, MIT). Here are the
// rules of this city, the buttons and the two sticks. The drone is a game: it is no record, and no weather moves it.
//
// - It stays as high over the ground, a bridge or a roof as the eyes of a person who stands there, and a step away from every wall
//   (air.mjs). Only when it lands does it come lower. While it flies, every window has its blind down (viewer/rooms.js ocShut).
// - It bounces off a wall and is never broken. It passes through leaves and wires, which are drawn.
// - At most 400 ft over the ground, the usual limit for small drones in the United States.
// - Where the city below has not loaded yet, it waits.
//
// It is a file of its own, which flight.mjs loads when it is chosen. Interface: createDrone(ctx) -> {start(), stop(), flying(), frame(dt, now), ...}
import {CEILING, GEAR, droneCamera, flyDrone, launch, mph, sticks} from "../../../viewer/drone.mjs";
import {droneModel, roofMap} from "../../../viewer/drone-model.mjs";
import {LOW_FT, createAir} from "./air.mjs";
import {createCockpit, keysElsewhere, savePicture, stick} from "./cockpit.mjs";
import {panelOpen, somethingOpen} from "./keys.mjs";

const KEYS = {KeyW: "w", KeyS: "s", KeyA: "a", KeyD: "d", PageUp: "w", PageDown: "s", KeyQ: "a", KeyE: "d",
  ArrowUp: "ArrowUp", ArrowDown: "ArrowDown", ArrowLeft: "ArrowLeft", ArrowRight: "ArrowRight", ShiftLeft: "Shift", ShiftRight: "Shift"};
const IDLE = {climb: 0, turn: 0, ahead: 0, side: 0, sport: false}, UP_FT = 13, RAD = Math.PI / 180;

export function createDrone(ctx) {
  const {THREE, camera, scene, data, W} = ctx, $ = id => document.getElementById(id);
  const air = createAir(ctx, roofMap), move = () => ctx.get("movement"), say = (t, ms) => ctx.get("ui").notice(t, ms);
  const seat = createCockpit(ctx, {id: "flight", label: "Fly the drone", turn: by => craft && (craft.yaw += by), pads: `<div data-stick="left"><i></i><small>up · turn</small></div><div data-stick="right"><i></i><small>fly</small></div>`,
    help: `Left pad: up, down and turn. Right pad: fly. Push a pad to its edge to go fast.<span class="more"> Drag the view to look around.</span>`,
    keys: "W S up and down · A D turn · arrow keys fly · Shift fast<br>With a mouse, drag the two round pads. At the edge they are fast.",
    acts: [["Land", "Land", "Come down here"], ["Home", "Home", "Back to where you took off"], ["Eye", "Camera", "Look through the drone's camera (V)"], ["Picture", "Picture", "Save a picture"]]});

  const held = new Set(), pads = {}, normal = new THREE.Vector3();
  let model = null, craft = null, view = null, from = null;
  let down = 0, landing = false, edge = false, toldAt = 0, lookedAt = 0, trackAt = 0, still = 0;

  const flying = () => !!craft;
  /** A place to take off: here, or the nearest with nothing but sky over it. */
  function pad(x, y) {
    for (let r = 0; r <= 60; r += 6) for (let k = 0; k < (r ? 12 : 1); k++) {
      const px = x + r * Math.sin(k * Math.PI / 6), py = y + r * Math.cos(k * Math.PI / 6);
      if (air.covers(px, py) && !air.spot(px, py).column(air.floor(px, py, camera.position.y) + 1).solid) return [px, py];
    }
    return null;
  }
  function start() {
    if (craft) return;
    const s = ctx.state;
    move().setView("street");
    from = {x: s.x, y: s.y, heading: s.heading, eye: camera.position.y};
    view = {yaw: s.heading * RAD, orbit: 0, elevation: 0, zoom: 1.35, seat: false};
    craft = {...launch(s.x, s.y, from.eye - 5, view.yaw), soft: true, waiting: true};
    model ??= droneModel();
    model.group.userData = {illustration: "the drone", kind: "drone"};
    scene.add(model.group);
    down = 1;
    landing = edge = false;
    seat.enter({
      look(dx, dy) {
        lookedAt = performance.now();
        view.orbit -= dx * 0.005;
        view.elevation = Math.max(-0.6, Math.min(1.45, view.elevation + dy * 0.004));
      },
      zoom(k) { view.zoom = Math.max(0.6, Math.min(4, view.zoom / k)); }});
    eye(false);
    say("Your drone is up. Let go and it waits in the air.", 5000);
    ctx.emit("say", "Flying a drone. W and S go up and down, A and D turn, the arrow keys fly, Shift is faster. The button Stop flying brings you back to the street. The buttons Land, Home, Camera and Picture follow.");
  }
  /** Ends the flight. `go` puts the visitor somewhere; without it they stay where a jump just put them. */
  function stop(go = null) {
    if (!craft) return;
    craft = null;
    held.clear();
    for (const k in pads) delete pads[k];
    scene.remove(model.group);
    seat.leave(go);
  }
  const home = () => stop(() => move().goTo(from.x, from.y, from.heading));
  ctx.on("jump", () => stop());
  ctx.on("view", v => v === "roof" && stop());

  const onRoof = () => air.floor(craft.x, craft.y, craft.z) > Math.max(data.terrain.surface(craft.x, craft.y), ...ctx.get("decks").at(craft.x, craft.y).map(h => h.z)) + 1;
  /** The way out: the visitor walks on from the street below, or from right here where the drone has landed on the ground. */
  function leave() {
    if (!craft) return;
    const {x, y, yaw, landed, waiting} = craft, here = !waiting && landed && !onRoof();
    if (waiting) return home();
    stop(() => (here ? move().goTo(x, y, yaw / RAD) : move().goStreet(x, y)));
    say("You are back on the street.", 3000);
  }
  function takeOff() {
    const {x, y, z} = craft;
    Object.assign(craft, {landed: false, rise: Math.min(air.floor(x, y, z) + UP_FT, air.spot(x, y).column(z + 1).ceiling - 1)});
  }
  function land() {
    if (!craft || craft.waiting) return;
    if (craft.landed) return takeOff();
    landing = !landing;
    if (landing) say("Landing. Fly on to stop it.", 3000);
  }
  function eye(on = !view.seat) {
    view.seat = on;
    view.orbit = view.elevation = 0;
    $("flightEye").setAttribute("aria-pressed", String(on));
    $("flightEye").textContent = on ? "See the drone" : "Camera";
  }
  // ---------- keys, sticks and buttons ----------

  addEventListener("keydown", e => {
    if (!craft || e.metaKey || e.ctrlKey || e.altKey || keysElsewhere(e)) return;
    if (/^Key/.test(e.code) && $("letters")?.checked === false) return; // Settings: letter keys off. Page Up and Page Down climb and sink.
    if (e.code === "KeyV" && !e.repeat) return somethingOpen() ? undefined : eye();
    const k = KEYS[e.code];
    if (!k) return;
    e.preventDefault();
    held.add(k);
  });
  addEventListener("keyup", e => held.delete(KEYS[e.code]));
  addEventListener("blur", () => held.clear());
  for (const [id, go] of [["flightStop", leave], ["flightLand", land], ["flightHome", home], ["flightEye", () => eye()], ["flightPicture", () => savePicture(ctx)]])
    $(id).addEventListener("click", () => {
      go();
      if (craft && matchMedia("(pointer:fine)").matches) ctx.renderer.domElement.focus({preventScroll: true});
    });
  for (const box of seat.pads.querySelectorAll("[data-stick]")) {
    const side = box.dataset.stick;
    stick(box, at => {
      if (at) pads[side] = at;
      else if (pads[side]) {
        delete pads[side];
        seat.used(side, 2);
      }
    });
  }

  // ---------- each frame ----------

  const put = (id, text) => $(id).textContent !== text && ($(id).textContent = text);
  function frame(dt, now) {
    if (!craft) return;
    air.update(craft.x, craft.y);
    seat.frame(craft.x, craft.y);
    if (craft.waiting) {
      if (!air.covers(from.x, from.y)) return; // the roofs are measured first, in a frame or two; the view stays the walker's
      const at = pad(from.x, from.y);
      if (!at) {
        say("There is no room to take off here. Try an open street.", 5000);
        return stop();
      }
      const floor = air.floor(...at, from.eye), {ceiling} = air.spot(...at).column(from.eye);
      craft = {...launch(...at, floor, view.yaw), soft: true};
      craft.rise = Math.min(floor + UP_FT, ceiling - 1);
    }
    const pad4 = navigator.getGamepads?.().find?.(g => g?.connected && g.axes.length >= 4) ?? null;
    let stick = sticks(held, pads, pad4);
    stick.sport ||= !!(pads.left?.fast || pads.right?.fast);
    const waits = panelOpen();
    if (waits) {
      held.clear();
      stick = {...IDLE};
    }
    const active = !!(stick.climb || stick.turn || stick.ahead || stick.side);
    if (active) landing = false;
    if (landing && !waits) stick = {...IDLE, climb: -1};
    if (W.nearby) stick.sport = false; // the city below comes first
    const before = craft;
    if (air.covers(before.x, before.y)) {
      // Small steps in time as well: a slow frame must not turn into a long one in the air.
      const n = Math.max(1, Math.ceil(dt / 0.034));
      for (let k = 0; k < n; k++) craft = flyDrone(craft, stick, dt / n, air.spot);
      still = 0;
    } else {
      craft = {...before, vx: 0, vy: 0, vz: 0, spin: before.spin + 60 * dt};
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
    if (craft.landed && !before.landed) {
      landing = false;
      if (air.wet(craft.x, craft.y) && air.floor(craft.x, craft.y, craft.z) < data.terrain.surface(craft.x, craft.y) + 1) {
        craft.landed = false;
        say("That is water. Land beside it.", 4000);
      }
    }
    if (craft.capped && !before.capped) say(CEILING + " ft is as high as a small drone may fly.", 4000);
    if (view.orbit && now - lookedAt > 300 && (stick.turn || stick.ahead || stick.side)) {
      view.orbit = Math.atan2(Math.sin(view.orbit), Math.cos(view.orbit)) * Math.exp(-2.6 * dt);
      if (Math.abs(view.orbit) < 0.002) view.orbit = 0;
    }
    view.yaw = craft.yaw;
    down += Math.max(-2.5 * dt, Math.min(1.2 * dt, (craft.landed ? 1 : 0) - down));
    pose();
    seat.seen(dt);
    if (now - trackAt > 250) {
      trackAt = now;
      move().over(craft.x, craft.y, craft.yaw / RAD);
      const floor = air.floor(craft.x, craft.y, craft.z), low = data.terrain.surface(craft.x, craft.y);
      put("flightHigh", String(craft.landed ? Math.round(floor - low) : Math.round(craft.z - low)));
      put("flightFast", String(Math.round(mph(craft))));
      put("flightLand", craft.landed ? "Take off" : landing ? "Stop landing" : "Land");
    }
  }
  function pose() {
    const floor = air.floor(craft.x, craft.y, craft.z), shown = {...craft, z: craft.z - down * down * (3 - 2 * down) * (LOW_FT - GEAR)};
    normal.set(0, 1, 0);
    if (Math.abs(floor - data.terrain.surface(craft.x, craft.y)) < 0.1) {
      const g = data.terrain.surface, {x, y} = craft;
      normal.set((g(x - 2, y) - g(x + 2, y)) / 4, 1, (g(x, y + 2) - g(x, y - 2)) / 4).normalize();
    }
    model.pose(shown, {floor, normal, seat: view.seat, night: ctx.get("light").dark()});
    const {eye: e, target} = droneCamera(shown, view, (x, y, z) => {
      const c = air.spot(x, y).column(z);
      return c.solid || z > c.ceiling - 0.8;
    });
    const lift = Math.max(0, air.floor(e[0], e[1], craft.z) + LOW_FT - e[2]); // the camera, too, stays as high as a person's eyes
    e[2] += lift;
    if (view.seat) target[2] += lift;
    camera.position.set(e[0], e[2], -e[1]);
    ctx.get("green").clear(view.seat ? 4 : Math.hypot(e[0] - craft.x, e[1] - craft.y, e[2] - craft.z) + 4); // no leaf hides the drone
    camera.lookAt(target[0], target[2], -target[1]);
  }

  return {start, stop: home, leave, flying, frame, land, eye, air, held, pads,
    state: () => craft && {...craft, view: {...view}, home: from, down},
    /** One step of a flight that nobody sees, for the checks. */
    fly: (c, stick, dt) => flyDrone(c, {...IDLE, ...stick}, dt, air.spot),
    turn: yaw => (craft.yaw = yaw),
    /** Puts the drone somewhere in the air, for the checks. */
    put(to) { Object.assign(craft, {vx: 0, vy: 0, vz: 0, rise: null, landed: false}, to); }};
}
(window.cvilleWalk.flyers ??= {}).drone = createDrone;
