// The large map files are published with each point as a step from the one before it, which takes a third off the
// download (bundle.mjs writes them so, and marks them "differences": 1). The files in data/ hold plain positions.
/** Characters: a smaller file gains too little. */
export const STEPS_OVER = 60000;
const each = (g, flat) => (!Array.isArray(g) || !g.length ? g : typeof g[0] === "number" ? flat(g) : g.map(v => each(v, flat)));
const shapes = (doc, flat, mark) => ({...doc, ...mark, features: doc.features.map(f => ({...f, g: each(f.g, flat)}))});

/** The same map file with steps for positions. The first point of each line or ring stays a position. */
export const inSteps = doc => shapes(doc, g => g.map((v, i) => (i < 2 ? v : v - g[i - 2])), {differences: 1});

/** A file as the walk uses it: one in steps gets its positions back, and any other is returned as it is. */
export function fromSteps(doc) {
  if (!doc.differences || !doc.features) return doc;
  const {differences, ...rest} = doc;
  return shapes(rest, g => {
    for (let i = 2; i < g.length; i++) g[i] += g[i - 2];
    return g;
  });
}
