// Checks the ground floor of every building in the city against the drawn ground, without a browser:
//   node tools/floors.mjs
// A shopfront must stand on the ground in front of it, the slope must not cover a drawn window, and a street wall
// of brick or stone must not have tall blank wall under its lowest windows. No wall may end over the ground, and no
// outside step may hang over it. Sidewalks lie close to level from side to side: --sidewalks lists the worst. It also builds the shapes of the shops and
// parking garages, to find holes in their walls and missing rails or roll-up doors.
import {reliefSteps} from "../charlottesville/walk/src/relief.mjs";
import {readFileSync, readdirSync} from "node:fs";
import {createRequire} from "node:module";
import {farGround, farLevel, terrain} from "../charlottesville/walk/src/geo.mjs";
import {drawnWalls, FACADES} from "../charlottesville/walk/src/facades.mjs";
import {landmarkFaults, POSTS, SCANNED} from "../charlottesville/walk/src/scanned.mjs";
import {along, crossingIndex, driveGraph, drivewayIndex, furniturePlan, lampPlanner, nearestEdge, overlaps, polygonIndex, roundIsland, truckPlace} from "../charlottesville/walk/src/life-streets.mjs";
import {onWalk, pathAt, shopStreet, shopStreetPlan, sidewalkAt} from "../charlottesville/walk/src/shopstreets.mjs";
import {shellMeshes} from "../charlottesville/walk/src/shell.mjs";
import {boxOf, heightsTable, roofParts} from "../charlottesville/walk/src/meshes.mjs";
import {steeplesTable} from "../charlottesville/walk/src/steeples.mjs";
import {opened, skywalksTable} from "../charlottesville/walk/src/skywalks.mjs";
import {homeBox, homesOf, rowFronts, rowsTable} from "../charlottesville/walk/src/rowhouses.mjs";
import {edgeGrid, streetSection} from "../charlottesville/walk/src/streets.mjs";
import {bays, COMMERCIAL, coveredBays, frontSegments, frontsTable, lookOf, roofsTable, frontWall, facing, garageWay, groundAlong, plan, porchLevels, porchRoof, porchSpan, shopBays, streetIndex, streetWalls, wallRows} from "../charlottesville/walk/src/fronts.mjs";

import {deckIndex} from "../charlottesville/walk/src/decks.mjs";
import {cutLine} from "../charlottesville/walk/src/then.mjs";
import {coverGrid} from "../charlottesville/walk/src/cover.mjs";
import {inRings} from "../charlottesville/walk/src/geo.mjs";
import {ownDeck, trailIndex} from "../charlottesville/walk/src/trail.mjs";
import {finish} from "../charlottesville/walk/src/slices.mjs";
import {sideAt} from "../charlottesville/walk/src/roads.mjs";
import {createWalls} from "../viewer/roam.mjs";
import {footprintsOf} from "../charlottesville/walk/src/movement.mjs";

const THREE = createRequire(new URL("../viewer/package.json", import.meta.url))("three");
const read = path => JSON.parse(readFileSync(new URL("../" + path, import.meta.url)));
const manifest = read("data/walk/manifest.json"), land = terrain(read("data/layers/terrain.json"), read("data/layers/terrain-fine.json"), read("data/layers/terrain-walks.json"), POSTS), ground = land.surface;
const heights = heightsTable(read("data/walk/heights.json"));
const levels = new Map(read("data/walk/levels.json").rows.map(([row, , parts]) => [row, {parts}]));
const skywalks = skywalksTable(read("data/walk/skywalks.json"));
for (const [row, parts] of skywalks.levels) if (levels.has(row)) levels.set(row, {parts});
const raw = {};
for (const r of manifest.osm.layers) if (r.key !== "boundary") raw["osm:" + r.key] = read(r.path).features;
for (const r of manifest.city.layers) raw["city:" + r.key] = read(r.path).features;
const index = streetIndex(streetSection(raw, []).paths), fronts = frontsTable(read("data/walk/fronts.json"));

const rowsDoc = read("data/walk/rows.json"), rowsOf = rowsTable(rowsDoc), homeFaults = [], rowTop = new Map();
const homePlans = [];
const steepleDoc = read("data/walk/steeples.json"), steeples = steeplesTable(steepleDoc), steepleFaults = [];
/** How far a point is outside a flat ring, in the ring's unit: 0 inside. */
function ringDistance(q, x, y) {
  let inside = false, best = Infinity;
  for (let i = 0, j = q.length - 2; i < q.length; j = i, i += 2) {
    const [ax, ay, bx, by] = [q[j], q[j + 1], q[i], q[i + 1]], dx = bx - ax, dy = by - ay;
    if ((ay > y) !== (by > y) && x < ax + (y - ay) / dy * dx) inside = !inside;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(ax + t * dx - x, ay + t * dy - y));
  }
  return inside ? 0 : best;
}
const ringArea = q => { // of a flat ring in tenths of a foot, in square feet
  let a = 0;
  for (let i = 0, j = q.length - 2; i < q.length; j = i, i += 2) a += q[j] * q[i + 1] - q[i] * q[j + 1];
  return a / 200;
};
const toSegment = (x, y, ax, ay, bx, by) => {
  const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(ax + t * dx - x, ay + t * dy - y);
};
const roofDoc = read("data/walk/roofs.json"), roofs = roofsTable(roofDoc), roofFaults = [], rows = new Set();
let measuredDrawn = 0, measuredPitched = 0, wingsDrawn = 0;
const SHOP = 1, WINDOW = 3.5; // feet of ground allowed over the foot of a shopfront, and over a floor with windows
const AIR = 1, OVER = 1; // feet that the foot of a wall, and the lowest outside step, may stand over the ground
let flights = 0, turned = 0, hanging = 0, banked = 0;
const BLANK = 6; // feet of plain wall allowed between the pavement and the lowest storey of a masonry street wall
let porches = 0, high = 0; // porches, and those whose roof stands over the edge of the roof of the house
let carLines = null, driveIns = 0;
const onGround = (x, y) => carLines.some(g => { for (let i = 2; i < g.length; i += 2) { const dx = g[i] - g[i - 2], dy = g[i + 1] - g[i - 1], t = Math.max(0, Math.min(1, ((x - g[i - 2]) * dx + (y - g[i - 1]) * dy) / (dx * dx + dy * dy || 1))); if (Math.hypot(g[i - 2] + dx * t - x, g[i - 1] + dy * t - y) < 26) return true; } return false; });
let decks = 0, doors = 0, buildings = 0, shops = 0, plain = 0, blank = 0;
const hung = [], HANGING = 0;
const bad = new Map(), found = new Map(); // fronts drawn by hand -> [feet of wall they cover, whether one is the wall where the front begins]
const sunk = (b, what, ft) => ft > (bad.get(b[1])?.ft || 0) && bad.set(b[1], {what, ft, at: b[5][0][0].slice(0, 2).map(v => Math.round(v / 10))});
// The shapes themselves: every shop wall is whole from its floor to its eave, and rails and roll-up doors stand out from theirs.
const PLAIN = {masked: () => null, plain: () => null};
function drawn(b, p) {
  const parts = shellMeshes(THREE, [p], PLAIN).children.map(m => m.geometry.attributes.position.array);
  const area = (w, out, lo = -Infinity) => { // square feet of wall drawn `out` feet from the face
    let sum = 0;
    for (const a of parts) for (let i = 0; i < a.length; i += 9) {
      const at = [0, 3, 6].map(k => [a[i + k], -a[i + k + 2], a[i + k + 1]]).map(([x, y, z]) => [(x - w.x0) * -w.ny + (y - w.y0) * w.nx, (x - w.x0) * w.nx + (y - w.y0) * w.ny, z]);
      if (at.some(([u, d, z]) => Math.abs(d - out) > 0.01 || u < -0.1 || u > w.len + 0.1 || z < lo - 0.01)) continue;
      const [[u0, , z0], [u1, , z1], [u2, , z2]] = at;
      sum += Math.abs((u1 - u0) * (z2 - z0) - (u2 - u0) * (z1 - z0)) / 2;
    }
    return sum;
  };
  if (p.decks && p.walls.some(w => w.len > 5 && area(w, 0.55) < w.len * 2.5 * p.levels)) sunk(b, "a parking garage wall without rails, feet long", 1);
  let rolls = 0, made = 0;
  for (const k of p.shopWalls) {
    const w = p.walls[k], segs = frontSegments(p, w, k);
    const want = segs.reduce((s, g) => s + (g.u1 - g.u0) * (p.eave - g.floor), 0), got = area(w, 0, Math.min(...segs.map(g => g.floor)));
    if (got < want * 0.95) sunk(b, "a hole in a shop wall: share missing", 1 - got / want);
    if (!p.trade?.doors) continue;
    for (const g of segs) for (let j = 0, s = shopBays(p, g); j < s.m; j++) if (s.rolls(j)) rolls++;
    made += area(w, 0.2);
  }
  if (made < rolls * 30) sunk(b, "roll-up doors missing", rolls);
}
for (const file of readdirSync(new URL("../data/walk/tiles", import.meta.url)))
  for (const tile of Object.values(read("data/walk/tiles/" + file)))
    for (const b of opened(tile.b, skywalks).flatMap(b => roofParts(b, levels)).flatMap(b => homesOf(b, rowsOf))) {
      const s = !rows.has(b[0]) && steeples.get(b[0]);
      if (s) {
        // It stands on its church, over the ground there, and each part of it is above the one before.
        const off = Math.min(...(b.whole || b[5]).map(([q]) => ringDistance(q, s.x * 10, s.y * 10) / 10)), up = s.tip - ground(s.x, s.y);
        if (off > 6) steepleFaults.push(`the steeple of building ${b[0]} stands ${off.toFixed(0)} ft outside it`);
        if (!(up > 30 && up < 200) || s.stages.some(([wide, top], k) => !(wide > 1 && wide < 30) || top > s.tip || k && top < s.stages[k - 1][1])) steepleFaults.push(`the steeple of building ${b[0]} has no believable shape`);
        steeples.delete(b[0]);
      }
      rows.add(b[0]);
      if (!b[5].length) continue; // a bridge that is all of its building
      // As buildings.mjs does it: the fronts drawn by hand keep the roof they were fitted to.
      let known = roofs.get(b[0]);
      if (known && FACADES.some(f => f.row === b[0])) known = {...known, form: ""};
      const p = plan(b, b.row ? homeBox(boxOf(b, heights, ground), boxOf(b.row, heights, ground)) : boxOf(b, heights, ground), fronts.get(b[0]), ground, index, known);
      if (p && !b.whole && (known?.form === "gable" || known?.form === "hip")) {
        measuredPitched++;
        if (p.roof.form !== "flat") measuredDrawn++;
        if (p.walls.some(w => Math.max(w.z0, w.z1) > p.top + 0.01)) roofFaults.push(`building ${b[0]} has a gable over its recorded height`);
      }
      if (p?.roof.from && p.roof.parts) wingsDrawn++;
      if (!p || p.shed) continue;
      buildings++;
      const covered = drawnWalls(p); // before frontWall: it may cut a long wall
      for (const [k, {facade, first}] of covered) found.set(facade, [(found.get(facade)?.[0] || 0) + p.walls[k].len, found.get(facade)?.[1] || first]);
      p.front = frontWall(p, index);
      if (b.row) {
        homePlans.push(Object.assign(p, {along: b.along}));
        if (Math.abs((rowTop.get(b[0]) ?? p.top) - p.top) > 0.5) homeFaults.push(`the homes of row ${b[0]} have roofs at different heights`);
        rowTop.set(b[0], p.top);
      }
      p.shopWalls = (COMMERCIAL.has(p.cls) || p.trade?.front ? streetWalls(p, index) : []).filter(k => p.walls[k].len >= 8 && !p.walls[k].facet && !drawnWalls(p).has(k));
      if (p.decks || p.shopWalls.length) drawn(b, p);
      if (p.decks) {
        decks++;
        // Cars drive in where a mapped street leads to the wall: within 14 ft of it, and not over a lawn.
        carLines ??= (raw["osm:streets"] || []).filter(f => f.kind === "line" && !/^(pedestrian|footway|steps|path|cycleway)$/.test(f.tags?.highway)).flatMap(f => typeof f.g[0] === "number" ? [f.g] : f.g).map(g => g.map(v => v / 10));
        const way = garageWay(p, carLines), w = way && p.walls[way.wall];
        if (way) driveIns++, onGround(w.x0 + (w.x1 - w.x0) * way.u / w.len, w.y0 + (w.y1 - w.y0) * way.u / w.len) || sunk(b, "a way into a parking garage without a street, feet long", 22);
        continue; // open decks have no windows to cover
      }
      if (p.trade?.doors) doors++;
      const shopWalls = COMMERCIAL.has(p.cls) || p.trade?.front ? streetWalls(p, index).filter(k => p.walls[k].len >= 8) : [];
      const steps = [];
      for (const _ of reliefSteps(THREE, [p], {eye: [b[5][0][0][0] / 10, b[5][0][0][1] / 10], fine: 400, ground, flights: steps}));
      for (const f of steps) {
        flights++;
        if (f.turn) turned++;
        if (f.up > Math.max(OVER, f.riser + 0.35)) hanging++, hung.push([f.up, b[1], b[5][0][0].slice(0, 2).map(v => Math.round(v / 10))]);
      }
      for (const w of p.walls) for (let u = 0; !w.inner && u < w.len; u += 2) {
        const ft = p.base - ground(w.x0 + (w.x1 - w.x0) * u / w.len, w.y0 + (w.y1 - w.y0) * u / w.len);
        if (ft > AIR) sunk(b, "air under a wall,", ft);
      }
      if (porchLevels(p, () => -Infinity) && !porchLevels(p, ground)) banked++;
      const porch = porchLevels(p, ground), front = p.walls[p.front];
      if (porch) {
        // The edge of the roof is looked up again here, every half foot along the porch.
        const {cu, wide} = porchSpan(p, front), top = p.floor + porchRoof(p, porch).top;
        let edge = Infinity;
        for (let u = Math.max(0, cu - wide / 2); u <= Math.min(front.len, cu + wide / 2); u += 0.5) edge = Math.min(edge, front.z0 + (front.z1 - front.z0) * u / front.len);
        porches++;
        if (top > edge + 0.2) high++, sunk(b, "roof of the porch over the edge of the roof of the house, not", top - edge);
      }
      p.walls.forEach((w, k) => {
        if (!w.body || w.facet || w.inner) return;
        if (shopWalls.includes(k)) {
          for (const s of frontSegments(p, w, k)) {
            if (s.shut) {
              plain++;
              continue;
            }
            shops++;
            const ft = groundAlong(ground, w, s.u0, s.u1) - s.floor;
            if (ft > SHOP) sunk(b, "shopfront", ft);
            if (-ft > BLANK) blank++, sunk(b, "shopfront over blank wall", -ft);
          }
          return;
        }
        const {n, slot, inset} = bays(w), {foot, rows} = wallRows(p, w);
        for (const {z} of rows) {
          const covered = coveredBays(p, w, z);
          for (let i = 0; i < n; i++) {
            const ft = groundAlong(ground, w, inset + slot * i, inset + slot * (i + 1)) - z;
            if (!covered[i] && ft > WINDOW) sunk(b, "window", ft);
          }
        }
        const street = facing(index, w);
        if (p.look.kind !== "wood" && (k === p.front || street && street.d < 60)) {
          const ft = foot - groundAlong(ground, w);
          if (ft > BLANK) blank++, sunk(b, "windows over blank wall,", ft);
        }
      });
    }
if (decks < 8 || doors < 30) bad.set("business kinds", {what: `only ${decks} parking garages and ${doors} repair garages or fire stations were found; feet missing`, ft: 0, at: []});
console.log(`${buildings} buildings, ${decks} parking garages (${driveIns} with a way in from a mapped street), ${doors} with roll-up doors, ${shops} shopfronts, ${plain} stretches of shop wall left plain on a slope`);
for (const [id, {what, ft, at}] of [...bad].sort((a, b) => b[1].ft - a[1].ft).slice(0, 20)) console.log("FAIL", id, what, ft.toFixed(1) + (/missing|long/.test(what) ? "" : " ft from the ground") + " at", at.join(","));
console.log(bad.size ? `FAIL ${bad.size} buildings` : "ok   no shopfront or drawn window is under the ground, and none stands high over blank wall on a street");

hung.sort((a, b) => b[0] - a[0]);
console.log(`${hanging > HANGING ? "FAIL" : "ok  "} ${flights - hanging} of ${flights} flights of outside steps reach the ground; ${turned} turn along the wall; ${banked} houses get no porch, because the ground climbs over its floor${hanging ? `. The worst stops ${hung[0][0].toFixed(1)} ft over it at ${hung[0][2]}` : ""}`);
console.log(`${high ? "FAIL" : "ok  "} ${high || "none"} of ${porches} porches has a roof above the edge of the roof of its house`);

// Roof colours and shapes (build/roof_look.py): the file belongs to these buildings, most measured slopes are drawn, and
// a measured colour reaches the roof.
if (roofDoc.buildings !== rows.size || roofDoc.rows.some(r => !rows.has(r[0]))) roofFaults.push(`data/walk/roofs.json was made for other buildings (${roofDoc.buildings}, now ${rows.size}): run build/roof_look.py`);
if (measuredDrawn < 2000 || measuredDrawn < 0.8 * measuredPitched) roofFaults.push(`only ${measuredDrawn} of ${measuredPitched} measured gable and hip roofs are drawn`);
if (!roofDoc.wings?.length || wingsDrawn < 0.8 * roofDoc.wings.length) roofFaults.push(`only ${wingsDrawn} of ${roofDoc.wings?.length} houses with measured ridges over their wings are drawn so: run build/wing_roofs.py after build/roof_look.py`);
const green = roofDoc.rows.find(([, c, from]) => from === 1 && parseInt(c.slice(2, 4), 16) > parseInt(c.slice(0, 2), 16) + 18);
if (!green) roofFaults.push("no roof is green");
else {
  const tint = lookOf(green[0], "house", null, roofs.get(green[0])).roofTint;
  if (!(tint[1] > tint[0] * 1.2)) roofFaults.push(`the green roof of building ${green[0]} is not drawn green`);
}
for (const f of roofFaults.slice(0, 20)) console.log("FAIL", f);
if (!roofFaults.length) console.log(`ok   ${wingsDrawn} of ${roofDoc.wings.length} houses with wings are drawn with the ridges that the laser confirms\nok   ${roofDoc.rows.length} roofs with a measured or tagged colour or shape; ${measuredDrawn} of ${measuredPitched} known gables and hips are drawn within their height`);

// Buildings in the city that the City's outlines leave out come last, each from a map with a licence and with a height.
const [firstLeft, lastLeft] = manifest.city_rows.left_out, leftOut = [], leftFaults = [];
for (const f of readdirSync(new URL("../data/walk/tiles/", import.meta.url))) for (const t of Object.values(read("data/walk/tiles/" + f))) leftOut.push(...t.b.filter(b => b[0] >= firstLeft));
for (const b of leftOut) if (!/^(OpenStreetMap|Overture Maps) /.test(b[1]) || !heights.has(b[0]) || b[0] > lastLeft) leftFaults.push(`${b[1]} has no height, or a wrong record or row`);
if (leftOut.length !== lastLeft - firstLeft + 1 || lastLeft !== manifest.counts.buildings) leftFaults.push(`${leftOut.length} buildings that the City leaves out, not ${lastLeft - firstLeft + 1}: run build/county.py`);
for (const f of leftFaults) console.log("FAIL", f);
if (!leftFaults.length) console.log(`ok   ${leftOut.length} buildings that the City's outlines leave out have an outline from another map and a height`);

// Rows of houses, cut into homes by their lots (build/row_houses.py).
for (const r of rowsDoc.rows) if (!rows.has(r[0])) homeFaults.push(`data/walk/rows.json has a row of houses at building ${r[0]}, which is not there: run build/row_houses.py`);
rowFronts(homePlans);
const homes = homePlans.length, homeDoors = homePlans.filter(p => p.front >= 0).length;
for (const p of homePlans) if (p.front >= 0 && p.walls[p.front].inner) homeFaults.push(`a home of row ${p.row} has its door in a shared wall`);
if (homeDoors < 0.85 * homes || homes < 900) homeFaults.push(`only ${homeDoors} of ${homes} homes in rows have a front door`);
for (const f of homeFaults.slice(0, 20)) console.log("FAIL", f);
if (!homeFaults.length) console.log(`ok   ${homes} homes in ${rowsOf.size} rows of houses each have a front of their own, ${homeDoors} of them with a door on a street, under one roof line`);

// Steeples (build/steeples.py).
for (const row of steeples.keys()) steepleFaults.push(`data/walk/steeples.json has a steeple on building ${row}, which is not there: run build/steeples.py`);
for (const f of steepleFaults) console.log("FAIL", f);
if (!steepleFaults.length) console.log(`ok   ${steepleDoc.rows.length} church steeples stand on their churches`);

// Two streets join only where their ends are the same point. Where the halves of one street end an inch apart at the city line, a walker is stopped.
const halves = new Map(), broken = [];
for (const f of read("data/osm/streets.json").features) if (f.kind === "line") {
  if (!halves.has(f.id)) halves.set(f.id, [[], []]);
  for (const l of f.g) for (const k of [0, l.length - 2]) halves.get(f.id)[f.c ? 1 : 0].push({x: l[k], y: l[k + 1], name: f.tags.name || f.tags.highway});
}
for (const [city, beyond] of halves.values())
  for (const e of city.length ? beyond : []) {
    const gap = Math.min(...city.map(c => Math.hypot(c.x - e.x, c.y - e.y)));
    if (gap > 0 && gap <= 60) broken.push(e);
  }
for (const e of broken.slice(0, 20)) console.log("FAIL", e.name, "is broken at the city line, at", e.x / 10 + "," + e.y / 10);
console.log(broken.length ? `FAIL ${broken.length} streets do not join` : "ok   every street that crosses the city line joins its other half");

// A front drawn by hand needs the walls it was measured on. New outlines could move them.
const lost = FACADES.filter(f => !found.get(f)?.[1] || found.get(f)[0] < 0.85 * f.len);
for (const f of lost) console.log("FAIL", f.name, "finds", (found.get(f)?.[0] || 0).toFixed(1), "of its", f.len.toFixed(1), "ft of wall to stand on");
const places = new Set(read("data/walk/signs.json").signs.map(s => s[4]));
for (const f of FACADES) for (const id of f.signs) if (!places.has(id)) lost.push(f), console.log("FAIL", f.name, "names", id, "which is not in the list of signs");
if (!lost.length) console.log(`ok   ${FACADES.length} fronts drawn by hand stand on their walls`);

// A landmark drawn from a laser scan needs its building where it was measured, and ground that leaves it showing.
const tileRows = readdirSync(new URL("../data/walk/tiles/", import.meta.url)).flatMap(f => Object.values(read("data/walk/tiles/" + f)).flatMap(t => t.b));
const moved = landmarkFaults(tileRows, ground);
for (const f of moved) console.log("FAIL", f);
if (!moved.length) console.log(`ok   ${SCANNED.size} landmarks drawn from laser scans find their buildings and ground`);

// The furniture of the Corner and West Main stands on the sidewalk and leaves the path that people walk down open.
const sidesDoc = read("data/walk/road-sides.json"), roadSides = new Map(Object.entries(sidesDoc.sides).map(([id, s]) => ["way/" + id, s]));
const graph = driveGraph(read("data/osm/streets.json").features, roadSides), walks = polygonIndex(read("data/city/sidewalks.json").features), blocked = [];
const pieces = graph.edges.filter(shopStreet).flatMap(e => [1, -1].flatMap(side =>
  shopStreetPlan(graph, [{e, side}], {walks, names: read("data/walk/signs.json").signs.map(s => [s[0] / 10, s[1] / 10, s[2], s[3]])}).map(o => ({...o, e, side}))));
const HALF = {cafe: 3.75, table: 1, planter: 1.65, bench: 1.1, bin: 1.1, rack: 0.7, meter: 0.3, newsbox: 0.8, mailbox: 1, board: 0.95};
for (const o of pieces) {
  const hit = nearestEdge(graph, o.x, o.y, 90, e => e === o.e), w = sidewalkAt(walks, o.e, hit.s, o.side);
  const off = Math.hypot(o.x - hit.x, o.y - hit.y) - w?.kerb;
  if (!w || !onWalk(walks, o) || Math.abs(off - pathAt(w.depth)) - HALF[o.kind] * (o.scale || 1) < 1.2) blocked.push(o);
}
for (const o of blocked.slice(0, 20)) console.log("FAIL", o.kind, "is in the way or off the sidewalk on", o.e.name, "at", Math.round(o.x) + "," + Math.round(o.y));
const eating = pieces.filter(o => o.kind === "cafe" || o.kind === "table").length, few = pieces.length < 150 || eating < 15;
console.log(blocked.length || few ? `FAIL ${blocked.length} of ${pieces.length} pieces of street furniture are in the way or off the sidewalk` : `ok   ${pieces.length} pieces of furniture on the Corner and West Main (${eating} tables) leave the sidewalk open`);

// The City's outline of its streets holds the streets that OpenStreetMap maps, and cars parked beside one stand on it, not on the grass.
const roadGrid = edgeGrid(read("data/city/roads.json").features.map(f => f.g)), onRoad = (x, y) => roadGrid.within(x * 10, y * 10) >= 0, roadFaults = [];
const ways = new Map(raw["osm:streets"].filter(f => !f.c).map(f => [f.id, f])), lost2 = [...roadSides].filter(([id, s]) => s.some((l, k) => {
  const f = ways.get(id), g = f && (typeof f.g[0] === "number" ? [f.g] : f.g)[k];
  let long = 0;
  for (let i = 2; i < (g?.length || 0); i += 2) long += Math.hypot(g[i] - g[i - 2], g[i + 1] - g[i - 1]) / 10;
  return Math.abs(l.length / 2 - long / sidesDoc.step_ft) > 1.5;
}));
if (lost2.length) roadFaults.push(`${lost2.length} streets have changed since data/walk/road-sides.json was made: run build/road_edges.py`);
const kerbside = furniturePlan(graph, {walks, drives: drivewayIndex(raw["city:driveways"]), lamps: false}).parked.map(c => ({...c, u: Math.sin(c.h), v: Math.cos(c.h)}))
  .filter(c => [-8, 0, 8].some(d => onRoad(c.x + c.u * d, c.y + c.v * d))), astray = kerbside.filter(c => !onRoad(c.x, c.y)); // h is clockwise from north
if (kerbside.length < 8000 || astray.length > kerbside.length / 100) roadFaults.push(`${astray.length} of ${kerbside.length} cars parked beside a City street stand off its pavement, such as at ${astray.slice(0, 3).map(c => Math.round(c.x) + "," + Math.round(c.y)).join(" ")}`);
// Poles, lamps and street-name signs keep off it too. The few left at the round end of a street the walk leaves out (paved in life.mjs).
const lots = polygonIndex([...raw["city:parking"] || read("data/city/parking.json").features, ...raw["osm:parking"] || read("data/osm/parking.json").features]);
const lamper = lampPlanner(graph, {walks, lots, drives: drivewayIndex(raw["city:driveways"])}), posts = graph.edges.flatMap(e => lamper.edge(e)), inRoad = posts.filter(l => onRoad(l.x, l.y));
const plates = furniturePlan(graph, {walks, lots, drives: drivewayIndex(raw["city:driveways"]), lamps: false}).names, platesInRoad = plates.filter(n => onRoad(n.x, n.y));
if (posts.length < 20000 || inRoad.length > posts.length * 0.015) roadFaults.push(`${inRoad.length} of ${posts.length} lamps and poles stand on the pavement, such as at ${inRoad.slice(0, 3).map(l => Math.round(l.x) + "," + Math.round(l.y)).join(" ")}`);
if (plates.length < 1900 || platesInRoad.length > plates.length * 0.09) roadFaults.push(`${platesInRoad.length} of ${plates.length} street-name signs stand on the pavement`);
for (const f of roadFaults) console.log("FAIL", f);
if (!roadFaults.length) console.log(`ok   ${roadSides.size} streets have the City's own edges, and ${kerbside.length - astray.length} of ${kerbside.length} cars parked beside them stand on the pavement`), console.log(`ok   ${posts.length} lamps and poles and ${plates.length} street-name signs are planned, all but ${inRoad.length + platesInRoad.length} of them off the pavement`);

// Traffic islands, crossings and water. No paint lies on the grass of an island (data/walk/road-sides.json), no moving car drives over one, no
// parked car stands on one or on a painted crossing, all tires of a parked truck are on the pavement, and no trunk stands in mapped water.
const placeFaults = [];
{
  const islands = polygonIndex([{g: sidesDoc.islands}]), town = streetSection(raw, [], [], undefined, islands), some = l => l.slice(0, 3).join(" ");
  const middle = q => [0, 1].map(k => q.reduce((a, v, i) => a + (i % 2 === k ? v : 0), 0) / q.length * 2 / 10), spot = ([x, y]) => Math.round(x) + "," + Math.round(y);
  const paint = town.markings.map(p => middle(p.flat())), bars = paint.filter(q => islands.hit(...q)).map(spot);
  if (sidesDoc.islands.length < 40 || bars.length) placeFaults.push(`${bars.length} stripes of paint lie on ${sidesDoc.islands.length} traffic islands, such as at ${some(bars)}`);
  let asked = 0;
  const over = [], spotOf = {};
  for (const e of graph.edges) for (let s = 5; s < e.len; s += 5) for (const dir of e.oneway ? [e.oneway] : [1, -1]) {
    const p = along(e, s, spotOf), edge = sideAt(e.sides, (e.from || 0) + s, dir), own = edge > 4 && edge < e.width / 2 + 16 ? edge : e.width / 2, off = roundIsland(islands, e, s, dir, Math.min(5.5, own - 4.4), 4.4, own);
    if (!e.islands || e.islands === "none") break;
    asked++;
    if ([-2.8, 0, 2.8].some(w => islands.hit(p.x + p.dy * dir * (off + w), p.y - p.dx * dir * (off + w)))) over.push(`${e.name} ${spot([p.x, p.y])}`);
  }
  // Left are the ends of a few islands, and streets with too little road beside one.
  if (asked < 1000 || over.length > 45) placeFaults.push(`cars drive over a traffic island at ${over.length} of ${asked} places beside one, such as ${some(over)}`);
  const inCrossing = crossingIndex(finish(town.crossingSteps())), planned = furniturePlan(graph, {walks, drives: drivewayIndex(raw["city:driveways"]), lamps: false}).parked;
  const stand = planned.filter(c => !overlaps(inCrossing, c, 8) && !overlaps(islands.hit, c, 8));
  const trucks = stand.filter(c => c.seed % 7 === 6).map(c => truckPlace(graph, walks, c)).filter(c => c && !overlaps(inCrossing, c, 13));
  // The City's own outline is asked here, and where it has a road at all, all four tires stand on it.
  const tires = trucks.filter(c => onRoad(c.x, c.y)).filter(c => [-9, 9].some(a => [-3.9, 3.9].some(b => {
    const u = Math.sin(c.h), v = Math.cos(c.h), x = c.x + u * a + v * b, y = c.y + v * a - u * b;
    return walks.hit(x, y) || !onRoad(x, y);
  })));
  if (trucks.length < 1500 || tires.length > trucks.length / 50) placeFaults.push(`${tires.length} of ${trucks.length} parked trucks have a tire off the pavement, such as at ${some(tires.map(c => spot([c.x, c.y])))}`);
  const pond = polygonIndex(town.water.map(g => ({g: g.slice(0, 1)}))), isle = polygonIndex([{g: town.water.flatMap(g => g.slice(1))}]);
  const canopy = read("data/walk/canopy.json"), at = [0, 0], swim = [];
  let trees = 0;
  for (let k = 0; k < canopy.columns[0].length; k++) {
    at[0] += canopy.columns[0][k], at[1] += canopy.columns[1][k], trees++;
    if (!canopy.columns[4][k] && pond.hit(at[0] / 10, at[1] / 10) && !isle.hit(at[0] / 10, at[1] / 10)) swim.push(spot([at[0] / 10, at[1] / 10]));
  }
  if (trees < 200000 || swim.length) placeFaults.push(`${swim.length} of ${trees} trees from the surveys stand in mapped water, such as at ${some(swim)}: run build/lidar_trees.py --water`);
  for (const f of placeFaults) console.log("FAIL", f);
  if (!placeFaults.length) console.log(`ok   ${paint.length} pieces of paint keep off ${sidesDoc.islands.length} traffic islands, and cars drive round them at all but ${over.length} of ${asked} places`),
    console.log(`ok   ${planned.length - stand.length} of ${planned.length} parked cars are left out, on a crossing or an island, and ${trucks.length - tires.length} of ${trucks.length} trucks have every tire on the pavement`),
    console.log(`ok   no trunk of ${trees} trees from the surveys stands in mapped water`);
}

// A bridge meets the ground at both ends, is no steeper than a street, and leaves room for what passes below it.
// A railway bridge clears the street, the track never jumps or dips where the walk goes, and no street that crosses on the level is walled off.
const decks3d = deckIndex(read("data/walk/decks.json"), ground), wrong = [];
const rails = read("data/layers/service-shapes.json").shapes.map(s => s.line);
for (const d of decks3d.list) {
  const at = k => [d.p[2 * k], d.p[2 * k + 1]], steep = Math.max(...d.z.slice(1).map((z, k) => Math.abs(z - d.z[k]))) / 10;
  for (const k of d.join ? [d.n - 1] : [0, d.n - 1]) if (Math.abs(d.air[k]) > (d.kind === "rail" ? 1.6 : 0.5)) wrong.push([d, "ends " + d.air[k].toFixed(1) + " ft off the ground", at(k)]);
  // Nor does one side of it: where a street slopes across, a deck that is level would stand over its low side like a step. Nor may a lane end in
  // the air over a bank, where the middle of the street meets the ground before its side does. Watson Avenue and Long Street do: they stand on
  // walls right over the 250 Bypass, and posts 25 ft apart cannot hold a wall.
  if (d.kind === "street") for (const k of d.join ? [d.n - 1] : [0, d.n - 1]) for (let off = -d.road / 2; off <= d.road / 2; off += d.road / 8) {
    const [x, y, z] = d.point(k, off), on = k ? 1 : -1, [ux, uy] = d.dir[k], past = [[x, y], [x + ux * on * 2, y + uy * on * 2]];
    const step = z - Math.max(ground(x, y), ...past.flatMap(q => decks3d.at(...q)).filter(h => h.d !== d).map(h => h.z));
    if (step > (/^(Watson Avenue|Long Street)$/.test(d.name) ? 8 : 1.1)) wrong.push([d, "has a step of " + step.toFixed(1) + " ft across its end", [x, y]]);
  }
  if (steep > {path: 0.17, street: 0.14, rail: 0.05}[d.kind]) wrong.push([d, "has a slope of " + Math.round(steep * 100) + "%", at(0)]);
}
let over = 0;
const passed = new Set();
for (const line of rails) {
  let before = null;
  for (let k = 1; k < line.length; k++) {
    const [ax, ay] = line[k - 1], [bx, by] = line[k], steps = Math.ceil(Math.hypot(bx - ax, by - ay) / 10);
    for (let s = 0; s < steps; s++) {
      const x = ax + (bx - ax) * s / steps, y = ay + (by - ay) * s / steps;
      for (const h of decks3d.at(x, y)) {
        if (h.d.kind !== "street" || h.k < h.d.over[0] || h.k > h.d.over[1]) continue;
        over++;
        const room = h.z - (decks3d.rail(x, y) ?? ground(x, y));
        if (room < 9) wrong.push([h.d, "is only " + room.toFixed(1) + " ft over the track", at2(h.d, h.k)]);
      }
      const bed = decks3d.rail(x, y) ?? ground(x, y);
      if (before !== null && Math.abs(bed - before) > 3 && x > -9000 && x < 9000 && y < 13000) wrong.push([{name: "The track"}, "jumps " + (bed - before).toFixed(1) + " ft", [x, y]]);
      before = bed;
    }
  }
}
function at2(d, k) {
  return d.point(k, 0).slice(0, 2);
}
// Streets lie level from side to side. Every 20 ft along one, the ground 10 ft out may not be over 2 ft above or below the middle. A few
// hundred places are so for a reason: a bank or a wall that starts beside a narrow street, or a bridge. Many more mean that the posts at
// streets were not set together (build/fine_ground.py, 3,671 before it did), or that the squares on banks are split the wrong way (falls in geo.mjs).
const leaning = [];
{
  let asked = 0;
  for (const f of raw["osm:streets"]) {
    if (!/^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street)(_link)?$/.test(f.tags.highway) || (f.tags.bridge ?? "no") !== "no" || (f.tags.tunnel ?? "no") !== "no") continue;
    for (const l of typeof f.g[0] === "number" ? [f.g] : f.g) for (let i = 2; i < l.length; i += 2) {
      const ax = l[i - 2] / 10, ay = l[i - 1] / 10, dx = l[i] / 10 - ax, dy = l[i + 1] / 10 - ay, n = Math.hypot(dx, dy), u = dx / n, v = dy / n;
      for (let s = 10; s < n; s += 20, asked++) {
        const x = ax + u * s, y = ay + v * s, z = ground(x, y);
        if (Math.max(...[10, -10].map(o => Math.abs(ground(x - v * o, y + u * o) - z))) > 2) leaning.push(`${f.tags.name || f.id} at ${Math.round(x)},${Math.round(y)}`);
      }
    }
  }
  console.log(leaning.length > 800 ? `FAIL streets lean over 1 ft in 5 at ${leaning.length} of ${asked} places, such as ${leaning[0]}` : `ok   streets lean over 1 ft in 5 at only ${leaning.length} of ${asked} places`);
}
// Sidewalks lie close to level from side to side, and the grass behind them takes the climb (build/level_walks.py). One point every 4 ft on the
// City's sidewalks, and the lean there square to the nearest street. A sidewalk on a ramp of its own, at a steep corner or by a bridge still leans.
let tips = false;
{
  const LEAN = 1 / 12, STEEP = 1 / 3, MOST = 0.045, STEEPEST = 0.005, CELL = 60, EVERY = 4; // ft in 1, and the shares of points that may lean more than each
  const near = new Map(), key = (x, y) => Math.floor(x / CELL) * 1e5 + Math.floor(y / CELL), tipped = [];
  for (const f of raw["osm:streets"]) {
    if (/^(footway|path|steps|cycleway|pedestrian|corridor|proposed|construction|track)$/.test(f.tags.highway) || (f.tags.bridge ?? "no") !== "no" || (f.tags.tunnel ?? "no") !== "no") continue;
    for (const l of typeof f.g[0] === "number" ? [f.g] : f.g) for (let i = 2; i < l.length; i += 2) {
      const [ax, ay, bx, by] = l.slice(i - 2, i + 2).map(v => v / 10), n = Math.hypot(bx - ax, by - ay);
      for (let s = Math.min(3, n / 2); s < n; s += 6) {
        const p = [ax + (bx - ax) * s / n, ay + (by - ay) * s / n, (ay - by) / n, (bx - ax) / n, f.tags.name || f.id], k = key(p[0], p[1]);
        near.has(k) ? near.get(k).push(p) : near.set(k, [p]);
      }
    }
  }
  let asked = 0, leans = 0;
  for (const f of raw["city:sidewalks"]) {
    const rings = (typeof f.g[0] === "number" ? [f.g] : f.g).map(r => r.map(v => v / 10)), ys = rings[0].filter((v, k) => k % 2);
    for (let y = Math.ceil(Math.min(...ys) / EVERY) * EVERY; y < Math.max(...ys); y += EVERY) {
      const cross = []; // where the outline crosses this line, from west to east: inside is between the first and the second, and so on
      for (const r of rings) for (let k = 0, n = r.length; k < n; k += 2) {
        const ax = r[k], ay = r[k + 1], bx = r[(k + 2) % n], by = r[(k + 3) % n];
        if (ay > y !== by > y) cross.push(ax + (bx - ax) * (y - ay) / (by - ay));
      }
      cross.sort((a, b) => a - b);
      for (let k = 0; k + 1 < cross.length; k += 2) for (let x = Math.ceil(cross[k] / EVERY) * EVERY; x < cross[k + 1]; x += EVERY) {
        let to = null, far = CELL;
        for (const dx of [-CELL, 0, CELL]) for (const dy of [-CELL, 0, CELL]) for (const p of near.get(key(x + dx, y + dy)) || []) {
          const d = Math.hypot(p[0] - x, p[1] - y);
          if (d < far) [to, far] = [p, d];
        }
        if (!to) continue;
        const [, , u, v, name] = to, lean = Math.abs(ground(x + u * 0.05, y + v * 0.05) - ground(x - u * 0.05, y - v * 0.05)) / 0.1;
        asked++;
        if (lean > LEAN) leans++;
        if (lean > STEEP) tipped.push({lean, name, at: Math.round(x) + "," + Math.round(y)});
      }
    }
  }
  tips = leans > asked * MOST || tipped.length > asked * STEEPEST;
  console.log(`${tips ? "FAIL" : "ok  "} ${leans} of ${asked} points on sidewalks (${(leans / asked * 100).toFixed(1)}%) lean over 1 ft in 12 from side to side, and ${tipped.length} over 1 in 3${tips ? ": run build/level_walks.py" : ""}`);
  if (process.argv.includes("--sidewalks")) for (const t of tipped.sort((a, b) => b.lean - a.lean).slice(0, 40)) console.log(`     ${t.lean.toFixed(2)} ft in 1, ${t.name}, ${t.at}`);
}
// The finer ground at sidewalks may make none of them, and no street, clearly steeper than the ground of 25 ft did. Where the two meet it could leave a
// fold or a notch, as it once did in Emmet Street under McCormick Road and at the end of the bridge of Melbourne Road.
let rougher = 0;
{
  const EACH = 2, IN = 2, NEAR = 45, MOST = 5, LIMIT = {"city:sidewalks": 0.25, "city:roads": 0.35}, MORE = 0.15; // ft between points, ft inside the edge, ft from a bridge, places that may be steeper, ft in 1, and by how much
  const walks = read("data/layers/terrain-walks.json"), old = terrain(read("data/layers/terrain.json"), read("data/layers/terrain-fine.json"), null, POSTS), {west, north} = read("data/layers/terrain.json").grid, step = 25;
  const climb = (g, x, y) => Math.hypot(g(x + 0.5, y) - g(x - 0.5, y), g(x, y + 0.5) - g(x, y - 0.5)), places = [];
  // Inside an outline, and not in a hole of it, as the grass and houses in a ring of sidewalk round a block are.
  const insideOf = features => {
    const cells = new Map(), cell = (x, y) => Math.floor(x / 250) + "," + Math.floor(y / 250);
    for (const f of features) {
      const rings = typeof f.g[0] === "number" ? [f.g] : f.g, side = k => rings[0].filter((v, i) => i % 2 === k).map(v => v / 10), xs = side(0), ys = side(1), [x0, y0, x1, y1] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
      for (let x = Math.floor(x0 / 250); x <= x1 / 250; x++) for (let y = Math.floor(y0 / 250); y <= y1 / 250; y++) cells.set(x + "," + y, [...cells.get(x + "," + y) || [], rings]);
    }
    return (x, y) => (cells.get(cell(x, y)) || []).some(rings => inRings(x * 10, y * 10, rings));
  };
  const over = Object.keys(LIMIT).map(k => [LIMIT[k], k === "city:roads" ? "street" : "sidewalk", insideOf(raw[k] || read("data/city/roads.json").features)]);
  let asked = 0;
  for (const [r, c, ...z] of walks.squares) for (let k = 0; k < z.length / 25; k++)
    for (let i = EACH / 2; i < step; i += EACH) for (let j = EACH / 2; j < step; j += EACH) {
      const x = west + (c + k) * step + i, y = north - r * step - j, now = climb(ground, x, y);
      asked++;
      if (now < 0.25) continue;
      const was = climb(old.surface, x, y);
      if (now < was + MORE) continue;
      const on = over.find(([limit, , index]) => now > limit && [[0, 0], [IN, 0], [-IN, 0], [0, IN], [0, -IN]].every(([a, b]) => index(x + a, y + b)));
      if (!on || places.some(p => Math.hypot(p.x - x, p.y - y) < 25 && (p.now = Math.max(p.now, now)))) continue;
      places.push({x, y, now, was, what: on[1], bridge: [0, 1, 2, 3, 4, 5, 6, 7].some(a => [NEAR / 2, NEAR].some(d => decks3d.at(x + d * Math.sin(a * Math.PI / 4), y + d * Math.cos(a * Math.PI / 4)).length))});
    }
  const by = places.filter(p => p.bridge);
  rougher = by.length || places.length > MOST ? 1 : 0;
  for (const p of [...by, ...places.filter(p => !p.bridge).sort((a, b) => b.now - b.was - a.now + a.was)].slice(0, 20))
    console.log(`     a ${p.what} climbs ${p.now.toFixed(2)} ft in 1, before ${p.was.toFixed(2)}, at ${Math.round(p.x)},${Math.round(p.y)}${p.bridge ? " by a bridge" : ""}`);
  console.log(`${rougher ? "FAIL" : "ok  "} the finer ground makes a sidewalk or a street clearly steeper at ${places.length} places (at most ${MOST}), ${by.length || "none"} of them by a bridge (${asked} points)`);
}
// The far ground (distance.mjs) is drawn under the full ground near the edge of what is loaded. It may not stand over a street there.
const covered = [];
for (const step of [100, 200]) {
  const far = farGround(land, step);
  for (const f of raw["osm:streets"]) for (const l of typeof f.g[0] === "number" ? [f.g] : f.g) for (let i = 2; i < l.length; i += 2) {
    const ax = l[i - 2] / 10, ay = l[i - 1] / 10, dx = l[i] / 10 - ax, dy = l[i + 1] / 10 - ay, n = Math.hypot(dx, dy);
    for (let s = 0; s < n; s += 20) {
      const x = ax + dx * s / n, y = ay + dy * s / n, ft = farLevel(land, far, step, x, y) - ground(x, y);
      if (ft > 0) covered.push(`${f.tags.name || f.id} at ${Math.round(x)},${Math.round(y)}, ${ft.toFixed(1)} ft over it`);
    }
  }
}
console.log(covered.length ? `FAIL the far ground covers a street at ${covered.length} places, such as ${covered[0]}` : "ok   the far ground lies below every street, on a computer and on a phone");
// Along every street, in steps of 4 ft, the road never jumps: a lane under the edge of a bridge stays on the ground.
// North Moores Creek Lane does: it crosses the creek where no map has a bridge, so it goes down the banks as they were surveyed.
for (const f of raw["osm:streets"]) if (f.kind === "line") for (const l of f.g) {
  let last = null;
  for (let i = 2; i < l.length; i += 2) {
    const ax = l[i - 2] / 10, ay = l[i - 1] / 10, dx = l[i] / 10 - ax, dy = l[i + 1] / 10 - ay, steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 4));
    for (let s = 0; s <= steps; s++) {
      const x = ax + dx * s / steps, y = ay + dy * s / steps, z = decks3d.level(x, y, dx, dy) ?? ground(x, y);
      if (last !== null && Math.abs(z - last) > (f.tags.name === "North Moores Creek Lane" ? 4 : 3)) wrong.push([{name: f.tags.name || f.id}, "jumps " + (z - last).toFixed(1) + " ft", [x, y]]);
      last = z;
      const h = f.kind === "line" && !decks3d.on(x, y, dx, dy) && decks3d.at(x, y).find(h => h.d.kind === "rail" && Math.abs(h.off) < 8);
      if (!h || h.air < 2) continue;
      if (!h.open) wrong.push([{name: f.tags.name || f.id}, "runs into the bank of a railway, " + h.air.toFixed(1) + " ft high", [x, y]]);
      else if (h.air < 11) wrong.push([{name: f.tags.name || f.id}, "has only " + (h.air - 3).toFixed(1) + " ft under a railway bridge", [x, y]]);
      else passed.add(f.tags.name || f.id);
    }
  }
}
if (decks3d.list.length < 60 || over < 50 || passed.size < 10) wrong.push([{name: "The list of bridges"}, `is short: ${decks3d.list.length}, ${over} points over a track, and ${passed.size} streets under one`, [0, 0]]);
for (const [d, what, at] of wrong.slice(0, 40)) console.log("FAIL", d.name || d.ways[0] || "a side street", what, "at", at.map(Math.round).join(","));
console.log(wrong.length ? `FAIL ${wrong.length} faults in the bridges` : `ok   ${decks3d.list.length} bridges and the side streets that join them meet the ground and clear the railway, and ${passed.size} streets pass under it`);

// The Rivanna Trail is walked from end to end, 4 ft at a time: every step on the ground or on a bridge's deck,
// with no jump in height, inside no building, and inside the ground that was surveyed.
const trail = trailIndex(read("data/walk/trail.json")), trod = [], grid = read("data/layers/terrain.json").grid;
const walls = createWalls(readdirSync(new URL("../data/walk/tiles", import.meta.url)).flatMap(f => Object.values(read("data/walk/tiles/" + f)).flatMap(t => footprintsOf(opened(t.b, skywalks).filter(b => !trail.covers.has(b[0]))))));

// A street in the city runs through no building, and a bridge between two buildings leaves room under it (build/skywalks.py).
const skyFaults = [], bridged = [...skywalks.bridges.values()].flat();
for (const f of raw["osm:streets"]) if (f.kind === "line" && !f.c && !["service", "track"].includes(f.tags.highway)) for (const l of f.g) for (let k = 0; k + 3 < l.length; k += 2) {
  const [x0, y0, x1, y1] = l.slice(k, k + 4).map(v => v / 10), n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 4);
  for (let i = 0; i <= n; i++) {
    const x = x0 + (x1 - x0) * i / n, y = y0 + (y1 - y0) * i / n;
    if (!walls.inside(x, y) || skyFaults.some(q => Math.hypot(q.x - x, q.y - y) < 150)) continue;
    skyFaults.push({x, y, what: `${f.tags.name || f.tags.highway} runs through a building at ${Math.round(x)},${Math.round(y)}: is it a bridge that build/skywalks.py should list?`});
  }
}
for (const {over, under, roof, outline} of bridged) {
  const high = Math.max(...outline.flat().flatMap(r => Array.from({length: r.length / 2}, (_, k) => ground(r[2 * k] / 10, r[2 * k + 1] / 10))));
  if (!(roof - under > 3 && roof - under < 40)) skyFaults.push({what: `the bridge over ${over} has no believable height`});
  if (under - high < 9) skyFaults.push({what: `the bridge over ${over} leaves only ${(under - high).toFixed(1)} ft under it`});
}
for (const f of skyFaults) console.log("FAIL", f.what);
if (!skyFaults.length) console.log(`ok   ${bridged.length} bridges between buildings have open air under them, and no street in the city runs through a building`);

// "Condominium" on a record says who owns a building, not what it is: none on the Downtown Mall is drawn as a house (build/rules.py).
const mall = raw["osm:streets"].filter(f => f.kind === "line" && f.tags.highway === "pedestrian").flatMap(f => f.g), mallFaults = [];
let onMall = 0;
for (const f of readdirSync(new URL("../data/walk/tiles", import.meta.url))) for (const t of Object.values(read("data/walk/tiles/" + f))) for (const b of t.b) {
  const info = fronts.get(b[0]), area = b[5].reduce((a, [q]) => a + Math.abs(ringArea(q)), 0);
  if (!info || area < 300 || b[0] > manifest.city_rows.buildings) continue;
  if (/condo/i.test(info.useDesc) && info.main && info.front === "house" && area >= 3000) mallFaults.push(`building ${b[0]}, a condominium of ${Math.round(area)} sq ft, would be drawn as a house`);
  const near = mall.some(l => l.some((_, k) => !(k % 2) && k + 3 < l.length && b[5].some(([q]) => q.some((_, j) => !(j % 2) && toSegment(q[j], q[j + 1], l[k], l[k + 1], l[k + 2], l[k + 3]) < 400))));
  if (!near) continue;
  onMall++;
  if (info.front === "house") mallFaults.push(`building ${b[0]} on a street for walkers would be drawn as a house`);
}
for (const f of mallFaults) console.log("FAIL", f);
if (onMall < 50) mallFaults.push(0), console.log("FAIL only", onMall, "buildings found on the Downtown Mall");
if (!mallFaults.length) console.log(`ok   none of the ${onMall} buildings on the Downtown Mall and the city's other streets for walkers is drawn as a house`);

const EDGE = 50;
let steps = 0, onDecks = 0;
trail.stretches.forEach((stretch, i) => {
  const {feet, gap} = stretch;
  let last = null, walked = 0;
  for (let d = 0; d < feet + 4; d += 4) {
    const s = trail.nav.sample(trail.nav.advance({i, d: 0, dir: 1}, d)), deck = decks3d.level(s.x, s.y, s.dx, s.dy) ?? ownDeck(decks3d.at(s.x, s.y), stretch) ?? null, z = deck ?? ground(s.x, s.y);
    const say = what => trod.push([i + 1, what, s.x, s.y]);
    if (!Number.isFinite(z)) say("has no ground");
    // Past the edge of the surveyed grid the ground keeps the edge's height. The trail strays 27 ft past it in the west.
    if (s.x < grid.west - EDGE || s.x > grid.west + (grid.cols - 1) * grid.step + EDGE || s.y > grid.north + EDGE || s.y < grid.north - (grid.rows - 1) * grid.step - EDGE) say("leaves the ground");
    if (last !== null && Math.abs(z - last) > 3) say("jumps " + (z - last).toFixed(1) + " ft");
    if (walls.inside(s.x, s.y)) say("goes into a building");
    [last, walked] = [z, d];
    steps++;
    if (deck !== null) onDecks++;
  }
  // Walk must end where the stretch does, and never carry on over the gap.
  const end = trail.nav.sample(trail.nav.advance({i, d: 0, dir: 1}, walked + 500)), far = trail.nav.sample({i, d: 1e9, dir: 1});
  if (Math.hypot(end.x - far.x, end.y - far.y) > 0.1 || !(gap > 0)) trod.push([i + 1, "does not stop at its end", end.x, end.y]);
});
const miles = trail.stretches.reduce((a, s) => a + s.feet, 0) / 5280;
if (miles < 15 || onDecks < 10) trod.push([0, `is short: ${miles.toFixed(1)} mi, ${onDecks} steps on bridges`, 0, 0]);
for (const [i, what, x, y] of trod.slice(0, 20)) console.log("FAIL trail stretch", i, what, "at", Math.round(x) + "," + Math.round(y));
console.log(trod.length ? `FAIL ${trod.length} faults on the Rivanna Trail` : `ok   the Rivanna Trail walks end to end: ${trail.stretches.length} stretches, ${miles.toFixed(1)} mi, ${steps} steps, ${onDecks} of them on bridges`);
// The national land cover beyond the city (cover.mjs): none inside the city line, none shown to the walker by a
// building, and still there.
const coverDoc = read("data/walk/cover.json"), cover = coverGrid(coverDoc), {west, north, cell, cols, rows: down} = cover.grid;
const line = read("data/osm/boundary.json").features.flatMap(f => f.g), corners = new Set(), painted = [], coverFaults = [];
for (const t of manifest.tiles) for (const b of read("data/walk/" + t.file)[t.tile.join("_")].b) for (const poly of b[5]) for (const ring of poly)
  for (let k = 0; k < ring.length; k += 2) corners.add(Math.floor((ring[k] / 10 - west) / cell) + (Math.floor((north - ring[k + 1] / 10) / cell)) * cols);
let inCity = 0, byHouse = 0, shown = 0;
for (let r = 0; r < down; r++)
  for (let c = 0; c < cols; c++) {
    const v = cover.value(c, r);
    if (!v) continue;
    painted.push(v & 7);
    if (inRings((west + (c + 0.5) * cell) * 10, (north - (r + 0.5) * cell) * 10, line)) inCity++;
    if (!(v & 8)) shown++;
    // A square with a building's corner in it is by a building.
    if (!(v & 8) && corners.has(c + r * cols)) byHouse++;
  }
if (coverDoc.runs.reduce((n, v, k) => (k % 2 ? n : n + v), 0) !== cols * down) coverFaults.push("data/walk/cover.json does not fill its grid");
if (inCity) coverFaults.push(`${inCity} squares of the national land cover are inside the city line`);
if (byHouse) coverFaults.push(`${byHouse} squares would colour the ground by a building near the walker: run build/land_cover.py`);
if (shown < 5000 || [1, 2].some(k => painted.filter(v => v === k).length < 2000)) coverFaults.push(`only ${shown} squares of land cover are shown to the walker`);
for (const f of coverFaults) console.log("FAIL", f);
if (!coverFaults.length) console.log(`ok   ${painted.length} squares of land cover beyond the city, ${shown} of them near enough to no building to show on foot`);

// The city on old maps (then.mjs): buildings are inside their area and sound, none of today's stands among them, and no word for race is in a file.
const thenFaults = [];
const middle = r => { let a = 0, x = 0, y = 0; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) { const k = r[j] * r[i + 1] - r[i] * r[j + 1]; a += k; x += (r[j] + r[i]) * k; y += (r[j + 1] + r[i + 1]) * k; } return [x / a / 3, y / a / 3]; };
// Each file with what was read on the map, the least parts of buildings, the least of today's left out, and names that must be there.
// Names printed on a map of up to 1940 are published (owner, 2027-01-01).
for (const [file, source, parts, away, names] of [
  ["then-1907", "map_1907", 1000, 150, ["Norman Building", "Walker Building", "Geo. B. Marshall Jr.", "Wood, Vest & Co.", "Way Carriage Co.", "Central Coal Co."]],
  ["then-1907-corner", "map_1907_corner", 250, 120, ["Anatomical Hall"]],
  ["then-1920", "map_1920", 800, 150, ["National Bank of Charlottesville", "Jefferson Theatre", "Lafayette Theatre", "Piedmont Garage", "Peoples National Bank"]],
  ["then-1920-hill", "map_1920_hill", 100, 2, ["Zion Union Baptist Church"]],
]) {
  const then = read(`data/walk/${file}.json`), faults = [], within = (x, y) => inRings(x, y, then.area), hide = new Set(then.hide_rows);
  for (const b of then.buildings) {
    if (!within(...middle(b.ring))) faults.push(`building ${b.id} is outside its area`);
    if (!(b.floors >= 1 && b.floors <= 7 && b.feet >= 8 && b.feet <= 110)) faults.push(`building ${b.id} has ${b.floors} floors and ${b.feet} ft`);
  }
  if (/negro|colou?red|\bcol'?d\b|chinese|\bblack\b/i.test(JSON.stringify(then) + JSON.stringify(read(`build/${source}.json`)))) faults.push("a word for race is in its files");
  for (const name of names) if (!then.buildings.some(b => b.name === name)) faults.push(name + " is on the map but not in the file");
  let gone = 0;
  for (const b of tileRows) {
    const at = middle(b[5][0][0]);
    if (!within(...at)) { if (hide.has(b[0]) && !b[5][0][0].some((v, k) => k % 2 && within(b[5][0][0][k - 1], v))) faults.push(`row ${b[0]} is hidden but stands elsewhere: run build/then.py`); continue; }
    if (hide.has(b[0])) gone++;
    else if (!then.still[b[0]]) faults.push(`row ${b[0]} of today still stands in it: run build/then.py`);
  }
  if (then.buildings.length < parts || gone < away) faults.push(`only ${then.buildings.length} buildings, and ${gone} of today's left out`);
  if (!faults.length) console.log(`ok   ${then.place} in ${then.year}: ${then.buildings.length} parts of buildings, and ${gone} of today's left out`);
  thenFaults.push(...faults.map(f => `${file}: ${f}`));
}
// A line is cut where it leaves the kept ground, and keeps its own corners.
if (JSON.stringify(cutLine([0, 0, 100, 0, 100, 100], [[50, -10, 50, 10]], x => x > 50)) !== "[[50,0,100,0,100,100]]") thenFaults.push("a street is not cut at the edge of an old map");
for (const f of thenFaults.slice(0, 20)) console.log("FAIL", f);
process.exit(placeFaults.length || high || thenFaults.length || roadFaults.length || homeFaults.length || skyFaults.length || mallFaults.length || leftFaults.length || steepleFaults.length || coverFaults.length || roofFaults.length || bad.size || broken.length || lost.length || moved.length || blocked.length || few || wrong.length || leaning.length > 800 || tips || rougher || hanging > HANGING || covered.length || trod.length ? 1 : 0);
