// The parts of a house with wings, each under its own ridge. No record says how the roof of such a house runs, so this is
// a guess, and the card says so: the largest rectangle inside the outline has the main ridge, and each wing has a lower
// one that runs into it, as most houses here are built.
//
// Interface: wings(pts, box) -> null, or [{lo, hi, axis, half, tall, open}], the main part first, in the frame of `box`
// (feet along its long axis, then to the left of it). `axis` is the direction of the ridge, 0 or 1. `half` is half the
// width under it, and `tall` its height as a share of the main ridge. `open` holds the ends (lo, hi) that run into another
// part and so have no gable. fronts.mjs asks for it, and shell.mjs draws it.

const SNAP = 2.5;     // feet: corners this close together share one line
const LEAST = [30, 5]; // a part has at least so many square feet, and is so many feet wide
const MOST = 7, WIDE = 23;

/** The lines that the corners stand on, along one direction. A line at the edge keeps the outermost corner. */
function lines(values) {
  const v = [...values].sort((a, b) => a - b), groups = [];
  for (const x of v) {
    const g = groups[groups.length - 1];
    if (g && x - g[g.length - 1] < SNAP && x - g[0] < SNAP * 1.6) g.push(x);
    else groups.push([x]);
  }
  return groups.map((g, i) => (i === 0 ? g[0] : i === groups.length - 1 ? g[g.length - 1] : g.reduce((s, x) => s + x, 0) / g.length));
}

export function wings(pts, box, wide = WIDE) {
  const at = pts.map(([x, y]) => [(x - box.cx) * box.ax + (y - box.cy) * box.ay, -(x - box.cx) * box.ay + (y - box.cy) * box.ax]);
  const L = [lines(at.map(p => p[0])), lines(at.map(p => p[1]))], [A, B] = L, n = A.length - 1, m = B.length - 1;
  if (n < 1 || m < 1 || n * m > 400) return null;
  const within = (x, y) => {
    let odd = false;
    for (let i = 0, j = at.length - 1; i < at.length; j = i++) {
      const [xi, yi] = at[i], [xj, yj] = at[j];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) odd = !odd;
    }
    return odd;
  };
  const free = Array.from({length: n}, (_, i) => Array.from({length: m}, (_, j) => within((A[i] + A[i + 1]) / 2, (B[j] + B[j + 1]) / 2)));
  const area = Math.abs(at.reduce((s, p, i) => { const q = at[(i + 1) % at.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
  const cells = free.reduce((s, c, i) => s + c.reduce((t, f, j) => t + (f ? (A[i + 1] - A[i]) * (B[j + 1] - B[j]) : 0), 0), 0);
  if (Math.abs(cells - area) > area * 0.12) return null; // walls that do not meet square

  /** The largest rectangle of cells that no part has yet. */
  const largest = () => {
    let best = null;
    for (let i = 0; i < n; i++) {
      const whole = Array(m).fill(true);
      for (let k = i; k < n; k++) {
        for (let j = 0; j < m; j++) whole[j] &&= free[k][j];
        for (let j = 0; j < m; j++) for (let l = j; l < m && whole[l]; l++) {
          const w = A[k + 1] - A[i], d = B[l + 1] - B[j];
          if (Math.min(w, d) >= LEAST[1] && w * d >= LEAST[0] && !(best?.size >= w * d)) best = {size: w * d, i, k, j, l};
        }
      }
    }
    return best;
  };
  const parts = [];
  let covered = 0;
  for (let r; parts.length < MOST && (r = largest());) {
    for (let i = r.i; i <= r.k; i++) for (let j = r.j; j <= r.l; j++) free[i][j] = false;
    covered += r.size;
    const lo = [A[r.i], B[r.j]], hi = [A[r.k + 1], B[r.l + 1]], size = [hi[0] - lo[0], hi[1] - lo[1]];
    const p = {lo, hi, axis: size[0] >= size[1] ? 0 : 1, half: Math.min(...size) / 2, tall: 1, open: [false, false]};
    // The part that it shares the longest side with. `d` is the way out from that part, and `end` its side of this one.
    let next = null;
    for (const q of parts) for (const d of [0, 1]) for (const end of [0, 1]) {
      if (Math.abs(end ? hi[d] - q.wall.lo[d] : lo[d] - q.wall.hi[d]) > 0.01) continue;
      const o = 1 - d, shared = Math.min(hi[o], q.wall.hi[o]) - Math.max(lo[o], q.wall.lo[o]);
      if (shared > (next?.shared ?? 1)) next = {q, d, end, shared};
    }
    p.wall = {lo: [...lo], hi: [...hi]};
    const main = parts[0];
    if (next) {
      const {q, d, end} = next, o = 1 - d;
      if (q.axis === d && size[o] > size[d] * 1.3) {
        // Across the gable end of the other part, as the bar of a T. The lower ridge runs into the higher roof.
        p.axis = o;
        p.half = size[d] / 2;
        p.tall = Math.min(0.97, p.half / main.half);
        if (p.tall > q.tall) (q[end ? "lo" : "hi"][d] = (lo[d] + hi[d]) / 2), q.open[end ? 0 : 1] = true;
      } else {
        // Straight out from the other part, with its ridge running in under that part's ridge.
        p.axis = d;
        p.half = size[o] / 2;
        p.tall = Math.min(q.tall * 0.95, p.half / main.half);
        if (q.axis !== d) (p[end ? "hi" : "lo"][d] = (q.wall.lo[d] + q.wall.hi[d]) / 2), p.open[end] = true;
      }
    } else if (main) p.tall = Math.min(0.97, p.half / main.half);
    parts.push(p);
  }
  if (!parts.length || parts[0].half > wide || covered < cells * 0.86) return null;
  return parts;
}
