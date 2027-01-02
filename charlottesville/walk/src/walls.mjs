// Wall, roof and trim materials for Illustrated Medford fronts, built from the shared Cambridge finishes:
// viewer/finishes.js (boards, brick, tan brick, shingle, glass), viewer/residential-finish.mjs (cedar
// shakes, flat roof cover) and viewer/architecture.js (one light on walls, trim and glass; rooms behind
// painted windows). All of it is illustration.
//
// A far wall carries its windows painted into the cladding (a window mask, as viewer/window-mask.mjs
// does for distant Cambridge houses). Near the walker the same walls are drawn plain and relief.mjs
// adds real window bays, doors and shopfronts in exactly the same places. One shared uniform, `near`
// (x, y, radius in feet), says where the relief is; a wall whose structure centre lies inside it drops
// its painted windows. Each vertex carries its structure centre in the `site` attribute.
import {materials as finishes} from "../../../viewer/finishes.js";
import {shadeArchitecture} from "../../../viewer/architecture.js";
import {detailBay} from "../../../viewer/details.js";
import {cedarShingles, flatCover} from "../../../viewer/residential-finish.mjs";
import {eraMaterial} from "./time.mjs";
import {reflectSky} from "../../../viewer/window-sky.js";

// The same mask as viewer/window-mask.mjs windowMask (not exported there): R casing, G glass, B lintel
// and sill, drawn from one viewer/details.js bay 8.1 ft wide and 10.5 ft high.
function windowMask(THREE, wood, shape) {
  const size = 128, width = 8.1, height = 10.5;
  const data = new Uint8Array(size * size * 4);
  const px = t => Math.max(0, Math.min(size, Math.round(size * t)));
  function rect(channel, x, y, w, h) {
    const l = px(0.5 + (x - w / 2) / width), r = px(0.5 + (x + w / 2) / width);
    const lo = px((y - h / 2) / height), hi = px((y + h / 2) / height);
    for (let v = lo; v < hi; v++)
      for (let u = l; u < r; u++) {
        const i = (v * size + u) * 4;
        data[i] = data[i + 1] = data[i + 2] = 0;
        data[i + channel] = 255;
      }
  }
  const panes = [];
  const style = {modern: "modern", single: "greek", paired: "colonial", shop: "modern"}[shape];
  if (shape === "shop") {
    // A ground-floor shopfront seen from afar: a tall glass band over a low base, under a fascia.
    // A storefront from afar: piers at each side, a bulkhead, display glass, a transom over a bar, the
    // blank sign band (fascia) and a cap. R and B take the shop colour; G is glass.
    rect(2, 0, 0.6, width, 1.2);
    rect(1, 0, 4.55, width - 1.4, 6.7);
    rect(0, 0, 8.0, width - 1.2, 0.25);
    rect(1, 0, 8.55, width - 1.4, 0.85);
    rect(2, 0, 9.6, width, 1.2);
    rect(0, 0, 10.35, width, 0.3);
    for (const sx of [-1, 1]) rect(0, sx * (width / 2 - 0.35), 5.25, 0.7, 10.5);
  } else {
    detailBay({width, height, kind: wood ? "wood" : "brick", style, quality: 0, trim: "#ffffff", accent: "#ffffff"},
      (x, y, z, w, h, d, color) => rect(color === "#ffffff" ? 0 : 2, x, y, w, h),
      (x, y, z, w, h) => panes.push([x, y, w, h]));
    for (const p of panes) rect(1, ...p);
    if (shape === "paired") for (const [, y, , h] of panes) rect(0, 0, y, 0.4, h);
  }
  const map = new THREE.DataTexture(data, size, size);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

// A shop room's window display, by the display number packed into its room kind (1 + 0.08 * n; see
// relief.mjs shopDisplay): 0 shelves only, 1 flowers or produce on stepped stands, 2 a clothes rail,
// 3 a cafe curtain on a rod, 4 blinds half down, 5 posters and a lit sign panel on the glass. Shapes
// and colours only, no lettering. Then the glass: a little of the sky and of the street opposite (a row
// of facades under a ragged roofline, over the road) is reflected even head on, more at a slant.
const MEDFORD_GLASS = `
vec3 mfRoom(vec2 p, vec3 d, vec4 room, vec4 pane, vec4 dice, vec3 sunIn, bool lite){
  vec3 col = ocRoom(p,d,room,pane,dice,sunIn,lite);
  // While something flies every blind is down, in a shop upstairs too, and nothing stands before it (rooms.js ocShut).
  if (ocShut>.5 || !(room.w>.5 && room.w<1.5)) return col;
  float show = floor((room.w-1.)/.08+.5);
  // A phone keeps the plain room, except a bakery steered by its assessor Style (a few panes).
  if (lite && show<5.5) return col;
  float px = length(d)*.0011, soft = px+.02, far = smoothstep(.08,.34,px);
  if (show<.5 || far>.98) return col;
  vec3 dz = vec3(d.xy,max(abs(d.z),1e-2));
  vec3 L = ocDay*vec3(.80,.88,.94)*.55+vec3(1.,.64,.34)*(.22+.8*ocGlow)*.6+sunIn*.18;
  float k = 1.-far;
  if (show<1.5) {
    for (int t=0;t<2;t++){
      float z = 2.6-1.2*float(t), top = 3.6-.9*float(t);
      vec2 r = p+dz.xy*(z/dz.z);
      float cell = floor(r.x/1.15), fx = fract(r.x/1.15)-.5, n = ocHash2(vec2(cell,room.z+float(t)*3.));
      float stand = ocBox(r,vec2(-80.,top-1.25),vec2(80.,top-1.05),soft);
      float pot = step(abs(fx),.30)*ocBox(vec2(0.,r.y),vec2(-1.,top-1.05),vec2(1.,top-.2),soft);
      float bloom = 1.-smoothstep(.40+.1*n-soft,.42+.1*n+soft,length(vec2(fx*1.25,(r.y-top-.05)/.75)));
      vec3 bc = n<.3 ? vec3(.86,.22,.28) : n<.5 ? vec3(.95,.78,.25) : n<.7 ? vec3(.92,.88,.82) : n<.85 ? vec3(.62,.30,.62) : vec3(.36,.55,.24);
      col = mix(col,vec3(.30,.22,.15)*L,stand*k);
      col = mix(col,mix(vec3(.55,.36,.24),vec3(.30,.32,.30),step(.5,n))*L,pot*k);
      col = mix(col,bc*L,bloom*step(top-.6,r.y)*k);
    }
  } else if (show<2.5) {
    vec2 r = p+dz.xy*(2.3/dz.z);
    float rod = ocBox(r,vec2(-80.,6.1),vec2(80.,6.22),soft);
    float cell = floor(r.x/.62), n = ocHash2(vec2(cell,room.z)), fx = fract(r.x/.62);
    float coat = step(.06,fx)*step(fx,.94)*ocBox(vec2(0.,r.y),vec2(-1.,6.05-(2.2+1.4*n)),vec2(1.,6.05),soft)*step(.18,n);
    vec3 cc = n<.35 ? vec3(.20,.24,.32) : n<.55 ? vec3(.62,.52,.40) : n<.7 ? vec3(.58,.18,.20) : n<.85 ? vec3(.86,.84,.78) : vec3(.25,.36,.28);
    col = mix(col,cc*L*(.85+.25*sin(fx*6.28)),coat*k);
    col = mix(col,vec3(.12)*L,rod*k);
  } else if (show<3.5) {
    vec2 r = p+dz.xy*(.35/dz.z);
    float hem = 4.4;
    float cloth = ocBox(vec2(0.,r.y),vec2(-1.,-1.),vec2(1.,hem),soft);
    float fold = .82+.18*sin(r.x*9.+room.z);
    col = mix(col,vec3(.90,.87,.80)*L*fold,cloth*.97);
    col = mix(col,vec3(.30,.24,.16)*L,ocBox(vec2(0.,r.y),vec2(-1.,hem),vec2(1.,hem+.12),soft));
  } else if (show<4.5) {
    vec2 r = p+dz.xy*(.3/dz.z);
    float hem = pane.y+pane.w*.5-pane.w*(.35+.3*fract(room.z*.37));
    float drop = smoothstep(hem-soft,hem+soft,r.y);
    float slat = mix(.84+.16*smoothstep(0.,.3,fract(r.y*3.3)),.95,far);
    col = mix(col,vec3(.80,.78,.72)*L*slat,drop*.96);
  } else if (show<5.5) {
    vec2 r = p+dz.xy*(.06/dz.z);
    for (int t=0;t<3;t++){
      float n = ocHash(room.z+float(t)*7.1);
      vec2 c0 = vec2(pane.x+(n-.5)*pane.z*.7,pane.y-pane.w*.5+2.2+2.6*fract(n*5.3));
      vec2 hs = vec2(.7+.5*fract(n*3.7),.9+.5*fract(n*9.1));
      float poster = ocBox(r,c0-hs,c0+hs,soft);
      vec3 pc = fract(n*13.)<.33 ? vec3(.90,.86,.74) : fract(n*13.)<.66 ? vec3(.80,.36,.20) : vec3(.24,.42,.60);
      col = mix(col,pc*L*(.8+.2*step(.5,fract((r.y-c0.y)*1.6))),poster*k);
    }
    vec2 c1 = vec2(pane.x+pane.z*.25,pane.y+pane.w*.2), h1 = vec2(1.1,.42);
    float ring = ocBox(r,c1-h1,c1+h1,soft)*(1.-ocBox(r,c1-h1+.1,c1+h1-.1,soft));
    col = mix(col,vec3(1.,.36,.28)*(.7+.9*ocGlow)+vec3(.25,.05,.03),ring*k);
  } else {
    // A bakery: bread on wood shelves along the back, a lit pastry case across the front.
    vec3 W = L*vec3(1.08,.98,.84);
    vec2 b = p+dz.xy*(3.2/dz.z);
    for (int t=0;t<3;t++){
      float sy = 3.3+1.25*float(t);
      float shelf = ocBox(b,vec2(-80.,sy-.1),vec2(80.,sy),soft);
      float cell = floor(b.x/.95+float(t)*.5), fx = fract(b.x/.95+float(t)*.5)-.5, n = ocHash2(vec2(cell,room.z+float(t)*5.));
      float loaf = 1.-smoothstep(.36-soft,.38+soft,length(vec2(fx*(1.05+.5*n),(b.y-sy-.2)/.42)));
      vec3 lc = n<.35 ? vec3(.72,.46,.22) : n<.6 ? vec3(.84,.62,.34) : n<.8 ? vec3(.56,.34,.18) : vec3(.90,.76,.50);
      col = mix(col,vec3(.36,.24,.14)*W,shelf*k);
      col = mix(col,lc*W*(.8+.35*smoothstep(-.1,.3,b.y-sy-.2)),loaf*step(.12,n)*k);
    }
    vec2 c = p+dz.xy*(1.1/dz.z);
    float body = ocBox(c,vec2(-80.,-1.),vec2(80.,2.0),soft);
    float panel = .9+.1*step(.08,fract(c.x/2.4));
    col = mix(col,vec3(.88,.84,.76)*W*panel,body*k);
    col = mix(col,vec3(.40,.26,.16)*W,ocBox(c,vec2(-80.,1.9),vec2(80.,2.08),soft)*k);
    float glassCase = ocBox(c,vec2(-80.,2.08),vec2(80.,3.25),soft);
    col = mix(col,col*.7+vec3(.95,.88,.70)*W*.35*(.6+.8*ocGlow),glassCase*k);
    for (int t=0;t<2;t++){
      float ty = 2.32+.5*float(t);
      float cell = floor(c.x/.42), fx = fract(c.x/.42)-.5, n = ocHash2(vec2(cell,room.z*1.7+float(t)*9.));
      float pastry = 1.-smoothstep(.30-soft,.32+soft,length(vec2(fx,(c.y-ty)/.42)));
      vec3 pc = n<.25 ? vec3(.92,.80,.56) : n<.45 ? vec3(.88,.52,.56) : n<.65 ? vec3(.42,.24,.14) : n<.85 ? vec3(.84,.60,.30) : vec3(.96,.92,.84);
      col = mix(col,pc*W*1.1,pastry*step(.1,n)*k);
    }
    col = mix(col,vec3(.40,.26,.16)*W,ocBox(c,vec2(-80.,3.25),vec2(80.,3.38),soft)*k);
  }
  return col;
}
vec3 mfGlass(vec3 inside, vec3 n, vec3 eye, vec4 room, vec3 ray, vec2 at){
  vec3 g = ocGlass(inside,n,eye,ocSun,ocHigh,ocLow);
  bool shop = room.w>.5 && room.w<1.5;
  vec3 r = reflect(-eye,n);
  float F = pow(1.-max(dot(n,eye),0.),2.5);
  // The street opposite as a plane 70 ft out from the glass: a row of facades on the walker's ground.
  float t = 70./max(dot(r,n),.06);
  vec3 P = cameraPosition+ray, H = P+r*t;
  float y = H.y-(cameraPosition.y-5.5);
  vec3 tg = normalize(cross(vec3(0.,1.,0.),n)+vec3(1e-6,0.,0.));
  float s = dot(H,tg), id = floor(s/34.), h = ocHash(id+3.), fx = fract(s/34.);
  float top = 22.+24.*h;
  vec3 wallCol = h<.4 ? vec3(.55,.31,.24) : h<.7 ? vec3(.74,.70,.62) : vec3(.60,.52,.42);
  float px = length(ray)/max(dot(r,n),.06)*.0011*2.;
  float wx = fract(s/6.8), wy = fract(y/10.5);
  float win = smoothstep(.28-px,.3+px,wx)*(1.-smoothstep(.72-px,.74+px,wx))*smoothstep(.28,.3,wy)*(1.-smoothstep(.86,.88,wy));
  win *= step(12.,y)*step(y,top-2.)*step(.04,fx)*step(fx,.96);
  vec3 face = mix(wallCol,vec3(.12,.14,.17),win*.85);
  face = mix(face,vec3(.30,.28,.26),step(y,11.)*step(1.,y));
  face = mix(face,wallCol*.75,step(top-1.4,y));
  face *= .8+.2*step(.03,fx);
  vec3 light = ocLow*1.1+vec3(.14)*ocDay;
  vec3 sky = streetSkyLite(r,ocSun,ocHigh,ocLow);
  vec3 refl = y<0. ? vec3(.26,.26,.27)*light : y<top ? face*light : sky;
  // Shop windows are lit from inside by day too, so the display shows over the reflected street.
  if (shop) g = g*(1.+.45*clamp(ocDay,0.,1.))+vec3(.06,.045,.025)*clamp(ocDay,0.,1.);
  vec3 col = mix(g,refl,shop ? .14+.45*F : .08+.36*F);
  // Soft slanted sheen that slides across the glass as the view moves.
  float band = fract((at.x+at.y*.7+dot(r,tg)*9.)/11.);
  float sheen = smoothstep(.0,.06,band)*(1.-smoothstep(.10,.22,band))+.5*smoothstep(.30,.33,band)*(1.-smoothstep(.36,.40,band));
  return col+sky*sheen*(shop ? .16 : .08)*clamp(ocDay+.15,0.,1.);
}
`;

export function createWallMaterials(THREE, renderer) {
  const base = finishes();
  const sharp = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  for (const {mat} of Object.values(base)) if (mat.map) mat.map.anisotropy = sharp;
  const white = new THREE.DataTexture(new Uint8Array([236, 236, 236, 255]), 1, 1);
  white.needsUpdate = true;
  const block = (() => {
    // Painted concrete block: a 16 x 8 in course on a light ground. Not a sampled photograph.
    const n = 256, d = new Uint8Array(n * n * 4);
    let s = 41;
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        const row = Math.floor(y / 32), joint = y % 32 < 2 || (x + (row % 2) * 64) % 128 < 2;
        const v = joint ? 168 : 222 + ((s >>> 24) % 14) - 7;
        d.set([v, v, v, 255], (y * n + x) * 4);
      }
    const t = new THREE.DataTexture(d, n, n);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = sharp;
    t.needsUpdate = true;
    return t;
  })();
  const maps = {boards: base.boards.mat.map, shingle: null, brick: base.brick.mat.map, tan: base.tan.mat.map,
    stucco: white, block};
  const near = {value: new THREE.Vector3(0, 0, -1)};
  const shared = m => ((m.userData.shared = true), m);
  const cache = new Map();
  const once = (key, make) => (cache.has(key) ? cache.get(key) : (cache.set(key, make()), cache.get(key)));
  const mapOf = finish => (finish === "shingle" ? cedarShingles().map : maps[finish]);

  /** Cladding with no windows: gables, short walls and every wall inside the relief range. */
  const plain = finish => once("plain:" + finish, () => eraMaterial(finish === "shingle" ? cedarShingles() :
    shared(shadeArchitecture(new THREE.MeshLambertMaterial({map: mapOf(finish), vertexColors: true, side: THREE.DoubleSide})))));

  /** Cladding with painted windows, dropped where the relief takes over. */
  const masked = (finish, shape) => once("mask:" + finish + ":" + shape, () => {
    const mask = windowMask(THREE, finish === "boards" || finish === "shingle", shape);
    const mat = shared(new THREE.MeshLambertMaterial({map: mapOf(finish), vertexColors: true, side: THREE.DoubleSide}));
    shadeArchitecture(mat, "facade");
    const compile = mat.onBeforeCompile;
    // Shop glass reads as a lit interior from afar; house and office glass stays dark.
    const glassTint = shape === "shop" ? "vec3(.42,.34,.24)" : "vec3(.055,.08,.105)";
    mat.customProgramCacheKey = () => "medford-front-windows-" + (shape === "shop" ? "shop" : "bay");
    mat.defaultAttributeValues.framePaint = [1, 1, 1];
    mat.defaultAttributeValues.site = [0, 0];
    mat.onBeforeCompile = shader => {
      compile(shader);
      shader.uniforms.ocWindowMask = {value: mask};
      shader.uniforms.mfNear = near;
      shader.vertexShader = "attribute vec3 framePaint;\nattribute vec2 site;\nvarying vec3 vFramePaint;\nvarying float vFar;\nuniform vec3 mfNear;\n" +
        shader.vertexShader.replace("#include <color_vertex>",
          "#include <color_vertex>\nvFramePaint = framePaint;\nvFar = mfNear.z > 0. && distance(site, mfNear.xy) < mfNear.z ? 0. : 1.;");
      shader.fragmentShader = "uniform sampler2D ocWindowMask;\nvarying vec3 vFramePaint;\nvarying float vFar;\n" +
        shader.fragmentShader.replace("#include <color_fragment>", `
          #include <color_fragment>
          vec3 windowParts = texture2D(ocWindowMask, vMapUv).rgb * vFar;
          diffuseColor.rgb = diffuseColor.rgb * max(0., 1.-dot(windowParts,vec3(1.)))
            + vFramePaint * (windowParts.r + windowParts.b*.65)
            + ${glassTint}*windowParts.g;
          diffuseColor.a = 1.-.5*windowParts.g;
        `);
    };
    return eraMaterial(mat);
  });

  const trim = once("trim", () => eraMaterial(shared(shadeArchitecture(new THREE.MeshLambertMaterial({vertexColors: true, side: THREE.DoubleSide})))));
  const roof = once("roof", () => eraMaterial(shared(shadeArchitecture(base.shingle.mat.clone()))));
  const flat = once("flat", () => eraMaterial(flatCover({}, true)));
  // Relief: solid boxes and glass panes that open onto rooms (viewer/rooms.js through window-sky.js).
  const solid = once("solid", () => eraMaterial(shared(shadeArchitecture(new THREE.MeshLambertMaterial({side: THREE.FrontSide})))));
  let glass = null;
  function glassFor(sky) {
    if (glass) return glass;
    glass = shared(base.glass.mat.clone());
    glass.vertexColors = false;
    glass.side = THREE.FrontSide;
    if (sky) {
      reflectSky(glass, sky);
      // Medford glass on top of the shared rooms: a shop window shows the sky and the street opposite
      // over its room even head on, and its display varies by shop (MEDFORD_GLASS).
      const rooms = glass.onBeforeCompile;
      glass.customProgramCacheKey = () => "medford-front-glass-v3";
      glass.onBeforeCompile = shader => {
        rooms(shader);
        shader.fragmentShader = shader.fragmentShader
          .replace("vec3 inside = ocRoom(", "vec3 inside = mfRoom(")
          .replace("outgoingLight = ocGlass(inside,ocN,ocEye,ocSun,ocHigh,ocLow);", "outgoingLight = mfGlass(inside,ocN,ocEye,vRoom,vRay,vAt);")
          .replace("void main() {", MEDFORD_GLASS + "\nvoid main() {");
      };
    }
    return glass;
  }
  return {plain, masked, trim, roof, flat, solid, glassFor, near, base};
}
