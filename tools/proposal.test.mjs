import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createProposal, planPaint, track} from "../charlottesville/walk/src/proposal.mjs";

const road = track();

test("the plan fits the measured road: 6, 6 and 4 ft as the City labels them, and the rest is one car lane", () => {
  const {lane, inner, outer} = planPaint(road);
  assert.ok(Math.abs(outer - inner - 12) < 1e-9 && Math.abs(inner - lane - 4) < 1e-9);
  for (let s = 0; s <= road.length; s += 10) assert.ok(outer <= road.width(s) + 0.4, `the bike lanes leave the road at ${s} ft`);
  assert.ok(lane > 9.5 && lane < 11);
});

test("southbound traffic keeps out of the bikeway, and northbound traffic is left alone", () => {
  const page = Object.fromEntries(["Switch", "", "Today", "Plan", "Says", "Close", "Go", "Ride", "South", "North"].map(k => ["#proposal" + k, {setAttribute() {}, addEventListener() {}}]));
  globalThis.document = {querySelector: s => page[s]};
  globalThis.location = {search: "?sound=0&proposal=today", pathname: "/walk/"};
  let address = "";
  globalThis.history = {replaceState: (...a) => (address = a[2])};
  let change;
  const modules = {ui: {addSwitch: o => (change = o.onChange)}, ground: {redraw() {}}};
  const mesh = {position: {}, setMatrixAt() {}, userData: {}, dispose() {}, geometry: {dispose() {}}, material: {dispose() {}}};
  const THREE = {InstancedMesh: function () { return mesh; }, CylinderGeometry: function () { this.translate = () => this; }, MeshLambertMaterial: function () {}, Matrix4: function () { this.makeTranslation = () => this; }};
  const p = createProposal({THREE, data: {terrain: {surface: () => 0}}, state: {mode: "illustrated", x: -2081, y: -6671, heading: 212}, world: {add() {}, remove() {}}, get: n => modules[n]});
  p.wire();
  const south = Math.PI + Math.atan2(13.3, 21.2), at = (s, d, heading) => Object.assign({heading}, (([x, y]) => ({x, y}))(road.at(s, d)));
  const where = o => road.locate(o.x, o.y).d;
  assert.ok(Math.abs(where(p.steer(at(250, 17, south))) - 17) < 0.01, "today: not moved");
  change(true);
  const {lane} = planPaint(road);
  for (const d of [9, 17, 21]) assert.ok(Math.abs(where(p.steer(at(250, d, south))) - lane / 2) < 0.1, `from ${d} ft`);
  assert.ok(Math.abs(where(p.steer(at(250, 17, south - Math.PI))) - 17) < 0.01, "northbound: not moved");
  assert.equal(address, "/walk/?sound=0&proposal=1#-2081.0,-6671.0,212", "the address says what is shown");
  // A rider keeps right in the bikeway and a walker keeps off the road, both clear of the posts in the buffer.
  const {inner} = planPaint(road), post = lane + 2, q = road.locate(...road.at(250, 13.5)), line = way => ({...where2(250), dx: q.ux * way, dy: q.uy * way});
  function where2(s) { const [x, y] = road.at(s, 13.5); return {x, y}; }
  const to = (way, riding) => 13.5 + way * p.path(line(way), riding);
  assert.ok(Math.abs(to(1, true) - (inner + 9)) < 0.1 && Math.abs(to(-1, true) - (inner + 3)) < 0.1);
  for (const way of [1, -1]) for (const riding of [true, false]) assert.ok(to(way, riding) - post > 4);
  assert.ok(to(1, false) > road.width(250) + 2);
  change(false);
  assert.equal(p.path(line(1), true), null);
  assert.ok(!address.includes("proposal"), "closed: gone from the address");
});

test("the card names the measured width that the car lane comes from", () => {
  assert.ok(readFileSync(new URL("../charlottesville/walk/index.html", import.meta.url), "utf8").includes(`is our sum: ${road.width(0)} ft of road`));
});
