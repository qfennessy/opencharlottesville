// The Medford Walk shell. Bundled into medford/walk/app.js by medford/walk/bundle.mjs.
//
// The shell owns the renderer, scene, camera, view state and the frame loop, and wires the modules.
// It knows nothing about what a module draws. Each module is created with the shared context `ctx`
// and may return any of these hooks (README.md, "Modules"):
//   tile(t)   -> Object3D | null   what it draws for one 1,000 ft tile; the shell adds it and disposes it
//   frame(dt, now)                 work each frame (a block builder, the sky, the minimap)
//   mode()                         the drawing mode changed; tiles are rebuilt by the shell
//   streets()                      the layer set changed (City switch); data.streets is new
// The walk opens with the records round the first spot. Once the street is on screen the rest loads, and "whole" tells the modules.
import * as THREE from "three";
import {frameStats, onGround, readAt, readState, readTarget, tileKey, writeState} from "./geo.mjs";
import {STYLES} from "./style.mjs";
import {illustrationsIn} from "./meshes.mjs";
import {createData} from "./data.mjs";
import {createGround} from "./ground.mjs";
import {createBuildings} from "./buildings.mjs";
import {createLight} from "./light.mjs";
// --- light builder: pacing for sliced building (pace.mjs) ---
import {createPace} from "./pace.mjs";
import {createDistance} from "./distance.mjs";
// --- end light builder ---
import {createGreen} from "./green.mjs";
import {createMovement} from "./movement.mjs";
import {createLife} from "./life.mjs";
import {createUI} from "./ui.mjs";
import {createAccess} from "../../../screen/access.mjs";
import {WORDS} from "./menu.mjs";
import {createSound} from "./sound.mjs";
import {createDecks} from "./decks.mjs";
import {createDrains} from "./drains.mjs";
import {createBusStops} from "./busstops.mjs";
import {createTrail} from "./trail.mjs";
import {createTravel} from "./travel.mjs";
import {createReport} from "./report.mjs";
import {createSurvey} from "./survey.mjs";
import {createOldMap} from "./oldmap.mjs";
import {createMapLayers} from "./maplayers.mjs";
import {createTime} from "./time.mjs";
import {createProposal} from "./proposal.mjs";
import {createThen} from "./then.mjs";
import {createFlight} from "./flight.mjs";

const $ = s => document.querySelector(s);
const phone = () => Math.min(innerWidth, innerHeight) < 640 || matchMedia("(pointer: coarse)").matches;

const W = {state: null, workTimes: [], buildTimes: [], frameTimes: [], tiles: new Map(), ready: false, loading: -1, opening: true};
window.cvilleWalk = W;

const renderer = new THREE.WebGLRenderer({canvas: $("#scene"), antialias: !phone(), powerPreference: "high-performance"});
renderer.setPixelRatio(Math.min(devicePixelRatio, phone() ? 1.5 : 2));
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(70, 1, 0.5, 4200);
camera.rotation.order = "YXZ";
const world = new THREE.Group();
world.name = "world";
scene.add(world);

// ---------- the shared context ----------

const listeners = new Map();
const modules = {};
let saveTimer = 0;
const ctx = {
  THREE, renderer, scene, camera, world, W, phone,
  state: null,
  style: () => STYLES[ctx.state.mode],
  ready: () => W.ready,
  on(event, fn) {
    if (!listeners.has(event)) listeners.set(event, []);
    listeners.get(event).push(fn);
  },
  emit(event, payload) {
    for (const fn of listeners.get(event) || []) fn(payload);
  },
  get: name => modules[name],
  link: () => writeState(ctx.state), // the address of this view, for a copied link
  save() {
    // [gauntlet feel] At most every 150 ms, and still while walking (a timer reset every frame never fired),
    // so a copied link puts you where you are.
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
      saveTimer = 0;
      ctx.address = writeState(ctx.state); // the page address stays as it is: only a plain #name passes through the frame it runs in
    }, 150);
  },
  setMode, setCity,
};
const data = (ctx.data = createData(ctx));

// ---------- tiles ----------

function dispose(o) {
  o.traverse(x => {
    if (x.userData.dispose) x.userData.dispose();
    if (x.geometry) x.geometry.dispose();
    const mats = Array.isArray(x.material) ? x.material : x.material ? [x.material] : [];
    for (const m of mats) {
      if (m.userData.shared) continue;
      if (m.map) m.map.dispose();
      m.dispose();
    }
  });
}

function dropTile(key) {
  const t = W.tiles.get(key);
  if (!t) return;
  world.remove(t.group);
  dispose(t.group);
  W.tiles.delete(key);
  ctx.emit("untile", key);
}

function clearTiles() {
  for (const key of [...W.tiles.keys()]) dropTile(key);
}

// The records of a tile, with the City's walkways and streets, which come in the tile's own file.
function itemsIn(key, tileData) {
  const items = [...data.items.get(key) || []];
  if (ctx.state.city) for (const [list, layer] of [[tileData.w, "city:walkways"], [tileData.r, "city:roads"]]) for (const f of list || []) items.push({layer, f});
  return items;
}

async function buildTile(want) {
  const mode = ctx.state.mode;
  const tileData = await data.walkTile(want.key);
  if (ctx.state.mode !== mode || !W.ready) return;
  const t0 = performance.now();
  const t = {...want, data: tileData, items: itemsIn(want.key, tileData)};
  const old = W.tiles.get(want.key);
  const group = old ? old.group : new THREE.Group();
  group.name = "tile " + want.key;
  const parts = old ? old.parts : {}, late = old?.late || [];
  // A detail change rebuilds only the ground; everything else is built once per tile.
  for (const [name, m] of Object.entries(modules)) {
    if (!m.tile || (old && name !== "ground")) continue;
    if (parts[name]) {
      group.remove(parts[name]);
      dispose(parts[name]);
    }
    if (m.waiting?.()) late.push(name);
    parts[name] = m.tile(t) || null;
    if (parts[name]) group.add(parts[name]);
  }
  if (!old) world.add(group);
  W.tiles.set(want.key, {group, parts, level: want.level, data: tileData, late});
  W.buildTimes.push({key: want.key, level: want.level, ms: +(performance.now() - t0).toFixed(1)});
  ctx.emit("tile", want.key);
}

// A module that was not ready when a tile was built (waiting) adds its part afterwards, a tile a frame. Where
// each frame takes long (pace.mjs), as many as fit in an eighth of it, or the last tile waits for a minute.
const behind = t => t.late.some(name => !modules[name].waiting());
function catchUp() {
  const until = performance.now() + (modules.pace?.slow() ? modules.pace.budget() : 0);
  for (const [key, t] of W.tiles) if (behind(t)) {
    const [i, j] = key.split("_").map(Number), name = t.late.find(name => !modules[name].waiting());
    t.late = t.late.filter(n => n !== name);
    if ((t.parts[name] = modules[name].tile({i, j, key, level: t.level, data: t.data, items: itemsIn(key, t.data)}) || null)) t.group.add(t.parts[name]);
    if (performance.now() >= until) return;
  }
}

let building = false;
async function pump() {
  if (building || !W.ready) return;
  const x = camera.position.x, y = -camera.position.z;
  const {wanted, drop} = data.plan(x, y, ctx.state.mode, W.tiles.keys());
  for (const key of drop) dropTile(key);
  // Ask for the next few squares at once, so their fetches overlap the builds. Build the nearest whose file has come: one that is stuck on
  // the way must not hold up the others.
  for (const w of wanted.filter(w => !W.tiles.has(w.key)).slice(0, 8)) data.walkTile(w.key);
  const next = wanted.find(w => data.covers(w.i, w.j) && data.here(w.key) && (!W.tiles.has(w.key) || W.tiles.get(w.key).level !== w.level && (w.level > W.tiles.get(w.key).level || w.d > 500)));
  W.loading = wanted.filter(w => !W.tiles.has(w.key)).length;
  W.nearby = wanted.filter(w => w.d <= data.block() && !W.tiles.has(w.key)).length;
  if (!next) return catchUp();
  building = true;
  try {
    await buildTile(next);
  } catch (e) {
    console.warn("A square of the map did not load", e); // asked for again (data.walkTile)
  } finally {
    building = false;
  }
}

// ---------- mode and City set ----------

function setMode(mode) {
  if (ctx.state.mode === mode) return;
  ctx.state.mode = mode;
  clearTiles();
  for (const m of Object.values(modules)) m.mode && m.mode();
  ctx.save();
}

async function setCity(on) {
  await data.wholeReady;
  ctx.state.city = on && !!data.manifest.city;
  clearTiles();
  W.ready = false;
  W.loading = -1;
  await data.loadLayers(ctx.state.city);
  ctx.emit("layers");
  for (const m of Object.values(modules)) m.streets && m.streets();
  W.ready = true;
  modules.ui.credits();
  modules.ui.legend();
  ctx.save();
}

// ---------- frame loop ----------

let last = performance.now(), compiling = false; // [gauntlet feel r3] compiling: see frame()
// [integration r3] renderer.compileAsync, but a material disposed while it waits (a tile dropped under
// the cover) counts as done: three's own check throws on it from a timer and never resolves, which left
// `compiling` set and raised a page error.
function compileSafe() {
  const mats = renderer.compile(scene, camera);
  return new Promise(resolve => {
    const check = () => {
      for (const m of mats) {
        const program = renderer.properties.get(m).currentProgram;
        if (!program || program.isReady()) mats.delete(m);
      }
      if (mats.size) setTimeout(check, 10);
      else resolve();
    };
    check();
  });
}
// three.js throws a compiled program away with the last thing that used it, so a jump to another place threw away most of them, and the next
// place compiled the same ones again, with a jerk. So each stays: one more user is counted for it than there is. There are about a hundred kinds.
const keptPrograms = new WeakSet();
function keepPrograms() {
  for (const p of renderer.info.programs || []) if (!keptPrograms.has(p)) keptPrograms.add(p), p.usedTimes++;
}
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  if (W.ready) W.frameTimes.push(now - last);
  if (W.frameTimes.length > 2000) W.frameTimes.splice(0, 1000);
  last = now;
  // The walk behind the open city map (citymap.mjs) holds still, so the map gets the whole machine.
  if (modules.ui.cityMap()?.isOpen()) {
    if (W.ready && W.opening) loadRest(); // a link with a list of homes opens the map before the street: it needs the streets of the whole city
    return void requestAnimationFrame(frame);
  }
  keepPrograms();
  for (const m of Object.values(modules)) m.frame && m.frame(dt, now);
  pump();
  // [gauntlet feel r3] Under the cover (and the held frame of a mode switch) nothing drawn is seen: compile
  // new materials in parallel (KHR_parallel_shader_compile) instead of stalling frames on them, and draw
  // again once it lifts. W.compiledFrom: when the last finished compile began.
  if (W.covered) {
    if (!compiling) {
      compiling = true;
      const from = performance.now();
      compileSafe().then(() => {
        compiling = false;
        W.compiledFrom = from;
      }, () => (compiling = false));
    }
  } else modules.light.render();
  if (W.ready) W.workTimes.push(performance.now() - now);
  if (W.workTimes.length > 2000) W.workTimes.splice(0, 1000);
  requestAnimationFrame(frame);
}

function resize() {
  const css = document.documentElement.style;
  css.setProperty("--foot", $(".foot").offsetHeight + "px");
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener("resize", resize);
if (window.ResizeObserver) new ResizeObserver(() => resize()).observe(document.querySelector(".foot"));

// ---------- test hooks and the frame time report ----------

// The first view is there: the tiles under the street block (ground.mjs), the block and the trees. What comes after it is in `settled`.
W.street = () => W.ready && W.loading >= 0 && !W.nearby && modules.ground.settled() && modules.green.settled();
W.stats = () => ({mode: ctx.state.mode, city: ctx.state.city, tiles: W.tiles.size, loading: W.loading,
  structures: modules.buildings.count(), settled: W.street() && !W.loading && modules.distance.settled() && !modules.life.waiting() && ![...W.tiles.values()].some(behind),
  green: modules.green.stats ? modules.green.stats() : null,
  // --- end green.mjs ---
  block: modules.ground.stats().block, light: modules.light.stats(),
  illustrations: illustrationsIn(scene), frame: frameStats(W.frameTimes.slice(-300)), work: frameStats(W.workTimes.slice(-300)),
  calls: renderer.info.render.calls, triangles: renderer.info.render.triangles});
Object.assign(W, {setMode, setCity, camera, scene, ctx, modules,
  goTo: (x, y, h) => modules.movement.goTo(x, y, h),
  pick: (x, y) => modules.ui.pick(x, y),
  card: rec => modules.ui.card(rec),
  inside: (x, y) => modules.movement.inside(x, y),
  nearbyStructures: (x, y) => modules.buildings.near(x, y, 60)});

async function start() {
  resize();
  await data.load(m => readState(location.search, location.hash, m.places, m.start));
  const m = data.manifest;
  W.manifest = m;
  W.ground = data.terrain;
  ctx.state = W.state = readState(location.search, location.hash, m.places, m.start, data.terrain.bounds);
  if (!m.city) ctx.state.city = false;
  // Order matters only for frame(): movement first, the light last before render.
  modules.movement = createMovement(ctx);
  modules.flight = createFlight(ctx);
  // --- light builder: pace runs before the builders that ask it for a slice ---
  modules.pace = createPace(ctx);
  // --- end light builder ---
  modules.ground = createGround(ctx);
  modules.decks = createDecks(ctx);
  modules.buildings = createBuildings(ctx);
  modules.green = createGreen(ctx);
  modules.life = createLife(ctx);
  // Street sound effects follow the moved camera and street life; silent until a gesture (sound.mjs).
  modules.sound = W.sound = createSound(ctx);
  modules.access = createAccess(ctx, WORDS);
  modules.ui = createUI(ctx);
  modules.drains = createDrains(ctx);
  modules.busstops = createBusStops(ctx);
  modules.trail = createTrail(ctx);
  modules.travel = createTravel(ctx);
  modules.report = createReport(ctx);
  modules.survey = createSurvey(ctx);
  modules.proposal = createProposal(ctx);
  modules.time = createTime(ctx);
  modules.then = createThen(ctx);
  modules.oldmap = createOldMap(ctx);
  modules.maplayers = createMapLayers(ctx);
  // --- light builder: the distance beyond the loaded range (distance.mjs) ---
  modules.distance = createDistance(ctx);
  // --- end light builder ---
  modules.light = createLight(ctx);
  modules.ui.wire();
  modules.sound.wire();
  modules.survey.wire();
  modules.proposal.wire();
  modules.travel.wire();
  modules.time.wire();
  modules.then.wire();
  modules.report.wire();
  // "Open in the Walk" from the parcel map or the atlas: stand on the nearest street, facing the spot, as
  // an address search does. The streets come with the layers, so a link that arrives first waits for them.
  // A link from another city's walk (#at=) waits for them too.
  let layersIn = false, target = readTarget(location.hash), spot = readAt(location.hash);
  const faceSpot = () => {
    if (!spot || !layersIn) return;
    const {x, y, heading, from} = spot, first = m.places.find(p => p.key === m.start.place);
    spot = null;
    // A mistake report's link (report.mjs) stands exactly on the spot, off the street too. Another city's goes to the street.
    const exact = from === "report";
    if (onGround(data.terrain.bounds, x, y) && (exact ? (modules.movement.goTo(x, y, heading), true) : modules.movement.goSpot(x, y, heading))) return;
    modules.movement.goPlace(first.point[0] / 10, first.point[1] / 10, m.start.heading_deg);
    modules.ui.notice("That spot is outside the city drawn here, so you are on the " + first.name + ".", 8000);
  };
  modules.travel.arrived(spot?.from);
  const faceTarget = () => {
    if (!target || !layersIn) return;
    if (onGround(data.terrain.bounds, target.x, target.y)) modules.movement.goAddress(target.x, target.y);
    target = null;
  };
  // Back, Forward and a link within the page: the light, the year, the proposal and the spot follow the address. A browser says
  // "popstate" for each of them. "hashchange" comes only when nothing before the # differs, and after a choice of light or year it does.
  let arrived = null;
  const arrive = e => {
    if (e.type === "hashchange" && arrived === location.href) return;
    arrived = location.href;
    modules.light.follow(location.search);
    modules.time.follow(location.search);
    modules.proposal.follow(location.search);
    goThere();
    modules.then.follow(location.search, m.places.find(p => "#" + p.key === location.hash)); // after the spot, because a named place turns to its own year
  };
  const goThere = () => {
    if (layersIn && modules.ui.cityMap().homes(location.hash)) return;
    if ((target = readTarget(location.hash))) return faceTarget();
    if ((spot = readAt(location.hash))) {
      modules.travel.arrived(spot.from);
      return faceSpot();
    }
    // A named place opens at its own view, as when the site starts there, not on the bare point, which may be in a building.
    const place = m.places.find(p => "#" + p.key === location.hash);
    if (place) return modules.movement.goPlace(place.point[0] / 10, place.point[1] / 10, place.key === m.start.place ? m.start.heading_deg || 0 : 0);
    const s = readState(location.search, location.hash, m.places, m.start, data.terrain.bounds);
    if (Math.hypot(s.x - ctx.state.x, s.y - ctx.state.y) > 1 || Math.abs(s.heading - ctx.state.heading) > 1) modules.movement.goTo(s.x, s.y, s.heading);
  };
  addEventListener("popstate", arrive);
  addEventListener("hashchange", arrive);
  modules.movement.goTo(ctx.state.x, ctx.state.y, ctx.state.heading);
  for (const mod of Object.values(modules)) mod.mode && mod.mode();
  modules.ui.credits();
  requestAnimationFrame(frame);
  // With the buildings' own files, so that no tile is built without them.
  await Promise.all([data.loadLayers(ctx.state.city), modules.buildings.opening()]);
  ctx.emit("layers");
  layersIn = true;
  faceTarget();
  faceSpot();
  // A shared shortlist (find.mjs) opens the city map on those homes.
  const listed = location.hash;
  // Car detail: Auto, Detailed or Simple (life.mjs setCarDetail). The choice is kept in this browser only.
  const carSelect = $("#carDetail"), carNote = $("#cars-note");
  const showCars = st => {
    carNote.hidden = !(st.mode === "auto" && st.autoOff);
    carNote.textContent = "Simple cars: frames were running slow with detailed ones. Choose Detailed to keep them anyway.";
  };
  let carPref = "auto";
  try {
    carPref = localStorage.getItem("cvilleWalk.cars") || "auto";
  } catch {}
  carSelect.value = ["auto", "detailed", "simple"].includes(carPref) ? carPref : "auto";
  showCars(modules.life.setCarDetail(carSelect.value));
  carSelect.addEventListener("change", () => {
    try {
      localStorage.setItem("cvilleWalk.cars", carSelect.value);
    } catch {}
    showCars(modules.life.setCarDetail(carSelect.value));
  });
  ctx.on("cars", showCars);
  W.ready = true;
  modules.ui.credits();
  modules.ui.legend();
  resize();
  $("#loading").hidden = true;
  modules.ui.cityMap().homes(listed);
}

// The rest of the walk, when the first street is on screen.
ctx.on("shown", () => (data.whole ? ctx.emit("whole") : loadRest()));
let restAsked = false;
async function loadRest() {
  if (restAsked || data.whole) return;
  restAsked = true;
  const nav = data.nav;
  for (let wait = 1000; ; wait = Math.min(60000, wait * 2)) {
    try {
      await data.rest(ctx.state.city, () => ctx.emit("whole", nav));
      break;
    } catch (err) {
      console.warn("The rest of the walk did not load, and is asked for again: " + err.message);
      await new Promise(r => setTimeout(r, wait));
    }
  }
  modules.ui.credits();
}

start().catch(err => {
  $("#loading").textContent = "The walk could not load: " + err.message;
  console.error(err);
});
