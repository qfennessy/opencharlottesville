// Detailed cars for the street life: the three CC0 vehicle meshes of the Central Square study
// (tour/traffic/README.md has their source, licence and measurements) and three of our own, finished the way
// tour/traffic.mjs and the Memorial Drive ride finish them. Illustration only: no vehicle, colour or
// plate is a record of a real car.
//
// loadCars(THREE) resolves to {moving(seed), parked(count)} or rejects; life.mjs keeps its simple
// vehicles.js cars if it rejects. Models face -Z in metres; everything returned here is in feet.
import {GLTFLoader} from "../../../viewer/node_modules/three/examples/jsm/loaders/GLTFLoader.js";
import {MeshoptDecoder} from "../../../viewer/node_modules/three/examples/jsm/libs/meshopt_decoder.module.js";
import {mergeGeometries} from "../../../viewer/node_modules/three/examples/jsm/utils/BufferGeometryUtils.js";
import {driver, probe, tread, sill, fascia} from "../../../tour/traffic/details.mjs";
import {finish, roadLight} from "../../../tour/traffic.mjs";

export const FT_PER_M = 3937 / 1200;
/**
 * Type order: 0 electric sedan, 1 utility, 2 fastback (from the Central Square study, tour/traffic), then our
 * own 3 pickup, 4 minivan, 5 roadster (charlottesville/cars/README.md). Fetched, not bundled, once the walk is open.
 */
export const SOURCES = [...["evsedan24", "suv90", "fastback24"].map(n => "tour/traffic/" + n + ".glb"),
  ...["pickup22", "minivan22", "roadster95"].map(n => "cars/" + n + ".glb")];
/** The same six seen from farther off, 4,600 to 7,400 triangles each. There a fastback is drawn as the sedan. */
export const FAR = ["evsedan24", "suv90", "evsedan24", "pickup22", "minivan22", "roadster95"].map(n => "cars/" + n + ".far.glb");
const NAMES = ["electric sedan", "utility", "fastback", "pickup", "minivan", "roadster"];
const TIRE_M = [0.40449, 0.36975, 0.40449, 0.415, 0.36, 0.30];
/** How far the driver sits from the sedan's: up, and forward (metres). */
const SEAT_M = [[0, 0], [0, 0], [0, 0], [0.31, -0.39], [0.08, -0.29], [-0.225, -0.01]];
/** Paint chosen to read as ordinary street traffic; repeated by seed. */
export const PAINT = [0x6f97b8, 0x0f5a78, 0x2f6b4c, 0x27466f, 0xc22420, 0x7a828c, 0xe4e7e4, 0x24272c,
  0x9c2b30, 0xf4f0e6, 0x2468a4, 0xa9b8bd, 0xd0b27a];
/** Paint reflection strength (tour/traffic.mjs uses 1.84). */
export const PAINT_REFLECTION = 0.65;
/** Tread sits this far above the road surface, as on the Memorial Drive ride. */
export const LIFT_FT = 0.127;

/** Which cars stand on a street, by type: one in sixteen is the roadster. The shares are a guess, not a count. */
export const MIX = [0, 1, 3, 4, 2, 1, 3, 0, 4, 1, 5, 3, 2, 0, 1, 4];
/** Which model and paint a seed draws (pure, for tests). */
export function pick(seed) {
  const n = Math.abs(Math.floor(seed));
  return {type: MIX[n % MIX.length], paint: PAINT[Math.floor(n / MIX.length) % PAINT.length], plate: 100 + (n * 37) % 900};
}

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

export async function loadCars(THREE) {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const env = probe(THREE), tires = tread(THREE);
  const load = far => async (url, type) => {
    const {scene: model} = await loader.loadAsync(new URL(url, document.baseURI).href);
    if (!far && (type === 0 || type === 2)) {
      sill(THREE, model);
      fascia(THREE, model, type === 2, env);
    }
    finish(THREE, model, type === 1, env, tires);
    // Medford's daylight is brighter than the Central Square study's: at the study's reflection strength
    // a dark roof mirrors the probe's sky and reads as an open top.
    model.traverse(o => { if (o.material?.name === "paint") o.material.envMapIntensity = PAINT_REFLECTION; });
    return {model, shadow: roadLight(THREE, type === 1), radiusFt: TIRE_M[type] * FT_PER_M};
  };
  const [types, farTypes] = await Promise.all([Promise.all(SOURCES.map(load(false))), Promise.all(FAR.map(load(true)))]);
  // The contact shade lies on the road, just above it: the body stands LIFT_FT above the road, and a shade
  // at the body's foot would sit across the bottom of the tyres and read as a car floating over its shadow.
  const contact = new THREE.PlaneGeometry(3.4, 6.2).rotateX(-Math.PI / 2).translate(0, (0.02 - LIFT_FT) / FT_PER_M, 0);
  const paints = new Map(), plates = new Map();
  const paintFor = (type, color) => {
    const key = type + ":" + color;
    if (!paints.has(key)) {
      let base = null;
      types[type].model.traverse(o => { if (o.material?.name === "paint") base = o.material; });
      const m = base.clone();
      m.color.set(color);
      paints.set(key, m);
    }
    return paints.get(key);
  };
  const plateFor = number => {
    if (!plates.has(number)) plates.set(number, plainPlate(THREE, number));
    return plates.get(number);
  };

  /** One moving car: {object, pose(x, y, heading, elevation, travelledFt)}. Shared buffers carry userData.keep. */
  function moving(seed) {
    const {type, paint, plate} = pick(seed), t = types[type];
    const object = t.model.clone(), wheels = [];
    object.traverse(o => {
      if (/wheel(front|rear)(left|right)$/.test(o.name)) wheels.push(o);
      if (!o.isMesh) return;
      o.userData.keep = true;
      o.castShadow = false;
      if (o.material?.name === "paint") o.material = paintFor(type, paint);
      else if (o.material?.name === "whitewall") o.material = plateFor(plate);
    });
    const person = driver(THREE, type, seed % 4);
    person.position.y += SEAT_M[type][0];
    person.position.z += SEAT_M[type][1];
    object.add(person);
    const shade = new THREE.Mesh(contact, t.shadow);
    shade.userData.keep = true;
    shade.renderOrder = 2;
    object.add(shade);
    object.scale.setScalar(FT_PER_M);
    const body = new THREE.Group();
    body.add(object);
    body.name = NAMES[type];
    return {
      object: body,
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
   * Parked cars as instanced meshes: per model type, one merged geometry per material, so a
   * street of parked cars costs a few draw calls. `far` gives the lighter models. Returns [{type, meshes: [InstancedMesh], set(i, matrix, color), count(n)}].
   */
  function parked(capacity, far = false) {
    return (far ? farTypes : types).map((t, type) => {
      const groups = new Map();
      t.model.updateMatrixWorld(true);
      const scale = new THREE.Matrix4().makeScale(FT_PER_M, FT_PER_M, FT_PER_M);
      t.model.traverse(o => {
        if (!o.isMesh) return;
        let m = o.material;
        if (m.name === "whitewall") m = plateFor(200 + type);
        if (!groups.has(m)) groups.set(m, []);
        const at = new THREE.Matrix4().multiplyMatrices(scale, o.matrixWorld);
        // The fascia trim (details.mjs) is itself instanced: each piece at its own place, not one at the origin.
        if (o.isInstancedMesh) {
          const piece = new THREE.Matrix4();
          for (let i = 0; i < o.count; i++) {
            o.getMatrixAt(i, piece);
            groups.get(m).push(plain(THREE, o.geometry, piece.premultiply(at)));
          }
        } else groups.get(m).push(plain(THREE, o.geometry, at));
      });
      groups.set(t.shadow, [contact.clone().applyMatrix4(scale)]);
      const meshes = [];
      for (const [material, list] of groups) {
        const geometry = list.length > 1 ? mergeGeometries(list, false) : list[0];
        if (!geometry) continue;
        let mat = material;
        if (material.name === "paint") {
          mat = material.clone();
          mat.color.set(0xffffff);
        }
        const mesh = new THREE.InstancedMesh(geometry, mat, capacity);
        mesh.name = "parked " + NAMES[type] + (far ? " (far)" : "");
        // Only the painted body casts a sun shadow: the rest would multiply the shadow pass for little gain.
        mesh.castShadow = material.name === "paint";
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        mesh.raycast = () => {};
        if (material === t.shadow) mesh.renderOrder = 2;
        mesh.userData.paint = material.name === "paint";
        meshes.push(mesh);
      }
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
    });
  }

  return {moving, parked, liftFt: LIFT_FT};
}
