// Where the sun and the moon stand over Charlottesville, and Charlottesville's clock. Pure: no three.js, no page.
// The sun follows NOAA's solar calculator (after Meeus, Astronomical Algorithms), the moon the low precision formula of
// the Astronomical Almanac. tools/sun.test.mjs holds both against the US Naval Observatory: within half a degree.
export const PLACE = {lat: 38.03, lon: -78.48};
export const ZONE = "America/New_York";

const RAD = Math.PI / 180;
const sin = d => Math.sin(d * RAD), cos = d => Math.cos(d * RAD);
const turn = d => ((d % 360) + 360) % 360;
const days = ms => ms / 86400000 + 2440587.5 - 2451545; // since noon of 1 January 2000
const tilt = T => 23.439291 - 0.0130042 * T;

/** The sun's apparent longitude along the ecliptic, in degrees. */
function sunLongitude(T) {
  const M = 357.52911 + T * (35999.05029 - 0.0001537 * T);
  const C = sin(M) * (1.914602 - T * (0.004817 + 0.000014 * T)) + sin(2 * M) * (0.019993 - 0.000101 * T) + sin(3 * M) * 0.000289;
  return turn(280.46646 + T * (36000.76983 + 0.0003032 * T) + C - 0.00569 - 0.00478 * sin(125.04 - 1934.136 * T));
}

/** A place on the sky (ecliptic longitude and latitude) as {altitude, azimuth} here, in degrees, azimuth east of north. */
function horizon(d, longitude, latitude) {
  const e = tilt(d / 36525);
  const ra = Math.atan2(sin(longitude) * cos(e) - Math.tan(latitude * RAD) * sin(e), cos(longitude)) / RAD;
  const dec = Math.asin(sin(latitude) * cos(e) + cos(latitude) * sin(e) * sin(longitude)) / RAD;
  const H = 280.46061837 + 360.98564736629 * d + PLACE.lon - ra;
  return {
    altitude: Math.asin(sin(PLACE.lat) * sin(dec) + cos(PLACE.lat) * cos(dec) * cos(H)) / RAD,
    azimuth: turn(Math.atan2(sin(H), cos(H) * sin(PLACE.lat) - Math.tan(dec * RAD) * cos(PLACE.lat)) / RAD + 180),
  };
}

export function sunPosition(ms) {
  const d = days(ms);
  return horizon(d, sunLongitude(d / 36525), 0);
}

/** The moon, seen from the ground, with the part of its disc that is lit (0 new, 1 full). */
export function moonPosition(ms) {
  const d = days(ms), T = d / 36525;
  const longitude = 218.32 + 481267.881 * T + 6.29 * sin(134.9 + 477198.85 * T) - 1.27 * sin(259.2 - 413335.38 * T)
    + 0.66 * sin(235.7 + 890534.23 * T) + 0.21 * sin(269.9 + 954397.70 * T) - 0.19 * sin(357.5 + 35999.05 * T) - 0.11 * sin(186.6 + 966404.05 * T);
  const latitude = 5.13 * sin(93.3 + 483202.03 * T) + 0.28 * sin(228.2 + 960400.87 * T) - 0.28 * sin(318.3 + 6003.18 * T) - 0.17 * sin(217.6 - 407332.20 * T);
  const parallax = 0.9508 + 0.0518 * cos(134.9 + 477198.85 * T) + 0.0095 * cos(259.2 - 413335.38 * T);
  const at = horizon(d, longitude, latitude);
  at.altitude -= parallax * cos(at.altitude); // the moon is near enough that the ground is not the Earth's centre
  at.lit = (1 - cos(latitude) * cos(longitude - sunLongitude(T))) / 2;
  return at;
}

/** A direction as the walk's [east, up, south]. */
export const direction = ({altitude, azimuth}) => [sin(azimuth) * cos(altitude), sin(altitude), -cos(azimuth) * cos(altitude)];

// ---------- Charlottesville's clock, whatever the visitor's own ----------

let format = null;
function parts(ms) {
  format ||= new Intl.DateTimeFormat("en-US", {timeZone: ZONE, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit"});
  return Object.fromEntries(format.formatToParts(ms).map(p => [p.type, +p.value]));
}
const offset = ms => {
  const p = parts(ms);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute) - Math.floor(ms / 60000) * 60000;
};
const two = n => String(n).padStart(2, "0");

/** The date ("2026-06-21") and the minutes after midnight on Charlottesville's clock at an instant. */
export function wallTime(ms) {
  const p = parts(ms);
  return {date: `${p.year}-${two(p.month)}-${two(p.day)}`, minutes: (p.hour % 24) * 60 + p.minute};
}
/** The instant of a date and a time on Charlottesville's clock. An hour that daylight saving skips is moved. */
export function instant(date, minutes) {
  const [y, m, d] = date.split("-").map(Number), local = Date.UTC(y, m - 1, d) + minutes * 60000;
  return local - offset(local - offset(local));
}

/** "2026-06-21" if it is a real day from 1900 to 2100, else null. */
export function parseDate(text) {
  const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(text ?? "");
  if (!m || m[1] < 1900 || m[1] > 2100) return null;
  const at = new Date(Date.UTC(+m[1], m[2] - 1, +m[3]));
  return at.getUTCMonth() === m[2] - 1 && at.getUTCDate() === +m[3] ? text : null;
}
/** Minutes after midnight of "20:15", else null. */
export function parseTime(text) {
  const m = /^(\d\d?):(\d\d)$/.exec(text ?? "");
  return m && m[1] < 24 && m[2] < 60 ? +m[1] * 60 + +m[2] : null;
}
export const timeText = minutes => two(Math.floor(minutes / 60)) + ":" + two(minutes % 60);
export const clockText = minutes => `${Math.floor(minutes / 60) % 12 || 12}:${two(minutes % 60)} ${minutes < 720 ? "am" : "pm"}`;

/** {rise, set} on a date, in minutes on Charlottesville's clock: the top of the sun on a flat horizon, with refraction. */
export function sunTimes(date) {
  const up = m => sunPosition(instant(date, m)).altitude > -0.833;
  const out = {rise: null, set: null};
  for (let a = 0; a < 1440; a += 30) {
    const before = up(a);
    if (before === up(a + 30)) continue;
    let lo = a, hi = a + 30;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (up(mid) === before) lo = mid;
      else hi = mid;
    }
    out[before ? "set" : "rise"] = hi;
  }
  return out;
}
