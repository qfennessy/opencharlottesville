// Light, sky, shadows, fog and post.
//
// Illustrated mode uses the shared Cambridge daylight: viewer/lighting.js createLighting drives one
// sun, one hemisphere fill, the street dome (viewer/river-daylight.mjs, the sky the Cambridge walk
// shows on its streets) and exponential fog from one look, so sky, walls, glass and ground agree.
// viewer/architecture.js `art` carries the same sun to any material passed through shadeArchitecture
// (wall foot and eave shade, warm sunlit and cool shaded faces); this module switches it on.
// The sun casts soft shadows over a 330 ft square aimed at the walker and refreshed when the walker or
// the scene moves on. After the beauty pass viewer/street-contact.mjs darkens contact between walls,
// kerbs, trees and the ground from the real depth buffer, and the canvas carries the Cambridge film
// curve. Phone size keeps the sky and skips shadows when the look asks for it. Geometry mode is flat,
// shadowless light with the style's plain background and no post.
//
// The "time" look ("Real sun") is the same module fed the light of the real sun at a date and time (night.mjs, clock.mjs),
// with a night after it sets. The fixed looks and the opening one know nothing of the date.
//
// Interface: createLight(ctx) -> {mode(), frame(), render(), stats(), look(), lamps(), sky(), shade(m, kind), glass(m)}
//   sky()            the dome's uniforms (towardSun, high, low, halo): one sun for glass and rooms
//   shade(m, kind)   viewer/architecture.js shadeArchitecture: wall, facade or ground shading on the shared sun
//   glass(m)         viewer/window-sky.js reflectSky with the shared sky
import {createLighting, lightName} from "../../../viewer/lighting.js";
import {sky} from "../../../viewer/finishes.js";
import {art, shadeArchitecture} from "../../../viewer/architecture.js";
import {reflectSky} from "../../../viewer/window-sky.js";
import {streetContact} from "../../../viewer/street-contact.mjs";
import {readdress} from "./geo.mjs";
import {instant, parseDate, parseTime, timeText, wallTime} from "./sun.mjs";
import {groundTint, lightNow, signGlow, skyMaterial} from "./night.mjs";
import {clockPanel} from "./clock.mjs";

// The Cambridge walk's display curve (viewer/walk.html #filmCurve): a gentle toe and shoulder, applied
// by the browser to the canvas only, never to the map or interface. The matrix lifts the colour by an
// eighth and warms it slightly. Medford's took a tenth out, and the city looked grey.
const FILM = `<svg width="0" height="0" aria-hidden="true" style="position:absolute;pointer-events:none">
<defs><filter id="walkFilm" x="0%" y="0%" width="100%" height="100%" color-interpolation-filters="linearRGB">
<feColorMatrix type="matrix" values="1.1164 -0.0875 -0.0088 0 0 -0.0255 1.0342 -0.0087 0 0 -0.0249 -0.0837 1.0836 0 0 0 0 0 1 0"/>
<feComponentTransfer>${["R", "G", "B"].map(c => `<feFunc${c} type="table" tableValues="0 0.0529 0.1188 0.18858 0.2596 0.33053 0.40058 0.46924 0.53621 0.6013 0.66439 0.72543 0.7844 0.8413 0.89617 0.94905 1"/>`).join("")}</feComponentTransfer>
</filter></defs></svg>`;

function addFilm(canvas) {
  if (typeof document === "undefined" || document.getElementById("walkFilm")) return;
  const holder = document.createElement("div");
  holder.innerHTML = FILM;
  document.body.prepend(holder.firstChild);
  const css = document.createElement("style");
  css.textContent = "canvas.film{filter:url(#walkFilm)}";
  document.head.append(css);
}

// Aerial perspective. The shared looks give FogExp2 densities tuned for Cambridge's short street views,
// where everything past 1,500 ft is white. Medford's distance (distance.mjs) needs the far roofline
// and the Fells to stay readable as pale silhouettes, and its long commercial streets need shops and
// trees 300 to 1,000 ft away to keep their colour, so the curve stays low near the walker (6% at
// 330 ft, a third at 1,000 ft) and levels off at 90% haze toward the horizon.
const EXP2 = "float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );";
// Where the haze is thick, light is rolled off smoothly below the haze it stands in (ceiling), so a
// sunlit pale wall stays darker than the horizon and still brighter than its own shaded side: far
// blocks read as buildings in mist, not white cut-outs.
export const HAZE = {max: 0.9, scale: 0.55, power: 1.7, ceiling: 0.9};
export const hazeAt = (density, d) => HAZE.max * (1 - Math.exp(-Math.pow(density * HAZE.scale * d, HAZE.power)));

function aerial(THREE) {
  const chunk = THREE.ShaderChunk.fog_fragment;
  if (!chunk.includes(EXP2)) return false;
  THREE.ShaderChunk.fog_fragment = chunk.replace(EXP2,
    `float fogFactor = ${HAZE.max.toFixed(2)} * (1.0 - exp(-pow(fogDensity * ${HAZE.scale.toFixed(2)} * vFogDepth, ${HAZE.power.toFixed(2)})));
    vec3 fogCap = fogColor * ${HAZE.ceiling.toFixed(2)};
    gl_FragColor.rgb = mix(gl_FragColor.rgb, fogCap * (1.0 - exp(-gl_FragColor.rgb / fogCap)), smoothstep(0.3, 0.8, fogFactor));`);
  return true;
}

// The Cambridge light menu's static looks (viewer/walk.html #lightMenu), offered under Time and weather in the Menu.
// Live Cambridge and Time Machine need Cambridge's weather and date feeds, so they are left out.
export const LOOKS = [["springAfterRain", "Spring mist"], ["morning", "Morning"], ["day", "Daylight"], ["autumn", "Autumn sun"],
  ["golden", "Golden hour"], ["blueHourEmber", "Blue hour"], ["rain", "After rain"], ["time", "Real sun"]];

function lightMenu(current, choose) {
  const holder = typeof document !== "undefined" && document.getElementById("lightBar");
  if (!holder) return null;
  const label = document.createElement("label");
  label.title = "Illustrated light only. Shadows are approximate.";
  const select = document.createElement("select");
  select.id = "lightLook";
  for (const [value, text] of LOOKS) select.append(new Option(text, value, false, value === current()));
  select.addEventListener("change", () => choose(select.value));
  label.append("Light", select);
  holder.append(label);
  return select;
}

// cool and warm replace the spring mood's near-neutral wall multipliers (viewer/architecture.js
// setMood): shade leans slate blue and sits clearly below the sunlit side. depth deepens the wall foot
// and eave shade so shop fronts sit on the pavement. high and humidity set the street dome's zenith
// and milkiness. leaf lifts the tree crowns, which the shared card draws nearly black in shade.
export const TUNE = {offset: [-97, 150, 268], strength: 3.2, fill: 1.45, haze: 0xdce6ec,
  cool: [0.8, 0.88, 1.02], warm: [1.13, 1.05, 0.92], high: 0x3c86d4, humidity: 0.25, depth: 1.25, leaf: 1.5};

// The street dome's cirrus veil (viewer/river-daylight.mjs) streaks the whole sky. On this page it is
// kept to the sun's side of the sky, where it reads as glare, and the blue comes back elsewhere.
const VEIL = "col=mix(col,daylight,veil*air*.32);", GLOW = "float lobe=.24*pow(mu,24.)",
  FORWARD = "col+=daylight*(.128+.119*humidity)*forward;";
function sunsideVeil(material) {
  if (material.userData.sunsideVeil || !material.fragmentShader?.includes(VEIL) || !material.fragmentShader.includes(GLOW) || !material.fragmentShader.includes(FORWARD)) return;
  // The wide glow round the sun is halved too, so a view toward the sun holds the road and shopfronts.
  material.fragmentShader = material.fragmentShader.replace(VEIL, "col=mix(col,daylight,veil*air*.32*(.12+.88*pow(mu,6.)));")
    .replace(GLOW, "float lobe=.11*pow(mu,24.)").replace(FORWARD, "col+=daylight*(.128+.119*humidity)*.45*forward;");
  material.userData.sunsideVeil = true;
  material.needsUpdate = true;
}

export function createLight(ctx) {
  const {THREE, scene, renderer, camera} = ctx;
  aerial(THREE);
  renderer.shadowMap.enabled = true;
  // Phones take the cheaper four-tap filter; the map is redrawn only every few seconds of walking.
  renderer.shadowMap.type = ctx.phone() ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  const sun = new THREE.DirectionalLight();
  const fill = new THREE.HemisphereLight();
  scene.add(sun, sun.target, fill);
  const background = new THREE.Color("#cfe6ee");
  const fog = new THREE.FogExp2("#e7e8dc", 0.0037);
  const dome = sky(scene);
  dome.scale.setScalar(1.32);
  dome.userData.illustration = "sky and clouds";
  const lighting = createLighting(sun, fill, dome, fog, background);
  sun.shadow.mapSize.setScalar(ctx.phone() ? 1024 : 2048);
  Object.assign(sun.shadow.camera, {left: -165, right: 165, bottom: -155, top: 155, near: 1, far: 650});
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.normalBias = 0.08;
  sun.shadow.bias = -0.00046;
  const contact = streetContact(renderer, {highDensityLimit: 2100000});
  const canvas = renderer.domElement;
  addFilm(canvas);
  const query = new URLSearchParams(location.search);
  // ?date=2026-06-21&time=20:15 asks for the real sun at that time (clock.mjs). Without both, it is now.
  const asked = q => {
    const date = parseDate(q.get("date")), minutes = parseTime(q.get("time"));
    return {date, minutes, look: lightName(q.get("light") ?? (date || minutes !== null ? "time" : null))};
  };
  let {date, minutes, look} = asked(query), tune = null;
  const computed = skyMaterial(THREE, lighting);
  let real = null, readAt = 0; // the light of the real sun while it is chosen, and when it was last worked out
  const shown = () => {
    const now = wallTime(Date.now());
    return {date: date ?? now.date, minutes: minutes ?? now.minutes};
  };
  // Medford's own sun for the default look. The shared spring look is tuned for Cambridge's close
  // street walls, which shade each other; Medford's detached houses stand apart on lawns, so the same
  // high sun and strong sky fill leave every yard lit. A lower afternoon sun from the south-south-west
  // throws house shadows across the yards and into the road, and lights High Street's north-side shop
  // fronts from beside and behind the opening view instead of shining into it.
  // ?sun=east,up,south,strength,fill overrides it for tuning.
  const retune = () => {
    tune = look === "springAfterRain" ? {...TUNE, offset: [...TUNE.offset]} : null;
    if (tune && query.get("sun")) [tune.offset[0], tune.offset[1], tune.offset[2], tune.strength, tune.fill] = query.get("sun").split(",").map(Number);
  };
  retune();
  if (ctx.state) ctx.state.light = look;
  // Leaf cards carry the look's tint and sun side; remember them so a new look reaches trees already built.
  const leaves = new Set();
  const inScene = o => {
    while (o.parent) o = o.parent;
    return o === scene;
  };
  function tint(group) {
    lighting.tintTrees(group);
    if (tune) for (const mesh of group.children) {
      if (!mesh.material.userData?.crownSun) continue;
      mesh.material.userData.crownSun.fromArray(tune.offset).normalize().multiplyScalar(tune.cast ?? 1);
      mesh.material.color.multiplyScalar(tune.leaf);
    }
  }
  function choose(name) {
    look = name;
    retune();
    Object.assign(ctx.state, {light: name, date, time: minutes});
    ctx.save();
    mode();
    const g = {children: []};
    for (const m of leaves) inScene(m) ? g.children.push(m) : leaves.delete(m);
    tint(g);
  }
  // The choice goes in the page's own address, as the years do (time.mjs), so that a reload opens in the same light. It waits
  // for the slider to rest: a browser allows only so many changes of an address.
  let waiting = 0;
  const address = () => {
    clearTimeout(waiting);
    waiting = setTimeout(() => readdress({light: look === "springAfterRain" ? "" : look, date: look === "time" && date || "", time: look === "time" && minutes !== null ? timeText(minutes) : ""}, ctx.state), 300);
  };
  const menu = lightMenu(() => look, name => (choose(name), address()));
  const turnTo = (day, at, name) => {
    date = day;
    minutes = at;
    if (menu) menu.value = name;
    choose(name);
  };
  const setClock = (day, at, name = "time") => {
    turnTo(day, at, name);
    address();
  };
  /** The light that the page's address asks for, after Back or Forward (app.mjs). */
  const follow = search => {
    clearTimeout(waiting); // a choice not yet in the address belonged to the address just left
    const want = asked(new URLSearchParams(search));
    if (want.look !== look || look === "time" && (want.date !== date || want.minutes !== minutes)) turnTo(want.date, want.minutes, want.look);
  };
  const panel = clockPanel({
    set: (day, at) => setClock(day, at),
    now: () => setClock(null, null),
    usual: () => setClock(null, null, "springAfterRain"),
  });
  if (ctx.state) Object.assign(ctx.state, {date, time: minutes});
  // The shadow square leans ahead of the walker, where the eye is, so shadows reach about 270 ft down
  // the street instead of 155. It is redrawn after 25 ft or a 20 degree turn, and two frames after a
  // new tile or block arrives, so the redraw never lands in the frame that uploads the new geometry.
  const AHEAD = 105;
  let refreshes = 0;
  let shadowAt = [Infinity, Infinity, 0], shadows = false, stale = 0, post = false;
  const later = () => (stale = Math.max(stale, 3));
  ctx.on("tile", later);
  ctx.on("block", later);
  ctx.on("shade", () => (stale = 1)); // the year moved (time.mjs)
  // --- green.mjs (trees): refresh the shadow map when the trees are swapped ---
  ctx.on("green", later);
  // --- end green.mjs ---

  // [gauntlet feel r4] Street or Rooftops: the haze follows the view.
  // Every look but the old defaults sets its own density, so from the roofs it is halved here: the view
  // reaches over 1,000 ft of roofs, where the street's haze would grey out the square.
  const haze = roof => {
    lighting.setFog(false, roof);
    if (roof) fog.density *= ctx.W.ride?.air ? 0.3 : 0.5; // from the air farther still
  };
  ctx.on("view", v => ctx.state.mode === "illustrated" && haze(v === "roof" || !!ctx.W.ride?.air));
  // The real sun: the same lighting module, given colours and a direction worked out for the instant (night.mjs).
  function realSun() {
    const at = shown();
    real = lightNow(instant(at.date, at.minutes));
    readAt = performance.now();
    computed.towardMoon.fromArray(real.moonDirection);
    computed.material.uniforms.horizon.value.setHex(real.haze);
    lighting.set("time", false, false, {name: "day", offset: real.offset, dome: computed.material,
      cloudBias: -0.12 - 0.1 * real.night, palette: real});
    sun.castShadow = shadows = real.shadows;
    tune = real;
    lighting.windowSky.nightFactor.value = real.night; // after set, which would tint the colours a second time
  }
  function mode() {
    const st = ctx.style();
    const illustrated = st.name === "illustrated";
    real = null;
    if (illustrated) {
      // Phones get the desktop light and shadows, with the lighter sky shader (lighting.js lite).
      if (look === "time") realSun();
      else shadows = lighting.set(look, false, false);
      if (tune) {
        sun.intensity = tune.strength;
        fill.intensity = tune.fill;
        fog.color.setHex(tune.haze);
        lighting.windowSky.towardSun.value.fromArray(tune.offset).normalize();
        art.sun.value.copy(lighting.windowSky.towardSun.value).multiplyScalar(Math.max(0.001, tune.cast ?? 1)); // shorter while the light changes sides (night.mjs)
        art.cool.value.setRGB(...tune.cool);
        art.warm.value.setRGB(...tune.warm);
        art.depth.value = tune.depth;
      }
      // Without shadows frame() does not aim the light, so it is aimed here: the moon must not light from where the sun was.
      // The sky and the glass take the sun itself, which after dusk is not where the light comes from.
      if (real) {
        sun.position.fromArray(real.offset).add(sun.target.position);
        lighting.windowSky.towardSun.value.fromArray(real.sunDirection);
        art.day.value = real.day;
        art.glow.value = real.glow;
      }
      if (ctx.phone()) {
        lighting.windowSky.lite.value = true;
        art.lite.value = true;
      }
      // [gauntlet feel r4] The Rooftops view takes Cambridge's lighter roof haze (viewer/lighting.js setFog).
      haze(ctx.get("movement").view() === "roof" || !!ctx.W.ride?.air);
      scene.background = background;
      scene.fog = fog;
    } else {
      lighting.set("day", true, ctx.phone());
      shadows = false;
      sun.castShadow = false;
      sun.color.set(0xffffff);
      fill.color.set(0xffffff);
      fill.groundColor.set(0x8a8170);
      sun.intensity = st.light.sun;
      fill.intensity = st.light.hemi;
      sun.position.set(-0.45, 1, 0.35).multiplyScalar(500);
      sun.target.position.set(0, 0, 0);
      scene.background = new THREE.Color(st.background);
      scene.fog = new THREE.Fog(st.background, ctx.phone() ? st.fog[0] * 0.75 : st.fog[0], ctx.phone() ? 1400 : st.fog[1]);
    }
    dome.visible = illustrated;
    if (menu) menu.disabled = !illustrated;
    // The street dome with clouds, as on Cambridge streets; Geometry keeps the plain background.
    lighting.corridor(illustrated);
    const u = dome.material.uniforms;
    if (illustrated && tune && u?.humidity) {
      sunsideVeil(dome.material);
      u.high.value.setHex(tune.high);
      u.humidity.value = tune.humidity;
    }
    art.on.value = illustrated ? 1 : 0;
    art.late.value = real?.late ?? 0;
    signGlow(THREE).setScalar(real?.lamps ? 0.75 : 0);
    groundTint(THREE).setScalar(real ? Math.max(0.1, real.day) : 1);
    const chosen = look === "time", at = shown();
    panel.sync(chosen, date === null && minutes === null, at.date, at.minutes, illustrated);
    post = illustrated;
    canvas.classList.toggle("film", illustrated);
    stale = 1;
  }

  function frame() {
    // With the real sun and no set time, the light moves on with the clock.
    if (real && (date === null || minutes === null) && performance.now() - readAt > 60000) choose(look);
    dome.position.copy(camera.position);
    if (!shadows) return;
    if (stale > 1) return void stale--;
    const x = camera.position.x, y = -camera.position.z, turn = camera.rotation.y;
    const moved = Math.hypot(x - shadowAt[0], y - shadowAt[1]) >= 25;
    const turned = Math.abs(Math.atan2(Math.sin(turn - shadowAt[2]), Math.cos(turn - shadowAt[2]))) > 0.35;
    if (!stale && !moved && !turned) return;
    // Forward on the ground: three.js cameras look down -z, turned by rotation.y.
    const ax = x - Math.sin(turn) * AHEAD, ay = y + Math.cos(turn) * AHEAD;
    lighting.aim(ax, ay);
    if (tune) sun.position.fromArray(tune.offset).add(sun.target.position);
    const z = ctx.data.terrain.surface(x, y);
    sun.position.y += z;
    sun.target.position.y += z;
    sun.target.updateMatrixWorld();
    renderer.shadowMap.needsUpdate = true;
    shadowAt = [x, y, turn];
    stale = 0;
    refreshes++;
  }

  return {
    /** While something flies, no window shows its room (viewer/rooms.js ocShut). */
    blinds: down => (art.shut.value = down ? 1 : 0),
    dark: () => 1 - art.day.value,
    mode,
    frame,
    follow,
    render() {
      // Count the scene and the contact pass together, so the shell's draw-call report stays whole.
      renderer.info.autoReset = false;
      renderer.info.reset();
      contact.draw(scene, camera, post);
    },
    stats: () => ({look, shadows, post, film: canvas.classList.contains("film"), refreshes, altitude: real && +real.altitude.toFixed(2)}),
    look: () => look,
    // Whether the real sun is down: street lamps, headlights, bus windows (life.mjs).
    lamps: () => !!real?.lamps,
    sky: () => lighting.windowSky,
    shade: (m, kind) => shadeArchitecture(m, kind),
    glass: m => reflectSky(m, lighting.windowSky),
    // --- green.mjs (trees): the look's foliage tint and sun side for the leaf cards ---
    tintTrees: group => {
      tint(group);
      for (const m of leaves) if (!inScene(m) && m.parent !== group) leaves.delete(m);
      for (const m of group.children) leaves.add(m);
    },
    // --- end green.mjs ---
  };
}
