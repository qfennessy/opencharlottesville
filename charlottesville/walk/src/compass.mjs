// The compass of the flying view: a dial that turns with the view, the direction in words, and N, E, S and W on the horizon.
// North is the north of the map's grid (EPSG:2284). Its middle line, 78.5 degrees west, runs by the city, so that is true north within a quarter of a degree.
//
// Interface: facing(camera) -> the way the picture looks, in radians, clockwise from north. The round map (minimap.mjs) asks it too
//            direction(heading, was) -> 0 to 7, N to NW clockwise; heading in radians, clockwise from north
//            createCompass(ctx, {turn(by)}) -> {button, sky, frame(dt), show(on)}. turn: turns the flyer, by so many radians
const SHORT = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"], LONG = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
const TURN_S = 0.7; // how long the turn to north takes
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

export const COMPASS_CSS = `
.north{pointer-events:auto;align-self:center;display:grid;justify-items:center;gap:3px;min-height:0;padding:0;border:0;border-radius:14px;background:none;color:var(--ink);touch-action:manipulation;user-select:none;-webkit-user-select:none}
.north:hover{background:none}
.north svg{width:72px;height:72px;border-radius:50%;box-shadow:var(--shade);display:block}
.north b{min-width:74px;padding:2px 6px;border-radius:9px;background:#fcf4e5e6;font-size:13px;line-height:1.3;font-weight:700;text-align:center;white-space:nowrap}
.flightPads .north{position:absolute;right:0;bottom:calc(var(--stick) + 12px)}
#skyNames{position:fixed;inset:0;z-index:1;overflow:hidden;pointer-events:none}
#skyNames i{position:absolute;left:0;top:0;font:700 20px/1 system-ui,sans-serif;color:#fff;text-shadow:0 0 3px #16233a,0 0 6px #16233acc;will-change:transform}
#skyNames i[hidden],.north[hidden],#skyNames[hidden]{display:none}
@media (max-width:899px) and (min-height:521px){.flightPads .north{position:static}}
@media (max-height:340px){.north b{display:none}.north svg{width:52px!important;height:52px!important}}
@media (max-width:372px),(max-height:520px){.north svg{width:58px;height:58px}.north b{min-width:68px;padding:1px 3px;font-size:12px}}
`;

/** Which of the eight directions a heading is. `was` keeps the last one a little longer, or the words flicker between two. */
export function direction(heading, was = -1) {
  const turns = ((heading / (Math.PI / 4)) % 8 + 8) % 8;
  if (was >= 0 && Math.abs(((turns - was + 12) % 8) - 4) < 0.58) return was;
  return Math.round(turns) % 8;
}

/** The way the picture looks, in radians clockwise from north. Straight down it is what lies at the top of the picture. */
export function facing(camera) {
  const e = camera.matrixWorld.elements;
  camera.updateMatrixWorld();
  return Math.hypot(e[8], e[10]) < 0.05 ? Math.atan2(e[4], -e[6]) : Math.atan2(-e[8], e[10]);
}

export function createCompass(ctx, {turn}) {
  const {THREE, camera} = ctx, button = document.createElement("button"), sky = document.createElement("div"), at = new THREE.Vector3();
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  button.type = "button";
  button.className = "north";
  button.title = "Turn to north";
  button.hidden = true;
  const marks = [45, 135, 225, 315].map(a => `<path d="M0-36v5" transform="rotate(${a})" stroke="#52716b" stroke-width="2"/>`).join("");
  button.innerHTML = `<svg viewBox="-50 -50 100 100" aria-hidden="true"><circle r="48" fill="#fcf4e5"/><g>${marks}<path d="M0-24 7 0H-7Z" fill="#b3402e"/><path d="M0 24 7 0H-7Z" fill="#9fb3ab"/>
${["N", "E", "S", "W"].map((s, k) => `<g transform="rotate(${k * 90}) translate(0 -34)"><text text-anchor="middle" dominant-baseline="central" font-size="${k ? 15 : 20}" font-weight="700" fill="${k ? "#263752" : "#b3402e"}">${s}</text></g>`).join("")}</g>
<path d="M-6-50H6L0-42Z" fill="#263752"/></svg><b aria-hidden="true"></b>`;
  const dial = button.querySelector("g"), letters = [...button.querySelectorAll("text")], words = button.querySelector("b");
  sky.id = "skyNames";
  sky.setAttribute("aria-hidden", "true");
  sky.hidden = true;
  const names = ["N", "E", "S", "W"].map(s => sky.appendChild(Object.assign(document.createElement("i"), {textContent: s, hidden: true})));

  let way = -1, shown = NaN, going = null;
  const heading = () => facing(camera);
  // A screen reader reads the name when it comes to the button. While the button has the keyboard the name waits until the view holds still, or
  // every turn would be spoken.
  let stale = 0;
  const name = () => button.setAttribute("aria-label", `Compass. Facing ${LONG[way]}. Press to turn to north`);
  button.addEventListener("click", () => {
    const left = -wrap(heading());
    going = still.matches ? null : {left, t: 0, done: 0};
    if (!going) turn(left);
    ctx.emit("say", "Facing north.");
    if (matchMedia("(pointer:fine)").matches) ctx.renderer.domElement.focus({preventScroll: true}); // the keys fly on, as after the other buttons
  });
  return {
    button, sky,
    show(on) {
      button.hidden = sky.hidden = !on;
      going = null;
      shown = NaN;
    },
    frame(dt) {
      if (going) {
        going.t = Math.min(1, going.t + dt / TURN_S);
        const now = going.left * going.t * going.t * (3 - 2 * going.t);
        turn(now - going.done);
        going.done = now;
        if (going.t === 1) going = null;
      }
      const h = heading(), next = direction(h, way);
      if (next !== way) {
        way = next;
        words.textContent = "Facing " + SHORT[way];
        stale = document.activeElement === button ? 1 : 0;
        if (!stale) name();
      }
      if (stale > 0 && (stale -= dt) <= 0) name();
      const deg = Math.round(h * 1800 / Math.PI) / 10;
      if (deg !== shown) {
        shown = deg;
        dial.setAttribute("transform", `rotate(${-deg})`);
        letters.forEach((t, k) => t.setAttribute("transform", `rotate(${deg - k * 90})`)); // upright, wherever they stand on the dial
      }
      // Each letter stands where the horizon is, as if it were endlessly far away. Near the top it would lie on the buttons, so there it is left out.
      camera.updateMatrixWorld();
      names.forEach((el, k) => {
        const a = k * Math.PI / 2;
        at.set(camera.position.x + Math.sin(a) * 1e5, camera.position.y, camera.position.z - Math.cos(a) * 1e5).applyMatrix4(camera.matrixWorldInverse);
        const ahead = at.z < 0;
        at.applyMatrix4(camera.projectionMatrix);
        const x = (at.x + 1) / 2 * innerWidth, y = (1 - at.y) / 2 * innerHeight, on = ahead && x > 12 && x < innerWidth - 12 && y > 84 && y < innerHeight - 40;
        if (el.hidden === on) el.hidden = !on;
        if (on) el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-50%)`;
      });
    },
  };
}
