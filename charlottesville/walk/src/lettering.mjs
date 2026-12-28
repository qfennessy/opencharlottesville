// Lettering on shop sign boards: a business name recorded in OpenStreetMap (data/medford/walk/fronts/
// signs.json.gz, matched to its nearest shop-row segment by fronts.mjs matchSigns). The name is a
// record, as is a house number from the assessor site address over a front door; typeface, size and
// colours are illustration. Each is drawn into one canvas atlas row and shown on a quad just proud of
// its board. Needs a DOM canvas; returns null without one.
//
// labels: [{X, Y, H, nx, ny, w, h, text, fg, face}] with X, Y, H the board face centre (plan feet,
// height), (nx, ny) the outward wall normal, w x h the board in feet.

const ROW = 64, WIDTH = 1024;
const FACES = ["600 40px Georgia, 'Times New Roman', serif", "700 40px 'Helvetica Neue', Arial, sans-serif",
  "italic 600 40px Georgia, serif", "800 38px 'Arial Narrow', Arial, sans-serif"];

export const LETTERING_NOTE = "sign lettering: business names recorded in OpenStreetMap (Map data (c) " +
  "OpenStreetMap contributors, ODbL), each on the shop front nearest its point, and house numbers from the " +
  "assessor site address; typeface and colours are illustration";

export function letteringMesh(THREE, labels) {
  if (!labels.length || typeof document === "undefined") return null;
  const rows = Math.min(labels.length, 64);
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = ROW * rows;
  const g = canvas.getContext("2d");
  if (!g) return null;
  g.textAlign = "center";
  g.textBaseline = "middle";
  const pos = [], uv = [], idx = [];
  for (let i = 0; i < rows; i++) {
    const L = labels[i];
    const text = L.text.length > 34 ? L.text.slice(0, 33) + "…" : L.text;
    // The row is as wide as the board's aspect allows; the font shrinks to fit the text in it.
    const rowW = Math.min(WIDTH, Math.round(ROW * L.w / L.h));
    g.font = FACES[L.face % FACES.length];
    const tw = g.measureText(text).width;
    const scale = Math.min(1, (rowW * 0.9) / Math.max(1, tw));
    g.save();
    g.translate(rowW / 2, ROW * i + ROW / 2);
    g.scale(scale, Math.min(1, scale * 1.35));
    g.fillStyle = L.fg;
    g.fillText(text, 0, 2);
    g.restore();
    // The quad spans the text's used width only, so a short name does not stretch.
    const used = Math.min(rowW, tw * scale + 16), u0 = (rowW - used) / 2 / WIDTH, u1 = (rowW + used) / 2 / WIDTH;
    const hw = (L.w * used / rowW) / 2, hh = L.h / 2;
    const ex = -L.ny, ey = L.nx;
    const v0 = 1 - (i + 1) * ROW / canvas.height, v1 = 1 - i * ROW / canvas.height;
    const base = pos.length / 3;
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
    polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3});
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = "sign lettering";
  mesh.userData = {illustration: LETTERING_NOTE, names: labels.slice(0, rows).map(l => l.text)};
  mesh.raycast = () => {};
  mesh.onDispose = () => {
    map.dispose();
    mat.dispose();
  };
  return mesh;
}
