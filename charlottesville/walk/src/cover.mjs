// Forest, field, pavement and water on the open ground beyond the city line, from the national land cover map
// (Annual NLCD, U.S. Geological Survey), read by build/land_cover.py into data/walk/cover.json. Which class a
// square is comes from the record; the colour is illustration, and Geometry mode shows none of it. A square is
// 100 ft wide, so the walker is never shown one within 120 ft of a building (no square colours a yard), and the
// squares' edges are smoothed. Inside the city there are none, so the City's records and the drawing there win.
// No DOM and no three.js at load, so Node tools can read it.
//
// Interface: coverGrid(doc) -> {year, grid, at(x, y), blend(x, y, near), pixels(near), paint(ctx, i, j)}

/** The plain lawn of the far ground (ground.mjs), which an empty square keeps. */
export const LAWN = "#739453";
/** Forest, field, pavement, water. */
export const COLOURS = ["#4a6437", "#96975a", "#86867f", "#7fa9c2"];
const rgb = h => [1, 3, 5].map(k => parseInt(h.slice(k, k + 2), 16));

export function coverGrid(doc) {
  const {west, north, cell, cols, rows, runs, year} = doc;
  const v = new Uint8Array(cols * rows);
  for (let k = 0, at = 0; k < runs.length; at += runs[k], k += 2) v.fill(runs[k + 1], at, at + runs[k]);
  const colours = COLOURS.map(rgb), lawn = rgb(LAWN);
  /** The value of the square at a column and row, as the file gives it. */
  const value = (c, r) => (c < 0 || r < 0 || c >= cols || r >= rows ? 0 : v[r * cols + c]);
  /** [red, green, blue, strength 0 to 1] of one square. `near` leaves out the squares by a building. */
  function square(c, r, near) {
    const n = value(c, r);
    if (!n || (near && n & 8)) return [...lawn, 0];
    return [...colours[(n & 7) - 1], (n >> 4) / 4];
  }
  /** The same, smoothed between the four nearest squares, at a point in feet. */
  function blend(x, y, near) {
    const fc = (x - west) / cell - 0.5, fr = (north - y) / cell - 0.5, c = Math.floor(fc), r = Math.floor(fr), tc = fc - c, tr = fr - r;
    const out = [0, 0, 0, 0];
    let plain = 0;
    for (const [dc, dr, w] of [[0, 0, (1 - tc) * (1 - tr)], [1, 0, tc * (1 - tr)], [0, 1, (1 - tc) * tr], [1, 1, tc * tr]]) {
      const q = square(c + dc, r + dr, near);
      out[3] += w * q[3];
      plain += w * q[3];
      for (let k = 0; k < 3; k++) out[k] += w * q[3] * q[k];
    }
    for (let k = 0; k < 3; k++) out[k] = plain ? out[k] / plain : lawn[k];
    return out;
  }
  /** The whole grid as RGBA bytes, north row first: the texture of the lawns in the street section. */
  function pixels(near) {
    const out = new Uint8Array(4 * cols * rows);
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        const q = square(c, r, near);
        out.set([q[0], q[1], q[2], Math.round(255 * q[3])], 4 * (r * cols + c));
      }
    return out;
  }
  /** A broken canopy over a forest square seen by the walker, so it reads as woods and not as shade. Illustration. */
  function crowns(ctx, c, r) {
    const n = value(c, r);
    if ((n & 7) !== 1 || n & 8) return;
    let seed = (c * 73856093) ^ (r * 19349663);
    const next = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) | 0) >>> 0) / 4294967296;
    for (let k = 0; k < 9; k++) {
      ctx.fillStyle = `rgba(${k % 2 ? "112,140,76" : "40,60,34"},${(0.6 * (n >> 4)) / 4})`;
      const x = (west + (c + next()) * cell) * 10, y = (north - (r + next()) * cell) * 10;
      ctx.beginPath();
      ctx.arc(x, y, (9 + 13 * next()) * 10, 0, 2 * Math.PI);
      ctx.fill();
    }
  }
  /**
   * Paint one 1,000 ft ground tile's squares, smoothed, onto a canvas whose units are tenths of a foot, north up
   * (paint.mjs). Returns how many squares have a colour.
   */
  function paint(ctx, i, j) {
    const side = 1000 / cell, c0 = Math.round((i * 1000 - west) / cell) - 1, r0 = Math.round((north - j * 1000) / cell);
    const size = side + 2, data = new Uint8ClampedArray(4 * size * size);
    let n = 0;
    for (let q = 0; q < size; q++) // south row first, as the canvas has y up
      for (let p = 0; p < size; p++) {
        const s = square(c0 + p, r0 - q, true);
        if (s[3]) n++;
        data.set([s[0], s[1], s[2], 255 * s[3]], 4 * (q * size + p));
      }
    if (!n) return 0;
    const small = document.createElement("canvas");
    small.width = small.height = size;
    small.getContext("2d").putImageData(new ImageData(data, size, size), 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(small, (i * 1000 - cell) * 10, (j * 1000 - cell) * 10, size * cell * 10, size * cell * 10);
    for (let q = 0; q < size; q++) for (let p = 0; p < size; p++) crowns(ctx, c0 + p, r0 - q);
    return n;
  }
  return {year, grid: {west, north, cell, cols, rows}, value, blend, pixels, paint};
}
