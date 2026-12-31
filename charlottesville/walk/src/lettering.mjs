// Lettering on shop sign boards: a business name recorded in OpenStreetMap (data/medford/walk/fronts/
// signs.json.gz, matched to its nearest shop-row segment by fronts.mjs matchSigns). The name is a
// record, as is a house number from the assessor site address over a front door; typeface, size and
// colours are illustration. Each is drawn into one canvas atlas row and shown on a quad just proud of
// its board. Needs a DOM canvas; returns null without one.
//
// labels: [{X, Y, H, nx, ny, w, h, text, fg, face}] with X, Y, H the board face centre (plan feet,
// height), (nx, ny) the outward wall normal, w x h the board in feet; `wrap` sets the name over a few lines.
import {signGlow} from "./night.mjs";

const ROW = 64, WIDTH = 1024, MOST = 64; // the atlas: up to 64 rows, short names side by side
const FACES = ["600 50px Georgia, 'Times New Roman', serif", "700 48px 'Helvetica Neue', Arial, sans-serif",
  "italic 600 50px Georgia, serif", "800 50px 'Arial Narrow', Arial, sans-serif"];

export const LETTERING_NOTE = "sign lettering: business names recorded in OpenStreetMap (Map data (c) " +
  "OpenStreetMap contributors, ODbL), each on the shop front nearest its point, and house numbers from the " +
  "assessor site address; typeface and colours are illustration";

/** A name over up to three lines of about the same length, for a sign on a bracket. */
export function wrapped(text) {
  const words = text.split(/\s+/);
  let best = [text], width = text.length;
  for (let i = 1; i < words.length; i++) {
    const two = [words.slice(0, i), words.slice(i)];
    for (const cut of [two, ...words.slice(i + 1).map((_, j) => [two[0], words.slice(i, i + j + 1), words.slice(i + j + 1)])]) {
      const lines = cut.map(l => l.join(" ")), w = Math.max(...lines.map(l => l.length)) + (lines.length - 1) * 1.5;
      if (w < width) best = lines, width = w;
    }
  }
  return best;
}

export function letteringMesh(THREE, labels) {
  if (!labels.length || typeof document === "undefined") return null;
  // A place in the atlas for each different label: a sign on a bracket has the same one on both faces.
  const cells = new Map(), shelves = [];
  let rows = 0;
  const drawn = [];
  for (const L of labels) {
    const tall = L.wrap ? 2 : 1, h = ROW * tall, w = Math.min(WIDTH, Math.ceil(h * L.w / L.h));
    const key = [L.text, L.fg, L.face, w, h].join("|");
    let c = cells.get(key);
    if (!c) {
      let shelf = shelves.find(s => s.h === h && s.x + w <= WIDTH);
      if (!shelf) {
        if (rows + tall > MOST) continue;
        shelves.push((shelf = {x: 0, y: rows * ROW, h}));
        rows += tall;
      }
      cells.set(key, (c = {L, x: shelf.x, y: shelf.y, w, h}));
      shelf.x += w;
    }
    drawn.push([L, c]);
  }
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = ROW * rows;
  const g = canvas.getContext("2d");
  if (!g) return null;
  g.textAlign = "center";
  g.textBaseline = "middle";
  for (const c of cells.values()) {
    const {L, x, y, w, h} = c, lines = L.wrap ? wrapped(L.text) : [L.text.length > 34 ? L.text.slice(0, 33) + "…" : L.text];
    g.font = FACES[L.face % FACES.length];
    const tw = Math.max(1, ...lines.map(t => g.measureText(t).width)), scale = Math.min(L.wrap ? h / 58 / lines.length : 1, (w * 0.9) / tw);
    g.fillStyle = L.fg;
    lines.forEach((t, k) => {
      g.save();
      g.translate(x + w / 2, y + h / 2 + (k - (lines.length - 1) / 2) * 54 * scale);
      g.scale(scale, L.wrap ? scale : Math.min(1, scale * 1.35));
      g.fillText(t, 0, 2);
      g.restore();
    });
    // The quad spans the text's used width only, so a short name does not stretch.
    c.used = Math.min(w, tw * scale + 12);
  }
  const pos = [], uv = [], idx = [];
  for (const [L, c] of drawn) {
    const u0 = (c.x + (c.w - c.used) / 2) / WIDTH, u1 = (c.x + (c.w + c.used) / 2) / WIDTH;
    const v0 = 1 - (c.y + c.h) / canvas.height, v1 = 1 - c.y / canvas.height;
    const hw = (L.w * c.used / c.w) / 2, hh = L.h / 2, ex = -L.ny, ey = L.nx, base = pos.length / 3;
    for (const [s, t] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      pos.push(L.X + ex * hw * s, L.H + hh * t, -(L.Y + ey * hw * s));
      uv.push(s < 0 ? u0 : u1, t < 0 ? v0 : v1);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const mat = new THREE.MeshLambertMaterial({map, transparent: true, alphaTest: 0.35, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, emissiveMap: map});
  mat.emissive = signGlow(THREE); // shared: signs are lit after dark (night.mjs)
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = "sign lettering";
  mesh.userData = {illustration: LETTERING_NOTE, names: [...new Set(drawn.map(([l]) => l.text))]};
  mesh.raycast = () => {};
  mesh.onDispose = () => {
    map.dispose();
    mat.dispose();
  };
  return mesh;
}
