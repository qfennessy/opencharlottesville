// The choices of the first screen (screen/screen.mjs) that need no browser: node --test tools/screen.test.mjs
import {test} from "node:test";
import assert from "node:assert/strict";
import {cornerNames, keep} from "../screen/screen.mjs";

const say = list => list.map(({side, name, toward}) => [side, name, toward].join("|"));

test("a street at a corner is left, ahead or right by its direction", () => {
  assert.deepEqual(say(cornerNames([{angle: -90, name: "Oak Street"}, {angle: 5, name: "Main Street"}, {angle: 85, name: "Elm Street"}])), ["-1|Oak Street|", "0|Main Street|", "1|Elm Street|"]);
});

test("a street without a name says so", () => {
  assert.deepEqual(say(cornerNames([{angle: 90}])), ["1|Unnamed road|"]);
});

test("two arrows with one name on one side say where each leads", () => {
  const a = {angle: -60, name: "Main Street"}, b = {angle: -120, name: "Main Street"};
  const next = o => (o === a ? [{angle: 80, name: "High Street"}, {angle: 2, name: "Main Street"}, {angle: -70, name: "Water Street"}] : []);
  assert.deepEqual(say(cornerNames([a, b], next)), ["-1|Main Street|Water Street", "-1|Main Street|"]);
});

test("a choice is kept, and lasts for the visit where the browser stores nothing", () => {
  const held = new Map(), box = {getItem: k => held.get(k) ?? null, setItem: (k, v) => held.set(k, v)};
  const a = keep(() => box, "x");
  assert.equal(a.get(), null);
  a.set("on");
  assert.equal(keep(() => box, "x").get(), "on");
  const b = keep(() => { throw new Error("no storage"); }, "x");
  b.set("seen");
  assert.equal(b.get(), "seen");
});
