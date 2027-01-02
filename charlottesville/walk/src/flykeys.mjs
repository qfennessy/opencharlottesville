// How one flies: the same keys, pads, buttons and words for the drone and the jet pack (drone.mjs, jetpack.mjs). W is ahead, as on foot.
// The same file in Open Charlottesville and Open Belmont: change both.
//
// Interface: flyWords({home, more, moreKeys}) -> what createCockpit needs: {pads, help, keys, acts}
//            createHands(ctx, seat, {on, eye, acts}) -> {held, pads, read(dt), clear()}. on(): somebody flies now. acts: {Stop, Land, Home, Eye, Picture}, what each button does
//            read(dt) -> {ahead, side, turn, lift, fast, drop, tilt}, from the keys, the pads and a game controller together
//            hurry(was, by, dt) -> seconds that one has held forward; at HURRY_S it goes fast by itself
import {jetStick} from "../../../viewer/jetpack.mjs";
import {keysElsewhere, reachedByTab, stick} from "./cockpit.mjs";
import {somethingOpen} from "./keys.mjs";

const KEYS = {KeyW: "ahead", ArrowUp: "ahead", KeyS: "back", ArrowDown: "back", KeyA: "left", KeyD: "right", ArrowLeft: "turnLeft", ArrowRight: "turnRight",
  Space: "up", PageUp: "up", KeyQ: "down", PageDown: "down", ShiftLeft: "fast", ShiftRight: "fast"};
export const HURRY_S = 2, WELL = 0.7; // s that one holds forward before it goes fast, and how far forward a stick counts as held

export const flyWords = ({home, more}) => ({
  pads: `<div data-stick="move"><i></i><small>fly · turn</small></div><p><button type="button" data-lift="up">Up</button><button type="button" data-lift="down">Down</button></p>`,
  help: `Hold Up to climb, let go to hover. Round pad: fly and turn. Hold it forward to go fast.<span class="more"> ${more}</span>`,
  keys: "Space up · Q down · W A S D fly · arrows turn · J stop<br>Hold W for two seconds to go fast, or press Shift.",
  acts: [["Land", "Land", "Come down here"], ["Home", "Home", home], ["Eye", "Look ahead", "See what you see from up there (V)"], ["Picture", "Picture", "Save a picture"]]});

/** How long one has held forward. Turning and climbing do not end it, letting go does, so small taps stay slow. */
export const hurry = (was, by, dt) => (by.ahead >= WELL ? was + dt : 0);

export function createHands(ctx, seat, {on, eye, acts}) {
  const held = new Set(), pads = {}, $ = id => document.getElementById(id), round = seat.pads.querySelector("[data-stick]");
  let ahead = 0;
  const busy = e => keysElsewhere(e) || (e.code === "Space" && reachedByTab(e.target.closest?.("button, a, summary")));
  const view = () => ctx.renderer.domElement.focus({preventScroll: true});
  // A panel or map that closes gives the keyboard to the button that opened it. In the air it goes to the view, or the next Space would open it again.
  addEventListener("close", () => {
    const at = document.activeElement;
    if (on() && at?.matches("button, a, summary") && !reachedByTab(at)) view();
  }, true);
  addEventListener("keydown", e => {
    if (!on() || e.metaKey || e.ctrlKey || e.altKey || busy(e)) return;
    if (/^Key/.test(e.code) && $("letters")?.checked === false) return; // Settings: letter keys off. Space, Page Down and the arrow keys are left.
    if (e.code === "KeyV" && !e.repeat) return somethingOpen() ? undefined : eye();
    const k = KEYS[e.code];
    if (!k) return;
    e.preventDefault();
    held.add(k);
  });
  addEventListener("keyup", e => {
    if (held.delete(KEYS[e.code]) && e.code === "Space") e.preventDefault(); // or a button that has the keyboard is pressed as the key comes up
  });
  addEventListener("blur", () => held.clear());
  for (const [name, go] of Object.entries(acts))
    $(seat.bar.id + name).addEventListener("click", () => {
      go();
      if (on() && matchMedia("(pointer:fine)").matches) view();
    });
  stick(round, at => {
    if (at) pads.stick = at;
    else if (pads.stick) {
      delete pads.stick;
      seat.used("stick", 2);
    }
  });
  for (const b of seat.pads.querySelectorAll("[data-lift]")) {
    const way = b.dataset.lift, off = () => pads[way] && (delete pads[way], seat.used("lift", 2));
    b.addEventListener("pointerdown", e => {
      e.preventDefault();
      b.setPointerCapture(e.pointerId);
      pads[way] = true;
    });
    for (const end of ["pointerup", "pointercancel", "lostpointercapture"]) b.addEventListener(end, off);
    b.addEventListener("contextmenu", e => e.preventDefault());
  }
  return {
    held, pads,
    read(dt) {
      const pad = navigator.getGamepads?.().find?.(g => g?.connected && g.axes.length >= 4) ?? null, by = jetStick(held, pads, pad), tilt = pad && Math.abs(pad.axes[3]) > 0.14 ? pad.axes[3] : 0;
      ahead = hurry(ahead, by, dt);
      const fast = by.fast || ahead >= HURRY_S;
      if (pads.stick) round.classList.toggle("fast", fast); // the ring of the pad says so
      return {...by, fast, tilt};
    },
    clear() {
      held.clear();
      for (const k in pads) delete pads[k];
      ahead = 0;
    },
  };
}
