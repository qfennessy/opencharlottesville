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
body.flying{--stick:132px;--padsUp:max(30px,calc(var(--foot,18px) + 10px));--up:calc(max(var(--stick),var(--bar,120px)) + var(--padsUp) + 12px)}
#flight{position:fixed;z-index:5;left:50%;transform:translateX(-50%);bottom:max(26px,calc(var(--foot,18px) + 8px));display:grid;grid-template-columns:minmax(0,1fr);gap:8px;padding:10px 12px;border-radius:14px;width:min(520px,calc(100vw - 340px))}
#flight[hidden],#flightPads[hidden]{display:none}
#flight .top{display:flex;gap:8px;align-items:center}
#flight output{display:flex;flex:1;gap:16px;font-size:15px;font-weight:600;white-space:nowrap}
#flight output b{font-size:20px;font-variant-numeric:tabular-nums}
#flight .acts{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}
#flight button{min-height:48px;padding:0 4px;border-radius:10px;font-size:17px;font-weight:700;line-height:1.1;background:#d6e6e3;color:var(--ink);white-space:normal}
#flight #flightLand{background:#f6d08a}
#flight #flightStop{background:var(--pine);color:#fff;padding:0 18px;white-space:nowrap}
#flight #flightHow{width:48px;flex:none}
#flight p{margin:0;font-size:15px;line-height:1.35;color:#3d4b64}#flight p[hidden]{display:none}
#flight .keys{text-align:center;font-size:14px}
#flightPads{display:flex;justify-content:space-between;position:fixed;z-index:5;left:max(14px,env(safe-area-inset-left));right:max(14px,env(safe-area-inset-right));bottom:var(--padsUp);pointer-events:none}
#flightPads div{position:relative;width:var(--stick);height:var(--stick);border-radius:50%;background:#fcf4e5b0;border:2px solid #fcf4e5;box-shadow:var(--shade);display:grid;place-items:center;pointer-events:auto;cursor:grab;touch-action:none;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none}
#flightPads .fast{border-color:#f0b429;box-shadow:0 0 0 4px #f0b429}
#flightPads i{width:42%;height:42%;border-radius:50%;background:var(--pine)}
#flightPads small{position:absolute;bottom:6%;font-size:12px;font-weight:600;color:var(--ink);pointer-events:none}
@media (pointer:fine){#flight :is(#flightHow,#flightHelp){display:none}}
@media (pointer:coarse){#flight .keys{display:none}}
@media (max-width:899px) and (min-height:521px){
body.flying{--stick:min(132px,34vw);--up:calc(var(--padsUp) + var(--stick) + 20px + var(--bar,120px))}
#flight{bottom:calc(var(--padsUp) + var(--stick) + 12px);width:min(520px,calc(100vw - 20px));padding:8px 10px}
}
@media (max-width:372px){#flight .more{display:none}#flight output{gap:8px;font-size:14px}#flight output b{font-size:17px}#flight button{font-size:15px}#flight #flightHow{width:44px}#flight #flightStop{padding:0 9px}}
@media (max-height:520px){
body.flying{--stick:min(120px,35vh)}
#flight{bottom:var(--padsUp);width:min(440px,calc(100vw - 2*(var(--stick) + 24px)));padding:8px 10px;gap:6px}
#flight button{font-size:15px;padding:0 2px;min-height:44px}#flight #flightStop{padding:0 12px}#flight #flightHow{width:44px}
#flight output{gap:10px;font-size:14px}#flight output b{font-size:17px}#flight .more{display:none}
#flight p{font-size:14px;line-height:1.25}
body.flying:is([data-panel],:has(:is(#info,#proposal,#survey):not([hidden]))) :is(#flight,#flightPads){display:none}
}
`;
const HTML = `<div class="top"><output><span><b id="flightHigh">0</b> ft<span class="more"> up</span></span><span><b id="flightFast">0</b> mph</span></output>
<button type="button" id="flightHow" aria-label="How to fly" aria-expanded="true" aria-controls="flightHelp">?</button><button type="button" id="flightStop" title="Walk on from the street below">Stop flying</button></div>
<p id="flightHelp">Left pad: up, down and turn. Right pad: fly. Push a pad to its edge to go fast.<span class="more"> Drag the view to look around.</span></p>
<div class="acts"><button type="button" id="flightLand" title="Come down here">Land</button><button type="button" id="flightHome" title="Back to where you took off">Home</button><button type="button" id="flightEye" title="Look through the drone's camera (V)" aria-pressed="false">Camera</button><button type="button" id="flightPicture" title="Save a picture">Picture</button></div>
<p class="keys">W S up and down · A D turn · arrow keys fly · Shift fast<br>With a mouse, drag the two round pads. At the edge they are fast.</p>`;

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
  bar.innerHTML = HTML;
  padBox.id = "flightPads";
  padBox.innerHTML = `<div data-stick="left"><i></i><small>up · turn</small></div><div data-stick="right"><i></i><small>fly</small></div>`;
  bar.hidden = padBox.hidden = true;
  document.body.append(bar, padBox);
  new ResizeObserver(() => document.body.style.setProperty("--bar", bar.offsetHeight + "px")).observe(bar); // a card stands over it on a phone

  const held = new Set(), pads = {}, used = new Set(), normal = new THREE.Vector3();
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
    bar.hidden = padBox.hidden = false;
    used.clear();
    help(true);
    eye(false);
    ctx.renderer.domElement.focus({preventScroll: true});
    say("Your drone is up. Let go and it waits in the air.", 5000);
    ctx.emit("say", "Flying a drone. W and S go up and down, A and D turn, the arrow keys fly, Shift is faster. The button Stop flying brings you back to the street. The buttons Land, Home, Camera and Picture follow.");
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
    bar.hidden = padBox.hidden = true;
    go?.();
    ctx.emit("view", "street");
    ctx.renderer.domElement.focus({preventScroll: true});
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
  /** What the pads do, in words, by touch. It stays until each pad was used once, and the button with the question mark brings it back. */
  function help(on = $("flightHelp").hidden) {
    $("flightHelp").hidden = !on;
    $("flightHow").setAttribute("aria-expanded", String(on));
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

  // With the Menu, a panel or the search open the keys are theirs, and so they are in a card. The drone waits in the air meanwhile.
  const panel = () => !!document.body.dataset.panel || !!document.querySelector("dialog[open]");
  const typing = e => panel() || e.target.closest?.("input, select, textarea, [contenteditable], .panel, .card:not(#flight)");
  addEventListener("keydown", e => {
    if (!craft || e.metaKey || e.ctrlKey || e.altKey || typing(e)) return;
    if (/^Key/.test(e.code) && $("letters")?.checked === false) return; // Settings: letter keys off. Page Up and Page Down climb and sink.
    if (e.code === "KeyV" && !e.repeat) return eye();
    const k = KEYS[e.code];
    if (!k) return;
    e.preventDefault();
    held.add(k);
  });
  addEventListener("keyup", e => held.delete(KEYS[e.code]));
  addEventListener("blur", () => held.clear());
  for (const [id, go] of [["flightStop", leave], ["flightHow", () => help()], ["flightLand", land], ["flightHome", home], ["flightEye", () => eye()], ["flightPicture", save]])
    $(id).addEventListener("click", () => {
      go();
      if (craft && matchMedia("(pointer:fine)").matches) ctx.renderer.domElement.focus({preventScroll: true});
    });
  for (const box of padBox.children) {
    const knob = box.firstElementChild, side = box.dataset.stick;
    const to = e => {
      const b = box.getBoundingClientRect(), r = b.width / 2;
      let x = (e.clientX - b.left - r) / (r * 0.72), y = (e.clientY - b.top - r) / (r * 0.72);
      const fast = Math.hypot(x, y) * 0.72 > 0.88; // the thumb is at the edge
      const n = Math.max(1, Math.hypot(x, y));
      [x, y] = [x / n, y / n];
      pads[side] = [x, y].map(v => (Math.abs(v) < 0.14 ? 0 : v)); // a straight climb does not drift into a turn
      pads[side].fast = fast;
      box.classList.toggle("fast", fast);
      knob.style.transform = `translate(${(x * r * (fast ? 0.62 : 0.5)).toFixed(1)}px,${(y * r * (fast ? 0.62 : 0.5)).toFixed(1)}px)`;
    };
    const off = () => {
      if (pads[side]) used.add(side);
      if (used.size === 2) (help(false), used.clear());
      delete pads[side];
      box.classList.remove("fast");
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
    stick.sport ||= !!(pads.left?.fast || pads.right?.fast);
    const waits = panel();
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
    else if (innerHeight > innerWidth || innerHeight < 521) target[2] -= 0.13 * Math.hypot(e[0] - target[0], e[1] - target[1]); // on a phone the card takes the lower half
    camera.position.set(e[0], e[2], -e[1]);
    camera.lookAt(target[0], target[2], -target[1]);
  }

  return {start, stop: home, leave, flying, frame, land, save, eye, air, held, pads,
    state: () => craft && {...craft, view: {...view}, home: from, down},
    /** One step of a flight that nobody sees, for the checks. */
    fly: (c, stick, dt) => flyDrone(c, {...IDLE, ...stick}, dt, air.spot),
    turn: yaw => (craft.yaw = yaw),
    /** Puts the drone somewhere in the air, for the checks. */
    put(to) { Object.assign(craft, {vx: 0, vy: 0, vz: 0, rise: null, landed: false}, to); }};
}
window.cvilleWalk.createDrone = createDrone;
