// The distance: what lies beyond the walk's loading range, so a street ends in a roofline and hills
// rather than a white band. Illustrated mode only; Geometry mode hides it, since it is simplified.
//
// - Distant ground: the USGS terrain grid (data.terrain) as one mesh at its full 125 ft spacing, the
//   drawn only beyond the loaded range (a shader discard inside it) and kept below the near ground
//   where the two overlap (farGround in geo.mjs), so it never covers a street. Its colour is illustration; beyond the city line it follows the
//   land cover map (cover.mjs).
// - Distant skyline: MassGIS outlines simplified to turned boxes (data/medford/walk/skyline/boxes.gz,
//   built by medford_walk/skyline.py), raised to the City's recorded height (data.heights, so the City
//   switch removes them) and drawn as one instanced mesh for every structure whose tile is not built.
//   A structure with no recorded height is left out. Wall tones are illustration.
// Both take the scene fog, so they fade into the same haze as the sky's horizon (light.mjs).
//
// Interface: createDistance(ctx) -> {mode(), frame(), streets(), stats(),
//              find(ray, slack) -> {box: {row, tile, x, y, …}, d} or null: the far building that a click means (far.mjs)
//              mark(box or null): shows which box was chosen}
import {again, body} from "./again.mjs";
import {nearestBox} from "./far.mjs";
import {orientedBox, outlines} from "./fronts.mjs";
import {eraMaterial} from "./time.mjs";
import {farGroundSteps} from "./geo.mjs";
import {fromSteps} from "./steps.mjs";

const SKYLINE = "data/walk/skyline.json";
const FAR = 12000, FAR_PHONE = 7000; // ft: farther structures are lost in the haze

async function getBoxes() {
  return fromSteps(await again(async () => JSON.parse(await body(SKYLINE))));
}

// Hide the near field: the loaded tiles draw it. Horizontal distance from the camera, per fragment.
// From the air a picture of the streets lies over it (farPicture in air.mjs). `air`: {on, map, box: west, south, size}.
function beyond(material, near, air) {
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, {farFrom: near, airOn: air.on, airMap: air.map, airBox: air.box});
    shader.vertexShader = "varying vec2 vFarAt, vFarPlace;\n" + shader.vertexShader.replace("#include <project_vertex>",
      "#include <project_vertex>\nvFarPlace = (modelMatrix * vec4(transformed, 1.)).xz;\nvFarAt = vFarPlace - cameraPosition.xz;");
    shader.fragmentShader = "uniform float farFrom, airOn;\nuniform vec3 airBox;\nuniform sampler2D airMap;\nvarying vec2 vFarAt, vFarPlace;\n" + shader.fragmentShader.replace("void main() {",
      "void main() {\n  if (dot(vFarAt, vFarAt) < farFrom * farFrom) discard;").replace("#include <color_fragment>", `#include <color_fragment>
  if (airOn > .5) {
    vec2 at = (vec2(vFarPlace.x, -vFarPlace.y) - airBox.xy) / airBox.z, rim = min(at, 1. - at);
    if (min(rim.x, rim.y) > 0.) diffuseColor.rgb = mix(diffuseColor.rgb, texture2D(airMap, at).rgb, smoothstep(0., .08, min(rim.x, rim.y)));
  }`);
  };
  material.customProgramCacheKey = () => "medford-distance";
  return material;
}

export function createDistance(ctx) {
  const {THREE, scene, camera, data} = ctx;
  const group = new THREE.Group();
  group.name = "distance";
  group.visible = false;
  scene.add(group);
  const near = {value: 1e9}, air = {on: {value: 0}, map: {value: null}, box: {value: new THREE.Vector3()}};
  let land = null, skyline = null, boxes = null, loading = null, dirty = true, shown = 0, drawn = [], marked = null;

  function* buildLand() {
    // Phones take half the posts. Inside the walk range the mesh is discarded, so the coarser
    // triangles only ever show past the ground tiles.
    const t = data.terrain, step = ctx.phone() ? 200 : 100;
    const {cols, rows, z: level, falls} = yield* farGroundSteps(t, step);
    const pos = new Float32Array(cols * rows * 3), col = new Float32Array(cols * rows * 3);
    const low = new THREE.Color(0x8c9278), high = new THREE.Color(0x6f805c), c = new THREE.Color(), over = new THREE.Color();
    for (let r = 0; r < rows; r++) {
      yield;
      for (let k = 0; k < cols; k++) {
        const x = t.west + k * step, y = t.north - r * step, i = r * cols + k, z = level[i] - 1;
        pos.set([x, z, -y], 3 * i);
        // Higher ground in Medford is mostly the wooded Fells: a little greener with height. Illustration.
        c.copy(low).lerp(high, Math.min(1, Math.max(0, (z - 380) / 250)));
        // Beyond the city line, forest, field, pavement and water (cover.mjs). The broken tone of the forest is illustration.
        const [red, green, blue, strength] = data.cover ? data.cover.blend(x, y, false) : [0, 0, 0, 0];
        if (strength) {
          const forest = blue < green * 0.75 && red < green * 0.85, grain = forest ? 0.82 + (((k * 73856093) ^ (r * 19349663)) >>> 3) % 37 / 100 : 1;
          c.lerp(over.setRGB(red / 255, green / 255, blue / 255, THREE.SRGBColorSpace).multiplyScalar(grain), strength);
        }
        col.set([c.r, c.g, c.b], 3 * i);
      }
    }
    yield;
    const index = [];
    for (let r = 0; r < rows - 1; r++)
      for (let k = 0; k < cols - 1; k++) {
        const nw = r * cols + k, ne = nw + 1, sw = nw + cols, se = sw + 1;
        if (falls[nw]) index.push(nw, sw, se, nw, se, ne);
        else index.push(sw, se, ne, sw, ne, nw);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    g.setIndex(index);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, beyond(new THREE.MeshLambertMaterial({vertexColors: true}), near, air));
    m.name = "Distant ground";
    m.userData = {illustration: "distant ground: USGS terrain beyond the walk range, in an illustrated colour; beyond the city, forest, field, pavement and water from the USGS land cover map", kind: "distance"};
    m.frustumCulled = false;
    m.raycast = () => {};
    return m;
  }

  function buildSkyline(count) {
    // A unit box standing on its base, without the base: four walls and a roof, ten triangles.
    const g = new THREE.BoxGeometry(1, 1, 1);
    g.translate(0, 0.5, 0);
    g.clearGroups();
    g.setIndex(Array.from(g.index.array).filter((_, k) => Math.floor(k / 6) !== 3)); // face 3 is -y
    const m = new THREE.InstancedMesh(g, eraMaterial(new THREE.MeshLambertMaterial()), count);
    g.setAttribute("era", new THREE.InstancedBufferAttribute(new Float32Array(2 * count), 2)); // the year built (time.mjs)
    m.name = "Distant skyline";
    m.userData = {illustration: "distant skyline: building outlines simplified to boxes at their recorded heights; tones are illustration", kind: "distance"};
    m.frustumCulled = false;
    m.raycast = () => {};
    m.count = 0;
    return m;
  }

  const c2 = new THREE.Color();
  const tones = [0xc9bca8, 0xb7a58f, 0xa88c78, 0xd2ccbf, 0xbab4a8, 0x9e8a7c].map(h => new THREE.Color(h));
  const mat = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), s = new THREE.Vector3();

  function fill() {
    dirty = false;
    if (!boxes || !skyline) return;
    const heights = data.heights, built = ctx.W.tiles, cx = camera.position.x, cy = -camera.position.z;
    const far = ctx.phone() ? FAR_PHONE : FAR;
    let n = 0;
    drawn = [];
    const b2 = ctx.get("buildings");
    if (heights) {
      const then = ctx.get("then");
      for (const b of [...boxes.rows, ...(then?.boxes() || [])]) {
        if (n >= skyline.instanceMatrix.count) break;
        const [row, i, j, x, y, hl, hw, turn, top] = b;
        if (built.has(i + "_" + j) || then?.hidesRow(row)) continue;
        const h = heights.get(row), z = data.terrain.surface(x, y) - 1, ft = top ? top - z : h?.ft + (h?.off || 0) + 1;
        if (!(ft > 0)) continue;
        if ((x - cx) ** 2 + (y - cy) ** 2 > far * far) continue;
        q.setFromAxisAngle(up, (turn * Math.PI) / 180);
        mat.compose(p.set(x, z, -y), q, s.set(2 * hl, ft, 2 * hw));
        skyline.setMatrixAt(n, mat);
        drawn.push({row, tile: i + "_" + j, x, y, z, hl, hw, turn, ft});
        skyline.geometry.attributes.era.setX(n, b2 && b2.built(row) || 1);
        // [integration r2] the buildings piece's own wall tone for the structure when it has one
        const tone = b2 && b2.wallTone ? b2.wallTone(row, 4 * hl * hw) : null;
        skyline.setColorAt(n, tone ? c2.set(tone) : tones[row % tones.length]);
        n++;
      }
    }
    skyline.count = shown = n;
    skyline.instanceMatrix.needsUpdate = true;
    skyline.geometry.attributes.era.needsUpdate = true;
    if (skyline.instanceColor) skyline.instanceColor.needsUpdate = true;
  }

  function load() {
    if (loading) return loading;
    loading = getBoxes().then(d => {
      // A building with several measured roof levels is a box for each.
      const rows = d.rows.flatMap(b => data.levels?.get(b[0])?.parts.flatMap(([top, polys]) => outlines([0, 0, 0, 0, 0, polys]).map(o => {
        const f = orientedBox(o.pts, o.area);
        return [b[0], b[1], b[2], f.cx, f.cy, f.L, f.W, Math.atan2(f.ay, f.ax) * 180 / Math.PI, top];
      })) || [b]);
      boxes = {...d, rows};
      skyline = buildSkyline(rows.length + 1500); // and the buildings of an old map (then.mjs)
      skyline.setColorAt(0, tones[0]);
      group.add(skyline);
      dirty = true;
    }).catch(err => (failed = true, console.warn("The distant skyline could not load: " + err.message)));
    return loading;
  }

  function mode() {
    const on = ctx.style().name === "illustrated";
    group.visible = on;
    if (!on) return;
    if (!ctx.W.opening && data.whole) start();
    dirty = true;
  }

  // The far ground and the skyline come after the street is on screen.
  let building = null, failed = false;
  function start() {
    if (!land) building ??= buildLand();
    load();
  }
  ctx.on("whole", () => ((dirty = true), group.visible && start()));

  // The tiles in range change as the walker moves; refill on the next frame after any change.
  ctx.on("tile", () => (dirty = true));
  ctx.on("untile", () => (dirty = true));
  ctx.get("buildings").ready().then(() => (dirty = true)); // the years come with the fronts file

  function frame() {
    if (!group.visible) return;
    if (building && !ctx.W.opening) {
      const r = ctx.get("pace").run(building, 8);
      if (r.done) {
        group.add((land = r.value));
        building = null;
      }
    }
    // The loaded range, less a margin for the tile squares and the fog's own fade.
    near.value = Math.max(300, data.radius(ctx.state.mode) - 150);
    if (dirty && ctx.ready()) fill();
  }

  // The chosen building: a bright shell a little larger than each of its boxes, which stays until the card closes.
  const shells = [];
  let glow = null;
  function mark(box) {
    if (box === marked) return;
    marked = box;
    const parts = box ? drawn.filter(b => b.row === box.row) : [];
    if (parts.length && !glow) {
      const g = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), look = {transparent: true, fog: false, depthWrite: false};
      glow = {g, edges: new THREE.EdgesGeometry(g), wall: new THREE.MeshBasicMaterial({...look, color: 0xffb21a, opacity: 0.5}), line: new THREE.LineBasicMaterial({...look, color: 0xff8a00})};
    }
    parts.slice(shells.length).forEach(() => {
      const s = new THREE.Group();
      s.add(new THREE.Mesh(glow.g, glow.wall), new THREE.LineSegments(glow.edges, glow.line));
      s.userData = {marker: "the far building whose card is open"};
      shells.push(s);
      scene.add(s);
    });
    shells.forEach((s, k) => {
      const b = parts[k];
      s.visible = !!b;
      if (!b) return;
      s.position.set(b.x, b.z, -b.y);
      s.rotation.y = b.turn * Math.PI / 180;
      // Far away the shell stands farther off its box, or the two flicker into each other.
      const more = Math.max(2, Math.hypot(b.x - camera.position.x, b.y + camera.position.z) / 900);
      s.scale.set(2 * b.hl + 2 * more, b.ft + more, 2 * b.hw + 2 * more);
    });
  }

  return {
    mode,
    frame,
    mark,
    boxes: () => drawn, // for the checks
    find: (ray, slack) => (group.visible && skyline ? nearestBox(ray, drawn, slack) : null),
    air,
    streets: () => (dirty = true),
    settled: () => !group.visible || (!!land && (!!boxes || failed)),
    stats: () => ({skyline: shown, ground: !!land}),
  };
}
