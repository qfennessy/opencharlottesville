// Detailed cars for the street life: the fourteen of Open Cars (charlottesville/cars/README.md, CC0). Illustration only: no
// vehicle, colour or plate is a record of a real car, and how often each kind appears is a guess, not a count.
//
// loadCars(THREE) resolves to {moving, parked, load, lengthFt} or rejects; life.mjs keeps its simple vehicles.js cars if
// it rejects. The far files come first. The near file of a kind is fetched when a car of that kind first comes close.
// Models face -Z in metres; everything returned here is in feet. Open Belmont has the same file: make later changes in both.
import {GLTFLoader} from "../../../viewer/node_modules/three/examples/jsm/loaders/GLTFLoader.js";
import {mergeGeometries} from "../../../viewer/node_modules/three/examples/jsm/utils/BufferGeometryUtils.js";
import {driver, probe, tireUV, tread} from "../../../tour/traffic/details.mjs";
import {plate as plateFaces, roadLight} from "../../../tour/traffic.mjs";

export const FT_PER_M = 3937 / 1200;
/**
 * The kinds of car. m: length. share: how many of each 40 cars (a guess). seat: how far the driver sits up and back from
 * the pose of details.mjs, in metres, so as to rest on this car's own seat.
 */
export const CARS = [
  {name: "city14", label: "tiny city car", m: 3.62, share: 1, seat: [-0.02, 0.15]},
  {name: "hatch16", label: "compact hatchback", m: 4.24, share: 3, seat: [-0.07, 0.1]},
  {name: "evhatch22", label: "tall electric hatchback", m: 4.41, share: 3, seat: [-0.01, 0]},
  {name: "sedan98", label: "older four-door sedan", m: 4.76, share: 3, seat: [-0.1, 0]},
  {name: "sedan18", label: "midsize sedan", m: 4.89, share: 6, seat: [-0.08, 0]},
  {name: "wagon15", label: "station wagon", m: 4.82, share: 3, seat: [-0.04, 0]},
  {name: "coupe19", label: "two-door sports coupe", m: 4.79, share: 1, seat: [-0.12, 0.12]},
  {name: "roadster95", label: "small open two-seater", m: 3.97, share: 1, seat: [-0.22, 0]},
  {name: "crossover21", label: "compact crossover", m: 4.65, share: 8, seat: [0.04, 0]},
  {name: "suv20", label: "large SUV", m: 5.22, share: 4, seat: [0.18, -0.15]},
  {name: "minivan22", label: "minivan", m: 5.12, share: 3, seat: [0.03, -0.2]},
  {name: "pickup94", label: "older two-door pickup", m: 5.15, share: 1, seat: [0.12, -0.2]},
  {name: "pickup22", label: "crew cab pickup", m: 5.52, share: 2, seat: [0.32, -0.2]},
  {name: "van19", label: "tall delivery van", m: 5.57, share: 1, seat: [0.13, -0.4]},
];
// Each kind as often as its share, spread out: a step of 11 through the 40 keeps neighbors in a row apart.
const ROW = CARS.flatMap((c, type) => Array(c.share).fill(type));
const MIX = ROW.map((_, k) => ROW[k * 11 % ROW.length]);
/** Paint chosen to read as ordinary street traffic; repeated by seed. */
export const PAINT = [0x6f97b8, 0x0f5a78, 0x2f6b4c, 0x27466f, 0xc22420, 0x7a828c, 0xe4e7e4, 0x24272c,
  0x9c2b30, 0xf4f0e6, 0x2468a4, 0xa9b8bd, 0xd0b27a];
/** Paint reflection strength: at the 1.84 of tour/traffic.mjs a dark roof mirrors the sky and reads as an open top. */
export const PAINT_REFLECTION = 0.65;
/** Tread sits this far above the road surface, as on the Memorial Drive ride. */
export const LIFT_FT = 0.127;

/** Which car and paint a seed draws (pure, for tests). A delivery van is white. */
export function pick(seed) {
  const n = Math.abs(Math.floor(seed)), type = MIX[n % MIX.length];
  return {type, paint: CARS[type].name === "van19" ? 0xe4e6e3 : PAINT[Math.floor(n / MIX.length) % PAINT.length], plate: 100 + (n * 37) % 900};
}
/** The length of the car that a seed draws, in feet. */
export const lengthFt = seed => CARS[pick(seed).type].m * FT_PER_M;

/** A plain number plate: no state's name or design, because no plate here is a record. */
function plainPlate(THREE, number) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 96;
  const c = canvas.getContext("2d");
  c.fillStyle = "#f6f4e9";
  c.fillRect(0, 0, 256, 96);
  c.strokeStyle = "#2f4966";
  c.lineWidth = 5;
  c.strokeRect(2, 2, 252, 92);
  c.fillStyle = "#234774";
  c.textAlign = "center";
  c.font = "bold 60px monospace";
  c.fillText("OC " + String(number).padStart(3, "0"), 128, 68);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return new THREE.MeshStandardMaterial({map, roughness: 0.46});
}

/** A geometry with plain float attributes, so meshes of different quantization can be merged. */
function plain(THREE, geometry, matrix) {
  const g = new THREE.BufferGeometry();
  for (const name of ["position", "normal", "uv"]) {
    const a = geometry.getAttribute(name);
    if (!a) continue;
    const out = new Float32Array(a.count * a.itemSize);
    for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) out[i * a.itemSize + k] = a.getComponent(i, k);
    g.setAttribute(name, new THREE.BufferAttribute(out, a.itemSize));
  }
  if (!g.getAttribute("uv")) g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(g.getAttribute("position").count * 2), 2));
  if (!g.getAttribute("normal")) g.computeVertexNormals();
  if (geometry.index) g.setIndex(Array.from(geometry.index.array));
  g.applyMatrix4(matrix);
  return g;
}

// What a part is drawn as where many parts share one material: a color for each. Others keep the color in their file.
const TONE = {glass: 0x1b262d, headlamp: 0xdfe5e8, reverse: 0xb9b7b2, tail: 0x8a0d0b, turn: 0xd8650f, whitewall: 0xe9e7dd, chrome: 0xb9bec3, alloy: 0x8f9498, rubber: 0x1c1d20};
const WHEEL = /wheel(front|rear)(left|right)$/;

export async function loadCars(THREE) {
  const loader = new GLTFLoader(), env = probe(THREE), shade = roadLight(THREE, false);
  const std = o => new THREE.MeshStandardMaterial(o);
  const M = {
    paint: new THREE.MeshPhysicalMaterial({roughness: 0.18, metalness: 0.54, clearcoat: 0.9, clearcoatRoughness: 0.077, envMap: env, envMapIntensity: PAINT_REFLECTION}),
    glass: std({color: 0x15232c, envMap: env, envMapIntensity: 1.55, metalness: 0.26, roughness: 0.085, opacity: 0.59, transparent: true, depthWrite: false}),
    headlamp: new THREE.MeshBasicMaterial({color: new THREE.Color(2.3, 2.66, 3.3)}),
    tail: std({color: 0x810504, emissive: 0xff1605, emissiveIntensity: 0.91, roughness: 0.18}),
    turn: std({color: 0xdf630d, roughness: 0.19}),
    reverse: std({color: 0x958b85, roughness: 0.2}),
    chrome: std({color: 0xc4c9ce, envMap: env, envMapIntensity: 1.9, roughness: 0.2, metalness: 0.88}),
    alloy: std({color: 0xa4a9ae, envMap: env, envMapIntensity: 1.9, roughness: 0.2, metalness: 0.88}),
    lens_clear: std({color: 0xe6ecf0, transparent: true, opacity: 0.25, depthWrite: false, roughness: 0.05}),
    tires: tread(THREE),
    rest: std({vertexColors: true, roughness: 0.62}), // the many dull parts of a near parked car, in one draw
    far: std({vertexColors: true, roughness: 0.45, envMap: env, envMapIntensity: 0.5}), // everything but the paint of a far car
  };
  const paints = new Map(), plates = new Map();
  const paintFor = color => {
    if (!paints.has(color)) paints.set(color, Object.assign(M.paint.clone(), {color: new THREE.Color(color)}));
    return paints.get(color);
  };
  const plateFor = number => {
    if (!plates.has(number)) plates.set(number, plainPlate(THREE, number));
    return plates.get(number);
  };
  const scale = new THREE.Matrix4().makeScale(FT_PER_M, FT_PER_M, FT_PER_M);
  // The contact shade lies on the road, just above it: the body stands LIFT_FT above the road, and a shade
  // at the body's foot would sit across the bottom of the tyres and read as a car floating over its shadow.
  const contacts = CARS.map(c => new THREE.PlaneGeometry(3.4, 6.2 * c.m / 4.28).rotateX(-Math.PI / 2).translate(0, (0.02 - LIFT_FT) / FT_PER_M, 0).applyMatrix4(scale));

  /** The parts of a model in feet, joined by group: {group: geometry}. groupOf(name) gives a part's group, or null to leave it out. */
  function join(model, groupOf) {
    const lists = {};
    model.updateMatrixWorld(true);
    model.traverse(o => {
      const group = o.isMesh && groupOf(o.userData.part);
      if (!group) return;
      const g = plain(THREE, o.geometry, new THREE.Matrix4().multiplyMatrices(scale, o.matrixWorld));
      if (group === "rest" || group === "far") {
        const color = TONE[o.userData.part] === undefined ? o.userData.tone : new THREE.Color(TONE[o.userData.part]), n = g.getAttribute("position").count, out = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) color.toArray(out, i * 3);
        g.setAttribute("color", new THREE.BufferAttribute(out, 3));
      }
      (lists[group] ||= []).push(g);
    });
    return Object.fromEntries(Object.entries(lists).map(([k, l]) => [k, l.length > 1 ? mergeGeometries(l, false) : l[0]]));
  }

  const fetchModel = async (type, far) => {
    const {scene: model} = await loader.loadAsync(new URL(`cars/${CARS[type].name}${far ? ".far" : ""}.glb`, document.baseURI).href);
    let hub = 0.33;
    model.traverse(o => {
      if (WHEEL.test(o.name)) hub = o.position.y; // the wheels stand on the ground at 0
      if (!o.isMesh) return;
      Object.assign(o.userData, {part: o.material.name, tone: o.material.color.clone(), keep: true});
      o.receiveShadow = true;
    });
    if (far) return {parts: join(model, part => part === "paint" ? "paint" : part === "lens_clear" ? null : "far")};
    model.traverse(o => {
      if (!o.isMesh) return;
      const part = o.userData.part;
      let up = o;
      while (up && !WHEEL.test(up.name)) up = up.parent;
      if (part === "whitewall") plateFaces(THREE, o);
      else if (part === "rubber" && up) {
        tireUV(THREE, o, hub);
        o.userData.part = "tires";
        o.material = M.tires;
      } else if (M[part]) o.material = M[part];
    });
    const parts = join(model, part => ["paint", "glass", "tires", "whitewall"].includes(part) ? part : part === "chrome" || part === "alloy" ? "chrome" : part === "lens_clear" ? null : "rest");
    return {model, parts, radiusFt: hub * FT_PER_M};
  };

  // After dark there is no bright sky for the paint and glass to mirror (life.mjs).
  const shine = day => {
    for (const m of [M.paint, M.glass, M.chrome, M.alloy, M.far, ...paints.values()]) m.envMapIntensity = (m.userData.env ??= m.envMapIntensity) * (day ? 1 : 0.12);
    api.shone = !day;
  };

  const far = await Promise.all(CARS.map((_, type) => fetchModel(type, true)));
  const near = CARS.map(() => null), asked = CARS.map(() => null);
  /** Fetch the near model of a kind, once. Resolves to whether it is there. */
  const load = type => asked[type] ||= fetchModel(type, false).then(m => (near[type] = m, true), e => (console.warn("A car did not load; its lighter model stays.", e), false));

  /** One moving car: {object, far, pose(x, y, heading, elevation, travelledFt)}, or null while its near model is not here. Shared buffers carry userData.keep. */
  function moving(seed, light = false) {
    const {type, paint, plate} = pick(seed), t = near[type];
    if (!light && !t) return null;
    const body = new THREE.Group(), wheels = [];
    if (light) for (const [k, g] of Object.entries(far[type].parts)) body.add(new THREE.Mesh(g, k === "paint" ? paintFor(paint) : M.far));
    else {
      const object = t.model.clone();
      object.traverse(o => {
        if (WHEEL.test(o.name)) wheels.push(o);
        if (o.userData.part === "paint") o.material = paintFor(paint);
        else if (o.userData.part === "whitewall") o.material = plateFor(plate);
      });
      const person = driver(THREE, 0, seed % 4), [up, back] = CARS[type].seat;
      person.position.y += up;
      person.position.z += back;
      person.name = "driver";
      object.add(person);
      object.scale.setScalar(FT_PER_M);
      body.add(object);
    }
    const dark = new THREE.Mesh(contacts[type], shade);
    dark.renderOrder = 2;
    body.add(dark);
    for (const o of body.children) o.userData.keep = true;
    body.name = CARS[type].label;
    return {
      object: body,
      far: light,
      tilt: new THREE.Quaternion(),
      // `turn`, when given, is the whole orientation (heading and lean on a slope); else heading alone.
      pose(x, y, heading, elevation, travelled, turn = null) {
        body.position.set(x, elevation + LIFT_FT, -y);
        if (turn) body.quaternion.copy(turn);
        else body.rotation.set(0, -heading, 0);
        for (const w of wheels) w.rotation.x = -travelled / t.radiusFt;
      },
    };
  }

  /**
   * Parked cars of one kind as instanced meshes, one for each material, so a street of parked cars costs a few draw
   * calls. `light` gives the lighter model. Returns {type, meshes: [InstancedMesh], set(i, matrix, color), count(n)}, or
   * null while the near model is not here.
   */
  function parked(type, capacity, light = false) {
    const t = light ? far[type] : near[type];
    if (!t) return null;
    const meshes = [["shade", contacts[type]], ...Object.entries(t.parts)].map(([part, geometry]) => {
      const mat = part === "shade" ? shade : part === "whitewall" ? plateFor(200 + type) : M[part];
      const mesh = new THREE.InstancedMesh(geometry, mat, capacity);
      mesh.name = `parked ${CARS[type].label}${light ? " (far)" : ""}`;
      // Only the painted body casts a sun shadow: the rest would multiply the shadow pass for little gain.
      mesh.castShadow = part === "paint";
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.raycast = () => {};
      if (part === "shade") mesh.renderOrder = 2;
      mesh.userData.paint = part === "paint";
      return mesh;
    });
    const color = new THREE.Color();
    return {
      type,
      meshes,
      set(i, matrix, paint) {
        for (const mesh of meshes) {
          mesh.setMatrixAt(i, matrix);
          if (mesh.userData.paint) mesh.setColorAt(i, color.set(paint));
        }
      },
      count(n) {
        for (const mesh of meshes) {
          mesh.count = n;
          mesh.instanceMatrix.needsUpdate = true;
          if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        }
      },
    };
  }

  const api = {moving, parked, load, liftFt: LIFT_FT, shine, shone: false};
  return api;
}
