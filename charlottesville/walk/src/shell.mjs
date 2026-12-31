// The Illustrated shell of a tile's structures: walls with their finish and painted windows, the
// foundation course, gables, pitched, hipped and flat roofs with eaves, and cornices. One mesh per
// material; each mesh carries kind "structures" with starts and records, so the inspector picks a
// structure from any of them. THREE is passed in, so Node tests can build it without a browser.
import {wallRows, coveredBays, bays, doorBay, frontSegments, segBays, deckWall, shopBays, SEG_INSET, COMMERCIAL} from "./fronts.mjs";

const OVERHANG = 0.9;

function bucket() {
  return {pos: [], uv: [], col: [], wb: [], wi: [], fp: [], site: [], starts: [], tris: 0};
}

/**
 * plans: from fronts.plan (with .record and .front set); mats: walls.mjs materials.
 * Returns a Group of meshes, each userData {kind: "structures", starts, records, illustration}.
 */
export function shellMeshes(THREE, plans, mats, name = "") {
  const buckets = new Map();
  const c = new THREE.Color(), t = new THREE.Color(), q = new THREE.Color();
  const records = plans.map(p => p.record);
  let k = -1;
  const get = key => {
    if (!buckets.has(key)) buckets.set(key, bucket());
    const b = buckets.get(key);
    while (b.starts.length <= k) b.starts.push(b.tris);
    return b;
  };
  let cur = null; // per plan: paint, frame, site, base, info
  function tri(b, pts, uvs) {
    for (let i = 0; i < 3; i++) {
      const [x, y, z] = pts[i];
      b.pos.push(x, z, -y);
      b.uv.push(uvs[i][0], uvs[i][1]);
      b.col.push(cur.col.r, cur.col.g, cur.col.b);
      b.wb.push(cur.base);
      b.wi.push(cur.eaveRel, cur.interior);
      b.fp.push(cur.frame.r, cur.frame.g, cur.frame.b);
      b.site.push(cur.cx, cur.cy);
    }
    b.tris++;
  }
  // A vertical quad on a wall: along a from u0 to u1 (feet from the wall start), z from za to zb at each end.
  function wallQuad(b, w, u0, u1, za0, za1, zb0, zb1, uv) {
    const ex = (w.x1 - w.x0) / w.len, ey = (w.y1 - w.y0) / w.len;
    const P = (u, z) => [w.x0 + ex * u, w.y0 + ey * u, z];
    const a = P(u0, za0), bq = P(u1, za1), cq = P(u1, zb1), d = P(u0, zb0);
    const A = uv(u0, za0), B = uv(u1, za1), C = uv(u1, zb1), D = uv(u0, zb0);
    tri(b, [a, bq, cq], [A, B, C]);
    tri(b, [a, cq, d], [A, C, D]);
  }
  // A board standing out of a wall: from u0 to u1 along it, z0 to z1, d out from the face.
  // faces: f front, t top, b bottom, s start end, e far end (each two triangles; leave out the hidden ones).
  function prism(b, w, u0, u1, z0, z1, d, faces = "ftbse") {
    const ex = (w.x1 - w.x0) / w.len, ey = (w.y1 - w.y0) / w.len;
    const P = (u, o, z) => [w.x0 + ex * u + w.nx * o, w.y0 + ey * u + w.ny * o, z];
    const quads = {
      f: [P(u0, d, z0), P(u1, d, z0), P(u1, d, z1), P(u0, d, z1)],
      t: [P(u0, d, z1), P(u1, d, z1), P(u1, 0, z1), P(u0, 0, z1)],
      b: [P(u0, 0, z0), P(u1, 0, z0), P(u1, d, z0), P(u0, d, z0)],
      s: [P(u0, 0, z0), P(u0, d, z0), P(u0, d, z1), P(u0, 0, z1)],
      e: [P(u1, d, z0), P(u1, 0, z0), P(u1, 0, z1), P(u1, d, z1)],
    };
    for (const f of faces) {
      const Q = quads[f];
      tri(b, [Q[0], Q[1], Q[2]], [[0, 0], [1, 0], [1, 1]]);
      tri(b, [Q[0], Q[2], Q[3]], [[0, 0], [1, 1], [0, 1]]);
    }
  }
  function poly2(b, pts2, z, uv) {
    const v = pts2.map(([x, y]) => new THREE.Vector2(x, y));
    for (const f of THREE.ShapeUtils.triangulateShape(v, [])) {
      const P = f.map(i => [pts2[i][0], pts2[i][1], z(pts2[i])]);
      tri(b, P, P.map(uv));
    }
  }

  // A big store's plain wall: a darker course at its foot, a band under the roof and shallow piers.
  function storeWall(w, u0, u1, z0, z1, paint) {
    const tb = get("trim"), was = cur.col;
    cur.col = new THREE.Color(paint).multiplyScalar(0.72);
    prism(tb, w, u0, u1, z0 - 1, z0 + 3.2, 0.18, "ftse");
    prism(tb, w, u0, u1, z1 - 4.6, z1 - 3.4, 0.14, "ftb");
    cur.col = new THREE.Color(paint).multiplyScalar(0.88);
    const n = Math.round((u1 - u0) / 34);
    for (let k = 1; k < n; k++) prism(tb, w, u0 + (u1 - u0) * k / n - 1.1, u0 + (u1 - u0) * k / n + 1.1, z0 + 3.2, z1 - 0.4, 0.3, "fse");
    cur.col = was;
  }

  // A shop or office street wall as a row of storefront buildings (fronts.mjs frontSegments): each
  // with its own finish and tone, shop colour, upper windows, cornice profile and parapet step, a
  // storefront cornice over the shops and a pier between buildings.
  function shopRow(p, w, wi, zBody, footing) {
    const segs = frontSegments(p, w, wi);
    const paint = cur.col, frame = cur.frame;
    const tb = get("trim");
    const pitched = p.roof.form !== "flat"; // then the wall stops at the eave, with no parapet or crown over it
    const tops = segs.map(sg => pitched ? p.eave : p.top + sg.parapet);
    segs.forEach((sg, i) => {
      const len = sg.u1 - sg.u0, masonry = sg.finish === "brick" || sg.finish === "tan";
      cur.col = footing; // down to its own pavement
      if (sg.floor > p.base) wallQuad(get("plain:stucco"), w, sg.u0, sg.u1, p.base, p.base, sg.floor, sg.floor, (u, z) => [u / 8, (z - p.base) / 8]);
      const {line, shopTop} = sg, wallCol = new THREE.Color(sg.wall), stone = new THREE.Color(masonry ? "#d8cfbf" : sg.trim);
      cur.col = wallCol;
      // Shopfronts seen from afar, in this building's shop colour.
      const m = Math.max(1, Math.round(len / 13)), s13 = len / m;
      cur.frame = new THREE.Color(sg.accent);
      const B = p.trade?.doors ? shopBays(p, sg) : null;
      if (sg.shut || B) wallQuad(get("plain:" + sg.finish), w, sg.u0, sg.u1, sg.floor, sg.floor, line, line, (u, z) => [u / 8.1, (z - p.floor) / p.storey]);
      if (B) {
        for (let j = 0; j < B.m; j++) if (B.rolls(j)) rollDoor(w, B.a0 + B.s * j + 0.8, B.a0 + B.s * (j + 1) - 0.8, sg.floor, B.doorTop);
      } else if (!sg.shut) wallQuad(get("mask:" + sg.finish + ":shop"), w, sg.u0, sg.u1, sg.floor, sg.floor, shopTop, shopTop, (u, z) => [(u - sg.u0) / s13, (z - sg.floor) / (shopTop - sg.floor)]);
      cur.frame = new THREE.Color(sg.trim);
      const shape = sg.shape;
      const {n, slot} = segBays(sg);
      const upper = "mask:" + sg.finish + ":" + shape, over = zBody - line > 0.5;
      for (const r of sg.mids) // storeys between the shop and the building's own, where the street is far below its floor
        wallQuad(get(r.blank ? "plain:" + sg.finish : upper), w, sg.u0, sg.u1, r.z, r.z, r.z + r.h, r.z + r.h, (u, z) => [(u - sg.u0 - SEG_INSET) / slot, (z - r.z) / r.h]);
      if (over)
        wallQuad(get(upper), w, sg.u0, sg.u1, line, line, zBody, zBody, (u, z) => [(u - sg.u0 - SEG_INSET) / slot, (z - line) / p.storey]);
      const top = tops[i];
      if (top > zBody + 0.02)
        wallQuad(get("plain:" + sg.finish), w, sg.u0, sg.u1, zBody, zBody, top, top, (u, z) => [u / 8.1, (z - line) / p.storey]);
      if (p.store && sg.shut && len > 12) storeWall(w, sg.u0, sg.u1, sg.floor, top, sg.wall);
      // Storefront cornice between the shops and the storeys over them.
      cur.col = stone;
      if (zBody - shopTop > 0.5) prism(tb, w, sg.u0, sg.u1, shopTop - 0.55, shopTop + 0.2, 0.85, "ftb");
      // The top: a heavy cornice with a frieze, a plain coping, or corbelled brick courses.
      if (sg.cornice === 0) {
        prism(tb, w, sg.u0, sg.u1, top - 1.0, top + 0.35, 1.5, "ftb");
        prism(tb, w, sg.u0, sg.u1, top - 1.35, top - 1.0, 0.8, "fb");
        cur.col = q.copy(wallCol).multiplyScalar(masonry ? 0.8 : 0.9);
        prism(tb, w, sg.u0, sg.u1, top - 2.3, top - 1.35, 0.15, "fb");
      } else if (sg.cornice === 1) {
        prism(tb, w, sg.u0, sg.u1, top - 0.3, top + 0.25, 0.5, "ftb");
      } else {
        cur.col = q.copy(wallCol).multiplyScalar(0.88);
        prism(tb, w, sg.u0, sg.u1, top - 1.7, top - 1.25, 0.22, "fb");
        prism(tb, w, sg.u0, sg.u1, top - 1.25, top - 0.7, 0.45, "fb");
        cur.col = stone;
        prism(tb, w, sg.u0, sg.u1, top - 0.7, top + 0.2, 0.7, "ftb");
      }
      // A crown over the cornice: a raised centre panel in the wall finish with its own cap, or a block
      // at each end.
      const ctop = top + (sg.cornice === 0 ? 0.35 : sg.cornice === 1 ? 0.25 : 0.2);
      if (sg.crown === 1 && !pitched) {
        const c0 = sg.u0 + len * 0.3, c1 = sg.u1 - len * 0.3, ch = 1.6 + (sg.seed % 3) * 0.5;
        cur.col = wallCol;
        prism(tb, w, c0, c1, ctop - 0.05, ctop + ch, 0.6, "ftse");
        cur.col = stone;
        prism(tb, w, c0 - 0.3, c1 + 0.3, ctop + ch, ctop + ch + 0.35, 0.9, "ftbse");
      } else if (sg.crown === 2 && !pitched) {
        cur.col = stone;
        for (const [a, b] of [[sg.u0 + 0.2, sg.u0 + 1.8], [sg.u1 - 1.8, sg.u1 - 0.2]])
          prism(tb, w, a, b, ctop - 0.05, ctop + 1.3, 0.8, "ftse");
      }
      // A pier between this building and the next, up past the higher of their tops.
      if (i > 0) {
        cur.col = masonry ? q.set("#cbbfae") : q.copy(wallCol).multiplyScalar(0.85);
        prism(tb, w, sg.u0 - 0.7, sg.u0 + 0.7, Math.min(sg.floor, segs[i - 1].floor) - 0.2, Math.max(top, tops[i - 1]) + 0.45, 0.45, "ftse");
      }
    });
    cur.col = paint;
    cur.frame = frame;
    // The gable over a shop wall.
    if (pitched && Math.max(w.z0, w.z1) > p.eave + 0.02)
      wallQuad(get("plain:" + segs[0].finish), w, 0, w.len, p.eave, p.eave, w.z0, w.z1, (u, z) => [u / 8.1, (z - p.eave) / p.storey]);
  }

  // A roll-up door in panels, with a row of small windows, in a frame.
  function rollDoor(w, u0, u1, z, h) {
    const p = plans[k], tb = get("trim"), paint = cur.col, n = Math.max(3, Math.round(h / 2.1)), ph = h / n;
    cur.col = new THREE.Color("#4a4744");
    prism(tb, w, u0 - 0.35, u1 + 0.35, z, z + h + 0.35, 0.08, "ftse");
    for (let i = 0; i < n; i++) {
      cur.col = new THREE.Color(p.trade.doors);
      prism(tb, w, u0, u1, z + ph * i + 0.05, z + ph * (i + 1) - 0.05, 0.2, "ftb");
      if (i !== Math.min(n - 1, 2)) continue;
      cur.col = new THREE.Color("#2a3640");
      const c = Math.max(2, Math.round((u1 - u0) / 2.6)), cw = (u1 - u0) / c;
      for (let q = 0; q < c; q++) prism(tb, w, u0 + cw * q + 0.35, u0 + cw * (q + 1) - 0.35, z + ph * i + 0.4, z + ph * (i + 1) - 0.4, 0.24, "f");
    }
    cur.col = paint;
  }

  // A wall of a parking garage: open decks in shadow behind concrete rails, with columns, and a way in for cars.
  function decks(p, w, wi) {
    const {decks, way} = deckWall(p, w, wi), tb = get("trim"), paint = cur.col, foot = decks[0].z, top = Math.max(w.z0, w.z1);
    const pale = new THREE.Color(["#cfc8ba", "#c6c1b6", "#d3cab8"][p.look.seed % 3]);
    cur.col = new THREE.Color("#5b5953");
    wallQuad(get("plain:stucco"), w, 0, w.len, p.base, p.base, foot, foot, (u, z) => [u / 8, (z - p.base) / 8]);
    cur.col = new THREE.Color("#5c5852");
    wallQuad(get("plain:stucco"), w, 0, w.len, foot, foot, top, top, (u, z) => [u / 8, (z - p.base) / 8]);
    cur.col = pale;
    decks.forEach(({z, h}, i) => {
      const lo = i ? z - 0.9 : z - 0.3, hi = z + Math.min(3.4, h * 0.4);
      if (i || !way) prism(tb, w, 0, w.len, lo, hi, 0.55, "ftbse");
      else {
        prism(tb, w, 0, way[0], lo, hi, 0.55, "ftbse");
        prism(tb, w, way[1], w.len, lo, hi, 0.55, "ftbse");
      }
    });
    prism(tb, w, 0, w.len, top - 2.2, top + 0.6, 0.55, "ftbse");
    cur.col = pale.clone().multiplyScalar(0.92);
    const n = Math.max(1, Math.round(w.len / 22));
    if (w.len > 5) for (let i = 0; i <= n; i++) {
      const u = 0.8 + (w.len - 1.6) * i / n;
      if (!way || u < way[0] - 0.7 || u > way[1] + 0.7) prism(tb, w, u - 0.8, u + 0.8, foot - 0.3, top, 0.4, "fse");
      else prism(tb, w, u - 0.8, u + 0.8, foot + decks[0].h - 0.9, top, 0.4, "fse");
    }
    // A lamp on the ceiling of each bay, so the openings do not read as dark glass.
    cur.col = new THREE.Color("#fff3cf");
    if (w.len > 12) for (const {z, h} of decks) for (let i = 0; i < n; i++) {
      const u = 0.8 + (w.len - 1.6) * (i + 0.5) / n;
      prism(tb, w, u - 2, u + 2, z + h - 1.75, z + h - 1.5, 0.05, "f");
    }
    cur.col = paint;
  }

  // The brick behind a front drawn by hand (facades.mjs), on the wall where that front begins.
  function drawnFront({facade: f, first}) {
    if (!first) return;
    const paint = cur.col;
    // A fifth value makes it a side wall behind the front: `out` is then feet along the front, the outline is in feet
    // back from the face, and -1 turns it to the left, 1 to the right.
    for (const [finish, tone, out, outline, side] of f.fields) {
      cur.col = new THREE.Color(tone);
      const place = (x, z, y) => [f.x0 - f.ny * x + f.nx * z, f.y0 + f.nx * x + f.ny * z, f.pavement + y];
      const at = ([x, y]) => side ? place(out, -x, y) : place(x, out, y);
      for (const t of THREE.ShapeUtils.triangulateShape(outline.map(([x, y]) => new THREE.Vector2(x, y)), [])) {
        const v = side < 0 ? [t[0], t[2], t[1]] : t;
        tri(get("plain:" + finish), v.map(i => at(outline[i])), v.map(i => [outline[i][0] / 8.1, outline[i][1] / 10.5]));
      }
    }
    cur.col = paint;
  }

  // The roof of a house with wings: two slopes for each part, with its boards, a gable of wall at each end that stands free,
  // and a level sheet under it all, which also covers what is too small for a part.
  function winged(p, toWorld, paint, trimCol) {
    const R = p.roof, rb = get("roof"), fb = get("trim"), slate = cur.col, o = OVERHANG, ea = 0.8;
    for (const {lo, hi, axis, half, tall, open} of R.parts) {
      const rise = R.rise * tall, mid = (lo[1 - axis] + hi[1 - axis]) / 2, top = p.eave + rise, low = p.eave - rise * o / half;
      const at = (a, s, z) => [...(axis ? toWorld(mid + s, a) : toWorld(a, mid + s)), z];
      const a0 = lo[axis] - (open[0] ? 0 : ea), a1 = hi[axis] + (open[1] ? 0 : ea), slope = Math.hypot(half, rise) / 8;
      for (const side of [1, -1]) {
        const s = side * (half + o), [A, B, C, D] = [at(a0, s, low), at(a1, s, low), at(a1, 0, top), at(a0, 0, top)];
        cur.col = slate;
        tri(rb, [A, B, C], [[a0 / 10, 0], [a1 / 10, 0], [a1 / 10, slope]]);
        tri(rb, [A, C, D], [[a0 / 10, 0], [a1 / 10, slope], [a0 / 10, slope]]);
        cur.col = trimCol;
        const board = (P, Q) => { // half a foot of it hangs under the edge of the roof
          const [U, V] = [P, Q].map(q => [q[0], q[1], q[2] - 0.55]);
          tri(fb, [U, V, Q], [[0, 0], [1, 0], [1, 1]]);
          tri(fb, [U, Q, P], [[0, 0], [1, 1], [0, 1]]);
        };
        board(A, B);
        if (!open[0]) board(A, D);
        if (!open[1]) board(B, C);
      }
      cur.col = paint;
      for (const end of [0, 1]) if (!open[end]) {
        const a = end ? hi[axis] : lo[axis], P = [at(a, -half, p.eave), at(a, half, p.eave), at(a, 0, top)];
        // Facing out, whichever way the ridge runs.
        const turn = (end === 1) === (axis === 0) ? P : [P[1], P[0], P[2]];
        tri(get("plain:" + p.look.finish), turn, [[0, 0], [half / 4.05, 0], [half / 8.1, rise / 10.5]]);
      }
    }
    cur.col = slate;
    for (const r of p.rings) poly2(rb, r.pts, () => p.eave - 0.02, P => [P[0] / 10, P[1] / 8]);
    cur.col = paint;
  }

  for (const p of plans) {
    k++;
    const L = p.look;
    const masonry = L.finish === "brick" || L.finish === "tan";
    c.set(L.wall);
    t.set(L.trim);
    cur = {col: c.clone(), frame: t.clone(), base: p.base, eaveRel: p.eave - p.base,
      interior: (p.cls === "house" || p.cls === "threedecker" || p.cls === "apartment" ? 0 : 2) + ((p.row * 0.618) % 1) * 0.4,
      cx: (p.at || p.roof.box).cx, cy: (p.at || p.roof.box).cy};
    const paint = cur.col, trimCol = cur.frame;
    const footing = new THREE.Color(masonry ? "#b9a99a" : L.finish === "block" ? "#a8a39a" : "#9d978d");
    const zG = p.floor + p.ground, zBody = zG + (p.levels - 1) * p.storey;
    const shopWalls = new Set(p.shopWalls || []);
    // A tall block: a lighter stone base storey, a belt over it and piers (its shop street walls are
    // drawn as a shop row instead).
    const big = (p.cls === "apartment" || p.cls === "office" || p.cls === "workplace" || p.cls === "civic" || p.cls === "shop") && p.levels >= 4;
    const wood = L.kind === "wood";
    const accent = new THREE.Color(L.accent);
    const site = [cur.cx, cur.cy];
    p.walls.forEach((w, wi) => {
      if (p.drawn?.has(wi)) return drawnFront(p.drawn.get(wi));
      if (p.decks) return decks(p, w, wi);
      const feet = (u, z) => [u / 8, (z - p.base) / 8];
      // Each wall comes down to its own ground (fronts.mjs wallRows).
      const shop = shopWalls.has(wi), {foot, rows} = wallRows(p, w);
      // Foundation: below the lowest storey, rough and darker.
      cur.col = footing;
      if (!shop) wallQuad(get("plain:stucco"), w, 0, w.len, p.base, p.base, foot, foot, feet);
      cur.col = paint;
      const top0 = w.z0, top1 = w.z1;
      const B = w.body ? bays(w) : null;
      if (w.body && (B.n > 0 || shop) && (shop || !p.store)) { // a big store has no windows
        const {slot, inset} = B;
        const off = w.run ? w.run[0] : 0;
        const bu = u => (u - inset + off) / slot;
        // A facet of a curved run keeps its painted windows close up too: the relief draws no bays there.
        if (w.facet) [cur.cx, cur.cy] = [1e7, 1e7];
        const mask = "mask:" + L.finish + ":" + L.shape;
        // The storeys up to the floor over the first one, with plain wall in place of each window that the slope outside would cover.
        const covered = rows.flatMap(r => coveredBays(p, w, r.z)), stepped = rows.length > 1 || foot < p.floor - 0.01;
        const firstStorey = (finish, windows) => rows.forEach(({z: z0, h}) => {
          const covered = coveredBays(p, w, z0), z1 = z0 + h;
          for (let i = 0, j; i < B.n; i = j) {
            for (j = i + 1; j < B.n && covered[j] === covered[i]; j++);
            const u0 = i ? inset + slot * i : 0, u1 = j < B.n ? inset + slot * j : w.len;
            if (covered[i]) wallQuad(get("plain:" + finish), w, u0, u1, z0, z0, z1, z1, (u, z) => [u / 8.1, (z - z0) / h]);
            else wallQuad(get(windows), w, u0, u1, z0, z0, z1, z1, (u, z) => [bu(u), (z - z0) / h]);
          }
        });
        if (shop) shopRow(p, w, wi, zBody, footing);
        else {
          if (big) {
            // A base storey in a lighter stone under a tall block.
            cur.col = q.set("#d6cdbd");
            firstStorey("stucco", "mask:stucco:" + L.shape);
            cur.col = paint;
          } else if (!stepped && Math.abs(p.ground - p.storey) < 1e-6 && !covered.includes(true)) {
            // Even storeys: one quad for the whole body.
            wallQuad(get(mask), w, 0, w.len, p.floor, p.floor, zBody, zBody, (u, z) => [bu(u), (z - p.floor) / p.storey]);
          } else firstStorey(L.finish, mask);
          if (p.levels > 1 && (big || stepped || covered.includes(true) || Math.abs(p.ground - p.storey) >= 1e-6))
            wallQuad(get(mask), w, 0, w.len, zG, zG, zBody, zBody, (u, z) => [bu(u), (z - zG) / p.storey]);
          // Above the window storeys: the parapet strip of a flat roof or the gable of a pitched one.
          if (top0 > zBody + 0.02 || top1 > zBody + 0.02)
            wallQuad(get("plain:" + L.finish), w, 0, w.len, zBody, zBody, top0, top1, (u, z) => [u / 8.1, (z - zG) / p.storey]);
        }
        [cur.cx, cur.cy] = site;
        // Trim that reads from down the street: corner boards on wood, a stone belt over a tall block's
        // base and piers up its face.
        const tb = get("trim");
        if (wood && !w.facet && w.len >= 6) {
          // One board at the start of each wall; its end face shows on the wall before it.
          cur.col = trimCol;
          prism(tb, w, 0, 0.5, p.floor - 0.2, zBody, 0.12, "fs");
        }
        if (big && !shop && !w.facet) {
          cur.col = q.set("#d6cdbd");
          prism(tb, w, -0.2, w.len + 0.2, zG - 0.5, zG + 0.15, 0.6, "ftb");
          if (w.len >= 20) {
            cur.col = q.copy(paint).multiplyScalar(0.86);
            const step = 2 * slot;
            for (let u = inset + step; u < w.len - slot * 0.9; u += step) prism(tb, w, u - 0.6, u + 0.6, zG + 0.15, zBody, 0.3, "fse");
          }
        }
        cur.col = paint;
      } else {
        wallQuad(get("plain:" + L.finish), w, 0, w.len, foot, foot, top0, top1, (u, z) => [u / 8.1, (z - p.floor) / 10.5]);
        if (p.store && w.body && !w.inner && w.len > 12 && !w.facet) storeWall(w, 0, w.len, p.floor, Math.min(top0, top1), L.wall);
        if (wood && w.len >= 6) {
          cur.col = trimCol;
          prism(get("trim"), w, 0, 0.5, p.floor - 0.2, Math.min(top0, top1, zBody), 0.12, "fs");
          cur.col = paint;
        }
      }
    });
    // ---- roofs ----
    const R = p.roof, box = R.box;
    const {ax, ay, cx, cy, L: hl, W: hw} = box;
    const toWorld = (a, s) => [cx + ax * a - ay * s, cy + ay * a + ax * s];
    cur.col = q.setRGB(...L.roofTint);
    if (R.form === "gable" || R.form === "hip") {
      const rect = box.fill > 0.86;
      const rb = get("roof");
      if (R.parts) winged(p, toWorld, paint, trimCol);
      else if (rect || R.form === "hip") {
        // A rectangle with eaves: the roof planes run past the walls and drop below the eave line.
        const o = OVERHANG, ea = R.form === "hip" ? o : 0.8;
        const zAt = s => p.eave + R.rise * (1 - Math.abs(s) / hw);
        const ridge = R.form === "hip" ? Math.max(0, hl - hw) : hl + ea;
        const slopeLen = Math.hypot(hw, R.rise);
        const uvp = (a, s) => [a / 10, ((hw - Math.abs(s)) / hw) * slopeLen / 8];
        for (const side of [1, -1]) {
          const s0 = side * (hw + o), z0 = zAt(hw + o);
          const quad = [[-(hl + ea), s0], [hl + ea, s0], [ridge, 0], [-ridge, 0]];
          const P = quad.map(([a, s]) => [...toWorld(a, s), s === 0 ? p.eave + R.rise : z0]);
          const U = quad.map(([a, s]) => uvp(a, s));
          tri(rb, [P[0], P[1], P[2]], [U[0], U[1], U[2]]);
          tri(rb, [P[0], P[2], P[3]], [U[0], U[2], U[3]]);
          if (R.form === "hip") {
            // Hip ends: a triangle from the two eave corners to the ridge end.
            const e = side * (hl + o);
            const zE = p.eave - R.rise * o / hw;
            const H = [[e, -(hw + o)], [e, hw + o], [side * ridge, 0]];
            const PH = H.map(([a, s], i) => [...toWorld(a, s), i === 2 ? p.eave + R.rise : zE]);
            const UH = H.map(([a, s]) => [s / 10, ((hl + o - Math.abs(a)) / hw) * slopeLen / 8]);
            tri(rb, PH, UH);
          }
        }
        // Fascia and rake boards in the trim colour.
        cur.col = trimCol;
        const fb = get("trim");
        const zE = zAt(hw + o);
        for (const side of [1, -1]) {
          const s0 = side * (hw + o);
          const A = [...toWorld(-(hl + ea), s0), zE], B = [...toWorld(hl + ea, s0), zE];
          const A2 = [A[0], A[1], zE - 0.55], B2 = [B[0], B[1], zE - 0.55];
          tri(fb, [A2, B2, B], [[0, 0], [1, 0], [1, 1]]);
          tri(fb, [A2, B, A], [[0, 0], [1, 1], [0, 1]]);
          if (R.form === "gable")
            for (const end of [1, -1]) {
              const a = end * (hl + ea);
              const E = [...toWorld(a, s0), zE], F = [...toWorld(a, 0), p.eave + R.rise];
              tri(fb, [[E[0], E[1], E[2] - 0.5], [F[0], F[1], F[2] - 0.5], F], [[0, 0], [1, 0], [1, 1]]);
              tri(fb, [[E[0], E[1], E[2] - 0.5], F, E], [[0, 0], [1, 1], [0, 1]]);
            }
        }
        cur.col = paint;
      } else {
        // An irregular outline: two planes over the outline pushed out by the eave overhang (each point
        // where the outline crosses the ridge slides along the ridge), with a fascia or rake board on
        // every roof edge.
        const ring = p.rings.find(r => r.main);
        const side = ([x, y]) => -(x - cx) * ay + (y - cy) * ax;
        const zOf = pt => p.eave + R.rise * (1 - Math.abs(side(pt)) / hw);
        const pts = ring.pts, n = pts.length, o = OVERHANG;
        const out = pts.map((P, i) => {
          const A = pts[(i + n - 1) % n], B = pts[(i + 1) % n];
          const l1 = Math.hypot(P[0] - A[0], P[1] - A[1]) || 1, l2 = Math.hypot(B[0] - P[0], B[1] - P[1]) || 1;
          const n1 = [(P[1] - A[1]) / l1, -(P[0] - A[0]) / l1], n2 = [(B[1] - P[1]) / l2, -(B[0] - P[0]) / l2];
          const k = o / Math.max(0.35, 1 + n1[0] * n2[0] + n1[1] * n2[1]);
          let Q = [P[0] + (n1[0] + n2[0]) * k, P[1] + (n1[1] + n2[1]) * k];
          if (Math.abs(side(P)) < 0.06) {
            // Back onto the ridge line, along the ridge.
            const d = side(Q);
            Q = [Q[0] + ay * d, Q[1] - ax * d];
          }
          return Q;
        });
        for (const sgn of [1, -1]) {
          const half = out.filter((Q, i) => sgn * side(pts[i]) >= -0.06);
          if (half.length < 3) continue;
          poly2(rb, half, pt => zOf(pt), P => [(P[0] - cx) * ax / 10 + (P[1] - cy) * ay / 10, side(P) / 8]);
        }
        cur.col = trimCol;
        const fb = get("trim");
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n;
          if (Math.abs(side(pts[i])) < 0.06 && Math.abs(side(pts[j])) < 0.06) continue;
          if (side(pts[i]) * side(pts[j]) < -0.01) continue;
          const A = [...out[i], zOf(out[i])], B = [...out[j], zOf(out[j])];
          const A2 = [A[0], A[1], A[2] - 0.55], B2 = [B[0], B[1], B[2] - 0.55];
          tri(fb, [A2, B2, B], [[0, 0], [1, 0], [1, 1]]);
          tri(fb, [A2, B, A], [[0, 0], [1, 1], [0, 1]]);
        }
        cur.col = paint;
      }
    } else {
      // Flat roof: a membrane on every outline at the top of the walls.
      const fb = get("flat");
      cur.col = q.setRGB(...L.flatTint);
      for (const r of p.rings) poly2(fb, r.pts, () => p.top - 0.05, P => [P[0] / 12, P[1] / 12]);
      cur.col = paint;
      // Cornice: a projecting band around the main outline for flat-roofed blocks and three-deckers; a
      // deeper one with a frieze under it on shops, offices and tall blocks.
      if (p.cls !== "outbuilding" && p.cls !== "industrial" && p.top - p.floor > 12) {
        const cb = get("trim");
        const ring = p.rings.find(r => r.main);
        const heavy = COMMERCIAL.has(p.cls) || p.cls === "apartment" || p.cls === "civic" || p.cls === "workplace" || big;
        const deep = heavy ? 1.5 : p.cls === "threedecker" ? 1.3 : 0.85;
        const z0 = p.top - (heavy ? 1.0 : p.cls === "threedecker" ? 1.5 : 1.1), z1 = p.top + 0.35;
        const capCol = masonry ? new THREE.Color("#d8cfbf") : trimCol.clone();
        for (const [wi, w] of p.walls.entries()) {
          if (!w.body && w.len < 2) continue;
          if (w.ring !== p.rings.indexOf(ring) || shopWalls.has(wi) || p.drawn?.has(wi)) continue;
          const ext = w.facet ? 0.05 : deep;
          cur.col = capCol;
          prism(cb, w, -ext, w.len + ext, z0, z1, deep, w.facet || !heavy ? "ftb" : "ftbse");
          if (heavy) {
            // Frieze and a moulding under the cap.
            prism(cb, w, -0.3, w.len + 0.3, z0 - 0.35, z0, deep * 0.55, "fb");
            cur.col = q.copy(paint).multiplyScalar(masonry ? 0.8 : 0.92);
            prism(cb, w, 0, w.len, z0 - 1.15, z0 - 0.35, 0.18, "fb");
          }
        }
        cur.col = paint;
      }
    }
  }
  k = plans.length;
  const group = new THREE.Group();
  group.name = "fronts " + name;
  for (const [key, b] of buckets) {
    if (!b.tris) continue;
    while (b.starts.length < plans.length) b.starts.push(b.tris);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(b.pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(b.uv, 2));
    g.setAttribute("color", new THREE.Float32BufferAttribute(b.col, 3));
    g.setAttribute("wallBase", new THREE.Float32BufferAttribute(b.wb, 1));
    g.setAttribute("wallInfo", new THREE.Float32BufferAttribute(b.wi, 2));
    if (key.startsWith("mask:")) {
      g.setAttribute("framePaint", new THREE.Float32BufferAttribute(b.fp, 3));
      g.setAttribute("site", new THREE.Float32BufferAttribute(b.site, 2));
    }
    g.computeVertexNormals();
    g.computeBoundingSphere();
    const [kind, finish, shape] = key.split(":");
    const material = kind === "mask" ? mats.masked(finish, shape) : kind === "plain" ? mats.plain(finish) :
      kind === "roof" ? mats.roof : kind === "flat" ? mats.flat : mats.trim;
    const mesh = new THREE.Mesh(g, material);
    mesh.name = "fronts " + key + " " + name;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.userData = {kind: "structures", source: "MassGIS", starts: b.starts, records,
      illustration: kind === "roof" || kind === "flat" ? "roof form and cover" :
        kind === "trim" ? "eaves, rakes and cornices" : "wall finish, paint and painted windows"};
    group.add(mesh);
  }
  return group;
}

export {doorBay};
