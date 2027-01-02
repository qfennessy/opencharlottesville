// The city as old fire insurance maps drew it: a year on the switch, or ?then=1907. SCENES lists the places and the years.
//
// Outlines, materials, uses, floors and some heights are the map's (data/walk/then-*.json, build/then.py). Where the
// map prints no height, one is worked out from the floors, and the card says so. The buildings go through the same
// drawing as today's (buildings.mjs): this module gives their rows, heights and facts, and takes away what stands there
// today. It draws only the ground, the streets and the porches itself. In Records only, a building has the colour that
// the map gives its material. Illustrated adds walls, roofs, windows, doors, signs, and the colours of the ground.
// The view leaves out street life, because no record says who or what was in the street.
//
// Interface: createThen(ctx) -> {ready(), on(): the year or 0, set(year), wire(), mode(), frame(), hides(x, y), hidesRow(row),
//   lift(x, y), trim(features, key), rows(key), heights(map), info(row), sign(row), wall(row), card(rec), boxes(), keep(line)}
import {cells, inRings, readdress, tileKey, tileOf} from "./geo.mjs";
import {cardLine} from "./real.mjs";
import {orientedBox, outlines} from "./fronts.mjs";

export const FIRST_ROW = 1_000_000; // rows of old buildings are numbered from here, far past any row of today's
const ROWS = 100_000; // the most rows of one scene
export const COURTS = {1907: "Map of 1907: courthouse", 1920: "Map of 1920: courthouse"}; // courthouse.mjs draws it without the offices added later
// Each scene is a place in one year, with its file, and its corners (west, south, east, north in feet) to know when to load it.
const SCENES = [
  {year: 1907, file: "then-1907", place: "Downtown", box: [1812, -2910, 4200, -1060]},
  {year: 1907, file: "then-1907-corner", place: "The Corner", box: [-5508, -1587, -2270, 913]},
  {year: 1920, file: "then-1920", place: "Downtown", box: [1835, -2900, 4173, -1026]},
  {year: 1920, file: "then-1920-hill", place: "Vinegar Hill", box: [885, -1879, 1323, -1286]},
];
export const YEARS = [...new Set(SCENES.map(s => s.year))];
const LIFT = 0.62; // ft that the old ground is drawn over today’s: more than a kerb
const NEAR = 900; // ft from the area at which the switch is offered
const GONE = /^city:(sidewalks|walkways|roads|driveways|parking|bridges|parks-rec|trails|asphalt-paint)$|^osm:(sidewalks|paths|crossings|signals|parks|parking|water|pools|sand)$|^bus$|^stops$/;
const MAPPED = {wood: "#ead58c", brick: "#dc9a94", special: "#86b39a", stone: "#8fb0cc", fireproof: "#c9a97c", iron: "#b4b7bb"}; // the map's own colours
const BUILT = {wood: "Wood frame (yellow on the map)", brick: "Brick (pink on the map)", stone: "Stone or cement block, or a front of it (blue on the map)", fireproof: "Fireproof (brown on the map)", iron: "Covered with iron (grey on the map)",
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
  let on = 0, group = null, built = 0, busy = false, next = null, shown = "", far = null, active = [], loading = new Map();
  const byRow = new Map(); // row -> the building, with its scene
  const wanted = Number(new URLSearchParams(location.search).get("then")), named = data.manifest.places.find(p => "#" + p.key === location.hash);
  // A link with a year, or a link to a place that is gone (Vinegar Hill), which opens in the year of its map.
  const asked = YEARS.includes(wanted) ? wanted : named?.then || 0;
  const away = s => { const {x, z} = ctx.camera.position; return Math.hypot(Math.max(s.box[0] - x, 0, x - s.box[2]), Math.max(s.box[1] + z, 0, -z - s.box[3])); }; // ft from the scene
  const near = () => SCENES.filter(s => away(s) < NEAR);
  /** The scene that the walker is in or nearest to, of the year shown, else of any year offered here. */
  const here = () => [...(on ? active : near())].sort((a, b) => away(a) - away(b) || a.year - b.year)[0];
  // A file loads when somebody asks for its year, not with the walk.
  const load = year => {
    if (!loading.has(year)) loading.set(year, Promise.all(SCENES.filter(s => s.year === year && !s.doc).map(s => fetch(`data/walk/${s.file}.json`).then(r => (r.ok ? r.json() : Promise.reject(new Error("HTTP " + r.status)))).then(d => read(s, d))))
      .then(() => true, err => { loading.delete(year); console.warn(`The city in ${year} could not load: ${err.message}`); return false; }));
    return loading.get(year);
  };
  const turn = year => { on = year; active = SCENES.filter(s => s.year === on && s.doc); far = null; };

  function read(s, d) {
    const first = FIRST_ROW + SCENES.indexOf(s) * ROWS, when = `${d.month} ${d.year}`;
    Object.assign(s, {doc: d, when, hidden: new Set(d.hide_rows), tiles: new Map()});
    const all = pairs(d.area[0]), xs = all.map(p => p[0]), ys = all.map(p => p[1]);
    s.box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    for (const b of d.buildings) b.scene = s;
    const put = (row, struct, ring, b) => {
      const mid = pairs(ring).reduce((a, p, _, l) => [a[0] + p[0] / l.length, a[1] + p[1] / l.length], [0, 0]), key = tileKey(...tileOf(...mid));
      byRow.set(row, b);
      if (!s.tiles.has(key)) s.tiles.set(key, []);
      s.tiles.get(key).push([row, struct, 0, "", "MAP " + d.year, [[ring]]]);
    };
    d.buildings.forEach((b, i) => b.kind !== "porch" && put(first + i, "Map of " + when, b.ring, b));
    if (d.courthouse) put(first + d.buildings.length, COURTS[d.year], d.courthouse.ring, {scene: s, kind: "courthouse", use: "County Courthouse", floors: 2, material: "brick", read: "eye", feet: 30, sheet: d.courthouse.sheet});
    // A street of today stays where the map has a street, and off the buildings.
    const sides = r => pairs(r).map((p, i, l) => [...p, ...l[(i + 1) % l.length]].map(v => v * 10));
    s.rim = d.area.flatMap(sides);
    s.edges = [...d.streets.lots, ...d.buildings.filter(b => b.kind !== "porch").map(b => b.ring)].flatMap(sides).concat(s.rim);
  }

  // ---------- what of today is left out ----------

  /** The scene shown at a point in tenths of a foot, or nothing. */
  const at = (x10, y10) => active.find(({box, doc}) => x10 > box[0] * 10 && x10 < box[2] * 10 && y10 > box[1] * 10 && y10 < box[3] * 10 && inRings(x10, y10, doc.area));
  const hides = (x, y) => !!at(x * 10, y * 10);
  const walkable = (x, y) => { const s = at(x, y); return !s || inRings(x, y, s.doc.streets.lots) && !solid(s, x, y); };
  function solid(s, x, y) {
    for (const b of s.tiles.get(tileKey(...tileOf(x / 10, y / 10))) || []) if (inRings(x, y, b[5][0])) return true;
    return false;
  }
  const edges = (lines, kind) => active.filter(s => lines.some(g => touches(g, s))).flatMap(s => s[kind]);

  /** A layer's features without what stands or runs there today, while an old year is on. The features are not changed. */
  function trim(features, key) {
    if (!active.length) return features;
    if (key === "osm:streets") return features.flatMap(f => {
      const lines = f.kind === "line" ? (typeof f.g[0] === "number" ? [f.g] : f.g) : null;
      const cuts = lines ? edges(lines, "edges") : [];
      if (!cuts.length) return [f];
      if (/^(service|footway|track)$/.test(f.tags.highway) || f.tags.service) return [];
      const parts = lines.flatMap(g => cutLine(g, cuts, walkable)).filter(g => long(g) > 300);
      return parts.length === lines.length && parts.every((g, i) => Math.abs(long(g) - long(lines[i])) < 20) ? [f] : parts.map((g, i) => ({...f, id: i ? f.id + "/" + i : f.id, g: [g], cut: true}));
    });
    if (!GONE.test(key)) return features;
    return features.filter(f => {
      const r = typeof f.g[0] === "number" ? f.g : Array.isArray(f.g[0][0]) ? f.g[0][0] : f.g[0];
      let n = 0;
      for (let k = 0; k < r.length; k += 2) n += !!at(r[k], r[k + 1]);
      return n * 2 <= r.length / 2;
    });
  }
  const touches = (g, s) => { for (let k = 0; k < g.length; k += 2) if (at(g[k], g[k + 1]) === s || k && at((g[k] + g[k - 2]) / 2, (g[k + 1] + g[k - 1]) / 2) === s) return true; return false; };
  const long = g => { let s = 0; for (let k = 2; k < g.length; k += 2) s += Math.hypot(g[k] - g[k - 2], g[k + 1] - g[k - 1]); return s; };

  // ---------- the buildings, as rows, heights and facts ----------

  const top = b => b.feet + (b.kind === "church" && b.printed ? 13 : 0); // the map prints a church's height to its eaves
  function heights(map) {
    if (!active.length) return map;
    const all = new Map(map || []);
    for (const [row, b] of byRow) if (b.scene.year === on) all.set(row, {ft: top(b), source: b.printed ? "Map of " + b.scene.when : "worked out from the floors on the map of " + b.scene.when, was: 0, wasSource: ""});
    return all;
  }
  const FRONT = {courthouse: "civic", church: "civic"}, WALLS = {brick: "Brick", stone: "Stone", fireproof: "Brick", wood: "Wood", special: "Wood", iron: "Wood"};
  /** The facts that steer the drawing (fronts.mjs), in the form of today's. */
  function info(row) {
    const b = byRow.get(row);
    return b && {then: true, loc: "", use: "", address: "", walls: WALLS[b.material], roof: "", name: b.kind === "church" ? b.name || b.use : "", style: "", stories: Math.max(1, b.as_tall_as || b.floors), year: b.scene.year, units: 1,
      front: FRONT[b.kind] || b.kind, useDesc: "", main: true, share: 100, astray: false, house: b.house};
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
    // With `grid` (the terrain) a shape is cut along the edges of the ground's own triangles, so it lies on the ground
    // everywhere. Cut any other way, its pieces bridge the hollows and the ground shows through at the humps.
    const flat = (colour, rings, z, grid = null) => {
      const [outer, ...holes] = rings.map(r => r.map(p => new THREE.Vector2(...p))), pts = [outer, ...holes].flat();
      for (const t of THREE.ShapeUtils.triangulateShape(outer, holes)) {
        const whole = t.map(i => [pts[i].x, pts[i].y]);
        for (const piece of grid ? cells(whole, grid) : [whole])
          for (let k = 2; k < piece.length; k++) tri(colour, ...[piece[0], piece[k - 1], piece[k]].map(p => [...p, z(...p)]));
      }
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

  function ground({doc, year, when}) {
    const art = ctx.style().name === "illustrated", surface = data.terrain.surface, out = [];
    const lay = (name, sets, colour, lift, what) => {
      const m = builder();
      for (const rings of sets) m.flat(colour, rings.map(pairs), (x, y) => surface(x, y) + lift, data.terrain);
      const mesh = m.mesh(name, {kind: "then", record: {then: name}, describe: () => groundCard(what, {doc, year}), source: "Sanborn map of " + when});
      if (art) {
        mesh.userData.illustration = `ground, streets and sidewalks of ${year}: their colours and edges`;
        grain(mesh.material);
      }
      // Drawn over today's painted ground, which would show through it from far off.
      mesh.material.polygonOffset = true;
      mesh.material.polygonOffsetFactor = -2 - 2 * out.length;
      mesh.material.polygonOffsetUnits = -4;
      out.push(mesh);
    };
    lay("Ground of " + year, [doc.area], art ? "#a3ad7c" : "#d7d4ca", LIFT, "a lot");
    lay("Sidewalks of " + year, doc.streets.walk, art ? "#b98d76" : "#cfc8b6", LIFT + 0.06, "the side of a street");
    lay("Streets of " + year, doc.streets.way, art ? "#b7a083" : "#bdb6a4", LIFT + 0.03, "a street");
    return out;
  }

  function porches({doc, year, when}) {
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
      const mesh = m.mesh("Porch of " + year, {kind: "then", record: {then: "porch " + b.id}, describe: () => buildingCard(b), source: "Sanborn map of " + when});
      mesh.castShadow = true;
      if (art) mesh.userData.illustration = "posts, floors and colours of the porches of " + year;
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
    built = on;
    if (!active.length) return;
    group = new THREE.Group();
    group.name = "The city in " + on;
    for (const s of active) group.add(...ground(s), ...porches(s));
    ctx.world.add(group);
    $("#thenKey").hidden = ctx.style().name === "illustrated";
  }

  // ---------- cards ----------

  const sheet = (b, {doc} = b.scene) => `<p><a href="${esc(doc.sheets[b.sheet])}" target="_blank" rel="noopener">Sheet ${b.sheet} of the map at the Library of Congress</a></p>`;
  const READ = {eye: "read on the map by an AI model, building by building", machine: "read by a program, which was right for about 9 in 10 in a check", guess: "guessed: no number was found on the map"};
  const count = n => (n % 1 ? Math.floor(n) + "½" : String(n));
  function buildingCard(b) {
    const row = (k, v) => v ? `<dt>${k}</dt><dd>${v}</dd>` : "", art = ctx.style().name === "illustrated", porch = b.kind === "porch";
    const title = b.name || b.use || (b.kind === "house" ? "Dwelling" : porch ? "Porch" : "Building with no use on the map");
    const height = b.printed ? `${b.feet} ft<small>As the map prints it${b.kind === "church" ? ", to the eaves. The roof above is drawn" : ""}.</small>`
      : `About ${b.feet} ft <b>estimated</b><small>${porch ? "The map gives none for a porch." : ["house", "outbuilding"].includes(b.kind) || b.material === "wood" ? "10 ft for each floor on the map, and a little for the roof." : "From the floors: the middle height that this map prints for other buildings with as many."}</small>`;
    const floors = `${count(b.floors)}${b.basement ? ", and a basement" : ""}<small>${b.as_tall_as ? `One floor, as tall as ${count(b.as_tall_as)}. ` : ""}${READ[b.read][0].toUpperCase() + READ[b.read].slice(1)}.</small>`;
    return `<h2 id="infoTitle">${esc(title)}</h2><p class="sub">As the map of ${b.scene.when} draws it</p><dl class="facts">${row("Use", b.name && b.use)}${row("Number", b.number && esc(b.number) + "<small>As the map prints it.</small>")}${row("Floors", floors)}${row("Height", height)}${row("Built of", BUILT[b.material])}` +
      (b.sign && art ? row("Sign", "The map’s word for the business. What the sign said is not known.") : "") + `</dl>` + (b.doubt ? `<p class="small" style="margin-bottom:10px"><b>Not certain:</b> ${esc(b.doubt)}</p>` : "") +
      `<p class="real">${cardLine({recorded: [...(b.name ? ["name"] : []), "outline", ...(b.read === "guess" ? [] : ["floors"]), ...(b.material === "special" ? [] : ["material"]), ...(b.printed ? ["height"] : [])],
        estimated: [...(b.printed ? [] : ["height"]), ...(b.read === "guess" ? ["floors"] : [])], drawn: art ? (porch ? ["posts", "colours"] : ["roof", "windows", "doors", "colours"]) : []})}</p>` + sheet(b);
  }
  const groundCard = (what, scene) => `<h2 id="infoTitle">${scene.doc.place} in ${scene.year}</h2><p class="sub">You tapped ${what}</p><p>The map shows where the streets and lots were. What the ground looked like is drawn, and it lies on today’s ground, which may have changed.</p>` + sheet({sheet: [3, 21, 10].find(n => scene.doc.sheets[n])}, scene);
  const many = (n, one) => `${n.toLocaleString("en-US")} ${one}`;
  // What each scene shows, what still stands there, and what is left out.
  const LEFT = "Both were cleared in the 20th century, and people who know their history should have a say in how they are shown.";
  const HILL = `<p>Two neighbourhoods beside it are left out for now: Vinegar Hill, and the streets around Garrett Street south of the railway. ${LEFT}</p>`;
  const PART = `<p>Of Vinegar Hill, to the west, one block is drawn. The rest of it is left out for now, and so are the streets around Garrett Street south of the railway. ${LEFT}</p>`;
  const STORY = {
    "then-1907": ["around Main Street, Court Square and the railway station", "three sheets", `<p>The Haven (then the Christian Church), the jail and the courthouse still stand. They are drawn from later surveys of them.</p>` + HILL],
    "then-1907-corner": ["at the Corner and the University", "two sheets", `<p>The Rotunda, the Lawn, the Ranges and the halls at the south end stood in 1907 too. They are drawn from later surveys of them, just as in today’s walk, and so are the gardens and trees between them.</p>
      <p>Left out for now: West Main Street east of 12½ Street, and the houses south of Lynchburg Road, which is now Jefferson Park Avenue.</p>`],
    "then-1920": ["around Main Street, Court Square and the railway station", "four sheets", d => `<p>Cars had come since 1907. This map marks ${many(d.buildings.filter(b => /garage/i.test(b.use)).length, "parts of buildings as garages")}, and the same streets on the map of 1907 have none.</p>
      <p>The National Bank on Main Street, with seven floors, was still being built, and the map has it from its plans. The public library on Jefferson Street was only planned, so it is left out. The Haven (then the Christian Church), the jail and the courthouse are drawn from later surveys of them.</p>` + PART],
    "then-1920-hill": ["on one block of Vinegar Hill, between 4th Street, Williams Street, 3rd Street and Commerce Street", "one sheet", `<p>Vinegar Hill was a center of Black life in Charlottesville. Voters narrowly approved clearing it in 1960, and demolition began in 1964.
      <small>Sources: <a href="https://weblink.charlottesville.org/Public/0/edoc/793320/2019_Vinegar%20Hill%20Poster%201_HRC.pdf" target="_blank" rel="noopener">the City’s Historic Resources Committee, 2019</a>, and <a href="https://encyclopediavirginia.org/entries/urban-renewal-in-charlottesville/" target="_blank" rel="noopener">Encyclopedia Virginia</a>.</small></p>
      <p>A map made for insurers says nothing about the people who lived here. It marks some buildings by race, in the words of its day, and they are not repeated here. The block changed between 1920 and the 1960s. The rest of Vinegar Hill is not drawn.</p>
      <p>This is a first version. Did you or your family know this place? <a href="mailto:qfennessy@gmail.com?subject=Vinegar%20Hill%20in%20Open%20Charlottesville">Tell us what is wrong or missing</a>.</p>`],
  };
  function about(s) {
    const {doc, when} = s, [where, sheets, rest] = STORY[s.file], hill = s.file === "then-1920-hill", printed = doc.buildings.filter(b => b.printed).length;
    const story = typeof rest === "function" ? rest(doc) : rest; // of Vinegar Hill the story comes first, and then how it was made
    return `<h2 id="infoTitle">${doc.place} in ${when}</h2>${hill ? story : ""}
    <p>These are the buildings that a fire insurance map shows ${where}: ${many(doc.buildings.filter(b => b.kind !== "porch").length + (doc.courthouse ? 1 : 0), "parts of buildings")} on ${sheets}. Insurers used such maps to judge the risk of fire, so the map says what each was built of, how many floors it had and often what it was used for.</p>
    <p><b>From the map:</b> outlines, materials, uses, ${hill ? "" : "most "}floors and ${printed === 1 ? "one height" : printed + " heights"}. <b>Estimated:</b> the other heights, from the floors. <b>Drawn:</b> windows, doors, roofs, colours, porch posts, signs and the ground. The map shows no trees and no people, so there are none. Most walls are within ${hill ? 15 : 13} ft of where they stood.</p>
    ${hill ? "" : story}
    <p class="small">Map: Sanborn Map Company, Library of Congress, public domain. ${hill ? "Outlines traced by eye, by an AI model." : `Outlines traced with <a href="https://github.com/crschmidt/sanborn-maps" target="_blank" rel="noopener">sanborn-maps</a> by Christopher Schmidt.`}</p>` + sheet({sheet: Object.keys(doc.sheets)[0]}, s);
  }
  /** The card of an old building, or null for one of today's. */
  const card = rec => (rec.row < FIRST_ROW ? null : byRow.get(rec.row).kind === "courthouse" ? courtCard(rec.measured, byRow.get(rec.row)) : buildingCard(byRow.get(rec.row)));
  const courtCard = (m, b) => `<h2 id="infoTitle">County Courthouse</h2><p class="sub">In ${b.scene.when}</p><dl class="facts"><dt>Height</dt><dd>${m.height} ft<small>To the tip of the weathervane, measured in 2024.</small></dd></dl><p>${esc(m.about)}</p><p class="small">${esc(m.text)}</p>` + sheet(b);

  // ---------- the switch ----------

  const buttons = () => document.querySelectorAll("#then [data-year]");
  /** The years offered where the walker is, and the year shown even when its scene is far away. */
  const offered = () => { const place = here()?.place; return new Set([0, on, ...near().filter(s => s.place === place).map(s => s.year)]); };
  function show() {
    const years = offered(), s = here(), place = s?.place || "Downtown";
    for (const b of buttons()) {
      const year = Number(b.dataset.year);
      b.hidden = !years.has(year);
      const now = year === on && (year || !ctx.get("time").on());
      b.setAttribute("aria-pressed", String(!!now));
      b.classList.toggle("on", !!now);
    }
    $("#thenPlace").textContent = "Old map of " + place;
    $("#then").setAttribute("aria-label", `${place} today or in an earlier year`);
    $("#thenNote").hidden = !on;
    if (on && s) $("#thenWhen").textContent = `Buildings from the fire insurance map of ${s.when}. ` + (away(s) < NEAR ? "Everything farther out is today’s." : `It is drawn only for ${SCENES.filter(t => t.year === on).map(t => t.place.replace(/^D/, "d").replace(/^T/, "t")).join(" and ")}.`);
    document.body.classList.toggle("then", !!on);
  }
  async function set(value) {
    if (busy) return void (next = value);
    if (value === on || !ctx.ready()) return;
    busy = true;
    const ui = ctx.get("ui");
    ui.notice(value ? `Drawing the city as in ${value}…` : "Drawing the city as it is today…", 5000);
    if (value && !await load(value)) {
      busy = false;
      next = null;
      return ui.notice(`The city in ${value} could not load. Try again later.`);
    }
    if (value) ctx.get("time").stop();
    turn(ctx.state.then = value);
    readdress(value ? {then: value, year: "", ages: ""} : {then: ""}, ctx.state); // or a reload brings the other year back
    ui.hideInfo();
    show();
    data.tiles.clear(); // each tile is read again, with or without what stands there today
    try {
      await ctx.setCity(ctx.state.city);
      build();
    } finally {
      busy = false;
      ctx.emit("say", on ? `You see the city as in ${on}.` : "You see the city of today.");
      if (/^Drawing the city/.test($("#notice").textContent)) $("#notice").hidden = true;
      // What was asked for while this loaded: another year, or the years of today's buildings.
      const then = on && ctx.get("time").on() ? 0 : next ?? on;
      next = null;
      set(then);
    }
  }

  /** The walker chose a named place (movement.mjs): it opens today, or in the year of its own map. */
  function arrive(place) {
    if (!place || (place.then || 0) === on) return;
    set(place.then || 0);
  }

  /** The year that the page's address asks for, after Back or Forward (app.mjs). A place that is gone opens in its own. */
  function follow(search, place) {
    const q = new URLSearchParams(search), year = Number(q.get("then")), want = YEARS.includes(year) ? year : !q.get("year") && place?.then || 0;
    if (busy || want !== on) set(want);
  }

  function wire() {
    for (const b of buttons()) b.addEventListener("click", () => {
      if (b.dataset.year === "0") ctx.get("time").stop();
      set(Number(b.dataset.year));
    });
    $("#thenAbout").addEventListener("click", async () => { const s = here(); if (s && await load(s.year)) ctx.get("ui").show(about(s), {then: "about"}); });
    // The years are about the buildings that stand today, so the two are never on together.
    ctx.on("year", () => {
      show();
      if (on && ctx.get("time").on()) set(0);
    });
  }

  function frame() {
    const now = [...offered(), here()?.file, here() && away(here()) < NEAR].join();
    if (now !== shown) {
      shown = now;
      $("#then").hidden = offered().size < 2;
      show();
    }
    if (ctx.ready() && !busy && on !== built) build();
  }

  return {
    wire, frame, set, arrive, follow, hides, trim, heights, info, card,
    mode: () => on && ctx.ready() && build(),
    /** Before the layers load: whether a link asks for an old year. A link with a year opens the years panel instead. */
    async ready() {
      if (!asked || ctx.state.then !== undefined || ctx.state.year) return;
      turn(ctx.state.then = await load(asked) ? asked : 0);
      show();
    },
    on: () => on,
    busy: () => busy,
    /** The parts of a flat line, in tenths of a foot, outside the area. */
    keep: line => { const rim = active.length ? edges([line], "rim") : []; return rim.length ? cutLine(line, rim, (x, y) => !at(x, y)) : [line]; },
    hidesRow: row => active.some(s => s.hidden.has(row)),
    lift: (x, y) => (hides(x, y) ? LIFT : 0),
    rows: key => active.flatMap(s => s.tiles.get(key) || []),
    sign: row => byRow.get(row)?.sign || "",
    wall: row => (byRow.has(row) ? MAPPED[byRow.get(row).material] : null),
    /** Boxes for the far view (distance.mjs): [row, tile, tile, middle, half sizes, turn]. */
    boxes: () => !on ? [] : (far ||= active.flatMap(s => [...s.tiles.values()].flat()).flatMap(b => outlines(b).map(o => {
      const f = orientedBox(o.pts, o.area), [i, j] = tileOf(f.cx, f.cy);
      return [b[0], i, j, f.cx, f.cy, f.L, f.W, Math.atan2(f.ay, f.ax) * 180 / Math.PI];
    }))),
  };
}
