// Rows of houses that share walls (data/walk/rows.json, build/row_houses.py).
//
// The City draws a row as one outline. The lots cut it into homes, and Illustrated draws a house on each: its own paint and
// front door, under one roof line. A tap opens the home's own lot and address. Records mode keeps the outline as it is.
//
// Interface: rowsTable(doc) -> Map from building row to {along, homes: [{lot, address, year, use, ring}]}; homesOf(b, table) -> tile rows,
// one for each home, or [b]; homeBox(box, whole) -> the box of a home under the roof of its row;
// rowFronts(plans) turns the front doors of a row the same way
export function rowsTable(doc) {
  return new Map(doc.rows.map(([row, along, homes]) => [row, {along, homes: homes.map(([lot, address, year, use, ring]) => ({lot, address, year, use, ring}))}]));
}

export function homesOf(b, table) {
  const r = table?.get(b[0]);
  return r ? r.homes.map((home, k) => Object.assign([...b.slice(0, 5), [[home.ring]], ...b.slice(6)], {home, unit: k, units: r.homes.length, along: r.along, row: b})) : [b];
}

/** The recorded height is the row's, over the ground in its middle, so its homes share one roof line. */
export const homeBox = (box, whole) => (whole.height === null ? box : {base: box.base, top: whole.top, height: whole.height});

/**
 * The front doors of a row look the same way. frontWall gives each home the wall that suits it alone, so a corner home may
 * turn to a side street and a home behind a gap in the street gets none. The side of the row that most homes chose wins.
 * plans: those of a tile, each home's with `along`, the direction of its row in degrees.
 */
export function rowFronts(plans) {
  const rows = new Map();
  for (const p of plans) if (p.along !== undefined) rows.set(p.row, [...(rows.get(p.row) || []), p]);
  for (const homes of rows.values()) {
    const t = homes[0].along * Math.PI / 180, side = w => w.ny * Math.cos(t) - w.nx * Math.sin(t); // 1 or -1 on the long sides
    let sum = 0, away = 30;
    for (const p of homes) {
      const w = p.walls[p.front];
      if (w && Math.abs(side(w)) > 0.8) sum += Math.sign(side(w)), away = w.streetD ?? away;
    }
    if (!sum) continue;
    for (const p of homes) {
      const old = p.walls[p.front];
      if (old && side(old) * sum > 0.8 * Math.abs(sum)) continue;
      let best = -1;
      p.walls.forEach((w, k) => {
        if (w.body && !w.inner && !w.facet && w.len >= 7.5 && side(w) * Math.sign(sum) > 0.8 && (best < 0 || w.len > p.walls[best].len)) best = k;
      });
      if (best < 0) continue;
      if (old) old.street = false;
      p.front = best;
      Object.assign(p.walls[best], {street: true, streetD: p.walls[best].streetD ?? away});
    }
  }
}
