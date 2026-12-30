// A map picture too large to load whole, cut into square pictures in several sizes (build/old_map.py and
// build/air_photo.py). It loads only the squares in view, at the size the screen needs.
//
// Interface: createPyramid(root, changed) -> {load(), paint(o, {cx, cy, k, w, h, dpr}), covers(x, y)}
//   paint draws the part round (cx, cy) feet, at k px a foot, in the middle of a w by h px drawing.
//   changed() is called when more of it has loaded.
const KEEP = 220; // pictures held at once

export function createPyramid(root, changed) {
  let index = null, asked = null;
  const pictures = new Map(); // name -> Image, the oldest use first
  const load = () => (asked ||= fetch(root + "index.json").then(r => (r.ok ? r.json() : Promise.reject(new Error("HTTP " + r.status)))).then(d => {
    for (const l of d.levels) l.has = new Set(l.tiles);
    index = d;
    changed();
  }).catch(err => {
    asked = null;
    throw err;
  }));

  function picture(name) {
    let im = pictures.get(name);
    if (im) pictures.delete(name);
    else {
      im = new Image();
      im.onload = changed;
      im.onerror = () => pictures.delete(name);
      im.src = root + name + ".webp";
    }
    pictures.set(name, im);
    return im.complete && im.naturalWidth ? im : null;
  }

  /** The names, places and sizes of one level's pictures inside a box in feet. */
  function* within(n, west, south, east, north) {
    const {feet, has} = index.levels[n], step = feet * index.side;
    for (let row = Math.max(0, Math.floor((index.north - north) / step)); row <= (index.north - south) / step; row++)
      for (let col = Math.max(0, Math.floor((west - index.west) / step)); col <= (east - index.west) / step; col++)
        if (has.has(col + "-" + row)) yield [`${n}-${col}-${row}`, index.west + col * step, index.north - row * step, step];
  }

  function paint(o, {cx, cy, k, w, h, dpr = 1}) {
    if (!index) return void load().catch(err => console.warn("a map picture did not load", err)); // a failed list is asked for again
    const box = [cx - w / 2 / k, cy - h / 2 / k, cx + w / 2 / k, cy + h / 2 / k];
    let best = index.levels.length - 1;
    while (best && index.levels[best].feet * k * dpr > 1.3) best--;
    const put = (im, [, x, y, step]) => {
      // Whole pixels, so no line shows between two pictures.
      const a = Math.round((w / 2 + (x - cx) * k) * dpr), b = Math.round((h / 2 - (y - cy) * k) * dpr);
      const c = Math.round((w / 2 + (x + step - cx) * k) * dpr), d = Math.round((h / 2 - (y - step - cy) * k) * dpr);
      o.drawImage(im, a, b, c - a, d - b);
    };
    o.save();
    o.setTransform(1, 0, 0, 1, 0, 0);
    o.imageSmoothingQuality = "high";
    // The coarsest pictures first: they are few, and stand in for the sharp ones on their way.
    const want = [...within(best, ...box)];
    if (best < index.levels.length - 1 && !want.every(t => pictures.get(t[0])?.naturalWidth))
      for (const t of within(index.levels.length - 1, ...box)) {
        const im = picture(t[0]);
        if (im) put(im, t);
      }
    for (const t of want) {
      const im = picture(t[0]);
      if (im) put(im, t);
    }
    o.restore();
    for (const name of pictures.keys()) if (pictures.size > KEEP) pictures.delete(name);
  }

  return {
    load, paint,
    covers: (x, y) => !!index && !within(index.levels.length - 2, x, y, x, y).next().done,
  };
}
