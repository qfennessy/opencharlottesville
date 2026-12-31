// The weekly refresh must stop when a download comes back short: node --test tools/*.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import {compareCities, compareParcels} from "./refresh.mjs";

const facts = (count, change = () => {}) => {
  const d = {schema: 1, permits_to: "2026-12-22", parcels: Object.fromEntries(Array.from({length: count}, (_, i) => [i, {zone: "R-A", permits: [2, []]}]))};
  change(d);
  return d;
};
const stops = change => compareParcels(facts(1000), facts(1000, change)).stops;

test("a small change is proposed, with its counts", () => {
  const r = compareParcels(facts(1000), facts(1000, d => { delete d.parcels[1]; d.parcels.new = {zone: "R-B"}; d.parcels[2].zone = "R-B"; }));
  assert.deepEqual(r.stops, []);
  assert.deepEqual(r.all, {had: 1000, added: 1, removed: 1, changed: 1});
});
test("many parcels gone stops it", () => assert.match(stops(d => { for (let i = 0; i < 11; i++) delete d.parcels[i]; }).join(), /11 of 1,000 parcels/));
test("a layer that came back empty stops it", () => assert.match(stops(d => { for (const p of Object.values(d.parcels)) delete p.zone; }).join(), /lose their zoning/));
test("lost permits stop it", () => assert.match(stops(d => { for (const p of Object.values(d.parcels)) p.permits = [1, []]; }).join(), /permits would fall/));
test("older permits stop it", () => assert.match(stops(d => d.permits_to = "1970-01-01").join(), /older/));
test("cities: one may leave, the list may not empty", () => {
  const list = keys => ({version: 1, cities: keys.map(key => ({key}))});
  assert.deepEqual(compareCities(list(["a", "b", "c"]), list(["a", "b"])).stops, []);
  assert.match(compareCities(list(["a", "b"]), list([])).stops.join(), /empty/);
  assert.match(compareCities(list(["a", "b", "c", "d"]), list(["a"])).stops.join(), /3 cities/);
});
