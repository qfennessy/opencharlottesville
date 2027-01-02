// Street furniture meshes for the Medford Walk: traffic signals (viewer/furniture.js), street lamps and
// utility poles with their wires, street-name blades and bus stop poles. All of it is illustration;
// every mesh carries userData.illustration. Feet; world x east, y up, z south.
import {drawFurniture} from "../../../viewer/furniture.js";
import {LIFE_ILLUSTRATIONS, bladeName, signalPhase} from "./life-streets.mjs";

const LUMINOUS = [0xff3823, 0xffc50a, 0x12ff98], DIM = [0x451d1b, 0x493617, 0x0d3731];
const ASPECT = ["red", "yellow", "green"];

/** Concatenate non-indexed geometries that share position, normal and colour attributes. */
function mergeGeometries(THREE, parts) {
  const names = Object.keys(parts[0].attributes);
  const total = parts.reduce((n, g) => n + g.attributes.position.count, 0);
  const out = new THREE.BufferGeometry();
  for (const name of names) {
    const size = parts[0].attributes[name].itemSize, a = new Float32Array(total * size);
    let o = 0;
    for (const g of parts) {
      const src = g.attributes[name];
      a.set(src.array.subarray(0, src.count * size), o);
      o += src.count * size;
    }
    out.setAttribute(name, new THREE.BufferAttribute(a, size));
  }
  for (const g of parts) g.dispose();
  return out;
}

function label(o, what) {
  o.traverse(x => {
    x.userData.illustration = what;
    x.raycast = () => {};
  });
  return o;
}

/** Vertex colour a geometry and drop its uv so parts merge. */
function paint(THREE, g, hex) {
  const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  g.setAttribute("color", new THREE.BufferAttribute(a, 3));
  g.deleteAttribute("uv");
  return g.index ? g.toNonIndexed() : g;
}

/** A tapered rod from point a to point b ([x, height, z] local), radius r0 at a and r1 at b. */
function rod(THREE, a, b, r0, r1, hex, sides = 8) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), len = d.length();
  const g = new THREE.CylinderGeometry(r1, r0, len, sides, 1);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  g.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2);
  return paint(THREE, g, hex);
}
function block(THREE, [x, y, z], [w, h, d], hex, ry = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (ry) g.rotateY(ry);
  g.translate(x, y, z);
  return paint(THREE, g, hex);
}
function blob(THREE, [x, y, z], [rx, ry, rz], hex, seg = 10) {
  const g = new THREE.SphereGeometry(1, seg, Math.max(4, seg >> 1));
  g.scale(rx, ry, rz);
  g.translate(x, y, z);
  return paint(THREE, g, hex);
}

/**
 * Lamp models with the pole at the origin, the arm reaching along local +x toward the street.
 * "davit": a grey steel pole with a rising arm and an LED cobra head, as on Medford's main streets.
 * "post": a short black post with a lantern, on the Downtown Mall (mall.mjs) and the Corner.
 * "utility": a creosoted wooden pole with a crossarm, insulators and a cobra-head lamp on a short arm.
 * Returns {geometry, head: [x, y, z] of the lamp lens, wire: heights of the wire attachments}.
 */
export function lampModel(THREE, kind, detail = true) {
  const parts = [], s = detail ? 10 : 6;
  if (kind === "davit") {
    const steel = 0x5f686b, light = 0x9aa3a4;
    parts.push(rod(THREE, [0, 0, 0], [0, 0.9, 0], 0.62, 0.55, 0x8a8f8c, s));
    parts.push(rod(THREE, [0, 0.9, 0], [0, 26, 0], 0.36, 0.2, steel, s));
    parts.push(rod(THREE, [0, 24.6, 0], [3.2, 26.1, 0], 0.12, 0.11, steel, 6));
    parts.push(rod(THREE, [3.2, 26.1, 0], [7.2, 26.4, 0], 0.11, 0.1, steel, 6));
    parts.push(blob(THREE, [8.2, 26.35, 0], [1.6, 0.36, 0.72], light, s));
    parts.push(blob(THREE, [8.25, 26.12, 0], [1.25, 0.1, 0.52], 0xfff3d2, s));
    if (detail) for (const h of [0.95, 12, 21]) parts.push(rod(THREE, [0, h, 0], [0, h + 0.18, 0], 0.42, 0.4, light, s));
    return {geometry: mergeGeometries(THREE, parts), head: [8.25, 26, 0], wire: null};
  }
  if (kind === "post") {
    // A short black post with a glass lantern, for the Downtown Mall.
    const iron = 0x23282a, glass = 0xfff0cc;
    parts.push(rod(THREE, [0, 0, 0], [0, 0.5, 0], 0.62, 0.55, iron, s), rod(THREE, [0, 0.5, 0], [0, 2.3, 0], 0.42, 0.24, iron, s));
    parts.push(rod(THREE, [0, 2.3, 0], [0, 10.4, 0], 0.19, 0.14, iron, s), rod(THREE, [0, 10.4, 0], [0, 10.75, 0], 0.2, 0.46, iron, s));
    parts.push(rod(THREE, [0, 10.75, 0], [0, 12.2, 0], 0.42, 0.68, glass, s), rod(THREE, [0, 12.2, 0], [0, 12.85, 0], 0.84, 0.16, iron, s));
    parts.push(blob(THREE, [0, 12.95, 0], [0.14, 0.22, 0.14], iron, 6));
    if (detail) {
      for (const h of [2.3, 9.9]) parts.push(rod(THREE, [0, h, 0], [0, h + 0.16, 0], 0.29, 0.29, iron, s));
      for (let k = 0; k < 4; k++) {
        const c = Math.cos(k * Math.PI / 2 + 0.785), z = Math.sin(k * Math.PI / 2 + 0.785);
        parts.push(rod(THREE, [c * 0.43, 10.75, z * 0.43], [c * 0.69, 12.2, z * 0.69], 0.045, 0.045, iron, 4));
      }
    }
    return {geometry: mergeGeometries(THREE, parts), head: [0, 11.8, 0], wire: null};
  }
  // Utility pole: weathered wood, crossarm across the street, three insulators, a cobra arm.
  const wood = 0x6e5a46, dark = 0x3c3a36, porcelain = 0xc9cfc8, grey = 0x8e9799;
  parts.push(rod(THREE, [0, 0, 0], [0, 33, 0], 0.55, 0.38, wood, s));
  // The crossarm runs across the street (local x), carrying the wires along it.
  parts.push(block(THREE, [0, 30.4, 0.35], [8.2, 0.45, 0.42], 0x5d4c3b));
  for (const x of [-3.6, 0, 3.6]) parts.push(rod(THREE, [x, 30.62, 0.35], [x, 31.25, 0.35], 0.13, 0.09, porcelain, 6));
  for (const d of [-1, 1]) parts.push(rod(THREE, [0, 28.6, 0.3], [d * 2.4, 30.2, 0.3], 0.05, 0.05, grey, 4));
  // A transformer can on some poles is chosen by the caller (variant); the low telecom cable band:
  parts.push(rod(THREE, [-0.1, 22, 0], [-0.1, 22.6, 0], 0.62, 0.62, dark, s));
  // Cobra-head lamp on a short upswept arm, facing the street.
  parts.push(rod(THREE, [0.3, 25.2, 0], [3.5, 26.2, 0], 0.09, 0.08, grey, 6));
  parts.push(rod(THREE, [3.5, 26.2, 0], [5.4, 26.3, 0], 0.08, 0.08, grey, 6));
  parts.push(blob(THREE, [6.2, 26.25, 0], [1.3, 0.32, 0.6], 0xa9b0b1, s));
  parts.push(blob(THREE, [6.25, 26.05, 0], [1.0, 0.08, 0.44], 0xfff3d2, s));
  if (detail) for (const h of [8, 8.4]) parts.push(rod(THREE, [0, h, 0], [0, h + 0.12, 0], 0.6, 0.6, 0xb7b2a2, s));
  return {geometry: mergeGeometries(THREE, parts), head: [6.25, 26, 0], wire: [30.9, 22.3]};
}

const lampCache = new Map();
function lampGeometry(THREE, kind, detail) {
  const key = kind + detail;
  if (!lampCache.has(key)) lampCache.set(key, lampModel(THREE, kind, detail));
  return lampCache.get(key);
}

let solidMat = null, lambert = null;
function solid(THREE) {
  if (!solidMat) {
    solidMat = new THREE.MeshLambertMaterial();
    solidMat.userData.shared = true;
  }
  return solidMat;
}
export function vertexLambert(THREE) {
  if (!lambert) {
    lambert = new THREE.MeshLambertMaterial({vertexColors: true});
    lambert.userData.shared = true;
  }
  return lambert;
}

/**
 * Lamps of one tile: an instanced mesh for each kind, sagging wires from each utility pole to the next
 * along its side of the street, and, lit at dusk, a glow on each lamp head with a pool of light under
 * it. `ground(x, y)` is the drawn surface height; `around(x0, y0, x1, y1)` lists the lamps of the
 * neighbouring tiles too, so wires run on across tile edges. A wooden pole with no neighbour to wire to
 * is drawn as a steel lamp standard: a pole with a crossarm and no wires looks unfinished.
 */
export function lampMeshes(THREE, lamps, ground, phone = false, around = null, land = ground) {
  if (!lamps.length) return null;
  const group = new THREE.Group();
  group.name = "street lamps";
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
  // The next pole along: ahead along the kerb (t = (-v, u)), on the same side, 30 to 160 ft on.
  const poles = (around ? around(Math.min(...lamps.map(l => l.x)) - 170, Math.min(...lamps.map(l => l.y)) - 170,
    Math.max(...lamps.map(l => l.x)) + 170, Math.max(...lamps.map(l => l.y)) + 170) : lamps).filter(l => l.kind === "utility");
  const next = (a, sign) => {
    let best = null, bd = Infinity;
    for (const b of poles) {
      if (b === a || b.u * a.u + b.v * a.v < 0.7) continue;
      const dx = b.x - a.x, dy = b.y - a.y, fwd = sign * (dx * -a.v + dy * a.u), lat = Math.abs(dx * a.u + dy * a.v);
      if (fwd >= 30 && fwd <= 160 && lat < 14 && fwd < bd) {
        bd = fwd;
        best = b;
      }
    }
    return best;
  };
  const kindOf = l => (l.kind === "utility" && !next(l, 1) && !next(l, -1) ? "davit" : l.kind);
  const kinds = lamps.map(kindOf);
  const heads = [];
  for (const kind of ["davit", "post", "utility"]) {
    const list = lamps.filter((l, i) => kinds[i] === kind);
    if (!list.length) continue;
    const model = lampGeometry(THREE, kind, !phone);
    const mesh = new THREE.InstancedMesh(model.geometry.clone(), vertexLambert(THREE), list.length);
    list.forEach((l, i) => {
      const z = ground(l.x, l.y) + 0.25;
      q.setFromAxisAngle(up, Math.atan2(l.v, l.u));
      mesh.setMatrixAt(i, m.compose(p.set(l.x, z, -l.y), q, one));
      heads.push([l.x + l.u * model.head[0], l.y + l.v * model.head[0], z + model.head[1], kind === "post" ? 15 : 30]);
    });
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = kind === "utility" ? "utility poles" : "street lamps";
    mesh.computeBoundingSphere();
    group.add(mesh);
    if (kind === "post") {
      // The lantern's glass, lit from dusk.
      const lit = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.72, 0.46, 1.42, 10), lanternMaterial(THREE), list.length);
      list.forEach((l, i) => lit.setMatrixAt(i, m.makeTranslation(l.x, ground(l.x, l.y) + 11.725, -l.y)));
      lit.name = "lit lanterns";
      lit.computeBoundingSphere();
      group.add(lit);
    }
    if (kind !== "utility") continue;
    // Wires: the primary on the crossarm and the lower telecom cable, from each pole to the next.
    const pos = [];
    for (const a of list) {
      const b = next(a, 1);
      if (!b) continue;
      const za = ground(a.x, a.y) + 0.25, zb = ground(b.x, b.y) + 0.25;
      // Three conductors on the crossarm and the lower telecom cable, offset across the street.
      for (const [h, across, sag] of [[31.2, 3.6, 1.6], [31.2, -3.6, 1.6], [31.2, 0, 1.4], [22.3, -0.6, 2.2]]) {
        const pts = [];
        for (let i = 0; i <= 6; i++) {
          const t = i / 6;
          const x = a.x + (b.x - a.x) * t + (a.u + (b.u - a.u) * t) * across;
          const y = a.y + (b.y - a.y) * t + (a.v + (b.v - a.v) * t) * across;
          pts.push([x, za + (zb - za) * t + h - sag * 4 * t * (1 - t), y]);
        }
        for (let i = 1; i < pts.length; i++) pos.push(pts[i - 1][0], pts[i - 1][1], -pts[i - 1][2], pts[i][0], pts[i][1], -pts[i][2]);
      }
    }
    if (pos.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      const wires = new THREE.LineSegments(g, new THREE.LineBasicMaterial({color: 0x2c2d2e, transparent: true, opacity: 0.75}));
      wires.name = "overhead wires";
      group.add(wires);
    }
  }
  // Lit at dusk: a glow on the lens and a pool of warm light on the ground under it.
  const gp = new THREE.BufferGeometry(), at = [], col = [];
  for (const [x, y, z] of heads) {
    at.push(x, z - 0.35, -y);
    col.push(1, 0.82, 0.55);
  }
  gp.setAttribute("position", new THREE.Float32BufferAttribute(at, 3));
  gp.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  const glow = new THREE.Points(gp, nightMaterial(glowMaterial(THREE, 5.5)));
  glow.name = "lamp glow";
  glow.frustumCulled = false;
  group.add(glow);
  // On a bridge the light lies level on the deck, and elsewhere on the ground (`land`).
  const raised = heads.filter(([x, y]) => ground(x, y) > land(x, y) + 0.5);
  group.add(lightPools(THREE, heads.filter(h => !raised.includes(h)), land), ...raised.map(h => lightPools(THREE, [h], () => ground(h[0], h[1]))));
  return label(group, LIFE_ILLUSTRATIONS.lamps);
}

/**
 * The signals of one intersection, drawn by viewer/furniture.js (its detailed mast-arm heads, push
 * buttons and pedestrian displays) at the approach posts from signalPlan. Returns {group, set(t)} where
 * set(t) lights the heads for time t in seconds.
 */
export function signalMeshes(THREE, s, ground, phone = false) {
  const group = new THREE.Group();
  group.name = "traffic signals";
  const base = ground(s.x, s.y);
  const objects = s.approaches.map((a, k) => ["signal", a.head[0] * 10, a.head[1] * 10,
    [k + 1, a.post[0] * 10, a.post[1] * 10, Math.atan2(a.d[1], a.d[0]), true, bladeName(a.cross)], k]);
  // The shared furniture's crossing icons are fixed (Cambridge's avenue lights there are fixed): Medford's
  // change with the phase, so the shared ones are left off ("main" not green) and drawn below.
  drawFurniture(group, objects, s.x, s.y, {solid: {mat: solid(THREE)}}, {avenue: true, mobile: phone, main: "phased"});
  const icons = crossingIcons(THREE, s.approaches);
  if (icons) group.add(icons.walk, icons.hand);
  group.position.y = base + 0.2;
  let lenses = null;
  const blades = [];
  group.children.forEach(c => {
    c.name = c.name.replace(/^Mass Ave /, "Signal ");
    if (c.name.endsWith("lenses")) lenses = c;
    if (c.name === "Illustrative street name") blades.push(c);
    if (c.material === solidMat) c.material = solid(THREE);
  });
  // A blade is lettered on both faces: the shared furniture letters only the face toward its approach,
  // which leaves a blank slab to traffic the other way.
  for (const b of blades) {
    const back = b.clone();
    back.rotation.y += Math.PI;
    back.position.x -= Math.sin(b.rotation.y) * 0.14;
    back.position.z -= Math.cos(b.rotation.y) * 0.14;
    group.add(back);
  }
  // Each approach adds six lenses in order: three on the mast arm head, three on the post head.
  const groups = [];
  s.approaches.forEach(a => {
    for (let i = 0; i < 6; i++) groups.push([a.group, i % 3]);
  });
  // A soft glow on each lit lens and pedestrian display, seen only from in front of it, so a head
  // reads as lit from down the block. Additive points: a dark one adds nothing.
  const glowAt = [], glowDir = [];
  if (lenses && lenses.count === groups.length) {
    const m = new THREE.Matrix4(), p = new THREE.Vector3();
    for (let k = 0; k < lenses.count; k++) {
      lenses.getMatrixAt(k, m);
      p.setFromMatrixPosition(m);
      const d = s.approaches[Math.floor(k / 6)].d;
      glowAt.push(p.x + d[0] * 0.5, p.y, p.z - d[1] * 0.5);
      glowDir.push(d);
    }
  }
  const walkAt = glowAt.length / 3;
  for (const a of s.approaches) {
    glowAt.push(a.post[0] + a.d[0] * 1.1, 7.6, -(a.post[1] + a.d[1] * 1.1));
    glowDir.push(a.d);
  }
  let glow = null;
  if (glowAt.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(glowAt), 3));
    g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(glowAt.length), 3));
    glow = new THREE.Points(g, glowMaterial(THREE, phone ? 3 : 2.4));
    glow.name = "signal glow";
    glow.frustumCulled = false;
    group.add(glow);
  }
  const offset = (s.x * 7.3 + s.y * 3.1) % 56;
  let last = "";
  const color = new THREE.Color();
  // set(t, x, y): light the heads for time t seconds, as seen from (x, y) in feet.
  function set(t, x = s.x, y = s.y) {
    if (!lenses || lenses.count !== groups.length) return;
    const p0 = signalPhase(0, t, offset), p1 = signalPhase(1, t, offset);
    const front = s.approaches.map(a => ((x - a.post[0]) * a.d[0] + (y - a.post[1]) * a.d[1] > 0 ? 1 : 0)).join("");
    const key = p0 + p1 + front;
    if (key === last) return;
    last = key;
    const col = glow && glow.geometry.attributes.color;
    groups.forEach(([g, i], k) => {
      const on = ASPECT[i] === signalPhase(g, t, offset);
      lenses.setColorAt(k, color.set(on ? LUMINOUS[i] : DIM[i]));
      if (col) {
        if (on && front[Math.floor(k / 6)] === "1") color.set(LUMINOUS[i]).multiplyScalar(0.9);
        else color.setRGB(0, 0, 0);
        col.setXYZ(k, color.r, color.g, color.b);
      }
    });
    lenses.instanceColor.needsUpdate = true;
    if (col) {
      // Walk (white) while the street the crossing runs beside has green, the hand (orange) otherwise.
      if (icons) icons.show(s.approaches.map(a => signalPhase(a.group, t, offset) === "green"));
      s.approaches.forEach((a, k) => {
        if (front[k] !== "1") color.setRGB(0, 0, 0);
        else if (signalPhase(a.group, t, offset) === "green") color.setHex(0xfff3d6).multiplyScalar(0.75);
        else color.setHex(0xff6a1a).multiplyScalar(0.8);
        col.setXYZ(walkAt + k, color.r, color.g, color.b);
      });
      col.needsUpdate = true;
    }
  }
  set(0);
  return {group: label(group, LIFE_ILLUSTRATIONS.signals), set, offset};
}

// The pedestrian display's face: a white walking figure or an orange raised hand, one quad per approach on
// the front of the display (7.6 ft up, facing the approach's direction d), shown by the phase.
let iconTex = null;
function iconTextures(THREE) {
  if (iconTex) return iconTex;
  const draw = paint => {
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const g = c.getContext("2d");
    paint(g);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  iconTex = {
    walk: draw(g => {
      g.strokeStyle = g.fillStyle = "#fff7dd";
      g.lineCap = "round";
      g.lineWidth = 6;
      g.beginPath(); g.arc(34, 12, 6, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.moveTo(32, 21); g.lineTo(29, 38); // body
      g.moveTo(31, 24); g.lineTo(21, 32); g.moveTo(31, 24); g.lineTo(41, 31); // arms
      g.moveTo(29, 38); g.lineTo(20, 56); g.moveTo(29, 38); g.lineTo(39, 56); // legs
      g.stroke();
    }),
    hand: draw(g => {
      g.fillStyle = "#ff5e17";
      g.beginPath(); g.roundRect(18, 30, 28, 26, 6); g.fill(); // palm
      for (const [x, top] of [[20, 14], [27, 9], [34, 9], [41, 13]]) { g.beginPath(); g.roundRect(x - 3, top, 6, 34 - top, 3); g.fill(); }
      g.beginPath(); g.roundRect(8, 30, 14, 6, 3); g.fill(); // thumb
    }),
  };
  return iconTex;
}
function crossingIcons(THREE, approaches) {
  if (typeof document === "undefined" || !approaches.length) return null;
  const tex = iconTextures(THREE), geo = new THREE.PlaneGeometry(0.95, 0.95);
  const make = (map, name) => {
    const m = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({map, transparent: true, toneMapped: false, depthWrite: false}), approaches.length);
    m.name = name;
    m.frustumCulled = false;
    return m;
  };
  const walk = make(tex.walk, "crossing walk icons"), hand = make(tex.hand, "crossing hand icons");
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1), none = new THREE.Vector3(0, 0, 0);
  const place = (k, on) => {
    const a = approaches[k];
    q.setFromAxisAngle(up, Math.atan2(a.d[0], -a.d[1]));
    p.set(a.post[0] + a.d[0] * 0.87, 7.6, -(a.post[1] + a.d[1] * 0.87));
    return m.compose(p, q, on ? one : none);
  };
  const shown = [];
  function show(green) {
    if (green.join() === shown.join()) return;
    green.forEach((g, k) => {
      walk.setMatrixAt(k, place(k, g));
      hand.setMatrixAt(k, place(k, !g));
      shown[k] = g;
    });
    shown.length = green.length;
    walk.instanceMatrix.needsUpdate = hand.instanceMatrix.needsUpdate = true;
  }
  show(approaches.map(() => false));
  return {walk, hand, show};
}

let glowTex = null;
const glowMats = new Map();
/** Additive point materials for glows (signals, lamps, vehicle lights): a soft round spot `size` ft across. */
function glowMaterial(THREE, size) {
  if (!glowTex) {
    const n = 64, data = new Uint8Array(n * n * 4);
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const r = Math.hypot(i - n / 2 + 0.5, j - n / 2 + 0.5) / (n / 2);
        const v = Math.max(0, 1 - r);
        const a = Math.round(255 * Math.min(1, v * v * 1.6 + (r < 0.25 ? 0.6 : 0)));
        data.set([a, a, a, 255], (j * n + i) * 4);
      }
    glowTex = new THREE.DataTexture(data, n, n);
    glowTex.needsUpdate = true;
  }
  if (!glowMats.has(size)) {
    const m = new THREE.PointsMaterial({size, map: glowTex, vertexColors: true, transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true, fog: false});
    m.userData.shared = true;
    glowMats.set(size, m);
  }
  return glowMats.get(size);
}

// Dusk and night (the Light menu's blue hour): lamps light, with a pool of light under each, and
// vehicles show head and tail lights. One switch for the shared materials.
const nightMats = [];
let night = false;
export function setNight(on) {
  night = !!on;
  for (const m of nightMats) m.visible = night;
}
function nightMaterial(m) {
  if (!nightMats.includes(m)) nightMats.push(m);
  m.visible = night;
  return m;
}

let lanternMat = null;
export function lanternMaterial(THREE) {
  if (lanternMat) return lanternMat;
  lanternMat = new THREE.MeshBasicMaterial({color: 0xffd48a});
  lanternMat.userData.shared = true;
  return nightMaterial(lanternMat);
}

/**
 * The pools of light under the lamps, as one mesh that lies on the ground: heads are [x, y, height, radius (30 ft if none)].
 * A flat disc would cut into a slope on one side and stand out of it on the other, with a sharp edge where it does.
 * The last argument: the finest posts of the drawn ground, a corner and the feet between two of them (every post of ours is at a multiple of 25). With its points on those posts and
 * each square split as the ground splits it, the light lies in the same planes as the ground, on the steepest bank too. A square with finer posts of its
 * own (`parts` of terrainOf's surface) is cut into the same small squares.
 */
export function lightPools(THREE, heads, ground, {west = 0, north = 0, step = 25} = {}) {
  const pos = [], uv = [], index = [], LIFT = 0.5; // feet over the ground, as a sidewalk stands a little over it
  for (const [x, y, , R = 30] of heads) {
    const at = new Map(), px = i => west + i * step, py = j => north + j * step;
    const piece = (i, j, s) => { // a square, or a small one with s of the side
      const near = Math.hypot(Math.max(px(i) - x, 0, x - px(i + s)), Math.max(py(j) - y, 0, y - py(j + s)));
      if (near >= R) return; // past the rim, where the light has gone
      const a = point(i, j), b = point(i + s, j), c = point(i + s, j + s), d = point(i, j + s), h = k => pos[3 * k + 1];
      const middle = ground(px(i + s / 2), py(j + s / 2)) + LIFT;
      if (Math.abs((h(a) + h(c)) / 2 - middle) <= Math.abs((h(b) + h(d)) / 2 - middle) + 1e-6) index.push(a, b, c, a, c, d);
      else index.push(a, b, d, b, c, d);
    };
    const point = (i, j) => {
      const k = Math.round(i * 100) + "," + Math.round(j * 100);
      if (!at.has(k)) {
        at.set(k, pos.length / 3);
        pos.push(px(i), ground(px(i), py(j)) + LIFT, -py(j));
        uv.push(0.5 + (px(i) - x) / (2 * R), 0.5 + (py(j) - y) / (2 * R));
      }
      return at.get(k);
    };
    for (let i = Math.floor((x - R - west) / step); px(i) < x + R; i++) for (let j = Math.floor((y - R - north) / step); py(j) < y + R; j++) {
      const n = ground.parts?.(px(i + 0.5), py(j + 0.5)) || 1;
      for (let q = 0; q < n; q++) for (let p = 0; p < n; p++) piece(i + p / n, j + q / n, 1 / n);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  const pools = new THREE.Mesh(g, poolMaterial(THREE));
  pools.name = "lamp light pools";
  pools.renderOrder = 2;
  return pools;
}

let poolMat = null;
/** The light pool under a lamp: a warm additive disc on the ground, brightest under the head. */
function poolMaterial(THREE) {
  if (poolMat) return poolMat;
  const n = 64, data = new Uint8Array(n * n * 4);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const r = Math.hypot(i - n / 2 + 0.5, j - n / 2 + 0.5) / (n / 2);
      const v = Math.max(0, 1 - r * r);
      const a = Math.round(255 * v * v);
      data.set([a, a, a, 255], (j * n + i) * 4);
    }
  const tex = new THREE.DataTexture(data, n, n);
  tex.needsUpdate = true;
  poolMat = new THREE.MeshBasicMaterial({map: tex, color: 0x6b5232, transparent: true, blending: THREE.AdditiveBlending,
    depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4});
  poolMat.userData.shared = true;
  return nightMaterial(poolMat);
}

/**
 * Head and tail lights for a vehicle actor (front toward local -z): a Points child, lit at dusk only.
 * `len` and `width` in feet.
 */
export function vehicleLights(THREE, len, width, height = 2.4) {
  const half = len / 2 - 0.2, side = width / 2 - 0.7;
  const pos = [], col = [];
  for (const x of [-side, side]) {
    pos.push(x, height, -half);
    col.push(0.95, 0.9, 0.75);
    pos.push(x, height + 0.4, half);
    col.push(0.9, 0.08, 0.04);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  const p = new THREE.Points(g, nightMaterial(glowMaterial(THREE, 1.9)));
  p.name = "vehicle lights";
  p.frustumCulled = false;
  return p;
}

let busPanes = null, busPaneMat = null;
/** A CAT bus after dark: its lit windows (the panes of viewer/fleet-detail.mjs busGeometry) and its head and tail lights. */
export function busLights(THREE) {
  if (!busPanes) {
    const pos = [];
    for (const side of [-1, 1])
      for (const [z, w] of side < 0 ? [[-13.42, 4.6], [-8.72, 4.3], [-0.17, 4.25], [4.32, 4.26], [8.83, 4.25], [13.1, 3.8]] : Array.from({length: 8}, (_, i) => [-13.48 + i * 4.32, 4.09])) {
        const x = side * 4.34, a = z - w * 0.42, b = z + w * 0.45, lo = 5, hi = 8.4;
        pos.push(x, lo, a, x, lo, b, x, hi, b, x, lo, a, x, hi, b, x, hi, a);
      }
    busPanes = new THREE.BufferGeometry();
    busPanes.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    busPaneMat = new THREE.MeshBasicMaterial({color: 0xb79a66, side: THREE.DoubleSide});
    busPaneMat.userData.shared = true;
  }
  const g = new THREE.Group(), panes = new THREE.Mesh(busPanes, nightMaterial(busPaneMat)), lamps = vehicleLights(THREE, 40.4, 8.4, 2.66);
  panes.userData.keep = lamps.userData.keep = g.userData.keep = true;
  lamps.rotation.y = Math.PI; // the bus model faces +z
  g.add(panes, lamps);
  g.name = "bus lights";
  return g;
}

/** A canvas atlas of street-name labels: {texture, uv(name) -> [u0, v0, u1, v1]}. */
function nameAtlas(THREE, names, colors = {bg: "#1f6b45", fg: "#ffffff"}) {
  const list = [...new Set(names)];
  const cols = 2, w = 512, h = 72, rows = Math.max(1, Math.ceil(list.length / cols));
  const canvas = document.createElement("canvas");
  canvas.width = cols * w;
  canvas.height = rows * h;
  const c = canvas.getContext("2d");
  const at = new Map();
  list.forEach((n, i) => {
    const x = (i % cols) * w, y = Math.floor(i / cols) * h;
    c.fillStyle = colors.bg;
    c.fillRect(x, y, w, h);
    c.strokeStyle = colors.fg;
    c.lineWidth = 3;
    c.strokeRect(x + 5, y + 5, w - 10, h - 10);
    c.fillStyle = colors.fg;
    c.font = "bold 46px Arial, Helvetica, sans-serif";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(n, x + w / 2, y + h / 2 + 2, w - 30);
    at.set(n, [x / canvas.width, 1 - (y + h) / canvas.height, (x + w) / canvas.width, 1 - y / canvas.height]);
  });
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return {texture, uv: n => at.get(n)};
}

/**
 * Street-name blades at junctions: a steel post with two crossed green blades, one along each street,
 * lettered on both faces. One mesh for the blades of a tile (an atlas texture), one for the posts.
 */
export function nameMeshes(THREE, names, ground) {
  if (!names.length || typeof document === "undefined") return null;
  const atlas = nameAtlas(THREE, names.flatMap(n => n.names.map(bladeName)));
  const pos = [], uv = [], nor = [];
  const posts = [];
  const L = 3.0, H = 0.5, T = 0.05;
  for (const n of names) {
    const z0 = ground(n.x, n.y) + 0.3;
    posts.push(rod(THREE, [n.x, z0, -n.y], [n.x, z0 + 10.6, -n.y], 0.1, 0.09, 0x6f7678, 6));
    n.names.forEach((name, k) => {
      const [dx, dy] = n.dirs[k], h = z0 + 9.6 + k * 0.56;
      const [u0, v0, u1, v1] = atlas.uv(bladeName(name));
      // The blade runs along its street: centred on the post, from -L/2 to +L/2.
      const ex = dx * L / 2, ey = dy * L / 2, nx = -dy, ny = dx;
      for (const side of [1, -1]) {
        const ox = nx * T * side, oy = ny * T * side;
        // Corners in world (x, y, z): a = start bottom, b = end bottom, c = end top, d = start top.
        const sx = side === 1 ? -1 : 1; // keep the text reading left to right from either face
        const A = [n.x - ex * sx + ox, h - H / 2, -(n.y - ey * sx + oy)], B = [n.x + ex * sx + ox, h - H / 2, -(n.y + ey * sx + oy)];
        const C = [B[0], h + H / 2, B[2]], D = [A[0], h + H / 2, A[2]];
        pos.push(...A, ...B, ...C, ...A, ...C, ...D);
        uv.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1);
        for (let i = 0; i < 6; i++) nor.push(nx * side, 0, -ny * side);
      }
    });
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  const blades = new THREE.Mesh(g, new THREE.MeshLambertMaterial({map: atlas.texture, side: THREE.DoubleSide}));
  blades.name = "street-name blades";
  const post = new THREE.Mesh(mergeGeometries(THREE, posts), vertexLambert(THREE));
  post.name = "street-name posts";
  post.castShadow = true;
  const group = new THREE.Group();
  group.name = "street names";
  group.add(blades, post);
  return label(group, LIFE_ILLUSTRATIONS.names);
}

let stopSign = null;
function stopMaterial(THREE) {
  if (stopSign || typeof document === "undefined") return stopSign;
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 192;
  const c = canvas.getContext("2d");
  c.fillStyle = "#ffffff";
  c.fillRect(0, 0, 128, 192);
  c.fillStyle = "#1c1c1c";
  c.beginPath();
  c.arc(64, 52, 40, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = "#ffffff";
  c.font = "bold 62px Arial, Helvetica, sans-serif";
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.font = "bold 34px Arial, Helvetica, sans-serif";
  c.fillText("CAT", 64, 54);
  c.fillStyle = "#1c1c1c";
  c.font = "bold 40px Arial, Helvetica, sans-serif";
  c.fillText("BUS", 64, 124);
  c.font = "bold 36px Arial, Helvetica, sans-serif";
  c.fillText("STOP", 64, 164, 122);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  stopSign = new THREE.MeshLambertMaterial({map});
  stopSign.userData.shared = true;
  return stopSign;
}

/** Bus stop poles at MBTA stop points (the point is the record; the pole and flag are illustration). */
export function stopMeshes(THREE, stops, ground) {
  const mat = stopMaterial(THREE);
  if (!stops.length || !mat) return null;
  const posts = [], flags = [];
  for (const s of stops) {
    // The pole stands at the kerb nearest the MBTA stop point, the flag toward the street.
    const {x, y, u, v} = s, z = ground(x, y) + 0.35;
    posts.push(rod(THREE, [x, z, -y], [x, z + 10.2, -y], 0.1, 0.09, 0x7d8486, 6));
    // The flag stands out from the post toward the street, its faces along the street.
    // A full-size MBTA flag (about 18 by 27 inches), big enough to read from across the street.
    const g = new THREE.BoxGeometry(0.06, 2.7, 1.8);
    g.rotateY(Math.atan2(v, u));
    g.translate(x + u * 1.0, z + 8.7, -(y + v * 1.0));
    flags.push(g.toNonIndexed());
    g.dispose();
  }
  const group = new THREE.Group();
  group.name = "bus stops";
  const post = new THREE.Mesh(mergeGeometries(THREE, posts), vertexLambert(THREE));
  post.castShadow = true;
  const flag = new THREE.Mesh(mergeGeometries(THREE, flags), mat);
  flag.castShadow = true;
  post.name = "bus stop posts";
  flag.name = "bus stop flags";
  group.add(post, flag);
  return label(group, LIFE_ILLUSTRATIONS.stops);
}

/**
 * Hydrants, litter bins and benches of one tile, drawn by viewer/furniture.js. It skips objects more
 * than 430 ft from the point it is given, so each 250 ft square of the tile is drawn from its centre.
 * `items` are {kind, x, y, axis, detail}.
 */
export function fittingMeshes(THREE, items, ground, phone = false, what = LIFE_ILLUSTRATIONS.fittings) {
  if (!items.length) return null;
  const group = new THREE.Group();
  group.name = "street fittings";
  group.userData.centres = items.map(it => [it.x, it.y]);
  const own = items.filter(it => OWN.has(it.kind));
  if (own.length) group.add(kerbsideMesh(THREE, own, ground, phone));
  items = items.filter(it => !OWN.has(it.kind));
  if (!items.length) return label(group, what);
  const cells = new Map();
  for (const it of items) {
    const k = Math.floor(it.x / 250) + "," + Math.floor(it.y / 250);
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(it);
  }
  const parts = [];
  for (const [k, list] of cells) {
    const [i, j] = k.split(",").map(Number);
    const cx = (i + 0.5) * 250, cy = (j + 0.5) * 250;
    // furniture.js draws at height 0: lift each cell to its ground, objects stay within a few inches.
    const sub = new THREE.Group();
    const base = ground(cx, cy);
    const objects = list.map((it, n) => [it.kind, it.x * 10, it.y * 10, it.detail ?? true, it.seed ?? n, it.axis]);
    drawFurniture(sub, objects, cx, cy, {solid: {mat: solid(THREE)}}, {mobile: phone});
    // Each object sits on its own ground: furniture.js shares one height, so shift by instance.
    sub.children.forEach(c => {
      c.name = c.name.replace(/^Hampshire /, "");
      if (!c.isInstancedMesh) return;
      const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
      for (let n = 0; n < c.count; n++) {
        c.getMatrixAt(n, m);
        m.decompose(p, q, sc);
        p.y += ground(p.x, -p.z) + 0.38;
        c.setMatrixAt(n, m.compose(p, q, sc));
      }
      c.instanceMatrix.needsUpdate = true;
      c.computeBoundingSphere();
    });
    void base;
    parts.push(...sub.children);
  }
  // One instanced mesh for each part kind of the whole tile.
  const kinds = new Map();
  for (const c of parts) {
    if (!kinds.has(c.name)) kinds.set(c.name, []);
    kinds.get(c.name).push(c);
  }
  const m = new THREE.Matrix4(), col = new THREE.Color();
  for (const [name, list] of kinds) {
    const total = list.reduce((n, c) => n + c.count, 0);
    const merged = new THREE.InstancedMesh(list[0].geometry, list[0].material, total);
    let n = 0;
    for (const c of list) {
      for (let k = 0; k < c.count; k++, n++) {
        c.getMatrixAt(k, m);
        merged.setMatrixAt(n, m);
        if (c.instanceColor) {
          c.getColorAt(k, col);
          merged.setColorAt(n, col);
        }
      }
      if (c !== list[0]) c.geometry.dispose();
    }
    merged.name = name;
    merged.castShadow = merged.receiveShadow = true;
    merged.computeBoundingSphere();
    group.add(merged);
  }
  return label(group, what);
}

// Pieces furniture.js does not draw: parking meters, newspaper boxes, sign posts and mailboxes along a street,
// and the planters, cafe tables and boards of the Downtown Mall (mall.mjs), the Corner and West Main Street (shopstreets.mjs).
const OWN = new Set(["meter", "newsbox", "sign", "mailbox", "planter", "cafe", "table", "board"]);
const FLOWERS = [0xd8332f, 0xf2b81c, 0xe8609a, 0xf6f1e6, 0x8a4fb5, 0xf07c28];
const UMBRELLAS = [0x1f6a48, 0xa62a2c, 0xf0e6cc, 0x24508a, 0xd98a1f, 0x187a80];
const BOXES = [0xb3262a, 0x1f5fa8, 0x2f7d4a, 0xe0b52b, 0xe8e6df, 0x3b3f44];

/** A pot of flowers: which plants and colours is chosen by the seed. */
function planter(THREE, X, z, Z, seed, phone, scale = 1) {
  const parts = [], spin = seed % 7, a = FLOWERS[seed % 6], b = FLOWERS[(seed >> 3) % 6];
  parts.push(rod(THREE, [X, z, Z], [X, z + 1.75, Z], 1.05, 1.5, seed % 3 ? 0x4a4d4c : 0xa8563a, 10));
  parts.push(rod(THREE, [X, z + 1.6, Z], [X, z + 1.85, Z], 1.62, 1.62, seed % 3 ? 0x5b5f5e : 0xb9654a, 10));
  parts.push(blob(THREE, [X, z + 2.1, Z], [1.4, 0.75, 1.4], 0x35552a, 8), blob(THREE, [X, z + 2.7, Z], [0.85, 0.75, 0.85], 0x476a35, 8));
  const n = phone ? 6 : 15;
  for (let k = 0; k < n; k++) {
    const t = spin + (k * Math.PI * 2) / n, r = [1.35, 0.72, 1.1][k % 3], h = [2.25, 3.2, 2.72][k % 3];
    parts.push(blob(THREE, [X + Math.cos(t) * r, z + h, Z + Math.sin(t) * r], [0.34, 0.28, 0.34], k % 2 ? a : b, 5));
  }
  if (scale !== 1) for (const g of parts) g.translate(-X, -z, -Z).scale(scale, scale, scale).translate(X, z, Z);
  return parts;
}

/** A cafe table under an umbrella with its chairs. */
function cafeTable(THREE, X, z, Z, ry, it, phone) {
  const parts = [], steel = 0x2b2f31, hex = UMBRELLAS[it.cafe % UMBRELLAS.length];
  const trim = hex === 0xf0e6cc ? 0xa62a2c : 0xf3ead4;
  parts.push(rod(THREE, [X, z, Z], [X, z + 0.12, Z], 0.75, 0.7, steel, 8), rod(THREE, [X, z + 0.1, Z], [X, z + 8.7, Z], 0.07, 0.06, 0xb9a27c, 6));
  parts.push(rod(THREE, [X, z + 2.35, Z], [X, z + 2.46, Z], 1.25, 1.25, 0xd9d2c2, 12));
  parts.push(rod(THREE, [X, z + 7.15, Z], [X, z + 8.6, Z], 3.7, 0.12, hex, 8), rod(THREE, [X, z + 6.75, Z], [X, z + 7.16, Z], 3.68, 3.7, trim, 8));
  const seats = 2 + (it.seed % 3), seat = [0x2f3335, 0x8c5a34, 0x2f5f56][it.cafe % 3];
  for (let k = 0; k < seats; k++) {
    const t = ry + (k * Math.PI * 2) / seats + ((it.seed >> 4) % 10) * 0.03, c = Math.cos(t), s = Math.sin(t);
    const put = (r, side, h, size, color) => parts.push(block(THREE, [X + c * r - s * side, z + h, Z - (s * r + c * side)], size, color, t));
    put(1.95, 0, 1.5, [1.35, 0.1, 1.35], seat);
    put(2.62, 0, 2.35, [0.09, 1.1, 1.3], seat);
    if (!phone) for (const [r, d] of [[1.4, 0.58], [1.4, -0.58], [2.58, 0.58], [2.58, -0.58]]) put(r, d, 0.75, [0.13, 1.5, 0.13], steel);
  }
  return parts;
}

/** A small round table against a shop front, with a chair on each side along the wall. */
function smallTable(THREE, X, z, Z, ry, it, phone) {
  const parts = [], steel = 0x2b2f31, seat = [0x2f3335, 0x8c5a34, 0x2f5f56][it.cafe % 3], t = ry + Math.PI / 2;
  parts.push(rod(THREE, [X, z, Z], [X, z + 0.1, Z], 0.6, 0.55, steel, 8), rod(THREE, [X, z + 0.1, Z], [X, z + 2.35, Z], 0.08, 0.08, steel, 6));
  parts.push(rod(THREE, [X, z + 2.35, Z], [X, z + 2.45, Z], 1, 1, 0xd9d2c2, 12));
  for (const d of [1, -1]) {
    const c = Math.cos(t) * d, s = Math.sin(t) * d;
    const put = (r, side, h, size, color) => parts.push(block(THREE, [X + c * r - s * side, z + h, Z - (s * r + c * side)], size, color, t));
    put(1.75, 0, 1.5, [1.3, 0.1, 1.3], seat);
    put(2.4, 0, 2.35, [0.09, 1.1, 1.25], seat);
    if (!phone) for (const [r, o] of [[1.2, 0.55], [1.2, -0.55], [2.35, 0.55], [2.35, -0.55]]) put(r, o, 0.75, [0.12, 1.5, 0.12], steel);
  }
  return parts;
}

/** One vertex-coloured mesh for the meters, newspaper boxes, sign posts and other OWN pieces of a tile. */
function kerbsideMesh(THREE, items, ground, phone = false) {
  const parts = [], ranges = [];
  let at = 0;
  for (const it of items) {
    const from = parts.length;
    const {x, y} = it, z = ground(x, y) + 0.38, X = x, Z = -y;
    const ry = Math.atan2(it.v ?? 0, it.u ?? 1); // local +x toward the walk, away from the street
    if (it.kind === "meter") {
      parts.push(rod(THREE, [X, z, Z], [X, z + 3.5, Z], 0.1, 0.08, 0x3a3f42, 6));
      parts.push(block(THREE, [X, z + 4.05, Z], [0.42, 0.95, 0.62], 0x8c9396, ry));
      parts.push(block(THREE, [X + (it.u ?? 1) * 0.22, z + 4.2, Z - (it.v ?? 0) * 0.22], [0.02, 0.36, 0.44], 0x1d2a33, ry));
      parts.push(blob(THREE, [X, z + 4.55, Z], [0.24, 0.12, 0.33], 0x6f777a, 6));
    } else if (it.kind === "newsbox") {
      const hex = BOXES[it.seed % BOXES.length];
      parts.push(block(THREE, [X, z + 0.35, Z], [1.1, 0.7, 1.3], 0x2c2f31, ry));
      parts.push(block(THREE, [X, z + 2.0, Z], [1.35, 2.6, 1.6], hex, ry));
      parts.push(block(THREE, [X + (it.u ?? 1) * 0.69, z + 2.55, Z - (it.v ?? 0) * 0.69], [0.03, 0.85, 1.2], 0xcfd8dc, ry));
      parts.push(block(THREE, [X, z + 3.33, Z], [1.45, 0.08, 1.7], 0x2c2f31, ry));
    } else if (it.kind === "sign") {
      parts.push(rod(THREE, [X, z, Z], [X, z + 8.6, Z], 0.07, 0.07, 0x5b6a60, 6));
      // A parking regulation plate facing along the street (illustration: no regulation is recorded).
      const nx = Math.sin(ry) * 0.035, nz = Math.cos(ry) * 0.035;
      parts.push(block(THREE, [X, z + 7.2, Z], [1.05, 1.6, 0.05], 0xf4f3ee, ry));
      for (const d of [1, -1]) parts.push(block(THREE, [X + nx * d, z + 7.55, Z + nz * d], [0.8, 0.5, 0.02], 0xb3262a, ry));
    }
    else if (it.kind === "mailbox") {
      // A blue collection box on four legs with a round top. No lettering or badge.
      const blue = 0x1d4f9e, along = [Math.sin(ry), Math.cos(ry)], at = (o, d) => [X + Math.cos(ry) * o + along[0] * d, Z - Math.sin(ry) * o + along[1] * d];
      for (const o of [-0.7, 0.7]) for (const d of [-0.65, 0.65]) {
        const [a, b] = at(o, d);
        parts.push(block(THREE, [a, z + 0.25, b], [0.16, 0.5, 0.16], 0x173c78, ry));
      }
      parts.push(block(THREE, [X, z + 1.9, Z], [1.75, 2.8, 1.6], blue, ry));
      const [a, b] = at(0, -0.8), [c, d] = at(0, 0.8);
      parts.push(rod(THREE, [a, z + 3.3, b], [c, z + 3.3, d], 0.875, 0.875, blue, 12));
      const [e, f] = at(0.78, 0);
      parts.push(block(THREE, [e, z + 3.45, f], [0.24, 0.42, 1.25], 0x2f66ba, ry));
    } else if (it.kind === "planter") parts.push(...planter(THREE, X, z, Z, it.seed, phone, it.scale));
    else if (it.kind === "table") parts.push(...smallTable(THREE, X, z, Z, ry, it, phone));
    else if (it.kind === "cafe") parts.push(...cafeTable(THREE, X, z, Z, ry, it, phone));
    else if (it.kind === "board") {
      // A folding board with a chalk drawing and no words: what is on the menu is not recorded.
      const side = [Math.sin(ry), Math.cos(ry)];
      for (const d of [-1, 1]) {
        const put = (h, w, tall, thick, hex) => {
          const o = d * (0.62 - h * 0.17 + thick);
          parts.push(block(THREE, [X + side[0] * o, z + h, Z + side[1] * o], [w, tall, 0.07], hex, ry));
        };
        for (const [h, w] of [[0.55, 1.9], [1.35, 1.9], [2.15, 1.9], [2.95, 1.9]]) put(h, w, 0.82, 0, 0x7a5230);
        for (const h of [0.95, 1.6, 2.25, 2.75]) put(h, 1.6, 0.66, 0.05, 0x23302b);
        for (const [h, w, hex] of [[2.75, 1.1, 0xf2c14e], [2.25, 1.25, 0xeef0ea], [1.75, 0.9, 0xeef0ea], [1.25, 1.2, 0xf08a7a]]) put(h, w, 0.1, 0.1, hex);
      }
    }
    // Each item's vertex range, so one can be hidden when the walker stands in it.
    const count = parts.slice(from).reduce((n, g) => n + g.attributes.position.count, 0);
    ranges.push([x, y, at, count]);
    at += count;
  }
  const mesh = new THREE.Mesh(mergeGeometries(THREE, parts), vertexLambert(THREE));
  mesh.userData.ranges = ranges;
  mesh.name = "street pieces";
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

/**
 * Hides the street fittings the walker stands in or against: a bench, bin or newspaper box seen from
 * inside fills the view with a flat slab. register(key, group) indexes the instanced and merged pieces
 * of a group; update(x, y) hides those within `r` ft of (x, y) and shows them again once the walker is
 * past; drop(key) forgets a group that is gone.
 */
export function createHider(THREE, r = 4.5) {
  const cell = 20, cells = new Map(), byKey = new Map(), hidden = new Set();
  const m = new THREE.Matrix4(), zero = new THREE.Matrix4().makeScale(0, 0, 0), p = new THREE.Vector3();
  const cellKey = (x, y) => Math.floor(x / cell) + "," + Math.floor(y / cell);
  function add(key, rec) {
    const k = cellKey(rec.x, rec.y);
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(rec);
    byKey.get(key).push(rec);
  }
  function show(rec, on) {
    if (rec.n !== undefined) {
      rec.mesh.setMatrixAt(rec.n, on ? rec.matrix : zero);
      rec.mesh.instanceMatrix.needsUpdate = true;
    } else {
      const pos = rec.mesh.geometry.attributes.position;
      if (!rec.saved) rec.saved = pos.array.slice(rec.start * 3, (rec.start + rec.count) * 3);
      if (on) pos.array.set(rec.saved, rec.start * 3);
      else pos.array.fill(0, rec.start * 3, (rec.start + rec.count) * 3);
      pos.needsUpdate = true;
    }
  }
  function drop(key) {
    const list = byKey.get(key);
    if (!list) return;
    const gone = new Set(list);
    for (const rec of list) hidden.delete(rec);
    for (const [k, recs] of cells) {
      const keep = recs.filter(rec => !gone.has(rec));
      if (keep.length) cells.set(k, keep);
      else cells.delete(k);
    }
    byKey.delete(key);
  }
  return {
    register(key, group) {
      if (!group) return;
      drop(key);
      byKey.set(key, []);
      // A piece belongs to the fitting whose centre is nearest it, so a bench goes as one.
      const centres = new Map();
      group.traverse(o => {
        for (const c of o.userData.centres || []) {
          const k = Math.floor(c[0] / 8) + "," + Math.floor(c[1] / 8);
          if (!centres.has(k)) centres.set(k, []);
          centres.get(k).push(c);
        }
      });
      const owner = (x, y) => {
        let best = [x, y], bd = 7;
        const i0 = Math.floor(x / 8), j0 = Math.floor(y / 8);
        for (let i = i0 - 1; i <= i0 + 1; i++)
          for (let j = j0 - 1; j <= j0 + 1; j++)
            for (const c of centres.get(i + "," + j) || []) {
              const d = Math.abs(c[0] - x) + Math.abs(c[1] - y);
              if (d < bd) {
                bd = d;
                best = c;
              }
            }
        return best;
      };
      group.traverse(o => {
        if (o.isInstancedMesh) {
          for (let n = 0; n < o.count; n++) {
            o.getMatrixAt(n, m);
            p.setFromMatrixPosition(m);
            const [x, y] = owner(p.x, -p.z);
            add(key, {mesh: o, n, matrix: m.clone(), x, y});
          }
        } else if (o.userData.ranges) {
          for (const [x, y, start, count] of o.userData.ranges) add(key, {mesh: o, start, count, x, y});
        }
      });
    },
    drop,
    update(x, y) {
      const now = new Set();
      for (let i = Math.floor((x - r) / cell); i <= Math.floor((x + r) / cell); i++)
        for (let j = Math.floor((y - r) / cell); j <= Math.floor((y + r) / cell); j++)
          for (const rec of cells.get(i + "," + j) || []) if (Math.hypot(rec.x - x, rec.y - y) < (hidden.has(rec) ? r + 0.8 : r)) now.add(rec);
      for (const rec of hidden) if (!now.has(rec)) show(rec, true);
      for (const rec of now) if (!hidden.has(rec)) show(rec, false);
      hidden.clear();
      for (const rec of now) hidden.add(rec);
      return now.size;
    },
  };
}

export {label};

// ---------- rail track (illustration) ----------
// Heights above the ground at the track's centreline, feet. Trains stand on RAIL_TOP.
export const TRACK = {gauge: 4.708, spacing: 0, ballast: 0.45, tie: 0.85, railTop: 1.35};

/**
 * Track bed along runs of rail centreline points [[x, y], ...] (feet, a few feet apart): a ballast bed,
 * and for each of the two tracks `TRACK.spacing` apart, timber ties and two steel rails. Illustration
 * along the MBTA shapes (approximate); every mesh carries userData.illustration.
 */
export function trackMeshes(THREE, runs, ground, phone = false) {
  const group = new THREE.Group();
  group.name = "rail track";
  const bed = [], bedColor = [], rail = [], railColor = [];
  const tieAt = [];
  const half = TRACK.spacing / 2;
  const push = (arr, col, c, ...pts) => {
    for (const p of pts) {
      arr.push(p[0], p[1], p[2]);
      col.push(c.r, c.g, c.b);
    }
  };
  const stone = new THREE.Color(0x77726b), edge = new THREE.Color(0x5d5850), steel = new THREE.Color(0x8b8a88), web = new THREE.Color(0x4b4541);
  for (const run of runs) {
    if (run.length < 2) continue;
    // A frame at each point: the centre, the unit normal to the left, and the bed height.
    const frames = run.map((p, i) => {
      const a = run[Math.max(0, i - 1)], b = run[Math.min(run.length - 1, i + 1)];
      const dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy) || 1;
      return {x: p[0], y: p[1], nx: -dy / d, ny: dx / d, tx: dx / d, ty: dy / d, z: ground(p[0], p[1])};
    });
    const bias = run.bias || 0, at = (f, off, h) => [f.x + f.nx * off, f.z + h + bias, -(f.y + f.ny * off)];
    for (let i = 1; i < frames.length; i++) {
      const f0 = frames[i - 1], f1 = frames[i];
      // Ballast: a flat top across both tracks and sloped shoulders down into the ground.
      const w = half + 5, sh = w + 2.5;
      for (const [o0, h0, o1, h1, c] of [[-w, TRACK.ballast, w, TRACK.ballast, stone], [w, TRACK.ballast, sh, -0.3, edge], [-sh, -0.3, -w, TRACK.ballast, edge]]) {
        const a0 = at(f0, o0, h0), b0 = at(f0, o1, h1), a1 = at(f1, o0, h0), b1 = at(f1, o1, h1);
        push(bed, bedColor, c, a0, a1, b0, b0, a1, b1);
      }
      // Rails: a head on a web, each a narrow box section.
      for (const track of half ? [-half, half] : [0])
        for (const side of [-1, 1]) {
          const o = track + (side * TRACK.gauge) / 2;
          const t0 = TRACK.tie, t1 = TRACK.railTop;
          push(rail, railColor, steel, at(f0, o - 0.12, t1), at(f1, o - 0.12, t1), at(f0, o + 0.12, t1), at(f0, o + 0.12, t1), at(f1, o - 0.12, t1), at(f1, o + 0.12, t1));
          for (const s of [-0.12, 0.12])
            push(rail, railColor, web, at(f0, o + s, t0), at(f1, o + s, t0), at(f0, o + s, t1), at(f0, o + s, t1), at(f1, o + s, t0), at(f1, o + s, t1));
        }
      // Ties every 2.6 ft along the segment.
      const len = Math.hypot(f1.x - f0.x, f1.y - f0.y), step = phone ? 3.2 : 2.6;
      for (let s = (f0.carry || 0); s < len; s += step) {
        const k = s / len;
        tieAt.push({x: f0.x + (f1.x - f0.x) * k, y: f0.y + (f1.y - f0.y) * k, z: f0.z + (f1.z - f0.z) * k + bias, h: Math.atan2(f0.tx, f0.ty), nx: f0.nx, ny: f0.ny});
        f1.carry = s + step - len;
      }
    }
  }
  const mesh = (pos, col, name) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, trackMaterial(THREE));
    m.name = name;
    m.receiveShadow = true;
    group.add(m);
  };
  if (bed.length) mesh(bed, bedColor, "track ballast");
  if (rail.length) mesh(rail, railColor, "rails");
  if (tieAt.length) {
    const tie = new THREE.BoxGeometry(8.5, TRACK.tie - TRACK.ballast, 0.75);
    paint(THREE, tie, 0x4a3b2e);
    const ties = new THREE.InstancedMesh(tie, vertexLambert(THREE), tieAt.length * 2);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
    let n = 0;
    for (const t of tieAt) {
      q.setFromAxisAngle(up, -t.h);
      for (const track of half ? [-half, half] : [0])
        ties.setMatrixAt(n++, m.compose(p.set(t.x + t.nx * track, t.z + (TRACK.ballast + TRACK.tie) / 2, -(t.y + t.ny * track)), q, one));
    }
    ties.count = n;
    ties.name = "ties";
    ties.receiveShadow = true;
    ties.computeBoundingSphere();
    group.add(ties);
  }
  return group.children.length ? label(group, LIFE_ILLUSTRATIONS.track) : null;
}

let trackMat = null;
function trackMaterial(THREE) {
  if (!trackMat) {
    trackMat = new THREE.MeshLambertMaterial({vertexColors: true, side: THREE.DoubleSide});
    trackMat.userData.shared = true;
  }
  return trackMat;
}

/**
 * MBTA station markers: at each station point (MBTA, approximate) a dark post with the round T sign and a
 * name board. The point is the record and the marker shows in both modes, as the plain marker did; the
 * post and sign are drawn, not mapped.
 */
export function stationSigns(THREE, stations, ground) {
  const group = new THREE.Group();
  group.name = "stations";
  group.userData = {source: "MBTA", approximate: true};
  if (typeof document === "undefined") return group;
  const post = new THREE.MeshLambertMaterial({color: 0x34383b});
  for (const st of stations) {
    const z = ground(st.point[0], st.point[1]);
    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 160;
    const c = canvas.getContext("2d");
    c.fillStyle = "#1c1c1c";
    c.fillRect(0, 0, 512, 160);
    c.fillStyle = "#ffffff";
    c.beginPath();
    c.arc(80, 80, 58, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "#1c1c1c";
    c.font = "bold 92px Arial, Helvetica, sans-serif";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText("T", 80, 86);
    c.fillStyle = "#ffffff";
    c.textAlign = "left";
    c.font = "bold 46px Arial, Helvetica, sans-serif";
    c.fillText(String(st.name || "").replace(/ station$/i, ""), 158, 82, 340);
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    const board = new THREE.MeshLambertMaterial({map, color: 0xffffff});
    const sides = [post, post, post, post, board, board];
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 11, 8), post);
    pole.position.set(st.point[0], z + 5.5, -st.point[1]);
    const sign = new THREE.Mesh(new THREE.BoxGeometry(8, 2.5, 0.25), sides);
    sign.position.set(st.point[0], z + 11.5, -st.point[1]);
    for (const x of [pole, sign]) {
      x.userData = {source: "MBTA", kind: "station", station: st, approximate: true};
      x.castShadow = true;
      group.add(x);
    }
  }
  return group;
}
