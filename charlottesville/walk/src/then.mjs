// Downtown in October 1907, as the fire insurance map of that month drew it: "1907" on the switch, or ?then=1907.
//
// Outlines, materials, uses, floors and some heights are the map's (data/walk/then-1907.json, build/then_1907.py). Where the
// map prints no height, one is worked out from the floors, and the card says so. The buildings go through the same
// drawing as today's (buildings.mjs): this module gives their rows, heights and facts, and takes away what stands there
// today. It draws only the ground, the streets and the porches itself. In Records only, a building has the colour that
// the map gives its material. Illustrated adds walls, roofs, windows, doors, signs, and the colours of the ground.
// The view leaves out street life, because no record says who or what was in the street.
//
// Interface: createThen(ctx) -> {ready(), on(), set(on), wire(), mode(), frame(), hides(x, y), hidesRow(row), lift(x, y),
//   trim(features, key), rows(key), heights(map), info(row), sign(row), wall(row), card(rec), boxes(), area()}
import {inRings, tileKey, tileOf} from "./geo.mjs";
import {cardLine} from "./real.mjs";
import {orientedBox, outlines} from "./fronts.mjs";

export const FIRST_ROW = 1_000_000; // rows of 1907 are numbered from here, far past any row of today's
export const COURT_1907 = "Map of 1907: courthouse"; // courthouse.mjs draws it without the offices added later
const LIFT = 0.62; // ft that the ground of 1907 is drawn over today’s: more than a kerb
const NEAR = 900; // ft from the area at which the switch is offered
const GONE = /^city:(sidewalks|walkways|roads|driveways|parking|bridges|parks-rec|trails|asphalt-paint)$|^osm:(sidewalks|paths|crossings|signals|parks|parking|water|pools|sand)$|^bus$|^stops$/;
const MAPPED = {wood: "#ead58c", brick: "#dc9a94", special: "#86b39a", stone: "#8fb0cc", fireproof: "#c9a97c"}; // the map's own colours
const BUILT = {wood: "Wood frame (yellow on the map)", brick: "Brick (pink on the map)", stone: "Stone, or a front of it (blue on the map)", fireproof: "Fireproof (tan on the map)",
  special: "Not said. The map’s green marks a special fire risk, such as a workshop"};
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"}[c]));
const pairs = flat => Array.from({length: flat.length / 2}, (_, k) => [flat[2 * k] / 10, flat[2 * k + 1] / 10]);

/** The parts of a flat line, in tenths of a foot, where `keep` holds: cut at the edges of the rings, its own corners kept. */
export function cutLine(line, edges, keep) {
  const runs = [];
  let run = [];
  for (let k = 0; k + 3 < line.length; k += 2) {
    const [ax, ay, bx, by] = line.slice(k, k + 4), at = [0, 1];
    for (const [cx, cy, dx, dy] of edges) {
      const det = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx);
      if (!det) continue;
      const t = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / det, u = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / det;
      if (t > 0 && t < 1 && u >= 0 && u <= 1) at.push(t);
    }
    at.sort((p, q) => p - q);
    for (let i = 0; i + 1 < at.length; i++) {
      const point = t => [Math.round(ax + (bx - ax) * t), Math.round(ay + (by - ay) * t)], m = (at[i] + at[i + 1]) / 2;
      if (!keep(ax + (bx - ax) * m, ay + (by - ay) * m)) {
        if (run.length) runs.push(run);
        run = [];
        continue;
      }
      if (!run.length) run.push(...point(at[i]));
      run.push(...point(at[i + 1]));
    }
  }
  if (run.length) runs.push(run);
  return runs;
}

export function createThen(ctx) {
  const {THREE, data} = ctx;
  let doc = null, on = false, group = null, busy = false, shown = null, hidden = new Set(), edges = [], rim = [], box = null, tiles = new Map(), byRow = new Map(), far = null;
  const asked = new URLSearchParams(location.search).get("then") === "1907";
  const near = () => !!box && ctx.camera.position.x > box[0] - NEAR && ctx.camera.position.x < box[2] + NEAR && -ctx.camera.position.z > box[1] - NEAR && -ctx.camera.position.z < box[3] + NEAR;
  // The file loads when somebody comes near or asks for 1907, not with the walk.
  let loading = null;
  const load = () => (loading ||= fetch("data/walk/then-1907.json").then(r => (r.ok ? r.json() : Promise.reject(new Error("HTTP " + r.status)))).then(read)
    .catch(err => { loading = null; console.warn("Downtown in 1907 could not load: " + err.message); }));
  const AT = [1812, -2910, 4200, -1060]; // the corners of the area, to know when to load it
  box = AT;

  function read(d) {
    doc = d;
    hidden = new Set(d.hide_rows);
    const all = pairs(d.area), xs = all.map(p => p[0]), ys = all.map(p => p[1]);
    box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    const put = (row, struct, ring, b) => {
      const mid = pairs(ring).reduce((a, p, _, l) => [a[0] + p[0] / l.length, a[1] + p[1] / l.length], [0, 0]), key = tileKey(...tileOf(...mid));
      byRow.set(row, b);
      if (!tiles.has(key)) tiles.set(key, []);
      tiles.get(key).push([row, struct, 0, "", "MAP 1907", [[ring]]]);
    };
    d.buildings.forEach((b, i) => b.kind !== "porch" && put(FIRST_ROW + i, "Map of October 1907", b.ring, b));
    put(FIRST_ROW + d.buildings.length, COURT_1907, d.courthouse.ring, {kind: "courthouse", use: "County Courthouse", floors: 2, material: "brick", read: "eye", feet: 30, sheet: 3});
    // A street of today stays where the map has a street, and off the buildings.
    edges = [...d.streets.lots, ...d.buildings.filter(b => b.kind !== "porch").map(b => b.ring)].flatMap(r => pairs(r).map((p, i, l) => [...p, ...l[(i + 1) % l.length]].map(v => v * 10)));
    rim = all.map((p, i) => [...p, ...all[(i + 1) % all.length]].map(v => v * 10));
    edges.push(...rim);
  }

  // ---------- what of today is left out ----------

  const within = (x10, y10) => !!doc && inRings(x10, y10, [doc.area]);
  const hides = (x, y) => on && x > box[0] && x < box[2] && y > box[1] && y < box[3] && within(x * 10, y * 10);
  const walkable = (x, y) => !within(x, y) || inRings(x, y, doc.streets.lots) && !solid(x, y);
  function solid(x, y) {
    for (const b of tiles.get(tileKey(...tileOf(x / 10, y / 10))) || []) if (inRings(x, y, b[5][0])) return true;
    return false;
  }

  /** A layer's features without what stands or runs in the area today, while 1907 is on. The features are not changed. */
  function trim(features, key) {
    if (!on || !doc) return features;
    if (key === "osm:streets") return features.flatMap(f => {
      const lines = f.kind === "line" ? (typeof f.g[0] === "number" ? [f.g] : f.g) : null;
      if (!lines || !lines.some(touches)) return [f];
      if (/^(service|footway|track)$/.test(f.tags.highway) || f.tags.service) return [];
      const parts = lines.flatMap(g => cutLine(g, edges, walkable)).filter(g => long(g) > 300);
      return parts.length === lines.length && parts.every((g, i) => Math.abs(long(g) - long(lines[i])) < 20) ? [f] : parts.map((g, i) => ({...f, id: i ? f.id + "/" + i : f.id, g: [g], cut: true}));
    });
    if (!GONE.test(key)) return features;
    return features.filter(f => {
      const r = typeof f.g[0] === "number" ? f.g : Array.isArray(f.g[0][0]) ? f.g[0][0] : f.g[0];
      let n = 0;
      for (let k = 0; k < r.length; k += 2) n += within(r[k], r[k + 1]);
      return n * 2 <= r.length / 2;
    });
  }
  const touches = g => { for (let k = 0; k < g.length; k += 2) if (within(g[k], g[k + 1]) || k && within((g[k] + g[k - 2]) / 2, (g[k + 1] + g[k - 1]) / 2)) return true; return false; };
  const long = g => { let s = 0; for (let k = 2; k < g.length; k += 2) s += Math.hypot(g[k] - g[k - 2], g[k + 1] - g[k - 1]); return s; };

  // ---------- the buildings, as rows, heights and facts ----------

  const top = b => b.feet + (b.kind === "church" && b.printed ? 13 : 0); // the map prints a church's height to its eaves
  function heights(map) {
    if (!on || !doc) return map;
    const all = new Map(map || []);
    for (const [row, b] of byRow) all.set(row, {ft: top(b), source: b.printed ? "Map of October 1907" : "worked out from the floors on the map of October 1907", was: 0, wasSource: ""});
    return all;
  }
  const FRONT = {courthouse: "civic", church: "civic"}, WALLS = {brick: "Brick", stone: "Stone", fireproof: "Brick", wood: "Wood", special: "Wood"};
  /** The facts that steer the drawing (fronts.mjs), in the form of today's. */
  function info(row) {
    const b = byRow.get(row);
    return b && {then: true, loc: "", use: "", address: "", walls: WALLS[b.material], roof: "", name: b.kind === "church" ? b.use : "", style: "", stories: Math.max(1, b.as_tall_as || b.floors), year: 1907, units: 1,
      front: FRONT[b.kind] || b.kind, useDesc: "", main: true, share: 100, astray: false};
  }

  // ---------- drawing the ground and the porches ----------

  const tint = new THREE.Color();
  function builder() {
    const pos = [], col = [];
    const tri = (colour, ...points) => {
      tint.set(colour);
      for (const [x, y, z] of points) {
        pos.push(x, z, -y);
        col.push(tint.r, tint.g, tint.b);
      }
    };
    const box3 = (colour, x0, y0, x1, y1, z0, z1) => wall(colour, [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], () => z0, z1);
    const wall = (colour, ring, foot, z) => ring.forEach((a, i) => {
      const c = ring[(i + 1) % ring.length];
      tri(colour, [...a, foot(...a)], [...c, foot(...c)], [...c, z]);
      tri(colour, [...a, foot(...a)], [...c, z], [...a, z]);
    });
    const flat = (colour, rings, z, split = 0) => {
      const [outer, ...holes] = rings.map(r => r.map(p => new THREE.Vector2(...p))), pts = [outer, ...holes].flat();
      const cut = (a, b, c) => {
        const d = [a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)], most = Math.max(...d);
        if (!split || most < split) return tri(colour, ...[a, b, c].map(p => [p.x, p.y, z(p.x, p.y)]));
        const k = d.indexOf(most), [p, q, r] = [[a, b, c], [b, c, a], [c, a, b]][k], h = p.clone().add(q).multiplyScalar(0.5);
        cut(p, h, r);
        cut(h, q, r);
      };
      for (const t of THREE.ShapeUtils.triangulateShape(outer, holes)) cut(...t.map(i => pts[i]));
    };
    const mesh = (name, userData) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({vertexColors: true, side: THREE.DoubleSide}));
      m.name = name;
      m.userData = userData;
      m.receiveShadow = true;
      return m;
    };
    return {tri, wall, box3, flat, mesh};
  }

  // A broken tone for bare ground, so that a wide street is not one flat colour. Illustration.
  function grain(material) {
    material.onBeforeCompile = shader => {
      shader.vertexShader = "varying vec2 thAt;\n" + shader.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nthAt=position.xz;");
      shader.fragmentShader = `varying vec2 thAt;
        float thHash(vec2 p){p=fract(p*vec2(.1031,.1030));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x);}
        float thNoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(thHash(i),thHash(i+vec2(1.,0.)),f.x),mix(thHash(i+vec2(0.,1.)),thHash(i+1.),f.x),f.y);}
        ` + shader.fragmentShader.replace("#include <color_fragment>", `#include <color_fragment>
        float thPx=length(fwidth(thAt)),thFine=1.-smoothstep(.1,.9,thPx);
        diffuseColor.rgb*=.86+.16*thNoise(thAt*.045)+.12*thNoise(thAt*.31)*(1.-smoothstep(1.,5.,thPx))+.16*(thNoise(thAt*3.1)-.3)*thFine;`);
    };
    material.customProgramCacheKey = () => "then-ground";
    return material;
  }

  function ground() {
    const art = ctx.style().name === "illustrated", surface = data.terrain.surface, out = [];
    const lay = (name, sets, colour, lift, what) => {
      const m = builder();
      for (const rings of sets) m.flat(colour, rings.map(pairs), (x, y) => surface(x, y) + lift, 15);
      const mesh = m.mesh(name, {kind: "then", record: {then: name}, describe: () => groundCard(what), source: "Sanborn map of October 1907"});
      if (art) {
        mesh.userData.illustration = "ground, streets and sidewalks of 1907: their colours and edges";
        grain(mesh.material);
      }
      // Drawn over today's painted ground, which would show through it from far off.
      mesh.material.polygonOffset = true;
      mesh.material.polygonOffsetFactor = -2 - 2 * out.length;
      mesh.material.polygonOffsetUnits = -4;
      out.push(mesh);
    };
    lay("Ground of 1907", [[doc.area]], art ? "#a3ad7c" : "#d7d4ca", LIFT, "a lot");
    lay("Sidewalks of 1907", doc.streets.walk, art ? "#b98d76" : "#cfc8b6", LIFT + 0.06, "the side of a street");
    lay("Streets of 1907", doc.streets.way, art ? "#b7a083" : "#bdb6a4", LIFT + 0.03, "a street");
    return out;
  }

  function porches() {
    const art = ctx.style().name === "illustrated", surface = data.terrain.surface, out = [], WOOD = "#e9e3d5", FLOOR = "#9a8b76";
    for (const b of doc.buildings.filter(p => p.kind === "porch")) {
      const m = builder(), ring = pairs(b.ring), z = ring.map(p => surface(...p)), low = Math.max(...z) + LIFT, platform = /platform/i.test(b.use || "");
      const deck = low + (platform ? 0.6 : 1.4), roof = low + b.feet + (platform ? 3 : 0);
      if (art) {
        m.wall(FLOOR, ring, (x, y) => surface(x, y) - 0.3, deck);
        m.flat(FLOOR, [ring], () => deck);
        ring.forEach((a, i) => { // posts along each side, about every 9 ft, or 16 under the long roof of the platform
          const c = ring[(i + 1) % ring.length], L = Math.hypot(c[0] - a[0], c[1] - a[1]), n = Math.max(1, Math.round(L / (platform ? 16 : 9)));
          if (L > 3) for (let k = 0; k < n; k++) { const x = a[0] + (c[0] - a[0]) * k / n, y = a[1] + (c[1] - a[1]) * k / n; m.box3(WOOD, x - 0.22, y - 0.22, x + 0.22, y + 0.22, deck, roof); }
        });
      }
      m.wall(art ? WOOD : MAPPED.wood, ring, () => roof - 0.9, roof);
      m.flat(art ? "#6f7478" : MAPPED.wood, [ring], () => roof);
      const mesh = m.mesh("Porch of 1907", {kind: "then", record: {then: "porch " + b.id}, describe: () => buildingCard(b), source: "Sanborn map of October 1907"});
      mesh.castShadow = true;
      if (art) mesh.userData.illustration = "posts, floors and colours of the porches of 1907";
      out.push(mesh);
    }
    return out;
  }

  function build() {
    if (group) {
      ctx.world.remove(group);
      group.traverse(o => o.geometry && (o.geometry.dispose(), o.material.dispose()));
      group = null;
    }
    if (!on || !doc) return;
    group = new THREE.Group();
    group.name = "Downtown in 1907";
    group.add(...ground(), ...porches());
    ctx.world.add(group);
    $("#thenKey").hidden = ctx.style().name === "illustrated";
  }

  // ---------- cards ----------

  const sheet = b => `<p><a href="${esc(doc.sheets[b.sheet])}" target="_blank" rel="noopener">Sheet ${b.sheet} of the map at the Library of Congress</a></p>`;
  const READ = {eye: "read on the map by an AI model, building by building", machine: "read by a program, which was right for about 9 in 10 in a check", guess: "guessed: no number was found on the map"};
  const count = n => (n % 1 ? Math.floor(n) + "½" : String(n));
  function buildingCard(b) {
    const row = (k, v) => v ? `<dt>${k}</dt><dd>${v}</dd>` : "", art = ctx.style().name === "illustrated", porch = b.kind === "porch";
    const title = b.name || b.use || (b.kind === "house" ? "Dwelling" : porch ? "Porch" : "Building with no use on the map");
    const height = b.printed ? `${b.feet} ft<small>As the map prints it${b.kind === "church" ? ", to the eaves. The roof above is drawn" : ""}.</small>`
      : `About ${b.feet} ft <b>estimated</b><small>${porch ? "The map gives none for a porch." : ["house", "outbuilding"].includes(b.kind) || b.material === "wood" ? "10 ft for each floor on the map, and a little for the roof." : "From the floors: the middle height that this map prints for other buildings with as many."}</small>`;
    const floors = `${count(b.floors)}${b.basement ? ", and a basement" : ""}<small>${b.as_tall_as ? `One floor, as tall as ${count(b.as_tall_as)}. ` : ""}${READ[b.read][0].toUpperCase() + READ[b.read].slice(1)}.</small>`;
    return `<h2 id="infoTitle">${esc(title)}</h2><p class="sub">As the map of October 1907 draws it</p><dl class="facts">${row("Use", b.name && b.use)}${row("Floors", floors)}${row("Height", height)}${row("Built of", BUILT[b.material])}` +
      (b.sign && art ? row("Sign", "The map’s word for the business. What the sign said is not known.") : "") + `</dl>` +
      `<p class="real">${cardLine({recorded: [...(b.name ? ["name"] : []), "outline", ...(b.read === "guess" ? [] : ["floors"]), ...(b.material === "special" ? [] : ["material"]), ...(b.printed ? ["height"] : [])],
        estimated: [...(b.printed ? [] : ["height"]), ...(b.read === "guess" ? ["floors"] : [])], drawn: art ? (porch ? ["posts", "colours"] : ["roof", "windows", "doors", "colours"]) : []})}</p>` + sheet(b);
  }
  const groundCard = what => `<h2 id="infoTitle">Downtown in 1907</h2><p class="sub">You tapped ${what}</p><p>The map shows where the streets and lots were. What the ground looked like is drawn, and it lies on today’s ground, which may have changed.</p>` + sheet({sheet: 2});
  const about = () => `<h2 id="infoTitle">Downtown in October 1907</h2>
    <p>These are the buildings that a fire insurance map shows around Main Street, Court Square and the railway station: ${(doc.buildings.filter(b => b.kind !== "porch").length + 1).toLocaleString("en-US")} parts of buildings on three sheets. Insurers used such maps to judge the risk of fire, so the map says what each was built of, how many floors it had and often what it was used for.</p>
    <p><b>From the map:</b> outlines, materials, uses, most floors and ${doc.buildings.filter(b => b.printed).length} heights. <b>Estimated:</b> the other heights, from the floors. <b>Drawn:</b> windows, doors, roofs, colours, porch posts, signs and the ground. The map shows no trees and no people, so there are none. Most walls are within 13 ft of where they stood.</p>
    <p>The Haven (then the Christian Church), the jail and the courthouse still stand. They are drawn from later surveys of them.</p>
    <p>Two neighbourhoods beside it are left out for now: Vinegar Hill, and the streets around Garrett Street south of the railway. Both were cleared in the 20th century, and we want to ask people who know their history first.</p>
    <p class="small">Map: Sanborn Map Company, Library of Congress, public domain. Outlines traced with <a href="https://github.com/crschmidt/sanborn-maps" target="_blank" rel="noopener">sanborn-maps</a> by Christopher Schmidt.</p>` + sheet({sheet: 2});
  /** The card of a building of 1907, or null for one of today's. */
  const card = rec => (rec.row < FIRST_ROW ? null : byRow.get(rec.row).kind === "courthouse" ? courtCard(rec.measured) : buildingCard(byRow.get(rec.row)));
  const courtCard = m => `<h2 id="infoTitle">County Courthouse</h2><p class="sub">In October 1907</p><dl class="facts"><dt>Height</dt><dd>${m.height} ft<small>To the tip of the weathervane, measured in 2024.</small></dd></dl><p>${esc(m.about)}</p><p class="small">${esc(m.text)}</p>` + sheet({sheet: 3});

  // ---------- the switch ----------

  function show() {
    for (const [id, yes] of [["#thenNow", !on], ["#thenOld", on]]) {
      $(id).setAttribute("aria-pressed", String(yes));
      $(id).classList.toggle("on", yes);
    }
    $("#thenNote").hidden = !on;
    document.body.classList.toggle("then", on);
  }
  async function set(value) {
    if (busy || value === on || !ctx.ready()) return;
    busy = true;
    ctx.get("ui").notice(value ? "Drawing downtown as in 1907…" : "Drawing downtown as it is today…", 5000);
    await load();
    if (!doc) {
      busy = false;
      return ctx.get("ui").notice("Downtown in 1907 could not load. Try again later.");
    }
    if (value && ctx.get("time").on()) $("#yearsClose").click();
    on = ctx.state.then = value;
    ctx.get("ui").hideInfo();
    show();
    data.tiles.clear(); // each tile is read again, with or without what stands there today
    far = null;
    try {
      await ctx.setCity(ctx.state.city);
      build();
    } finally {
      busy = false;
    }
  }

  function wire() {
    $("#thenNow").addEventListener("click", () => set(false));
    $("#thenOld").addEventListener("click", () => set(true));
    $("#thenAbout").addEventListener("click", async () => { await load(); if (doc) ctx.get("ui").show(about(), {then: "about"}); });
    // The years panel is about the buildings that stand today, so the two are never on together.
    $("#yearsButton").addEventListener("click", () => set(false));
  }

  function frame() {
    const there = on || near();
    if (there !== shown) $("#then").hidden = !(shown = there);
    if (doc && ctx.ready() && !busy && on !== !!group) build();
  }

  return {
    wire, frame, set, hides, trim, heights, info, card,
    mode: () => doc && ctx.ready() && build(),
    /** Before the layers load: whether a link asks for 1907. A link with a year opens the years panel instead. */
    async ready() {
      if (!asked || ctx.state.then !== undefined || ctx.state.year) return;
      await load();
      ctx.state.then = on = !!doc;
      show();
    },
    on: () => on,
    area: () => (on ? doc.area : null),
    /** The parts of a flat line, in tenths of a foot, outside the area. */
    keep: line => (on && doc && touches(line) ? cutLine(line, rim, (x, y) => !within(x, y)) : [line]),
    hidesRow: row => on && hidden.has(row),
    lift: (x, y) => (hides(x, y) ? LIFT : 0),
    rows: key => (on && tiles.get(key)) || [],
    sign: row => byRow.get(row)?.sign || "",
    wall: row => (byRow.has(row) ? MAPPED[byRow.get(row).material] : null),
    /** Boxes for the far view (distance.mjs): [row, tile, tile, middle, half sizes, turn]. */
    boxes: () => !on ? [] : (far ||= [...tiles.values()].flat().flatMap(b => outlines(b).map(o => {
      const f = orientedBox(o.pts, o.area), [i, j] = tileOf(f.cx, f.cy);
      return [b[0], i, j, f.cx, f.cy, f.L, f.W, Math.atan2(f.ay, f.ax) * 180 / Math.PI];
    }))),
  };
}
