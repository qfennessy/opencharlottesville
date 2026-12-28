// Live MBTA vehicles for the Medford Walk: the pure rules. How to ask the V3 API for vehicle
// positions, how to read its answer, how a reported longitude and latitude becomes a point on the
// Medford grid, how that point is matched to a mapped route shape, and how a drawn vehicle may move
// between reports. No DOM, no fetch, no three.js, so Node tests can load it.
//
// A vehicle position is the MBTA's report at the time of the request. It is not a record, and it is
// never saved: nothing here is written to data/ or to browser storage.

import {API, clock, isRail, validId} from "./departures.mjs";
import {measure} from "./life-streets.mjs";

/** One position request every 10 s while Live vehicles is on (design decision 1 and 2). */
export const POLL_MS = 10000;
/** A report whose updated_at is older than this is not drawn (design decision 6). */
export const MAX_AGE_MS = 90000;
/**
 * Snapping tolerances in feet (design decision 4): how far a reported position may lie from a mapped
 * shape of its route and direction and still be placed on it. Set in the design for GPS in a street
 * canyon and for shapes that are approximate (the layer README calls the rail alignment approximate).
 */
export const BUS_TOLERANCE_FT = 120;
export const RAIL_TOLERANCE_FT = 150;
/**
 * A report behind the drawn position by more than this is a correction or a new trip: the vehicle is
 * placed at it at once rather than driven backwards (design decision 5). 40 ft is the length of an
 * MBTA standard bus, so a smaller step back reads as GPS jitter and is eased instead.
 */
export const BACK_SLACK_FT = 40;
/**
 * The fastest a drawn vehicle moves between reports, in feet a second: 80 mph, the FRA Class 4
 * track limit for passenger trains, above any MBTA service in Medford. It caps a bad report from
 * sweeping a vehicle across town; it never moves a vehicle past its report.
 */
export const MAX_SPEED_FT_S = 80 * 5280 / 3600;
export const STATUSES = ["INCOMING_AT", "STOPPED_AT", "IN_TRANSIT_TO"];
/**
 * On a phone, live mode cannot thin real vehicles to save frames, so it draws the nearest ones up to
 * these counts and says how many it left out (design decision 10).
 */
export const PHONE_CAP = Object.freeze({bus: 6, rail: 2});

// ---------- EPSG 2249 ----------

/**
 * NAD83 / Massachusetts Mainland (ftUS), EPSG 2249, as published: Lambert Conic Conformal (2SP) on the
 * GRS 1980 ellipsoid, standard parallels 42°41′ N and 41°43′ N, false origin 41° N 71°30′ W, false
 * easting 656,166.667 ftUS (200,000 m), false northing 2,460,625 ftUS (750,000 m), US survey foot
 * 1200/3937 m. The same formula as layers/shapes.py `local`, which built the layers.
 */
export const EPSG_2284 = Object.freeze({
  a: 6378137, invF: 298.257222101, lat1: 37 + 58 / 60, lat2: 36 + 46 / 60, lat0: 36 + 20 / 60, lon0: -78.5,
  falseEastingM: 3500000, falseNorthingM: 1000000, usFootM: 1200 / 3937,
});
/** The Medford grid origin in EPSG 2249 feet (cities/medford.py). */
export const ORIGIN = Object.freeze([11486000, 3901000]);

const lcc = (() => {
  const p = EPSG_2284, rad = d => d * Math.PI / 180, f = 1 / p.invF, e2 = f * (2 - f), e = Math.sqrt(e2);
  const m = phi => Math.cos(phi) / Math.sqrt(1 - e2 * Math.sin(phi) ** 2);
  const t = phi => {
    const s = Math.sin(phi);
    return Math.tan(Math.PI / 4 - phi / 2) / ((1 - e * s) / (1 + e * s)) ** (e / 2);
  };
  const phi1 = rad(p.lat1), phi2 = rad(p.lat2);
  const n = (Math.log(m(phi1)) - Math.log(m(phi2))) / (Math.log(t(phi1)) - Math.log(t(phi2)));
  const F = m(phi1) / (n * t(phi1) ** n);
  return {n, aF: p.a * F, r0: p.a * F * t(rad(p.lat0)) ** n, lon0: rad(p.lon0), t, rad};
})();

/**
 * Longitude and latitude (degrees) to [east, north] in local feet on the Medford grid. The feed is
 * WGS84 and the grid NAD83; near Medford they differ by about a metre, as layers/shapes.py notes.
 */
export function project(lon, lat) {
  const {n, aF, r0, lon0, t, rad} = lcc, p = EPSG_2284;
  const r = aF * t(rad(lat)) ** n, theta = n * (rad(lon) - lon0);
  return [(p.falseEastingM + r * Math.sin(theta)) / p.usFootM - ORIGIN[0],
    (p.falseNorthingM + r0 - r * Math.cos(theta)) / p.usFootM - ORIGIN[1]];
}

/** The inverse of project: local feet on the Medford grid to [longitude, latitude] in degrees. */
export function unproject(x, y) {
  const {n, aF, r0, lon0} = lcc, p = EPSG_2284, f = 1 / p.invF, e = Math.sqrt(f * (2 - f));
  const dx = (x + ORIGIN[0]) * p.usFootM - p.falseEastingM, dy = r0 - ((y + ORIGIN[1]) * p.usFootM - p.falseNorthingM);
  const r = Math.sign(n) * Math.hypot(dx, dy), t = (r / aF) ** (1 / n), theta = Math.atan2(dx, dy);
  let phi = Math.PI / 2 - 2 * Math.atan(t);
  for (let k = 0; k < 8; k++) {
    const s = Math.sin(phi);
    phi = Math.PI / 2 - 2 * Math.atan(t * ((1 - e * s) / (1 + e * s)) ** (e / 2));
  }
  return [(theta / n + lon0) * 180 / Math.PI, phi * 180 / Math.PI];
}

// ---------- the request ----------

/**
 * The /vehicles request for these route ids. Each id must pass the board's validId; duplicates are
 * dropped. No key and no position: the request names routes only. `route` and `trip` are listed in
 * fields[vehicle] so the sparse fieldset keeps the two relationships the reader needs, as the board's
 * prediction request lists its relationships.
 */
export function vehicleUrl(routes) {
  const ids = [...new Set(routes)];
  if (!ids.length || !ids.every(validId)) throw Error("Unknown route");
  return API + "/vehicles?filter[route]=" + ids.join(",") + "&include=trip" +
    "&fields[vehicle]=latitude,longitude,bearing,current_status,direction_id,updated_at,route,trip&fields[trip]=headsign";
}

// ---------- the report ----------

const relation = (item, name) => item?.relationships?.[name]?.data?.id;
const text = v => (typeof v === "string" && v.trim() ? v.trim() : "");
const finite = v => typeof v === "number" && Number.isFinite(v);

/**
 * Plain rows from a /vehicles response: {id, route, direction, x, y, bearing, status, updated, headsign, trip}.
 * x and y are local feet; updated is epoch ms; direction is 0, 1 or null; bearing degrees or null;
 * status one of STATUSES or null; headsign plain text, "" when the trip gives none (the sign then
 * shows the route alone); trip the trip id of the `trip` relationship, "" when absent or invalid (a ride
 * follows one trip, ride.mjs). Text is never interpreted: a headsign holding "<b>" stays those characters.
 * Dropped: a bad vehicle or route id, no position, a route outside `routes`, an updated_at that is
 * missing or older than MAX_AGE_MS before `now`. Throws on a response that is not a vehicle list.
 */
export function readVehicles(raw, {routes, now = Date.now(), maxAge = MAX_AGE_MS} = {}) {
  if (!raw || !Array.isArray(raw.data) || !Array.isArray(raw.included || [])) throw Error("Invalid vehicle feed");
  const allowed = new Set(routes || []);
  const trips = new Map((raw.included || []).filter(i => i?.type === "trip").map(i => [i.id, i]));
  const rows = [], seen = new Set();
  for (const v of raw.data) {
    const a = v?.attributes, route = relation(v, "route");
    if (!a || v.type !== "vehicle" || !validId(v.id) || seen.has(v.id) || !validId(route) || !allowed.has(route)) continue;
    if (!finite(a.latitude) || !finite(a.longitude) || Math.abs(a.latitude) > 90 || Math.abs(a.longitude) > 180) continue;
    const updated = Date.parse(a.updated_at);
    if (!Number.isFinite(updated) || now - updated > maxAge) continue;
    seen.add(v.id);
    const [x, y] = project(a.longitude, a.latitude);
    const tripId = relation(v, "trip"), trip = trips.get(tripId);
    rows.push({id: v.id, route, direction: a.direction_id === 0 || a.direction_id === 1 ? a.direction_id : null, x, y,
      bearing: finite(a.bearing) ? a.bearing : null, status: STATUSES.includes(a.current_status) ? a.current_status : null,
      updated, headsign: text(trip?.attributes?.headsign), trip: validId(tripId) ? tripId : ""});
  }
  return rows;
}

// ---------- snapping ----------

/**
 * The shapes snapping works on, from the raw transit layers (data.transit.rail is service-shapes.json,
 * data.transit.bus is bus-routes.json): [{route, direction, pts, cum, len}], with `route` the MBTA
 * route id the feed uses, `direction` the GTFS direction_id, and pts/cum/len a line measured by
 * life-streets.mjs `measure` (pts a flat [x0, y0, x1, y1, ...] in local feet). Bus patterns are the
 * typical ones only, the ones the Walk draws buses on, unless `allBusPatterns` is set. A bus shape
 * also carries `stops`, the pattern's stop ids in route order (inside the City only), for ride.mjs.
 */
export function routeShapes(rail, bus, {allBusPatterns = false} = {}) {
  const flat = line => Float64Array.from(line.flat());
  const out = [];
  for (const s of rail?.shapes || []) out.push({route: s.route, direction: s.direction, ...measure(flat(s.line))});
  for (const r of bus?.routes || []) for (const p of r.patterns) {
    if (allBusPatterns || p.typicality === "typical") out.push({route: r.id, direction: p.direction, toward: p.toward, stops: p.stops || [], ...measure(flat(p.line))});
  }
  return out.filter(m => m.len > 0);
}

/** Nearest point of a measured line to (x, y): {d, s}, d the gap in feet and s the distance along. */
export function nearestOn(m, x, y) {
  let best = null;
  for (let k = 1; k < m.cum.length; k++) {
    const ax = m.pts[2 * k - 2], ay = m.pts[2 * k - 1], dx = m.pts[2 * k] - ax, dy = m.pts[2 * k + 1] - ay;
    const L2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2));
    const d = Math.hypot(ax + t * dx - x, ay + t * dy - y);
    if (!best || d < best.d) best = {d, s: m.cum[k - 1] + t * Math.sqrt(L2)};
  }
  return best;
}

export const toleranceFor = route => (isRail(route) ? RAIL_TOLERANCE_FT : BUS_TOLERANCE_FT);

/**
 * Match a report row to the nearest shape of its route and direction (any direction of the route when
 * the report gives none). Within the tolerance: {on: true, shape, s, d}, s the distance along that
 * shape. Otherwise {on: false, d}, "off the mapped route", with d the gap to the nearest candidate
 * (Infinity when the route has no shape): the vehicle is then counted and not drawn, never moved onto
 * a shape it is not near.
 */
export function snap(row, shapes, tolerance = toleranceFor(row.route)) {
  let best = null;
  for (const m of shapes) {
    if (m.route !== row.route || (row.direction != null && m.direction !== row.direction)) continue;
    const hit = nearestOn(m, row.x, row.y);
    if (hit && (!best || hit.d < best.d)) best = {shape: m, ...hit};
  }
  if (!best || !(best.d <= tolerance)) return {on: false, d: best ? best.d : Infinity};
  return {on: true, shape: best.shape, s: best.s, d: best.d};
}

// ---------- movement ----------

/**
 * A new report for a drawn vehicle. `prev` is the vehicle's last state ({shape, s, target, speed,
 * status}, or null when it is new) and `fix` the snapped report ({shape, s, status}). Returns the new
 * state; nothing is mutated. A new vehicle, a change of shape, or a target more than BACK_SLACK_FT
 * behind the drawn position places it at the target at once. STOPPED_AT pins it at the target.
 * Otherwise it keeps its place and gets the speed that covers the gap in one poll interval, capped.
 */
export function retarget(prev, fix, {pollMs = POLL_MS} = {}) {
  const base = {shape: fix.shape, target: fix.s, status: fix.status || null};
  if (!prev || prev.shape !== fix.shape || fix.s < prev.s - BACK_SLACK_FT || fix.status === "STOPPED_AT")
    return {...base, s: fix.s, speed: 0};
  const gap = Math.abs(fix.s - prev.s);
  return {...base, s: prev.s, speed: Math.min(MAX_SPEED_FT_S, gap / (pollMs / 1000))};
}

/**
 * One frame of `dt` seconds: move toward the target at the state's speed and stop there. Never past
 * the target, never moving while STOPPED_AT, and no motion at all once the target is reached: no
 * dead reckoning beyond the latest report.
 */
export function stepVehicle(v, dt) {
  if (v.status === "STOPPED_AT" || v.s === v.target) return v.s === v.target ? v : {...v, s: v.target};
  const move = Math.max(0, v.speed * dt), gap = v.target - v.s;
  const s = Math.abs(gap) <= move ? v.target : v.s + Math.sign(gap) * move;
  return {...v, s};
}

// ---------- what is drawn and what is said ----------

/**
 * The nearest snapped vehicles to (x, y), at most caps.bus buses and caps.rail trains:
 * {kept, capped}, capped true when any was left out. `items` are {row, ...}; order is nearest first.
 */
export function nearestCap(items, x, y, caps = PHONE_CAP) {
  const sorted = items.map(it => ({it, d: Math.hypot(it.row.x - x, it.row.y - y)}))
    .sort((a, b) => a.d - b.d || (a.it.row.id < b.it.row.id ? -1 : 1));
  const left = {bus: caps.bus, rail: caps.rail}, kept = [];
  for (const {it} of sorted) {
    const kind = isRail(it.row.route) ? "rail" : "bus";
    if (left[kind] > 0) {
      left[kind]--;
      kept.push(it);
    }
  }
  return {kept, capped: kept.length < items.length};
}

/**
 * The status line and the map chip for Live vehicles, from counts the poller kept. Nothing is
 * filled in: with no successful answer yet there is no count and no time.
 *   s.on, s.failure ("" | "delayed" | "unavailable"), s.checked (ms of the last successful answer, or 0),
 *   s.inArea (fresh reports inside the Walk's area), s.off (of those, off the mapped route),
 *   s.shown (drawn), s.capped (phone cap left some out)
 */
export function liveStatus(s) {
  if (!s.on) return {line: "", chip: ""};
  const last = s.checked ? " Last checked " + clock(s.checked) + " ET." : "";
  if (s.failure === "unavailable")
    return {line: "Live positions unavailable: the MBTA could not be reached. Trying again." + last, chip: "Live positions unavailable"};
  if (s.failure === "delayed")
    return {line: "Live positions delayed: the MBTA is limiting requests. Waiting before asking again." + last, chip: "Live positions delayed"};
  if (!s.checked) return {line: "Live vehicles on · asking the MBTA…", chip: "Live vehicles on · asking the MBTA…"};
  const count = s.inArea ? s.inArea + " in Medford" : "none in Medford right now";
  const parts = ["Live vehicles on", count];
  if (s.capped) parts.push("nearest " + s.shown + " of " + (s.inArea - s.off));
  if (s.off) parts.push(s.off + " off the mapped route");
  parts.push("checked " + clock(s.checked) + " ET");
  return {line: parts.join(" · "), chip: "Live · " + count + " · " + clock(s.checked)};
}
