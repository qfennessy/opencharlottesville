// The real sun's light and the night, for light.mjs: what the light is at an instant, and the sky with the stars and the
// moon. Illustrated only. The sun's and moon's places are computed (sun.mjs). The stars, clouds and colours are drawn.
import {liveSkyGLSL} from "../../../viewer/street-sky.js";
import {direction, moonPosition, sunPosition, wallTime} from "./sun.mjs";
import {lateness, lightAt} from "./skylook.mjs";

/** How brightly sign letters shine by themselves: black by day, so nothing changes. lettering.mjs uses it. */
let glow = null;
export const signGlow = THREE => (glow ||= new THREE.Color(0, 0, 0));
/** The colour of things on the ground that no light falls on, such as the bare earth round a tree (green.mjs): white by
 * day, so nothing changes, and dim at night. */
let bare = null;
export const groundTint = THREE => (bare ||= new THREE.Color(1, 1, 1));

// viewer/street-sky.js draws a whole moon. Light it from the side that the sun is on, which gives its phase.
const WHOLE = "sky = mix(sky,pearl,disc*clearSky);";
const PHASE = `vec3 q = (dir-towardMoon)/.018; q -= towardMoon*dot(q,towardMoon);
    vec3 face = q - towardMoon*sqrt(max(0.,1.-dot(q,q)));
    float lit = smoothstep(-.06,.06,dot(face,towardSun));
    sky = mix(sky,mix(sky+pearl*.05,pearl,lit),disc*clearSky);`;

export function skyMaterial(THREE, lighting) {
  const u = lighting.windowSky, towardMoon = new THREE.Vector3(0, -1, 0);
  const material = new THREE.ShaderMaterial({
    name: "computed sky",
    uniforms: {...u, towardMoon: {value: towardMoon}, horizon: {value: new THREE.Color()}, veil: {value: 0}},
    vertexShader: lighting.skyVertex,
    fragmentShader: liveSkyGLSL.replace(WHOLE, PHASE),
    side: THREE.BackSide, depthWrite: false,
  });
  return {material, towardMoon};
}

/** The light at an instant: skylook.mjs, with the directions of the sun, the moon and the light that is cast. */
export function lightNow(ms) {
  const sun = sunPosition(ms), moon = moonPosition(ms), look = lightAt(sun.altitude), {minutes} = wallTime(ms);
  // Light comes from the sun, held a little up so that low walls still have a lit side, and after dusk from the moon.
  const from = sun.altitude > -5 ? {altitude: Math.max(6, sun.altitude), azimuth: sun.azimuth}
    : moon.altitude > 10 ? moon : {altitude: 50, azimuth: 205};
  return {
    ...look,
    sunDirection: direction(sun),
    moonDirection: moon.altitude > 0 ? direction(moon) : [0, -1, 0],
    offset: direction(from).map(v => v * 300),
    late: look.lamps ? 0.12 + 0.42 * lateness(minutes) : 0, // rooms that are dark (viewer/rooms.js ocLate)
    altitude: sun.altitude,
  };
}
