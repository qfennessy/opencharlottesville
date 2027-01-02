// The city map: the whole city, north up, over the walk. Drag and zoom it, tap a street or a named place,
// then Go here. Everything on it is a record: City and OpenStreetMap parks, water, buildings and rail, the
// mapped streets, the city line and the named places. The building outlines load the first time it opens
// (data/walk/outlines.json, written by bundle.mjs from the walk tiles). The map of 1907 (oldmap.mjs) can lie over
// the left part of it, up to a line that a finger, the mouse or the arrow keys move. One layer of City records
// at a time (maplayers.mjs) can be laid over it, and a tap then also says what that record is there.
//
// Find homes (find.mjs) is a panel over the map that colours the homes matching its filters.
//
// Interface: createCityMap(ctx, {find, go, goHome}) -> {open(), isOpen(), homes(ids), pickAt(clientX, clientY), look(k, x, y), view(), old()}
//   find(text) -> Promise<[{kind, name, x, y}]> (search.mjs); go(item) moves the walker, item.kind as there.
import {AIR_FT, isRunway, isTaxiway} from "./style.mjs";
import {LAYERS} from "./maplayers.mjs";
import {createFindHomes, linked} from "./find.mjs";

const OUTLINES = "data/walk/outlines.json";
const $ = s => document.querySelector(s);
const FONT = "system-ui,-apple-system,'Segoe UI',Roboto,sans-serif";
const FINGER = 22; // px round a tap in which a named place, or a named street, wins over a nearer unnamed one
const esc = s => String(s).replace(/[&<>"]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"})[c]);
const REACH_FT = 400; // a tap farther than this (and than a finger) from any street goes nowhere
const MAX_K = 1.6; // px per foot, zoomed right in

/** Outline rows [x0, y0, dx, dy, ...] in feet as one path in feet for each colour, of the chosen year (time.mjs). */
function outlinePaths(doc, time) {
  const paths = new Map();
  doc.rings.forEach((r, n) => {
    if (time.gone(doc.rows[n])) return;
    const colour = time.colour(doc.rows[n]) || "#b9c0b9";
    if (!paths.has(colour)) paths.set(colour, new Path2D());
    const p = paths.get(colour);
    let x = r[0], y = r[1];
    p.moveTo(x, y);
    for (let k = 2; k < r.length; k += 2) p.lineTo((x += r[k]), (y += r[k + 1]));
    p.closePath();
  });
  return [...paths];
}
const ringsOf = g => (!g.length ? [] : typeof g[0] === "number" ? [g] : g.flatMap(ringsOf));
function trace(p, line, close) {
  p.moveTo(line[0] / 10, line[1] / 10);
  for (let k = 2; k < line.length; k += 2) p.lineTo(line[k] / 10, line[k + 1] / 10);
  if (close) p.closePath();
}

/**
 * The point on a street nearest (x, y) feet: {name, x, y, d}, or null. A named street within `lean` feet
 * wins over a nearer driveway or parking aisle with no name.
 */
export function nearestStreet(paths, x, y, lean = 0) {
  const X = x * 10, Y = y * 10;
  let any = null, named = null;
  for (const [name, line] of paths)
    for (let k = 2; k < line.length; k += 2) {
      const ax = line[k - 2], ay = line[k - 1], ux = line[k] - ax, uy = line[k + 1] - ay, l2 = ux * ux + uy * uy;
      const t = l2 ? Math.max(0, Math.min(1, ((X - ax) * ux + (Y - ay) * uy) / l2)) : 0;
      const px = ax + ux * t, py = ay + uy * t, d = Math.hypot(px - X, py - Y) / 10;
      if (!any || d < any.d) any = {name, x: px / 10, y: py / 10, d};
      if (name && (!named || d < named.d)) named = {name, x: px / 10, y: py / 10, d};
    }
  return named && named.d <= Math.max(any.d, lean) ? named : any;
}

export function createCityMap(ctx, {find, go, goHome}) {
  const box = $("#cityMap"), canvas = $("#cityCanvas"), g = canvas.getContext("2d");
  const say = $("#cityPick"), goButton = $("#cityGo"), field = $("#citySearch"), list = $("#cityResults");
  // One drawing of the map, larger than the window; dragging and pinching move it, then it is drawn again.
  const sheet = document.createElement("canvas"), o = sheet.getContext("2d"), MARGIN = 0.25;
  // The map of 1907 has its own drawing, so the line between the years moves without drawing either map again.
  const oldSheet = document.createElement("canvas"), oo = oldSheet.getContext("2d");
  const old = () => ctx.get("oldmap"), split = $("#citySplit"), GRIP = 24; // px, half the width of the line's handle
  let k = 0, cx = 0, cy = 0, fit = 0; // px per foot, and the feet at the middle of the window
  let W = 0, H = 0, dpr = 1, drawn = null, timer = 0, queued = false;
  let layers = null, layersFor = null, outlines = null, shapes = [], shapesFor = -1, asked = false, chosen = null, aiming = false;

  // The Rivanna Trail can be chosen as a street can, so Go here lands on it.
  const paths = () => [...((ctx.data.streets && ctx.data.streets.paths) || []), ...((ctx.data.trail && ctx.data.trail.paths) || [])];
  const toScreen = (x, y) => [W / 2 + (x - cx) * k, H / 2 - (y - cy) * k];
  const toFeet = (px, py) => [cx + (px - W / 2) / k, cy - (py - H / 2) / k];

  // ---------- the records ----------

  function gather() {
    const raw = ctx.data.today || ctx.data.layers || {};
    if (layers && layersFor === raw) return;
    layersFor = raw;
    const fills = keys => keys.flatMap(key => raw[key] || []).filter(f => f.kind !== "line" && f.kind !== "point").map(f => {
      const p = new Path2D();
      for (const r of ringsOf(f.g)) trace(p, r, true);
      return p;
    });
    const lined = (features, keep = () => true) => {
      const p = new Path2D();
      for (const f of features) if (keep(f)) for (const r of ringsOf(f.g)) trace(p, r, false);
      return p;
    };
    const streets = (raw["osm:streets"] || []), kind = f => (f.tags && f.tags.highway) || "";
    const major = /^(motorway|trunk|primary|secondary)/, small = /^(service|track|construction)$/;
    const line = new Path2D();
    for (const r of ctx.data.boundary || []) trace(line, r, true);
    const rail = new Path2D();
    for (const s of (ctx.data.transit && ctx.data.transit.rail && ctx.data.transit.rail.shapes) || []) trace(rail, s.line.flat().map(v => v * 10), false);
    layers = {
      parks: fills(["osm:parks", "city:parks-rec", "city:cemeteries"]), water: fills(["osm:water", "city:ponds"]),
      runways: lined((raw["osm:aeroway"] || []).filter(f => f.kind === "line" && isRunway(f))), taxiways: lined((raw["osm:aeroway"] || []).filter(f => f.kind === "line" && isTaxiway(f))),
      aprons: fills(["osm:aeroway"]), streams: lined((raw["osm:water"] || []).filter(f => f.kind === "line")),
      small: lined(streets, f => small.test(kind(f))), streets: lined(streets, f => !small.test(kind(f)) && !major.test(kind(f))),
      major: lined(streets, f => major.test(kind(f))), line, rail,
      names: streets.filter(f => f.tags && f.tags.name && !small.test(kind(f))).flatMap(f => ringsOf(f.g).map(r => ({name: f.tags.name, r, major: major.test(kind(f))})))
        .sort((a, b) => b.major - a.major || b.r.length - a.r.length),
    };
  }
  function loadOutlines() {
    if (asked) return;
    asked = true;
    fetch(OUTLINES).then(r => (r.ok ? r.json() : Promise.reject(new Error(OUTLINES + " " + r.status)))).then(d => {
      outlines = d;
      redraw();
    }).catch(err => {
      asked = false;
      console.warn("the city map has no buildings", err);
    });
  }

  // ---------- drawing ----------

  function paintSheet() {
    gather();
    const w = W * (1 + 2 * MARGIN), h = H * (1 + 2 * MARGIN);
    sheet.width = Math.round(w * dpr);
    sheet.height = Math.round(h * dpr);
    drawn = {k, cx, cy, w, h};
    o.setTransform(dpr, 0, 0, dpr, 0, 0);
    o.fillStyle = "#f7f4e8";
    o.fillRect(0, 0, w, h);
    o.save();
    o.translate(w / 2 - cx * k, h / 2 + cy * k);
    o.scale(k, -k);
    const px = 1 / k; // one screen pixel, in feet
    o.lineCap = o.lineJoin = "round";
    o.fillStyle = "#d3e0c2";
    for (const p of layers.parks) o.fill(p, "evenodd");
    o.fillStyle = "#a8cbd9";
    for (const p of layers.water) o.fill(p, "evenodd");
    const stroke = (p, colour, width) => {
      o.strokeStyle = colour;
      o.lineWidth = width;
      o.stroke(p);
    };
    stroke(layers.streams, "#a8cbd9", Math.max(1.2 * px, 8));
    o.fillStyle = "#dcdad3";
    for (const p of layers.aprons) o.fill(p, "evenodd");
    stroke(layers.taxiways, "#dcdad3", AIR_FT.taxiway);
    o.lineCap = "butt"; // a runway ends square
    stroke(layers.runways, "#b9b7b3", AIR_FT.runway);
    o.lineCap = "round";
    if (outlines) {
      const time = ctx.get("time"), ages = time.on() && time.ages();
      if (shapesFor !== time.version()) [shapes, shapesFor] = [outlinePaths(outlines, time), time.version()];
      for (const [colour, p] of shapes) {
        o.fillStyle = colour;
        o.fill(p, "evenodd");
        // Seen from far off, a house coloured by age is smaller than a pixel: a thin edge keeps it readable.
        if (ages && k < 0.12) stroke(p, colour, 1.1 * px);
      }
    }
    // Streets at their mapped class: a width in feet, never thinner than reads on the screen.
    const small = Math.max(0.6 * px, 11), street = Math.max(1.3 * px, 24), major = Math.max(2.6 * px, 36), edge = k > 0.09 ? 1.6 * px : 0;
    if (k > 0.05) stroke(layers.small, k > 0.2 ? "#ffffff" : "#e3dfd0", small);
    if (edge) stroke(layers.streets, "#c9c4b2", street + edge);
    stroke(layers.major, "#c8a45a", major + Math.max(edge, 0.8 * px));
    stroke(layers.streets, k > 0.09 ? "#ffffff" : "#c4bfae", street);
    stroke(layers.major, "#f8dfa0", major);
    stroke(layers.rail, "#7d8790", Math.max(1.4 * px, 5));
    ctx.get("maplayers").paint(o, {px, cx, cy, k, w, h, dpr});
    homes.paint(o, {px, k});
    o.setLineDash([9 * px, 6 * px]);
    stroke(layers.line, "#c4521f", 2 * px);
    o.setLineDash([]);
    o.restore();
    labels(w, h);
    paintOld();
  }

  function paintOld() {
    if (!old().on()) return;
    const {w, h, k, cx, cy} = drawn;
    oldSheet.width = sheet.width;
    oldSheet.height = sheet.height;
    // Where 1907 has no sheet, today's map shows through, paler.
    oo.fillStyle = "#f7f4e8c4";
    oo.fillRect(0, 0, oldSheet.width, oldSheet.height);
    old().paint(oo, {cx, cy, k, w, h, dpr});
  }
  const lineAt = () => GRIP + (W - 2 * GRIP) * split.value / 100;

  // Names: the places first, then streets along their lines where there is room.
  function labels(w, h) {
    const taken = [], X = x => w / 2 + (x - cx) * k, Y = y => h / 2 - (y - cy) * k;
    const free = (a, b, c, d) => !taken.some(t => a < t[2] && c > t[0] && b < t[3] && d > t[1]);
    const text = (s, x, y, colour) => {
      o.lineWidth = 3.5;
      o.strokeStyle = "#fffdf6e6";
      o.strokeText(s, x, y);
      o.fillStyle = colour;
      o.fillText(s, x, y);
    };
    o.lineJoin = "round";
    o.textBaseline = "middle";
    const dots = ctx.data.manifest.places.map(p => ({name: p.name, x: X(p.point[0] / 10), y: Y(p.point[1] / 10)}));
    for (const d of dots) taken.push([d.x - 11, d.y - 8, d.x + 11, d.y + 8]);
    o.font = "700 13px " + FONT;
    o.textAlign = "left";
    const left = (w - W) / 2, right = left + W; // the window, inside the sheet
    for (const d of dots) {
      const tw = o.measureText(d.name).width, seen = d.x > left && d.x < right;
      // Right of the dot, left of it, over it or under it. No name runs off the edge of the window.
      for (const [at, dy] of [[d.x + 12, 0], [d.x - 12 - tw, 0], [d.x - tw / 2, -17], [d.x - tw / 2, 17]]) {
        const x0 = seen && dy ? Math.max(left + 4, Math.min(right - 4 - tw, at)) : at;
        if (seen && (x0 < left + 3 || x0 + tw > right - 3)) continue;
        if (!free(x0, d.y + dy - 8, x0 + tw, d.y + dy + 8)) continue;
        taken.push([x0 - 2, d.y + dy - 9, x0 + tw + 2, d.y + dy + 9]);
        text(d.name, x0, d.y + dy, "#0f5661");
        break;
      }
    }
    o.textAlign = "center";
    const placed = new Map();
    for (const {name, r, major} of layers.names) {
      if (!major && k < 0.1) continue;
      const pts = [];
      for (let i = 0; i < r.length; i += 2) pts.push([X(r[i] / 10), Y(r[i + 1] / 10)]);
      let len = 0;
      for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      o.font = `${major ? 650 : 550} ${major ? 12.5 : 11.5}px ${FONT}`;
      const tw = o.measureText(name).width;
      if (len < tw + 8) continue;
      // The two points half a name either side of the middle: their chord carries the name if it is straight.
      const along = s => {
        for (let i = 1; i < pts.length; i++) {
          const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
          if (s <= d || i === pts.length - 1) return pts[i - 1].map((v, q) => v + (pts[i][q] - v) * (d ? Math.min(1, s / d) : 0));
          s -= d;
        }
      };
      const a = along(len / 2 - tw / 2), b = along(len / 2 + tw / 2), x = (a[0] + b[0]) / 2, y = (a[1] + b[1]) / 2;
      if (x < 0 || y < 0 || x > w || y > h || Math.hypot(b[0] - a[0], b[1] - a[1]) < tw * 0.94) continue;
      if ((placed.get(name) || []).some(p => Math.hypot(p[0] - x, p[1] - y) < 380)) continue;
      let turn = Math.atan2(b[1] - a[1], b[0] - a[0]);
      if (Math.abs(turn) > Math.PI / 2) turn += Math.PI;
      const bw = Math.abs(Math.cos(turn)) * tw / 2 + 7, bh = Math.abs(Math.sin(turn)) * tw / 2 + 7;
      if (!free(x - bw, y - bh, x + bw, y + bh)) continue;
      taken.push([x - bw, y - bh, x + bw, y + bh]);
      placed.set(name, [...(placed.get(name) || []), [x, y]]);
      o.save();
      o.translate(x, y);
      o.rotate(turn);
      text(name, 0, 0, "#263752");
      o.restore();
    }
  }

  function show() {
    queued = false;
    if (!box.open || !drawn) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = "#f7f4e8";
    g.fillRect(0, 0, W, H);
    const s = k / drawn.k, w = drawn.w * s, h = drawn.h * s;
    const x0 = W / 2 + (drawn.cx - cx) * k - w / 2, y0 = H / 2 - (drawn.cy - cy) * k - h / 2;
    g.drawImage(sheet, x0, y0, w, h);
    const line = old().on() ? lineAt() : 0;
    if (line) {
      g.save();
      g.beginPath();
      g.rect(0, 0, line, H);
      g.clip();
      g.drawImage(oldSheet, x0, y0, w, h);
      g.restore();
    }
    const dot = (x, y, r, fill) => {
      g.beginPath();
      g.arc(x, y, r, 0, 2 * Math.PI);
      g.fillStyle = fill;
      g.strokeStyle = "#fff";
      g.lineWidth = 2;
      g.fill();
      g.stroke();
    };
    for (const p of ctx.data.manifest.places) dot(...toScreen(p.point[0] / 10, p.point[1] / 10), 6, "#176e7b");
    const me = ctx.get("movement").position(), [mx, my] = toScreen(me.x, me.y);
    g.save();
    g.translate(mx, my);
    g.beginPath();
    g.arc(0, 0, 19, 0, 2 * Math.PI);
    g.fillStyle = "#e3552733";
    g.fill();
    g.rotate(me.yaw);
    g.beginPath();
    g.moveTo(0, -13);
    g.lineTo(9, 9);
    g.lineTo(0, 5);
    g.lineTo(-9, 9);
    g.closePath();
    g.strokeStyle = "#fff";
    g.lineWidth = 4;
    g.lineJoin = "round";
    g.stroke();
    g.fillStyle = "#e35527";
    g.fill();
    g.restore();
    if (chosen) {
      const [x, y] = toScreen(chosen.x, chosen.y);
      g.beginPath();
      g.moveTo(x, y);
      g.bezierCurveTo(x - 4, y - 12, x - 12, y - 15, x - 12, y - 25);
      g.arc(x, y - 25, 12, Math.PI, 0);
      g.bezierCurveTo(x + 12, y - 15, x + 4, y - 12, x, y);
      g.fillStyle = "#263752";
      g.strokeStyle = "#fff";
      g.lineWidth = 2.5;
      g.stroke();
      g.fill();
      dot(x, y - 25, 4, "#fff");
    }
    if (line) {
      g.fillStyle = "#fff";
      g.fillRect(line - 2.5, 0, 5, H);
      g.fillStyle = "#263752";
      g.fillRect(line - 1, 0, 2, H);
      g.font = "700 14px " + FONT;
      g.textBaseline = "middle";
      const y = H * 0.62 + GRIP + 18; // under the handle (walk.css)
      for (const [text, side] of [["1907", -1], ["Today", 1]]) {
        const tw = g.measureText(text).width + 16, x = side < 0 ? line - 6 - tw : line + 6;
        if (x < 2 || x + tw > W - 2) continue;
        g.fillStyle = "#263752";
        g.fillRect(x, y - 13, tw, 26);
        g.fillStyle = "#fff";
        g.textAlign = "left";
        g.fillText(text, x + 8, y + 1);
      }
    }
    if (aiming) {
      // The keyboard's aim: Enter chooses the street under it.
      g.beginPath();
      for (const [a, b] of [[-14, -5], [5, 14]]) {
        g.moveTo(W / 2 + a, H / 2);
        g.lineTo(W / 2 + b, H / 2);
        g.moveTo(W / 2, H / 2 + a);
        g.lineTo(W / 2, H / 2 + b);
      }
      g.strokeStyle = "#263752";
      g.lineWidth = 2.5;
      g.stroke();
    }
  }
  const queue = () => queued || ((queued = true), requestAnimationFrame(show));
  function redraw() {
    if (!box.open || !W) return;
    clearTimeout(timer);
    paintSheet();
    queue();
  }
  /** Show the move at once from the last drawing, and draw it sharp when the hand rests. */
  function moved() {
    const b = ctx.data.terrain.bounds;
    cx = Math.min(b.east, Math.max(b.west, cx));
    cy = Math.min(b.north, Math.max(b.south, cy));
    queue();
    clearTimeout(timer);
    timer = setTimeout(redraw, 140);
  }
  function zoom(by, px = W / 2, py = H / 2) {
    const [x, y] = toFeet(px, py);
    k = Math.min(MAX_K, Math.max(fit * 0.7, k * by));
    cx = x - (px - W / 2) / k;
    cy = y + (py - H / 2) / k;
    moved();
  }
  function measure() {
    const b = canvas.getBoundingClientRect();
    if (!b.width || !b.height) return;
    [W, H] = [b.width, b.height];
    dpr = Math.min(2, devicePixelRatio || 1);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    // The whole walk: the city line and the areas beyond it, with a little room round them.
    const around = rings => {
      const r = rings.flat(), xs = r.filter((_, i) => i % 2 === 0), ys = r.filter((_, i) => i % 2);
      return r.length ? [Math.min(...xs) / 10, Math.min(...ys) / 10, Math.max(...xs) / 10, Math.max(...ys) / 10] : [-10000, -10000, 12500, 12500];
    };
    const scale = e => Math.min(W / (e[2] - e[0]), H / (e[3] - e[1])) * 0.95;
    const city = around(ctx.data.boundary || []), all = around([...(ctx.data.boundary || []), ...(ctx.data.manifest.areas || []).flatMap(a => a.outline)]);
    fit = scale(all);
    if (!k) {
      // It opens on the city for someone in the city, so its streets are large enough to tap, and on the whole walk for the rest.
      const {x, y} = ctx.get("movement").position(), e = x > city[0] && x < city[2] && y > city[1] && y < city[3] ? city : all;
      [k, cx, cy] = [scale(e), (e[0] + e[2]) / 2, (e[1] + e[3]) / 2];
    }
    k = Math.max(fit * 0.7, k);
  }

  // ---------- find homes ----------

  // The street a home's address names, or else the nearest one.
  const WORDS = {street: "st", avenue: "ave", road: "rd", drive: "dr", lane: "ln", court: "ct", place: "pl", circle: "cir", terrace: "ter", boulevard: "blvd", parkway: "pkwy", square: "sq",
    highway: "hwy", northwest: "nw", northeast: "ne", southwest: "sw", southeast: "se", north: "n", south: "s", east: "e", west: "w"};
  const plainStreet = s => s.toLowerCase().replace(/[.']/g, "").split(/\s+/).map(w => WORDS[w] || w).join(" ");
  function front(h) {
    const name = plainStreet(h.address.replace(/^\S*\d\S*\s+/, ""));
    const named = nearestStreet(paths().filter(p => p[0] && plainStreet(p[0]) === name), h.x, h.y);
    const s = named && named.d < REACH_FT ? named : nearestStreet(paths(), h.x, h.y);
    return s ? {x: s.x, y: s.y} : {x: h.x, y: h.y};
  }
  /** Move the middle of the map into the part the panel leaves open (1), or back (-1). */
  function clear(way) {
    if (!W || !k) return;
    if (innerWidth <= 790) cy -= (way * H * 0.33) / k;
    else cx += (way * 180) / k;
    moved();
  }
  const homes = createFindHomes(ctx, {
    redraw: () => redraw(),
    front,
    clear: way => clear(way),
    /** The outlines of these buildings as one path in feet, or null while they load. */
    outline(rows) {
      if (!outlines) return null;
      const want = new Set(rows);
      return {path: outlinePaths({rows: outlines.rows.filter(r => want.has(r)), rings: outlines.rings.filter((_, n) => want.has(outlines.rows[n]))},
        {gone: () => false, colour: () => ""})[0]?.[1] || new Path2D()};
    },
    /** Bring a home into the part of the map the panel leaves open. */
    look(x, y) {
      if (!W) return;
      const b = canvas.getBoundingClientRect(), p = $("#findHomes").getBoundingClientRect(), phone = p.width > b.width * 0.9;
      k = Math.max(k, 0.5);
      cx = x + (phone ? 0 : Math.min(360, p.width || 360) / 2 / k);
      cy = y - (phone ? b.height * 0.3 : 0) / k;
      moved();
    },
    go(h, at) {
      box.close();
      goHome(h, at);
      ctx.renderer.domElement.focus({preventScroll: true});
    },
  });

  // ---------- choosing ----------

  function choose(item, note) {
    chosen = item;
    say.textContent = item ? item.name || "A street with no recorded name" : note || "Tap a street or a place.";
    goButton.hidden = !item;
    $("#cityRecord").textContent = "";
    queue();
  }
  /** What the layer on show records where the map was tapped. */
  function sayRecord(px, py) {
    const layers = ctx.get("maplayers"), at = toFeet(px, py), said = layers.at(...at, FINGER / 2 / k, 1 / k), record = $("#cityRecord");
    record.textContent = said;
    // A bus stop also gets its next buses (busstops.mjs), once the timetable is here.
    if (said && layers.current()?.name === "bus-times") ctx.get("busstops").mapText(...at, Math.max(FINGER / 2, 7) / k)
      .then(next => next && record.textContent === said && (record.textContent = said + "\n\n" + next), () => {});
  }
  function pickAt(clientX, clientY) {
    const b = canvas.getBoundingClientRect(), px = clientX - b.left, py = clientY - b.top;
    choosePoint(px, py);
    sayRecord(px, py);
  }
  function choosePoint(px, py) {
    let best = null, bd = FINGER;
    for (const p of ctx.data.manifest.places) {
      const [x, y] = toScreen(p.point[0] / 10, p.point[1] / 10), d = Math.hypot(x - px, y - py);
      if (d < bd) [best, bd] = [p, d];
    }
    if (best) return choose({kind: "Place", name: best.name, x: best.point[0] / 10, y: best.point[1] / 10});
    if (homes.tap(toScreen, px, py)) return choose(null);
    const lean = FINGER / k, s = nearestStreet(paths(), ...toFeet(px, py), lean);
    if (!s) return choose(null, "The streets are still loading. Try again in a moment.");
    if (s.d > Math.max(REACH_FT, lean)) return choose(null, "There is no street near there. Tap closer to one.");
    choose({kind: "Street", name: s.name, x: s.x, y: s.y});
  }
  function leave() {
    const item = chosen;
    if (!item) return;
    box.close();
    go(item);
    ctx.renderer.domElement.focus({preventScroll: true});
  }

  // ---------- hands ----------

  const touches = new Map();
  let start = null;
  const local = e => {
    const b = canvas.getBoundingClientRect();
    return [e.clientX - b.left, e.clientY - b.top];
  };
  canvas.addEventListener("pointerdown", e => {
    if (e.button) return;
    canvas.setPointerCapture(e.pointerId);
    touches.set(e.pointerId, local(e));
    if (touches.size === 1) start = {at: local(e), moved: false};
    else if (start) start.moved = true;
    aiming = false;
  });
  canvas.addEventListener("pointermove", e => {
    const was = touches.get(e.pointerId);
    if (!was) return;
    const now = local(e), others = [...touches].filter(([id]) => id !== e.pointerId).map(t => t[1]);
    if (start && !start.moved) {
      if (Math.hypot(now[0] - start.at[0], now[1] - start.at[1]) < 7) return;
      start.moved = true;
    }
    touches.set(e.pointerId, now);
    if (others.length) {
      // Pinch: the feet under the middle of the two fingers stay under it.
      const p = others[0], a = Math.hypot(was[0] - p[0], was[1] - p[1]), b = Math.hypot(now[0] - p[0], now[1] - p[1]);
      cx -= (now[0] - was[0]) / 2 / k;
      cy += (now[1] - was[1]) / 2 / k;
      zoom(a > 1 ? b / a : 1, (now[0] + p[0]) / 2, (now[1] + p[1]) / 2);
      return;
    }
    cx -= (now[0] - was[0]) / k;
    cy += (now[1] - was[1]) / k;
    moved();
  });
  const lift = e => {
    if (!touches.delete(e.pointerId) || touches.size) return;
    if (e.type === "pointerup" && start && !start.moved) pickAt(e.clientX, e.clientY);
    start = null;
  };
  canvas.addEventListener("pointerup", lift);
  canvas.addEventListener("pointercancel", lift);
  canvas.addEventListener("wheel", e => {
    e.preventDefault();
    zoom(Math.exp(-Math.max(-60, Math.min(60, e.deltaY * (e.deltaMode ? 20 : 1))) * (e.ctrlKey ? 0.012 : 0.005)), ...local(e));
  }, {passive: false});

  const home = () => {
    const me = ctx.get("movement").position();
    [cx, cy, k] = [me.x, me.y, Math.max(k, 0.25)];
    moved();
  };
  canvas.addEventListener("keydown", e => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const step = 90 / k, to = {ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step]}[e.key];
    if (to) {
      cx += to[0];
      cy += to[1];
      moved();
    } else if (e.key === "+" || e.key === "=") zoom(1.5);
    else if (e.key === "-" || e.key === "_") zoom(1 / 1.5);
    else if (e.key === "Enter" || e.key === " ") {
      const b = canvas.getBoundingClientRect();
      pickAt(b.left + W / 2, b.top + H / 2);
      if (chosen) goButton.focus();
    } else return;
    aiming = true;
    e.preventDefault();
  });
  canvas.addEventListener("blur", () => ((aiming = false), queue()));
  $("#cityIn").addEventListener("click", () => zoom(1.7));
  $("#cityOut").addEventListener("click", () => zoom(1 / 1.7));
  $("#cityMe").addEventListener("click", home);
  $("#cityClose").addEventListener("click", () => box.close());
  goButton.addEventListener("click", leave);

  // ---------- the map of 1907 ----------

  const oldButton = $("#cityOld"), oldNote = $("#cityOldNote");
  let warned = false, closings = 0; // closings: a wait begun in one opening of the map must not move the next
  function saySplit() {
    split.setAttribute("aria-valuetext", `1907 on ${split.value} percent of the map, today on the rest`);
    queue();
  }
  /** The note holds the keyboard: nothing else in the map answers until it is put away. */
  function note(show) {
    oldNote.hidden = !show;
    for (const el of box.querySelectorAll(".cityTop, .cityBar, .cityStage > :not(#cityOldNote)")) el.inert = show;
  }
  async function showOld(on) {
    note(false);
    const ready = old().set(on), opening = closings;
    oldButton.setAttribute("aria-pressed", String(on));
    $("#cityOldKey").hidden = split.hidden = $("#cityOldCredit").hidden = !on;
    $("#map span").textContent = on ? "1907 map" : "City map";
    if (!on) return void redraw();
    saySplit();
    await ready;
    if (!old().on() || opening !== closings) return;
    // Close enough to read, over the walker if the old map reaches there, or else over Main Street.
    const me = ctx.get("movement").position();
    if (!old().covers(cx, cy) || k < 0.2) [cx, cy] = old().covers(me.x, me.y) ? [me.x, me.y] : [2450, -2190];
    k = Math.max(k, 0.3);
    moved();
    redraw();
  }
  oldButton.addEventListener("click", () => {
    if (old().on() || warned) return showOld(!old().on());
    note(true);
    $("#cityOldYes").focus();
  });
  $("#cityOldYes").addEventListener("click", () => {
    warned = true;
    showOld(true);
    split.focus({preventScroll: true});
  });
  const notNow = () => {
    note(false);
    oldButton.focus();
  };
  $("#cityOldNo").addEventListener("click", notNow);
  oldNote.addEventListener("keydown", e => {
    if (e.key !== "Escape") return;
    e.preventDefault(); // Esc puts the note away, not the whole map
    notNow();
  });
  split.addEventListener("input", saySplit);
  ctx.on("oldmap", () => {
    if (!box.open || !drawn) return;
    paintOld();
    queue();
  });

  // ---------- a layer of records ----------

  const pickLayer = $("#cityLayer"), layerKey = $("#cityLayerKey");
  const layersHere = () => ctx.get("maplayers");
  for (const l of LAYERS) {
    let group = [...pickLayer.children].find(g => g.label === l.group && g.localName === "optgroup");
    if (!group) {
      group = document.createElement("optgroup");
      group.label = l.group;
      pickLayer.append(group);
    }
    group.append(new Option(l.title, l.name));
  }
  function sayLayer() {
    const l = layersHere().current();
    layerKey.hidden = !l;
    $("#cityRecord").textContent = "";
    if (!l) return void (layerKey.innerHTML = "");
    layerKey.innerHTML = `<summary>${esc(l.title)}</summary><ul>${l.key.map(([colour, text]) => `<li><i style="background:${colour}"></i>${esc(text)}</li>`).join("")}</ul>` +
      `<p>${esc(l.note)}${layersHere().read() ? ` Read from the City on ${new Date(layersHere().read() + "T12:00Z").toLocaleDateString("en-US", {month: "long", day: "numeric", year: "numeric"})}.` : ""}</p><p><a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.source)}</a>. ${esc(l.licence)}.</p>`;
  }
  pickLayer.addEventListener("change", () => {
    layerKey.open = !ctx.phone();
    const asked = pickLayer.value;
    layersHere().show(asked).catch(err => {
      console.warn("the map layer did not load", err);
      if (pickLayer.value !== asked) return; // another layer has been chosen since
      pickLayer.value = "";
      layersHere().show("");
      say.textContent = "That layer could not load. Try again.";
    });
  });
  ctx.on("maplayer", () => {
    sayLayer();
    redraw();
  });
  ctx.on("maplayer-more", redraw);

  // ---------- search ----------

  let found = [], active = 0, ask = 0;
  function showFound() {
    list.replaceChildren(...found.map((it, i) => {
      const b = document.createElement("button"), name = document.createElement("span"), kind = document.createElement("small");
      b.type = "button";
      b.setAttribute("role", "option");
      b.setAttribute("aria-selected", String(i === active));
      name.textContent = it.name;
      kind.textContent = it.detail || it.kind;
      b.append(name, kind);
      b.addEventListener("click", () => take(it));
      return b;
    }));
    if (!found.length && field.value.trim().length > 1) {
      const p = document.createElement("p");
      p.textContent = "No Charlottesville street, place, shop or address matches.";
      list.replaceChildren(p);
    }
  }
  function take(it) {
    ask++;
    found = [];
    field.value = it.name;
    list.replaceChildren();
    [cx, cy, k] = [it.x, it.y, Math.max(k, 0.3)];
    choose(it);
    moved();
    goButton.focus();
  }
  field.addEventListener("focus", () => field.select());
  field.addEventListener("input", async () => {
    const mine = ++ask, items = await find(field.value);
    if (mine !== ask) return;
    [found, active] = [items, 0];
    showFound();
  });
  field.addEventListener("keydown", e => {
    if (e.key === "Enter") {
      e.preventDefault();
      if (found[active]) take(found[active]);
    } else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && found.length) {
      e.preventDefault();
      active = (active + (e.key === "ArrowDown" ? 1 : found.length - 1)) % found.length;
      showFound();
    } else if (e.key === "Escape" && list.childElementCount) {
      e.preventDefault(); // the first Esc puts the list away, the next one closes the map
      ask++;
      found = [];
      list.replaceChildren();
    }
  });

  // The walk listens for its keys on the window: none of the map's keys may move the walker.
  box.addEventListener("keydown", e => e.stopPropagation());
  box.addEventListener("close", () => {
    closings++;
    note(false);
    clearTimeout(timer);
    touches.clear();
  });
  addEventListener("resize", () => {
    if (!box.open) return;
    measure();
    redraw();
  });
  for (const event of ["layers", "whole"]) ctx.on(event, () => box.open && (measure(), redraw()));

  function open() {
    if (box.open) return;
    ctx.get("movement").setWalking(false);
    k = 0;
    found = [];
    field.value = "";
    list.replaceChildren();
    box.showModal();
    const time = ctx.get("time");
    $("#cityTitle").textContent = time.past() ? "City map, " + time.year() : "City map";
    $("#cityYears").innerHTML = time.mapNote();
    $("#cityYears").hidden = !time.on();
    choose(null);
    measure();
    if (homes.isOpen()) clear(1);
    redraw();
    loadOutlines();
    // Opened from the trail, the map shows the loop, unless another layer is already on.
    if (ctx.get("movement").trail() && !pickLayer.value) {
      pickLayer.value = "rivanna-trail";
      pickLayer.dispatchEvent(new Event("change"));
    }
    canvas.focus({preventScroll: true});
  }
  /** Put (x, y) feet in the middle, at `scale` px a foot. */
  function look(scale, x, y) {
    [k, cx, cy] = [scale, x, y];
    moved();
  }
  /** A shared link's list of homes (#homes=...). */
  function showHomes(hash) {
    const ids = linked(hash);
    if (!ids) return false;
    open();
    homes.shared(ids);
    return true;
  }
  return {open, isOpen: () => box.open, homes: showHomes, pickAt, look, view: () => ({k, cx, cy, fit, toScreen, chosen, buildings: !!outlines}), old: () => ({on: old().on(), line: lineAt()})};
}
