import test from "node:test";
import assert from "node:assert/strict";
import {createProposal, planPaint, track} from "../charlottesville/walk/src/proposal.mjs";

const road = track();

test("the plan fits the measured road: 6, 6 and 4 ft as the City labels them, and the rest is one car lane", () => {
  const {lane, inner, outer} = planPaint(road);
  assert.ok(Math.abs(outer - inner - 12) < 1e-9 && Math.abs(inner - lane - 4) < 1e-9);
  for (let s = 0; s <= road.length; s += 10) assert.ok(outer <= road.width(s) + 0.4, `the bike lanes leave the road at ${s} ft`);
  assert.ok(lane > 9.5 && lane < 11);
});

test("southbound traffic keeps out of the bikeway, and northbound traffic is left alone", () => {
  const page = Object.fromEntries(["Switch", "", "Today", "Plan", "Says", "Close", "Go"].map(k => ["#proposal" + k, {setAttribute() {}, addEventListener() {}}]));
  globalThis.document = {querySelector: s => page[s]};
  globalThis.location = {search: "?proposal=today"};
  let change;
  const modules = {ui: {addSwitch: o => (change = o.onChange)}, ground: {redraw() {}}};
  const mesh = {position: {}, setMatrixAt() {}, userData: {}, dispose() {}};
  const THREE = {InstancedMesh: function () { return mesh; }, CylinderGeometry: function () { this.translate = () => this; }, MeshLambertMaterial: function () {}, Matrix4: function () { this.makeTranslation = () => this; }};
  const p = createProposal({THREE, data: {terrain: {surface: () => 0}}, state: {mode: "illustrated"}, world: {add() {}, remove() {}}, get: n => modules[n]});
  p.wire();
  const south = Math.PI + Math.atan2(13.3, 21.2), at = (s, d, heading) => Object.assign({heading}, (([x, y]) => ({x, y}))(road.at(s, d)));
  const where = o => road.locate(o.x, o.y).d;
  assert.ok(Math.abs(where(p.steer(at(250, 17, south))) - 17) < 0.01, "today: not moved");
  change(true);
  const {lane} = planPaint(road);
  for (const d of [9, 17, 21]) assert.ok(Math.abs(where(p.steer(at(250, d, south))) - lane / 2) < 0.1, `from ${d} ft`);
  assert.ok(Math.abs(where(p.steer(at(250, 17, south - Math.PI))) - 17) < 0.01, "northbound: not moved");
});
