// Random flights of the drone in the walk, held against everything that is drawn there: no step may go through a wall, a roof, a bridge or the
// ground. It runs in the page (tools/check.mjs, the place `drone`), while the drone flies: page.evaluate(flights, {n, seed}).
// Poles, wires and trees are left out: the drone passes through them.
export function flights({n, seed, secs = 20, reach = 230}) {
  const {ctx, tiles, modules} = window.cvilleWalk, {THREE} = ctx, drone = modules.flight.drone(), start = drone.state(), {surface} = ctx.data.terrain, CELL = 8;
  const near = (x, y, room) => Math.abs(x - start.x) < reach + room && Math.abs(y - start.y) < reach + room;
  // All triangles of the buildings and bridges round the drone, in squares of 8 ft.
  const squares = new Map(), m = new THREE.Matrix4(), one = new THREE.Matrix4(), t = [0, 1, 2].map(() => new THREE.Vector3());
  let triangles = 0;
  for (const group of [...[...tiles.values()].flatMap(tile => [tile.parts.buildings, tile.parts.decks]), modules.buildings.near3d()]) {
    group?.updateWorldMatrix(true, true);
    group?.traverse(o => {
      if (!o.isMesh || !o.visible) return;
      const {position} = o.geometry.attributes, {index} = o.geometry, count = Math.min(index ? index.count : position.count, o.geometry.drawRange.count);
      for (let k = 0; k < (o.isInstancedMesh ? o.count : 1); k++) {
        m.copy(o.matrixWorld);
        if (o.isInstancedMesh) m.multiply((o.getMatrixAt(k, one), one));
        if (o.isInstancedMesh && !near(m.elements[12], -m.elements[14], 100)) continue;
        for (let i = 0; i < count; i += 3) {
          t.forEach((v, c) => v.fromBufferAttribute(position, index ? index.getX(i + c) : i + c).applyMatrix4(m));
          const xs = t.map(v => v.x), zs = t.map(v => v.z), [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
          if (x1 < start.x - reach || x0 > start.x + reach || -z0 < start.y - reach || -z1 > start.y + reach) continue;
          const flat = t.flatMap(v => v.toArray());
          triangles++;
          for (let a = Math.floor(x0 / CELL); a <= x1 / CELL; a++) for (let b = Math.floor(z0 / CELL); b <= z1 / CELL; b++) {
            const key = a + "_" + b;
            squares.has(key) ? squares.get(key).push(flat) : squares.set(key, [flat]);
          }
        }
      }
    });
  }
  const ray = new THREE.Ray(), hit = new THREE.Vector3(), to = new THREE.Vector3(), [A, B, C] = t;
  const through = (p, q) => {
    ray.origin.set(p.x, p.z, -p.y);
    to.set(q.x, q.z, -q.y);
    const far = ray.origin.distanceTo(to);
    if (!far) return false;
    ray.direction.copy(to).sub(ray.origin).divideScalar(far);
    for (let a = Math.floor(Math.min(p.x, q.x) / CELL); a <= Math.max(p.x, q.x) / CELL; a++) for (let b = Math.floor(Math.min(-p.y, -q.y) / CELL); b <= Math.max(-p.y, -q.y) / CELL; b++)
      for (const f of squares.get(a + "_" + b) || []) if (ray.intersectTriangle(A.fromArray(f, 0), B.fromArray(f, 3), C.fromArray(f, 6), false, hit) && hit.distanceTo(ray.origin) <= far) return true;
    return false;
  };
  let dice = seed, steps = 0, bumps = 0, under = 0, low = Infinity;
  const roll = () => (dice = dice * 16807 % 2147483647) / 2147483647, faults = [];
  for (let f = 0; f < n; f++) {
    let x, y, room, tries = 0;
    do {
      [x, y] = [start.x + (roll() - 0.5) * reach * 1.4, start.y + (roll() - 0.5) * reach * 1.4];
      room = drone.air.spot(x, y).column(surface(x, y) + 15);
    } while ((room.solid || room.floor > surface(x, y) + 14.6 || room.ceiling < surface(x, y) + 15.4) && tries++ < 500);
    let d = {...start, x, y, z: surface(x, y) + 15, vx: 0, vy: 0, vz: 0, yaw: roll() * 7, turn: 0, rise: null, landed: false, capped: false}, stick = {};
    const rate = [10, 30, 60][f % 3]; // frames in a second
    for (let k = 0; k < secs * rate; k++) {
      if (k % Math.round(rate * 1.5) === 0) stick = {climb: roll() < 0.55 ? 0 : (roll() - 0.55) * 2, turn: roll() < 0.5 ? 0 : (roll() - 0.5) * 2, ahead: roll() < 0.8 ? 1 : -1, side: roll() < 0.7 ? 0 : (roll() - 0.5) * 2, sport: roll() < 0.5};
      const was = d;
      d = drone.fly(d, stick, Math.min(1 / 30, 1 / rate));
      if (!near(d.x, d.y, 0)) break;
      steps++;
      bumps += d.bumped;
      low = Math.min(low, d.z - surface(d.x, d.y));
      for (const h of modules.decks.at(d.x, d.y)) under += h.open && d.z < h.z;
      const fault = through(was, d) ? "goes through something" : d.z - surface(d.x, d.y) < 5.4 ? "is too low" : "";
      if (fault) {
        faults.push(`flight ${f} ${fault} at ${[d.x, d.y, d.z].map(Math.round)}`);
        break;
      }
    }
  }
  return {triangles, steps, bumps, under, low, faults};
}
