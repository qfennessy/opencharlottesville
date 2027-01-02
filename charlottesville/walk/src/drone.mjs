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
import {LOW_FT, createAir, farPicture} from "./air.mjs";

const KEYS = {KeyW: "w", KeyS: "s", KeyA: "a", KeyD: "d", PageUp: "w", PageDown: "s", KeyQ: "a", KeyE: "d",
  ArrowUp: "ArrowUp", ArrowDown: "ArrowDown", ArrowLeft: "ArrowLeft", ArrowRight: "ArrowRight", ShiftLeft: "Shift", ShiftRight: "Shift"};
const IDLE = {climb: 0, turn: 0, ahead: 0, side: 0, sport: false}, UP_FT = 13, RAD = Math.PI / 180;

const CSS = `
body.flying :is(#low,#corner,#map){display:none}
#flight{position:fixed;z-index:5;left:50%;transform:translateX(-50%);bottom:max(26px,calc(var(--foot,18px) + 8px));display:grid;justify-items:center;gap:8px;padding:10px 12px;border-radius:14px;max-width:calc(100vw - 20px)}
#flight[hidden]{display:none}
#flight output{display:flex;gap:18px;font-size:15px;font-weight:600;white-space:nowrap}
#flight output b{font-size:20px;font-variant-numeric:tabular-nums}
#flight .acts{display:flex;gap:6px;justify-content:center}
#flight button{min-height:48px;padding:0 16px;border-radius:10px;font-size:17px;font-weight:700;background:#d6e6e3;color:var(--ink);white-space:nowrap}
#flight #flightLand{background:#f6d08a;min-width:150px}
#flight .keys{margin:0;font-size:14px;color:#3d4b64}
#flightPads{display:none}
@media (pointer:coarse),(max-width:640px){
body.flying{--stick:min(132px,34vw);--padsUp:max(30px,calc(var(--foot,18px) + 10px))}
#flight .keys{display:none}
#flight{bottom:calc(var(--padsUp) + var(--stick) + 12px);padding:8px 10px}
#flight{width:calc(100vw - 20px)}#flight .acts{width:100%}#flight button{flex:1 1 auto;padding:0 6px;font-size:16px}#flight #flightLand{min-width:0;flex:2 1 auto}
body.flying #flightPads{display:flex;justify-content:space-between;position:fixed;z-index:5;left:max(14px,env(safe-area-inset-left));right:max(14px,env(safe-area-inset-right));bottom:var(--padsUp);pointer-events:none}
#flightPads div{position:relative;width:var(--stick);height:var(--stick);border-radius:50%;background:#fcf4e5b0;border:2px solid #fcf4e5;box-shadow:var(--shade);display:grid;place-items:center;pointer-events:auto;touch-action:none;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none}
#flightPads i{width:42%;height:42%;border-radius:50%;background:var(--pine)}
#flightPads small{position:absolute;bottom:6%;font-size:12px;font-weight:600;color:var(--ink);pointer-events:none}
}
@media (pointer:coarse) and (max-height:520px){#flight{bottom:var(--padsUp);width:min(420px,calc(100vw - 300px))}body.flying{--stick:120px}#flight button{font-size:15px;padding:0 4px}}
`;
const HTML = `<output><span><b id="flightHigh">0</b> ft up</span><span><b id="flightFast">0</b> mph</span><span id="flightSport" hidden>Fast</span></output>
<div class="acts"><button type="button" id="flightLand" title="Come down here">Land</button><button type="button" id="flightHome" title="Back to where you took off">Home</button><button type="button" id="flightEye" title="Look through the drone's camera (V)" aria-pressed="false">Camera</button><button type="button" id="flightPicture" title="Save a picture">Picture</button></div>
<p class="keys">W S up and down · A D turn · arrow keys fly · Shift fast</p>`;

export function createDrone(ctx) {
  const {THREE, camera, scene, data, W} = ctx, $ = id => document.getElementById(id);
  const air = createAir(ctx, roofMap), move = () => ctx.get("movement"), say = (t, ms) => ctx.get("ui").notice(t, ms);
  const style = document.createElement("style");
  style.textContent = CSS;
  document.head.append(style);
  const bar = document.createElement("div"), padBox = document.createElement("div");
  bar.id = "flight";
  bar.className = "card";
  bar.setAttribute("role", "group");
  bar.setAttribute("aria-label", "Fly the drone");
  bar.hidden = true;
  bar.innerHTML = HTML;
  padBox.id = "flightPads";
  padBox.innerHTML = `<div data-stick="left"><i></i><small>up · turn</small></div><div data-stick="right"><i></i><small>fly</small></div>`;
  document.body.append(bar, padBox);

  const held = new Set(), pads = {}, normal = new THREE.Vector3();
  let model = null, picture = null, craft = null, view = null, from = null, lens = null;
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
    picture ??= farPicture(ctx);
    scene.add(model.group);
    down = 1;
    landing = edge = false;
    lens = [camera.near, camera.far];
    camera.near = 1;
    camera.far = 9000;
    camera.updateProjectionMatrix();
    W.ride = {on: true, air: true,
      look(dx, dy) {
        lookedAt = performance.now();
        view.orbit -= dx * 0.005;
        view.elevation = Math.max(-0.6, Math.min(1.45, view.elevation + dy * 0.004));
      },
      zoom(k) { view.zoom = Math.max(0.6, Math.min(4, view.zoom / k)); }};
    ctx.get("light").blinds(true);
    ctx.emit("view", "street"); // the haze thins (light.mjs)
    document.body.classList.add("flying");
    bar.hidden = false;
    eye(false);
    ctx.renderer.domElement.focus({preventScroll: true});
    const touch = padBox.offsetWidth > 0;
    say(touch ? "Left stick: up, down and turn. Right stick: fly. Drag to look around." : "Your drone is up. Let go of the keys and it waits in the air.", 7000);
    ctx.emit("say", "Flying a drone. W and S go up and down, A and D turn, the arrow keys fly, Shift is faster. The buttons Land, Home, Camera and Picture follow.");
  }
  /** Ends the flight. `go` puts the visitor somewhere; without it they stay where a jump just put them. */
  function stop(go = null) {
    if (!craft) return;
    craft = null;
    W.ride = null;
    held.clear();
    for (const k in pads) delete pads[k];
    scene.remove(model.group);
    picture.dispose();
    picture = null;
    ctx.get("light").blinds(false);
    [camera.near, camera.far] = lens;
    camera.updateProjectionMatrix();
    camera.rotation.z = 0;
    document.body.classList.remove("flying");
    bar.hidden = true;
    go?.();
    ctx.emit("view", "street");
    ctx.renderer.domElement.focus({preventScroll: true});
  }
  const home = () => stop(() => move().goTo(from.x, from.y, from.heading));
  ctx.on("jump", () => stop());
  ctx.on("view", v => v === "roof" && stop());

  const onRoof = () => air.floor(craft.x, craft.y, craft.z) > Math.max(data.terrain.surface(craft.x, craft.y), ...ctx.get("decks").at(craft.x, craft.y).map(h => h.z)) + 1;
  function land() {
    if (!craft || craft.waiting) return;
    if (craft.landed) {
      const {x, y, yaw} = craft, roof = onRoof();
      return stop(() => (roof ? move().goStreet(x, y) : move().goTo(x, y, yaw / RAD)));
    }
    landing = !landing;
    if (landing) say("Landing. Press any flying key to stop it.", 3000);
  }
  function eye(on = !view.seat) {
    view.seat = on;
    view.orbit = view.elevation = 0;
    $("flightEye").setAttribute("aria-pressed", String(on));
    $("flightEye").textContent = on ? "See the drone" : "Camera";
  }
  /** Saves what is on the screen, with the sources under it. */
  function save() {
    const src = ctx.renderer.domElement, out = document.createElement("canvas"), pen = out.getContext("2d");
    [out.width, out.height] = [src.width, src.height];
    ctx.get("light").render(); // the browser clears the picture after each frame, so it is copied right after this one
    if ("filter" in pen && src.classList.contains("film")) pen.filter = "url(#walkFilm)";
    pen.drawImage(src, 0, 0);
    pen.filter = "none";
    const size = Math.max(13, Math.round(out.width / 90)), text = "opencharlottesville.org · © OpenStreetMap contributors · City of Charlottesville · USGS";
    pen.font = `600 ${size}px system-ui, sans-serif`;
    pen.fillStyle = "#16233ab0";
    pen.fillRect(0, out.height - size * 2, Math.min(out.width, pen.measureText(text).width + size * 1.6), size * 2);
    pen.fillStyle = "#fff";
    pen.fillText(text, size * 0.8, out.height - size * 0.65, out.width - size * 1.6);
    out.toBlob(blob => {
      if (!blob) return say("The picture could not be saved.", 4000);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "charlottesville-from-the-air.jpg";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      say("Picture saved.", 2500);
    }, "image/jpeg", 0.92);
  }

  // ---------- keys, sticks and buttons ----------

  const typing = e => e.target.closest?.("input, select, textarea, [contenteditable]");
  addEventListener("keydown", e => {
    if (!craft || e.metaKey || e.ctrlKey || e.altKey || typing(e) || document.querySelector("dialog[open]")) return;
    if (/^Key/.test(e.code) && $("letters")?.checked === false) return; // Settings: letter keys off. Page Up and Page Down climb and sink.
    if (e.code === "KeyV" && !e.repeat) return eye();
    const k = KEYS[e.code];
    if (!k) return;
    e.preventDefault();
    held.add(k);
  });
  addEventListener("keyup", e => held.delete(KEYS[e.code]));
  addEventListener("blur", () => held.clear());
  for (const [id, go] of [["flightLand", land], ["flightHome", home], ["flightEye", () => eye()], ["flightPicture", save]])
    $(id).addEventListener("click", () => {
      go();
      if (craft && matchMedia("(pointer:fine)").matches) ctx.renderer.domElement.focus({preventScroll: true});
    });
  for (const box of padBox.children) {
    const knob = box.firstElementChild, side = box.dataset.stick;
    const to = e => {
      const b = box.getBoundingClientRect(), r = b.width / 2;
      let x = (e.clientX - b.left - r) / (r * 0.72), y = (e.clientY - b.top - r) / (r * 0.72);
      const n = Math.max(1, Math.hypot(x, y));
      [x, y] = [x / n, y / n];
      pads[side] = [x, y].map(v => (Math.abs(v) < 0.14 ? 0 : v)); // a straight climb does not drift into a turn
      knob.style.transform = `translate(${(x * r * 0.55).toFixed(1)}px,${(y * r * 0.55).toFixed(1)}px)`;
    };
    const off = () => {
      delete pads[side];
      knob.style.transform = "";
    };
    box.addEventListener("pointerdown", e => {
      e.preventDefault();
      box.setPointerCapture(e.pointerId);
      to(e);
    });
    box.addEventListener("pointermove", e => pads[side] && to(e));
    for (const end of ["pointerup", "pointercancel", "lostpointercapture"]) box.addEventListener(end, off);
    box.addEventListener("contextmenu", e => e.preventDefault());
  }

  // ---------- each frame ----------

  const put = (id, text) => $(id).textContent !== text && ($(id).textContent = text);
  function frame(dt, now) {
    if (!craft) return;
    air.update(craft.x, craft.y);
    picture.frame(craft.x, craft.y);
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
    const active = !!(stick.climb || stick.turn || stick.ahead || stick.side);
    if (active) landing = false;
    if (landing) stick = {...IDLE, climb: -1};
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
    if (now - trackAt > 250) {
      trackAt = now;
      move().over(craft.x, craft.y, craft.yaw / RAD);
      const floor = air.floor(craft.x, craft.y, craft.z), low = data.terrain.surface(craft.x, craft.y);
      put("flightHigh", String(craft.landed ? Math.round(floor - low) : Math.round(craft.z - low)));
      put("flightFast", String(Math.round(mph(craft))));
      put("flightLand", craft.landed ? (onRoof() ? "To the street" : "Walk here") : landing ? "Stop landing" : "Land");
      $("flightSport").hidden = !stick.sport;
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
    camera.lookAt(target[0], target[2], -target[1]);
  }

  return {start, stop: home, flying, frame, land, save, eye, air, held, pads,
    state: () => craft && {...craft, view: {...view}, home: from, down},
    /** One step of a flight that nobody sees, for the checks. */
    fly: (c, stick, dt) => flyDrone(c, {...IDLE, ...stick}, dt, air.spot),
    turn: yaw => (craft.yaw = yaw),
    /** Puts the drone somewhere in the air, for the checks. */
    put(to) { Object.assign(craft, {vx: 0, vy: 0, vz: 0, rise: null, landed: false}, to); }};
}
window.cvilleWalk.createDrone = createDrone;
