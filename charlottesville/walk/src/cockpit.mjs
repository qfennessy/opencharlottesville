// What the drone, the jet pack and the car (drone.mjs, jetpack.mjs, drive.mjs) have in common: the bar with its buttons, the sticks for a thumb, a saved
// picture, and what changes in the walk while somebody is in the air or in the car.
//
// Interface: createCockpit(ctx, {id, label, help, keys, acts: [[name, text, title]], pads, turn, car, more}) -> {bar, pads, crowd(), used(name, of), enter({look, zoom, where}), leave(go), frame(x, y), seen(dt)}
//            turn(by): turns the flyer by so many radians. With it there is a compass (compass.mjs), and seen(dt) is called once the camera stands
//            where(): [x, y, ft over the ground], for the round map
//            more: more buttons for the first row of the card
//            stick(element, set): set([x, y]) from -1 to 1 while it is held, set(null) after
//            savePicture(ctx, name)
import {farPicture} from "./air.mjs";
import {COMPASS_CSS, createCompass} from "./compass.mjs";
import {panelOpen} from "./keys.mjs";

const READ_MS = 8000;

const CSS = `
body.flying :is(#low,#corner){display:none}
/* The round map in the air and in the car: in its corner with the pad beside it, over the pad where there is no room for both, and on a phone at the top. */
body.aloft #map{z-index:5;bottom:max(26px,calc(var(--foot,18px) + 8px))}
body.aloft #vicinity b{white-space:normal;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2}
@media (min-width:1240px) and (min-height:521px){body.aloft .flightPads{left:214px}body.aloft #vicinity{max-width:182px}}
@media (max-width:1239px) and (min-height:521px){body.aloft #map{bottom:calc(var(--padsUp) + var(--stick) + 12px)}body.aloft #vicinity{max-width:200px}}
@media (max-width:899px),(max-height:520px){body.aloft #map{top:calc(var(--edgeGap) + 60px);bottom:auto;justify-items:start}body.aloft #overview{width:88px;height:88px;border-width:2px}body.aloft #vicinity{max-width:118px;margin-top:-10px;padding:3px 8px;border-radius:8px}body.aloft #vicinity b{font-size:14px}body.aloft #vicinity small{font-size:12px}}
@media (max-width:899px) and (min-height:521px){body.aloft #signals{left:136px;transform:none;justify-items:start;max-width:calc(100vw - 148px)}body.aloft #notice{max-width:100%}}
@media (max-width:372px),(max-height:340px){body.aloft #overview{width:72px;height:72px}body.aloft #vicinity{max-width:104px}}
@media (max-height:520px){body.aloft #map{top:calc(var(--edgeGap) + 54px);grid-auto-flow:column;align-items:center}body.aloft #vicinity{max-width:190px;margin:0 0 0 -6px}}
body.flying{--stick:132px;--padsUp:max(30px,calc(var(--foot,18px) + 10px));--up:calc(max(var(--stick),var(--bar,120px)) + var(--padsUp) + 12px)}
.flight{position:fixed;z-index:5;left:50%;transform:translateX(-50%);bottom:max(26px,calc(var(--foot,18px) + 8px));display:grid;grid-template-columns:minmax(0,1fr);gap:8px;padding:10px 12px;border-radius:14px;width:min(520px,calc(100vw - 340px))}
.flight[hidden],.flightPads[hidden]{display:none}
.flight .top{display:flex;gap:8px;align-items:center}
.flight output{display:flex;flex:1;gap:16px;font-size:15px;font-weight:600;white-space:nowrap}
.flight output b{font-size:20px;font-variant-numeric:tabular-nums}
.flight .acts{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);gap:6px}
.flight button{min-height:48px;padding:0 4px;border-radius:10px;font-size:17px;font-weight:700;line-height:1.1;background:#d6e6e3;color:var(--ink);white-space:normal}
.flight .gold{background:#f6d08a}
.flight .stop{background:var(--pine);color:#fff;padding:0 18px;white-space:nowrap}
.flight .how{width:48px;flex:none}.flight .ear{flex:none;display:flex;align-items:center;gap:6px;padding:0 12px}.flight .ear svg{width:24px;height:24px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}.flight .ear[aria-pressed=true] .off,.flight .ear[aria-pressed=false] .on{display:none}
.flightPads .horn{align-self:end;pointer-events:auto;min-height:44px;padding:0 16px;border-radius:14px;border:2px solid #fcf4e5;background:#fcf4e5d9;color:var(--ink);font-size:15px;font-weight:700;box-shadow:var(--shade);touch-action:none;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none}
@media (min-width:900px),(max-height:520px){.flightPads .horn{display:none}}
@media (max-width:520px),(max-height:520px){.flight .ear{padding:0 10px}.flight .ear span{display:none}}
@media (max-width:520px){.flight:has(.ear) .more{display:none}}
.flight p{margin:0;font-size:15px;line-height:1.35;color:#3d4b64}.flight p[hidden]{display:none!important}
.flight .keys{text-align:center;font-size:14px}
.flightPads{display:flex;justify-content:space-between;position:fixed;z-index:5;left:max(14px,env(safe-area-inset-left));right:max(14px,env(safe-area-inset-right));bottom:var(--padsUp);pointer-events:none}
.flightPads div{position:relative;width:var(--stick);height:var(--stick);border-radius:50%;background:#fcf4e5b0;border:2px solid #fcf4e5;box-shadow:var(--shade);display:grid;place-items:center;pointer-events:auto;cursor:grab;touch-action:none;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none}
.flightPads .fast{border-color:#f0b429;box-shadow:0 0 0 4px #f0b429}
.flightPads i{width:42%;height:42%;border-radius:50%;background:var(--pine)}
.flightPads small{position:absolute;bottom:6%;font-size:12px;font-weight:600;color:var(--ink);pointer-events:none}
.flightPads p{display:grid;gap:10px;margin:0;align-content:center}
.flightPads p button{pointer-events:auto;width:92px;height:calc(var(--stick)/2 - 5px);min-height:44px;border-radius:14px;border:2px solid #fcf4e5;background:#fcf4e5d9;color:var(--ink);font-size:17px;font-weight:700;box-shadow:var(--shade);touch-action:none;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none}
@media (pointer:fine){.flight :is(.how,.help){display:none}}
@media (pointer:coarse){.flight .keys{display:none}}
@media (max-width:899px) and (min-height:521px){
body.flying{--stick:min(132px,34vw);--up:calc(var(--padsUp) + var(--stick) + 20px + var(--bar,120px))}
.flight{bottom:calc(var(--padsUp) + var(--stick) + 12px);width:min(520px,calc(100vw - 20px));padding:8px 10px}
}
@media (max-width:899px) and (min-height:521px) and (max-height:700px){.flight{padding:6px 8px;gap:6px;bottom:calc(var(--padsUp) + var(--stick) + 8px)}.flight button{min-height:44px;font-size:15px}.flight .how{width:44px}}
/* On a small phone the words about the pads take the place of the buttons, so the card stays as low as it is without them. */
@media (max-width:899px) and (max-height:720px),(max-height:520px){.flight:has(.help:not([hidden])) .acts{display:none}.flight .help{display:flex;align-items:center;min-height:44px;font-size:14px;line-height:1.25}.flight .more{display:none}}
@media (pointer:fine){.flight .acts{display:grid!important}.flight .help{display:none!important}}
@media (max-width:372px){.flight .more{display:none}.flight output{gap:8px;font-size:14px}.flight output b{font-size:17px}.flight button{font-size:15px}.flight .how{width:44px}.flight .stop{padding:0 9px}}
@media (max-height:520px){
body.flying{--stick:min(120px,35vh)}
.flight{bottom:var(--padsUp);width:min(440px,calc(100vw - 2*(var(--stick) + 24px)));padding:8px 10px;gap:6px}
.flight button{font-size:15px;padding:0 2px;min-height:44px}.flight .stop{padding:0 12px}.flight .how{width:44px}
.flight output{gap:10px;font-size:14px}.flight output b{font-size:17px}.flight .more{display:none}
body.flying:is([data-panel],:has(:is(#info,#proposal,#survey):not([hidden]))) :is(.flight,.flightPads){display:none}
}
`;

/** Whether a key belongs to a panel, a card or a box to type in, and not to the flight. */
export const keysElsewhere = e => panelOpen() || !!e.target.closest?.("input, select, textarea, [contenteditable], .panel, .card:not(.flight, .first)"); // .first: the buttons of the first screen

// The buttons that somebody went to with Tab since the last press of a mouse or finger. Space presses those. On any other button that kept the keyboard,
// such as the round map after its map was closed, Space flies, as it does on the view.
const reached = new Set();
let tab = false;
if (typeof addEventListener === "function") {
  addEventListener("keydown", e => (tab = e.key === "Tab"), true);
  addEventListener("pointerdown", () => ((tab = false), reached.clear()), true);
  addEventListener("focusin", e => tab && reached.add(e.target), true);
}
export const reachedByTab = button => reached.has(button);

export function createCockpit(ctx, {id, label, help, keys, acts, pads, turn, car = false, more = ""}) {
  const {camera, W} = ctx, bar = document.createElement("div"), box = document.createElement("div");
  if (!document.getElementById("flightStyle")) {
    const style = document.createElement("style");
    style.id = "flightStyle";
    style.textContent = CSS + COMPASS_CSS;
    document.head.append(style);
  }
  bar.id = id;
  bar.className = "flight card";
  bar.setAttribute("role", "group");
  bar.setAttribute("aria-label", label);
  bar.innerHTML = `<div class="top"><output>${car ? "" : `<span><b id="${id}High">0</b> ft<span class="more"> up</span></span>`}<span><b id="${id}Fast">0</b> mph</span>${car ? `<span class="more" id="${id}Name">Hatchback</span>` : ""}</output>
<button type="button" class="how" id="${id}How" aria-label="How to ${car ? "drive" : "fly"}" aria-controls="${id}Help">?</button>${more}<button type="button" class="stop" id="${id}Stop" title="${car ? "Get out. The car stays here" : "Walk on from the street below"}">Stop ${car ? "driving" : "flying"}</button></div>
<p class="help" id="${id}Help">${help}</p>
<div class="acts">${acts.map(([name, text, title], k) => `<button type="button" id="${id + name}" title="${title}"${k ? "" : ' class="gold"'}>${text}</button>`).join("")}</div>
<p class="keys">${keys}</p>`;
  box.id = id + "Pads";
  box.className = "flightPads";
  box.innerHTML = pads;
  const compass = turn && createCompass(ctx, {turn});
  if (compass) {
    box.firstElementChild.after(compass.button); // on a phone held upright it stands between the pads
    document.body.append(compass.sky);
  }
  bar.hidden = box.hidden = true;
  document.body.append(bar, box);
  new ResizeObserver(() => bar.offsetHeight && document.body.style.setProperty("--bar", bar.offsetHeight + "px")).observe(bar); // on a phone a card stands over it
  // A panel or map that closes gives the keyboard to the button that opened it. Here it goes to the view, or the next Space would open it again.
  const handBack = () => {
    const at = document.activeElement;
    if (!bar.hidden && at?.matches("button, a, summary") && !reachedByTab(at)) ctx.renderer.domElement.focus({preventScroll: true});
  };
  addEventListener("close", handBack, true);
  ctx.on("panel", name => name || handBack());
  // What the pads do, in words, by touch. It stays until each was used once, and the button with the question mark brings it back.
  const how = bar.querySelector(".how"), words = bar.querySelector(".help"), used = new Set();
  let done = 0;
  const tell = on => {
    clearTimeout(done);
    words.hidden = !on;
    how.setAttribute("aria-expanded", String(on));
  };
  how.addEventListener("click", () => tell(words.hidden));
  let lens = null, picture = null, shift = "", crowd = 1;
  /** The middle of the picture lies in the middle of what the card leaves free, or the card would hide the flyer. */
  function free() {
    const [w, h] = [innerWidth, innerHeight], up = bar.offsetHeight ? Math.round((h - bar.getBoundingClientRect().top) / 2) : 0, now = [w, h, up].join();
    if (now === shift) return;
    shift = now;
    crowd = h / (h - 2 * up);
    camera.setViewOffset(w, h, 0, up, w, h);
  }
  return {
    bar, pads: box,
    /** How many times higher the screen is than what the card leaves free. */
    crowd: () => crowd,
    /** One of `of` pads was used. */
    used(name, of) {
      if (used.add(name).size < of) {
        if (!words.hidden) done = setTimeout(tell, READ_MS, false); // somebody who needs only one pad is not left without the buttons
        return;
      }
      used.clear();
      tell(false);
    },
    /** The walk stands aside: the camera is the flyer's, everything loads by it, and in the air the haze thins and every window has its blind down. */
    enter(ride) {
      lens = [camera.near, camera.far];
      if (!car) {
        camera.near = 1;
        camera.far = 9000;
        camera.updateProjectionMatrix();
        picture = farPicture(ctx);
        ctx.get("light").blinds(true);
      }
      W.ride = {on: true, air: !car, ...ride};
      ctx.emit("view", "street"); // the haze thins (light.mjs)
      document.body.classList.add("flying");
      document.body.classList.add("aloft");
      bar.hidden = box.hidden = false;
      compass?.show(true);
      used.clear();
      tell(true);
      ctx.renderer.domElement.focus({preventScroll: true});
    },
    /** Gives the walk back. go() puts the visitor somewhere; without it they stay where a jump just put them. */
    leave(go) {
      W.ride = null;
      ctx.get("green").clear(0);
      picture?.dispose();
      picture = null;
      if (!car) ctx.get("light").blinds(false);
      [camera.near, camera.far] = lens;
      camera.clearViewOffset();
      shift = "";
      camera.rotation.z = 0;
      document.body.classList.remove("flying", "aloft");
      bar.hidden = box.hidden = true;
      compass?.show(false);
      go?.();
      ctx.emit("view", "street");
      ctx.renderer.domElement.focus({preventScroll: true});
    },
    frame(x, y) {
      free();
      picture?.frame(x, y);
    },
    seen: dt => compass?.frame(dt),
  };
}

/** Saves what is on the screen, with the sources under it. */
export function savePicture(ctx, name = "charlottesville-from-the-air.jpg") {
  const src = ctx.renderer.domElement, out = document.createElement("canvas"), pen = out.getContext("2d");
  [out.width, out.height] = [src.width, src.height];
  ctx.get("light").render(); // the browser clears the picture after each frame, so it is copied right after this one
  if ("filter" in pen && src.classList.contains("film")) pen.filter = "url(#walkFilm)";
  pen.drawImage(src, 0, 0);
  pen.filter = "none";
  const size = Math.max(13, Math.round(out.width / 90)), text = "opencharlottesville.org · © OpenStreetMap contributors · City of Charlottesville · USGS";
  pen.font = `600 ${size}px system-ui, sans-serif`;
  pen.fillStyle = "#16233ab0";
  pen.fillRect(0, out.height - size * 2, Math.min(out.width, pen.measureText(text).width + size * 1.6), size * 2);
  pen.fillStyle = "#fff";
  pen.fillText(text, size * 0.8, out.height - size * 0.65, out.width - size * 1.6);
  out.toBlob(blob => {
    if (!blob) return ctx.get("ui").notice("The picture could not be saved.", 4000);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    ctx.get("ui").notice("Picture saved.", 2500);
  }, "image/jpeg", 0.92);
}

/** A round pad with a knob, for a thumb or a mouse. At its edge it is fast: the [x, y] that set() gets then has `fast`. */
export function stick(box, set) {
  const knob = box.firstElementChild;
  let held = false;
  const to = e => {
    const b = box.getBoundingClientRect(), r = b.width / 2;
    let x = (e.clientX - b.left - r) / (r * 0.72), y = (e.clientY - b.top - r) / (r * 0.72);
    const fast = Math.hypot(x, y) * 0.72 > 0.88, n = Math.max(1, Math.hypot(x, y)), far = r * (fast ? 0.62 : 0.5);
    [x, y] = [x / n, y / n];
    held = true;
    set(Object.assign([x, y].map(v => (Math.abs(v) < 0.14 ? 0 : v)), {fast})); // a straight climb does not drift into a turn
    box.classList.toggle("fast", fast);
    knob.style.transform = `translate(${(x * far).toFixed(1)}px,${(y * far).toFixed(1)}px)`;
  };
  const off = () => {
    held = false;
    set(null);
    box.classList.remove("fast");
    knob.style.transform = "";
  };
  box.addEventListener("pointerdown", e => {
    e.preventDefault();
    box.setPointerCapture(e.pointerId);
    to(e);
  });
  box.addEventListener("pointermove", e => held && to(e));
  for (const end of ["pointerup", "pointercancel", "lostpointercapture"]) box.addEventListener(end, off);
  box.addEventListener("contextmenu", e => e.preventDefault());
}
