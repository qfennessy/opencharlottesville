// The large map files are published with each point as a step from the one before it, which takes a third off the
// download (bundle.mjs writes them so, and marks them "differences": 1). The files in data/ hold plain positions.
/** Characters: a smaller file gains too little. */
export const STEPS_OVER = 60000;
const each = (g, flat) => (!Array.isArray(g) || !g.length ? g : typeof g[0] === "number" ? flat(g) : g.map(v => each(v, flat)));
const shapes = (doc, flat, mark) => ({...doc, ...mark, features: doc.features.map(f => ({...f, g: each(f.g, flat)}))});

/** The same map file with steps for positions. The first point of each line or ring stays a position. */
const back = g => g.map((v, i) => (i < 2 ? v : v - g[i - 2]));
export const inSteps = doc => shapes(doc, back, {differences: 1});

/**
 * The long tables of data/walk/, published by columns, which pack much better than rows: [file, key, the columns kept as
 * the step from the row before]. Each becomes {columns, steps}, and fromSteps gives the rows back.
 */
export const TABLES = [["skyline", "rows", [0, 1, 2, 3, 4]], ["heights", "rows", [0]], ["roofs", "rows", [0]], ["addresses", "addresses", [1, 2]],
  ["fronts", "parcels", []], ["fronts", "structures", [0, 1]]];
export function inColumns(rows, steps) {
  const wide = Math.max(0, ...rows.slice(0, 1e5).map(r => r.length));
  return {columns: Array.from({length: wide}, (_, k) => rows.map((r, i) => (steps.includes(k) && i ? r[k] - rows[i - 1][k] : r[k] ?? null))), steps};
}
export function fromColumns({columns, steps}) {
  const last = steps.map(() => 0);
  return (columns[0] || []).map((_, i) => {
    const row = columns.map(c => c[i]);
    steps.forEach((k, n) => (row[k] = last[n] += row[k]));
    while (row.length && row.at(-1) === null) row.pop(); // a row that ends early
    return row;
  });
}

/** A walk tile with its building outlines and parcels in steps ("steps": 1). walkTile (data.mjs) puts the positions back. */
export const tileInSteps = t => ({...t, steps: 1, b: t.b.map(r => r.with(5, each(r[5], back))), p: t.p.map(r => r.with(3, each(r[3], back)))});

/** The rings of one shape, from steps to positions. */
export const placed = rings => each(rings, g => {
  for (let i = 2; i < g.length; i++) g[i] += g[i - 2];
  return g;
});

/** A file as the walk uses it: one in steps or columns gets its positions or rows back, and any other is returned as it is. */
export function fromSteps(doc) {
  for (const [key, v] of Object.entries(doc)) if (v && Array.isArray(v.columns) && Array.isArray(v.steps)) doc = {...doc, [key]: fromColumns(v)};
  if (!doc.differences || !doc.features) return doc;
  const {differences, ...rest} = doc;
  return {...rest, features: rest.features.map(f => ({...f, g: placed(f.g)}))};
}
