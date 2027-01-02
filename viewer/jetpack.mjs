// From Open Brookline (MIT, viewer/OPEN-BROOKLINE-LICENSE), commit 9f5bb56: stepJet in src/ride.ts and slide in src/footprints.ts.
// How it flies is theirs: thrust, drag, hover, the walk on a roof, the fall off its edge, and the drop back to the street.
// Changed here: feet in place of meters, no keys (a stick comes in), and the city answers through body(x, y) -> column(z), which knows
// bridges, piers, water and roofs that slope (charlottesville/walk/src/air.mjs). Long steps are cut short, so that no thin wall is jumped over.
//
// Positions are local east and north feet, z is the height of the feet, and heading runs clockwise from grid north, in radians.
export const HIGH = 600, FLY = 42, FAST = 88, WALK = 8.2, LEAP = 16; // ft over the ground at most, and ft a second (88 is 60 mph)
const G = 32.2, CLIMB = 30, CLIMB_FAST = 46, SINK = 26, DROP = 72, STEP = 2, REACH = 0.9, OVER_WATER = 3;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export const suit = (x, y, z, heading) => ({x, y, z, vx: 0, vy: 0, vz: 0, heading, landed: true, falling: false, dropping: false, bumped: false, capped: false});

/** One frame of any length, in short steps. What a step tells of water holds for the whole frame, or a slow screen would never hear of it. */
export function flyFrame(was, stick, dt, body) {
  const n = Math.max(1, Math.ceil(dt / 0.034));
  let d = was, wet = false;
  for (let k = 0; k < n; k++) (d = flyJet(d, stick, dt / n, body)), (wet ||= d.wet);
  return {...d, wet};
}

/**
 * One step. stick: {ahead, side, turn, lift} from -1 to 1, fast and drop.
 * body(x, y) gives {land, column(z)}, and column {floor, ceiling, over, solid, wet} for a person whose feet are at z: `over` is how far
 * a roof or wall beside them stands above a step they could take. Nobody stands on water: on foot one stops at the bank, and the pack holds one over it.
 */
export function flyJet(was, stick, dt, body) {
  const d = {...was, bumped: false, capped: false, wet: false}, {ahead, side, lift, fast} = stick;
  d.heading += 1.6 * stick.turn * dt;
  const s = Math.sin(d.heading), c = Math.cos(d.heading), far = Math.hypot(ahead, side), k = far > 1 ? 1 / far : 1;
  const ix = (s * ahead + c * side) * k, iy = (c * ahead - s * side) * k, going = far > 0;
  if (stick.drop && !d.landed) d.dropping = true;
  if (d.landed) {
    const ease = Math.exp(-13 * dt);
    d.vx *= ease;
    d.vy *= ease;
    if (lift > 0) Object.assign(d, {landed: false, falling: false, dropping: false, vz: LEAP});
    else if (going) [d.vx, d.vy] = [ix * WALK, iy * WALK];
  } else {
    const top = fast ? FAST : FLY, a = Math.min(1, (going ? 2.2 : d.falling ? 0.3 : 1.4) * dt);
    d.vx += (ix * top - d.vx) * a;
    d.vy += (iy * top - d.vy) * a;
    if (lift) d.falling = d.dropping = false; // the pack catches a fall, and stops a drop
    if (d.falling && !d.dropping) d.vz = Math.max(-120, d.vz - G * dt);
    else {
      const want = d.dropping ? -DROP : lift > 0 ? lift * (fast ? CLIMB_FAST : CLIMB) : lift * (fast ? CLIMB_FAST : SINK);
      if (d.dropping) {
        const slow = Math.exp(-2.4 * dt);
        d.vx *= slow;
        d.vy *= slow;
      }
      d.vz += (want - d.vz) * Math.min(1, (d.dropping ? 3 : 2.5) * dt);
    }
  }
  // Along the ground plan, in short pieces. Buildings are solid below their roofs, and one slides along a wall.
  const n = Math.max(1, Math.ceil(Math.hypot(d.vx, d.vy) * dt / REACH));
  for (let i = 0; i < n; i++) {
    const mx = d.vx * dt / n, my = d.vy * dt / n, here = body(d.x, d.y).column(d.z);
    const shut = (x, y) => {
      const a = body(x, y).column(d.z);
      if (d.landed && a.wet && !here.wet) return d.wet = true;
      if (a.solid && !here.solid || a.floor > d.z + STEP || a.ceiling < d.z - 0.3 && a.ceiling < here.ceiling) return true;
      return a.over > Math.max(0, here.over) + 0.02; // one who already stands on a steep roof may walk down it, not up
    };
    if (!shut(d.x + mx, d.y + my)) {
      d.x += mx;
      d.y += my;
    } else {
      d.bumped = true;
      if (!shut(d.x + mx, d.y)) d.x += mx;
      else if (!shut(d.x, d.y + my)) d.y += my;
      else {
        d.vx = d.vy = 0;
        break;
      }
    }
    // Small steps down are followed: slopes, curbs, a roof that falls. At a bigger one there is nothing underfoot.
    if (d.landed) {
      const {floor} = body(d.x, d.y).column(d.z);
      if (floor < d.z - STEP) Object.assign(d, {landed: false, falling: true, vz: 0});
      else d.z = floor;
    } else {
      const {floor} = body(d.x, d.y).column(d.z);
      if (floor > d.z) d.z = floor; // over a low curb or the rise of a roof
    }
  }
  if (d.bumped) {
    const slow = Math.exp(-15 * dt);
    d.vx *= slow;
    d.vy *= slow;
  }
  if (d.landed) return d;
  const place = body(d.x, d.y), {floor, ceiling, wet} = place.column(d.z), high = place.land + HIGH;
  d.z += d.vz * dt;
  if (d.z > ceiling) {
    d.z = Math.max(floor, ceiling);
    d.vz = Math.min(0, d.vz);
  }
  if (d.z > high) {
    d.z = high;
    d.vz = Math.min(0, d.vz);
    d.capped = true;
  }
  if (wet && d.z < floor + OVER_WATER) {
    Object.assign(d, {z: Math.max(d.z, floor + 0.5), vz: Math.max(d.vz, 3), falling: false, dropping: false, wet: was.dropping || was.falling || lift < 0});
    return d;
  }
  if (d.z <= floor) {
    d.z = floor;
    if (d.vz <= 1.6) Object.assign(d, {landed: true, falling: false, dropping: false, vz: 0});
  }
  return d;
}

/** The stick from held keys, a touch pad {stick: [x, y], up, down} and a game controller. */
export function jetStick(held, pads = {}, pad = null) {
  const has = k => (held.has(k) ? 1 : 0), dead = v => (Math.abs(v ?? 0) < 0.14 ? 0 : v), press = i => pad?.buttons?.[i]?.value || 0;
  const [px, py] = pads.stick || [0, 0];
  return {
    ahead: clamp(has("ahead") - has("back") - py - dead(pad?.axes[1]), -1, 1),
    side: clamp(has("right") - has("left") + dead(pad?.axes[0]), -1, 1),
    turn: clamp(has("turnRight") - has("turnLeft") + px + dead(pad?.axes[2]), -1, 1),
    lift: clamp(has("up") + (pads.up ? 1 : 0) + Math.max(press(0), press(7)) - has("down") - (pads.down ? 1 : 0) - Math.max(press(1), press(6)), -1, 1),
    fast: !!(held.has("fast") || pads.stick?.fast || press(5) || press(10)),
    drop: false,
  };
}
