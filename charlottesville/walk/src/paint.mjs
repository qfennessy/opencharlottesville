// Paint one ground tile: every mapped line and area of the tile onto a 2D canvas, which the view
// drapes over the terrain. Works on any CanvasRenderingContext2D-like object, so tests can record calls.
import {TILE_FT} from "./geo.mjs";
import {roadWidth} from "./style.mjs";

function path(ctx, lines, close) {
  ctx.beginPath();
  for (const l of lines) {
    ctx.moveTo(l[0], l[1]);
    for (let k = 2; k < l.length; k += 2) ctx.lineTo(l[k], l[k + 1]);
    if (close) ctx.closePath();
  }
}

const asLines = g => (typeof g[0] === "number" ? [g] : g);

/**
 * Paint tile (i, j) at `size` pixels a side. `items` is the tile's bucket from geo.bucket(); `parcels`
 * the walk tile's parcel parts. Returns the passes drawn as [{layer, n, source, illustration}].
 */
export function paintTile(ctx, size, i, j, items, parcels, style) {
  const s = size / TILE_FT;
  const px = 10 / s; // one pixel, in tenths of a foot
  ctx.setTransform(s / 10, 0, 0, -s / 10, -i * TILE_FT * s, (j + 1) * TILE_FT * s);
  ctx.fillStyle = style.ground;
  ctx.fillRect(i * TILE_FT * 10, j * TILE_FT * 10, TILE_FT * 10, TILE_FT * 10);
  const drawn = [{layer: "ground", n: 1, source: style.groundSource || "USGS", illustration: style.groundIllustration}];
  const covered = style.cover?.paint(ctx, i, j); // forest and field beyond the city line (cover.mjs), under every mapped line
  if (covered) drawn.push({layer: "land cover", n: covered, source: "USGS Annual NLCD", illustration: "land cover colour"});
  const byLayer = new Map();
  for (const it of items || []) {
    if (!byLayer.has(it.layer)) byLayer.set(it.layer, []);
    byLayer.get(it.layer).push(it.f);
  }
  const lo = [i * TILE_FT * 10, j * TILE_FT * 10], hi = [(i + 1) * TILE_FT * 10, (j + 1) * TILE_FT * 10];
  for (const pass of style.passes) {
    let feats = pass.layer === "massgis:parcels" ? parcels || [] : byLayer.get(pass.layer) || [];
    if (pass.filter) feats = feats.filter(pass.filter);
    feats = feats.filter(f => !f.deck || (style.name === "geometry" && !f.deck.year)); // on a bridge (decks.mjs)
    if (!feats.length) continue;
    ctx.fillStyle = ctx.strokeStyle = pass.color;
    ctx.lineWidth = Math.max((pass.width || 1) * 10, px);
    ctx.lineCap = ctx.lineJoin = "round";
    ctx.setLineDash ? ctx.setLineDash(pass.dash ? pass.dash.map(d => d * 10) : []) : 0;
    if (pass.kind === "fill") {
      for (const f of feats) {
        path(ctx, asLines(f.g), true);
        ctx.fill("evenodd");
      }
    } else if (pass.kind === "outline") {
      for (const f of feats) {
        path(ctx, asLines(f.g), true);
        ctx.stroke();
      }
    } else if (pass.kind === "line") {
      path(ctx, feats.flatMap(f => asLines(f.g)), false);
      ctx.stroke();
    } else if (pass.kind === "road") {
      // Widest first, so a narrow street ends cleanly against a wide one.
      const sorted = [...feats].sort((a, b) => roadWidth(b.tags) - roadWidth(a.tags));
      for (const f of sorted) {
        ctx.lineWidth = Math.max(roadWidth(f.tags) * 10, px);
        path(ctx, asLines(f.g), false);
        ctx.stroke();
      }
    } else if (pass.kind === "lot") {
      // Parcel rings cut at the tile edge: skip the edge segments, which are not lot lines.
      ctx.beginPath();
      for (const p of feats)
        for (const poly of p[3])
          for (const r of poly)
            for (let k = 0, m = r.length - 2; k < r.length; m = k, k += 2) {
              const ax = r[m], ay = r[m + 1], bx = r[k], by = r[k + 1];
              const edge = (ax === bx && (ax <= lo[0] || ax >= hi[0])) || (ay === by && (ay <= lo[1] || ay >= hi[1]));
              if (edge) continue;
              ctx.moveTo(ax, ay);
              ctx.lineTo(bx, by);
            }
      ctx.stroke();
    } else if (pass.kind === "dot" || pass.kind === "ring") {
      const r = Math.max(pass.radius * 10, px);
      ctx.beginPath();
      for (const f of feats) {
        ctx.moveTo(f.g[0] + r, f.g[1]);
        ctx.arc(f.g[0], f.g[1], r, 0, Math.PI * 2);
      }
      pass.kind === "dot" ? ctx.fill() : ctx.stroke();
    }
    drawn.push({layer: pass.layer, n: feats.length, source: pass.source, illustration: pass.illustration});
  }
  ctx.setLineDash && ctx.setLineDash([]);
  return drawn;
}
