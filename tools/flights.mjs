// Random flights of the drone or the jet pack in the walk, held against everything that is drawn there: no step may go through a wall, a roof, a bridge or the
// ground. It runs in the page (tools/check.mjs, the places `drone` and `jetpack`), while one of them flies: page.evaluate(flights, {n, seed, kind}).
// One with a jet pack walks too, and must always have something underfoot. Poles, wires and trees are left out: both pass through them.
export function flights({n, seed, secs = 20, reach = 230, kind = "drone"}) {
  const {ctx, tiles, modules} = window.cvilleWalk, {THREE} = ctx, jet = kind === "jetpack", craft = modules.flight[kind](), start = craft.state(), {surface} = ctx.data.terrain, CELL = 8;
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
          if (jet && Math.hypot(x1 - x0, z1 - z0) < 0.5) continue; // no wider than a pole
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
  const through = (p, q, up = 0) => {
    ray.origin.set(p.x, p.z + up, -p.y);
    to.set(q.x, q.z + up, -q.y);
    const far = ray.origin.distanceTo(to);
    if (!far) return false;
    ray.direction.copy(to).sub(ray.origin).divideScalar(far);
    for (let a = Math.floor(Math.min(p.x, q.x) / CELL); a <= Math.max(p.x, q.x) / CELL; a++) for (let b = Math.floor(Math.min(-p.y, -q.y) / CELL); b <= Math.max(-p.y, -q.y) / CELL; b++)
      for (const f of squares.get(a + "_" + b) || []) if (ray.intersectTriangle(A.fromArray(f, 0), B.fromArray(f, 3), C.fromArray(f, 6), false, hit) && hit.distanceTo(ray.origin) <= far) return true;
    return false;
  };
  /** Whether something drawn is right under the feet or within a foot of them: a roof, its edge, or the top of a wall. */
  const round = Array.from({length: 8}, (_, k) => [1.3 * Math.sin(k * Math.PI / 4), 1.3 * Math.cos(k * Math.PI / 4)]);
  const stands = d => d.z - surface(d.x, d.y) < 0.8 || modules.decks.at(d.x, d.y, 1).some(h => Math.abs(h.z - d.z) < 1) ||
    [[0, 0], ...round.map(([a, b]) => [a / 2, b / 2]), ...round].some(([a, b]) => through({x: d.x + a, y: d.y + b, z: d.z + 1.5}, {x: d.x + a + 0.01, y: d.y + b + 0.01, z: d.z - 1.5})) ||
    round.some(([a, b]) => [0.1, 0.3].some(low => through({...d, z: d.z - low}, {x: d.x + a, y: d.y + b, z: d.z - low})));
  let roofs = 0, falls = 0;
  let dice = seed, steps = 0, bumps = 0, under = 0, low = Infinity;
  const roll = () => (dice = dice * 16807 % 2147483647) / 2147483647, faults = [];
  for (let f = 0; f < n; f++) {
    let x, y, room, tries = 0;
    do {
      [x, y] = [start.x + (roll() - 0.5) * reach * 1.4, start.y + (roll() - 0.5) * reach * 1.4];
      room = craft.air[jet ? "body" : "spot"](x, y).column(surface(x, y) + 15);
    } while ((room.solid || room.over > 0 || room.floor > surface(x, y) + 14.6 || room.ceiling < surface(x, y) + 15.4) && tries++ < 500);
    let d = {...start, x, y, z: surface(x, y) + 15, vx: 0, vy: 0, vz: 0, yaw: roll() * 7, turn: 0, rise: null, landed: false, capped: false}, stick = {};
    const rate = [10, 30, 60][f % 3]; // frames in a second
    for (let k = 0; k < secs * rate; k++) {
      if (k % Math.round(rate * 1.5) === 0) stick = {climb: roll() < 0.55 ? 0 : (roll() - 0.55) * 2, turn: roll() < 0.5 ? 0 : (roll() - 0.5) * 2, ahead: roll() < 0.8 ? 1 : -1, side: roll() < 0.7 ? 0 : (roll() - 0.5) * 2, sport: roll() < 0.5};
      if (jet && k % Math.round(rate * 1.5) === 0) stick = {ahead: stick.ahead, side: stick.side, turn: stick.turn, lift: roll() < 0.35 ? 0 : roll() < 0.35 ? 1 : -1, fast: stick.sport, drop: roll() < 0.04};
      const was = d;
      d = craft.fly(d, stick, Math.min(1 / 30, 1 / rate));
      if (!near(d.x, d.y, 0)) break;
      steps++;
      bumps += d.bumped;
      low = Math.min(low, d.z - surface(d.x, d.y));
      for (const h of modules.decks.at(d.x, d.y)) under += h.open && d.z < h.z;
      roofs += jet && d.landed && !was.landed && d.z > surface(d.x, d.y) + 3;
      falls += jet && d.falling && !was.falling;
      const fault = jet ? through(was, d, 2.2) || through(was, d, 5.2) ? "goes through something" : d.z - surface(d.x, d.y) < -0.3 ? "is under the ground" : d.landed && !stands(d) ? "stands on air" : ""
        : through(was, d) ? "goes through something" : d.z - surface(d.x, d.y) < 5.4 ? "is too low" : "";
      if (fault) {
        faults.push(`flight ${f} ${fault} at ${[d.x, d.y, d.z].map(Math.round)}`);
        break;
      }
    }
  }
  return {triangles, steps, bumps, under, low, roofs, falls, faults};
}
