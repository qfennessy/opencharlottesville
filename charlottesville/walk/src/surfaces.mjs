// Paving materials for the illustrated street section, built from the shared Open Cambridge pieces:
// viewer/grain.js (normal and roughness grain), viewer/paving-grain.mjs (the aggregate, binder and
// fissure tile, leaf debris and worn paint), viewer/paving-stone.mjs (concrete slab joints, brick,
// granite kerbs and the tagged street stone shader), viewer/memorial-lawn.mjs (mown turf),
// viewer/finishes.js (base textures) and journey/central/sidewalk.mjs (the concrete panel texture).
// Nothing Cambridge-authored comes in: the Medford road and sidewalk shaders below are written here,
// keyed only to Medford's own surface kinds.
//
// Contact shade: one canvas a block, in world space, darkens the ground along walls (red) and marks
// the gutter beside each kerb (green lowered); the road shader reads the difference as the gutter.
//
// Interface: createSurfaces(THREE, {pixels, anisotropy}) -> {mats, prepare(group, walls, kerbs, x, y)}
//   mats       {pave, walk, grass, curb}: {mat, w, h} as viewer/ground.js Batch reads them
//   prepare    adds the uv1 field coordinates to a block's meshes and returns a function that paints
//              the field for that block; call it when the block is swapped in.
import {materials as finishMaterials} from "../../../viewer/finishes.js";
import {grainMaps} from "../../../viewer/grain.js";
import {pavingGLSL, pavingGrain} from "../../../viewer/paving-grain.mjs";
import {stoneGLSL, streetStone} from "../../../viewer/paving-stone.mjs";
import {grassFinish} from "../../../viewer/memorial-lawn.mjs";
import {LAWN} from "./cover.mjs";
import {sidewalk} from "../../../journey/central/sidewalk.mjs";

// Kinds carried by the sidewalk batch (pavingType): see streets.mjs.
export const KIND = {concrete: 1, brick: 2, asphalt: 3, earth: 4, loose: 5, infield: 6};

// Asphalt: crushed stone, binder age, sealed cracks, a darker gutter with leaf litter beside the kerb,
// and a lighter, polished wheel path is left out because the records do not say where lanes run.
function roadFinish(shader) {
  shader.uniforms.pvBed = {value: pavingGrain()};
  shader.fragmentShader = pavingGLSL + shader.fragmentShader.replace("#include <color_fragment>", `
    #include <color_fragment>
    {
      vec2 pointFt=(cameraPosition-vViewPosition*mat3(viewMatrix)).xz;
      vec4 grit=texture2D(pvBed,pointFt*.089);
      vec4 mottle=texture2D(pvBed,pointFt*.0157);
      vec4 age=texture2D(pvBed,pointFt*.0023);
      vec4 crack=texture2D(pvBed,pointFt*.0061);
      float pixel=length(fwidth(pointFt));
      float nearFt=1.-smoothstep(.06,.46,pixel);
      vec2 shade=texture2D(aoMap,vAoMapUv).rg;
      float gutter=clamp((shade.r-shade.g)*1.45,0.,1.);
      vec3 binder=mix(vec3(.168,.174,.186),vec3(.292,.28,.266),clamp(age.b*1.32+mottle.b*.38-.35,0.,1.));
      binder*=1.+.74*(grit.r-.46)+.21*(grit.g-.5)+.32*(mottle.r-.46);
      // Sealed cracks: wide, soft tar bands at the larger scale, fine fissures close by.
      float seam=smoothstep(.15,.81,mottle.a)*smoothstep(.16,.69,age.b);
      float tar=smoothstep(.22,.7,crack.a)*(1.-smoothstep(.5,2.4,pixel));
      binder=mix(binder,vec3(.075,.074,.073)*(.68+grit.r),max(seam*nearFt*.6,tar*.42));
      // Close by: a second, finer set of the tile's tar-filled fissures (turned and rescaled so the
      // two sets never line up), dark hairline cracks about 2 in wide where the surface is older.
      float fine=texture2D(pvBed,mat2(.8,-.6,.6,.8)*pointFt*.0215+.37).a;
      float hair=smoothstep(.16,.62,fine)*smoothstep(.12,.4,age.b+mottle.g*.4)*(1.-smoothstep(.05,.24,pixel));
      binder=mix(binder,vec3(.07,.068,.066)*(.8+grit.r*.5),hair*.6);
      binder*=1.+.22*(grit.r-.46)*nearFt;
      binder=mix(binder,vec3(.26,.2,.135)*(.68+grit.r),gutter*mottle.b*.58);
      binder*=1.-.36*gutter*gutter;
      // Far away the grain averages to the same tone the far ground is painted in.
      diffuseColor.rgb=mix(diffuseColor.rgb,pvDebris(binder,pointFt,gutter,pixel),1.-smoothstep(195.,510.,length(vViewPosition)));
      diffuseColor.rgb*=1.-.42*(1.-shade.r);
    }
  `);
}

// Sidewalks and paths: five foot concrete slabs squared to each walk, brick in running bond, asphalt,
// tree pit soil, loose gravel and ball-field infield clay, by the kind each polygon carries.
function walkFinish(shader) {
  shader.uniforms.pvBed = {value: pavingGrain()};
  shader.vertexShader = "attribute float pavingType; varying float pvKind;\n" +
    shader.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\npvKind=pavingType;");
  shader.fragmentShader = "varying float pvKind;\n" + pavingGLSL + stoneGLSL +
    shader.fragmentShader.replace("#include <color_fragment>", `
    #include <color_fragment>
    {
      vec2 p=(cameraPosition-vViewPosition*mat3(viewMatrix)).xz;
      float pixel=length(fwidth(p));
      vec4 grit=texture2D(pvBed,p*.092);
      vec4 dust=texture2D(pvBed,p*.017);
      vec3 c;
      if(pvKind>5.5){
        vec4 pebble=texture2D(pvBed,p*.31);
        c=mix(vec3(.50,.33,.20),vec3(.66,.46,.30),dust.b)*(.86+.28*grit.r)*(1.-.12*pebble.a);
      }else if(pvKind>4.5){
        vec4 pebble=texture2D(pvBed,p*.31);
        c=mix(vec3(.30,.27,.22),vec3(.52,.47,.39),pebble.r)*(.78+.4*dust.b)*(1.-.35*pebble.a);
      }else if(pvKind>3.5){
        vec3 earth=mix(vec3(.061,.032,.017),vec3(.18,.108,.052),dust.b);
        c=pvDebris(earth*(.24+grit.r+grit.g*.64),p,1.,pixel);
      }else if(pvKind>2.5){
        vec3 asphalt=mix(vec3(.16,.162,.166),vec3(.285,.268,.246),dust.b);
        c=asphalt*(.42+grit.r+grit.g*.24)*(1.-.56*dust.a);
      }else if(pvKind>1.5){
        c=pvClay(p,vMapUv*5.)*vec3(1.42,1.36,1.3);
      }else{
        c=pvConcrete(p,vMapUv);
      }
      vec2 shade=texture2D(aoMap,vAoMapUv).rg;
      diffuseColor.rgb=c*(1.-.42*(1.-shade.r));
    }
  `);
}

// Matte under a low sun: worn asphalt and broom-finished concrete scatter, they do not shine. The
// Medford default sun (light.mjs TUNE, about 19 degrees up from the south-east) sits ahead of most
// opening views, where a GGX lobe at the grain's roughness (about 0.8) washes the road silver. The
// roughness is floored and the direct specular cut to a trace so asphalt stays darker than the walk.
const matte = (floor, keep) => shader => {
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>
      roughnessFactor = max(roughnessFactor, ${floor.toFixed(2)});`)
    .replace("#include <aomap_fragment>", `reflectedLight.directSpecular *= ${keep.toFixed(2)};
      reflectedLight.indirectSpecular *= ${keep.toFixed(2)};
      #include <aomap_fragment>`);
};
export const MATTE = {road: [0.97, 0.12], walk: [0.93, 0.35]};

// Water: dark river green-blue, a slow two-scale ripple in the normal, and the sky's horizon tone
// mixed in by the Fresnel term (no reflection pass: no extra render). The sun glints off the ripple.
function waterFinish(shader) {
  shader.uniforms.wtTime = {value: 0};
  shader.uniforms.wtSky = {value: new Float32Array([0.5, 0.66, 0.8])};
  (waterFinish.all ??= []).push(shader.uniforms);
  shader.fragmentShader = "uniform float wtTime; uniform vec3 wtSky;\n" + shader.fragmentShader
    .replace("#include <normal_fragment_maps>", `
      vec2 wp=(cameraPosition-vViewPosition*mat3(viewMatrix)).xz;
      vec3 r1=texture2D(normalMap,wp*.021+vec2(wtTime*.011,wtTime*.007)).xyz*2.-1.;
      vec3 r2=texture2D(normalMap,wp*.057-vec2(wtTime*.016,-wtTime*.009)).xyz*2.-1.;
      vec2 rip=(r1.xy+r2.xy)*normalScale*.5;
      normal=normalize(normal+mat3(viewMatrix)*vec3(rip.x,0.,rip.y));
    `)
    .replace("#include <opaque_fragment>", `
      float wtF=pow(1.-clamp(dot(normalize(vViewPosition),normal),0.,1.),3.2);
      outgoingLight=mix(outgoingLight,wtSky,clamp(.06+.5*wtF,0.,.5));
      #include <opaque_fragment>`);
}

function chain(mat, key, ...steps) {
  const before = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    if (before) before.call(mat, shader, renderer);
    for (const s of steps) s(shader);
  };
  mat.customProgramCacheKey = () => "medford-ground-" + key;
  mat.userData.shared = true;
  return mat;
}

// Forest and field beyond the city line (cover.mjs) on the lawns of the street section: the same colours as the
// painted ground past it, as a tint of the turf.
function coverTurf(THREE, cover) {
  const {west, north, cell, cols, rows} = cover.grid;
  const map = new THREE.DataTexture(cover.pixels(true), cols, rows);
  map.colorSpace = THREE.SRGBColorSpace;
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return shader => {
    shader.uniforms.coverMap = {value: map};
    shader.uniforms.coverBox = {value: new THREE.Vector4(west, north, cols * cell, rows * cell)};
    shader.uniforms.coverLawn = {value: new THREE.Color(LAWN)};
    shader.fragmentShader = "uniform sampler2D coverMap; uniform vec4 coverBox; uniform vec3 coverLawn;\n" +
      // Smooth noise, about 25 ft across: the broken tone of the woods, as on the painted ground.
      "float coverNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); vec4 h = fract(sin(vec4(dot(i, vec2(127.1, 311.7)), dot(i + vec2(1., 0.), vec2(127.1, 311.7)), dot(i + vec2(0., 1.), vec2(127.1, 311.7)), dot(i + 1., vec2(127.1, 311.7)))) * 43758.5453); return mix(mix(h.x, h.y, f.x), mix(h.z, h.w, f.x), f.y); }\n" +
      shader.fragmentShader.replace("#include <alphamap_fragment>",
        "#include <alphamap_fragment>\nvec4 coverAt = texture2D(coverMap, vec2(parkPosition.x - coverBox.x, coverBox.y + parkPosition.y) / coverBox.zw);\ndiffuseColor.rgb *= mix(vec3(1.), coverAt.rgb / coverLawn, coverAt.a);\ndiffuseColor.rgb *= 1. + (coverNoise(parkPosition / 24.) - .5) * coverAt.a * smoothstep(.22, .15, coverAt.g);");
  };
}

export function createSurfaces(THREE, {pixels = 1024, anisotropy = 4, cover = null} = {}) {
  const base = finishMaterials();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = pixels;
  const field = new THREE.CanvasTexture(canvas);
  field.channel = 1;
  field.anisotropy = 2;
  const g2 = canvas.getContext("2d");
  g2.fillStyle = "#fff";
  g2.fillRect(0, 0, pixels, pixels);

  const standard = (map, pavement) => {
    const m = new THREE.MeshStandardMaterial({map, side: THREE.DoubleSide, vertexColors: true, ...grainMaps(pavement)});
    for (const t of [m.normalMap, m.roughnessMap]) t.anisotropy = 2;
    m.aoMap = field;
    m.aoMapIntensity = 0.85;
    return m;
  };
  const pave = chain(standard(base.pave.mat.map, false), "pave", roadFinish, matte(...MATTE.road));
  const walk = chain(standard(sidewalk(THREE, {size: 256, anisotropy}), true), "walk", walkFinish, matte(...MATTE.walk));
  // The shared mown turf, a fifth brighter and a little yellower.
  const sunnyTurf = shader => { shader.fragmentShader = shader.fragmentShader.replace("diffuseColor.rgb=turf(parkPosition,diffuseColor.rgb);", "diffuseColor.rgb=turf(parkPosition,diffuseColor.rgb)*vec3(1.2,1.14,1.05);"); };
  const grass = chain(base.grass.mat.clone(), "grass", grassFinish, sunnyTurf, ...(cover ? [coverTurf(THREE, cover)] : []));
  grass.aoMap = field;
  // [ground r4] Granite kerb joints kept faint: the shared stone draws a dark joint every 6.85 ft, which
  // on a sloping Medford street reads as a staircase of level blocks. The kerb geometry follows the grade.
  const softJoints = shader => { shader.fragmentShader = shader.fragmentShader.replace("(1.-.69*joint", "(1.-.16*joint"); };
  const curb = chain(base.solid.mat.clone(), "curb", streetStone, softJoints);
  const ripple = grainMaps(false).normalMap;
  ripple.wrapS = ripple.wrapT = THREE.RepeatWrapping;
  const water = chain(new THREE.MeshStandardMaterial({color: 0x1b3a48, roughness: 0.22, metalness: 0, vertexColors: true,
    normalMap: ripple, normalScale: new THREE.Vector2(0.5, 0.5)}), "water", waterFinish);
  // Swimming pools: the same ripple and sky over a bright aqua (the colour is illustration).
  const pool = chain(new THREE.MeshStandardMaterial({color: 0x3fb2cf, roughness: 0.12, metalness: 0, vertexColors: true,
    normalMap: ripple, normalScale: new THREE.Vector2(0.3, 0.3)}), "pool", waterFinish);
  const mats = {
    pave: {...base.pave, mat: pave},
    walk: {...base.walk, mat: walk},
    grass: {...base.grass, mat: grass},
    curb: {...base.solid, mat: curb},
    water: {mat: water, w: 40, h: 40},
    pool: {mat: pool, w: 40, h: 40},
  };
  for (const v of Object.values(mats)) if (v.mat.map) v.mat.map.anisotropy = Math.min(8, anisotropy);

  const size = 640, scale = pixels / size;

  /** Field coordinates for the meshes of a block centred near (x, y); returns the painter for that block. */
  function* prepare(group, walls, kerbs, x, y) {
    const cx = Math.round(x * scale) / scale, cy = Math.round(y * scale) / scale;
    for (const mesh of group.children) {
      if (mesh.material.aoMap !== field) continue;
      const pos = mesh.geometry.attributes.position;
      const uv = new THREE.BufferAttribute(new Float32Array(2 * pos.count), 2);
      for (let i = 0; i < pos.count; i++) {
        if (i && i % 16384 === 0) yield;
        uv.setXY(i, 0.5 + (pos.getX(i) - cx) / size, 0.5 + (-pos.getZ(i) - cy) / size);
      }
      mesh.geometry.setAttribute("uv1", uv);
    }
    return () => paint(walls, kerbs, cx, cy);
  }

  function paint(walls, kerbs, cx, cy) {
    const c = g2;
    c.resetTransform();
    c.fillStyle = "#fff";
    c.fillRect(0, 0, pixels, pixels);
    c.save();
    c.beginPath();
    c.rect(3, 3, pixels - 6, pixels - 6);
    c.clip();
    c.setTransform(scale, 0, 0, -scale, pixels / 2 - cx * scale, pixels / 2 + cy * scale);
    c.lineJoin = c.lineCap = "round";
    const stroke = (path, width, alpha, color = "0,0,0") => {
      c.lineWidth = width;
      c.strokeStyle = "rgba(" + color + "," + alpha + ")";
      c.stroke(path);
    };
    const wallPath = new Path2D();
    for (const ring of walls) {
      wallPath.moveTo(ring[0] / 10, ring[1] / 10);
      for (let i = 2; i < ring.length; i += 2) wallPath.lineTo(ring[i] / 10, ring[i + 1] / 10);
      wallPath.closePath();
    }
    for (const [w, a] of [[15, 0.07], [10, 0.1], [6.4, 0.16], [3.6, 0.24], [1.7, 0.42]]) stroke(wallPath, w, a);
    const kerbPath = new Path2D();
    for (const line of kerbs) {
      kerbPath.moveTo(line[0] / 10, line[1] / 10);
      for (let i = 2; i < line.length; i += 2) kerbPath.lineTo(line[i] / 10, line[i + 1] / 10);
    }
    for (const [w, a] of [[3, 0.08], [1.9, 0.14], [1.12, 0.35]]) stroke(kerbPath, w, a);
    // The gutter: lower green only, so the road shader can tell it from wall shade.
    c.globalCompositeOperation = "multiply";
    for (const [w, a] of [[4.2, 0.21], [2.8, 0.45], [1.75, 0.94]]) stroke(kerbPath, w, a, "255,0,255");
    c.restore();
    c.globalCompositeOperation = "source-over";
    field.needsUpdate = true;
  }

  /** Moves the ripple; `sky` is an optional [r, g, b] horizon tone from the light. */
  function tick(t, sky) {
    for (const u of waterFinish.all || []) {
      u.wtTime.value = t;
      if (sky) u.wtSky.value.set(sky);
    }
  }

  return {mats, prepare, field, tick};
}
