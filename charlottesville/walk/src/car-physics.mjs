// How a car moves: written here, from the textbook model of a car with two axles (the "bicycle" model), for a game. The numbers are
// chosen so that the three cars feel different. They are no record of any real car. No browser needed (tools/drive.test.mjs).
//
// Feet, seconds and radians. x is east, y north, and h runs clockwise from north. v is the speed ahead, u the speed to the right,
// and r how fast the car turns to the right. The place of a car is the middle of its model.
//
//   CARS                                         the cars by the name of their model (cars.mjs)
//   carAt(x, y, h)                               a car that stands
//   drive(car, kind, stick, dt, road) -> car     one frame. stick: {go, brake, steer, hand}, road: {ok(car), inward(car): {x, y, ahead, side}, slope(car), room(car, way), soft(car)}
//                                                soft: from 0 on pavement to 1 with all wheels on grass
//   carStick(held, pads, pad) -> stick          from the keys, the pad and the pedals, and a game controller
//   stopping(kind, v), circle(kind), pickup(kind, v)   ft to stop, ft from curb to curb, seconds to a speed: for the tests and the pull request
const G = 32.2;

/**
 * seed: which car and paint it is in cars.mjs (pick). long and wide: the body. front and rear: from the middle to the axles. pull: how hard it starts, top: its highest speed, brake: how
 * hard it stops. lock: how far the front wheels turn. grip: what the tires hold, in g, and tail: the share of that at the back.
 * lean and dip: how far the body tips, in radians for each g. nimble: how fast the wheel is turned.
 */
export const CARS = {
  hatch16: {name: "Hatchback", said: "compact hatchback", seed: 171, long: 13.9, wide: 5.9, tall: 5.3, front: 4.1, rear: 4.5, pull: 15, top: 80, brake: 29, lock: 0.56, grip: 0.95, tail: 1.02, lean: 0.045, dip: 0.035, nimble: 3.4},
  pickup94: {name: "Pickup", said: "older pickup", seed: 76, long: 16.9, wide: 6.1, tall: 6, front: 5.3, rear: 4.5, pull: 11, top: 73, brake: 22, lock: 0.53, grip: 0.78, tail: 0.9, lean: 0.065, dip: 0.05, nimble: 2.6},
  van19: {name: "Van", said: "tall delivery van", seed: 29, long: 18.3, wide: 6.7, tall: 8.7, front: 5.8, rear: 5.5, pull: 7.5, top: 66, brake: 17, lock: 0.5, grip: 0.68, tail: 1.02, lean: 0.085, dip: 0.055, nimble: 2},
};
const BACK = 15, CREEP = 1.2, HAND = 0.55, EASY = 7, FULL = 15, SLOW = 12; // ft/s in reverse; ft/s that counts as standing; grip of the back wheels under the handbrake; ft/s from which the tires slip, at which they slip fully, and up to which a hill is climbed in first gear
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), sign = v => (v < 0 ? -1 : 1);

export const carAt = (x, y, h) => ({x, y, h, v: 0, u: 0, r: 0, steer: 0, gone: 0, lean: 0, dip: 0, wait: 0, hit: 0, slide: false, held: null});

/** The side force of a tire, in g of the weight on it, for the angle between where it points and where it goes. */
const tire = (angle, grip) => -grip * Math.sin(1.45 * Math.atan(9 * angle));

/** The most that the front wheels turn at a speed: less and less, or the car would only slide straight on. */
export function most(kind, v) {
  const k = CARS[kind], hold = Math.atan((k.front + k.rear) * k.grip * G * 1.15 / Math.max(1, v * v));
  return Math.min(k.lock, hold + 0.05);
}

function step(c, k, kind, stick, dt, slope, soft = 0) {
  const q = {...c}, L = k.front + k.rear, speed = Math.abs(c.v), way = sign(c.v);
  // The wheel turns as fast as hands turn it, and back to the middle faster.
  const want = stick.steer * most(kind, speed), rate = (Math.abs(want) < Math.abs(c.steer) ? 1.7 : 1) * k.nimble * k.lock;
  q.steer += clamp(want - c.steer, -rate * dt, rate * dt);
  // Pedals. The brake stops the car, and once it stands, held on, it backs up. The other pedal does the same the other way round.
  let a = 0, braking = false;
  const back = stick.brake > 0 && !stick.go && c.v <= CREEP && c.wait > 0.25;
  if (stick.go > 0 && !stick.brake) c.v < -CREEP ? (braking = true, a = k.brake * stick.go) : a = k.pull * stick.go * (1 - (Math.max(0, c.v) / k.top) ** 2);
  else if (back) a = -k.pull * 0.6 * stick.brake * (1 - Math.min(1, Math.abs(Math.min(0, c.v)) / BACK) ** 2);
  else if (stick.brake > 0) (braking = true, a = -way * k.brake * stick.brake);
  else a = -way * (3 + 0.0016 * speed * speed); // it rolls out
  q.wait = stick.brake > 0 && !stick.go && speed < CREEP ? c.wait + dt : c.v < -CREEP && stick.brake > 0 && !stick.go ? c.wait : 0;
  if (stick.hand) (braking = true, a = -way * Math.max(Math.abs(braking ? a : 0), k.grip * G * HAND));
  const grip = k.grip * (1 - 0.3 * soft), held = grip * G;
  if (soft && !braking) a = a * (1 - 0.2 * soft) - (speed > 0.3 ? way : 0) * soft * k.pull * (0.1 + speed / 60); // grass is slow: about 25 mph at most
  // In first gear it gets up any hill that the tires hold on, slowly.
  const going = back ? -1 : stick.go > 0 && !braking ? 1 : 0;
  if (going && slope * going > 0 && speed < SLOW) a += going * slope * going * G * 1.1 * (1 - speed / SLOW);
  a = clamp(a, -held, held);
  const idle = !stick.go && !back;
  if (!(idle && speed < CREEP)) a -= slope * G; // a car at rest keeps its place on a hill
  let v = c.v + (a + c.u * c.r) * dt;
  if ((braking || idle) && v * way < 0) v = 0; // brakes do not push
  if (idle && Math.abs(v) < 0.3) v = 0;
  // Slowly the wheels roll where they point. Faster, each axle has a tire that holds only so much.
  const roll = {r: v * Math.tan(q.steer) / L, u: v * Math.tan(q.steer) / L * k.rear};
  let {u, r} = roll;
  const slip = clamp((speed - EASY) / (FULL - EASY), 0, 1);
  q.slide = false;
  if (slip > 0) {
    const used = Math.min(0.95, Math.abs(a) / held), left = Math.sqrt(1 - used * used * 0.8);
    const af = Math.atan2(c.u + k.front * c.r, speed) - q.steer * way, ar = Math.atan2(c.u - k.rear * c.r, speed);
    const ff = tire(af, grip) * left * G * k.rear / L, fr = tire(ar, grip * k.tail * (stick.hand ? HAND : 1)) * left * G * k.front / L;
    const su = c.u + (ff + fr - v * c.r) * dt, sr = (c.r + (k.front * ff - k.rear * fr) / (k.front * k.rear * 1.15) * dt) * Math.exp(-0.35 * dt);
    u += (su - u) * slip;
    r += (sr - r) * slip;
    q.slide = Math.abs(ar) > 0.16;
  }
  Object.assign(q, {v, u, r, h: c.h + r * dt});
  const s = Math.sin(q.h), o = Math.cos(q.h);
  q.x += (s * v + o * u) * dt;
  q.y += (o * v - s * u) * dt;
  q.gone += v * dt;
  // The body leans out of a bend, and dips when it brakes.
  const ease = 1 - Math.exp(-7 * dt), side = clamp(v * r / G, -1, 1);
  q.lean += (side * k.lean - c.lean) * ease;
  q.dip += (clamp((v - c.v) / dt / G, -1, 1) * k.dip - c.dip) * ease;
  return q;
}

/** What the hands and feet do: keys, the pad and the pedals, and a game controller together. */
export function carStick(held, pads = {}, pad = null) {
  const has = k => (held.has(k) ? 1 : 0), dead = v => (Math.abs(v ?? 0) < 0.14 ? 0 : v), press = i => pad?.buttons?.[i]?.value || 0;
  return {
    go: clamp(has("go") + (pads.go ? 1 : 0) + press(7), 0, 1),
    brake: clamp(has("brake") + (pads.brake ? 1 : 0) + press(6), 0, 1),
    steer: clamp(has("right") - has("left") + (pads.steer || 0) + dead(pad?.axes?.[0]), -1, 1),
    hand: !!(has("hand") || press(0)),
  };
}

export function drive(c, kind, stick, dt, road) {
  const k = CARS[kind], n = Math.max(1, Math.ceil(dt * 120)), t = dt / n;
  let s = {go: 0, brake: 0, steer: 0, hand: false, ...stick};
  c = {...c, hit: 0, held: null};
  const soft = road.soft?.(c) ?? 0;
  for (let i = 0; i < n; i++) {
    // Somebody or another car in the way: the car brakes by itself, in time, and stands until they have gone.
    const way = Math.abs(c.v) > 0.05 ? sign(c.v) : s.brake && !s.go ? -1 : 1, free = road.room?.(c, way) ?? null;
    let by = s;
    if (free?.under) return {...c, v: 0, u: 0, r: 0, held: free.what}; // somebody touches the car: it stays until they have walked off
    if (free) {
      const fast = Math.sqrt(2 * k.brake * 0.75 * Math.max(0, free.ft));
      if (Math.abs(c.v) >= fast - 1 || free.ft <= 0) {
        c.held = free.what;
        by = way > 0 ? {...s, go: 0, brake: c.v > fast || free.ft <= 0 ? 1 : 0} : {...s, brake: 0, go: c.v < -fast || free.ft <= 0 ? 1 : 0};
        if (free.ft <= 0 && Math.abs(c.v) < CREEP) by = {...s, go: 0, brake: 0}, c = {...c, v: 0, u: 0, r: 0};
      }
    }
    const q = step(c, k, kind, by, t, road.slope?.(c) ?? 0, soft);
    if (q.held = c.held, way > 0 && by.brake && q.v < 0 && free) q.v = 0;
    c = road.ok(q) ? q : along(c, q, k, road, i === n - 1);
  }
  return c;
}

/** Against a wall or another thing: off it a little, turned along it, and slower. Straight on, the car stands. `last`: the last step of a frame, in which it looks for any way out. */
function along(c, q, k, road, last) {
  const s = Math.sin(q.h), o = Math.cos(q.h), push = road.inward(q), way = sign(q.v);
  // Away from it: where the turn of the wheel would swing a corner into something, the car goes straight.
  const on = (q.x - c.x) * Math.sin(c.h) + (q.y - c.y) * Math.cos(c.h), straight = {...q, x: c.x + Math.sin(c.h) * on, y: c.y + Math.cos(c.h) * on, h: c.h, u: 0, r: 0, hit: c.hit};
  if (Math.abs(on) > 1e-5 && (!push || push.ahead * way <= 0) && road.ok(straight)) return straight;
  if (push) {
    const {x, y, ahead} = push, wx = s * q.v + o * q.u, wy = o * q.v - s * q.u, into = Math.min(0, wx * x + wy * y), all = Math.hypot(wx, wy) || 1;
    if (into / all > -0.8) for (const off of [0.05, 0.15, 0.4]) {
      const right = x * o - y * s, turn = sign(ahead) * right * Math.min(0.03, Math.max(0.012, off * 0.12)), vx = (wx - x * into) * (1 + 0.5 * into / all), vy = (wy - y * into) * (1 + 0.5 * into / all);
      const t = {...q, x: c.x + (q.x - c.x) - x * into * 0.008 + x * off, y: c.y + (q.y - c.y) - y * into * 0.008 + y * off, h: q.h + turn};
      if (!road.ok(t)) continue;
      const a = Math.sin(t.h), b = Math.cos(t.h);
      return {...t, v: a * vx + b * vy, u: 0, r: 0, hit: Math.max(c.hit, -into)};
    }
    // One corner caught, the rest free: the car works its way round it, slowly.
    if (push.side) for (const off of [0.06, 0.15]) {
      const to = -sign(push.side), t = {...q, x: c.x + o * to * off, y: c.y - s * to * off, h: c.h + to * sign(ahead) * 0.01};
      if (road.ok(t)) return {...t, v: clamp(q.v, -5, 5), u: 0, r: 0, hit: Math.max(c.hit, -into)};
    }
  }
  const stands = {...c, v: 0, u: 0, r: 0, steer: q.steer, wait: q.wait, hit: Math.max(c.hit, Math.abs(c.v)), lean: q.lean, dip: q.dip};
  if (!last || Math.abs(c.v) > 2) return stands;
  // Between two things: a little to whichever side, or round, leads on the way it wants to go.
  let best = null;
  for (const far of [0.07, 0.25]) for (const [f, r] of [[1, 0], [0.8, 0.6], [0.8, -0.6], [0.3, 0.95], [0.3, -0.95]]) for (const turn of [0, 0.012, -0.012, 0.04, -0.04]) {
    const a = f * way * far, b = r * far, t = {...stands, x: c.x + Math.sin(c.h) * a + Math.cos(c.h) * b, y: c.y + Math.cos(c.h) * a - Math.sin(c.h) * b, h: c.h + turn}, good = f - Math.abs(turn) * 5 - far;
    if (!(best?.good >= good) && road.ok(t)) best = {t, good};
  }
  return best ? {...best.t, v: way * 1.5} : stands;
}

// ---------- what the three cars do, measured ----------

const OPEN = {ok: () => true, inward: () => null};
export function stopping(kind, v) {
  let c = {...carAt(0, 0, 0), v};
  while (c.v > 0) c = drive(c, kind, {brake: 1}, 1 / 60, OPEN);
  return c.y;
}
export function pickup(kind, v) {
  let c = carAt(0, 0, 0), t = 0;
  for (; c.v < v && t < 60; t += 1 / 60) c = drive(c, kind, {go: 1}, 1 / 60, OPEN);
  return t;
}
/** From curb to curb, at walking speed with the wheel all the way round: what the outer front wheel draws. */
export function circle(kind) {
  let c = {...carAt(0, 0, 0), v: 5}, x0 = Infinity, x1 = -Infinity;
  const k = CARS[kind];
  for (let t = 0; t < 60; t += 1 / 60) {
    c = {...drive(c, kind, {go: 0.12, steer: 1}, 1 / 60, OPEN), v: 5};
    const x = c.x + Math.sin(c.h) * k.front - Math.cos(c.h) * k.wide / 2;
    if (t > 5) (x0 = Math.min(x0, x), x1 = Math.max(x1, x));
  }
  return x1 - x0;
}
