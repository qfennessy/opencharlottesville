// The map of 1907: a Sanborn fire insurance map from the Library of Congress, laid on the walk's grid by
// build/old_map.py and served as small pictures (data/oldmap/1907/). The city map (citymap.mjs) and the round
// map (minimap.mjs) draw it. It is a record, shown unchanged: its labels include racist words of its time, so
// the city map says so before the first look. Nothing loads until someone asks for it.
//
// Interface: createOldMap(ctx) -> {on(), set(on), covers(x, y), paint(o, {cx, cy, k, w, h, dpr}), version()}
//   paint draws the part of the map round (cx, cy) feet, at k px a foot, in the middle of a w by h px drawing.
//   Emits "oldmap" when it is turned on or off and when more of it has loaded.
import {createPyramid} from "./pyramid.mjs";

export function createOldMap(ctx) {
  let shown = false, version = 0, told = 0;
  const changed = () => {
    version++;
    // Many pictures land together: one new drawing does for all of them.
    if (!told) told = setTimeout(() => ((told = 0), ctx.emit("oldmap")), 60);
  };
  const map = createPyramid("data/oldmap/1907/", changed);

  return {
    paint: map.paint, covers: map.covers, on: () => shown, version: () => version,
    /** Settles once the list of pictures is here, so covers() can answer. */
    async set(on) {
      if (on === shown) return;
      shown = on;
      changed();
      if (on) await map.load().catch(err => console.warn("the map of 1907 did not load", err));
    },
  };
}
