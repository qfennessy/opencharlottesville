// Storm drains: the City's inlets, where rain runs off the street into the storm pipes.
//
// The place, size and facts are records. Geometry mode draws each as a dot at its recorded point (style.mjs).
// Illustrated mode draws a grate, or an opening in the curb with a concrete top and a lid. That shape is
// illustration: the City gives a kind for one drain in ten, so the rest are drawn from the recorded size. Most
// points were taken with a hand-held GPS, so a drain within a few feet of a drawn curb is moved onto it.
// The grate follows the one in viewer/furniture.js, from Open Cambridge.
//
// Interface: createDrains(ctx) -> {frame(), mode(), pick(x, y, hit) -> {selected, html} or null, placed()}
const DEFAULT = [2, 3];      // ft, the commonest recorded size, for a drain with none
const TO_CURB = {slot: 6, grate: 4}; // ft a drain may be moved to stand on a drawn curb
const CURB_TOP = 0.43, CURB_HALF = 0.26; // viewer/ground.js curb()
const IRON = 0x2b2f30, BAR = 0x62645f, CONCRETE = 0xc9c5ba, DARK = 0x0d0f10, LID = 0x4a4d4c;

/** The recorded size as [short, long] in feet, or null. A lone number is a pipe or a round drain, in no stated unit. */
export function sizeOf(text) {
  const n = String(text || "").toLowerCase().replace(/["'\s]/g, "").split("x").map(Number);
  return n.length === 2 && n.every(v => v > 0.4 && v < 60) ? [Math.min(...n), Math.max(...n)] : null;
}

/** "slot" for an opening in the curb, else "grate". A size like 3 by 7 is what the City records for curb openings. */
export function shapeOf(kind, size) {
  if (kind) return kind === "Curb" || kind === "Combo" ? "slot" : "grate";
  return size && size[1] >= 5 && size[0] >= 2.5 && size[0] <= 4 ? "slot" : "grate";
}

/**
 * A stretch of a flat line (tenths) `want` ft long, centred as near as it can be to (x, y) ft, short enough to be
 * straight: {x, y, ux, uy, length, d} in feet, with `d` the distance moved. Null when the line is out of `reach`.
 */
export function stretch(line, x, y, want, reach) {
  const at = [0];
  let best = null;
  for (let k = 2; k < line.length; k += 2) {
    const ax = line[k - 2] / 10, ay = line[k - 1] / 10, dx = line[k] / 10 - ax, dy = line[k + 1] / 10 - ay, l = Math.hypot(dx, dy);
    const t = l ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (l * l))) : 0, d = Math.hypot(ax + t * dx - x, ay + t * dy - y);
    if (d <= reach && (!best || d < best.d)) best = {d, s: at[at.length - 1] + t * l};
    at.push(at[at.length - 1] + l);
  }
  const total = at[at.length - 1];
  if (!best || total < 1.5) return null;
  const point = s => {
    let k = 1;
    while (k < at.length - 1 && at[k] < s) k++;
    const t = (s - at[k - 1]) / (at[k] - at[k - 1] || 1);
    return [(line[2 * k - 2] + (line[2 * k] - line[2 * k - 2]) * t) / 10, (line[2 * k - 1] + (line[2 * k + 1] - line[2 * k - 1]) * t) / 10];
  };
  for (let length = Math.min(want, total); ; length *= 0.75) {
    const s = Math.max(length / 2, Math.min(total - length / 2, best.s)), [ax, ay] = point(s - length / 2), [bx, by] = point(s + length / 2);
    const l = Math.hypot(bx - ax, by - ay) || 1, ux = (bx - ax) / l, uy = (by - ay) / l;
    let off = 0;
    at.forEach((v, k) => {
      if (Math.abs(v - s) < length / 2) off = Math.max(off, Math.abs((line[2 * k] / 10 - ax) * uy - (line[2 * k + 1] / 10 - ay) * ux));
    });
    if (off < 0.06 || length < 1.5) return {x: (ax + bx) / 2, y: (ay + by) / 2, ux, uy, length: l, d: best.d};
  }
}

/** Whether a point lies in the pavement, with more of it on every side: an opening in a curb cannot stand there. paved(x, y): feet. */
export const inAsphalt = (paved, x, y) => [0, 1, 2, 3, 4, 5, 6, 7].every(k => paved(x + 3 * Math.cos(k * Math.PI / 4), y + 3 * Math.sin(k * Math.PI / 4)));

/** Whether a street is drawn at a point in feet: inside the City's outline, or within the width of a street that the outline leaves out
 * and 2 ft beside it, where the pieces of two streets are drawn into each other. */
export function pavedAt(s, x, y) {
  if (!s.surface || s.surface.within(x * 10, y * 10)) return !!s.surface;
  const n = s.nearestStreet(x, y);
  return !!n && n.edge < 2 && !s.surface.within(n.mx, n.my);
}

const esc = s => String(s).replace(/[&<>"]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"})[c]);

export function createDrains(ctx) {
  const {THREE, data, camera} = ctx;
  const cells = new Map(), CELL = 100, keyOf = (i, j) => i + "," + j;
  let placed = [], group = null, job = null, built = null, models = null;

  // The City layers can be switched off and on, so what was drawn goes, and the next street section draws it again.
  ctx.on("layers", () => {
    job = built = null;
    clear();
    sort();
  });
  ctx.on("whole", sort);
  function sort() {
    cells.clear();
    for (const d of data.drains || []) {
      const k = keyOf(Math.floor(d.x / CELL), Math.floor(d.y / CELL));
      (cells.get(k) || cells.set(k, []).get(k)).push(d);
    }
  }
  function near(x, y, r) {
    const out = [];
    for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++)
      for (let j = Math.floor((y - r) / CELL); j <= Math.floor((y + r) / CELL); j++)
        for (const d of cells.get(keyOf(i, j)) || []) if (Math.hypot(d.x - x, d.y - y) < r) out.push(d);
    return out;
  }

  // ---------- shapes: x along the street, y up from the road, z toward the street ----------

  function shapes() {
    if (models) return models;
    const box = (w, h, d, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
    const mat = color => new THREE.MeshLambertMaterial({color});
    const iron = mat(IRON), bar = mat(BAR), concrete = mat(CONCRETE), dark = new THREE.MeshBasicMaterial({color: DARK}), lid = mat(LID);
    const bars = new THREE.BufferGeometry(), parts = [];
    for (let k = -5; k <= 5; k++) parts.push(box(0.04, 0.05, 0.92, k * 0.089, 0.03));
    parts.push(box(0.98, 0.05, 0.06, 0, 0.032));
    for (const name of ["position", "normal"])
      bars.setAttribute(name, new THREE.BufferAttribute(Float32Array.from(parts.flatMap(p => [...p.attributes[name].array])), 3));
    let n = 0;
    bars.setIndex(parts.flatMap(p => {
      const ix = [...p.index.array].map(v => v + n);
      n += p.attributes.position.count;
      return ix;
    }));
    return (models = {
      frame: [box(1, 0.16, 1, 0, -0.04), iron], bars: [bars, bar],
      throat: [box(1, 0.3, 0.03, 0, 0.18, CURB_HALF), dark], slab: [box(1, 0.2, 2.6, 0, CURB_TOP - 0.04, -1.52), concrete],
      kerb: [box(1, 0.5, 0.5, 0, CURB_TOP - 0.245, 0), concrete], lid: [new THREE.CylinderGeometry(1, 1, 0.04, 28).translate(0, CURB_TOP + 0.07, 0), lid],
    });
  }

  /** Height of the drawn street section over each spot, from its own triangles, so a grate lies in what is drawn. */
  function* tops(block, spots) {
    const grid = new Map(), size = 8;
    spots.forEach(s => {
      const k = keyOf(Math.floor(s.x / size), Math.floor(s.y / size));
      (grid.get(k) || grid.set(k, []).get(k)).push(s);
      s.top = -Infinity;
    });
    for (const mesh of block.children) {
      if (!/^(Lawns|Roads|Sidewalks)/.test(mesh.name)) continue;
      const p = mesh.geometry.attributes.position.array, ix = mesh.geometry.index?.array, n = ix ? ix.length : p.length / 3;
      for (let t = 0; t < n; t += 3) {
        if (t % 6000 === 0) yield;
        const a = 3 * (ix ? ix[t] : t), b = 3 * (ix ? ix[t + 1] : t + 1), c = 3 * (ix ? ix[t + 2] : t + 2);
        const ax = p[a], ay = -p[a + 2], bx = p[b], by = -p[b + 2], cx = p[c], cy = -p[c + 2];
        const i1 = Math.floor(Math.max(ax, bx, cx) / size), j1 = Math.floor(Math.max(ay, by, cy) / size);
        for (let i = Math.floor(Math.min(ax, bx, cx) / size); i <= i1; i++)
          for (let j = Math.floor(Math.min(ay, by, cy) / size); j <= j1; j++)
            for (const s of grid.get(keyOf(i, j)) || []) {
              const det = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
              if (Math.abs(det) < 1e-6) continue;
              const u = ((s.x - ax) * (cy - ay) - (cx - ax) * (s.y - ay)) / det, v = ((bx - ax) * (s.y - ay) - (s.x - ax) * (by - ay)) / det;
              if (u < -1e-3 || v < -1e-3 || u + v > 1.001) continue;
              s.top = Math.max(s.top, p[a + 1] + u * (p[b + 1] - p[a + 1]) + v * (p[c + 1] - p[a + 1]));
            }
      }
    }
  }

  /** Where one drain is drawn: on the nearest curb, beside the street, or flat at its recorded point. */
  function place(d, curbs) {
    const s = data.section(d.x, d.y), size = d.size || DEFAULT, slot = d.shape === "slot", reach = TO_CURB[d.shape];
    const long = slot ? Math.max(2.5, Math.min(20, d.size ? d.size[1] - 1 : 4)) : Math.max(1.5, Math.min(4, size[1])), wide = Math.max(1, Math.min(4, size[0]));
    let on = null;
    for (const line of curbs) {
      const c = stretch(line, d.x, d.y, long, on ? on.d : reach);
      if (c && (!on || c.d < on.d)) on = c;
    }
    if (on) {
      // The street is the side of the curb with no sidewalk; it goes on the right of (ux, uy).
      if (s.onWalk(on.x + on.uy, on.y - on.ux)) [on.ux, on.uy] = [-on.ux, -on.uy];
      if (slot) return {d, ...on, slot, long: on.length};
      const out = CURB_HALF + 0.05 + wide / 2;
      return {d, ...on, x: on.x + on.uy * out, y: on.y - on.ux * out, long, wide};
    }
    const street = s.nearestStreet(d.x, d.y);
    const [ux, uy] = street ? [street.ux, street.uy] : [1, 0];
    // No curb is drawn here. Beside a street an opening gets its own piece of curb. In the middle of the pavement it is a grate that lies flat.
    if (slot && inAsphalt((a, b) => pavedAt(s, a, b), d.x, d.y)) return {d, x: d.x, y: d.y, ux, uy, long: Math.min(4, long), wide};
    if (slot && street && street.edge >= 0 && street.edge <= 8) return {d, x: d.x, y: d.y, ux, uy, slot, own: true, long};
    return {d, x: d.x, y: d.y, ux, uy, long, wide};
  }

  function* build(block, x, y) {
    const r = ctx.phone() ? 260 : 380, s = data.section(x, y), curbs = [];
    for (const line of s.curbs) {
      let hit = false;
      for (let k = 0; k < line.length && !hit; k += 2) hit = Math.abs(line[k] / 10 - x) < r + 60 && Math.abs(line[k + 1] / 10 - y) < r + 60;
      if (hit) curbs.push(line);
    }
    yield;
    const list = [];
    for (const d of near(x, y, r)) {
      list.push(place(d, curbs));
      if (ctx.get("pace").due()) yield;
    }
    yield* tops(block, list);
    // Under a building or off the street section there is nothing to lie in.
    const shown = list.filter(p => p.top > -Infinity), g = new THREE.Group(), {frame, bars, throat, slab, kerb, lid} = shapes();
    g.name = "storm drains";
    const m = new THREE.Matrix4(), along = new THREE.Vector3(), up = new THREE.Vector3(), out = new THREE.Vector3(), z = data.terrain.surface;
    const add = ([geometry, material], of, fit) => {
      if (!of.length) return;
      const mesh = new THREE.InstancedMesh(geometry, material, of.length);
      of.forEach((p, k) => {
        const {sx = 1, sz = 1, x: dx = 0, z: dz = 0, y: dy = 0} = fit(p);
        along.set(p.ux, (z(p.x + p.ux, p.y + p.uy) - z(p.x - p.ux, p.y - p.uy)) / 2, -p.uy).normalize();
        out.set(p.uy, (z(p.x + p.uy, p.y - p.ux) - z(p.x - p.uy, p.y + p.ux)) / 2, p.ux);
        up.crossVectors(out, along).normalize();
        out.crossVectors(along, up);
        // A curb stands on the road; a grate lies in whatever is drawn at that point.
        m.makeBasis(along, up, out).setPosition(p.x, (p.slot ? z(p.x, p.y) : p.top) + dy, -p.y);
        m.multiply(new THREE.Matrix4().makeTranslation(dx, 0, dz)).multiply(new THREE.Matrix4().makeScale(sx, 1, sz));
        mesh.setMatrixAt(k, m);
      });
      mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      mesh.userData = {kind: "drain", illustration: "the shape of a storm drain"};
      g.add(mesh);
    };
    const flat = shown.filter(p => !p.slot), slots = shown.filter(p => p.slot);
    add(frame, flat, p => ({sx: p.long + 0.2, sz: p.wide + 0.2}));
    add(bars, flat, p => ({sx: p.long, sz: p.wide}));
    add(throat, slots, p => ({sx: p.long}));
    add(slab, slots, p => ({sx: p.long + 1}));
    add(kerb, slots.filter(p => p.own), p => ({sx: p.long + 1}));
    add(lid, slots, p => ({x: p.long > 5 ? p.long / 2 - 1.2 : 0, z: -1.6}));
    clear();
    group = g;
    placed = shown;
    ctx.world.add(g);
  }
  function clear() {
    if (group) {
      ctx.world.remove(group);
      for (const mesh of group.children) mesh.dispose();
    }
    group = null;
    placed = [];
  }

  // The street section is new, so its curbs and heights are too.
  ctx.on("block", at => {
    const block = ctx.world.getObjectByName("street section"); // other modules send "block" too, with no place
    if (!at || !block || block === built || !data.drains?.length) return;
    built = block;
    job = build(block, at.x, at.y);
  });

  // ---------- a tap ----------

  const row = (k, v) => (v === null || v === undefined ? "" : `<dt>${k}</dt><dd>${esc(v)}</dd>`);
  const KINDS = {Curb: "Opening in the curb", Area: "Grate in open ground", Combo: "Curb opening and grate", Trench: "Long trench"};
  const card = d => `<h2>Storm drain</h2><p class="sub">City of Charlottesville records</p><dl class="facts">` +
    row("Kind", d.VDOTDIClass && (KINDS[d.VDOTDIClass] || d.VDOTDIClass)) + row("Drainage basin", d.DrainageBasin) + row("Size recorded", d.Size && d.Size.replace(/x/i, " by ")) +
    row("Depth recorded", d.Depth) + row("Built of", d.Material) + row("Position taken by", d.XYSource) + `</dl>` +
    `<p class="small">Rain runs off the street into this drain. The City does not say what unit the size and depth are in.` +
    `${ctx.state.mode === "illustrated" ? " The shape is drawn, and the drain may be moved a few feet to meet the curb." : ""}</p>`;

  function pick(cx, cy, hit) {
    const kind = hit.object.userData.kind;
    if (kind !== "drain" && kind !== "ground") return null; // a car, a person or a building stands in front
    const r = ctx.renderer.domElement.getBoundingClientRect(), v = new THREE.Vector3(), illustrated = ctx.state.mode === "illustrated";
    const list = illustrated ? placed : near(camera.position.x, -camera.position.z, 160).map(d => ({d, x: d.x, y: d.y}));
    let best = null, reach = ctx.phone() ? 24 : 16;
    for (const p of list) {
      const h = Number.isFinite(p.top) ? p.top : data.terrain.surface(p.x, p.y);
      const far = v.set(p.x, h, -p.y).distanceTo(camera.position);
      if (far > 160 || hit.distance < far - 6) continue;
      v.project(camera);
      if (v.z > 1) continue;
      const off = Math.hypot((v.x + 1) / 2 * r.width + r.left - cx, (1 - v.y) / 2 * r.height + r.top - cy);
      // Close by, a drain is bigger on the screen than a fingertip.
      const within = Math.max(reach, Math.hypot(hit.point.x - p.x, -hit.point.z - p.y) < (p.long || 2) / 2 + 0.5 ? off : 0);
      if (off <= within && (!best || off < best.off)) best = {p, off};
    }
    return best && {selected: {drain: best.p.d}, html: card(best.p.d)};
  }

  return {
    pick,
    placed: () => placed,
    // For the browser check: openings that stand up with asphalt all round. There should be none.
    raised: () => placed.filter(p => p.own && inAsphalt((a, b) => pavedAt(data.section(p.x, p.y), a, b), p.x, p.y)),
    mode() {
      job = null;
      clear();
    },
    frame() {
      if (job && ctx.state.mode === "illustrated" && ctx.get("pace").run(job).done) job = null;
    },
  };
}
