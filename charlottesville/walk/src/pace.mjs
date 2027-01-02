// Pacing for work that is built a slice at a time, so building a block never hitches the walk.
//
// A module that builds in steps (a generator whose bare `yield` is a checkpoint) asks pace for its
// slice each frame. The slice is what is left of a frame's CPU target after the last frames' own
// work, so a frame that already spent time on input, tiles or a shadow refresh builds less. Large new
// geometry is uploaded to the GPU one buffer a frame (viewer/walk-upload.mjs) while the old block is
// still on screen, so the swap itself costs no upload. Every step longer than the slice is counted.
//
// Interface: createPace(ctx) -> {frame(), budget(), run(it), upload(group), stats()}
//                 run(it, least) spends at least that many ms, for work the visitor waits for
//   budget()      ms this frame's background building may spend
//   run(it)       advance a step generator within what is left of this frame's slice; returns {done, value}.
//                 [integration r1] The slice is shared: ground, buildings relief and trees all draw on it,
//                 each takes at least one step a frame, so together they never spend more than one slice.
//   due()         inside run(): the slice is spent, so a long loop should yield at its next checkpoint
//   upload(group) a step generator that uploads the group's large buffers, one per step
import {uploadSteps} from "../../../viewer/walk-upload.mjs";

export function createPace(ctx) {
  const target = () => (ctx.phone() ? 7.5 : 9);   // ms of CPU a frame, leaving room for the GPU and compositor
  let spent = 4, over = 0, steps = 0, worst = 0, used = 0, deadline = 0, left = 0;
  // On a computer that draws slowly the slices came to 1.5 ms every second or two, and a block took minutes.
  // There the building may take an eighth of a frame. The last four frames without the longest tell that from one hitch: a slow browser
  // often gives a long frame and a short one by turns.
  const SLOW = 100; // ms a frame
  let lastAt = 0, slow = 0;
  const gaps = [0, 0, 0, 0];
  const W = ctx.W;

  function frame() {
    const now = performance.now();
    gaps.shift();
    gaps.push(lastAt ? now - lastAt : 0);
    lastAt = now;
    slow = (gaps.reduce((a, b) => a + b) - Math.max(...gaps)) / 3;
    // The shell's work times include the last frame's render. Follow them, slowly upward and quickly down.
    const n = W.workTimes.length;
    left = budget(); // [integration r2] a fresh slice every frame, even before the first work time
    if (!n) return;
    const last = Math.max(0, W.workTimes[n - 1] - used);
    spent += (last - spent) * (last > spent ? 0.2 : 0.5);
    used = 0;
    left = budget();
  }

  // [gauntlet feel] While the opening cover hides the scene (ui.mjs sets W.covered), nothing on screen can
  // hitch, so the first blocks build in larger slices and the cover lifts sooner. [r3] 100 ms: fewer, longer
  // frames spend less of the cover on each frame's fixed work. The held frame of a mode switch counts too.
  const budget = () => (W.covered ? 100 : slow > SLOW ? Math.min(250, slow / 8) : Math.min(5, Math.max(1.5, target() - spent)));

  function run(it, least = 0) {
    const t0 = performance.now(), until = (deadline = t0 + Math.max(least, left));
    let r;
    for (;;) {
      const s = performance.now();
      r = it.next();
      const d = performance.now() - s;
      steps++;
      if (d > worst) worst = d;
      if (d > budget()) over++;
      if (r.done || performance.now() >= until) break;
    }
    used += performance.now() - t0;
    left -= performance.now() - t0;
    return r;
  }

  return {
    frame,
    budget,
    run,
    due: () => performance.now() >= deadline,
    upload: group => uploadSteps(ctx.renderer, [group]),
    stats: () => ({budget: +budget().toFixed(1), steps, over, worstStep: +worst.toFixed(1)}),
    left: () => left,
    slow: () => slow > SLOW,
  };
}
