// The jet pack climbs, hovers, lands, walks on roofs, falls and slides along walls: node --test tools/jetpack.test.mjs
// The flying itself is Open Brookline's (viewer/jetpack.mjs, MIT).
import assert from "node:assert/strict";
import {test} from "node:test";
import {FAST, FLY, HIGH, WALK, flyFrame, flyJet, jetStick, suit} from "../viewer/jetpack.mjs";
import {HURRY_S, flyWords, hurry} from "../charlottesville/walk/src/flykeys.mjs";
import {footing, railAt} from "../charlottesville/walk/src/air.mjs";

const idle = jetStick(new Set()), close = (a, b, by) => assert.ok(Math.abs(a - b) < by, `${a} is not near ${b}`);
// A city as air.mjs gives it. roof(x, y) is the height of what stands there, and its rim is the highest within 1.2 ft.
const city = ({land = 10, decks = [], roof = () => -Infinity} = {}) => (x, y) => {
  let rim = -Infinity;
  for (let k = 0; k < 8; k++) rim = Math.max(rim, roof(x + 1.2 * Math.cos(k * Math.PI / 4), y + 1.2 * Math.sin(k * Math.PI / 4)));
  return {land, column: z => footing(land, decks, roof(x, y), rim, z)};
};
const open = city(), block = city({roof: (x, y) => (y > 30 && y < 90 && Math.abs(x) < 40 ? 50 : -Infinity)}); // north of the start stands a building 40 ft high
const gable = city({roof: (x, y) => (y > 30 && y < 90 && Math.abs(x) < 40 ? 60 - Math.abs(y - 60) * 0.6 : -Infinity)});
const fly = (d, stick, secs, body = open, each) => {
  for (let t = 0; t < secs; t += 1 / 60) {
    d = flyJet(d, {...idle, ...stick}, 1 / 60, body);
    each?.(d);
  }
  return d;
};
const over = (x, y, z) => ({...suit(x, y, z, 0), landed: false});

test("Space climbs, and let go one hovers", () => {
  const up = fly(suit(0, 0, 10, 0), {lift: 1}, 3), still = fly(up, {}, 3);
  assert.ok(up.z > 60 && !up.landed);
  close(still.vz, 0, 0.1);
  close(fly(still, {}, 5).z, still.z, 0.1);
});

test("Shift goes faster, and no stick goes faster than that", () => {
  const speed = (stick) => { const d = fly(over(0, 0, 200), stick, 6); return Math.hypot(d.vx, d.vy); };
  close(speed({ahead: 1}), FLY, 0.5);
  close(speed({ahead: 1, fast: true}), FAST, 0.5);
  close(speed({ahead: 1, side: 1, fast: true}), FAST, 0.5); // both at once is no faster
});

test("it stops 600 ft over the ground", () => {
  let most = 0, capped = false;
  fly(over(0, 0, 500), {lift: 1, fast: true}, 10, open, d => { most = Math.max(most, d.z); capped ||= d.capped; });
  assert.equal(most, 10 + HIGH);
  assert.ok(capped);
});

test("one lands on the ground and on a roof, and walks there", () => {
  const ground = fly(over(0, 0, 40), {lift: -1}, 5), roof = fly(over(0, 60, 80), {lift: -1}, 5, block);
  assert.deepEqual([ground.landed, ground.z, roof.landed, roof.z], [true, 10, true, 50]);
  const on = fly(roof, {side: 1}, 2, block);
  assert.ok(on.landed && on.z === 50);
  close(on.x, 2 * WALK, 0.6);
});

test("on a gable the feet stay on the slope", () => {
  const top = fly(over(0, 60, 80), {lift: -1}, 5, gable);
  close(top.z, 60, 0.01);
  let steps = 0;
  const low = fly(top, {ahead: 1}, 2, gable, d => { steps++; assert.ok(d.landed); close(d.z, 60 - Math.abs(d.y - 60) * 0.6, 0.01); });
  assert.ok(steps > 100 && low.z < 52);
  // And up again.
  assert.ok(fly(low, {ahead: -1}, 2, gable).z > 59);
});

test("one who steps off the edge falls, and the pack catches the fall", () => {
  const roof = fly(over(0, 60, 80), {lift: -1}, 5, block);
  let d = roof;
  for (let n = 0; n < 900 && d.landed; n++) d = flyJet(d, {...idle, ahead: 1}, 1 / 60, block);
  assert.ok(d.falling && d.y > 90 && d.z === 50);
  const down = fly(d, {}, 0.8, block);
  assert.ok(down.falling && down.vz < -20 && down.z > 10);
  const caught = fly(down, {lift: 1}, 1.5, block);
  assert.ok(!caught.falling && !caught.landed && caught.vz > 10);
  // With no hand on Space the fall ends on the ground, not under it.
  const street = fly(d, {}, 4, block);
  assert.deepEqual([street.landed, street.z], [true, 10]);
});

test("a building is solid below its roof, and one slides along its wall", () => {
  let low = 99, bumped = false;
  const d = fly(over(0, 0, 30), {ahead: 1, side: 0.5, fast: true}, 1.2, block, s => { bumped ||= s.bumped; assert.ok(s.y < 30); low = Math.min(low, s.z); });
  assert.ok(bumped && d.x > 5 && low === 30); // it did not stop at the wall, nor go through
  // At the height of the roof the way is free.
  assert.ok(fly(over(0, 0, 51), {ahead: 1}, 2, block).y > 40);
});

test("no wall is thin enough to jump over in one long step", () => {
  const wall = city({roof: (x, y) => (Math.abs(y - 30) < 0.5 ? 60 : -Infinity)});
  let d = {...over(0, 20, 30), vy: FAST};
  for (let n = 0; n < 30; n++) d = flyJet(d, {...idle, ahead: 1, fast: true}, 0.1, wall);
  assert.ok(d.y < 30);
});

test("a person has the ground, a bridge or a roof underfoot", () => {
  assert.equal(footing(10, [], -Infinity, -Infinity, 10).floor, 10);
  // On a bridge, and under it with a ceiling over the helmet.
  assert.equal(footing(10, [40], -Infinity, -Infinity, 40).floor, 40);
  const under = footing(10, [40], -Infinity, -Infinity, 10);
  assert.ok(under.floor === 10 && under.ceiling < 40 - 6 && !under.solid);
  // A deck 8 ft up leaves no room. A roof is solid from below, and a floor from above.
  assert.ok(footing(10, [18], -Infinity, -Infinity, 10).solid);
  assert.ok(footing(10, [], 50, 50, 20).solid);
  assert.deepEqual([footing(10, [], 50, 50, 50).floor, footing(10, [], 50, 50, 50).solid], [50, false]);
  // A wall at the shoulder: higher than a step.
  assert.ok(footing(10, [], -Infinity, 30, 10).over > 0 && footing(10, [], -Infinity, 11, 10).over < 0);
});

test("the rail of a bridge stands at its edge alone", () => {
  const d = {kind: "road", left: 15, right: 15, walks: [1, 0]};
  assert.deepEqual(railAt({d, z: 40, off: 0, open: true}), []);
  assert.equal(railAt({d, z: 40, off: 14.5, open: true})[0][1], 44);
  assert.equal(railAt({d, z: 40, off: -14.5, open: true})[0][1], 42.7);
});

test("keys, a touch pad and a controller move the same stick", () => {
  assert.deepEqual(jetStick(new Set(["ahead", "up", "fast"])), {ahead: 1, side: 0, turn: 0, lift: 1, fast: true, drop: false});
  const touch = jetStick(new Set(), {stick: [0.5, -1], down: true});
  assert.deepEqual([touch.ahead, touch.turn, touch.lift], [1, 0.5, -1]); // up is negative on a pad
  assert.equal(jetStick(new Set(), {}, {axes: [0.05, -1, 0]}).side, 0); // a controller that does not rest quite in the middle
  assert.equal(jetStick(new Set(["ahead"]), {stick: [0, -1]}).ahead, 1);
});

test("nobody stands on water: the pack holds one over it, and on foot one stops at the bank", () => {
  // A river from 20 ft north, and a bridge over it from 40 ft east on.
  const river = (x, y) => ({land: 10, column: z => {
    const c = footing(10, x > 40 ? [24] : [], -Infinity, -Infinity, z);
    return y > 20 && c.floor < 10.5 ? {...c, wet: true} : c;
  }});
  let told = 0;
  const down = fly({...over(0, 60, 80), dropping: true}, {}, 6, river, d => (told += d.wet));
  assert.ok(!down.landed && !down.dropping && down.z > 11 && down.z < 20, JSON.stringify(down));
  assert.ok(told > 0);
  // A computer that draws once in two seconds hears of the water too, whichever short step of that frame met it.
  for (const frame of [1 / 60, 1 / 7, 0.1, 0.5, 2]) {
    let d = {...over(0, 60, 80), dropping: true}, heard = 0;
    for (let t = 0; t < 8; t += frame) (d = flyFrame(d, idle, frame, river)), (heard += d.wet);
    assert.ok(heard > 0 && !d.landed && !d.dropping, `frames of ${frame} s: ${JSON.stringify(d)}`);
  }
  const fell = fly({...over(0, 60, 60), falling: true}, {}, 6, river);
  assert.ok(!fell.landed && !fell.falling && fell.z > 10);
  const held = fly(over(0, 60, 40), {lift: -1}, 6, river, d => assert.ok(d.z >= 10.5));
  assert.ok(!held.landed);
  const walker = fly(suit(0, 0, 10, 0), {ahead: 1}, 8, river);
  assert.ok(walker.landed && walker.y > 15 && walker.y <= 20, JSON.stringify(walker));
  assert.ok(fly({...over(60, 60, 60), dropping: true}, {}, 6, river).landed); // the bridge is no water
  assert.ok(fly({...held, z: 13}, {ahead: -1}, 8, river).y < 20); // and one flies back to the bank
});

test("ahead for two seconds is fast by itself, short pushes are not, and 60 mph is the most", () => {
  let held = 0;
  for (let t = 0; t < 1.9; t += 0.1) held = hurry(held, {ahead: 1}, 0.1);
  assert.ok(held < HURRY_S);
  assert.ok(hurry(held, {ahead: 0.8, turn: 1, lift: 1}, 0.2) >= HURRY_S); // turning and climbing do not end it
  assert.equal(hurry(held, {ahead: 0}, 0.1), 0);
  assert.equal(hurry(held, {ahead: 0.4}, 0.1), 0);
  assert.ok(Math.abs(FAST * 15 / 22 - 60) < 1e-9);
});

test("the drone and the jet pack say the same about their keys and buttons", () => {
  const [a, b] = [flyWords({home: "x", more: "y"}), flyWords({home: "z", more: "w"})];
  assert.equal(a.pads, b.pads);
  assert.equal(a.keys, b.keys);
  assert.deepEqual(a.acts.map(v => v[1]), b.acts.map(v => v[1]));
});
