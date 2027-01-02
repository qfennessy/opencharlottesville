// The drone keeps its distance from walls, roofs, bridges and the ground, and obeys its sticks: node --test tools/drone.test.mjs
// The flying itself is Open Cambridge's (viewer/drone.mjs, MIT), and so are some of these checks.
import assert from "node:assert/strict";
import {test} from "node:test";
import {CEILING, GEAR, droneCamera, flyDrone, launch, mph, sticks} from "../viewer/drone.mjs";
import {LOW_FT, layers, near, piersAt} from "../charlottesville/walk/src/air.mjs";

const idle = sticks(new Set()), close = (a, b, by) => assert.ok(Math.abs(a - b) < by, `${a} is not near ${b}`);
// A place as air.mjs gives it: column(z) from the ground, decks, a roof and what stands under a deck.
const place = ({land = 10, decks = [], top = -Infinity, posts = [], halls = []} = {}) => ({land, column(z) {
  const c = layers(land, decks, top, z, posts, halls);
  return {...c, floor: c.floor + LOW_FT - GEAR};
}});
const flat = () => place();
const fly = (d, stick, secs, survey = flat, dt = 1 / 60) => {
  for (let t = 0; t < secs; t += dt) d = flyDrone(d, {...idle, ...stick}, dt, survey);
  return d;
};
const hover = (survey = flat, yaw = 0) => fly({...launch(0, 0, 10, yaw), soft: true}, {}, 5, survey);

test("a flyer keeps to the air between the ground, a bridge and a roof", () => {
  assert.deepEqual(layers(10, [], -Infinity, 30), {floor: 10, ceiling: Infinity, solid: false});
  // Over a deck its top is the floor. Under it there is a ceiling well below the deck.
  assert.equal(layers(10, [40], -Infinity, 50).floor, 40);
  assert.ok(layers(10, [40], -Infinity, 20).ceiling <= 35);
  // A roof is solid up to where a person's eyes would be on it.
  assert.ok(layers(10, [], 45, 30).solid && layers(10, [], 45, 46).solid);
  assert.equal(layers(10, [], 45, 45 + LOW_FT).solid, false);
  // Too low to fly under: a deck 8 ft over the ground.
  assert.ok(layers(10, [18], -Infinity, 12).solid);
  // A bridge between buildings is solid, with air above and below.
  assert.ok(layers(10, [], -Infinity, 35, [], [[30, 42]]).solid);
  assert.equal(layers(10, [], -Infinity, 20, [], [[30, 42]]).solid, false);
  assert.equal(layers(10, [], -Infinity, 42 + LOW_FT, [], [[30, 42]]).floor, 42);
  // A pier: solid in its height, and a ceiling for what is below its beam.
  assert.ok(layers(10, [60], -Infinity, 50, [[48, 54]]).solid);
  assert.equal(layers(10, [60], -Infinity, 40, [[48, 54]]).ceiling, 48);
});

test("piers are found near them, and not between them", () => {
  const at = {d: {left: 15, right: 15, piers: [100]}, z: 40, k: 10, off: 0};
  assert.ok(piersAt(at).length);
  assert.deepEqual(piersAt({...at, k: 15}), []);
});

test("a point near a ring counts as in it", () => {
  const ring = [[0, 0], [10, 0], [10, 10], [0, 10]];
  assert.deepEqual([near(ring, 5, 5), near(ring, 11, 5), near(ring, 11, 5, 2)], [true, false, true]);
});

test("the left stick climbs and turns, and the right stick flies", () => {
  assert.deepEqual(sticks(new Set(["w", "d"])), {climb: 1, turn: 1, ahead: 0, side: 0, sport: false});
  assert.deepEqual(sticks(new Set(["ArrowUp", "ArrowLeft", "Shift"])), {climb: 0, turn: 0, ahead: 1, side: -1, sport: true});
  const both = sticks(new Set(["w"]), {left: [0, -1], right: [0.5, 0]}, {axes: [0.05, -1, 0, -0.5]}); // up is negative on a touch pad and a controller
  assert.deepEqual([both.climb, both.turn, both.ahead, both.side], [1, 0, 0.5, 0.5]);
});

test("it takes off, leans as it goes, is faster with Shift, and holds its place when let go", () => {
  const d = hover();
  assert.deepEqual([d.x, d.y, d.landed], [0, 0, false]);
  const ahead = fly(d, {ahead: 1}, 4), fast = fly(d, {ahead: 1, sport: true}, 5);
  assert.ok(ahead.y > 60 && ahead.pitch > 0.2);
  assert.ok(mph(fast) > mph(ahead) + 10);
  const still = fly(ahead, {}, 4);
  assert.equal(mph(still), 0);
  close(still.z, d.z, 0.5);
});

test("it stays 400 ft at most over the ground, and as high as a person's eyes at least", () => {
  assert.equal(CEILING, 400);
  assert.ok(fly(hover(), {climb: 1, sport: true}, 25).z <= 10 + 400 + 6);
  for (const dt of [1 / 120, 1 / 60, 0.09]) {
    const low = fly(hover(), {climb: -1, sport: true}, 8, flat, dt);
    assert.ok(low.z >= 10 + LOW_FT - 0.01, `${low.z}`);
  }
});

test("walls stop it at any frame rate, and it is never broken", () => {
  const house = (x, y) => place({top: y > 50 && y < 90 ? 60 : -Infinity});
  for (const dt of [1 / 120, 1 / 60, 0.093]) {
    const hit = fly(hover(house), {ahead: 1, sport: true}, 6, house, dt);
    assert.ok(hit.y > 35 && hit.y < 50 && !hit.failed && !hit.damage, `${hit.y}`);
  }
  assert.ok(fly({...hover(house), y: 70, z: 90}, {climb: -1}, 8, house).z >= 60 + LOW_FT - 0.01, "a roof holds it up");
});

test("it passes under a bridge, and not up through it nor into its edge", () => {
  const bridge = (x, y) => place({decks: y > 40 && y < 80 ? [45] : []});
  let d = hover(bridge);
  assert.ok(fly(d, {ahead: 1}, 5, bridge).y > 90);
  while (d.y < 55) d = flyDrone(d, {...idle, ahead: 1}, 1 / 60, bridge);
  assert.ok(fly({...d, vx: 0, vy: 0}, {climb: 1, sport: true}, 4, bridge).z < 40);
  assert.ok(fly({...hover(bridge), z: 43}, {ahead: 1}, 5, bridge).y < 41);
});

test("a corner narrower than one step is found", () => {
  const post = (x, y) => place({top: Math.hypot(x - 20, y - 30) < 3 ? 80 : -Infinity});
  for (let k = 0; k < 40; k++) {
    const yaw = Math.atan2(20, 30) + (k - 20) * 0.01;
    let d = {...hover(post), yaw, turn: 0};
    for (let n = 0; n < 200; n++) {
      d = flyDrone(d, {...idle, ahead: 1, sport: true}, 1 / 30, post);
      assert.ok(!post(d.x, d.y).column(d.z).solid, `inside at ${[d.x, d.y]}`);
    }
  }
});

test("the view comes closer in front of a wall", () => {
  const d = {...launch(0, 0, 10, 0), z: 60}, view = {yaw: 0, orbit: 0, elevation: 0, zoom: 1};
  assert.ok(droneCamera(d, view).eye[1] < -7);
  assert.ok(droneCamera(d, view, (x, y) => y < -5).eye[1] >= -5);
});
