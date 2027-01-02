// The round minimap, after the Cambridge walk: about 700 ft across, north up, centred on the walker,
// with MassGIS parcels and structures from the loaded walk tiles, the mapped street centrelines
// (data.streets.paths), the town line, the named places and an arrow for the heading. With the
// map of 1907 on (oldmap.mjs), it shows that instead. Everything on it is a record; nothing is illustration. A click or tap opens the city map (citymap.mjs).
//
// From the air it shows more of the city, and more the higher one is: the streets everywhere, the buildings where they are loaded, and the water.
//
// Interface: createMinimap(ctx, canvas) -> {draw(force), view()}
import {facing} from "./compass.mjs";
import {AIR_FT} from "./style.mjs";

const SIZE = 344, C = SIZE / 2, FOOT = 0.49; // px per ft on foot
const ACROSS = 275; // px gathered around the anchor
/** How many feet the map shows across, `up` ft over the ground in the air. */
export const spanAt = up => 1400 + 5 * Math.max(0, up);

export function createMinimap(ctx, canvas) {
  const g = canvas.getContext("2d");
  canvas.width = canvas.height = SIZE;
  let lots = [], shapes = [], roads = [], anchor = null, tilesSeen = -1, yearSeen = -1, pathsSeen = null, oldSeen = -1, shown = "";
  let at = null, K = FOOT, drawnAt = FOOT, REACH = ACROSS / FOOT; // px per ft now, px per ft of the picture that is kept, and how far that one reaches
  const near = (box, x, y) => box[0] < x + REACH && box[2] > x - REACH && box[1] < y + REACH && box[3] > y - REACH;
  const boxOf = (rings, out) => {
    for (const r of rings) for (let k = 0; k < r.length; k += 2) {
      if (r[k] < out[0]) out[0] = r[k];
      if (r[k] > out[2]) out[2] = r[k];
      if (r[k + 1] < out[1]) out[1] = r[k + 1];
      if (r[k + 1] > out[3]) out[3] = r[k + 1];
    }
    return out;
  };
  const cache = new WeakMap();
  function box(item, polys) {
    if (!cache.has(item)) {
      const b = [Infinity, Infinity, -Infinity, -Infinity];
      for (const p of polys) boxOf(p, b);
      cache.set(item, b.map(v => v / 10));
    }
    return cache.get(item);
  }
  function gather(x, y) {
    anchor = [x, y];
    tilesSeen = ctx.W.tiles.size;
    yearSeen = ctx.get("time").version();
    oldSeen = ctx.get("oldmap").version();
    lots = [];
    shapes = [];
    for (const t of ctx.W.tiles.values()) {
      if (!t.data) continue;
      for (const p of t.data.p || []) if (near(box(p, p[3]), x, y)) lots.push(p[3]);
      for (const b of t.data.b || []) if (near(box(b, b[5]), x, y)) {
        const time = ctx.get("time");
        if (!time.gone(b[0])) shapes.push([b[5], time.colour(b[0]) || "#9faeac"]);
      }
    }
    const paths = (ctx.data.streets && ctx.data.streets.paths) || [];
    pathsSeen = ctx.data.streets && ctx.data.streets.paths;
    roads = paths.filter(p => near(box(p, [[p[1]]]), x, y)).map(p => p[1]);
  }

  // The record layers are drawn once around an anchor into a larger offscreen canvas; each frame
  // only shifts it and draws the places and the arrow.
  const OFF = 2 * ACROSS, off = document.createElement("canvas");
  off.width = off.height = OFF;
  const o = off.getContext("2d");
  function paint() {
    const [ax, ay] = anchor, K = drawnAt, wide = K < FOOT * 0.9, line = (ft, px) => Math.max(ft * 10, px / K * 10);
    o.setTransform(1, 0, 0, 1, 0, 0);
    o.fillStyle = wide ? "#dfe5d7" : "#f9f7ee"; // from higher up no lots are drawn: all the land has their colour
    o.fillRect(0, 0, OFF, OFF);
    o.save();
    o.translate(OFF / 2 - K * ax, OFF / 2 + K * ay);
    o.scale(K / 10, -K / 10);
    const ring = (r, close) => {
      o.moveTo(r[0], r[1]);
      for (let i = 2; i < r.length; i += 2) o.lineTo(r[i], r[i + 1]);
      if (close) o.closePath();
    };
    o.beginPath();
    if (!wide) for (const p of lots) for (const poly of p) for (const r of poly) ring(r, true);
    o.fillStyle = "#dfe5d7";
    o.fill("evenodd");
    o.strokeStyle = "#bccbbd";
    o.lineWidth = 10;
    o.stroke();
    if (wide) for (const [key, colour] of [["osm:parks", "#c3d8b4"], ["osm:water", "#a5c8d6"]]) {
      o.beginPath();
      for (const f of ctx.data.layers?.[key] || []) if (f.kind !== "line" && near(box(f, [f.g]), ax, ay)) for (const r of f.g) ring(r, true);
      o.fillStyle = colour;
      o.fill("evenodd");
    }
    // The airport's aprons, taxiways and runway.
    const air = ctx.data.layers?.["osm:aeroway"] || [];
    o.fillStyle = o.strokeStyle = "#cfccc4";
    o.lineCap = "butt";
    for (const f of air) {
      o.beginPath();
      for (const r of f.g) ring(r, f.kind !== "line");
      o.lineWidth = AIR_FT[f.tags.aeroway] * 10;
      if (f.kind === "line") o.stroke();
      else o.fill("evenodd");
    }
    for (const colour of new Set(shapes.map(s => s[1]))) {
      o.beginPath();
      for (const [p, c] of shapes) if (c === colour) for (const poly of p) for (const r of poly) ring(r, true);
      o.fillStyle = colour;
      o.fill("evenodd");
    }
    o.beginPath();
    for (const r of roads) ring(r, false);
    o.strokeStyle = "#fffef7";
    o.lineCap = o.lineJoin = "round";
    o.lineWidth = line(15.2, 4);
    o.stroke();
    if (ctx.data.boundary) {
      o.beginPath();
      for (const r of ctx.data.boundary) ring(r, true);
      o.strokeStyle = "#c4521f";
      o.lineWidth = line(2.2, 3);
      o.setLineDash([line(6, 9), line(4, 6)]);
      o.stroke();
      o.setLineDash([]);
    }
    o.restore();
    const old = ctx.get("oldmap");
    if (!old.on()) return;
    // The map of 1907, over a paler map of today where 1907 has no sheet.
    o.fillStyle = "#f9f7eeb8";
    o.fillRect(0, 0, OFF, OFF);
    old.paint(o, {cx: ax, cy: ay, k: K, w: OFF, h: OFF});
  }

  function draw(force) {
    if (!canvas.offsetWidth) return;
    const ride = ctx.W.ride?.air && ctx.W.ride.where?.(), s = ride ? {x: ride[0], y: ride[1], yaw: facing(ctx.camera)} : ctx.get("movement").position();
    K = ride ? SIZE / spanAt(ride[2]) : FOOT;
    // A new picture only where the height changed by a quarter. In between, the one there is grows or shrinks.
    const want = ride ? SIZE / (spanAt(0) * 1.25 ** Math.ceil(Math.log(spanAt(ride[2]) / spanAt(0)) / Math.log(1.25) - 0.02)) : FOOT, zoomed = want !== drawnAt;
    if (zoomed) (drawnAt = want), (REACH = ACROSS / want);
    const key = Math.round(s.x * 2) + "," + Math.round(s.y * 2) + "," + Math.round(s.yaw * 100) + "," + K.toFixed(4) + "," + ctx.W.tiles.size + "," + ctx.get("survey").version() + "," + ctx.get("time").version() + "," + ctx.get("oldmap").version();
    if (!force && key === shown) return;
    shown = key;
    at = {x: s.x, y: s.y, yaw: s.yaw};
    if (!anchor || zoomed || Math.hypot(s.x - anchor[0], s.y - anchor[1]) > REACH * 0.27 || ctx.W.tiles.size !== tilesSeen || ctx.get("time").version() !== yearSeen || ctx.get("oldmap").version() !== oldSeen ||
        (ctx.data.streets && ctx.data.streets.paths) !== pathsSeen) {
      gather(s.x, s.y);
      paint();
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = ride ? "#dfe5d7" : "#f9f7ee";
    g.fillRect(0, 0, SIZE, SIZE);
    const big = OFF * K / drawnAt;
    g.drawImage(off, C - big / 2 - K * (s.x - anchor[0]), C - big / 2 + K * (s.y - anchor[1]), big, big);
    for (const [px, py, colour] of ctx.get("survey").dots()) {
      const x = C + K * (px - s.x), y = C - K * (py - s.y);
      if (Math.hypot(x - C, y - C) > 165) continue;
      g.fillStyle = colour;
      g.beginPath();
      g.arc(x, y, 6, 0, 2 * Math.PI);
      g.fill();
    }
    for (const p of ctx.data.manifest.places) {
      const x = C + K * (p.point[0] / 10 - s.x), y = C - K * (p.point[1] / 10 - s.y);
      const d = Math.hypot(x - C, y - C);
      if (d < 28 || d > 152) continue;
      g.fillStyle = "#176e7b";
      g.strokeStyle = "#fff";
      g.lineWidth = 4;
      g.beginPath();
      g.arc(x, y, ride ? 8 : 11, 0, 2 * Math.PI);
      g.fill();
      g.stroke();
    }
    g.save();
    g.translate(C, C);
    g.rotate(s.yaw);
    g.fillStyle = "#e35527";
    g.strokeStyle = "#fff";
    g.lineWidth = 5;
    g.beginPath();
    g.moveTo(0, -22);
    g.lineTo(15, 15);
    g.lineTo(0, 9);
    g.lineTo(-15, 15);
    g.closePath();
    g.stroke();
    g.fill();
    g.restore();
    g.fillStyle = "#263752";
    g.font = "700 23px system-ui, sans-serif";
    g.textAlign = "center";
    g.fillText("N", C, 36);
  }

  return {draw, view: () => ({...at, feet: SIZE / K})}; // what it shows now, for the checks
}
