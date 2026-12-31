// The sun and the moon of charlottesville/walk/src/sun.mjs, against the US Naval Observatory's published figures for
// 38.03 N, 78.48 W (https://aa.usno.navy.mil/data, read 2026-12-31), and the choices that the night makes from them.
import test from "node:test";
import assert from "node:assert/strict";
import {instant, moonPosition, parseDate, parseTime, sunPosition, sunTimes, wallTime} from "../charlottesville/walk/src/sun.mjs";
import {lateness, lightAt} from "../charlottesville/walk/src/skylook.mjs";
import {writeState} from "../charlottesville/walk/src/geo.mjs";

const near = (got, want, within, what) => assert.ok(Math.abs(got - want) <= within, `${what}: ${got}, not ${want}`);
const noon = date => {
  let best = {altitude: -90};
  for (let m = 600; m <= 900; m++) {
    const at = sunPosition(instant(date, m));
    if (at.altitude > best.altitude) best = {...at, minutes: m};
  }
  return best;
};

test("the sun at noon on the solstices and the equinoxes", () => {
  // 90 degrees less the latitude, plus or minus the tilt of the Earth.
  for (const [date, height, minutes] of [["2026-03-20", 51.95, "13:21"], ["2026-06-21", 75.41, "13:16"], ["2026-09-23", 51.75, "13:06"], ["2026-12-21", 28.53, "12:12"]]) {
    const at = noon(date);
    near(at.altitude, height, 0.3, date);
    near(at.azimuth, 180, 1.5, date + " azimuth");
    near(at.minutes, parseTime(minutes), 2, date + " noon");
  }
});

test("sunrise and sunset on Charlottesville's clock, in summer and winter time", () => {
  for (const [date, rise, set] of [["2026-03-08", "7:35", "19:14"], ["2026-03-20", "7:17", "19:26"], ["2026-06-21", "5:52", "20:40"], ["2026-09-23", "7:03", "19:09"], ["2026-12-21", "7:26", "16:58"]]) {
    const at = sunTimes(date);
    near(at.rise, parseTime(rise), 2, date + " rise");
    near(at.set, parseTime(set), 2, date + " set");
  }
});

test("the sun and the moon in the sky, within half a degree", () => {
  const evening = Date.UTC(2026, 5, 21, 20, 15), sun = sunPosition(evening), moon = moonPosition(evening);
  near(sun.altitude, 49.28, 0.5, "sun height");
  near(sun.azimuth, 262.26, 0.5, "sun azimuth");
  // The observatory gives the moon's centre seen from the Earth's centre; ours is seen from the ground.
  near(moon.altitude, 33.36 - 0.95 * Math.cos(33.36 * Math.PI / 180), 0.6, "moon height");
  near(moon.azimuth, 124.67, 0.8, "moon azimuth");
  near(moon.lit, 0.49, 0.02, "half moon");
  const full = moonPosition(Date.UTC(2026, 11, 24, 2, 0));
  near(full.azimuth, 90, 0.8, "full moon azimuth");
  near(full.lit, 1, 0.01, "full moon");
});

test("Charlottesville time, with daylight saving", () => {
  assert.equal(instant("2026-12-21", 12 * 60), Date.UTC(2026, 11, 21, 17));
  assert.equal(instant("2026-06-21", 12 * 60), Date.UTC(2026, 5, 21, 16));
  assert.deepEqual(wallTime(Date.UTC(2026, 6, 1, 3, 30)), {date: "2026-06-30", minutes: 23 * 60 + 30});
  // 2:30 on the night the clocks go forward does not exist; it still gives an instant that night.
  assert.equal(wallTime(instant("2026-03-08", 150)).date, "2026-03-08");
  assert.equal(parseDate("2026-02-29"), null);
  assert.equal(parseDate("1776-07-04"), null);
  assert.equal(parseTime("24:00"), null);
  assert.equal(parseTime("20:15"), 1215);
});

test("night follows the sun, and fewer windows are lit late", () => {
  assert.deepEqual([lightAt(40).lamps, lightAt(40).night, lightAt(40).shadows], [false, 0, true]);
  assert.deepEqual([lightAt(-20).lamps, lightAt(-20).night, lightAt(-20).shadows], [true, 1, false]);
  assert.ok(lightAt(-4).night > 0 && lightAt(-4).night < 1, "twilight");
  assert.ok(lightAt(-20).fill > 1, "streets stay readable");
  assert.equal(lateness(19 * 60), 0);
  assert.equal(lateness(2 * 60), 1);
  assert.ok(lateness(22 * 60) > 0 && lateness(22 * 60) < 1);
});

test("a link keeps the date and the time", () => {
  const s = {mode: "illustrated", city: true, light: "time", date: "2026-06-21", time: 1215, x: 1, y: 2, heading: 3};
  assert.equal(writeState(s), "?light=time&date=2026-06-21&time=20:15#1.0,2.0,3");
  assert.equal(writeState({...s, date: null, time: null}), "?light=time#1.0,2.0,3");
  assert.equal(writeState({...s, light: "golden"}), "?light=golden#1.0,2.0,3");
});
