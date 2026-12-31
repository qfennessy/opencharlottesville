// The layers a visitor can lay over the city map (citymap.mjs), one at a time. build/map_layers.py writes them,
// and data/maplayers/index.json holds their names, colours, notes, sources and licences, so this file knows none
// of them by name. All of it is record: nothing here is drawn from a guess. A layer loads when it is chosen.
//
// Interface: createMapLayers(ctx) -> {show(name or ""), current(), loaded(), read(), paint(o, {px, ...view}), at(x, y, reach, px)}
//   LAYERS is the index, built into the walk. paint draws in feet, y up, and px is the feet in one dot of the screen. at() is the record at a point, as a sentence, or "".
//   read() is the day the records were read from the City, for a layer that says.
//   view is what a picture in squares needs (pyramid.mjs).
//   Emits "maplayer" when the layer on show changes or its records arrive, and "maplayer-more" when more of a picture has.
import {createPyramid} from "./pyramid.mjs";
import index from "../../../data/maplayers/index.json";

export const LAYERS = index.layers;
const ROOT = "data/maplayers/";
// A layer with "live" is read again from the City every day by .github/workflows/closures.yml. vercel.json serves
// that copy from this same site. A walk on somebody's own computer has only the copy in data/.
const LIVE = "data/live/", OWN = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])$/;
const DAY = new Intl.DateTimeFormat("en-CA", {timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit"});
/** Today in Charlottesville, as 2026-12-30. */
const today = () => DAY.format(new Date());

async function live(about) {
  if (!about.live || OWN.test(location.hostname)) return null;
  try {
    const r = await fetch(LIVE + about.live), d = r.ok ? await r.json() : null;
    return d && /^\d{4}-\d\d-\d\d$/.test(d.read) && Array.isArray(d.rows) ? d : null;
  } catch {
    return null;
  }
}
/** A dated row ends with its first and last day. One that is over goes, and one that has not begun takes the next colour. */
function onNow(about, doc) {
  const now = today();
  const rows = doc.rows.filter(r => r.at(-1) >= now).map(r => (r[0] === 0 && r.at(-2) > now ? [1, ...r.slice(1)] : r));
  return {...ready(about, {...doc, rows}), doc, day: now};
}

/** A row's line [x, y, dx, dy, ...] as points in feet. */
function points(line) {
  const out = [];
  let x = 0, y = 0;
  for (let k = 0; k < line.length; k += 2) out.push((x += line[k]), (y += line[k + 1]));
  return out;
}
function inside(rings, x, y) {
  let on = false;
  for (const r of rings)
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2)
      if (r[i + 1] > y !== r[j + 1] > y && x < ((r[j] - r[i]) * (y - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) on = !on;
  return on;
}
/** Feet from a point to a line. */
export function lineDistance(p, x, y) {
  let best = Infinity;
  for (let i = 2; i < p.length; i += 2) {
    const ux = p[i] - p[i - 2], uy = p[i + 1] - p[i - 1], l2 = ux * ux + uy * uy;
    const t = l2 ? Math.max(0, Math.min(1, ((x - p[i - 2]) * ux + (y - p[i - 1]) * uy) / l2)) : 0;
    best = Math.min(best, Math.hypot(p[i - 2] + ux * t - x, p[i - 1] + uy * t - y));
  }
  return best;
}
/** Half the width of a dot on the screen. */
const dotSize = (about, key) => Math.max((Array.isArray(about.dot) ? about.dot[key] : about.dot) || 5, 4);
const sentence = (say, facts) => say.replace(/\{(\d)\}/g, (_, n) => facts[n] ?? "").trim();

/** The rows of a layer file, ready to draw: one path for each line of the key, and the shapes a tap looks through. */
function ready(about, doc) {
  const paths = about.key.map(() => new Path2D()), shapes = [];
  for (const row of doc.rows) {
    const [key, a, b] = row, path = paths[key];
    if (about.kind === "dots" || about.kind === "cells") {
      const half = about.cell / 2;
      if (about.kind === "cells") path.rect(a - half, b - half, about.cell, about.cell);
      shapes.push({key, x: a, y: b, facts: row.slice(3)});
      continue;
    }
    const lines = a.map(points);
    for (const p of lines) {
      path.moveTo(p[0], p[1]);
      for (let k = 2; k < p.length; k += 2) path.lineTo(p[k], p[k + 1]);
      if (about.kind === "areas") path.closePath();
    }
    const s = {key, lines, facts: row.slice(2)};
    if (about.marks) {
      const all = lines.flat(), xs = all.filter((_, k) => k % 2 === 0), ys = all.filter((_, k) => k % 2);
      s.x = (Math.min(...xs) + Math.max(...xs)) / 2;
      s.y = (Math.min(...ys) + Math.max(...ys)) / 2;
    }
    shapes.push(s);
  }
  return {paths, shapes, read: doc.read};
}

/** The dots of one line of the key, each with a white edge. */
function spots(o, d, n, r, px) {
  const p = new Path2D();
  for (const s of d.shapes) if (s.key === n) p.moveTo(s.x + r, s.y), p.arc(s.x, s.y, r, 0, 2 * Math.PI);
  o.strokeStyle = "#fff";
  o.lineWidth = 3 * px;
  o.stroke(p);
  o.fill(p);
}

export function createMapLayers(ctx) {
  let current = null;
  const held = new Map(); // name -> what is drawn, once it is here

  let told = 0;
  const more = () => (told ||= setTimeout(() => ((told = 0), ctx.emit("maplayer-more")), 60));
  async function load(about) {
    if (about.kind === "squares") {
      const map = createPyramid(ROOT + about.folder, more);
      await map.load();
      return {map};
    }
    if (about.kind !== "picture") {
      let doc = await live(about);
      if (!doc) {
        const r = await fetch(ROOT + about.file);
        if (!r.ok) throw new Error(about.file + " " + r.status);
        doc = await r.json();
      }
      return about.dated ? onNow(about, doc) : ready(about, doc);
    }
    const im = new Image();
    im.src = ROOT + about.picture.file;
    await im.decode();
    return {im};
  }

  async function show(name) {
    const about = name ? LAYERS.find(l => l.name === name) : null;
    if (name && !about) throw new Error("no map layer " + name);
    current = about;
    ctx.emit("maplayer");
    if (!about || held.has(name)) return;
    held.set(name, await load(about));
    if (current === about) ctx.emit("maplayer");
  }

  /** What is drawn now. A walk left open overnight sorts a dated layer again by the new day, and asks for the new list. */
  function here() {
    const about = current, d = about && held.get(about.name);
    if (!d?.day || d.day === today()) return d;
    const sorted = onNow(about, d.doc);
    held.set(about.name, sorted);
    live(about).then(doc => {
      if (doc) held.set(about.name, onNow(about, doc));
      if (current === about) ctx.emit("maplayer");
    });
    return sorted;
  }

  function paint(o, {px, ...view}) {
    const d = here();
    if (!d) return;
    if (d.map) return d.map.paint(o, view);
    o.save();
    if (d.im) {
      const {west, north, cell, width, height} = current.picture;
      o.globalAlpha = 0.72;
      o.imageSmoothingEnabled = px > 1 / 4;
      o.translate(west, north);
      o.scale(1, -1);
      o.drawImage(d.im, 0, 0, width * cell, height * cell);
    } else current.key.forEach(([colour], n) => {
      o.fillStyle = o.strokeStyle = colour;
      o.lineWidth = 1.4 * px;
      if (current.kind === "areas") {
        o.globalAlpha = 0.5;
        o.fill(d.paths[n], "evenodd");
        o.globalAlpha = 1;
        o.stroke(d.paths[n]); // so a small one still shows from far off
        if (current.marks) spots(o, d, n, current.marks * px, px);
      } else if (current.kind === "cells") {
        o.globalAlpha = 0.85;
        o.fill(d.paths[n]);
      } else if (current.kind === "lines") {
        o.lineWidth = Math.max((current.wide?.[n] || 3) * px, 7);
        o.stroke(d.paths[n]);
      } else {
        spots(o, d, n, dotSize(current, n) * px, px);
      }
    });
    o.restore();
  }

  /** A picture with "say" answers for the square under the point, by its colour in the key. */
  function square(d, x, y) {
    const {west, north, cell, width, height} = current.picture, i = Math.floor((x - west) / cell), j = Math.floor((north - y) / cell);
    if (i < 0 || j < 0 || i >= width || j >= height) return "";
    const o = new OffscreenCanvas(1, 1).getContext("2d");
    o.drawImage(d.im, i, j, 1, 1, 0, 0, 1, 1);
    const [r, g, b, a] = o.getImageData(0, 0, 1, 1).data;
    const off = ([c]) => Math.abs(parseInt(c.slice(1, 3), 16) - r) + Math.abs(parseInt(c.slice(3, 5), 16) - g) + Math.abs(parseInt(c.slice(5), 16) - b);
    return a < 128 ? "" : sentence(current.say, [[...current.key].sort((p, q) => off(p) - off(q))[0][1]]);
  }

  function at(x, y, reach, px = 0) {
    const d = here();
    if (d?.im && current.say) return square(d, x, y);
    if (!d?.shapes) return "";
    // A square answers only for its own ground: next to it nothing was measured.
    if (current.kind === "cells") {
      const s = d.shapes.find(c => Math.abs(c.x - x) <= current.cell / 2 && Math.abs(c.y - y) <= current.cell / 2);
      return s ? sentence(current.say, s.facts) : "";
    }
    let best = null, near = Infinity;
    for (const s of d.shapes) {
      const far = s.lines ? (current.kind === "areas" ? (inside(s.lines, x, y) ? 0 : current.marks ? Math.hypot(s.x - x, s.y - y) : Infinity) : Math.min(...s.lines.map(p => lineDistance(p, x, y)))) : Math.hypot(s.x - x, s.y - y);
      // A dot answers over all of itself, with its white edge, however large it is.
      if (far < near && far < (current.kind === "dots" ? Math.max(reach, (dotSize(current, s.key) + 1.5) * px) : reach)) [best, near] = [s, far];
    }
    return best ? sentence(current.say || "{0}", best.facts) : current.none || "";
  }

  return {show, paint, at, current: () => current, loaded: () => !!current && held.has(current.name), read: () => (current && held.get(current.name)?.read) || ""};
}
