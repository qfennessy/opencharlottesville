// Trees and greenery.
//
// Illustrated mode draws every City tree record near the walker as a tree from the Cambridge walk's
// generator (viewer/green.js): a trunk sized by the recorded diameter at breast height, branches, and
// leaf cards painted locally, with the crown habit of the recorded species (green-plan.mjs habit).
// Distance budgets follow viewer/walk.js: the nearest 85 trees (50 on a phone) get branches, the next
// 300 (150) within 520 ft (460) a crown of cards, and nothing beyond, where the fog closes. Shrubs
// line the edges of mapped parks and open space near the walker. The choice is remade when the walker
// has moved 110 ft, built a few trees a frame, and swapped in whole.
//
// Round 2: tree crowns found in the laser surveys, or in satellite canopy heights where no survey was
// read (data/walk/canopy.json), fill the streets and lots the City inventory does not cover. Each is drawn
// at its position, height and crown width; its habit, trunk, branches and leaves are
// illustration (neither holds a species). A crown the builder linked to a City tree gives that tree
// its height and width, and the City record keeps its species and trunk. Where a lidar tile is not yet
// downloaded the file has no crowns and nothing is drawn. Beyond the drawn crowns, out to 1,500 ft
// (1,000 on a phone), a far canopy of simple instanced crowns at the same recorded sizes.
//
// Fact and illustration: the position, trunk diameter and species are the City's record, and position,
// height and crown width are the lidar's; branches, leaves, crown habit of lidar trees, the stem height
// below the crown, stakes, pits and shrubs are illustration and are labelled so. Geometry mode draws the
// lidar crowns as neutral markers (a record) and no tree. A tap on a tree shows its record. With the City
// layers off the lidar crowns are still drawn (USGS public domain), and no City tree.
//
// Interface: createGreen(ctx) -> {frame(), mode(), streets(), settled(), stats(), record(i), inspect(hit)}
import {groundTint} from "./night.mjs";
import {clearing, generateTreeSteps, greenery} from "../../../viewer/green.js";
import {tilesNear} from "./geo.mjs";
import {onLawn} from "./lawn.mjs";
import {inStadium} from "./stadium.mjs";
import {canopyLight} from "../../../viewer/avenue-verge.mjs";
import {finishNow} from "../../../viewer/slices.mjs";
import {BUDGET, FAR, STRIDE, addTo, canopyRows, chooseShrubs, clearOf, foundationShrubs, streetDistance, toSquare, treeCard, dropReason, chooseTrees, farTrees, fit, gridOf, joinCanopy, mergeBatches, polygonGrid, polygonTest, seat, segmentGrid, roadPits, treePits, treeTable, youngScale, UNRECORDED_DBH} from "./green-plan.mjs";

const CROWNS = "data/walk/crowns/"; // data/walk/canopy.json in squares (bundle.mjs)

export const LABELS = {
  wood: "tree trunks and branches: City trunk diameter as recorded, height as measured by laser or estimated from satellite; branching and the stem below the crown illustrated",
  leaves: "tree crowns: height measured by laser or estimated from satellite, width estimated; leaf cards and habit (the City species' or, for lidar crowns, a broadleaf guess) illustrated",
  far: "far tree crowns: card crowns at crown and City positions and sizes, illustrated",
  stakes: "stakes beside young City trees, illustrated",
  foot: "mulch rings and contact shade at the foot of trees outside pits, illustrated",
  marker: "tree crowns: position and height from a USGS laser survey of 2015 or 2025 with an estimated width, else all three from the Meta and WRI satellite canopy height map",
  shade: "ground shade under trees, illustrated",
  shrubs: "shrubs along park edges and the street side of houses, illustrated (no record maps them)",
  pits: "planting pits where a recorded tree stands in a mapped sidewalk, illustrated",
};

export function createGreen(ctx) {
  const {THREE, data} = ctx;
  let lidar = 0, marks = null, warmed = 0, warmMs = 0, compiling = false, table = [], grid = null, boxes = null, walkGrid = null, streetGrid = null, block = null, job = null, stats = null;
  const budget = () => (ctx.phone() ? BUDGET.phone : BUDGET.desktop);

  function index() {
    table = treeTable(data.trees || []);
    table = clear(table).map((t, i) => Object.assign(t, {i}));
    grid = gridOf(table);
    lidar = 0;
    for (const s of squares.values()) if (s.rows) plant(s.rows);
    streetGrid = segmentGrid((data.streets && data.streets.paths) || []);
    around = null;
  }
  // The street section round the trees being chosen (data.section), and the lookups in it.
  let around = null, lawns = [], walks = [];
  function look(x, y) {
    const s = data.streets ? data.section(x, y) : {};
    if (around === s) return;
    around = s;
    lawns = s.lawns || [];
    walks = s.walks || [];
    boxes = lawns.map(p => {
      const ring = Array.isArray(p[0]) ? p[0] : p;
      let l = Infinity, r = -Infinity, s = Infinity, n = -Infinity;
      for (let j = 0; j < ring.length; j += 2) {
        l = Math.min(l, ring[j]); r = Math.max(r, ring[j]);
        s = Math.min(s, ring[j + 1]); n = Math.max(n, ring[j + 1]);
      }
      return [l, r, s, n];
    });
    walkGrid = polygonGrid(walks);
    // [round 4] The class-width carriageway (never wider than the fitted one): enough for the far crowns.
    roadAt = polygonTest(s.roads || []);
    walkAt = null;
    driveAt = null;
    pathAt = null;
  }
  // A crown over a raised bridge stands beside or below it: it would come up through the deck.
  // The old maps show no trees, so none stand on it (then.mjs).
  const clear = list => (data.decks ? list.filter(t => !ctx.get("then")?.hides(t.x, t.y) && !data.decks.at(t.x, t.y, 3).some(h => h.air > 2)) : list);
  // The crowns of one square go after the trees there are, so the numbers by which a drawn block knows its trees hold.
  function plant(rows) {
    const from = table.length;
    joinCanopy(table, rows);
    const added = clear(table.splice(from));
    for (const t of added) t.i = table.push(t) - 1;
    addTo(grid, added);
    lidar += added.length;
  }
  // The squares near a point: asked for once each, and planted as they come.
  const squares = new Map(), names = [...new Set(data.manifest.tiles.map(t => t.file.match(/-?\d+_-?\d+/)[0]))];
  const reach = () => (ctx.phone() ? FAR.phone : FAR.desktop).to + STRIDE + 200;
  function ask(x, y) {
    if (typeof fetch === "undefined") return true;
    let all = true;
    for (const name of names) {
      if (toSquare(name, x, y) > reach()) continue;
      if (!squares.has(name)) {
        const s = {rows: null, done: false};
        squares.set(name, s);
        // While a file is lost the street does without its trees, and they come when it does.
        data.later(CROWNS + name + ".json", () => (s.done = true)).then(doc => {
          s.rows = canopyRows(doc);
          if (!grid) return; // index() plants it
          plant(s.rows);
          if (toSquare(name, x, y) > reach() - 200) return dropMarks();
          if (job) job.late = true; // its trees were chosen without these
          if (block) block.stale = true;
          dropMarks();
        }).catch(err => console.warn("The tree crowns of a square could not load: " + err.message)).finally(() => (s.done = true));
      }
      all &&= squares.get(name).done;
    }
    return all;
  }
  const here = () => ask(ctx.camera.position.x, -ctx.camera.position.z);
  // The carriageway the ground draws around (x, y), fitted to the kerbs (streets.mjs fitRoads), as a lookup.
  let roadAt = () => false;
  function carriageway(x, y, r) {
    const s = around;
    const fitted = s && s.fitRoads ? polygonTest(s.fitRoads(x, y, r)) : roadAt;
    // The ground lays the sidewalks over the road, so a point on a mapped walk is on the walk.
    return (px, py) => fitted(px, py) && !onWalk(px, py);
  }
  let walkAt = null, driveAt = null, pathAt = null;
  // Paths, courts, infields and pools: no LiDAR-only tree or shrub stands on them.
  const hardGround = st => (st ? [...(st.footpaths || []), ...(st.courts || []), ...(st.sand || []), ...(st.pools || [])] : []);
  function onWalk(x, y) {
    walkAt ??= polygonTest(walks);
    return walkAt(x, y);
  }

  // Planting pits: a sheet of mulch inside a granite edging, just above the sidewalk (laid 0.39 ft up).
  let mulch = null;
  function mulchSheet() {
    if (mulch || typeof document === "undefined") return mulch;
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const g = c.getContext("2d");
    g.fillStyle = "#3b2c20";
    g.fillRect(0, 0, 128, 128);
    let a = 1234567;
    const r = () => ((a = (a * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    for (let i = 0; i < 900; i++) {
      const l = 30 + r() * 70, w = 1 + r() * 3, h = 1 + r() * 1.5;
      g.fillStyle = `rgb(${l + 18 | 0},${l * 0.78 | 0},${l * 0.55 | 0})`;
      g.save();
      g.translate(r() * 128, r() * 128);
      g.rotate(r() * Math.PI);
      g.fillRect(-w / 2, -h / 2, w, h);
      g.restore();
    }
    mulch = new THREE.CanvasTexture(c);
    mulch.colorSpace = THREE.SRGBColorSpace;
    mulch.wrapS = mulch.wrapT = THREE.RepeatWrapping;
    mulch.userData = {shared: true};
    return mulch;
  }
  function pitMesh(pits) {
    if (!pits.length) return null;
    const pos = [], col = [], uv = [], ix = [], edge = [];
    const soil = [1, 1, 1], rim = [3.1, 3.0, 2.85];
    const quad = (x, y, ux, uy, l, w, h, c) => {
      const i = pos.length / 3, vx = -uy, vy = ux, z = data.terrain.surface(x, y) + h;
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        pos.push(x + ux * a * l / 2 + vx * b * w / 2, z, -(y + uy * a * l / 2 + vy * b * w / 2));
        uv.push((a * l) / 6, (b * w) / 6);
        col.push(...c);
      }
      ix.push(i, i + 1, i + 2, i, i + 2, i + 3);
    };
    for (const [x, y, ux, uy, l, w] of pits) {
      quad(x, y, ux, uy, l, w, 0.4, soil);
    }
    const soilCount = ix.length;
    // [round 4] A granite edge 4 in wide, standing 2 in proud of the walk, on all four sides.
    const e = 0.33;
    for (const [x, y, ux, uy, l, w] of pits) {
      const nx = -uy, ny = ux;
      for (const s of [-1, 1]) {
        quad(x + ux * s * (l + e) / 2, y + uy * s * (l + e) / 2, ux, uy, e, w + 2 * e, 0.56, rim);
        quad(x + nx * s * (w + e) / 2, y + ny * s * (w + e) / 2, ux, uy, l, e, 0.56, rim);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(ix);
    g.computeVertexNormals();
    // Two groups: mulch, then the granite edging drawn untextured.
    g.addGroup(0, soilCount, 0);
    g.addGroup(soilCount, ix.length - soilCount, 1);
    const flat = {side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2};
    const m = new THREE.Mesh(g, [new THREE.MeshLambertMaterial({map: mulchSheet(), ...flat}),
      new THREE.MeshLambertMaterial({color: 0x9a968e, ...flat})]);
    m.name = "Tree pits";
    m.receiveShadow = true;
    m.userData.illustration = LABELS.pits;
    return m;
  }

  function release(g) {
    if (!g) return;
    ctx.world.remove(g);
    g.traverse(o => {
      if (o.geometry) o.geometry.dispose();
      for (const m of [].concat(o.material || [])) m.dispose();
    });
  }
  function drop() {
    if (job) job.it.return();
    job = null;
    if (block) release(block.group);
    block = null;
  }

  const shadows = () => {
    const l = ctx.get("light");
    return !!(l && l.stats && l.stats().shadows);
  };

  function* build(x, y) {
    look(x, y);
    const b = budget(), cast = shadows();
    const chosen = chooseTrees(grid, x, y, b);
    // [round 4] A lidar crown whose top falls on the carriageway the Walk draws (fitted to the kerbs) is
    // not drawn: the lidar gives the crown top, not the trunk, and moving the tree would put a guessed
    // trunk on the ground. The row stays in canopy.json.gz and in the Geometry markers; stats count it.
    const road = carriageway(x, y, b.reach + 40);
    // A City tree is a record of where the trunk stands, so it stays even where the drawn carriageway
    // (an illustration) runs over it; stats count those for the ground.
    let offRoad = 0, cityOnRoad = 0;
    pathAt ??= polygonTest(hardGround(around));
    const onFoot = (px, py) => !around.onMall(px, py) && (onWalk(px, py) || pathAt(px, py));
    const keep = p => {
      const t = table[p[5]], why = dropReason(t, road, onFoot);
      if (why === "city on carriageway") cityOnRoad++;
      if (why !== "carriageway" && why !== "path") return true;
      offRoad++;
      return false;
    };
    const near = chosen.near.filter(keep), distant = chosen.distant.filter(keep);
    yield;
    // [round 4] Shrubs along the street side of houses, on the planted strip by the foundation, from the
    // footprints of the tiles loaded so far (a tile that arrives later rebuilds the block).
    const tiles = new Set(), rings = [];
    for (const w of tilesNear(x, y, b.shrubReach + 60)) {
      const t = ctx.W && ctx.W.tiles.get(w.key);
      if (!t || !t.data || !t.data.b) continue;
      tiles.add(w.key);
      for (const bl of t.data.b) for (const poly of bl[5] || []) if (poly[0]) rings.push(poly[0]);
    }
    driveAt ??= polygonTest([...(around.drives || []), ...(around.gravel || [])]);
    const front = (px, py, nx, ny) => {
      const d0 = streetDistance(streetGrid, px, py, 90);
      if (d0 === Infinity || !(streetDistance(streetGrid, px + nx * 12, py + ny * 12, 100) < d0 - 6)) return false;
      return !road(px, py) && !onWalk(px, py) && !driveAt(px, py);
    };
    const shrubs = [...chooseShrubs(lawns, x, y, b, boxes), ...foundationShrubs(rings, x, y, b, front)]
      // No shrub on a carriageway, a sidewalk, a mapped path or a driveway, nor overhanging one.
      .filter(s => clearOf([road, onWalk, pathAt, driveAt], s[1], -s[2], s[3] / 2) && !ctx.get("then")?.hides(s[1], -s[2]) && !inStadium(s[1], -s[2]) && !onLawn(s[1], -s[2]))
      .sort((p, q) => (p[1] - x) ** 2 + (p[2] + y) ** 2 - ((q[1] - x) ** 2 + (q[2] + y) ** 2)).slice(0, b.shrubs);
    const parts = {wood: [], leaves: [], shadows: []}, bush = {leaves: [], shadows: []};
    const add = (into, out) => {
      for (const k of Object.keys(into)) if (out[k]) into[k].push(out[k]);
    };
    // generateTreeSteps pauses only every 8 trees; a branched tree costs about half a millisecond, so
    // three at a time keeps a slice near 2 ms. Distant crowns are cheap.
    for (let i = 0; i < near.length; i += 3) {
      add(parts, finishNow(generateTreeSteps(THREE, near.slice(i, i + 3), 0, cast)));
      yield;
    }
    for (let i = 0; i < distant.length; i += 40) {
      add(parts, finishNow(generateTreeSteps(THREE, distant.slice(i, i + 40), 0, cast)));
      yield;
    }
    for (let i = 0; i < shrubs.length; i += 40) {
      add(bush, finishNow(generateTreeSteps(THREE, shrubs.slice(i, i + 40), 0, cast)));
      yield;
    }
    const ground = (px, py) => data.terrain.surface(px, py);
    const trees = {};
    for (const k of ["wood", "leaves", "shadows"]) {
      trees[k] = mergeBatches(parts[k]);
      yield;
    }
    const base = record => {
      const t = table[record];
      return {x: t.x, z: -t.y, y: ground(t.x, t.y), s: t.lidarOnly ? 1 : youngScale(t.dbh > 0 ? t.dbh : UNRECORDED_DBH),
        h: t.h, w: t.w, form: t.form, clear: t.clear};
    };
    // Each tree is fitted to its recorded height and crown width (lidar) or kept at its generated height
    // with a lower crown; the stem below the crown is illustration.
    const sizes = fit({wood: trees.wood, leaves: trees.leaves}, base, (px, pz) => ground(px, -pz));
    // Painted shade (no shadow map, as on a phone) lies just above the sidewalk, the highest paving.
    seat(trees.shadows, base, (px, pz) => ground(px, -pz) + 0.42);
    yield;
    const shrubBatch = {leaves: mergeBatches(bush.leaves), shadows: mergeBatches(bush.shadows)};
    // Shrubs stand on the lawn plane (ground.mjs lays lawns 0.31 ft up).
    seat(shrubBatch.leaves, base, (px, pz) => ground(px, -pz) + 0.31);
    seat(shrubBatch.shadows, base, (px, pz) => ground(px, -pz) + 0.42);
    yield;

    const g = new THREE.Group();
    g.name = "trees and greenery";
    g.userData.illustration = "trees and greenery";
    const lit = new THREE.Group();
    if (trees.wood && trees.leaves) greenery(THREE, lit, 0, {castShadows: cast}).finish({wood: trees.wood, leaves: trees.leaves, shadows: null});
    if (shrubBatch.leaves) {
      const s = new THREE.Group();
      greenery(THREE, s, 0, {castShadows: cast}).finish({wood: null, leaves: shrubBatch.leaves, shadows: null});
      for (const m of s.children) {
        m.name = "Shrubs";
        m.userData.shrubs = true;
        lit.add(m);
      }
    }
    yield;
    const drawn = new Set([...chosen.near, ...chosen.distant].map(p => p[5]));
    const far = yield* farMesh(x, y, drawn);
    for (const m of far) lit.add(m);
    canopyLight(lit);
    const light = ctx.get("light");
    if (light && light.tintTrees) light.tintTrees(lit);
    for (const m of [...lit.children]) {
      m.castShadow = cast;
      m.receiveShadow = true;
      m.userData.illustration = m.userData.shrubs ? LABELS.shrubs : m.material.userData.crownSun ? LABELS.leaves : LABELS.wood;
      m.userData.kind = "trees";
      if (m.userData.treeRanges && m.material.alphaTest) m.raycast = leafRaycast;
      if (m.isInstancedMesh) {
        // The far crowns: no shadows, no taps (they are not the record's own tree drawn in full).
        m.castShadow = m.receiveShadow = false;
        m.raycast = () => {};
        m.userData.illustration = LABELS.far;
        m.userData.kind = "far trees";
        m.userData.far = true;
      }
      g.add(m);
    }
    const shade = mergeBatches([trees.shadows, shrubBatch.shadows]);
    if (shade) {
      const s = new THREE.Group();
      greenery(THREE, s, 0, {castShadows: false}).finish({wood: null, leaves: null, shadows: shade});
      for (const m of [...s.children]) {
        m.userData.illustration = LABELS.shade;
        m.raycast = () => {};
        g.add(m);
      }
    }
    yield;
    // [integration r1] Pits at every tree drawn (branched and card crowns): the ground no longer lays its own.
    // Only City trees: a lidar crown's top is not its trunk, and most stand on private lots.
    const city = [...near, ...distant].map(p => table[p[5]]).filter(t => !t.lidarOnly);
    // [round 4] A City tree on the drawn carriageway gets a pit along the street, not bare asphalt.
    const inRoad = city.filter(t => dropReason(t, road) === "city on carriageway");
    const pitList = [...treePits(city, walks, walkGrid, streetGrid), ...roadPits(inRoad, streetGrid)];
    const pits = pitMesh(pitList);
    if (pits) g.add(pits);
    // A soft dark foot under every near tree that has no pit: a mulch ring at a City tree in a lawn or
    // verge, a contact shade at a lidar tree (illustration).
    const pitted = new Set(pitList.map(p => p[0] + "," + p[1]));
    const foot = footMesh(near.map(p => table[p[5]]).filter(t => !pitted.has(t.x + "," + t.y)));
    if (foot) g.add(foot);
    const stakes = stakeMesh(near.map(p => table[p[5]]).filter(t => !t.lidarOnly && t.dbh > 0 && t.dbh <= 4));
    if (stakes) g.add(stakes);
    yield;
    // Thin trunks are hard to tap: the wood also answers a ray passing within 1.5 ft of a near trunk.
    const wood = g.children.find(m => m.userData.kind === "trees" && !m.material.userData.crownSun && !m.userData.shrubs);
    if (wood) {
      wood.userData.trunks = near.map(p => {
        const t = table[p[5]], z = sizes.get(p[5]);
        return [t.x, -t.y, ground(t.x, t.y), z ? z.base : 8, p[5]];
      });
      wood.raycast = trunkRaycast;
    }
    for (const m of g.children) {
      if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
      yield;
    }
    const lidarDrawn = [...near, ...distant].filter(p => table[p[5]].lidar != null).length;
    return {tiles, group: g, pits: pits ? pits.geometry.index.count / 12 : 0, near: near.length, distant: distant.length, shrubs: shrubs.length, shadows: cast,
      far: far.reduce((a, m) => a + (m.material.userData.crownSun ? m.count : 0), 0), lidar: lidarDrawn, offRoad, cityOnRoad, stakes: stakes ? stakes.userData.count : 0};
  }

  let footSheet = null;
  function footMesh(trees) {
    if (!trees.length || typeof document === "undefined") return null;
    if (!footSheet) {
      const c = document.createElement("canvas");
      c.width = c.height = 64;
      const g = c.getContext("2d"), r = g.createRadialGradient(32, 32, 2, 32, 32, 32);
      r.addColorStop(0, "rgba(255,255,255,0.95)");
      r.addColorStop(0.55, "rgba(255,255,255,0.8)");
      r.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = r;
      g.fillRect(0, 0, 64, 64);
      footSheet = new THREE.CanvasTexture(c);
      footSheet.userData = {shared: true};
    }
    const pos = [], uv = [], col = [], ix = [];
    for (const t of trees) {
      const {x, y} = t, z = data.terrain.surface(x, y) + 0.34;
      const mulch = !t.lidarOnly, r = mulch ? 2.6 : Math.min(5, 2 + 0.06 * (t.w || 20));
      const c = mulch ? [0.24, 0.17, 0.11] : [0.1, 0.12, 0.08];
      const i = pos.length / 3;
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        pos.push(x + a * r, z, -(y + b * r));
        uv.push((a + 1) / 2, (b + 1) / 2);
        col.push(...c);
      }
      ix.push(i, i + 2, i + 1, i, i + 3, i + 2);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    geo.setIndex(ix);
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({map: footSheet, vertexColors: true, transparent: true, opacity: 0.75,
      depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1}));
    m.material.color = groundTint(THREE); // shared
    m.name = "Tree feet";
    m.renderOrder = 1;
    m.raycast = () => {};
    m.userData = {illustration: LABELS.foot};
    return m;
  }

  // Stakes: two thin posts and a tie beside a young City tree (planted trees are staked for their first
  // years). Illustration.
  function stakeMesh(trees) {
    if (!trees.length) return null;
    const pos = [], ix = [];
    const box = (cx, y0, cz, w, h, d) => {
      const i = pos.length / 3;
      for (const [a, b, c] of [[-1, 0, -1], [1, 0, -1], [1, 0, 1], [-1, 0, 1], [-1, 1, -1], [1, 1, -1], [1, 1, 1], [-1, 1, 1]])
        pos.push(cx + (a * w) / 2, y0 + b * h, cz + (c * d) / 2);
      for (const f of [[0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7], [4, 5, 6, 7]]) ix.push(i + f[0], i + f[1], i + f[2], i + f[0], i + f[2], i + f[3]);
    };
    for (const t of trees) {
      const y = data.terrain.surface(t.x, t.y) + 0.3, a = (seed(t) * 2.399) % Math.PI, ux = Math.cos(a), uz = Math.sin(a);
      for (const side of [-1, 1]) box(t.x + ux * side * 1.1, y, -t.y + uz * side * 1.1, 0.14, 5.6, 0.14);
      box(t.x, y + 4.2, -t.y, Math.abs(ux) * 2.2 + 0.08, 0.12, Math.abs(uz) * 2.2 + 0.08);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(ix);
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({color: 0x8a6a48}));
    m.name = "Tree stakes";
    m.castShadow = shadows();
    m.userData = {illustration: LABELS.stakes, count: trees.length};
    return m;
  }

  // The far canopy (round 4): beyond the trees drawn in full, each recorded crown (City or lidar, at its
  // position, height and width) is an instance of a distant card crown from viewer/green.js: the same leaf
  // cards, leaf material and canopy light as the near crowns, on a thin trunk, so the far trees read as
  // trees in the haze rather than as smooth domes. A record without a lidar size takes a typical street
  // tree's. Three templates (two broadleaf, one conifer) are generated once.
  let farKit = null;
  function farTemplates() {
    if (farKit) return farKit;
    farKit = [[3, ""], [11, "rounded"], [5, "cone"]].map(([seed, form]) => {
      const b = finishNow(generateTreeSteps(THREE, [[seed * 0.37, seed * 0.11, 14, true, form, -1]], 0, false));
      // The crown's span, for scaling each instance to its record.
      const p = b.leaves.pos;
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (let i = 0; i < p.length; i += 3) {
        x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]);
        y0 = Math.min(y0, p[i + 1]); y1 = Math.max(y1, p[i + 1]);
        z0 = Math.min(z0, p[i + 2]); z1 = Math.max(z1, p[i + 2]);
      }
      return {b, cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, w: Math.max(x1 - x0, z1 - z0), y0, y1, cone: form === "cone"};
    });
    return farKit;
  }
  function* farMesh(x, y, drawn) {
    const f = ctx.phone() ? FAR.phone : FAR.desktop;
    // A lidar crown on the carriageway is left undrawn here too (class widths; the fitted roads are wider).
    const list = farTrees(grid, x, y, f.to, f.max, drawn).filter(t => {
      pathAt ??= polygonTest(hardGround(around));
      const why = dropReason(t, (px, py) => roadAt(px, py) && !onWalk(px, py), (px, py) => !around.onMall(px, py) && (onWalk(px, py) || pathAt(px, py)));
      return why !== "carriageway" && why !== "path";
    });
    yield;
    if (!list.length) return [];
    const kit = farTemplates(), groups = kit.map(() => []);
    for (const t of list) groups[t.form === "cone" ? 2 : ((seed(t) * 2654435761) >>> 0) % 2].push(t);
    const out = [];
    const mat = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3(), c = new THREE.Color();
    const yAxis = new THREE.Vector3(0, 1, 0);
    for (let g = 0; g < kit.length; g++) {
      const list = groups[g], k = kit[g];
      if (!list.length) continue;
      const tmp = new THREE.Group();
      greenery(THREE, tmp, 0, {castShadows: false}).finish({wood: k.b.wood, leaves: k.b.leaves, shadows: null});
      const meshes = tmp.children.map(m => new THREE.InstancedMesh(m.geometry, m.material, list.length));
      const [wood, leaves] = meshes[0].material.userData.crownSun ? [meshes[1], meshes[0]] : meshes;
      for (let n = 0; n < list.length; n++) {
        const t = list[n], h = t.h || 38, w = t.w || 28, hash = ((seed(t) * 2654435761) >>> 0) / 4294967296;
        // The crown fills crownBase..h (lidar) and its width; the trunk runs up into it.
        const base = Math.min(13, Math.max(4.5, (k.cone ? 0.12 : 0.26) * h));
        const sy = (h - base) / (k.y1 - k.y0), sxz = w / k.w, gy = data.terrain.surface(t.x, t.y);
        q.setFromAxisAngle(yAxis, hash * 6.283);
        v.set(-k.cx * sxz, 0, -k.cz * sxz).applyQuaternion(q);
        v.x += t.x; v.z -= t.y; v.y = gy + base - k.y0 * sy;
        mat.compose(v, q, sc.set(sxz, sy, sxz));
        leaves.setMatrixAt(n, mat);
        if (wood) {
          // The stem: from the ground to the middle of the crown, a little thicker for a wider crown.
          const tw = Math.min(1.5, Math.max(0.7, sxz)), ty = (base + (h - base) * 0.45) / ((k.y0 + k.y1) / 2);
          v.set(t.x - k.cx * tw, gy, -t.y - k.cz * tw);
          mat.compose(v, q, sc.set(tw, ty, tw));
          wood.setMatrixAt(n, mat);
        }
        // Each crown its own tone, as near (green-plan fit): a little lighter or darker, warmer or cooler.
        const lum = 0.86 + 0.24 * hash, warm = 0.1 * (((seed(t) * 40503) >>> 0) % 1000 / 1000 - 0.5);
        leaves.setColorAt(n, c.setRGB(lum * (1 + warm), lum, lum * (1 - warm)));
        if (n % 600 === 599) yield;
      }
      for (const m of meshes) {
        m.name = m === leaves ? "Far tree crowns" : "Far tree trunks";
        m.computeBoundingSphere();
        out.push(m);
      }
      yield;
    }
    return out;
  }

  // Leaf cards are alpha tested: a ray through the gaps between leaves goes on to what is behind.
  const masks = new WeakMap();
  function leafRaycast(ray, hits) {
    const start = hits.length;
    THREE.Mesh.prototype.raycast.call(this, ray, hits);
    const map = this.material.map;
    if (!map || !map.image || !map.image.getContext) return;
    if (!masks.has(map)) masks.set(map, map.image.getContext("2d").getImageData(0, 0, map.image.width, map.image.height).data);
    const px = masks.get(map), {width, height} = map.image;
    for (let i = hits.length - 1; i >= start; i--) {
      const uv = hits[i].uv;
      if (!uv) continue;
      const u = Math.min(width - 1, Math.max(0, Math.floor(uv.x * width)));
      const v = Math.min(height - 1, Math.max(0, Math.floor((1 - uv.y) * height)));
      if (px[4 * (v * width + u) + 3] < 255 * this.material.alphaTest) hits.splice(i, 1);
    }
  }

  // Vertical cylinders of radius 1.5 ft from the ground to the crown base, one per near trunk; a hit is
  // reported on the wood mesh at the first face of that tree, so the inspector finds its record.
  const ray2 = new THREE.Ray(), inv = new THREE.Matrix4();
  function trunkRaycast(raycaster, hits) {
    const start = hits.length;
    THREE.Mesh.prototype.raycast.call(this, raycaster, hits);
    if (hits.length > start) return;
    inv.copy(this.matrixWorld).invert();
    ray2.copy(raycaster.ray).applyMatrix4(inv);
    const o = ray2.origin, d = ray2.direction, a = d.x * d.x + d.z * d.z;
    if (a < 1e-9) return;
    let best = null;
    for (const [tx, tz, ty, top, rec] of this.userData.trunks) {
      // Closest approach of the ray to the trunk axis, in plan.
      const t = ((tx - o.x) * d.x + (tz - o.z) * d.z) / a;
      if (t <= 0) continue;
      const px = o.x + d.x * t, pz = o.z + d.z * t, py = o.y + d.y * t;
      if ((px - tx) ** 2 + (pz - tz) ** 2 > 2.25 || py < ty || py > ty + top) continue;
      if (!best || t < best.distance) best = {distance: t, rec, point: new THREE.Vector3(px, py, pz)};
    }
    if (!best) return;
    const r = this.userData.treeRanges;
    for (let k = 0; k < r.length; k += 3) if (r[k + 2] === best.rec) {
      hits.push({distance: best.distance, point: best.point.applyMatrix4(this.matrixWorld), object: this, faceIndex: r[k]});
      return;
    }
  }

  function recordAt(faceIndex, ranges) {
    for (let k = 0; k < ranges.length; k += 3) if (faceIndex >= ranges[k] && faceIndex < ranges[k + 1]) return ranges[k + 2];
    return -1;
  }
  function record(i) {
    return treeCard(table[i]);
  }
  // [integration r1] ui.mjs asks each module to inspect the first hit (inspect(hit) -> {selected, html}),
  // so one tap shows one card, with the inspector's close button.
  function inspect(hit) {
    if (!block || hit.object.userData.kind !== "trees" || !hit.object.userData.treeRanges) return null;
    const t = record(recordAt(hit.faceIndex, hit.object.userData.treeRanges));
    if (!t) return null;
    const esc = s => String(s).replace(/[&<>"]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"})[c]);
    const laser = {2015: "November 2015", 2025: "spring 2025"}[t.year];
    // A laser survey measures the height. The width is worked out from the ground the crown covers, 60 ft at most.
    const sized = near => (t.height ? `<p>${laser
      ? `USGS laser survey flown in ${laser}: crown top ${esc(t.height)} ft above the ground, as measured then. Crown about ${esc(t.crown)} ft across, estimated from the ground it covers`
      : `Meta and World Resources Institute canopy height map v2: crown top ${esc(t.height)} ft above the ground, crown about ${esc(t.crown)} ft across, as detected`}${near}.</p>` : "");
    if (t.lidar === true) return {selected: {lidar: [Math.round(t.x), Math.round(t.y)]}, html: `<h2>${esc(t.name)}</h2>` + sized("") +
      `<p>${laser ? `The tree may have grown or been cut back since ${t.year}. Trees close together can show as one crown`
        : "Estimated from satellite images, so its height and place are approximate"}; a crown over a street is moved to the street edge. ` +
      `Illustration: the species is unknown, so the trunk, branches and leaves follow a ${esc(t.habit)} habit.</p>`};
    return {selected: {tree: t.id}, html: `<h2>${esc(t.name)}</h2>` +
      `<p>Mapped in OpenStreetMap, node ${esc(t.id)}. ` +
      "Trunk diameter not recorded; drawn at 11 in." +
      `</p>` + sized("; the crown found within 20 ft of this record") + `<p>Illustration: ${t.height ? "the branches" : "the height, branches"} and leaves are drawn, not recorded; the crown follows a ${esc(t.habit)} habit for the species.</p>`};
  }

  // What only varies the look of a tree comes from where it stands, not from when its square was loaded.
  const seed = t => (Math.round(t.x * 10) * 31 + Math.round(t.y * 10)) & 0xffff;

  let blob = null;
  // Geometry mode: the lidar crowns as neutral grey markers (a record), rebuilt on the same stride.
  function markers() {
    const x = ctx.camera.position.x, y = -ctx.camera.position.z;
    if (marks && Math.hypot(x - marks.x, y - marks.y) < STRIDE) return;
    dropMarks();
    const list = farTrees(grid, x, y, ctx.phone() ? 700 : 1000, ctx.phone() ? 800 : 2000, new Set()).filter(t => t.lidar != null);
    if (!list.length) return;
    blob ??= new THREE.IcosahedronGeometry(1, 1);
    const m = new THREE.InstancedMesh(blob, new THREE.MeshLambertMaterial({color: 0xa9aba4, transparent: true, opacity: 0.55, depthWrite: false}), list.length);
    const mat = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3();
    list.forEach((t, k) => {
      // An ellipsoid from half the height to the top, as wide as the recorded crown: the top and the
      // width are the record, the lower half of the crown is left open.
      v.set(t.x, data.terrain.surface(t.x, t.y) + t.h * 0.75, -t.y);
      mat.compose(v, q, sc.set(t.w / 2, t.h / 4, t.w / 2));
      m.setMatrixAt(k, mat);
    });
    m.name = "Lidar tree crowns";
    m.userData = {record: LABELS.marker, kind: "lidar"};
    m.raycast = () => {};
    m.computeBoundingSphere();
    marks = {x, y, mesh: m};
    ctx.world.add(m);
  }
  function dropMarks() {
    if (!marks) return;
    ctx.world.remove(marks.mesh);
    marks.mesh.material.dispose();
    marks.mesh.dispose();
    marks = null;
  }

  function frame() {
    const near = ctx.ready() && here();
    if (ctx.state.mode !== "illustrated") {
      if (ctx.ready() && grid && lidar) markers();
      return;
    }
    if (marks) dropMarks();
    if (!ctx.ready() || !grid) return;
    if (warmed < 3) {
      // viewer/green.js paints its bark, leaf and shade sheets once, on first use. Paint one a frame
      // before the first block, so no single frame carries all three.
      const w0 = performance.now();
      const one = finishNow(generateTreeSteps(THREE, [[0, 0, 11, false, "", 0]], 0, false));
      const only = ["wood", "leaves", "shadows"][warmed++];
      const g = new THREE.Group();
      greenery(THREE, g, 0, {}).finish({wood: null, leaves: null, shadows: null, [only]: one[only]});
      release(g);
      warmMs = Math.max(warmMs, Math.round(performance.now() - w0));
      return;
    }
    const x = ctx.camera.position.x, y = -ctx.camera.position.z;
    if (!block && !near) return; // the first block waits for its trees, so it is built once
    if (!job && (!block || block.stale || Math.hypot(x - block.x, y - block.y) > STRIDE)) job = {x, y, it: build(x, y), t0: performance.now(), work: 0};
    if (!job || compiling) return;
    const t = performance.now(), until = t + (ctx.phone() ? 3 : 4);
    // [integration r1] Trees share the frame's building slice with the ground and the relief (pace.mjs).
    const pace = ctx.get("pace");
    while (performance.now() < until) {
      const r = pace ? pace.run(job.it) : job.it.next();
      if (!r.done) {
        if (pace) break;
        continue;
      }
      job.work += performance.now() - t;
      const done = job, value = r.value;
      const swap = () => {
        compiling = false;
        if (job !== done) return release(value.group);
        const old = block;
        block = {x: done.x, y: done.y, group: value.group, tiles: value.tiles, stale: done.late};
        ctx.world.add(value.group);
        if (old) release(old.group);
        finish(done, value);
      };
      // The first block compiles the bark, leaf and pit shaders off the frame where the browser can.
      if (!block && ctx.renderer.compileAsync) {
        compiling = true;
        ctx.renderer.compileAsync(value.group, ctx.camera, ctx.scene).then(swap, swap);
      } else swap();
      return;
    }
    job.work += performance.now() - t;
  }

  function finish(done, value) {
    stats = {x: done.x, y: done.y, warmMs, pits: value.pits, near: value.near, distant: value.distant, shrubs: value.shrubs,
      shadows: value.shadows, wallMs: Math.round(performance.now() - done.t0), workMs: Math.round(done.work),
      triangles: value.group.children.reduce((a, m) => a + (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3 * (m.count || 1), 0),
      far: value.far, lidar: value.lidar, stakes: value.stakes, offRoad: value.offRoad, cityOnRoad: value.cityOnRoad};
    job = null;
    ctx.emit("green", stats);
  }

  // [round 4] A building tile near the block that arrives after it was built brings its foundation shrubs.
  ctx.on("tile", key => {
    if (!block || block.stale || !block.tiles || block.tiles.has(key)) return;
    if (tilesNear(block.x, block.y, budget().shrubReach + 60).some(w => w.key === key)) block.stale = true;
  });
  // The rest of the city's trees: the ones here are chosen again from all, and the old ones stand until then.
  ctx.on("whole", () => {
    job = null;
    index();
    if (block) block.stale = true;
  });
  ctx.on("layers", () => {
    drop();
    dropMarks();
    index();
  });

  return {
    frame,
    mode() {
      drop();
      dropMarks();
    },
    streets() {
      drop();
      index();
    },
    /** True once the trees around the walker are drawn (always true in geometry mode or with no records). */
    settled: () => here() && (ctx.state.mode !== "illustrated" || !table.length || (!!block && !block.stale && !job && !compiling)),
    stats: () => ({...stats, building: !!job, records: table.length, lidarRecords: lidar, squares: squares.size, markers: marks ? marks.mesh.count : 0}),
    /** Leaves nearer to the camera than this are left out (drone.mjs, jetpack.mjs). */
    clear: feet => (clearing.value = feet),
    /** Where trunks stand in a box [x0, y0, x1, y1] (feet), or null until the crowns there are loaded. */
    trunks: ([x0, y0, x1, y1]) => ask((x0 + x1) / 2, (y0 + y1) / 2) && grid ? table.filter(t => t.x > x0 && t.x < x1 && t.y > y0 && t.y < y1) : null,
    record,
    inspect,
  };
}
