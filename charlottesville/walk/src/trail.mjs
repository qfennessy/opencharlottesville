// The loop of the Rivanna Trail: the paths OpenStreetMap maps under its name, in order (data/walk/trail.json,
// build/trail.py). Where the paths are and where they stop are records. How wide the trail is drawn, and its colour,
// are illustration. Between two stretches is a gap: nothing is drawn there, and nothing walks across it.
//
// The trail has its own street graph, one path for each stretch with nothing joined to it, so Walk stays on the
// trail to the end of the stretch. The card carries the walker on to the next one (movement.mjs nextStretch).
//
// Interface:
//   trailIndex(doc) -> {stretches: [{name, feet, gap, near, ways, line}], paths, nav, covers}   no browser needed (tools/floors.mjs)
//   ownDeck(hits, stretch) -> height of the stretch's own footbridge among decks.at()'s hits, or undefined
//   createTrail(ctx) -> {tile(t), frame(dt, now)}
import {createNavigator} from "../../../viewer/navigation.mjs";
import {TILE_FT} from "./geo.mjs";

const WIDE = {illustrated: 4.5, geometry: 1.4}; // ft
const UP = 0.3;    // ft over the ground, clear of the footpath drawn under it
const STEP = 5;    // ft between the points the drawn trail follows the ground at
const COLOR = {illustrated: 0x9c8260, geometry: 0x2f7d4f};
export const ACCESS = "The trail crosses private land by permission of its owners. Access can change.";
export const MAP_SITE = "https://www.rivannatrails.org";

export function trailIndex(doc) {
  const stretches = doc.stretches.map(s => ({name: s.name, feet: s.feet, gap: s.gap, near: s.near, ways: s.ways, line: s.p}));
  const paths = stretches.map((s, i) => [s.name, s.line, 0, "trail " + i + " a", "trail " + i + " b"]);
  return {stretches, paths, nav: createNavigator(paths), covers: new Set(doc.covers)};
}

// A boardwalk bends more sharply than decks.mjs takes for going its way, and the walker would drop into the creek at
// the bend. On the trail, a bridge that is part of the stretch holds them whichever way it turns.
export const ownDeck = (hits, stretch) => hits.find(h => h.d.ways.some(w => stretch.ways.includes(w)))?.z;

const ft = v => Math.round(v).toLocaleString("en-US") + " ft";
const link = `<a href="${MAP_SITE}" target="_blank" rel="noopener">the Rivanna Trails Foundation's map</a>`;

export function createTrail(ctx) {
  const {THREE, data} = ctx;
  const materials = Object.fromEntries(Object.entries(COLOR).map(([mode, color]) => {
    const m = new (mode === "geometry" ? THREE.MeshBasicMaterial : THREE.MeshLambertMaterial)({color, side: THREE.DoubleSide});
    m.userData.shared = true;
    return [mode, m];
  }));

  const card = () => `<h2>Rivanna Trail</h2><p>A loop of paths round Charlottesville. This line is where OpenStreetMap maps it, which can be wrong or out of date.</p>` +
    `<p>${ACCESS} Check ${link} before you go.</p>` +
    (ctx.state.mode === "geometry" ? "" : `<p class="small illus">The width and colour of the trail are illustration.</p>`);

  /** The parts of the trail whose middle lies in this tile. */
  function tile(t) {
    if (!data.trail) return null;
    const x0 = t.i * TILE_FT, y0 = t.j * TILE_FT, half = WIDE[ctx.state.mode] / 2, pos = [], ix = [];
    const decks = ctx.get("decks"); // only the bridges drawn in this mode: Geometry leaves out those no survey measured
    for (const stretch of data.trail.stretches) {
      const {line} = stretch;
      for (let k = 2; k < line.length; k += 2) {
        const ax = line[k - 2] / 10, ay = line[k - 1] / 10, bx = line[k] / 10, by = line[k + 1] / 10;
        const mx = (ax + bx) / 2, my = (ay + by) / 2;
        if (mx < x0 || mx >= x0 + TILE_FT || my < y0 || my >= y0 + TILE_FT) continue;
        const l = Math.hypot(bx - ax, by - ay);
        if (!l) continue;
        const ux = (bx - ax) / l, uy = (by - ay) / l, steps = Math.ceil(l / STEP);
        for (let s = 0; s < steps; s++) {
          // A bridge draws its own top (decks.mjs).
          const cx = ax + ux * l * (s + 0.5) / steps, cy = ay + uy * l * (s + 0.5) / steps;
          if (decks && (decks.level(cx, cy, ux, uy) !== null || ownDeck(decks.at(cx, cy), stretch) !== undefined)) continue;
          const j = pos.length / 3;
          // Each end reaches half the width on, so a bend leaves no notch. The ends of a stretch do not.
          const from = l * s / steps - (s || k > 2 ? half / 2 : 0), to = l * (s + 1) / steps + (s < steps - 1 || k < line.length - 2 ? half / 2 : 0);
          for (const [d, side] of [[from, 1], [from, -1], [to, -1], [to, 1]]) {
            const x = ax + ux * d - uy * half * side, y = ay + uy * d + ux * half * side;
            pos.push(x, data.terrain.surface(x, y) + UP, -y);
          }
          ix.push(j, j + 1, j + 2, j, j + 2, j + 3);
        }
      }
    }
    if (!ix.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(ix);
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, materials[ctx.state.mode]);
    mesh.name = "Rivanna Trail";
    mesh.receiveShadow = true;
    if (ctx.state.mode !== "geometry") mesh.userData.illustration = "width and colour of the trail";
    Object.assign(mesh.userData, {kind: "trail", source: "OSM", record: {trail: true}, describe: card});
    return mesh;
  }

  // ---------- the card that says where the stretch ends, and goes on to the next one ----------

  const box = document.querySelector("#trail"), says = box.querySelector("#trailSays"), title = box.querySelector("b"), next = box.querySelector("#trailNext");
  box.querySelector("#trailAccess").innerHTML = `${ACCESS} Check ${link}.`;
  next.addEventListener("click", () => ctx.get("movement").nextStretch());
  let shown = 0;
  function frame(dt, now) {
    if (now - shown < 250) return;
    shown = now;
    const at = ctx.get("movement").trail();
    box.hidden = !at;
    document.body.classList.toggle("onTrail", !!at);
    if (!at) return;
    title.textContent = `Rivanna Trail · stretch ${at.stretch + 1} of ${at.of}`;
    says.textContent = `${at.left < 20 ? "This mapped stretch ends here." : `This mapped stretch ends in ${ft(at.left)}.`} Then ${ft(at.gap)} with no mapped trail, near ${at.near}.`;
    next.textContent = `Next stretch, ${ft(at.away)} away →`;
    next.title = "Jump to the next mapped stretch. The distance is in a straight line. The walk does not show a way across.";
  }

  return {tile, frame};
}
