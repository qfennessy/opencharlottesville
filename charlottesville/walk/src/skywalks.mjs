// Bridges between buildings, over a street or a walkway (data/walk/skywalks.json, build/skywalks.py).
//
// The City's outline of a building takes such a bridge as part of it. `opened` gives each building the outline of what
// reaches the ground, so its walls stop at the street and people and cars pass, and `skywalkGroup` draws the bridge from its
// underside up. Where the bridges are, their roofs and most undersides are records, so both modes draw them. Illustration,
// left out of Records: the band of windows and the colours.
//
// Interface: skywalksTable(doc) -> {solid, levels, bridges}, Maps by building row; opened(rows, table) -> tile rows, those
// that were cut with `full`, the outline on record; skywalkGroup(THREE, bridges, record, mats, look)
import {paints, shapes} from "./scanned.mjs";
import {materials} from "./lawn.mjs";

export function skywalksTable(doc) {
  const bridges = new Map();
  for (const [row, way, over, under, roof, measured, outline] of doc.bridges) {
    if (!bridges.has(row)) bridges.set(row, []);
    bridges.get(row).push({way, over, under, roof, measured: !!measured, outline});
  }
  return {solid: new Map(doc.solid), levels: new Map(doc.levels), bridges};
}

export function opened(rows, table) {
  if (!table) return rows;
  return rows.map(b => (table.solid.has(b[0]) ? Object.assign([...b.slice(0, 5), table.solid.get(b[0]), ...b.slice(6)], {full: b[5]}) : b));
}

const WINDOWS = 8, SILL = 3, HEAD = 1.6; // feet: the least height with windows, and the plain wall under and over them

/** `mats` are the wall materials (walls.mjs) in Illustrated and null in Records. `look` is how the building is painted. */
export function skywalkGroup(THREE, bridges, record, mats, look = null) {
  const S = shapes(THREE, {world: (x, y, z) => [x, z, -y]}), M = materials(THREE, mats, paints, 0x8d949c);
  const colour = hex => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
  const wall = mats ? {...M.trim, tint: colour(look && look.finish !== "brick" && look.wall || 0xcfc9bc)} : M.brick;
  for (const {outline, under, roof} of bridges) for (const rings of outline) {
    const flat = rings.map(r => Array.from({length: r.length / 2 - 1}, (_, k) => [r[2 * k] / 10, r[2 * k + 1] / 10])); // the last corner is the first
    const storeys = mats && roof - under >= WINDOWS ? Math.max(1, Math.round((roof - under) / 12)) : 0, tall = (roof - under) / (storeys || 1);
    flat.forEach(pts => pts.forEach((p, k) => {
      const q = pts[(k + 1) % pts.length], band = (m, lo, hi) => S.face(m, [[...p, lo], [...q, lo], [...q, hi], [...p, hi]]);
      if (!storeys) return band(mats ? M.stone : wall, under, roof);
      for (let s = 0; s < storeys; s++) {
        const z = under + s * tall;
        band(wall, z, z + SILL);
        band(M.glass, z + SILL, z + tall - HEAD);
        band(wall, z + tall - HEAD, z + tall);
        // Posts between the panes, about every 7 ft, a little in front of the glass.
        const len = Math.hypot(q[0] - p[0], q[1] - p[1]), n = Math.max(1, Math.round(len / 7)), at = d => [p[0] + (q[0] - p[0]) * d / len, p[1] + (q[1] - p[1]) * d / len];
        const [ox, oy] = [(q[1] - p[1]) / len * 0.08, -(q[0] - p[0]) / len * 0.08];
        for (let i = 0; i <= n; i++) {
          const mid = i * len / n, a = at(Math.max(0, mid - 0.25)), b = at(Math.min(len, mid + 0.25));
          for (const side of [1, -1]) S.face(wall, [[a, z + SILL], [b, z + SILL], [b, z + tall - HEAD], [a, z + tall - HEAD]].map(([c, up]) => [c[0] + side * ox, c[1] + side * oy, up]));
        }
      }
    }));
    const V = pts => pts.map(p => new THREE.Vector2(...p)), all = flat.flat();
    for (const t of THREE.ShapeUtils.triangulateShape(V(flat[0]), flat.slice(1).map(V))) {
      const [a, b, c] = t.map(i => all[i]), mid = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (under + roof) / 2];
      S.face(mats && storeys ? M.roof : wall, [a, b, c].map(p => [...p, roof]), mid);
      S.face(wall, [a, b, c].map(p => [...p, under]), mid);
    }
  }
  const g = S.group("Skywalk", record);
  record.skywalks = bridges.map(({over, measured}) => ({over, measured}));
  if (mats) record.illustration = `${record.illustration || ""} The windows and colours of its bridge are drawn.`.trim();
  return g;
}
