// The steeples of churches, measured by laser (data/walk/steeples.json, build/steeples.py) and drawn on their buildings.
//
// The records give a simple shape: up to two square stages and a pointed top, with widths and heights fitted to the points
// of the USGS lidar. Both modes draw it. Illustration, left out of Records: cornices, louvres, corners and colours.
//
// Interface: steeplesTable(doc) -> Map from building row to steeple; steepleGroup(THREE, steeple, record, ground, mats, look)
import {frame, paints, shapes} from "./scanned.mjs";
import {materials} from "./lawn.mjs";

/** Widths in feet, heights in feet above sea level, x and y in feet on the walk. */
export function steeplesTable(doc) {
  return new Map(doc.rows.map(([row, survey, x, y, turn, roof, wide, first, narrow, second, foot, tip]) =>
    [row, {survey, x: x / 10, y: y / 10, turn, roof, stages: [[wide, first], ...(second - first > 1 ? [[narrow, second]] : [])], foot, tip}]));
}

/**
 * `record` is the building's own, so that a tap on the steeple opens it. `mats` are the wall materials (walls.mjs) in
 * Illustrated and null in Records. `look` is how the building's walls are painted (fronts.mjs lookOf), if it is known.
 */
export function steepleGroup(THREE, s, record, ground, mats, look = null) {
  const at = frame({at: [s.x, s.y], front: s.turn, zero: 0}, 1), S = shapes(THREE, at), M = materials(THREE, mats, paints, 0x8d949c);
  const colour = hex => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
  const painted = mats ? {...M.trim, tint: colour(look?.kind === "wood" ? look.wall : 0xeceae2)} : M.brick;
  // A wide tower has the walls of its church, and what stands on a roof is painted wood.
  const walls = mats && s.stages[0][0] >= 12 && look?.kind !== "wood" ? look?.finish === "brick" ? M.brick : {...M.trim, tint: colour(look?.wall || 0xcfc6b4)} : painted;
  let from = record.base;
  s.stages.forEach(([wide, top], k) => {
    const h = wide / 2, wall = k ? painted : walls, edge = mats ? Math.min(0.7, wide * 0.05) : 0;
    S.box(wall, -h, h, -h, h, from, top, M.trim);
    if (mats) {
      S.box(M.trim, -h - edge, h + edge, -h - edge, h + edge, top - Math.min(1.2, wide * 0.09), top, M.trim);
      // Louvres where a bell may hang: on the highest stage with room for them.
      const clear = Math.max(from, k ? from : s.roof), tall = Math.min(top - clear - 3.4, wide * 1.1);
      const last = k === s.stages.length - 1 || s.stages[1][1] - top < 7 || s.stages[1][0] < 5;
      if (wide >= 5 && tall > 3 && last) for (const side of ["a+", "a-", "b+", "b-"]) {
        S.opening(M.stone, side, side[1] === "+" ? h : -h, 0, top - 2.1 - tall, top - 1.9, wide * 0.4 + 0.5, 0.05);
        S.opening(M.dark, side, side[1] === "+" ? h : -h, 0, top - 1.9 - tall, top - 2.1, wide * 0.4, 0.09);
      }
    }
    from = top;
  });
  const [wide, top] = s.stages.at(-1);
  // A tower with nothing measured on it stays flat.
  if (s.tip - top > 2) S.spire(mats ? {...M.trim, tint: colour(wide < 12 || walls !== M.brick ? 0xdcdad3 : 0x8f959b)} : M.roof, 0, 0, Math.min(s.foot, wide) / 2, top, s.tip, 8);
  const g = S.group("Steeple", record);
  g.userData.row = record.row;
  record.steeple = {feet: Math.round(s.tip - ground(s.x, s.y)), survey: s.survey};
  if (mats) record.illustration = `${record.illustration || ""} The steeple's shape is measured; its colours, edges and louvres are drawn.`.trim();
  return g;
}
