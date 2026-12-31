// The scheduled departures from a bus stop, out of data/walk/timetable.json (build/timetable.py). Days and
// clock times are Charlottesville's, whatever the visitor's own zone. Nothing here is live. No DOM and no
// fetch, so Node tests can load it.
import {countdown} from "./departures.mjs";

const PARTS = new Intl.DateTimeFormat("en-US", {timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23"});
const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const AHEAD = 7; // days looked through for the next buses

/** The day and the minute of the day in Charlottesville: {day (days since 1970), minute}. */
export function local(now) {
  const p = Object.fromEntries(PARTS.formatToParts(now).map(x => [x.type, x.value]));
  return {day: Date.UTC(p.year, p.month - 1, p.day) / 864e5, minute: p.hour * 60 + +p.minute};
}
const stamp = day => new Date(day * 864e5).toISOString().slice(0, 10);
const weekday = day => (day + 3) % 7; // 1970 began on a Thursday; 0 is Monday
export const words = date => new Date(date + "T12:00:00Z").toLocaleDateString("en-US", {timeZone: "UTC", month: "long", day: "numeric", year: "numeric"});

/** Whether the timetable speaks for this day (days since 1970). */
export function covered(doc, day) {
  const d = stamp(day).replaceAll("-", "");
  return d >= doc.from && d <= doc.to;
}
function runs(doc, service, day) {
  const [days, first, last] = doc.services[service], d = stamp(day).replaceAll("-", "");
  return days[weekday(day)] === "1" && d >= first && d <= last;
}

/**
 * The next departures from one stop, a row for each route and place it goes: {route, name, toward, times}.
 * times are [{ahead (days from today), day, minute}], at most `count`, soonest first. A day that the timetable
 * does not cover, a day with no buses (doc.closed) and a route after a change that hides it give no time.
 */
export function departures(doc, id, now = Date.now(), count = 3) {
  const stop = doc.stops[id];
  if (!stop) return [];
  const {day: today, minute} = local(now), rows = new Map();
  for (const [route, toward, service, steps] of stop[3]) {
    const key = route * 1000 + toward;
    if (!rows.has(key)) rows.set(key, {route: doc.routes[route][0], name: doc.routes[route][1], toward: doc.toward[toward], order: key, times: []});
    const row = rows.get(key);
    // From yesterday, for a trip that runs past midnight.
    for (let ahead = -1; ahead <= AHEAD; ahead++) {
      const day = today + ahead, date = stamp(day);
      if (!covered(doc, day) || !runs(doc, service, day) || doc.closed.includes(date.slice(5))) continue;
      if (doc.changes.some(c => c.hide && c.route === row.route && date >= c.from)) continue;
      let t = 0;
      for (const step of steps) {
        t += step;
        const left = ahead * 1440 + t - minute;
        if (left >= 0) row.times.push({left, ahead: Math.floor((t + ahead * 1440) / 1440), day: day + Math.floor(t / 1440), minute: t % 1440});
      }
    }
  }
  return [...rows.values()].sort((a, b) => a.order - b.order).map(({order, ...r}) => {
    // Within a day of the first, so a bus that comes once a day is named once.
    const seen = new Set(), times = r.times.sort((a, b) => a.left - b.left).filter((t, _, all) => t.left - all[0].left < 1440 && !seen.has(t.left) && seen.add(t.left)).slice(0, count);
    return {...r, times};
  });
}

export const clock = minute => `${(Math.floor(minute / 60) + 11) % 12 + 1}:${String(minute % 60).padStart(2, "0")} ${minute < 720 ? "a.m." : "p.m."}`;
/** Departure times in words: "12:31, 12:46, 1:01 p.m.", with the day named when it is not today, and the wait for one within an hour. */
export function timesText(times) {
  const dayName = t => (t.ahead === 0 ? "" : t.ahead === 1 ? "tomorrow " : WEEKDAYS[weekday(t.day)] + " ");
  return times.map((t, k) => {
    const next = times[k + 1], text = clock(t.minute);
    const short = next && next.ahead === t.ahead && clock(next.minute).slice(-4) === text.slice(-4) ? text.slice(0, -5) : text;
    const day = k && times[k - 1].ahead === t.ahead ? "" : dayName(t);
    const wait = k === 0 && t.left <= 60 ? ` (${countdown(t.left * 60000, 0) === "Due" ? "due" : "in " + countdown(t.left * 60000, 0)})` : "";
    return day + short + wait;
  }).join(", ");
}

/** What to say about a stop beside its times: the route changes that reach it, and why there may be none. */
export function notes(doc, ids, now = Date.now()) {
  const out = [], {day} = local(now), date = stamp(day);
  if (!covered(doc, day)) out.push(`The timetable of ${words(doc.date)} does not cover today, so no times are shown for it.`);
  if (doc.closed.includes(date.slice(5))) out.push("No time is shown for today: CAT’s holiday list for 2025 gave no buses on Christmas Day.");
  const here = new Set(ids.flatMap(id => (doc.stops[id]?.[3] || []).map(c => doc.routes[c[0]][0])));
  for (const c of doc.changes) if (here.has(c.route)) out.push(c.say);
  return out;
}

export const routeTitle = r => (r.route === "T" ? "Trolley" : `Route ${r.route}, ${r.name}`);
