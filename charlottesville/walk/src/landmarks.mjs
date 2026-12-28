// One landmark drawn beyond its record: the Rotunda of the University of Virginia.
//
// Record: the outline and its courtyards are OpenStreetMap relation 4809573, whose courtyard walls follow
// the round drum. Published figure: the building is 77 ft tall and 77 ft in diameter. Everything else here
// (drum, stepped dome, the two porticoes and their columns) is illustration, shown only in Illustrated mode.
//
// Interface: rotunda(THREE, record, ground) -> Group
export const ROTUNDA = "OpenStreetMap relation/4809573";
const AT = [-4058, -345], R = 38.5, TALL = 77, SOUTH = [-0.377, -0.926];

export function rotunda(THREE, record, ground) {
  const group = new THREE.Group(), z0 = record.base, floor = ground(...AT), top = floor + TALL;
  group.name = "The Rotunda";
  const paint = hex => new THREE.MeshLambertMaterial({color: hex, side: THREE.DoubleSide});
  const brick = paint(0x9a5642), white = paint(0xf1eee4), dome = paint(0xe9e7df), glass = paint(0x3d4a55);
  const add = (geometry, material, x, y, z, turn = 0) => {
    const m = new THREE.Mesh(geometry, material);
    m.position.set(x, z, -y);
    m.rotation.y = turn;
    m.castShadow = m.receiveShadow = true;
    group.add(m);
    return m;
  };
  const [cx, cy] = AT, eave = floor + 51;
  const ring = (r, h, z, mat, r2 = r) => add(new THREE.CylinderGeometry(r2, r, h, 64), mat, cx, cy, z + h / 2);
  ring(R, eave - z0, z0, brick);
  ring(R + 0.5, 1.2, floor + 33, white);
  ring(R + 1.8, 2.6, eave - 1.6, white);
  // The attic step, then the saucer dome with its lower steps and the glass eye.
  let z = eave + 1;
  for (const [r, h] of [[R - 0.6, 3.4], [R - 2.4, 2.2], [R - 4.4, 2.2], [R - 6.6, 2]]) {
    ring(r, h, z, dome);
    z += h;
  }
  const a = R - 8, h = top - z, s = (a * a + h * h) / (2 * h); // a spherical cap of base a and height h
  add(new THREE.SphereGeometry(s, 64, 20, 0, Math.PI * 2, 0, Math.asin(Math.min(1, a / s))), dome, cx, cy, top - s);
  add(new THREE.CylinderGeometry(5, 5, 0.7, 32), glass, cx, cy, top - 0.1);
  // Windows round the drum, two storeys.
  for (let k = 0; k < 16; k++) {
    const t = (k * Math.PI) / 8 + Math.PI / 16, x = cx + Math.sin(t) * (R + 0.1), y = cy + Math.cos(t) * (R + 0.1);
    for (const [w, hh, up] of [[4.6, 9.5, 21], [4.6, 7, 39]]) {
      add(new THREE.BoxGeometry(w + 1, hh + 1, 0.5), white, x, y, floor + up, Math.PI - t);
      add(new THREE.BoxGeometry(w, hh, 0.8), glass, x, y, floor + up, Math.PI - t);
    }
  }
  // A portico of six columns under a pediment, south to the Lawn and north to University Avenue.
  const portico = (dx, dy) => {
    const turn = Math.atan2(dx, -dy), W = 58, out = R + 23, back = R - 6, deck = floor + 13;
    const P = (across, along) => [cx + dx * along - dy * across, cy + dy * along + dx * across];
    const slab = (w, d, hh, along, zz, mat) => add(new THREE.BoxGeometry(w, hh, d), mat, ...P(0, along), zz + hh / 2, turn);
    slab(W, out - back, deck - z0, (out + back) / 2, z0, brick);
    slab(W + 1.4, out - back + 0.8, 0.9, (out + back) / 2, deck, white);
    const col = new THREE.CylinderGeometry(1.35, 1.65, 29, 18), cap = new THREE.BoxGeometry(4, 1.6, 4);
    for (let k = 0; k < 6; k++)
      for (const along of k === 0 || k === 5 ? [out - 2.6, out - 13] : [out - 2.6]) {
        const [x, y] = P((k - 2.5) * 10.2, along);
        add(col, white, x, y, deck + 0.9 + 14.5);
        add(cap, white, x, y, deck + 0.9 + 29.4, turn);
        add(cap, white, x, y, deck + 1.4, turn);
      }
    slab(W, out - back, 4.4, (out + back) / 2, deck + 31, white);
    slab(W + 3, out - back + 1.5, 0.9, (out + back) / 2, deck + 35.4, white);
    const gable = new THREE.Shape([[-W / 2 - 1.5, 0], [W / 2 + 1.5, 0], [0, 12.5]].map(p => new THREE.Vector2(...p)));
    const g = new THREE.ExtrudeGeometry(gable, {depth: out - back, bevelEnabled: false});
    g.translate(0, 0, -(out - back) / 2);
    add(g, white, ...P(0, (out + back) / 2), deck + 36.3, turn);
    // Steps down to the ground in front.
    const n = 13, foot = ground(...P(0, out + 14));
    for (let k = 0; k < n; k++) {
      const zz = deck - ((k + 1) * (deck - foot)) / n;
      slab(W - 6, 1.3, Math.max(0.4, zz - foot + 1), out + 0.6 + k * 1.2, foot - 1, white);
    }
  };
  portico(...SOUTH);
  portico(-SOUTH[0], -SOUTH[1]);
  // A tap on any part reads the building's own card.
  const label = "the Rotunda's drum, dome and porticoes, drawn at its published height of 77 ft";
  for (const m of group.children) m.userData = {illustration: label, kind: "structures", starts: [0], records: [record]};
  record.illustration += " The drum, dome, porticoes and steps are illustration at the published height of 77 ft; the recorded height is the lower one shown.";
  return group;
}
