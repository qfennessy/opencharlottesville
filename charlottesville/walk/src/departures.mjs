// Live MBTA departures for the Medford Walk: which boarding points are near a point on the
// Medford grid, and how to read a V3 API prediction response. Pure: no DOM and no fetch, so
// Node tests can load it. The reading rules follow viewer/trip-data.js.
//
// A prediction is the MBTA's estimate at the time of the request. It is not a record, and it
// is never saved: nothing here is written to data/.

export const API = "https://api-v3.mbta.com";
/** Straight-line reach around the walker, in feet. Not a claim about a walking route. */
export const NEAR_FT = 1000;
/** Bus stops this close to a station point are listed with the station. */
export const STATION_FT = 600;
export const MAX_STOPS = 12;
/** The API allows 20 requests a minute without a key. One poll every 20 s, never closer than 4 s. */
export const POLL_MS = 20000;
export const MIN_GAP_MS = 4000;

export const validId = id => typeof id === "string" && /^[\w.:-]{1,100}$/.test(id);
export const isRail = route => /^(Red$|Green-|CR-|Blue$|Orange$|Mattapan$)/.test(route);
const relation = (item, name) => item?.relationships?.[name]?.data?.id;

/** Stations and bus stops from service-shapes.json and bus-routes.json, with points in local feet. */
export function catalog(rail, bus) {
  const stations = rail.stations.map(s => ({id: s.id, name: s.name, point: s.point, routes: s.routes, station: true}));
  const stops = bus.stops.map(s => ({id: s.id, name: s.name, point: s.point, routes: s.routes, station: false}));
  const routeNames = new Map([...rail.routes, ...bus.routes].map(r => [r.id, r.name]));
  return {stations, stops, index: new Map([...stops, ...stations].map(s => [s.id, s])), routeNames};
}

function ranked(list, x, y) {
  return list.map(s => ({...s, d: Math.hypot(s.point[0] - x, s.point[1] - y)}))
    .sort((a, b) => a.d - b.d || a.id.localeCompare(b.id));
}

/**
 * The boarding points within `radius` feet of (x, y), nearest first, at most `limit`.
 * Where none is that close, the single nearest one, flagged `beyond`, so the board says how far it is.
 */
export function near(cat, x, y, radius = NEAR_FT, limit = MAX_STOPS) {
  const all = ranked([...cat.stations, ...cat.stops], x, y);
  const within = all.filter(s => s.d <= radius).slice(0, limit);
  if (within.length) return {places: within, beyond: false, radius};
  return {places: all.slice(0, 1), beyond: true, radius};
}

/** A station and the bus stops within STATION_FT of its point. Null for an unknown id. */
export function stationBoard(cat, id, limit = MAX_STOPS) {
  const station = cat.stations.find(s => s.id === id);
  if (!station) return null;
  const stops = ranked(cat.stops, ...station.point).filter(s => s.d <= STATION_FT).slice(0, limit - 1);
  return {places: [{...station, d: 0}, ...stops], beyond: false, radius: STATION_FT, station};
}

export const boardKey = board => board.places.map(p => p.id).sort().join(",");

/** What the board covers, in words. */
export function describe(board) {
  const stations = board.places.filter(p => p.station), stops = board.places.length - stations.length;
  const feet = n => Math.round(n).toLocaleString("en-US") + " ft";
  if (board.beyond) {
    const p = board.places[0];
    return "No stop within " + feet(board.radius) + ". Nearest: " + p.name + (p.station ? " station" : "") + ", " + feet(p.d) + " away";
  }
  const parts = stations.map(s => s.name + " station");
  if (stops) parts.push(stops + " bus stop" + (stops === 1 ? "" : "s"));
  return parts.join(" + ") + " within " + feet(board.radius) + (board.station ? " of the station" : " of you") + ", straight line";
}

export function predictionUrl(ids) {
  if (!ids.length || !ids.every(validId)) throw Error("Unknown stop");
  return API + "/predictions?filter[stop]=" + ids.join(",") + "&include=schedule,trip,stop&sort=departure_time" +
    "&fields[prediction]=departure_time,schedule_relationship,stop_sequence,revenue,trip_headsign,trip,schedule,stop,route" +
    "&fields[schedule]=departure_time,stop_sequence,pickup_type,stop_headsign&fields[trip]=headsign&fields[stop]=name,platform_code";
}

// Delay is a predicted departure minus the scheduled departure of the same trip at the same
// stop, in minutes. A missing timetable is never replaced by a guess.
export function delayStyle(minutes) {
  if (minutes == null) return {color: "#919898", text: "No schedule to compare"};
  return {color: minutes >= 5 ? "#e4513d" : minutes >= 2 ? "#ffb02e" : "#25ba94",
    text: minutes === 0 ? "On time" : Math.abs(minutes) + " min " + (minutes < 0 ? "early" : "late")};
}

function matchingSchedule(p, schedule) {
  if (!schedule || ["trip", "stop", "route"].some(k => relation(schedule, k) && relation(schedule, k) !== relation(p, k))) return null;
  const seq = schedule.attributes?.stop_sequence;
  return seq != null && p.attributes.stop_sequence != null && seq !== p.attributes.stop_sequence ? null : schedule;
}

const excluded = a => ["CANCELED", "CANCELLED", "SKIPPED", "NO_DATA"].includes(a.schedule_relationship) || a.revenue === "NON_REVENUE";

/**
 * Upcoming departures from a /predictions response, soonest first, one row a trip.
 * Keeps only predictions with a departure time: a vehicle ending its trip here is not a departure.
 */
export function departures(raw, {now = Date.now(), limit = 30} = {}) {
  if (!raw || !Array.isArray(raw.data) || !Array.isArray(raw.included || [])) throw Error("Invalid prediction feed");
  const records = new Map((raw.included || []).map(i => [i.type + "/" + i.id, i]));
  const rows = [];
  for (const p of raw.data) {
    const a = p.attributes, tripId = relation(p, "trip"), route = relation(p, "route"), stopId = relation(p, "stop");
    if (!a || excluded(a) || !validId(tripId) || !validId(route) || !validId(stopId)) continue;
    const get = type => records.get(type + "/" + relation(p, type));
    const trip = get("trip"), stop = get("stop"), schedule = matchingSchedule(p, get("schedule"));
    if (relation(trip, "route") && relation(trip, "route") !== route) continue;
    if (schedule?.attributes?.pickup_type === 1) continue;
    const time = Date.parse(a.departure_time);
    if (!Number.isFinite(time) || time < now - 30000) continue;
    const scheduled = Date.parse(schedule?.attributes?.departure_time);
    const text = v => (typeof v === "string" && v.trim() ? v.trim() : "");
    rows.push({tripId, route, stopId, parent: relation(stop, "parent_station") || null, time,
      stop: text(stop?.attributes?.name) || "Stop " + stopId, platform: text(stop?.attributes?.platform_code),
      headsign: text(a.trip_headsign) || text(schedule?.attributes?.stop_headsign) || text(trip?.attributes?.headsign) || route,
      delay: Number.isFinite(scheduled) ? Math.round((time - scheduled) / 60000) : null});
  }
  // A trip may call at several nearby boarding points. List its first one only.
  const seen = new Set();
  return rows.sort((a, b) => a.time - b.time || a.tripId.localeCompare(b.tripId)).filter(r => {
    if (seen.has(r.tripId)) return false;
    seen.add(r.tripId);
    return true;
  }).slice(0, limit);
}

/** The short name on a route badge and the line it belongs to, for colour. */
export function badge(route, names = new Map()) {
  if (!isRail(route)) return {text: names.get(route) || route, line: ""};
  return {text: route.replace("Green-", "").replace("CR-", ""), line: route.split("-")[0]};
}

const clockFormat = new Intl.DateTimeFormat("en-US", {timeZone: "America/New_York", hour: "numeric", minute: "2-digit"});
/** Clock time in Boston, such as 1:42a. */
export const clock = ms => clockFormat.format(ms).replace(/\s?AM/, "a").replace(/\s?PM/, "p");
export function countdown(time, now) {
  const minutes = Math.ceil((time - now) / 60000);
  return minutes <= 0 ? "Due" : minutes + " min";
}
