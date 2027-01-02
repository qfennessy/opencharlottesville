// The years panel: the buildings that still stand, as of a chosen year, and buildings coloured by age.
//
// The year is a record: the City assessor's year built, for the main building of a parcel. A shed or garage does
// not take the year of the house beside it. A building with no year stays in view in plain grey. This is not the
// city as it was: whatever has been torn down is missing, and the streets and trees are today's. The panel says so.
//
// Every building mesh carries `era` (its year, and the height of its foot), and one shared uniform holds the
// chosen year, so moving the slider redraws no geometry. A building rises only in play, after its year.
//
// Interface: createTime(ctx) -> {wire(), enter(), leave(old), sign(), stop(), follow(search), isOpen(), frame(dt, now), on(), past(), ages(), moving(), gone(row), colour(row),
//   built(row), year(), last, version(), dress(group), mapNote()}; eraMaterial(material). Emits "year" when the year or the
//   colours change, and "shade" when the shadows are due.
import {readState, readdress} from "./geo.mjs";
const FIRST = 1800, OPENS_AT = 1950, RISE = 3; // years a building takes to rise in play
// Oldest to newest, dark to light in one warm run, 25 years each. The grey for no year is outside the run.
export const AGES = [["#4b1235", "Before 1900"], ["#9c2f22", "1900 to 1924"], ["#d2601f", "1925 to 1949"], ["#ec9a3c", "1950 to 1974"],
  ["#f5c777", "1975 to 1999"], ["#fbeec4", "2000 on"]];
export const NO_YEAR = "#8f979c";
const ageOf = year => (year < 1900 ? 0 : Math.min(5, Math.floor((year - 1875) / 25)));
const KEY = [...AGES, [NO_YEAR, "No year"]].map(([c, name]) => `<li><i style="background:${c}"></i>${name}</li>`).join("");
const $ = s => document.querySelector(s);

// ---------- drawing ----------

const now = {value: null}, colours = {value: null}; // now: x the year, y the years a rise takes, z on, w colour by age

/**
 * Teach a building material the chosen year. Meshes give each vertex `era`: x is 0 for not a building, 1 for no
 * year on record, else the year; y is the height of the building's foot. A mesh without it is left alone.
 */
export function eraMaterial(material) {
  const before = material.onBeforeCompile, key = material.customProgramCacheKey();
  material.defaultAttributeValues = {...material.defaultAttributeValues, era: [0, 0]};
  material.customProgramCacheKey = () => key + " era";
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    shader.uniforms.eraNow = now;
    shader.uniforms.eraColours = colours;
    shader.vertexShader = "attribute vec2 era;\nuniform vec4 eraNow;\nuniform vec3 eraColours[7];\nvarying vec4 vEra;\n" +
      shader.vertexShader.replace("#include <begin_vertex>", `#include <begin_vertex>
      vEra = vec4(0.);
      if (eraNow.z > .5 && era.x > .5) {
        if (era.x > 1.5) {
          float up = clamp((eraNow.x + .5 - era.x) / eraNow.y, 0., 1.);
          transformed.y = mix(era.y, transformed.y, up);
          if (up <= 0.) transformed.y -= 2000.;
          if (eraNow.w > .5) vEra = vec4(eraColours[era.x < 1900. ? 0 : int(min(5., floor((era.x - 1875.) / 25.)))], .94);
        } else vEra = vec4(eraColours[6], .94);
      }`);
    shader.fragmentShader = "varying vec4 vEra;\n" + shader.fragmentShader.replace("#include <specularmap_fragment>", `#include <specularmap_fragment>
      if (vEra.a > 0.) diffuseColor.rgb = mix(diffuseColor.rgb, vEra.rgb * mix(.7, 1., smoothstep(.02, .3, dot(diffuseColor.rgb, vec3(.3, .59, .11)))), vEra.a);`);
  };
  return material;
}

// ---------- the module ----------

export function createTime(ctx) {
  const {THREE} = ctx;
  now.value ??= new THREE.Vector4(9999, 0.4, 0, 0);
  colours.value ??= [...AGES.map(a => a[0]), NO_YEAR].map(c => new THREE.Color(c));
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const last = Number(ctx.data.manifest.snapshot.slice(0, 4));
  let on = false, ages = false, year = last, shown = last, playing = false, held = 0, span = 0.4;
  let version = 0, changedAt = -1e9, shadedAt = 0, years = [], total = 0, ready = false;

  const built = row => ctx.get("buildings").built(row);
  const past = () => on && year < last;
  const active = () => on && ready && (past() || ages);
  function gone(row) {
    if (!past() || !ready) return false;
    const b = built(row);
    return b > 0 && b > year;
  }
  /** The flat colour of a building on a map: null for the map's own. */
  const colour = row => {
    if (!active()) return null;
    const b = built(row);
    return !b ? "#c3c8ca" : ages ? AGES[ageOf(b)][0] : null;
  };

  // The depth pass that casts shadows has to leave the same buildings out.
  let depth = null;
  const depthMaterial = () => {
    if (!depth) {
      depth = eraMaterial(new THREE.MeshDepthMaterial({depthPacking: THREE.RGBADepthPacking}));
      depth.userData.shared = true;
    }
    return depth;
  };
  function dress(group) {
    group.traverse(o => {
      const g = o.geometry, u = o.userData;
      if (!g || g.attributes.era) return;
      const n = g.attributes.position.count, era = new Float32Array(2 * n);
      if (u.records && (u.starts || u.vertexStarts)) {
        const from = k => (u.vertexStarts ? u.vertexStarts[k] : 3 * u.starts[k]);
        u.records.forEach((rec, k) => {
          const b = built(rec.row) || 1, end = k + 1 < u.records.length ? from(k + 1) : n;
          for (let i = from(k); i < end; i++) {
            era[2 * i] = b;
            era[2 * i + 1] = rec.base;
          }
        });
      } else if (u.landmark) for (let i = 0; i < n; i++) era[2 * i] = 1;
      else return;
      g.setAttribute("era", new THREE.BufferAttribute(era, 2));
      if (o.castShadow) o.customDepthMaterial = depthMaterial();
    });
  }
  ctx.on("tile", key => {
    if (on && ready) dress(ctx.W.tiles.get(key).group);
  });

  // ---------- the panel ----------

  const number = n => n.toLocaleString("en-US");
  function standing(y) {
    let lo = 0, hi = years.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      years[mid] <= y ? (lo = mid + 1) : (hi = mid);
    }
    return lo;
  }
  function show() {
    const range = $("#yearRange"), today = year >= last, n = standing(year);
    range.value = year;
    range.setAttribute("aria-valuetext", today ? "Today" : String(year));
    $("#yearNow").textContent = today ? "Today" : year;
    $("#yearCount").textContent = !on ? "Move the line to see which of today’s buildings stood when." : !ready ? "Loading the years…" : today ? `${number(n)} buildings have a year on record` : `${number(n)} building${n === 1 ? "" : "s"} standing today ${n === 1 ? "was" : "were"} here`;
    $("#yearPlay").setAttribute("aria-label", playing ? "Pause" : "Play the years");
    $("#yearPlay").classList.toggle("on", playing);
    $("#yearPlay path").setAttribute("d", playing ? "M6 4h4v16H6zM14 4h4v16h-4z" : "M7 4l13 8-13 8z");
    $("#yearAges").checked = ages;
    $("#ageKey").hidden = !ages;
    if (ready) $("#yearUnknown").textContent = `${number(total - years.length)} buildings with no year on record stay, in grey.`;
  }
  function apply(at) {
    changedAt = at;
    version++;
    ctx.state.year = past() ? year : null;
    ctx.state.ages = on && ages;
    ctx.save();
    show();
    ctx.emit("year");
  }
  // The page's own address follows what the visitor chose, or a reload brings today back.
  const address = () => readdress({year: ctx.state.year, ages: ctx.state.ages ? "1" : ""}, ctx.state);
  /** What the city map says about the years, as HTML, or "" for today's plain map. */
  const mapNote = () => !active() ? "" : `<p>${past() ? `Buildings here by ${year} that still stand` : "Buildings by age"}</p>` + (ages ? `<ul class="ageKey">${KEY}</ul>` : "");
  function setYear(y, at = performance.now()) {
    y = Math.max(FIRST, Math.min(last, Math.round(y)));
    if (y === year) return;
    year = y;
    apply(at);
  }
  function play(value) {
    playing = value;
    if (playing) {
      if (year >= last) setYear(FIRST);
      shown = year;
      held = 0;
    } else address();
    show();
  }
  async function open(value, first = OPENS_AT) {
    if (value === on) return;
    on = value;
    playing = false;
    year = on ? Math.max(FIRST, Math.min(last, first)) : last;
    apply(performance.now());
    if (!on || ready) return;
    await ctx.get("buildings").ready();
    years = ctx.get("buildings").years();
    total = ctx.data.manifest.counts.buildings;
    if (!years.length) {
      open(false);
      return ctx.get("ui").notice("The building years could not load. Try again later.");
    }
    ready = true;
    for (const t of ctx.W.tiles.values()) dress(t.group);
    apply(performance.now());
  }

  // "Go back in time" in the Menu: one panel for the years and, where there is one, the city of an old map (then.mjs).
  // The two are never on together, and closing it brings back today.
  const bar = show => ($("#years").hidden = !show);
  function enter() {
    bar(true);
    if (ctx.get("then").on()) show();
    else open(true).then(address);
    $("#yearRange").focus({preventScroll: true});
  }
  function leave(old = true) { // old: put away the city of an old map too
    bar(false);
    stop();
    if (old) ctx.get("then").set(0);
  }
  function stop() {
    if (!on) return;
    open(false);
    address();
  }
  /** The year that the page's address asks for, after Back or Forward (app.mjs). */
  function follow(search) {
    const {year: y, ages: a} = readState(search, "", ctx.data.manifest.places), want = y ? Math.max(FIRST, Math.min(last, y)) : last;
    if (want === (on ? year : last) && a === (on && ages)) return;
    if (want === last && !a) return open(false);
    ages = a;
    bar(true);
    if (!on) return open(true, want);
    playing = false;
    year = want;
    apply(performance.now());
  }
  /** What the button at the top says while another year is on and this panel is not in sight, or "". */
  function sign() {
    const y = ctx.get("then").on() || (on && past() ? year : 0);
    return (!y && !(on && ages)) || $("#years").checkVisibility() ? "" : `${y || "Coloured by age"} · Back to today`;
  }

  function wire() {
    const range = $("#yearRange");
    range.min = FIRST;
    range.max = last;
    $("#ageKey").innerHTML = KEY;
    $("#yearsClose").addEventListener("click", () => {
      leave();
      $("#menuButton").focus({preventScroll: true});
    });
    $("#years").addEventListener("keydown", e => e.code !== "Escape" && e.stopPropagation()); // the keys here do not walk
    range.addEventListener("input", () => {
      if (playing) play(false);
      if (!on) open(true, Number(range.value));
      else setYear(Number(range.value));
    });
    range.addEventListener("change", address); // once the line is let go: a browser allows only so many changes of an address
    $("#yearPlay").addEventListener("click", () => {
      if (!on) open(true, last);
      play(!playing);
    });
    $("#yearAges").addEventListener("change", e => {
      ages = e.target.checked;
      if (!on) open(true, last);
      apply(performance.now());
      address();
    });
    $("#yearLink").addEventListener("click", async () => {
      const link = location.origin + location.pathname + ctx.link();
      try {
        await navigator.clipboard.writeText(link);
        ctx.get("ui").notice("Link copied. It opens this spot in this year.");
      } catch {
        ctx.get("ui").notice("Copy this link: " + link, 12000);
      }
    });
    ages = !!ctx.state.ages;
    if (ctx.state.year || ages) bar(true), open(true, ctx.state.year || last);
  }

  function frame(dt, t) {
    if (playing && ready) {
      if (reduced.matches) { // ten years at a step, with nothing rising
        if ((held += dt) > 1.4) {
          held = 0;
          setYear(year + 10, t);
        }
      } else {
        shown += dt * (shown < 1890 ? 14 : 7);
        setYear(Math.floor(shown), t);
      }
      if (year >= last) play(false);
    }
    const rising = playing && !reduced.matches;
    span = rising ? RISE : Math.max(0.4, span - dt * 6);
    now.value.set(!past() ? 9999 : rising ? shown - 0.5 : year, span, active() ? 1 : 0, ages ? 1 : 0);
    // Shadows follow the buildings four times a second while the year moves.
    if (t - changedAt < 900 && t - shadedAt > 250) {
      shadedAt = t;
      ctx.emit("shade");
    }
  }

  return {wire, enter, leave, sign, stop, follow, isOpen: () => !$("#years").hidden, frame, mapNote, past, gone, colour, built, dress, year: () => year, last, on: () => active(), ages: () => on && ages,
    moving: () => active() && (playing || performance.now() - changedAt < 350), version: () => version};
}
