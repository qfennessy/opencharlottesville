// The departures of a bus stop's card (walk/src/bustimes.mjs).
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import {departures, local, notes, timesText} from "../charlottesville/walk/src/bustimes.mjs";

// Weekdays 12:00, 12:30 and 13:00; one route stops after January 1, 2027.
const doc = {
  date: "2026-10-23", from: "20261026", to: "20271023", closed: ["12-25"],
  routes: [["9", "UVA Health/YMCA"], ["T", "Trolley"]], toward: ["Downtown"],
  services: [["1111100", "20261026", "20271023"]],
  changes: [{route: "9", from: "2027-01-02", hide: true, say: "Route 9 changes."}],
  stops: {a: ["A", 0, 0, [[0, 0, 0, [720, 30, 30]], [1, 0, 0, [720]]]]},
};
const at = text => Date.parse(text); // with its zone, so the test runs the same anywhere

test("days and minutes are Charlottesville's", () => {
  assert.equal(local(at("2026-12-31T23:30:00-05:00")).minute, 23 * 60 + 30);
  assert.equal(local(at("2027-01-01T04:30:00Z")).day, local(at("2026-12-31T12:00:00-05:00")).day);
  assert.equal(local(at("2027-07-01T16:00:00Z")).minute, 720); // summer time
});

test("the next buses, then the next day's", () => {
  const [nine] = departures(doc, "a", at("2026-12-31T12:10:00-05:00"));
  assert.equal(timesText(nine.times), "12:30 (in 20 min), 1:00 p.m., tomorrow 12:00 p.m.");
  assert.equal(timesText(departures(doc, "a", at("2026-12-31T11:00:00-05:00"))[0].times), "12:00 (in 60 min), 12:30, 1:00 p.m.");
});

test("no time on a day the timetable does not cover, or with no buses", () => {
  assert.deepEqual(departures(doc, "a", at("2027-12-01T12:00:00-05:00")).map(r => r.times), [[], []]);
  assert.match(notes(doc, ["a"], at("2027-12-01T12:00:00-05:00"))[0], /does not cover today/);
  const christmas = at("2026-12-25T08:00:00-05:00"); // a Friday
  assert.equal(departures(doc, "a", christmas)[0].times[0].ahead, 3);
  assert.match(notes(doc, ["a"], christmas)[0], /Christmas/);
  // Before the first day, only days from it on.
  const early = departures(doc, "a", at("2026-10-23T12:00:00-04:00"))[0].times;
  assert.ok(early.every(t => t.ahead >= 3));
});

test("a route that changed gives no time from that day, and says so", () => {
  const [nine, trolley] = departures(doc, "a", at("2027-01-04T08:00:00-05:00"));
  assert.deepEqual(nine.times, []);
  assert.equal(trolley.times.length, 1); // once a day, so named once
  assert.ok(notes(doc, ["a"], at("2027-01-04T08:00:00-05:00")).includes("Route 9 changes."));
  assert.equal(departures(doc, "a", at("2027-01-01T12:45:00-05:00"))[0].times.length, 1); // the last one before the change
});

test("the published file", () => {
  const d = JSON.parse(readFileSync(new URL("../data/walk/timetable.json", import.meta.url)));
  const stops = JSON.parse(readFileSync(new URL("../data/layers/bus-routes.json", import.meta.url))).stops;
  assert.ok(stops.filter(s => d.stops[s.id]).length > 200, "the City's stops and the timetable's have the same numbers");
  for (const id of Object.keys(d.stops)) for (const r of departures(d, id, at("2027-02-02T07:00:00-05:00"))) assert.ok(r.route && r.toward);
});
