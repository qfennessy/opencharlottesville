// Starts what flies over the city, and loads it only then: drone.js holds all of it (drone.mjs). Until a visitor chooses it, this is all there is.
//
// Interface: createFlight(ctx) -> {start(), stop(), flying(), frame(dt, now), drone()}
export function createFlight(ctx) {
  let drone = null, loading = null, wanted = false;
  const say = (text, ms) => ctx.get("ui").notice(text, ms);
  const load = () => (loading ??= new Promise((done, fail) => {
    const s = document.createElement("script");
    s.src = "drone.js";
    s.onload = () => done(ctx.W.createDrone(ctx));
    s.onerror = () => {
      s.remove();
      loading = null;
      fail(new Error("drone.js"));
    };
    document.head.append(s);
  }));
  async function start() {
    if (wanted || drone?.flying()) return;
    wanted = true;
    try {
      if (!ctx.data.whole || !drone) say("Getting the drone ready…", 8000);
      const [d] = await Promise.all([load(), ctx.data.wholeReady]);
      drone = d;
      if (wanted) drone.start();
    } catch {
      say("The drone could not load. Please try again.", 6000);
    } finally {
      wanted = false;
    }
  }
  ctx.on("jump", () => (wanted = false)); // the visitor went elsewhere while it loaded
  return {
    start,
    stop: () => drone?.stop(),
    flying: () => !!drone?.flying(),
    drone: () => drone, // for the checks
    frame: (dt, now) => drone?.frame(dt, now),
  };
}
