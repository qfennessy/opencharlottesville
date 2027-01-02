// Starts what flies over the city or drives in it, and loads it only then: drone.js holds the drone (drone.mjs), jetpack.js the jet pack
// (jetpack.mjs), drive.js the car (drive.mjs).
// Until a visitor chooses one, this is all there is. J puts the jet pack on, and while one flies, with the pack or the drone, J stops it.
//
// Interface: createFlight(ctx) -> {start(kind), stop(), flying(), frame(dt, now), drone(), jetpack(), car()}
import {createNPC} from "../../../viewer/street-people.mjs";
import {somethingOpen} from "./keys.mjs";

const KINDS = {drone: {wait: "Getting the drone ready…", fail: "The drone could not load. Please try again."},
  jetpack: {wait: "Getting the jet pack ready…", fail: "The jet pack could not load. Please try again."},
  drive: {wait: "Getting your car ready…", fail: "The car could not load. Please try again."}};

export function createFlight(ctx) {
  const ready = {}, loading = {}; // by kind
  let wanted = null;
  const say = (text, ms) => ctx.get("ui").notice(text, ms);
  ctx.W.createNPC = createNPC; // the person who wears the pack is one of the people of the street
  const load = kind => (loading[kind] ??= new Promise((done, fail) => {
    const s = document.createElement("script");
    s.src = kind + ".js";
    s.onload = () => done(ctx.W.flyers[kind](ctx));
    s.onerror = () => {
      s.remove();
      delete loading[kind];
      fail(new Error(s.src));
    };
    document.head.append(s);
  }));
  const now = () => Object.values(ready).find(f => f.flying());
  async function start(kind = "drone") {
    if (wanted || ready[kind]?.flying()) return;
    wanted = kind;
    try {
      if (!ctx.data.whole || !ready[kind]) say(KINDS[kind].wait, 120000); // on a slow line it takes long, and what comes next takes its place
      const [f] = await Promise.all([load(kind), ctx.data.wholeReady]);
      ready[kind] = f;
      if (!wanted) return;
      now()?.stop();
      say(KINDS[kind].wait, 300);
      f.start();
    } catch {
      say(KINDS[kind].fail, 6000);
    } finally {
      wanted = null;
    }
  }
  ctx.on("jump", () => (wanted = null)); // the visitor went elsewhere while it loaded
  addEventListener("keydown", e => {
    if (e.code !== "KeyJ" || e.repeat || e.metaKey || e.ctrlKey || e.altKey || document.getElementById("letters")?.checked === false) return;
    if (somethingOpen() || e.target.closest?.("input, select, textarea, [contenteditable]")) return;
    const aloft = [ready.jetpack, ready.drone].find(f => f?.flying());
    aloft ? aloft.leave() : start("jetpack");
  });
  return {
    start,
    stop: () => now()?.stop(),
    flying: () => !!now(),
    drone: () => ready.drone, // for the checks
    jetpack: () => ready.jetpack,
    car: () => ready.drive,
    frame: (dt, t) => now()?.frame(dt, t),
  };
}
