// The City's 2025 proposal for 5th Street SW, on one block, off until a visitor turns it on: Today or Proposed.
//
// What is what: the width of today's road is measured on the City's outline (fifth-street-sizes.mjs). The City's corridor
// plan writes 6, 6 and 4 ft for the two bike lanes and the buffer near Harris Road. That they hold on this block too is
// our assumption. The car lane is what those leave. The posts, the paint pattern and today's lane lines (streets.mjs) are
// drawn. At Cleveland Avenue the City showed two choices, to remove the turn lane or to adjust it; this is removal, as on
// its corridor plan, and no final choice was found. The card says all of this. Records only (Geometry) leaves all of it out.
//
// Interface: createProposal(ctx) -> {wire(), mode(), frame(), paint() -> {hides(polygon), polys: [[polygon, colour]]} or null,
//   steer(at) -> moves a southbound car or bus into the one lane left,
//   path(at, riding) -> how far to the right of the walked line someone rides or walks here, in feet, or null}
import {CUTS} from "./fifth-street-sizes.mjs";

export const PLAN = {bike: 6, buffer: 4};
const WHITE = 0xeee9d9, YELLOW = 0xf2c23e, GREEN = 0x3f9f5f, BLUE = 0x5b6db0;
const POST_EVERY = 18, EASE = 110; // ft between posts, as spaced on the plan; ft over which traffic moves across
const SHOWN = 1500;                // ft from the block within which the card offers no way there
const START = [-2081, -6671, 212]; // southbound, beside the west sidewalk
const EDGE = 3.5;                  // ft from the road to where someone walks: the middle of the sidewalk, where there is one
const ENDS = ["Brookwood Drive", "Cleveland Avenue"];
const $ = s => document.querySelector(s);

/** The block as a path along the median's edge: at(s, d) is the point d ft west of it, s ft south of its start. */
export function track(cuts = CUTS) {
  const along = [0];
  for (let k = 1; k < cuts.length; k++) along.push(along[k - 1] + Math.hypot(cuts[k][0] - cuts[k - 1][0], cuts[k][1] - cuts[k - 1][1]));
  const length = along[along.length - 1];
  const find = s => {
    let k = 1;
    while (k < cuts.length - 1 && along[k] < s) k++;
    const [a, b] = [cuts[k - 1], cuts[k]], l = along[k] - along[k - 1], t = (s - along[k - 1]) / l;
    return {a, b, t, ux: (b[0] - a[0]) / l, uy: (b[1] - a[1]) / l};
  };
  return {
    length,
    at(s, d) {
      const {a, b, t, ux, uy} = find(s);
      return [a[0] + (b[0] - a[0]) * t + uy * d, a[1] + (b[1] - a[1]) * t - ux * d];
    },
    width(s) {
      const {a, b, t} = find(s);
      return a[2] + (b[2] - a[2]) * t;
    },
    /** Where a point is: {s, d, ux, uy}. The ends run on straight, so s can be below 0 or past the length. */
    locate(x, y) {
      let best = null;
      for (let k = 1; k < cuts.length; k++) {
        const a = cuts[k - 1], b = cuts[k], l = along[k] - along[k - 1], ux = (b[0] - a[0]) / l, uy = (b[1] - a[1]) / l;
        let t = (x - a[0]) * ux + (y - a[1]) * uy;
        t = Math.max(k === 1 ? -Infinity : 0, Math.min(k === cuts.length - 1 ? Infinity : l, t));
        const px = a[0] + ux * t, py = a[1] + uy * t, off = Math.hypot(x - px, y - py);
        if (!best || off < best.off) best = {off, s: along[k - 1] + t, d: (x - px) * uy - (y - py) * ux, ux, uy};
      }
      return best;
    },
  };
}

/** What the plan puts on the road, each [polygon in tenths, colour], from the median's edge to the west curb. */
export function planPaint(road = track()) {
  const out = [], L = road.length, lane = road.width(0) - 2 * PLAN.bike - PLAN.buffer, inner = lane + PLAN.buffer, outer = inner + 2 * PLAN.bike;
  const poly = points => [points.flatMap(([s, d]) => road.at(s, d).map(v => Math.round(v * 10)))];
  const band = (s0, s1, d, w, colour) => {
    for (let s = s0; s < s1; s += 20) {
      const e = Math.min(s1, s + 20);
      out.push([poly([[s, d - w / 2], [e, d - w / 2], [e, d + w / 2], [s, d + w / 2]]), colour]);
    }
  };
  band(L - 42, L - 2, inner + PLAN.bike, 2 * PLAN.bike - 0.6, GREEN); // the plan colours the approach to the crossing
  band(0, L, 0.7, 0.35, YELLOW);
  band(0, L, lane + 0.25, 0.5, WHITE);
  band(0, L, inner - 0.25, 0.5, WHITE);
  for (let s = 4; s < L - 8; s += 9) out.push([poly([[s, lane + 0.5], [s + 0.8, lane + 0.5], [s + 3.8, inner - 0.5], [s + 3, inner - 0.5]]), WHITE]);
  for (let s = 0; s < L - 4; s += 12) band(s, s + 4, inner + PLAN.bike, 0.35, YELLOW);
  // An arrow in each lane, southbound on the west side: riders keep right.
  const arrow = (s, d, way) => {
    out.push([poly([[s, d - 0.25], [s + way * 4, d - 0.25], [s + way * 4, d + 0.25], [s, d + 0.25]]), WHITE], [poly([[s + way * 4, d - 1.1], [s + way * 7, d], [s + way * 4, d + 1.1]]), WHITE]);
  };
  for (let s = 30; s < L - 50; s += 110) arrow(s, inner + 1.5 * PLAN.bike, 1), arrow(s + 20, inner + PLAN.bike / 2, -1);
  arrow(L - 30, inner + 1.5 * PLAN.bike, 1), arrow(L - 12, inner + PLAN.bike / 2, -1);
  const wide = s => road.width(s) - outer; // room west of the bike lanes: today's right-turn lane
  for (let s = 0; s < L; s += 20) if (wide(s) > 2) band(s, Math.min(L, s + 20), outer, 0.35, WHITE);
  for (let s = 0; s < L - 6; s += 8) {
    const w = wide(s) - 1;
    if (w > 2) out.push([poly([[s, outer + 0.4], [s + 1, outer + 0.4], [s + 1 + w / 3, outer + w], [s + w / 3, outer + w]]), BLUE]);
  }
  return {polys: out, lane, inner, outer};
}

export function createProposal(ctx) {
  const {THREE, data} = ctx, road = track(), plan = planPaint(road);
  const middle = road.at(road.length / 2, plan.inner);
  let open = false, proposed = false, posts = null, inside = false;
  const shown = () => open && proposed && ctx.state.mode === "illustrated";

  function drawPosts() {
    if (posts) {
      ctx.world.remove(posts);
      posts.dispose();
      posts.geometry.dispose();
      posts.material.dispose();
      posts = null;
    }
    if (!shown()) return;
    const n = Math.floor((road.length - 12) / POST_EVERY), m = new THREE.Matrix4();
    posts = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.14, 0.14, 3, 10).translate(0, 1.5, 0), new THREE.MeshLambertMaterial({color: 0xf4f4f0}), n);
    for (let k = 0; k < n; k++) {
      const [x, y] = road.at(6 + k * POST_EVERY, plan.lane + PLAN.buffer / 2);
      posts.setMatrixAt(k, m.makeTranslation(x, data.terrain.surface(x, y), -y));
    }
    posts.name = "proposed posts";
    posts.castShadow = true;
    posts.frustumCulled = false;
    posts.raycast = () => {};
    posts.userData.illustration = "the posts of a proposed bikeway on 5th Street SW (the City's plan does not say what kind)";
    ctx.world.add(posts);
  }

  function show() {
    $("#proposalSwitch").checked = open;
    $("#proposal").hidden = !open;
    $("#proposalToday").setAttribute("aria-pressed", String(!proposed));
    $("#proposalPlan").setAttribute("aria-pressed", String(proposed));
    const geometry = ctx.state.mode !== "illustrated";
    $("#proposalSays").textContent = geometry ? "Geometry shows records only, and a proposal is not a record. Choose Illustrated to compare."
      : proposed ? `Proposed: two bike lanes of 6 ft and a 4 ft buffer with posts. That leaves one southbound lane of about ${plan.lane.toFixed(0)} ft. The right-turn lane at Cleveland Avenue is painted out: one of two choices the City showed.`
        : "Today: two southbound lanes and a painted bike lane, on a road about 26 ft wide. Its lane lines are estimated.";
    $("#proposalRide").hidden = !shown();
  }
  function set(nextOpen, nextProposed) {
    const was = shown();
    [open, proposed] = [nextOpen, nextProposed];
    ctx.state.proposal = open ? proposed ? "1" : "today" : "";
    show();
    if (was === shown()) return;
    drawPosts();
    ctx.get("ground").redraw();
  }
  // The page's address follows the card, so that a reload or a copied address opens the same comparison at the same spot.
  function address() {
    const q = new URLSearchParams(location.search), {proposal, x, y, heading} = ctx.state;
    if (proposal) q.set("proposal", proposal);
    else q.delete("proposal");
    const text = q.toString().replace(/%3A/g, ":");
    history.replaceState(null, "", location.pathname + (text ? "?" + text : "") + `#${x.toFixed(1)},${y.toFixed(1)},${((Math.round(heading) % 360) + 360) % 360}`);
  }
  const choose = (...to) => (set(...to), address());
  const go = () => (ctx.get("movement").goTo(...START), setTimeout(address, 300)); // once the walker is there
  /** Bike from one end of the block to the other, in the lane that goes that way: 1 south, -1 north. */
  function ride(way) {
    const {ux, uy} = road.locate(...road.at(road.length / 2, 0)), move = ctx.get("movement");
    move.goSpot(...road.at(way > 0 ? 12 : road.length - 12, plan.inner), (Math.atan2(ux * way, uy * way) * 180 / Math.PI + 360) % 360);
    move.setRiding(true);
    setTimeout(address, 300);
  }

  return {
    wire() {
      ctx.get("ui").addSwitch({id: "proposalSwitch", label: "Proposal for 5th Street SW, 2025", checked: false, onChange: on => choose(on, on),
        title: "Compare one block today with the City's 2025 bikeway proposal. Not a record of what is there."});
      $("#proposalToday").addEventListener("click", () => choose(true, false));
      $("#proposalPlan").addEventListener("click", () => choose(true, true));
      $("#proposalClose").addEventListener("click", () => choose(false, false));
      $("#proposalGo").addEventListener("click", go);
      $("#proposalSouth").addEventListener("click", () => ride(1));
      $("#proposalNorth").addEventListener("click", () => ride(-1));
      const asked = new URLSearchParams(location.search).get("proposal");
      if (asked === "today" || asked === "1") set(true, asked === "1");
    },
    mode() {
      if (!$("#proposalSwitch")) return;
      show();
      drawPosts();
    },
    frame() {
      if (!open) return;
      const p = ctx.get("movement").position(), far = Math.hypot(p.x - middle[0], p.y - middle[1]) > SHOWN;
      if ($("#proposalGo").hidden === far) $("#proposalGo").hidden = !far;
      // Past an end of the block the new lanes stop, because the drawing does.
      const q = road.locate(p.x, p.y), on = shown() && q.d > 0 && q.d < 45 && q.s > 0 && q.s < road.length;
      if (inside && !on && shown() && q.d > 0 && q.d < 45 && Math.min(Math.abs(q.s), Math.abs(q.s - road.length)) < 40)
        ctx.get("ui").notice(`The drawing stops at ${ENDS[q.s > 0 ? 1 : 0]}. The City’s plan goes on.`, 5000);
      inside = on;
    },
    paint: () => shown() ? {
      polys: plan.polys,
      // Today's paint on this road goes: any piece whose middle lies on it.
      hides(polygon) {
        const r = polygon[0];
        let x = 0, y = 0;
        for (let k = 0; k < r.length; k += 2) x += r[k], y += r[k + 1];
        const q = road.locate(x / r.length / 5, y / r.length / 5);
        return q.s > -1 && q.s < road.length && q.d > 0 && q.d < road.width(q.s);
      },
    } : null,
    path(at, riding) {
      if (!shown() || !(at.dx || at.dy)) return null;
      const q = road.locate(at.x, at.y), along = at.dx * q.ux + at.dy * q.uy;
      if (q.d < 0 || q.d > 26 || q.s < -EASE / 2 || q.s > road.length + EASE / 2 || Math.abs(along) < 0.8) return null;
      const t = Math.max(0, Math.min(1, 1 + Math.min(q.s, road.length - q.s) / (EASE / 2)));
      const d = riding ? plan.inner + PLAN.bike * (along > 0 ? 1.5 : 0.5) : road.width(Math.max(0, Math.min(road.length, q.s))) + EDGE;
      return (d - q.d) * Math.sign(along) * t * t * (3 - 2 * t);
    },
    steer(at) {
      if (!shown()) return at;
      const q = road.locate(at.x, at.y);
      if (q.d < 0 || q.d > 26 || q.s < -EASE || q.s > road.length + EASE || Math.sin(at.heading) * q.ux + Math.cos(at.heading) * q.uy < 0.8) return at;
      const t = Math.max(0, Math.min(1, 1 + Math.min(q.s, road.length - q.s) / EASE)), move = (plan.lane / 2 - q.d) * t * t * (3 - 2 * t);
      at.x += q.uy * move;
      at.y -= q.ux * move;
      return at;
    },
  };
}
