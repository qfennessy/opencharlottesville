// Buildings and fronts.
//
// Geometry mode: one merged mesh of MassGIS structures a tile, raised to the City height where one is
// recorded; a structure with no height is a low marker with an outline (meshes.mjs buildingMeshes).
// Nothing illustrated is built.
//
// Illustrated mode: each structure is planned from its records (fronts.mjs): the outline, the City
// height, and the assessor style, storeys, year and use of its rank 1 parcel
// (data/medford/walk/fronts/fronts.json.gz, built by medford_walk/fronts.py). The tile shell
// (shell.mjs) draws wall finishes with painted windows, foundations, gables, pitched, hipped and flat
// roofs with eaves and cornices. Near the walker relief.mjs replaces the painted windows with real
// bays, glass that opens onto rooms, doors with stoops and, where the assessor use is retail or mixed,
// shopfronts. Roof forms, finishes, paint, bays, doors and shopfronts are illustration; a roof is fitted
// inside the recorded height. A structure with no recorded height stays a marker, except the largest
// structure on a parcel with assessor storeys, which is raised from them as labelled illustration
// (record.drawnFrom); the inspector says so.
//
// Interface: createBuildings(ctx) -> {tile(t), frame(), mode(), streets(), near(x, y, r), count(), stats()}
//   tile(t)        a Group for the tile, with userData.records for picking and collisions
//   near(x, y, r)  structure records of loaded tiles within r ft of a point (bbox in feet, rings in tenths)
import {eraMaterial} from "./time.mjs";
import {inRings, tilesNear, tileKey, tileOf} from "./geo.mjs";
import {boxOf, buildingMeshes, roofParts} from "./meshes.mjs";
import {churchGroup, churchWalls} from "./churches.mjs";
import {steepleGroup, steeplesTable} from "./steeples.mjs";
import {skywalkGroup} from "./skywalks.mjs";
import {homeBox, homesOf, rowFronts, rowsTable} from "./rowhouses.mjs";
import {classOf, lotWall, garageWay, frontsTable, roofsTable, lookOf, plan, streetIndex, frontWall, streetWalls, matchSigns, tradeSegment, buildingName, COMMERCIAL} from "./fronts.mjs";
import {shellMeshes} from "./shell.mjs";
import {createWallMaterials} from "./walls.mjs";
import {reliefSteps} from "./relief.mjs";
import {ROTUNDA, notched, rotunda} from "./landmarks.mjs";
import {COVERED, SCANNED as TODAY, landmarkGroup} from "./scanned.mjs";
import {courthouseThen} from "./courthouse.mjs";
import {COURTS} from "./then.mjs";
import {drawnWalls, facadeGroup, LETTERED, FACADES} from "./facades.mjs";
import {lanternMaterial} from "./life-props.mjs";
import {art} from "../../../viewer/architecture.js";

const SCANNED = new Map([...TODAY, ...Object.entries(COURTS).map(([year, name]) => [name, courthouseThen(year)])]);
const FRONTS = "data/walk/fronts.json";
// Business names recorded in OpenStreetMap (medford_walk/signs.py), lettered on the nearest sign board.
const SIGNS = "data/walk/signs.json";
const ROOFS = "data/walk/roofs.json";
const STEEPLES = "data/walk/steeples.json", HOMES = "data/walk/rows.json";

export function createBuildings(ctx) {
  const {THREE, data} = ctx;
  const windowTexture = (() => {
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const x = c.getContext("2d");
    x.fillStyle = "#2f3a48";
    x.fillRect(18, 12, 28, 34);
    x.fillStyle = "#56657a";
    x.fillRect(20, 14, 24, 13);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = ctx.renderer.capabilities.getMaxAnisotropy();
    return t;
  })();
  const materials = {
    material: new THREE.MeshLambertMaterial({vertexColors: true, side: THREE.DoubleSide}),
    edgeMaterial: new THREE.LineBasicMaterial({color: 0x4b4336}),
    windowMaterial: new THREE.MeshBasicMaterial({map: windowTexture, alphaTest: 0.5, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2}),
  };
  for (const m of Object.values(materials)) eraMaterial(m).userData.shared = true;
  let walls = null;
  const byTile = new Map(), plansByTile = new Map();
  let fronts = null, index = null, roofs = new Map(), steeples = new Map(), rowsOf = new Map();
  let signs = [];
  const load = () => Promise.all([
    data.file(FRONTS).then(doc => {
      const table = frontsTable(doc);
      fronts = {...table, get: row => ctx.get("then")?.info(row) ?? table.get(row)}; // a building on an old map (then.mjs)
    })
      .catch(err => console.warn("Fronts not loaded; drawing plain structures.", err)),
    data.file(ROOFS).then(doc => (roofs = roofsTable(doc)))
      .catch(err => console.warn("Roof colours and shapes not loaded; drawing guesses.", err)),
    data.file(STEEPLES).then(doc => (steeples = steeplesTable(doc)))
      .catch(err => console.warn("Steeples not loaded; churches stay without them.", err)),
    data.file(HOMES).then(doc => (rowsOf = rowsTable(doc)))
      .catch(err => console.warn("Rows of houses not loaded; each is drawn as one house.", err)),
    data.file(SIGNS).then(doc => (signs = doc.signs || []))
      .catch(err => console.warn("Sign names not loaded; sign boards stay plain.", err)),
  ]);
  // First those round the first spot, then all (data.mjs).
  const nearReady = load(), all = data.whole, frontsReady = data.wholeReady.then(() => (all ? nearReady : load()));
  ctx.on("whole", () => (index = null));

  // ---------- relief near the walker ----------
  const relief = {group: null, at: [Infinity, Infinity], job: null, dirty: true, ms: 0, counts: null};
  const range = () => (ctx.phone() ? 150 : 260);
  const fine = () => (ctx.phone() ? 70 : 115);
  let sky = null;
  const windowSky = () => {
    if (sky) return sky;
    // [integration r1] One sky for glass: the light piece's dome uniforms when it offers them.
    const light = ctx.get("light");
    if (light && light.sky && light.sky()) return (sky = light.sky());
    ctx.scene.traverse(o => {
      const u = o.material && o.material.uniforms;
      if (!sky && u && u.towardSun && u.high && u.low) sky = u;
    });
    return sky;
  };
  function dropRelief() {
    if (relief.group) {
      ctx.world.remove(relief.group);
      relief.group.traverse(o => (o.geometry && o.geometry.dispose(), o.onDispose && o.onDispose()));
      relief.group = null;
    }
    relief.job = null;
    if (walls) walls.near.value.set(0, 0, -1);
  }
  function startRelief(x, y) {
    const r = range();
    const plans = [], away = p => Math.hypot((p.at || p.roof.box).cx - x, (p.at || p.roof.box).cy - y), time = ctx.get("time"); // of the chosen year; a building with no year stays plain (time.mjs)
    for (const w of tilesNear(x, y, r + 60))
      for (const p of plansByTile.get(w.key) || [])
        if (away(p) < r && !(time.on() && (!time.built(p.row) || time.gone(p.row)))) plans.push(p);
    plans.sort((a, b) => away(a) - away(b));
    relief.job = {gen: reliefSteps(THREE, plans, {eye: [x, y], fine: fine(), mats: walls, sky: windowSky(),
      ground: data.terrain.surface, mobile: ctx.phone()}), x, y, r, t0: performance.now(), work: 0};
    relief.at = [x, y];
    relief.dirty = false;
  }
  // Fronts drawn by hand (facades.mjs) stand in every loaded tile, near or far. One is hidden before its building's
  // year, and while the building rises in that year.
  const drawn = new Set();
  function showDrawn() {
    const time = ctx.get("time");
    for (const g of drawn) {
      const row = g.userData.row;
      g.visible = !(time?.on() && (time.gone(row) || time.moving() && fronts && time.year() - fronts.built(row) < 2));
    }
  }
  ctx.on("year", () => { // time.mjs
    dropRelief();
    relief.dirty = true;
  });
  // ---------- the picked structure ----------
  // A tapped structure is ringed at its foot in a bright band (its MassGIS outline, a
  // record), until the card closes. Both modes.
  let picked = null, pickedRec = null;
  // [gauntlet feel r3] One clean band on the ground round the foot of the walls, hidden where the walls
  // hide it, in place of three lines drawn through everything at a guessed height.
  const pickMat = new THREE.MeshBasicMaterial({color: 0xffb21a, transparent: true, opacity: 0.92, side: THREE.DoubleSide,
    depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4});
  pickMat.userData.shared = true;
  const BAND = 1.6; // ft out from the outline
  function showPicked() {
    const rec = ctx.W && ctx.W.selected;
    const want = rec && rec.rings && rec.bbox ? rec : null;
    if (want === pickedRec) return;
    if (picked) {
      ctx.world.remove(picked);
      picked.geometry.dispose();
      picked = null;
    }
    pickedRec = want;
    if (!want) return;
    const pos = [], z = (x, y) => data.terrain.surface(x, y) + 0.6;
    for (const poly of want.rings)
      for (const r of poly.slice(0, 1)) {
        const pts = [];
        for (let k = 0; k + 1 < r.length; k += 2) pts.push([r[k] / 10, r[k + 1] / 10]);
        if (pts.length > 2 && Math.hypot(pts[0][0] - pts.at(-1)[0], pts[0][1] - pts.at(-1)[1]) < 0.01) pts.pop();
        let area = 0;
        pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]; area += p[0] * q[1] - q[0] * p[1]; });
        const out = area > 0 ? 1 : -1; // counter-clockwise rings face out to the right of each edge
        pts.forEach((a, i) => {
          const b = pts[(i + 1) % pts.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
          if (L < 0.05) return;
          const nx = out * (b[1] - a[1]) / L * BAND, ny = -out * (b[0] - a[0]) / L * BAND;
          const A = [a[0], a[1]], B = [b[0], b[1]], C = [b[0] + nx, b[1] + ny], D = [a[0] + nx, a[1] + ny];
          for (const [x, y] of [A, B, C, A, C, D]) pos.push(x, z(x, y), -y);
        });
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    picked = new THREE.Mesh(g, pickMat);
    picked.name = "picked structure";
    picked.userData = {marker: "the structure whose card is open (its mapped outline)"};
    picked.raycast = () => {};
    ctx.world.add(picked);
  }

  function frame() {
    showPicked();
    showDrawn();
    if (ctx.style().name !== "illustrated" || !walls) return;
    // While the year moves (time.mjs), or buildings are coloured by age, the painted windows stand in for the relief.
    const time = ctx.get("time");
    if (time.moving() || time.on() && time.ages()) {
      if (relief.group || relief.job) dropRelief();
      relief.dirty = true;
      return;
    }
    const x = ctx.camera.position.x, y = -ctx.camera.position.z;
    if (!relief.job && (relief.dirty || Math.hypot(x - relief.at[0], y - relief.at[1]) > (ctx.phone() ? 45 : 70)))
      startRelief(x, y);
    const job = relief.job;
    if (!job) return;
    const t0 = performance.now();
    // [integration r1] The relief shares the frame's building slice with the ground and the trees (pace.mjs).
    const pace = ctx.get("pace");
    let res;
    if (pace) res = pace.run(job.gen);
    else {
      do res = job.gen.next();
      while (!res.done && performance.now() - t0 < 3);
    }
    job.work += performance.now() - t0;
    if (!res.done) return;
    relief.job = null;
    if (relief.group) {
      ctx.world.remove(relief.group);
      relief.group.traverse(o => (o.geometry && o.geometry.dispose(), o.onDispose && o.onDispose()));
    }
    relief.group = res.value;
    ctx.world.add(relief.group);
    relief.ms = +job.work.toFixed(1);
    relief.counts = relief.group.userData.counts;
    walls.near.value.set(job.x, job.y, job.r);
    ctx.emit("block", {relief: true});
  }

  // ---------- tiles ----------
  /** Where a drawn height comes from, for the card: the roof levels measured, and a City height it replaces. */
  function heightRecord(b) {
    const h = data.heights?.get(b[0]);
    if (b.levels) return {heightSource: b.levels.source, levels: b.levels.parts.length, was: h ? h.was || h.ft : 0, wasSource: h ? h.wasSource || h.source : ""};
    return {heightSource: h?.source || "", was: h?.was || 0, wasSource: h?.wasSource || ""};
  }

  const wallsFor = style => style.name === "illustrated" ? (walls ??= createWallMaterials(THREE, ctx.renderer)) : null;

  function tile(t) {
    if (!t.data.b.length) return null;
    const rows = t.data.b.flatMap(b => (SCANNED.has(b[1]) ? [b] : roofParts(b[1] === ROTUNDA ? notched(b) : b, data.levels)));
    const style = ctx.style();
    const ground = data.terrain.surface;
    /** The mapped streets for cars near a building, in ft. */
    const carLines = b => {
      const xs = b[5].flatMap(p => p[0].filter((_, k) => k % 2 === 0)), ys = b[5].flatMap(p => p[0].filter((_, k) => k % 2)), box = [Math.min(...xs) - 300, Math.min(...ys) - 300, Math.max(...xs) + 300, Math.max(...ys) + 300];
      const meets = g => { let [a, c, d, e] = [Infinity, Infinity, -Infinity, -Infinity]; for (let k = 0; k < g.length; k += 2) (a = Math.min(a, g[k])), (d = Math.max(d, g[k])), (c = Math.min(c, g[k + 1])), (e = Math.max(e, g[k + 1])); return a < box[2] && d > box[0] && c < box[3] && e > box[1]; };
      return (data.layers["osm:streets"] || []).filter(f => f.kind === "line" && !/^(pedestrian|footway|steps|path|cycleway)$/.test(f.tags?.highway)).flatMap(f => typeof f.g[0] === "number" ? [f.g] : f.g).filter(meets).map(g => g.map(v => v / 10));
    };
    const group = new THREE.Group(), fronted = [];
    let planned = [];
    // A landmark drawn whole from its scan (scanned.mjs) takes the place of its building's shape.
    const whole = rows.filter(b => SCANNED.get(b[1])?.replaces), others = rows.filter(b => !whole.includes(b) && !COVERED.has(b[1]) && b[5].length);
    let rest = others;
    if (style.name === "illustrated" && fronts) {
      walls ??= createWallMaterials(THREE, ctx.renderer);
      index ??= data.streets ? streetIndex(data.streets.paths) : null;
      rest = [];
      for (const b of others.flatMap(b => homesOf(b, rowsOf))) {
        const box = b.row ? homeBox(boxOf(b, data.heights, ground), boxOf(b.row, data.heights, ground)) : boxOf(b, data.heights, ground);
        // The Rotunda is drawn from its own scan, and the fronts drawn by hand keep the roof they were fitted to.
        let known = b[1] === ROTUNDA ? null : roofs.get(b[0]);
        if (known && FACADES.some(f => f.row === b[0])) known = {...known, form: ""};
        const facts = fronts.get(b[0]), p = plan(b, box, facts, ground, index, known);
        if (!p) {
          rest.push(b);
          continue;
        }
        p.drawn = drawnWalls(p); // first: it may cut a long wall
        p.front = frontWall(p, index);
        if (p.decks) p.way = garageWay(p, carLines(b));
        p.church = churchWalls(p, steeples.get(b[0]));
        if (p.store) {
          // Three shops or more that OpenStreetMap maps in it make a row, and so does a smaller building with no name.
          // Else it is one store. Its front looks at its parking.
          const inside = signs.filter(s => b[5].some(poly => inRings(s[0], s[1], poly)));
          if (inside.length < 3 && (p.area >= 30000 || facts?.name)) p.store = "box";
          p.storeName = (inside.find(s => /^shop=/.test(s[3])) || inside[0] || [])[2] || "";
          // A name on a City building can be an old one or a person's, so buildingName decides about that below.
          if (!p.storeName && !/^City/.test(b[1])) p.storeName = facts?.name || "";
          const lots = data.streets && data.section(p.walls[0].x0, p.walls[0].y0).lotGrid;
          const at = lots ? lotWall(p, (x, y) => lots.within(x * 10, y * 10) >= 0) : -1;
          if (at >= 0) p.front = at, p.lot = true;
          // The middle of a store can be 300 ft from its door, so its front says when it is near enough for its details.
          const f = p.walls[p.front];
          if (f) p.at = {cx: (f.x0 + f.x1) / 2, cy: (f.y0 + f.y1) / 2};
        }
        // Shopfronts go on whole street walls; a facet of a curved run keeps its painted windows.
        // A service station or car wash (assessor Style, fronts.mjs TRADES) gets one too.
        p.shopWalls = COMMERCIAL.has(p.cls) || p.trade?.front ? streetWalls(p, index).filter(wi => !p.walls[wi].facet && !p.drawn.has(wi) && p.walls[wi].len >= 8) : [];
        let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
        for (const poly of b[5])
          for (let k = 0; k < poly[0].length; k += 2) {
            bx0 = Math.min(bx0, poly[0][k] / 10); bx1 = Math.max(bx1, poly[0][k] / 10);
            by0 = Math.min(by0, poly[0][k + 1] / 10); by1 = Math.max(by1, poly[0][k + 1] / 10);
          }
        const info = p.info;
        p.record = {row: b[0], struct: b[1], imageryDate: b[2], imagery: b[3], type: b[4], ...box,
          bbox: [bx0, by0, bx1, by1], rings: b[5], whole: b.full || b.whole, address: b.row ? b.home.address : info && info.address || "", home: b.row ? [b.unit + 1, b.units] : null,
          ...heightRecord(b), name: info && info.name || "", walls: info?.walls || "", roofCover: info?.roof || "", drawnFrom: p.drawnFrom || 0, drawnTop: p.top, drawnAs: p.shed ? "a one-storey garage or shed" : "",
          front: info ? {loc: info.loc, style: info.style, stories: info.stories, year: info.year, use: info.useDesc, useCode: info.use, main: info.main, cls: p.cls,
            // The facts of a home in a row are those of its own lot. Style and storeys are known only for the lot that the City's building goes with.
            ...(b.row && b.home.lot !== info.loc ? {loc: b.home.lot, style: "", stories: 0, year: b.home.year, use: b.home.use, main: true} : {})} : null,
          roof: {drawn: p.roof.form, pitch: p.roof.form === "flat" ? 0 : p.roof.rise / p.roof.span, known, levels: !!b.whole, parts: p.roof.from && p.roof.parts?.length || 0},
          illustration: `${p.roof.from || b.whole ? "" : `roof shape (${p.roof.form}), `}${known?.colour ? "" : "roof colour, "}${info?.walls || known?.brick ? "wall colours" : "wall finish"}, paint, windows, doors` +
            (p.shopWalls.length ? ", shopfronts, awnings and sign boards" : "") + "."};
        // The front drawn for the kind of business, when the recorded use names one (fronts.mjs TRADES).
        if (p.trade && p.shopWalls.length) {
          p.tradeSeg = tradeSegment(p);
          p.record.front.trade = p.trade.trade;
          p.record.illustration += ` The front is drawn as a ${p.trade.trade} from the use that the City records, ` +
            `"${p.trade.style}"` + (p.tradeSeg ? `; where OpenStreetMap records no business ` +
            `name its board reads "${p.trade.word}", the kind of business and not its name.` : ".");
        }
        if (p.store) p.record.illustration += p.store === "box" ? " It is drawn as one big store, one storey high" + (p.lot ? ", with its entrance towards the parking." : ".") : " It is drawn as a row of shops, one storey high.";
        if (p.church.length) p.record.illustration += " Its tall windows and its door are drawn because the records name it as a church. No record says what they look like.";
        if (p.decks) p.record.illustration += " It is drawn with open parking decks, because its recorded use or name says that it is for parking." +
          " Their number is " + (info.stories >= 1 && Math.floor(info.stories) === p.levels ? "recorded." : "estimated from its height.");
        if (info?.astray) p.record.illustration += ` The City records one use, "${info.useDesc}", for the whole parcel. Another building there has it, so this one is drawn without it.`;
        const front = [...p.drawn.values()][0]?.facade;
        if (front) p.record.illustration += ` One front is drawn by hand after photographs. Its main heights are ` +
          `measured (${front.survey || 2024} USGS lidar); its colours, windows, stonework, doors, signs and lights are drawn.`;
        if (b.row) p.along = b.along;
        planned.push(p);
      }
      rowFronts(planned);
      // Names recorded in OpenStreetMap whose point lies in this tile go on the nearest sign board. A shop with none
      // gets the name recorded for its building. A name inside a landmark drawn whole must not move to the house next door.
      const then = ctx.get("then");
      const free = signs.filter(s => !then.hides(s[0] / 10, s[1] / 10) && !LETTERED.has(s[4]) && !whole.some(b => b[5].some(poly => inRings(s[0], s[1], poly))));
      matchSigns(planned, free, (x, y) => tileKey(...tileOf(x, y)) === t.key);
      for (const p of planned) {
        const front = [...p.drawn.values()][0]?.facade; // its names are part of the drawing
        if (p.info?.then) {
          if (then.sign(p.row) && tradeSegment(p, true)) p.signs.set(tradeSegment(p, true), {name: then.sign(p.row), tag: ""});
        } else if (front) p.record.signs = [...new Set([...signs.filter(s => front.signs.includes(s[4])).map(s => s[2]), ...[...p.signs.values()].map(v => v.name)])];
        else if (!p.signs.size && p.store === "box" && p.storeName && tradeSegment(p, true)) {
          p.signs.set(tradeSegment(p, true), {name: p.storeName, tag: ""});
          p.record.signs = [p.storeName];
          p.record.illustration += ` Its sign shows the name that OpenStreetMap records here (${p.storeName}). It may be out of date.`;
        } else if (!p.signs.size && /^City/.test(p.record.struct) && buildingName(p)) {
          p.signs.set(tradeSegment(p, true), {name: p.info.name, tag: ""});
          p.record.signs = [p.info.name];
          p.record.illustration += ` Its sign shows the name recorded for this building by the City or OpenStreetMap (${p.info.name}). It may be out of date.`;
        } else if (p.signs.size) {
          const names = [...new Set([...p.signs.values()].map(v => v.name))];
          p.record.signs = names;
          p.record.illustration += ` Sign lettering (${names.join(", ")}) shows business names recorded in ` +
            "OpenStreetMap (Map data (c) OpenStreetMap contributors, ODbL) on the shop front nearest each " +
            "point; typeface and colours are drawn.";
        }
      }
      if (planned.length) {
        const round = planned.find(p => p.record.struct === ROTUNDA);
        if (round) group.add(rotunda(THREE, round.record, ground, true));
        const shell = shellMeshes(THREE, planned, walls, t.key);
        group.add(shell);
        for (const p of planned) if (p.church.length) group.add(churchGroup(THREE, p, p.church, p.record, walls));
        for (const f of new Set(planned.flatMap(p => [...p.drawn.values()].filter(d => d.first).map(d => d.facade)))) {
          const front = facadeGroup(THREE, f, {mats: walls, sky: windowSky(), phone: ctx.phone(), lantern: lanternMaterial(THREE), year: fronts.built(f.row)});
          group.add(front);
          fronted.push(front);
          drawn.add(front);
        }
        showDrawn();
      }
      plansByTile.set(t.key, planned);
      relief.dirty = true;
    }
    let recs = planned.map(p => p.record);
    if (rest.length) {
      const b = buildingMeshes(THREE, {...t.data, b: rest}, data.heights, ground, style, {...materials, wall: ctx.get("then").wall});
      b.mesh.castShadow = b.mesh.receiveShadow = true;
      group.add(...[b.mesh, b.windows, b.outlines].filter(Boolean));
      // The assessor site address of a structure's rank 1 parcel titles its card (a record, both modes).
      if (fronts) b.records.forEach((r, i) => Object.assign(r, {address: fronts.get(r.row)?.address || "", name: fronts.get(r.row)?.name || "", whole: rest[i].full || rest[i].whole, ...heightRecord(rest[i])}));
      const round = b.records.find(r => r.struct === ROTUNDA);
      if (round) group.add(rotunda(THREE, round, ground, style.name === "illustrated"));
      recs = recs.concat(b.records);
    }
    for (const b of whole) {
      // The record is made as any building's is; its plain shape is thrown away.
      const made = buildingMeshes(THREE, {...t.data, b: [b]}, data.heights, ground, style, materials);
      for (const m of [made.mesh, made.windows, made.outlines]) m?.geometry.dispose();
      const info = fronts?.get(b[0]), record = Object.assign(made.records[0], {address: info?.address || "", whole: b.whole, ...heightRecord(b),
        front: info ? {loc: info.loc, style: info.style, stories: info.stories, year: info.year, use: info.useDesc, useCode: info.use, main: info.main} : null});
      group.add(landmarkGroup(THREE, SCANNED.get(b[1]), record, ground, wallsFor(style)));
      recs = recs.concat(record);
    }
    // One that stands beside its building (the amphitheatre's seats) shares that building's record.
    for (const record of recs) {
      const L = SCANNED.get(record.struct);
      if (L && !L.replaces) group.add(landmarkGroup(THREE, L, record, ground, wallsFor(style)));
    }
    // A bridge that is all of its building has no walls on the ground: its record is made as any building's is, and is nowhere in the way.
    for (const b of rows.filter(b => !b[5].length)) {
      const made = buildingMeshes(THREE, {...t.data, b: [Object.assign([...b.slice(0, 5), b.full, ...b.slice(6)])]}, data.heights, ground, style, materials);
      for (const m of [made.mesh, made.windows, made.outlines]) m?.geometry.dispose();
      recs = recs.concat(Object.assign(made.records[0], {address: fronts?.get(b[0])?.address || "", name: fronts?.get(b[0])?.name || "", whole: b.full, rings: [], ...heightRecord(b)}));
    }
    for (const row of new Set(recs.map(r => r.row))) {
      const over = data.skywalks?.bridges.get(row);
      if (over) group.add(skywalkGroup(THREE, over, recs.find(r => r.row === row), wallsFor(style), planned.find(p => p.record.row === row)?.look));
      const s = steeples.get(row), of = s && recs.filter(r => r.row === row); // the highest part, where a church has several roof levels
      if (s) group.add(steepleGroup(THREE, s, of.reduce((a, b) => (b.top > a.top ? b : a)), ground, wallsFor(style), planned.find(p => p.record.row === row)?.look));
    }
    group.userData.records = recs;
    byTile.set(t.key, recs);
    group.userData.dispose = () => {
      byTile.delete(t.key);
      plansByTile.delete(t.key);
      for (const f of fronted) {
        drawn.delete(f);
        f.traverse(o => o.onDispose && o.onDispose());
      }
    };
    return group;
  }

  function mode() {
    const illustrated = ctx.style().name === "illustrated";
    art.on.value = illustrated ? 1 : 0;
    dropRelief();
    relief.dirty = true;
  }

  return {
    /** The porches, steps and window frames drawn near the camera, for what flies (air.mjs). */
    near3d: () => relief.group,
    tile, frame, mode,
    streets() {
      index = null;
      dropRelief();
    },
    opening: () => nearReady,
    ready: () => frontsReady,
    signs: () => fronts ? signs : null,
    built: row => fronts ? fronts.built(row) : 0,
    years: () => fronts ? fronts.years() : [],
    plans: () => [...plansByTile.values()].flat(),
    // [integration r1] A tap on near relief (bays, doors, stoops, porches, shopfronts) reads the structure it
    // stands on or against: the record whose outline holds the point, else the nearest outline within 8 ft.
    structureAt(x, y) {
      let best = null, bd = 8;
      for (const rec of this.near(x, y, 40)) {
        if (!rec.rings || !rec.bbox) continue;
        const [x0, y0, x1, y1] = rec.bbox;
        const d = Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(y0 - y, 0, y - y1));
        if (d > bd) continue;
        if (rec.rings.some(poly => inRings(x * 10, y * 10, poly))) return rec;
        if (d < bd) best = rec, bd = d;
      }
      return best;
    },
    // [integration r2] The wall tone a structure is painted near the walker (fronts.mjs lookOf), for the
    // distant skyline beyond the loaded tiles, so far blocks keep their brick, clapboard and paint instead
    // of one pale stucco. Masonry is tinted brick or tan; null until the fronts file is in.
    wallTone(row, area) {
      if (!fronts) return null;
      const info = fronts.get(row), look = lookOf(row, classOf(info, area), info, null, area);
      return look.finish === "brick" ? "#93503d" : look.finish === "tan" ? "#b89a74" : look.wall;
    },
    near(x, y, r = 60) {
      const out = [];
      for (const w of tilesNear(x, y, r)) if (byTile.has(w.key)) out.push(...byTile.get(w.key));
      return out;
    },
    count: () => [...byTile.values()].reduce((a, r) => a + new Set(r.map(v => v.row)).size, 0),
    stats: () => ({relief: relief.group ? {ms: relief.ms, ...relief.counts} : null,
      planned: [...plansByTile.values()].reduce((a, p) => a + p.length, 0)}),
  };
}
