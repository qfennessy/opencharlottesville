// The compass of the flying view names the eight directions, and the map's north is true north: node --test tools/compass.test.mjs
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import {direction} from "../charlottesville/walk/src/compass.mjs";
import {unproject} from "../charlottesville/walk/src/vehicles.mjs";

const RAD = Math.PI / 180, names = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

test("each of the eight directions has its 45 degrees", () => {
  for (const [deg, name] of [[0, "N"], [22, "N"], [23, "NE"], [90, "E"], [135, "SE"], [180, "S"], [-90, "W"], [-45, "NW"], [338, "N"], [337, "NW"], [720 + 46, "NE"]])
    assert.equal(names[direction(deg * RAD)], name, deg + " degrees");
});

test("the words do not flicker at the line between two directions", () => {
  assert.equal(direction(24 * RAD, 0), 0);
  assert.equal(direction(-24 * RAD, 0), 0);
  assert.equal(direction(27 * RAD, 0), 1);
  assert.equal(direction(21 * RAD, 1), 1);
  assert.equal(direction(-180 * RAD, 4), 4);
  assert.equal(direction(200 * RAD, 4), 4);
});

/** The bearing in degrees from one longitude and latitude to another, clockwise from true north. */
function bearing([lon, lat], [lon2, lat2]) {
  const a = lat * RAD, b = lat2 * RAD, d = (lon2 - lon) * RAD;
  return Math.atan2(Math.sin(d) * Math.cos(b), Math.cos(a) * Math.sin(b) - Math.sin(a) * Math.cos(b) * Math.cos(d)) / RAD;
}

test("north on the map is true north, along real streets in every part of the walk", () => {
  const streets = JSON.parse(readFileSync(new URL("../data/osm/streets.json", import.meta.url))).features.filter(f => f.kind === "line" && f.tags?.highway).map(f => ({g: Array.isArray(f.g[0]) ? f.g[0] : f.g}));
  let n = 0;
  for (const {g} of streets) {
    const [x, y, u, v] = [g[0], g[1], g.at(-2), g.at(-1)].map(k => k / 10);
    if (Math.hypot(u - x, v - y) < 1500) continue;
    const off = Math.atan2(u - x, v - y) / RAD - bearing(unproject(x, y), unproject(u, v));
    assert.ok(Math.abs(Math.atan2(Math.sin(off * RAD), Math.cos(off * RAD)) / RAD) < 0.25, `${off} degrees at ${x}, ${y}`);
    n++;
  }
  assert.ok(n > 20, n + " streets");
});
