// A tap on a bus stop: its name, its routes and the next buses in CAT's timetable, on a card in the walk and
// under the city map's layer "Bus times by stop". The timetable loads when a stop is first tapped. The stop is a
// City record; its pole and flag are drawn (life-props.mjs). Scheduled times only: nothing here is live.
import {departures, notes, routeTitle, timesText, words} from "./bustimes.mjs";

const esc = s => String(s).replace(/[&<>"]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"})[c]);
const TALL = 10.2; // ft, the pole of stopMeshes
const SHARED_FT = 8; // stops whose poles stand this close are one pole to a visitor
const AGAIN_MS = 15000; // an open card is worked out again this often

export function createBusStops(ctx) {
  let doc = null, loading = null, drawnAt = 0;
  const load = () => loading ||= fetch("data/walk/timetable.json")
    .then(r => (r.ok ? r.json() : Promise.reject(new Error("timetable " + r.status))))
    .then(d => (doc = d))
    .catch(err => ((loading = null), Promise.reject(err)));

  function inner(stops) {
    if (!doc) return `<h2>${stops.map(s => esc(s.name)).join("<br>")}</h2><p role="status">Reading the timetable…</p>`;
    const now = Date.now(), ids = stops.map(s => s.id), said = `Scheduled, not live. Timetable of ${words(doc.date)}.`;
    const one = (s, head) => {
      const rows = departures(doc, s.id, now);
      return `<h2>${esc(s.name)}</h2>${head}` + (rows.length
        ? `<dl class="bus">${rows.map(r => `<dt>${esc(routeTitle(r))}${r.toward ? " · to " + esc(r.toward) : ""}</dt><dd>${r.times.length ? esc(timesText(r.times)) : "No time to show in the next week"}</dd>`).join("")}</dl>`
        : `<p>The timetable lists no bus here.</p>`);
    };
    return stops.map((s, k) => one(s, k ? "" : `<p class="sub">Charlottesville Area Transit bus stop${stops.length > 1 ? "s, on one pole" : ""}</p><p class="what">${esc(said)}</p>`)).join("") + notes(doc, ids, now).map(n => `<p class="small illus">${esc(n)}</p>`).join("") +
      `<p class="small">Holidays are not in this timetable, and a bus can be early or late. <a href="${esc(doc.schedules)}" target="_blank" rel="noopener">CAT’s schedules and changes</a>` +
      `${ctx.state.mode === "illustrated" ? ". The pole and flag are drawn, at the kerb nearest the City’s point for the stop." : "."}</p>`;
  }

  const box = () => document.querySelector("#busCard");
  const draw = (stops, html) => {
    const el = box();
    if (el && ctx.W.selected?.busStop === stops) el.innerHTML = html ?? inner(stops);
    drawnAt = performance.now();
  };
  /** The card for these stops ([{id, name}]): {selected, html}. */
  function card(stops) {
    const selected = {busStop: stops};
    if (!doc) load().then(() => draw(stops), () => draw(stops, `<h2>${esc(stops[0].name)}</h2><p>The timetable could not load. Tap the stop again to retry.</p>`));
    drawnAt = performance.now();
    return {selected, html: `<div id="busCard">${inner(stops)}</div>`};
  }

  // Where each pole stands: drawn at the kerb in Illustrated, a dot on the City's point in Geometry.
  const poles = () => ctx.state.mode === "illustrated" ? ctx.get("life").stopPoles()
    : (ctx.data.transit.bus?.stops || []).map(s => ({id: s.id, name: s.name, x: s.point[0], y: s.point[1], dot: true}));

  function pick(cx, cy, hit) {
    const {THREE, camera, renderer} = ctx, r = renderer.domElement.getBoundingClientRect(), v = new THREE.Vector3();
    const onStop = /^bus stop (posts|flags)$/.test(hit.object.name), reach = ctx.phone() ? 24 : 14, decks = ctx.get("decks");
    const screen = (x, h, y) => {
      v.set(x, h, -y).project(camera);
      return v.z > 1 ? null : [(v.x + 1) / 2 * r.width + r.left, (1 - v.y) / 2 * r.height + r.top];
    };
    const all = poles();
    let best = null;
    for (const p of all) {
      let off;
      if (onStop) off = Math.hypot(hit.point.x - p.x, -hit.point.z - p.y); // ft, the flag reaches 2 ft from its pole
      else {
        const base = decks.stand(p.x, p.y) + 0.35, far = v.set(p.x, base + (p.dot ? 0 : TALL / 2), -p.y).distanceTo(camera.position);
        if (far > 200 || hit.distance < far - 6) continue; // too far to mean it, or something stands in front
        const a = screen(p.x, base, p.y), b = p.dot ? a : screen(p.x, base + TALL, p.y);
        if (!a || !b) continue;
        const [ux, uy] = [b[0] - a[0], b[1] - a[1]], t = Math.max(0, Math.min(1, ((cx - a[0]) * ux + (cy - a[1]) * uy) / (ux * ux + uy * uy || 1)));
        off = Math.hypot(cx - a[0] - ux * t, cy - a[1] - uy * t);
        if (off > reach) continue;
      }
      if (!best || off < best.off) best = {p, off};
    }
    if (!best || (onStop && best.off > 4)) return null;
    const here = all.filter(p => Math.hypot(p.x - best.p.x, p.y - best.p.y) <= SHARED_FT);
    return card(here.sort((a, b) => (b === best.p) - (a === best.p)).map(p => ({id: p.id, name: p.name})));
  }

  /** For the city map: the next buses at the stop of the timetable nearest (x, y), within `reach` feet. "" for none. */
  async function mapText(x, y, reach) {
    const d = await load();
    let best = null, near = reach;
    for (const [id, [name, sx, sy]] of Object.entries(d.stops)) {
      const far = Math.hypot(sx - x, sy - y);
      if (far <= near) [best, near] = [{id, name}, far];
    }
    if (!best) return "";
    const rows = departures(d, best.id);
    return [`Next buses, scheduled, not live, from the timetable of ${words(d.date)}:`,
      ...rows.map(r => `${routeTitle(r)}${r.toward ? " to " + r.toward : ""}: ${r.times.length ? timesText(r.times) : "none to show in the next week"}`),
      ...notes(d, [best.id])].join("\n");
  }

  return {
    pick,
    card,
    mapText,
    frame() {
      const s = ctx.W.selected?.busStop;
      if (s && doc && box() && performance.now() - drawnAt > AGAIN_MS) draw(s);
    },
  };
}
