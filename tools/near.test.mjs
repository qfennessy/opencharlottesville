// Find homes (near.mjs): distances follow the mapped ways and never cut across them.
import {test} from "node:test";
import assert from "node:assert/strict";
import {createNear, walkLines} from "../charlottesville/walk/src/near.mjs";

// Two streets that meet at (1000, 0) ft, and a third that crosses nothing. Lines are in tenths of a foot.
const lines = [[0, 0, 10000, 0], [10000, 0, 10000, 5000], [0, 3000, 5000, 3000]];
const near = createNear(lines, {
  stops: [{name: "round the corner", x: 1000, y: 400}, {name: "across the gap", x: 0, y: 300}],
  parks: [{name: "park", rings: [[10200, 4000, 10200, 6000, 11000, 6000, 11000, 4000, 10200, 4000]]}],
  schools: [],
});

test("distance goes along the ways, not across them", () => {
  const d = near.from(0, 10);
  assert.equal(d.stop.name, "round the corner");
  assert.ok(Math.abs(d.stop.ft - 1400) < 1, d.stop.ft);
  assert.ok(d.park.ft > 1330 && d.park.ft < 1400, d.park.ft); // reached at the edge, within 60 ft
  assert.equal(d.school, null);
});

test("a way with no join reaches only what is on it", () => {
  const d = near.from(10, 300);
  assert.equal(d.stop.name, "across the gap");
  assert.equal(d.park, null);
});

test("motorways and private ways are not walked", () => {
  const f = tags => ({kind: "line", tags, g: [[0, 0, 1, 1]]});
  assert.equal(walkLines({"osm:streets": [f({highway: "motorway"}), f({highway: "service", access: "private"}), f({highway: "residential"})]}).length, 1);
});
