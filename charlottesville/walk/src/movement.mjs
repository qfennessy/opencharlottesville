// Movement and collisions: how it feels to move, after the Cambridge walk (viewer/walk.js).
//
// The walker is either on a street (a position on the street graph, viewer/navigation.mjs on
// data.nav) or off it on foot. Walk follows the street at 10 ft/s (Run: 2x; Stroll and 4x in Settings),
// takes the straightest way at each junction unless a turn was chosen, and eases the view round
// corners. The walked point trails the centreline by a few feet (a smoothed line that rounds the
// mapped polyline's kinks) and the view steers toward the route AHEAD feet on, the chosen turn
// included, so it holds the street ahead. Held keys (W A S D, the up and down arrows) move relative
// to the view and slide along structure walls (viewer/roam.mjs createWalls, fed from the loaded walk tiles); the left and right
// arrows, Q and E turn; Page Up and Page Down look up and down; Enter reads the building ahead; Shift runs; Space starts and pauses Walk; Escape stops. Pressing Walk after
// roaming first walks back to the street, around nothing: a wall in the way stops it with a notice.
// Drag looks (grab the world), the wheel and a two-finger pinch step forward and back, a click or tap
// that does not drag emits "pick". With mouse capture on (Settings), a click captures the pointer.
// Two views, as in Cambridge (viewer/walk.js changeView): Street, at eye height, and Rooftops, an oblique
// view from above the walker (38 degrees down, about 260 ft off) that keeps Walk, turns and keys working;
// up there a drag turns round the walker and tilts the view, the wheel and pinch come nearer or go further.
// Bike rides the street at Cambridge's cruising speed (viewer/bike.mjs, 12 mph) at a cyclist's eye height.
//
// Interface: createMovement(ctx) -> {frame(dt), goTo(x, y, heading), goStreet(x, y), goPlace(x, y, heading),
//   goAddress(x, y, from), goSpot(x, y, h) -> bool, setWalking(on), walking(), stepBy(feet), reverse(), lookAhead(), pace(), setPace(p),
//   junctions(), corner(feet), chooseTurn(item), turnTo(item), jumpTurn(), clearTurn(), turn(), rate(), street(), position(), inside(x, y), trail(), nextStretch(),
//   setCapture(on), view(), setView("street" | "roof"), riding(), setRiding(on)}
// Events emitted: walking (bool), moved, street (name), pace (pace), turn (item | null), notice (text),
//   escape, pick ({x, y, key}), view ("street" | "roof"), riding (bool), jump (a move to another place), end (Walk came to the end of a street).
import {EYE_FT, tileKey, tileOf, tilesNear, trailing} from "./geo.mjs";
import {bearing, createWalls, rejoin} from "../../../viewer/roam.mjs";
import {faster, followTurn, walkRate} from "../../../viewer/walking.mjs";
import {BIKE_EYE_HEIGHT, CRUISE_SPEED} from "../../../viewer/bike.mjs";
import {viewFor} from "./views.mjs";
import {bodyGap} from "./life-streets.mjs";
import {ownDeck} from "./trail.mjs";

const RAD = Math.PI / 180;
const OPEN_FT = 400; // how far off a street Walk looks for one that no building hides
const UNSEEN_MS = 8000; // how long Walk waits for the houses beside the walker
const TILT = 5 * RAD;            // Cambridge looks 5 degrees up along a street
const FARTHEST = 700;            // ft a walker may roam from any mapped street
const STEP = 28;                 // ft for the − and + buttons, as in Cambridge
const SNAP = 260;                // ft: a place or start further than this from a street is not moved to it
const OUTSIDE = 1500;            // ft: a link from another city to a spot further than this from a street is outside this one
const AHEAD = 38;                // ft: Walk looks at the route this far on
const CAR_GAP = 2;               // ft: held keys walk round a parked car's body this far off it (life.mjs parkedAround)
const GAP = 11;                  // ft: held keys stop this far from a wall (clear of a stoop's steps and railings; nearer, a window fills the view)
const KEEP = 8;                  // ft: walking a main street on a phone, the eye keeps this far right of the centreline
const ROOF = {range: 260, angle: 38 * RAD, near: 110, far: 750, low: 16 * RAD, high: 80 * RAD}; // the Rooftops view, as in Cambridge
const ON_TRAIL = 4;           // ft: a place this near the Rivanna Trail, and no nearer a street, is on the trail
const LEFT = 60, JOINED = 15; // ft: held keys leave the trail this far from it, this near a street
const KEYS = {KeyW: "w", KeyA: "a", KeyS: "s", KeyD: "d", ArrowUp: "ArrowUp", ArrowDown: "ArrowDown",
  ArrowLeft: "ArrowLeft", ArrowRight: "ArrowRight", KeyQ: "q", KeyE: "e",
  PageUp: "PageUp", PageDown: "PageDown", Equal: "+", NumpadAdd: "+", Minus: "-", NumpadSubtract: "-"};
const LOOKS = new Set(["ArrowLeft", "ArrowRight", "q", "e", "PageUp", "PageDown", "+", "-"]); // keys that look, and do not walk
const GLIDE = 160;            // ft a second, from where you stand to the corner whose street you chose
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const ang = (dx, dy) => Math.atan2(dx, dy);

// Walk tile structures ([row, struct, year, imagery, type, rings]) in the footprint shape
// viewer/roam.mjs createWalls reads: f[2] a solid type, f[3] rings in tenths, f.box in feet.
export function footprintsOf(structures) {
  return structures.map(b => {
    const rings = b[5];
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const poly of rings) for (const r of poly) for (let k = 0; k < r.length; k += 2) {
      if (r[k] < x0) x0 = r[k];
      if (r[k] > x1) x1 = r[k];
      if (r[k + 1] < y0) y0 = r[k + 1];
      if (r[k + 1] > y1) y1 = r[k + 1];
    }
    const f = [b[0], b[1], "BLDG", rings];
    f.box = [x0 / 10, y0 / 10, x1 / 10, y1 / 10];
    return f;
  });
}

export function createMovement(ctx) {
  const {camera, state} = ctx;
  const el = ctx.renderer.domElement;
  const held = new Set();
  let yaw = 0, tilt = 0, shownYaw = 0, shownTilt = 0, ease = 0;
  let pos = null, foot = [0, 0], auto = false, pendingTurn = null, snapWanted = null;
  let line = null, lineHeading = null; // the smoothed walked point on a street, and the heading Walk steers by
  let pace = readPace(), lastStreet = null, captureOn = false, holding = 0;
  let gliding = false; // on the way to a corner chosen while standing
  const still = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null;
  let roof = readView() === "roof", range = ROOF.range, angle = ROOF.angle, riding = false, keep = null, kept = false;
  state.pace = pace;
  state.view = roof ? "roof" : "street";

  function readPace() {
    try {
      const p = new URLSearchParams(location.search).get("pace");
      return p === "stroll" ? "stroll" : p === "2" || p === "4" ? Number(p) : 1;
    } catch {
      return 1;
    }
  }

  function readView() {
    try {
      return new URLSearchParams(location.search).get("view");
    } catch {
      return null;
    }
  }

  // ---------- walls from the loaded walk tiles ----------

  const footprints = new Map(); // tile key -> createWalls footprints
  function tileFootprints(key) {
    const t = ctx.W.tiles.get(key);
    if (!t || !t.data) return;
    const list = footprintsOf(t.data.b || []);
    footprints.set(key, list);
    wallsKey = "";
  }
  ctx.on("tile", tileFootprints);
  ctx.on("year", () => (wallsKey = ""));
  ctx.on("untile", key => {
    footprints.delete(key);
    wallsKey = "";
  });
  let walls = createWalls([]), wallsKey = "";
  /** Whether the houses round here have come: a square that is on its way has none yet. */
  const housesIn = (x, y) => tilesNear(x, y, 90).every(t => footprints.has(t.key) || ctx.W.tiles.has(t.key) && !ctx.W.tiles.get(t.key).data || !ctx.data.manifest.tiles.some(m => tileKey(...m.tile) === t.key));
  function wallsAt(x, y) {
    const key = Math.round(x / 25) + "," + Math.round(y / 25);
    if (key === wallsKey) return walls;
    wallsKey = key;
    const near = [], r = 90;
    for (const w of tilesNear(x, y, r))
      for (const f of footprints.get(w.key) || [])
        if (!ctx.get("time").gone(f[0]) && x > f.box[0] - r && x < f.box[2] + r && y > f.box[1] - r && y < f.box[3] + r) near.push(f);
    walls = createWalls(near);
    return walls;
  }

  // ---------- where the walker is ----------

  // On the Rivanna Trail (trail.mjs) the walker follows the trail's own graph, so Walk never turns off it.
  let onTrail = false;
  const nav = () => (onTrail && ctx.data.trail ? ctx.data.trail.nav : ctx.data.nav);
  /** Whether a point is on the trail rather than a street: within `reach` ft of it. */
  function trailAt(x, y, reach = ON_TRAIL) {
    const t = ctx.data.trail && ctx.data.trail.nav.nearest(x, y, {maxDist: reach});
    if (!t) return false;
    const s = ctx.data.nav && ctx.data.nav.nearest(x, y, {maxDist: reach});
    return !s || t.dist <= s.dist;
  }
  function at() {
    const n = nav();
    if (pos && n) {
      const s = n.sample(pos);
      if (Number.isFinite(s.x)) return foot ? {...s, x: foot[0], y: foot[1]} : line ? {...s, x: line[0], y: line[1]} : s;
    }
    return {x: foot ? foot[0] : state.x, y: foot ? foot[1] : state.y, dx: 0, dy: 0, name: ""};
  }
  // A point on the route this many feet on: the chosen turn's street past its junction, otherwise
  // the straightest way, as Walk would go.
  function routeAt(feet) {
    const n = nav();
    const p = pendingTurn && feet >= pendingTurn.distance ? n.advance(pendingTurn.pos, feet - pendingTurn.distance)
      : n.advance(pos, feet);
    return n.sample(p);
  }
  // The way Walk faces: from the walked point toward the route AHEAD feet on.
  function pathHeading() {
    const s = at();
    const own = s.dx || s.dy ? ang(s.dx, s.dy) : yaw;
    if (!pos || foot || !nav()) return own;
    const a = routeAt(AHEAD);
    const dx = a.x - s.x, dy = a.y - s.y;
    return Math.hypot(dx, dy) > 4 ? ang(dx, dy) : own;
  }
  // Back on the centreline (after a jump or a step of the buttons).
  function onLine() {
    line = null;
    lineHeading = null;
    keep = null;
    kept = false;
  }
  const heading = () => ({dx: Math.sin(yaw), dy: Math.cos(yaw)});
  function rail(x, y) {
    const n = nav();
    return n ? n.nearest(x, y, heading()) : null;
  }
  function turnToPath() {
    yaw = pathHeading();
    lineHeading = foot ? null : yaw;
    tilt = TILT;
    ease = 0.45;
  }

  function place() {
    const s = at();
    state.x = s.x;
    state.y = s.y;
    ctx.save();
    if (s.name !== lastStreet) {
      lastStreet = s.name;
      ctx.emit("street", s.name);
    }
  }

  // The height of what the walker stands on: the deck of a bridge (decks.mjs) on the street that crosses, the ground on the
  // one below. Off the street line it is the level nearest to the one before, so roaming never changes level.
  let level = null, eye = null, deck = null, away = false; // `deck` is the bridge underfoot, `away` while Geometry leaves it out
  const fresh = () => (level = eye = deck = null, away = false);
  ctx.on("jump", fresh);
  ctx.on("layers", fresh);
  function footing(s) {
    const low = ctx.data.terrain.surface(s.x, s.y) + (ctx.get("then")?.lift(s.x, s.y) || 0), decks = ctx.get("decks"), hits = decks ? decks.at(s.x, s.y) : [];
    if (!hits.length) {
      // A bridge that Geometry does not draw is still the one the walker is on when Illustrated brings it back.
      if (deck && !ctx.data.decks.at(s.x, s.y).some(h => h.d === deck)) deck = null;
      away = !!deck;
      return (level = low);
    }
    const back = away && hits.find(h => h.d === deck), first = level === null && pos && nav();
    away = false;
    if (!foot && (s.dx || s.dy)) level = decks.level(s.x, s.y, s.dx, s.dy) ?? (onTrail && pos ? ownDeck(hits, ctx.data.trail.stretches[pos.i]) : null) ?? low;
    else if (first) level = decks.stand(s.x, s.y); // put down off the street line, such as on a bridge's sidewalk: the level of the nearest street
    else if (back) level = back.z;
    else {
      const near = level ?? low;
      level = [low, ...hits.map(h => h.z)].reduce((p, z) => (Math.abs(z - near) < Math.abs(p - near) ? z : p));
    }
    deck = level === low ? null : hits.find(h => h.z === level)?.d ?? null;
    return level;
  }
  /** Whether the walker can get from here to a point on a street without going through a bridge or off one. */
  function reaches(to) {
    const decks = ctx.get("decks");
    if (!decks) return true;
    if (level === null) footing(at()); // put here since the last frame
    // Every 4 ft, counted from the street: so the points stay where they are while the walker comes nearer, and the answer with them.
    const far = Math.hypot(to.x - foot[0], to.y - foot[1]), steps = Math.ceil(far / 4), surface = ctx.data.terrain.surface;
    let from = foot, height = level;
    for (let k = steps - 1; k >= 0; k--) {
      const t = (k * 4) / far, p = [to.x + (foot[0] - to.x) * t, to.y + (foot[1] - to.y) * t];
      if (!decks.may(from, p, height)) return false;
      height = [surface(...p), ...decks.at(...p).map(h => h.z)].reduce((a, z) => (Math.abs(z - height) < Math.abs(a - height) ? z : a));
      from = p;
    }
    return Math.abs((decks.level(to.x, to.y, to.dx, to.dy) ?? surface(to.x, to.y)) - height) < 3;
  }

  // ---------- jumps ----------

  // A jump that brings no heading, or one that is not a number, keeps the way the walker faces: NaN here would turn the camera to nowhere.
  const sound = h => (Number.isFinite(h) ? h : yaw / RAD);
  function look(h, t = 0) {
    yaw = shownYaw = h * RAD;
    tilt = shownTilt = t;
    ease = 0;
    state.heading = ((h % 360) + 360) % 360; // now, as place() sets x and y: a choice may write the page's address before the next frame
  }

  // Exactly here (an address with coordinates, the capture views, the hash).
  function goTo(x, y, h) {
    h = sound(h);
    if (waits(x, y, () => goTo(x, y, h))) return;
    clearTurn();
    ctx.emit("jump");
    setWalking(false);
    // A named place with a chosen opening view (views.mjs) stands there, on its street, facing its way.
    const v = state.place ? placeView(x, y, state.place) : null;
    const tall = v && v.portrait !== undefined && innerHeight > innerWidth;
    if (v) {
      state.place = null;
      [x, y, h] = [v.x, v.y, tall ? v.portrait : v.heading];
    }
    foot = [x, y];
    onTrail = trailAt(x, y);
    pos = rail(x, y);
    onLine();
    // A view may stand off the streets (the Lawn): Walk then starts from the nearest one.
    // On a street (a view, or a link copied while walking): stand exactly here, on the walked line.
    if (pos && pos.dist < (v ? 3 : 6)) {
      foot = null;
      line = [x, y];
    }
    look(h, tall && v.portraitTilt !== undefined ? v.portraitTilt * RAD : TILT);
    snapWanted = null;
    // A place given by name (the default start, #medford-square) stands on its nearest street.
    if (state.place) snapWanted = {x, y, h};
    state.place = null;
    if (snapWanted && nav()) snap();
    place();
    ctx.emit("moved");
  }
  function placeView(x, y, key) {
    const places = (ctx.data.manifest && ctx.data.manifest.places) || [];
    const p = places.find(q => q.key === key) || places.find(q => Math.hypot(q.point[0] / 10 - x, q.point[1] / 10 - y) < 1);
    return p ? viewFor(p.key) : null;
  }
  function snap() {
    const {x, y, h} = snapWanted;
    snapWanted = null;
    yaw = h * RAD;
    const road = rail(x, y);
    if (!road || road.dist > SNAP) return;
    pos = road;
    foot = null;
    onLine();
    turnToPath();
    shownYaw = yaw;
    shownTilt = tilt;
    ease = 0;
    place();
  }
  // All streets are in (app.mjs): the same place and the same turn on the new graph. `old` is the one that held the streets near here.
  ctx.on("whole", old => {
    if (!old || !pos) return;
    const move = p => { // from 3 ft on, because at a junction several streets are equally near
      const a = old.advance(p, 3), s = old.sample(a), q = ctx.data.nav.nearest(s.x, s.y, {dx: s.dx, dy: s.dy});
      return q && ctx.data.nav.advance(q, -3);
    };
    if (pendingTurn) pendingTurn = {...pendingTurn, pos: move(pendingTurn.pos)};
    if (!onTrail) pos = move(pos);
    if (!pos || pendingTurn && !pendingTurn.pos) pendingTurn = null;
  });
  ctx.on("layers", () => {
    onTrail = !snapWanted && trailAt(...(foot || line || [state.x, state.y]));
    if (snapWanted) snap();
    else if (foot) {
      pos = rail(...foot);
      // The opening view, set before the streets were in: on its street, it stands on the walked line.
      if (pos && pos.dist < 6) {
        line = foot;
        foot = null;
      }
    } else if (pos) pos = rail(...(line || [state.x, state.y]));
    wallsKey = "";
    lastStreet = null;
    place();
  });

  // A jump out of the part that has loaded waits for the rest, which is on its way. The last one asked for is made.
  let later = null;
  function waits(x, y, go) {
    later = null;
    if (!ctx.data.nav || ctx.data.covers(...tileOf(x, y))) return false;
    notice("Loading that part of the city…");
    const mine = (later = {});
    ctx.data.wholeReady.then(() => later === mine && go());
    return true;
  }

  // A named place: stand on the nearest street, facing along it near the given heading.
  function goPlace(x, y, h = 0) {
    if (waits(x, y, () => goPlace(x, y, h))) return;
    state.place = "named";
    goTo(x, y, h);
    state.place = null;
    ctx.get("then")?.arrive(ctx.data.manifest.places.find(p => Math.hypot(p.point[0] / 10 - x, p.point[1] / 10 - y) < 1));
  }
  // A point on the map: the nearest street to it, facing along the way you were looking.
  function goStreet(x, y) {
    if (waits(x, y, () => goStreet(x, y))) return;
    clearTurn();
    ctx.emit("jump");
    setWalking(false);
    onTrail = trailAt(x, y, 30);
    const road = rail(x, y);
    if (!road) return goTo(x, y, yaw / RAD);
    pos = road;
    foot = null;
    onLine();
    turnToPath();
    place();
    ctx.emit("moved");
  }
  // A spot from another city's link: the nearest street or path, facing the way the link says. False if there is none near.
  function goSpot(x, y, h) {
    h = sound(h);
    if (waits(x, y, () => goSpot(x, y, h))) return true;
    onTrail = trailAt(x, y);
    const n = nav(), road = n ? n.nearest(x, y, {dx: Math.sin(h * RAD), dy: Math.cos(h * RAD)}) : null; // Walk then goes on the way the link faces
    if (!road || road.dist > OUTSIDE) return false;
    clearTurn();
    ctx.emit("jump");
    setWalking(false);
    pos = road;
    foot = snapWanted = null;
    onLine();
    look(h, TILT);
    place();
    ctx.emit("moved");
    return true;
  }
  // An address: the nearest street, turned to face the parcel's label point.
  function goAddress(x, y, from = null) { // from: stand on the street here rather than the nearest one
    if (waits(x, y, () => goAddress(x, y, from))) return;
    clearTurn();
    ctx.emit("jump");
    setWalking(false);
    onTrail = false;
    const n = nav();
    const road = n ? n.nearest(from?.x ?? x, from?.y ?? y) : null;
    if (!road || road.dist > SNAP) return goTo(x, y, yaw / RAD);
    pos = road;
    foot = null;
    onLine();
    const s = at();
    yaw = shownYaw = ang(x - s.x, y - s.y);
    tilt = shownTilt = TILT;
    ease = 0;
    place();
    ctx.emit("moved");
  }

  // ---------- Walk, steps and turns ----------

  function setWalking(on) {
    if (on && !nav()) return;
    if (on && foot && !auto) pos = open() || pos;
    if (on && !pos) pos = rail(...(foot || [state.x, state.y]));
    if (on && !pos) return;
    if (on) gliding = stuck = again = false, shoves = 0, unseen = auto ? unseen : foot && !housesIn(...foot) ? performance.now() : 0;
    if (on === auto) return;
    auto = on;
    if (!on && riding) setRiding(false);
    ctx.emit("walking", on);
  }
  // Bike: ride the street at 12 mph (the pace multiplies it, as it does Walk) at a cyclist's eye height.
  function setRiding(on) {
    if (on === riding) return;
    riding = on;
    ctx.emit("riding", on);
    if (on) setWalking(true);
    if (on && !auto) {
      riding = false;
      ctx.emit("riding", false);
    }
  }
  const rate = () => riding ? CRUISE_SPEED * (pace === "stroll" ? 1 : pace) : walkRate({pace, light: ""}, 0);
  // Street or Rooftops.
  function setView(v) {
    const on = v === "roof";
    if (on === roof) return;
    roof = on;
    if (on && document.pointerLockElement === el) document.exitPointerLock();
    state.view = on ? "roof" : "street";
    ctx.save();
    ctx.emit("view", on ? "roof" : "street");
  }
  function setPace(p) {
    pace = state.pace = p;
    ctx.save();
    ctx.emit("pace", p);
  }
  function clearTurn() {
    gliding = false;
    if (!pendingTurn) return;
    pendingTurn = null;
    ctx.emit("turn", null);
  }
  function notice(text) {
    ctx.emit("notice", text);
  }

  // Off the street, with something between the walker and the nearest one.
  let stuck = false, shoves = 0, again = false;
  // When Walk was pressed beside houses that had not come yet (0: they were there). It starts when they have, or it would choose a way
  // through them, or past a bridge that they hide. It waits no longer than UNSEEN_MS, or a lost network would hold it for good.
  let unseen = 0;
  /** Another street to go to, once for each press of Walk. */
  function other() {
    if (again || !auto) return false;
    again = true;
    shoves = 0;
    const way = open();
    if (way) pos = way;
    return !!way;
  }
  function halt(why) {
    setWalking(false);
    stuck = true;
    notice(why + " Press Turn around, " + (matchMedia("(pointer: coarse)").matches ? "" : "walk round it with W A S D, ") + "or tap the map to go to a street.");
    ctx.emit("end");
  }
  // Whether Walk can bring the walker to a point of the street. It goes as Walk does, 3 ft at a time: round a corner of a
  // house if it need not stop, never through a gap too narrow for a person, and on one level.
  function clear(to) {
    let [x, y] = foot, left = Math.hypot(to.x - x, to.y - y);
    if (left > 1) [x, y] = wallsAt(x, y).move(x, y, ((to.x - x) * 0.1) / left, ((to.y - y) * 0.1) / left); // off the wall first
    left = Math.hypot(to.x - x, to.y - y);
    while (left > 0.01) {
      const part = Math.min(1, 3 / left);
      [x, y] = wallsAt(x, y).move(x, y, (to.x - x) * part, (to.y - y) * part);
      const now = Math.hypot(to.x - x, to.y - y);
      if (now > left - Math.min(0.3, left / 2)) return false;
      left = now;
    }
    return reaches(to);
  }
  /** The nearest street that the walker can go straight to, or null: the nearest one of all may be behind a house. */
  function open() {
    const n = nav(), first = rail(...foot);
    if (!first || clear(n.sample(first))) return first;
    const found = [];
    for (let r = 40; r <= OPEN_FT; r += 40)
      for (let k = 0; k < 24; k++) {
        const a = k * Math.PI / 12, p = n.nearest(foot[0] + r * Math.sin(a), foot[1] + r * Math.cos(a), heading());
        if (p) found.push([p, Math.hypot(n.sample(p).x - foot[0], n.sample(p).y - foot[1])]);
      }
    return found.filter(f => f[1] <= OPEN_FT).sort((a, b) => a[1] - b[1]).find(([p]) => clear(n.sample(p)))?.[0] ?? null;
  }

  // Along the street by feet (negative goes back). Walks back to the street first after roaming.
  // smooth: the walked point follows the centreline a little behind (trailing in geo.mjs) (Walk, held − and +);
  // otherwise it lands on it (a step of the buttons).
  function step(feet, smooth = true) {
    const n = nav();
    if (!n) return;
    if (!pos) pos = rail(...(foot || [state.x, state.y]));
    if (!pos) return;
    const prev = at(), was = n.sample(pos);
    let rejoined = false;
    if (foot) {
      if (unseen) {
        if (!housesIn(...foot) && performance.now() - unseen < UNSEEN_MS) return;
        unseen = 0;
        pos = open() || pos;
        return;
      }
      if (!reaches(was)) {
        if (other()) return;
        halt("The nearest street is on another level, at a bridge.");
        return;
      }
      const stayed = r => r.blocked && Math.hypot(r.foot[0] - foot[0], r.foot[1] - foot[1]) < 0.01;
      let r = rejoin(wallsAt(...foot), foot, was, feet);
      // Closer to a wall than a person stands, a small first step goes away from the wall, and a long one not at all.
      if (stayed(r)) r = rejoin(wallsAt(...foot), foot, was, Math.sign(feet) * 0.1);
      if (stayed(r) || (r.blocked && ++shoves > 5)) {
        // The way was chosen when Walk began. Houses that came in since may stand in it, so look for another one before giving up.
        if (other()) return;
        halt("A building is in the way.");
        return;
      }
      rejoined = !r.foot;
      foot = r.foot;
      feet = r.feet;
    }
    if (feet && pendingTurn) {
      const r = followTurn(n, pos, feet, pendingTurn);
      pos = r.pos;
      pendingTurn = r.turn;
      if (!pendingTurn) ctx.emit("turn", null);
    } else if (feet) pos = n.advance(pos, feet);
    const now = n.sample(pos);
    const moved = Math.hypot(now.x - was.x, now.y - was.y);
    if (!foot) {
      if (!smooth) line = null;
      else {
        line = trailing(line || [prev.x, prev.y], now, moved);
      }
    }
    const next = at();
    if (moved < 1e-4 && Math.hypot(next.x - prev.x, next.y - prev.y) < 1e-4) {
      setWalking(false);
      gliding = false;
      if (!held.size) notice(onTrail ? "The mapped trail stops here. Press Next stretch to go on, or Turn around." : "End of this street. Press Turn around, or tap the map to choose another street.");
      ctx.emit("end");
      return;
    }
    if (!foot) {
      // Keep any look the walker has turned to, relative to the way the route goes.
      const h = pathHeading();
      if (lineHeading !== null) {
        const d = wrap(h - lineHeading);
        yaw += d;
        if (Math.abs(d) > 0.002) ease = Math.max(ease, 0.2);
      }
      lineHeading = h;
      if (rejoined && auto) turnToPath(); // or the walk goes on sideways, as the view stood beside the street
    }
    place();
    ctx.emit("moved");
  }

  // Bends tried in turn for a free move near a wall: straight on, then each side, up to 80 degrees off.
  const ROAM_BENDS = [0];
  for (let t = 0.1; t < 1.41; t += 0.1) ROAM_BENDS.push(t, -t);
  // How crowded a point is: of 12 points GAP feet round it, how many fall inside a structure.
  function crowd(walls, x, y) {
    let c = 0;
    for (let k = 0; k < 12; k++) if (walls.inside(x + GAP * Math.sin(k * Math.PI / 6), y + GAP * Math.cos(k * Math.PI / 6))) c++;
    return c;
  }
  // Free movement relative to the view, sliding along walls. viewer/roam.mjs keeps the eye 2 ft off a
  // footprint, flush with a shop sign; here a move that would bring a wall nearer than GAP feet bends
  // along it (up to 80 degrees off) or stops, so the walker halts with the façade in view.
  function roam(dir, feet) {
    const from = foot || [at().x, at().y];
    const w = wallsAt(...from), c0 = crowd(w, ...from);
    // Parked cars are solid too: a move may not bring the walker nearer than CAR_GAP to one's body
    // (one already that near may still step away from it).
    const life = ctx.get("life"), cars = life && life.parkedAround ? life.parkedAround(...from) : [];
    const gap = p => cars.reduce((g, car) => Math.min(g, bodyGap(car, p[0], p[1])), Infinity);
    const g0 = gap(from);
    let next = null;
    // The smallest bend that works, in steps of about 6 degrees, at the full pace: coarse bends taken at
    // a reduced pace made a walker held against a slanting façade swing 29 degrees and slow down every
    // few frames, which reads as jitter with the wall a few feet away.
    for (const t of ROAM_BENDS) {
      const c = Math.cos(t), s = Math.sin(t);
      const p = w.move(...from, (dir[0] * c + dir[1] * s) * feet, (dir[1] * c - dir[0] * s) * feet);
      if (Math.hypot(p[0] - from[0], p[1] - from[1]) < 1e-4) continue;
      if (cars.length) {
        const g = gap(p);
        if (g < CAR_GAP && g < g0) continue;
      }
      const decks = ctx.get("decks");
      if (decks && level !== null && !decks.may(from, p, level)) continue;
      if (crowd(w, ...p) <= c0) {
        next = p;
        break;
      }
    }
    if (!next) return;
    let n = nav();
    if (onTrail && ctx.data.nav) {
      // Held keys can leave the trail for a street: well off the one and on the other.
      const t = n.nearest(...next), s = ctx.data.nav.nearest(...next, {maxDist: JOINED});
      if (s && t.dist > LEFT) (onTrail = false), (n = ctx.data.nav);
    } else if (ctx.data.trail && trailAt(...next) && ctx.data.nav.nearest(...next).dist > JOINED) (onTrail = true), (n = nav());
    if (n) {
      const road = n.nearest(next[0], next[1], heading());
      if (road && road.dist > FARTHEST && road.dist > n.nearest(...from).dist) return;
      pos = road;
    }
    clearTurn();
    foot = next;
    onLine();
    place();
    ctx.emit("moved");
  }

  // Where the walker is on the trail, and the gap ahead of them, the way they face along it.
  function trail() {
    if (!onTrail || !pos || !ctx.data.trail) return null;
    const list = ctx.data.trail.stretches, on = pos.dir > 0, i = pos.i, j = (i + (on ? 1 : list.length - 1)) % list.length;
    const gap = list[on ? i : j], me = at(), to = ctx.data.trail.nav.sample({i: j, d: on ? 0 : list[j].feet + 1e4, dir: 1});
    const left = on ? Math.max(0, list[i].feet - pos.d) : pos.d;
    return {stretch: i, of: list.length, next: j, left, gap: gap.gap, near: gap.near, away: Math.hypot(to.x - me.x, to.y - me.y)};
  }
  // Over the gap: to the start of the next mapped stretch (to the end of the one before, going the other way).
  function nextStretch() {
    const t = trail();
    if (!t) return;
    const on = pos.dir > 0, was = auto;
    clearTurn();
    ctx.emit("jump");
    setWalking(false);
    const end = ctx.data.trail.nav.advance({i: t.next, d: 0, dir: 1}, 1e9).d; // nothing joins a stretch, so this stops at its far end
    pos = {i: t.next, d: on ? 0 : end, dir: pos.dir};
    foot = null;
    onLine();
    turnToPath();
    shownYaw = yaw;
    place();
    ctx.emit("moved");
    if (was) setWalking(true);
  }

  /** In the air over this point, or there in a car (drone.mjs, jetpack.mjs, drive.mjs): the map, the name of the street and the address follow. */
  function over(x, y, h) {
    foot = [x, y];
    line = pendingTurn = null;
    onTrail = false;
    pos = rail(x, y);
    look(h, TILT);
    place();
  }

  const api = {
    over,
    walls: wallsAt, // for a car, within 75 ft of the point (drive.mjs)
    trail,
    nextStretch,
    goTo, goStreet, goPlace, goSpot, goAddress, setWalking, setPace,
    walking: () => auto,
    riding: () => riding,
    setRiding,
    view: () => roof ? "roof" : "street",
    setView,
    toggleRide() {
      if (riding) return setWalking(false);
      if (!auto && pos && !foot) {
        const s = at();
        if (Math.cos(ang(s.dx, s.dy) - yaw) < Math.cos(1.1)) turnToPath();
      }
      setRiding(true);
    },
    toggleWalk() {
      if (riding) {
        riding = false;
        ctx.emit("riding", false);
        if (auto) return;
      }
      if (!auto && pos && !foot) {
        const s = at();
        if (Math.cos(ang(s.dx, s.dy) - yaw) < Math.cos(1.1)) turnToPath();
      }
      setWalking(!auto);
    },
    stepBy(feet) {
      setWalking(false);
      step(feet, false);
    },
    // Hold − or +: walk along the street at the Walk rate until released (0).
    hold(dir) {
      holding = dir;
      if (dir) setWalking(false);
    },
    reverse() {
      clearTurn();
      if (foot && stuck) { // turn to a street that can be reached, or stand on the nearest one
        const way = open();
        if (!way) return goStreet(...foot);
        pos = way;
        const to = nav().sample(way);
        yaw = ang(to.x - foot[0], to.y - foot[1]);
        tilt = TILT;
        ease = 0.45;
        return;
      }
      if (!pos) pos = rail(...(foot || [state.x, state.y]));
      if (!pos) return;
      pos = {...pos, dir: -pos.dir};
      onLine();
      turnToPath();
      ctx.emit("turn", null);
    },
    lookAhead: turnToPath,
    pace: () => pace,
    nextPace: () => setPace(faster(pace === "stroll" ? 1 : pace)),
    junctions() {
      if (!pos) pos = rail(...(foot || [state.x, state.y]));
      return pos && nav() ? nav().junctions(pos) : [];
    },
    /** The streets at the next corner, when it is within this many feet. None while roaming off the street. */
    corner: feet => (pos && !foot && nav() ? nav().junctions(pos, {maxAhead: feet, limit: 1})[0] || [] : []),
    rate: () => rate(),
    /** Standing: go to the corner and face along the chosen street, and stand there. */
    turnTo(item) {
      pendingTurn = item;
      ctx.emit("turn", item);
      if (still?.matches) return api.jumpTurn();
      gliding = true;
    },
    chooseTurn(item) {
      pendingTurn = item;
      ctx.emit("turn", item);
      turnToPath();
      setWalking(true);
    },
    // Skip ahead to the chosen street's entry and walk on from there.
    jumpTurn() {
      if (!pendingTurn) return;
      pos = pendingTurn.pos;
      foot = null;
      onLine();
      clearTurn();
      turnToPath();
      shownYaw = yaw;
      place();
      ctx.emit("moved");
    },
    clearTurn,
    turn: () => pendingTurn,
    street: () => at().name || "",
    away: () => { // ft from the middle of that street
      const s = foot && pos && nav() ? nav().sample(pos) : null;
      return s ? Math.hypot(foot[0] - s.x, foot[1] - s.y) : 0;
    },
    position: () => ({...at(), yaw, heading: ((yaw / RAD) % 360 + 360) % 360, onStreet: !foot}),
    inside: (x, y) => wallsAt(x, y).inside(x, y),
    setCapture(on) {
      captureOn = on;
      if (!on && document.pointerLockElement === el) document.exitPointerLock();
    },
  };

  // ---------- keys ----------

  const typing = e => e.target.closest && e.target.closest("input, select, textarea, [contenteditable]");
  // While a ride runs (ride-panel.mjs) the camera follows the vehicle: the walking keys do not move the
  // walker, and drag, wheel and pinch turn and zoom the ride's view instead. Escape still ends it.
  const ride = () => (ctx.W.ride && ctx.W.ride.on ? ctx.W.ride : null);
  addEventListener("keydown", e => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.code === "Escape") {
      setWalking(false);
      clearTurn();
      ctx.emit("escape");
      return;
    }
    if (typing(e) || ride() && !(e.code === "Enter" && ride().air)) return; // in the air Enter reads the building ahead, too
    if (/^Key/.test(e.code) && document.querySelector("#letters")?.checked === false) return; // Settings: letter keys off
    // Enter reads the building ahead (ui.mjs), for a visitor who cannot point at one.
    if (e.code === "Enter" && e.target === el && !e.repeat) {
      e.preventDefault();
      setWalking(false);
      return ctx.emit("pick", {x: innerWidth / 2, y: innerHeight / 2, key: true});
    }
    if (e.code === "ShiftLeft" || e.code === "ShiftRight") held.add("Shift");
    const k = KEYS[e.code];
    if (k && !(!roof && (k === "+" || k === "-"))) { // plus and minus zoom from above only
      e.preventDefault();
      if (!e.repeat) {
        held.add(k);
        if (!LOOKS.has(k)) setWalking(false);
      }
    }
    if (e.code === "Space" && (e.target === el || e.target === document.body)) {
      e.preventDefault();
      if (!e.repeat) api.toggleWalk();
    }
  });
  addEventListener("keyup", e => {
    held.delete(KEYS[e.code]);
    if (e.code === "ShiftLeft" || e.code === "ShiftRight") held.delete("Shift");
  });
  addEventListener("blur", () => held.clear());

  // ---------- pointer: drag to look, click to pick, pinch and wheel to step ----------

  const touches = new Map();
  let drag = null, pinch = null;
  el.addEventListener("pointerdown", e => {
    if (document.pointerLockElement === el) {
      if (e.button === 0) {
        setWalking(false);
        ctx.emit("pick", {x: innerWidth / 2, y: innerHeight / 2});
      }
      return;
    }
    el.setPointerCapture(e.pointerId);
    touches.set(e.pointerId, [e.clientX, e.clientY]);
    if (touches.size === 2) {
      const [a, b] = [...touches.values()];
      pinch = Math.hypot(a[0] - b[0], a[1] - b[1]);
      drag = null;
      setWalking(false);
      return;
    }
    if (captureOn && !roof && !ride() && e.pointerType === "mouse" && e.button === 0 && el.requestPointerLock) {
      el.requestPointerLock();
    }
    drag = {x: e.clientX, y: e.clientY, yaw, tilt, angle, moved: false, lx: e.clientX, ly: e.clientY};
  });
  el.addEventListener("pointermove", e => {
    if (document.pointerLockElement === el) {
      yaw += e.movementX * 0.0015;
      tilt = Math.min(1.32, Math.max(-1.05, tilt - e.movementY * 0.0015));
      shownYaw = yaw;
      shownTilt = tilt;
      return;
    }
    if (!touches.has(e.pointerId)) return;
    touches.set(e.pointerId, [e.clientX, e.clientY]);
    if (pinch !== null && touches.size === 2) {
      const [a, b] = [...touches.values()];
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      const feet = Math.max(-12, Math.min(12, (d - pinch) * 0.12));
      if (ride()) ride().zoom(d / pinch);
      else if (roof) zoom(d / pinch);
      else if (feet) roam(bearing(new Set(["w"]), yaw), feet);
      pinch = d;
      return;
    }
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.hypot(dx, dy) > 5) drag.moved = true;
    if (ride()) {
      ride().look(e.clientX - drag.lx, e.clientY - drag.ly);
      drag.lx = e.clientX;
      drag.ly = e.clientY;
      return;
    }
    yaw = shownYaw = drag.yaw - dx * 0.005;
    // From the rooftops, dragging down looks more steeply down, as in Cambridge.
    if (roof) angle = Math.min(ROOF.high, Math.max(ROOF.low, drag.angle + dy * 0.004));
    else tilt = shownTilt = Math.min(1.32, Math.max(-1.05, drag.tilt + dy * 0.004));
    ease = 0;
  });
  const up = e => {
    touches.delete(e.pointerId);
    if (touches.size < 2) pinch = null;
    if (drag && !drag.moved && e.type === "pointerup") {
      setWalking(false);
      ctx.emit("pick", {x: e.clientX, y: e.clientY});
    }
    drag = null;
  };
  el.addEventListener("pointerup", up);
  el.addEventListener("pointercancel", up);
  el.addEventListener("wheel", e => {
    e.preventDefault();
    if (ride()) return void ride().zoom(Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * 0.004));
    setWalking(false);
    const feet = Math.max(-24, Math.min(24, -e.deltaY * 0.065));
    if (roof) zoom(Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * 0.004));
    else roam(bearing(new Set(["w"]), yaw), feet);
  }, {passive: false});
  // Nearer (k > 1) or further from the walker in the Rooftops view.
  function zoom(k) {
    range = Math.min(ROOF.far, Math.max(ROOF.near, range / k));
  }

  // ---------- each frame ----------

  function frame(dt) {
    // While a ride runs the camera is the ride's (ride-panel.mjs): leave it where the last frame put it,
    // so the street block, structures, trees and tiles, which build round the camera, follow the ride
    // rather than staying where the walker boarded.
    if (ride()) return;
    if (held.has("ArrowLeft") || held.has("q")) yaw -= 1.25 * dt;
    if (held.has("ArrowRight") || held.has("e")) yaw += 1.25 * dt;
    if (held.has("ArrowLeft") || held.has("q") || held.has("ArrowRight") || held.has("e")) shownYaw = yaw;
    // Page Up looks up and Page Down looks down. From above, plus comes nearer and minus goes further.
    const nod = (held.has("PageUp") ? 1 : 0) - (held.has("PageDown") ? 1 : 0), near = (held.has("+") ? 1 : 0) - (held.has("-") ? 1 : 0);
    if (nod && roof) angle = Math.min(ROOF.high, Math.max(ROOF.low, angle - nod * 0.6 * dt));
    else if (nod) shownTilt = tilt = Math.min(1.32, Math.max(-1.05, tilt + nod * 0.6 * dt));
    if (near && roof) zoom(Math.exp(near * 1.2 * dt));
    const dir = bearing(held, yaw);
    // From the rooftops held keys cover ground three times as fast: a block a few seconds.
    if (dir) roam(dir, dt * walkRate({pace, light: ""}, 0) * (held.has("Shift") ? 3 : 1) * (roof ? 3 : 1));
    else if (auto) step(dt * rate());
    else if (gliding) {
      if (pendingTurn) step(Math.min(dt * GLIDE, pendingTurn.distance + 0.5));
      if (!pendingTurn && gliding) {
        gliding = false;
        onLine();
        turnToPath();
        place();
      }
    }
    else if (holding) step(holding * dt * walkRate({pace, light: ""}, 0));
    // The view eases round corners and after a jump; dragging sets it at once.
    const k = ease > 0 && !still?.matches ? 1 - Math.exp(-dt / Math.max(0.05, ease / 3)) : 1; // at once with reduced motion
    shownYaw += wrap(yaw - shownYaw) * k;
    shownTilt += (tilt - shownTilt) * k;
    if (Math.abs(wrap(yaw - shownYaw)) < 1e-4 && Math.abs(tilt - shownTilt) < 1e-4) ease = 0;
    const s = at(), under = footing(s);
    // Where a street comes up to a bridge in a step, the eye climbs it instead of jumping.
    eye = eye === null || Math.abs(under - eye) < 0.8 ? under : eye + (under - eye) * (1 - Math.exp(-dt * 7));
    const ground = eye;
    if (roof) {
      // Behind and above the walker, looking down at a point 15 ft over the walker's ground
      // (viewer/walk.js); never lower than 30 ft over a hill behind.
      const hor = range * Math.cos(angle), fx = Math.sin(shownYaw), fy = Math.cos(shownYaw);
      const x = s.x - fx * hor, y = s.y - fy * hor, level = ground + 15;
      const z = Math.max(level + range * Math.sin(angle), ctx.data.terrain.surface(x, y) + 30);
      camera.position.set(x, z, -y);
      camera.rotation.y = -shownYaw;
      camera.rotation.x = -Math.atan2(z - level, hor);
    } else {
      // A phone's narrow frame, on the centreline of a wide main street, is mostly asphalt: once walking,
      // keep to the right, nearer one row of fronts (eased in and out; the walked line stays on the centre,
      // and an opening view stands where views.mjs puts it until Walk or Bike starts).
      kept = kept || auto;
      const n = nav(), major = n && pos && !foot && !onTrail && ctx.phone() && innerHeight > innerWidth && ctx.data.streets.paths[pos.i]?.[2];
      // On a street drawn as proposed, in the new bike lane, or beside the road on foot (proposal.mjs).
      const lane = kept && n && pos && !foot && !onTrail ? ctx.get("proposal")?.path(s, riding) ?? null : null;
      const want = lane ?? (kept && major && (s.dx || s.dy) ? KEEP : 0);
      keep = keep === null ? want : keep + (want - keep) * (1 - Math.exp(-dt * 1.5));
      const ex = s.x + (s.dy || 0) * keep, ey = s.y - (s.dx || 0) * keep;
      const side = ctx.get("decks") && ctx.get("decks").at(ex, ey).length ? eye : eye + ctx.data.terrain.surface(ex, ey) - ctx.data.terrain.surface(s.x, s.y);
      camera.position.set(ex, side + (riding ? BIKE_EYE_HEIGHT : EYE_FT), -ey);
      camera.rotation.y = -shownYaw;
      camera.rotation.x = shownTilt;
    }
    const h = ((yaw / RAD) % 360 + 360) % 360;
    if (Math.abs(h - state.heading) > 0.05) {
      state.heading = h;
      ctx.save();
    }
  }

  return {frame, ...api};
}
