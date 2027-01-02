// The car to drive: how it speeds up, stops, turns, backs up, skids and slides along a curb, and what it keeps away from: node --test tools/drive.test.mjs
import assert from "node:assert/strict";
import {test} from "node:test";
import {CARS, carAt, carStick, circle, drive, most, pickup, stopping} from "../charlottesville/walk/src/car-physics.mjs";
import {squeal, turns} from "../charlottesville/walk/src/car-sound.mjs";
import {areas, gapTo, yields} from "../charlottesville/walk/src/car-road.mjs";
import {clash, goRound} from "../charlottesville/walk/src/life-streets.mjs";

const KINDS = Object.keys(CARS), MPH = 22 / 15, open = {ok: () => true, inward: () => null};
const go = (c, kind, stick, secs, road = open, each) => {
  for (let t = 0; t < secs; t += 1 / 60) {
    c = drive(c, kind, stick, 1 / 60, road);
    each?.(c);
  }
  return c;
};
/** Pavement from 20 ft west to 20 ft east, without end to the north and south. */
const street = kind => {
  const {long, wide} = CARS[kind], rim = c => [-1, -0.5, 0, 0.5, 1].flatMap(f => [-1, 1].map(w => [f * long / 2, w * wide / 2])).map(([a, b]) => [c.x + Math.sin(c.h) * a + Math.cos(c.h) * b, a, b]);
  const out = c => rim(c).filter(([x]) => Math.abs(x) > 20);
  return {ok: c => !out(c).length, inward(c) {
    const o = out(c);
    return o.length ? {x: -Math.sign(o[0][0]), y: 0, ahead: o.reduce((s, [, a]) => s + a, 0) / o.length, side: o.some(p => p[2] > 0) - o.some(p => p[2] < 0)} : null;
  }};
};

test("the three cars differ: pick-up, stopping and turning", () => {
  const now = KINDS.map(k => [pickup(k, 30 * MPH), stopping(k, 30 * MPH), circle(k)]);
  for (let n = 0; n < 3; n++) for (let k = 1; k < 3; k++) assert.ok(now[k][n] > now[k - 1][n] * 1.12, JSON.stringify(now));
  for (const [secs, ft, round] of now) assert.ok(secs > 2 && secs < 9 && ft > 25 && ft < 70 && round > 32 && round < 60, JSON.stringify(now));
});

test("the brake stops the car, and held on it backs up, slowly", () => {
  for (const kind of KINDS) {
    const c = go({...carAt(0, 0, 0), v: 40}, kind, {brake: 1}, 12);
    assert.ok(c.v < -6 && c.v > -16, `${kind}: ${c.v}`);
    const on = go({...carAt(0, 0, 0), v: 40}, kind, {brake: 1}, stopping(kind, 40) / 20 + 0.2);
    assert.ok(on.v >= -1.5, `${kind} backs up at once: ${on.v}`);
    assert.ok(go(c, kind, {go: 1}, 4).v > 5); // and the other pedal drives on
  }
});

test("it stays where it stands, on a hill too, and rolls out", () => {
  const hill = {...open, slope: () => 0.12};
  for (const kind of KINDS) {
    const c = go(carAt(5, 5, 1), kind, {}, 5, hill);
    assert.deepEqual([c.x, c.y, c.h, c.v], [5, 5, 1, 0]);
    assert.equal(go({...carAt(0, 0, 0), v: 30}, kind, {}, 20).v, 0);
  }
  assert.ok(go(carAt(0, 0, 0), "van19", {go: 1}, 6, hill).v < go(carAt(0, 0, 0), "van19", {go: 1}, 6).v - 3); // slower uphill
});

test("grass is slow, and a steep hill stops no car at its foot", () => {
  const grass = {...open, soft: () => 1}, hill = {...open, slope: () => 0.35}, bank = {...open, slope: () => 0.6, soft: () => 1};
  for (const kind of KINDS) {
    const on = go(carAt(0, 0, 0), kind, {go: 1}, 12, grass).v, road = go(carAt(0, 0, 0), kind, {go: 1}, 12).v;
    assert.ok(on > 15 * MPH && on < 32 * MPH && on < road * 0.75, `${kind}: ${on / MPH} mph on grass, ${road / MPH} on the road`);
    const up = go(carAt(0, 0, 0), kind, {go: 1}, 4, hill);
    assert.ok(up.y > 3 && up.v < go(carAt(0, 0, 0), kind, {go: 1}, 4).v * 0.7, `${kind}: ${up.y} ft up a steep hill`);
    assert.ok(go(carAt(0, 0, 0), kind, {go: 1}, 4, bank).v < 8, kind + " races up a bank");
    assert.ok(go(carAt(0, 0, 0), kind, {brake: 1}, 4, bank).y < -3, kind + " does not back down a bank");
  }
});

test("between two walls it gets out the way it came, however the wheel is turned", () => {
  // A gap 0.5 ft wider than the car, closed in front. A turn on the spot would swing a corner into a wall.
  for (const kind of KINDS) for (const steer of [0, 1, -1]) {
    const {long, wide} = CARS[kind], half = wide / 2 + 0.25, out = c => [-1, -0.5, 0, 0.5, 1].flatMap(f => [-1, 1].map(w => [c.x + Math.sin(c.h) * f * long / 2 + Math.cos(c.h) * w * wide / 2, c.y + Math.cos(c.h) * f * long / 2 - Math.sin(c.h) * w * wide / 2])).filter(([x, y]) => y > 30 || y > 0 && Math.abs(x) > half);
    const gap = {ok: c => !out(c).length, inward: c => { const o = out(c); return o.length ? {x: -Math.sign(o[0][0]) || 1, y: 0, ahead: 1, side: 0} : null; }};
    const c = go(carAt(0, 30 - long / 2 - 0.1, 0), kind, {brake: 1, steer}, 4, gap);
    assert.ok(c.y < 30 - long / 2 - 3, `${kind} ${steer}: ${c.y}`);
  }
});

test("the engine turns faster with speed and with the pedal, and the tires are quiet on a calm drive", () => {
  for (const kind of KINDS) {
    assert.ok(turns(kind, 0, 0).rpm < 900 && turns(kind, 14, 1).rpm > 2000);
    for (let v = 0; v < 90; v += 3) { const {rpm, gear} = turns(kind, v, 1); assert.ok(rpm > 700 && rpm < 5200 && gear >= turns(kind, Math.max(0, v - 3), 1).gear, `${kind} ${v}: ${rpm} ${gear}`); }
    assert.equal(squeal({v: 30, r: 0.1, slide: false}, kind, {}), 0);
    assert.ok(squeal({v: 30, r: 0.1, slide: true}, kind, {}) > 0.5);
  }
});

test("steering is calmer at speed, and the handbrake lets the back go", () => {
  for (const kind of KINDS) {
    assert.ok(most(kind, 80) < most(kind, 10) / 4);
    let slid = false;
    go({...carAt(0, 0, 0), v: 45}, kind, {go: 0.4, steer: 1}, 3, open, c => { slid ||= c.slide; assert.ok(Math.abs(c.u) < 20 && Number.isFinite(c.x)); });
    if (kind !== "pickup94") assert.ok(!slid, kind + " skids without the handbrake"); // the back of a pickup is light
    slid = false;
    go({...carAt(0, 0, 0), v: 45}, kind, {steer: 1, hand: true}, 2, open, c => (slid ||= c.slide));
    assert.ok(slid, kind + " does not skid with it");
    const c = go({...carAt(0, 0, 0), v: 30}, kind, {steer: 1}, 0.8);
    assert.ok(c.h > 0.1 && c.x > 0, kind + " does not turn right"); // to the right is to the east when driving north
  }
});

test("a curb holds the car: it slides along, and stands when it drives straight at it", () => {
  for (const kind of KINDS) for (const fps of [60, 15, 4]) {
    const road = street(kind), run = (h, v) => {
      let c = {...carAt(6, 0, h), v};
      for (let t = 0; t < 4; t += 1 / fps) (c = drive(c, kind, {go: 1}, 1 / fps, road)), assert.ok(road.ok(c), `${kind} leaves the street`);
      return c;
    };
    const along = run(0.3, 30), into = run(Math.PI / 2, 30);
    assert.ok(along.y > 50 && along.v > 15, `${kind} sticks to the curb: ${JSON.stringify(along)}`);
    assert.ok(into.v < 2 && Math.abs(into.y) < 4, `${kind} goes through the curb: ${JSON.stringify(into)}`);
    const out = go(into, kind, {brake: 1}, 2.5, road);
    assert.ok(out.x < into.x - 3, kind + " cannot back away from the curb");
  }
});

test("it brakes by itself for what is ahead, at any speed and any rate of frames", () => {
  for (const kind of KINDS) for (const v of [15, 45, 90]) for (const fps of [60, 10]) {
    const at = 300, road = {...open, room: c => ({ft: at - c.y, what: "person"})};
    let c = {...carAt(0, 0, 0), v: Math.min(v, CARS[kind].top)};
    for (let t = 0; t < 30; t += 1 / fps) c = drive(c, kind, {go: 1}, 1 / fps, road);
    assert.ok(c.y < at + 0.6 && c.y > at - 25 && c.v === 0 && c.held === "person", `${kind} from ${v}: ${JSON.stringify(c)}`);
  }
});

test("two bodies touch, or not", () => {
  const car = {x: 0, y: 0, h: 0, half: 7, wide: 3}, at = (x, y, h = 0) => ({...car, x, y, h});
  assert.ok(clash(car, at(5, 0)) && !clash(car, at(6.5, 0)) && clash(car, at(0, 13)) && !clash(car, at(0, 14.5)));
  assert.ok(clash(car, at(9, 0, Math.PI / 2)) && !clash(car, at(10.5, 0, Math.PI / 2)));
  assert.ok(clash(car, at(6.5, 0), 1)); // with room round it
  assert.ok(!clash(car, at(9, 12, Math.PI / 4))); // near, but one stands across the corner of the other
});

test("the middle of a wide place is inside it, and an island in it is not", () => {
  const inside = areas([[[0, 0, 4000, 0, 4000, 4000, 0, 4000], [1000, 1000, 1500, 1000, 1500, 1500, 1000, 1500]]]);
  assert.ok(inside(200, 200) && inside(5, 5) && !inside(125, 125) && !inside(-5, 200) && !inside(405, 200));
});

test("keys, the pad, the pedals and a controller", () => {
  assert.deepEqual(carStick(new Set(["go", "left"])), {go: 1, brake: 0, steer: -1, hand: false});
  assert.deepEqual(carStick(new Set(), {steer: 0.5, brake: true}), {go: 0, brake: 1, steer: 0.5, hand: false});
  const buttons = Array.from({length: 8}, () => ({value: 0}));
  buttons[7] = {value: 0.6};
  buttons[0] = {value: 1};
  assert.deepEqual(carStick(new Set(), {}, {axes: [0.1, 0], buttons}), {go: 0.6, brake: 0, steer: 0, hand: true}); // a stick that does not rest quite in the middle
});

/** A wide open place with people in it: each {x, y, vx, vy} walks on, and `people` is what the car sees. */
const square = (kind, people) => {
  const k = CARS[kind], body = c => ({x: c.x, y: c.y, h: c.h, half: k.long / 2, wide: k.wide / 2});
  return {body, ok: c => !people.some(p => gapTo(body(c), p.x, p.y) < 0.8), inward: () => null,
    room: (c, way) => yields(body(c), people, way, c.v, Math.tan(c.steer) / (k.front + k.rear), c.v * c.v / (1.2 * k.brake) + 12)};
};
const person = (x, y, vx = 0, vy = 0) => ({x, y, vx, vy, road: true});

test("nobody is run over: people before, behind, beside and at the corners of each car, standing or walking, whichever way it goes", () => {
  let moved = 0, tried = 0;
  for (const kind of KINDS) for (const stick of [{go: 1}, {brake: 1}]) for (const steer of [-1, 0, 1]) for (const [vx, vy] of [[0, 0], [4.3, 0], [-4.3, 0], [0, 4.3], [0, -4.3], [3, -3]])
    for (let a = 0; a < 16; a++) for (const gap of [1.3, 4, 12]) {
      const {long, wide} = CARS[kind], people = [], road = square(kind, people), dx = Math.sin(a * Math.PI / 8), dy = Math.cos(a * Math.PI / 8);
      // Out from the middle of the car this way, as far as `gap` ft off it.
      let r = 0;
      while (gapTo(road.body(carAt(0, 0, 0)), dx * r, dy * r) < gap) r += 0.1;
      const p = person(dx * r, dy * r, vx, vy);
      people.push(p);
      let c = carAt(0, 0, 0);
      for (let t = 0; t < 4; t += 1 / 20) {
        // People do not walk into a car either (goRound, in the walk): here they wait.
        const body = road.body(c), x = p.x + vx / 20, y = p.y + vy / 20, now = gapTo(body, p.x, p.y), on = gapTo(body, x, y);
        if (on > 1.2 || on >= now) (p.x = x), (p.y = y), (p.vx = vx), (p.vy = vy);
        else p.vx = p.vy = 0;
        c = drive(c, kind, {...stick, steer}, 1 / 20, road);
        assert.ok(gapTo(road.body(c), p.x, p.y) > 0.75, `${kind} ${JSON.stringify(stick)} steer ${steer}, somebody at ${a * 22.5} degrees, ${gap} ft off, who walks ${vx}, ${vy}: ${JSON.stringify(c)}`);
      }
      tried++;
      if (Math.hypot(c.x, c.y) > 20) moved++;
      assert.ok(long > wide);
    }
  assert.ok(moved > tried / 3, `${moved} of ${tried} drives got anywhere`); // the car does not simply stay
});

test("a car with somebody under it or touching it does not move at all, and goes on when they have left", () => {
  for (const kind of KINDS) for (const stick of [{go: 1}, {brake: 1}, {go: 1, steer: 1}, {brake: 1, steer: -1}]) for (const [f, r] of [[0, 0], [0.9, 0], [-0.9, 0], [0, 0.9], [0.5, -1.15], [-1.05, 0.5]]) for (const v of [0, 6, -6]) {
    const k = CARS[kind], people = [person(r * k.wide / 2, f * k.long / 2)], road = square(kind, people), from = {...carAt(0, 0, 0), v};
    const c = go(from, kind, stick, 8, road);
    assert.deepEqual([c.x, c.y, c.h, c.v, c.held], [0, 0, 0, 0, "person"], `${kind} ${JSON.stringify(stick)}, somebody at ${f}, ${r}`);
    people.length = 0;
    assert.ok(Math.hypot(go(c, kind, stick, 4, road).x, go(c, kind, stick, 4, road).y) > 8, kind + " does not go on");
  }
});

test("people walk round a car that stands in their way, and out from under it", () => {
  for (const kind of KINDS) for (const h of [0, 0.7, 2.2]) for (let a = 0; a < 16; a++) {
    const k = CARS[kind], half = [k.long / 2, k.wide / 2], c = {x: 50, y: -20, h}, body = {...c, half: half[0], wide: half[1]}, ux = Math.sin(a * Math.PI / 8), uy = Math.cos(a * Math.PI / 8);
    for (const start of [20, 1]) {
      const to = {x: c.x + ux * 20, y: c.y + uy * 20};
      let p = {x: c.x - ux * start, y: c.y - uy * start}, turn = 0, n = 0;
      for (; Math.hypot(to.x - p.x, to.y - p.y) > 0.2 && n < 900; n++) {
        const d = Math.hypot(to.x - p.x, to.y - p.y), s = 4 / 30, on = {x: p.x + (to.x - p.x) * s / d, y: p.y + (to.y - p.y) * s / d}, now = gapTo(body, p.x, p.y), then = gapTo(body, on.x, on.y);
        if (now < 0.9 && then < now + 0.001 || then < 1.2 && then < now - 0.001) ({turn, ...p} = goRound(c, half, p, on, s, turn));
        else p = on;
        assert.ok(start === 1 && n < 60 || gapTo(body, p.x, p.y) > 0.85, `${kind} at ${h}, from ${a}: too near the car`);
      }
      assert.ok(n < 900, `${kind} at ${h}, from ${a}: they do not get past it`);
    }
  }
});

test("a car that moves stops on the spot for somebody who would be under it in a moment", () => {
  const me = {x: 0, y: 0, h: 0, half: 9, wide: 3.3};
  assert.ok(yields(me, [person(0, -10, 0, 0)], -1, -7, 0, 10).under); // backing toward somebody close behind
  assert.ok(!yields(me, [person(0, -10, 0, 0)], 1, 7, 0, 10)?.under); // and driving away from them
  assert.ok(yields(me, [person(4.4, 0, -4.3, 0)], 1, 7, 0, 10).under); // somebody steps against its side
  assert.ok(!yields(me, [person(4.4, 0, -4.3, 0)], 1, 0, 0, 10)?.under); // a car that stands may still creep off
});
