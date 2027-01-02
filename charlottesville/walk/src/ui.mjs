// UI: what fills the first screen (screen/screen.mjs): the search box and the places behind "Where to?", the cards, the name of
// the street under the round map, the switch to records only, the settings that other modules add, the legend and the sources,
// notices, the always-visible attribution, and a cover that holds until the first view has finished building, then fades.
// Writes only to the DOM; moves the walker through the movement module and asks the shell to change
// mode or City set through ctx.
//
// Interface: createUI(ctx) -> {wire(), mode(), credits(), legend(), pick(x, y), frame(dt, now),
//   addSwitch({id, label, title, checked, onChange}) -> input, notice(text, ms)}
import {frameStats, inRings, parcelsAt, tileKey, tileOf} from "./geo.mjs";
import {SOURCES} from "./style.mjs";
import {distanceWords, hitGround, pickRecord} from "./far.mjs";
import {facadeOf} from "./facades.mjs";
import {BY_CITY, cardLine, estimatedHeight} from "./real.mjs";
import {createCityMap} from "./citymap.mjs";
import {LAYERS} from "./maplayers.mjs";
import {createMinimap} from "./minimap.mjs";
import {createSearch, norm} from "./search.mjs";
import {somethingOpen} from "./keys.mjs";
import {createScreen, keep} from "../../../screen/screen.mjs";
import {MENU, WORDS as FIRST} from "./menu.mjs";

// The sound effect sources (sound.mjs), from the same place.
const SFX_SOURCES = "audio/sfx/SOURCES.md";
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"})[c]);

// Plain names for the map layers in the legend, and the City layers this city does not publish.
const LAYER_NAMES = {"storm-drains": "storm drains", "water-line": "streams and rivers", "crossings-line": "crossings", "parks-rec": "City parks", ponds: "ponds and river", "rail-low": "rail"};
const EMPTY_LAYERS = new Set(["asphalt-paint", "open-space", "recreation", "mystic-river", "streams", "trails"]);

export function createUI(ctx) {
  const {THREE, camera, state, data} = ctx;
  const ray = new THREE.Raycaster();
  const mv = () => ctx.get("movement");
  let minimap = null, search = null, cityMap = null;
  const screen = createScreen(ctx, {menu: MENU, words: FIRST, key: "cvilleWalk"});

  // ---------- notices ----------

  let noticeTimer = 0;
  function notice(text, ms = 3200) {
    const n = $("#notice");
    n.textContent = text;
    n.hidden = false;
    ctx.emit("say", text);
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => (n.hidden = true), ms);
  }
  // What a notice says of one spot, such as the end of a street, is over when the walker goes on or goes elsewhere.
  for (const event of ["jump", "walking", "turn"]) ctx.on(event, on => on !== false && ($("#notice").hidden = true));

  // ---------- where to ----------

  function wirePlaces() {
    const m = data.manifest;
    const go = key => {
      const p = m.places.find(q => q.key === key);
      if (!p) return;
      visit(p.point[0] / 10, p.point[1] / 10, key === m.start.place ? m.start.heading_deg || 0 : 0);
      screen.close(false);
    };
    const button = p => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "row";
      b.innerHTML = `${esc(p.name)} <small></small>`;
      b.dataset.key = p.key;
      b.addEventListener("click", () => go(p.key));
      return b;
    };
    // The city's own places first, then those in the county round it.
    const list = (name, places) => {
      const box = document.createElement("div"), h = document.createElement("h3");
      h.textContent = name;
      box.append(h, ...places.map(button));
      return box;
    };
    $("#placeList").replaceChildren(list("In the city", m.places.filter(p => !p.area)), list("Around the city", m.places.filter(p => p.area)));
  }

  /** A named place opens at street level and today, or in the year of its own map. */
  function visit(x, y, heading = 0) {
    mv().setView("street");
    ctx.get("time").leave(false);
    hideInfo();
    mv().goPlace(x, y, heading);
  }

  // Go to something the search or the city map found: {kind: "Address" | "Place" | "Shop" | "Street", name, x, y}.
  function goFound(it) {
    if (it.kind === "Place") return visit(it.x, it.y);
    mv().setView("street");
    if (it.kind === "Address") {
      mv().goAddress(it.x, it.y);
      return showAddress(it);
    }
    if (it.kind === "Shop") {
      mv().goAddress(it.x, it.y);
      return showShop(it);
    }
    mv().goStreet(it.x, it.y);
    hideInfo();
  }

  function wireSearch() {
    search = createSearch(ctx);
    const q = $("#search"), list = $("#results");
    let items = [], active = -1, ask = 0;
    function render() {
      list.replaceChildren(...items.map((it, k) => {
        const b = document.createElement("button");
        b.type = "button";
        b.setAttribute("role", "option");
        b.setAttribute("aria-selected", String(k === active));
        b.innerHTML = `<span>${esc(it.name)}</span><small>${esc(it.detail || it.kind)}</small>`;
        b.addEventListener("pointerdown", e => e.preventDefault());
        b.addEventListener("click", () => choose(it));
        return b;
      }));
      if (!items.length && q.value.trim().length > 1) {
        const p = document.createElement("p");
        p.textContent = "No Charlottesville street, place, shop or address matches.";
        list.replaceChildren(p);
      }
      $("#whereList").hidden = q.value.trim().length > 1; // the answers take the place of the list
    }
    function choose(it, byKey) {
      screen.close(false);
      goFound(it);
      if (!byKey || !matchMedia("(pointer:fine)").matches || $("#info").hidden) return;
      $("#info").focus({preventScroll: true}); // its card is what was asked for
      ctx.emit("say", ""); // the card is read because the keyboard is on it, so once is enough
    }
    // The panel opens with an empty box.
    ctx.on("panel", name => {
      if (name !== "where") return;
      q.value = "";
      ask++;
      items = [];
      render();
      search.warm();
    });
    q.addEventListener("input", async () => {
      const mine = ++ask;
      if (!ctx.data.whole && q.value.trim().length > 1) {
        const p = document.createElement("p");
        p.textContent = "Loading the streets of the city…";
        list.replaceChildren(p);
      }
      const found = await search.find(q.value);
      if (mine !== ask) return;
      items = found;
      active = items.length ? 0 : -1;
      render();
    });
    q.addEventListener("keydown", e => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        if (!items.length) return;
        active = (active + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length;
        render();
      } else if (e.key === "Enter") {
        e.preventDefault();
        if (items[active]) choose(items[active], true);
      }
    });
  }

  function wireSettings() {
    $("#city").addEventListener("change", e => ctx.setCity(e.target.checked));
    // Letter keys can be turned off, for speech input. Kept in this browser only.
    const letters = $("#letters"), kept = keep(() => localStorage, "cvilleWalk.letters");
    letters.checked = kept.get() !== "off";
    letters.addEventListener("change", () => kept.set(letters.checked ? "on" : "off"));
    $("#capture").addEventListener("change", e => mv().setCapture(e.target.checked));
    addSwitch({id: "life", label: "Street life",
      title: "People, vehicles and kerbside furniture: illustration, simulated, not observed", onChange: on => (lifeOn = on, showLife())});
    addSwitch({id: "showMap", label: "Round map", onChange: on => ($("#map").hidden = !on)});
  }

  let lifeOn = true;
  ctx.on("year", () => {
    showLife();
    if (ctx.W.selected?.row !== undefined && ctx.get("time").gone(ctx.W.selected.row)) hideInfo();
  });
  function showLife() {
    const g = ctx.world.getObjectByName("street life");
    if (g) g.visible = lifeOn && ctx.state.mode === "illustrated" && !ctx.get("time").past(); // no cars or people of today in another year
  }
  // Other modules add their own switches to Settings here (README.md, "Modules").
  function addSwitch({id, label, title, checked = true, onChange}) {
    const l = document.createElement("label");
    if (title) l.title = title;
    const i = document.createElement("input");
    i.type = "checkbox";
    if (id) i.id = id;
    i.checked = checked;
    if (onChange) i.addEventListener("change", () => onChange(i.checked));
    l.append(i, " " + label);
    $("#displaySwitches").append(l);
    return i;
  }

  // ---------- the map ----------

  function wireMap() {
    minimap = createMinimap(ctx, $("#overview"));
    cityMap = createCityMap(ctx, {find: text => search.find(text), go: goFound, goHome: (h, at) => {
      mv().setView("street");
      mv().goAddress(h.x, h.y, at);
      showAddress({name: h.address, loc: h.id, x: h.x, y: h.y});
    }});
    const open = () => {
      screen.close();
      cityMap.open();
    };
    $("#map").addEventListener("click", open);
    $("#openMap").addEventListener("click", open);
    addEventListener("keydown", e => {
      if (e.code !== "KeyM" || e.repeat || e.metaKey || e.ctrlKey || e.altKey || ctx.W.covered) return;
      if (!$("#letters").checked || somethingOpen() || e.target.closest && e.target.closest("input, select, textarea")) return;
      e.preventDefault();
      open();
    });
  }

  // The nearest named place, and the next one on a tour of the manifest's places.
  let near = null;
  // Under a phone's round map there is room for about twenty letters.
  const SHORT = [[/\s*\(.*?\)/g, ""], [/\bStreet\b/g, "St"], [/\bAvenue\b/g, "Ave"], [/\bRoad\b/g, "Rd"], [/\bSquare\b/g, "Sq"],
    [/\bParkway\b/g, "Pkwy"], [/\bBoulevard\b/g, "Blvd"], [/\bDrive\b/g, "Dr"], [/\bLane\b/g, "Ln"], [/\bPlace\b/g, "Pl"],
    [/\bNorthwest\b/g, "NW"], [/\bNortheast\b/g, "NE"], [/\bSouthwest\b/g, "SW"], [/\bSoutheast\b/g, "SE"], [/\bTerrace\b/g, "Ter"], [/\bCourt\b/g, "Ct"], [/^The /, ""]];
  const shortName = v => SHORT.reduce((t, [a, b]) => t.replace(a, b), v);
  const NEAR_PLACE = 1500;
  function nearest() {
    const s = mv().position();
    let best = null, d = Infinity;
    for (const p of data.manifest.places) {
      const e = Math.hypot(p.point[0] / 10 - s.x, p.point[1] / 10 - s.y);
      if (e < d) [best, d] = [p, e];
    }
    return [best, d];
  }
  // Under the round map: the street you are on, and the place you are in below it.
  const OFF_STREET = 60; // ft from the middle of the street: farther than this is "near" it, not on it
  function vicinity() {
    const m = data.manifest;
    const [best, d] = nearest();
    if (!best) return;
    const next = m.places[(m.places.indexOf(best) + (d < NEAR_PLACE ? 1 : 0)) % m.places.length];
    const place = d < NEAR_PLACE ? best.name : "", name = mv().street(), phone = innerWidth < 791 || !!ctx.W.ride?.air; // in the air the pads leave less room on a computer, too
    const street = name && name !== place && (mv().away() > OFF_STREET ? "Near " : "") + (phone ? shortName(name) : name);
    // Away from every place the line below the street, or the name itself where the street has none, says city or county.
    const at = mv().position(), inCity = !data.boundary?.length || inRings(at.x * 10, at.y * 10, data.boundary);
    const land = place ? "" : !inCity ? "Albemarle County" : street ? "" : "Charlottesville";
    const key = [place, street, land, next.key].join(">");
    if (key === near) return;
    near = key;
    // The list of places marks the one you are in.
    for (const b of document.querySelectorAll("#placeList button")) {
      const here = d < NEAR_PLACE && b.dataset.key === best.key;
      b.setAttribute("aria-current", here ? "location" : "false");
      b.lastElementChild.textContent = here ? "You are here" : "";
    }
    // Some drives and paths have no name: then the place stands alone.
    const below = street ? place || land : "";
    $("#vicinity").innerHTML = `<b>${esc(street || place || land)}</b>${below ? `<small>${esc(below)}</small>` : ""}`;
    $("#vicinity").title = name;
    $("#map").setAttribute("aria-label", `Open the city map. You are ${street ? (street === name ? "on " : "") + street + (below ? ", " + below : "") : "in " + (place || land)}`);
    $("#nextPlace").innerHTML = `Next place <small>${esc(next.name)}</small>`;
    $("#nextPlace").onclick = () => {
      visit(next.point[0] / 10, next.point[1] / 10);
      screen.close(false);
    };
    ctx.emit("vicinity", {street: name, place: place || land});
  }

  // Back to Illustrated: the scene is rebuilt with its walls, windows and trees, which takes a moment. Hold
  // the Geometry frame over the view until the illustrated drawing is in, then swap in one frame. (Going to
  // Geometry swaps at once: an illustrated frame is never shown once Geometry is chosen.)
  let holding = null;
  function switchMode(mode) {
    if (ctx.state.mode === mode) return;
    const canvas = ctx.renderer.domElement;
    if (holding) holding.remove();
    let hold = null;
    if (mode === "illustrated") try {
      hold = document.createElement("canvas");
      hold.id = "hold";
      hold.setAttribute("aria-hidden", "true");
      [hold.width, hold.height] = [canvas.width, canvas.height];
      ctx.get("light").render();
      hold.getContext("2d").drawImage(canvas, 0, 0);
      canvas.after(hold);
    } catch {
      hold = null;
    }
    holding = hold;
    // While the frame is held, the builders take the larger slice they take under the cover (pace.mjs).
    if (hold) ctx.W.covered = performance.now();
    ctx.setMode(mode);
    const t0 = performance.now();
    let readyAt = 0;
    const wait = () => {
      if (ctx.state.mode !== mode) return;
      const relief = ctx.get("buildings").stats().relief;
      const ready = ctx.W.street() && !ctx.W.loading && (mode !== "illustrated" || relief);
      if (ready && !readyAt) readyAt = performance.now();
      if (!(ready && ctx.W.compiledFrom >= readyAt) && performance.now() - t0 < 2500) return requestAnimationFrame(wait);
      requestAnimationFrame(() => {
        if (hold) hold.remove();
        if (hold && coverDone) ctx.W.covered = 0;
        holding = null;
      });
    };
    requestAnimationFrame(wait);
  }

  function wire() {
    wirePlaces();
    wireSearch();
    wireSettings();
    wireMap();
    screen.wire();
    // One of these shows at the top only while the view is not the usual one.
    screen.banner(() => mv().view() === "roof" && "Back to the street", () => mv().setView("street"));
    screen.banner(() => ctx.get("time").sign(), () => ctx.get("time").leave());
    screen.banner(() => ctx.get("time").sign() && ctx.get("then").on() && "About this old map", () => $("#thenAbout").click());
    screen.banner(() => state.mode === "geometry" && "Only what is on record · Show the rest", () => switchMode("illustrated"));
    const showView = v => (document.body.dataset.view = v);
    ctx.on("view", showView);
    showView(mv().view());
    ctx.on("notice", t => notice(t));
    ctx.on("panel", name => name && hideInfo());
    // Escape puts away what is on top: a panel, then a card, then the years.
    ctx.on("escape", () => {
      if (screen.close()) return;
      if (!$("#info").hidden) return hideInfo();
      if (ctx.get("time").isOpen()) $("#yearsClose").click();
    });
    $("#records").addEventListener("click", () => switchMode(state.mode === "geometry" ? "illustrated" : "geometry"));
    $("#info").addEventListener("click", e => {
      if (e.target.closest(".close")) hideInfo();
    });
    // The arrows in a card do not walk, which would close it: they scroll it, and so do Space, Home and End. Keyup goes on, so a held key is let go.
    $("#info").addEventListener("keydown", e => {
      if (!/^(Arrow|Page|Home|End|Space)/.test(e.code)) return;
      e.stopPropagation();
      const body = $("#info .cardBody"), by = {ArrowDown: 40, ArrowUp: -40, PageDown: 300, PageUp: -300, Space: e.shiftKey ? -300 : 300, Home: -1e5, End: 1e5}[e.code];
      if (by && body && e.target === $("#info")) body.scrollBy(0, by); // on a part of the card the browser does it
    });
    ctx.on("pick", ({x, y, key}) => (key ? pickAhead() : pick(x, y)));
    ctx.on("moved", () => {
      if (!$("#info").hidden && ctx.W.selected && !ctx.W.selected.keep) hideInfo();
    });
    const place = data.manifest.places.find(p => Math.hypot(p.point[0] / 10 - state.x, p.point[1] / 10 - state.y) < 400);
    coverName = place ? place.name : "";
  }
  // The cover says what it is doing, on a phone too: the place (or street) and the drawing under way.
  let coverName = "", coverTextAt = 0;
  function coverText(now) {
    if (now - coverTextAt < 150) return;
    coverTextAt = now;
    const name = coverName || (mv() && mv().street()) || "";
    const W = ctx.W, built = W.tiles ? W.tiles.size : 0, left = Math.max(0, W.loading);
    const doing = !W.ready ? "Loading the map…" : left ? `Drawing the streets and buildings · ${Math.round(100 * built / (built + left))}%`
      : "Finishing the view…";
    $("#coverPlace").textContent = (name ? "Opening " + name + " · " : "") + doing;
  }

  function mode() {
    const st = ctx.style();
    const geometry = st.name === "geometry";
    document.body.dataset.mode = st.name;
    $("#records").setAttribute("aria-checked", String(geometry));
    $("#illustration").hidden = geometry;
    geoKey(st);
    showLife();
    legend();
    hideInfo();
  }

  // Records only: a short key of the colours, under the switch.
  function geoKey(st) {
    const key = $("#geoKey");
    key.hidden = st.name !== "geometry";
    if (key.hidden) return;
    const color = layer => (st.passes.find(p => p.layer === layer) || {}).color || "#888";
    const city = state.city && data.manifest.city;
    const sw = (c, text, line) => `<span><i class="${line ? "line" : ""}" style="background:${c}"></i>${text}</span>`;
    key.innerHTML = `<b>What the colours mean</b>` +
      sw(st.building.wall, "building, recorded height") + sw(st.building.slab + ";border:2px solid " + st.building.slabEdge, "height not mapped") +
      sw("#a9aba4", "tree crown, from laser or satellite") +
      sw(color("osm:streets"), "street centreline", 1) + (city ? sw(color("city:roads"), "City street") + sw(color("city:sidewalks"), "City sidewalk") : "") +
      sw(color("osm:sidewalks"), "mapped sidewalk", 1) + sw(color("mbta:bus"), "bus route", 1) + (city ? sw(color("city:storm-drains"), "storm drain") : "");
  }

  function credits() {
    const m = data.manifest;
    const city = state.city && m.city;
    // One short line over the view keeps the two credits the walk must always show. Every source and
    // credit is listed in "Sources and licences", one tap inside "What is real?".
    const all = [`Map data ${m.osm.attribution}, ODbL`, "Buildings, parcels, addresses, assessor facts, values and sales: City of Charlottesville; buildings outside the city, and those in it that the City's outlines leave out: OpenStreetMap and Overture Maps", "Buildings, parcels and addresses in Albemarle County: Virginia Geographic Information Network (VGIN), CC0", "Terrain, measured roof levels, church steeples, corrected heights, the decks of bridges, the railway, Scott Stadium, Memorial Gymnasium and John Paul Jones Arena: USGS 3DEP lidar, 2015 and 2024", "Shapes of the Rotunda, The Haven, Woolen Mills Chapel and McIntire Amphitheatre: University of Virginia Library laser scans (CC0) and USGS lidar", "Shapes of nine Pavilions on the Lawn, the West Range, the Albemarle County Courthouse, Inge's Store, Fry's Spring Filling Station, the Carter-Gilmer House, the Farm, the old county jail and Monticello: Historic American Buildings Survey, National Park Service (no known restrictions). The people enslaved at Monticello: Thomas Jefferson Foundation. At the University: its Memorial to Enslaved Laborers", "Shapes of Old Cabell, Rouss and Cocke halls: OpenStreetMap and USGS lidar. Their columns, windows and doors are drawn, after photographs on Wikimedia Commons. Their history: University of Virginia Library",
      "Roof colours: City of Charlottesville, 2018 color air photo (CC BY 4.0), and US Department of Agriculture, National Agriculture Imagery Program, 2025. Roof shapes: USGS 3DEP lidar, 2015 and 2024. Some roof shapes and colours, and some brick walls: OpenStreetMap (ODbL)",
      "Fronts of the Paramount and Jefferson theaters, Miller's, the Whiskey Jar, Mudhouse, the Twisted Branch Tea Bazaar and the Anderson Brothers Building: heights from USGS 3DEP lidar, 2015 and 2024 (public domain); drawn after photographs on Wikimedia Commons by AgnosticPreachersKid (CC BY-SA 4.0), Alex Proimos (CC BY 2.0), Adam Jones (CC BY-SA 2.0), Artaxerxes (CC BY-SA 3.0 and 4.0) and Smash the Iron Cage (CC BY-SA 4.0); no photograph is shown",
      // --- green.mjs (trees): the detected tree crowns' source ---
      "Tree crowns: USGS 3DEP lidar of 2015 and 2025 (public domain), and where no survey was read Meta and World Resources Institute, Canopy Height Maps v2, 2026 (CC BY 4.0), source imagery © 2016 Vantor; checked against City of Charlottesville Land Cover Classification 2025 (CC BY 4.0)",
      // --- end green.mjs ---
      "Forest, field, pavement and water beyond the city: U.S. Geological Survey, Annual NLCD Collection 1, 2025 (public domain)", "Other cities to visit: Open City Travel (CC0)", "Bus routes and stops, rail lines: City of Charlottesville", "Bus times at a stop, scheduled and not live: Charlottesville Area Transit timetable and schedules page (no licence stated)", "Storm drains: City of Charlottesville (CC BY 4.0)", "Map of 1907, and the buildings of 1907 and 1920 downtown, on Vinegar Hill, at the Corner and at the University: Library of Congress, Geography and Map Division, Sanborn Maps Collection (public domain); outlines traced with sanborn-maps by Christopher Schmidt (MIT)", "Sidewalk survey, 2023: City of Charlottesville, no licence stated",
      ...[...new Set(LAYERS.map(l => `City map layers: ${l.source} (${l.licence})`))],
      city ? `${m.city.notice}. Credit: ${m.city.credit}` : `City of Charlottesville layers ${m.city ? "off" : "not in this build"}`];
    $("#credits").innerHTML = `<a href="${m.osm.copyright_url}">${m.osm.attribution}</a>` +
      (city ? `<span class="notice">${m.city.notice}</span>` : `<span>City of Charlottesville layers ${m.city ? "off" : "not in this build"}</span>`);
    $("#sources").textContent = "Sources: " + all.join(" · ");
    // The sound effects (sound.mjs): illustration, with the clips' model, licence and prompts listed.
    $("#sources").insertAdjacentHTML("beforeend", " · Sound effects: AI-generated clips (Stable Audio 3 Small SFX) and sounds " +
      `synthesized in the browser, illustration, not recordings of Charlottesville; <a href="${SFX_SOURCES}">sound sources and licence</a>`);
    $("#city").checked = !!city;
    $("#city").disabled = !m.city;
    $("#city-label").title = m.city ? m.city.notice : "This build has no City of Charlottesville layer (--no-city).";
  }

  function legend() {
    const st = ctx.style();
    const seen = new Map();
    for (const p of st.passes) {
      if (p.source === "City" && !(state.city && data.manifest.city)) continue;
      if (!seen.has(p.source)) seen.set(p.source, []);
      const name = p.layer.split(":")[1];
      if (EMPTY_LAYERS.has(name) && p.layer.startsWith("city:")) continue;
      if (seen.get(p.source).some(row => row.includes(`</i>${LAYER_NAMES[name] || name}`))) continue;
      seen.get(p.source).push(`<i style="background:${p.color}"></i>${LAYER_NAMES[name] || name}${p.illustration ? " *" : ""}`);
    }
    const rows = [`<li><b>${SOURCES.MassGIS}</b><span><i style="background:${st.building.wall || st.building.walls[0]}"></i>building: drawn to its recorded height` +
      `<i style="background:${st.building.slab};border:2px solid ${st.building.slabEdge}"></i>structure with no height mapped: ` +
      `a pale low marker with a dark outline when only records are shown. Its height is unknown.</span></li>`];
    if (state.city && data.manifest.city)
      rows.push(`<li><b>Bridges</b><span>${st.name === "geometry" ? '<i style="background:#b9a7d0"></i>' : ""}a bridge that OpenStreetMap maps, or a stretch of the City's railway line above the drawn ground, at the height the USGS lidar of 2015 and 2024 measured. ` +
        (st.name === "geometry" ? "A bridge that was not measured stays on the ground. " : "Where it was not measured, a straight line between its ends. Its thickness, sides, rails, piers, walls, banks and paint are drawn. ") +
        `<i style="background:${st.name === "geometry" ? "#0d4f6b88" : "#8d8a84"};border:2px solid #0d4f6b"></i>` +
        `A City bridge outline with no such height is drawn on the ground with a dark blue edge.</span></li>`);
    if (st.name === "illustrated")
      rows.push(`<li><b>Street section *</b><span>Near you: asphalt inside the City's outline of its streets. Where the City has none, asphalt on OpenStreetMap street centerlines, as wide as OpenStreetMap maps them, or else estimated from their lanes or kind of street.` +
        ` City sidewalk and driveway outlines are raised as paving. Stone kerbs stand where a City sidewalk faces a street, with the strip of grass between them where the two outlines leave one. Lane paint and kerbs are drawn.</span></li>`);
    for (const [k, v] of seen) rows.push(`<li><b>${SOURCES[k]}</b><span>${v.join("")}</span></li>`);
    rows.push(`<li><b>Map</b><span>The round map shows City parcels and buildings, OpenStreetMap street centrelines and the city line. ` +
      `It is drawn from records only.</span></li>`);
    $("#legend-list").innerHTML = rows.join("") +
      (st.name === "illustrated" ? `<li class="note">* drawn: ${st.illustrations.join(", ")}.</li>` : "");
  }

  let statusAt = 0;
  const DEBUG = typeof location !== "undefined" && new URLSearchParams(location.search).has("debug");
  function status(now) {
    if (now - statusAt < 500 || screen.isOpen() !== "settings") return;
    statusAt = now;
    const loading = ctx.W.loading;
    // Plain words for walkers; the counts and frame time only with ?debug in the address.
    if (!DEBUG) {
      $("#status").textContent = loading > 0 ? "Drawing the streets ahead…" : "";
      return;
    }
    const n = ctx.get("buildings").count();
    const fs = frameStats(ctx.W.frameTimes.slice(-240));
    $("#status").textContent = `${n.toLocaleString()} of ${data.manifest.counts.buildings.toLocaleString()} structures in view range` +
      (loading > 0 ? ` · loading ${loading} tiles` : "") + (fs.median ? ` · ${fs.median} ms a frame` : "");
  }

  // ---------- the cover: hold until the first view is built ----------

  let coverAt = 0, coverDone = false, settledAt = 0, vicinityAt = 0;
  function cover(now) {
    if (coverDone) return;
    const W = ctx.W;
    if (!coverAt) coverAt = W.covered = now;
    coverText(now);
    const settled = W.street();
    // Lift once the view is built and a compile of its materials begun after that has finished (app.mjs),
    // so the first drawn frame does not stall on shaders.
    if (settled && !settledAt) settledAt = now;
    if (!(settled && W.compiledFrom >= settledAt) && now - coverAt < 15000) return;
    coverDone = true;
    W.covered = 0;
    W.opening = false;
    ctx.emit("shown");
    const c = $("#cover");
    // The address list (for search and the inspector's headings) loads once the walk is showing.
    setTimeout(() => search && search.warm(), 1500);
    // Two frames on the finished view, then fade.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      c.classList.add("gone");
      setTimeout(() => (c.hidden = true), 200);
    }));
  }

  // ---------- inspector ----------

  const close = `<button type="button" class="close" aria-label="Close">×</button>`;
  // What had the keyboard when a card opened: it gets it back when a card that holds it closes.
  let opener = null;
  function hideInfo() {
    const box = $("#info"), had = box.contains(document.activeElement);
    box.hidden = true;
    ctx.W.selected = null;
    if (had) (opener?.checkVisibility?.({visibilityProperty: true}) ? opener : ctx.renderer.domElement).focus({preventScroll: true});
  }
  // byKey: opened from the keyboard, so the keyboard goes into the card. Otherwise it is only announced.
  // ways: the street photo and the report (report.mjs) at its foot. The close button stays while the card scrolls.
  function showInfo(html, byKey, ways = true) {
    const box = $("#info");
    if (!box.contains(document.activeElement)) opener = document.activeElement;
    box.innerHTML = close + `<div class="cardBody">${html}${ways ? ctx.get("report").ways() : ""}</div>`;
    box.hidden = false;
    const text = s => box.querySelector(s)?.textContent || "";
    box.setAttribute("aria-label", text("h2") || "Record");
    if (byKey) box.focus({preventScroll: true});
    else ctx.emit("card", [text("h2"), text(".sub"), text(".real")].filter(Boolean).join(". ").replace(/\.\./g, "."));
  }

  // A structure: its site address first (the MassGIS parcel it stands on), then what the assessor says,
  // the height, one action; the record's identifiers, outline source and caveats sit in a fold.
  function parcelOf(rec) {
    if (rec.front && rec.front.loc) return rec.front.loc;
    if (!rec.bbox) return null;
    const cx = (rec.bbox[0] + rec.bbox[2]) / 2, cy = (rec.bbox[1] + rec.bbox[3]) / 2;
    const tile = ctx.W.tiles.get(tileKey(...tileOf(cx, cy)));
    const parts = tile && tile.data ? parcelsAt({p: tile.data.p || []}, cx * 10, cy * 10) : [];
    return parts.length ? parts[0][0] : null;
  }
  // Assessor wording, read aloud: "16 HIGH ST" -> "16 High St", "Mixed Use Comm" -> "Mixed use commercial",
  // "IMPUTED - Small Retail ..." -> "Small retail ... (imputed by the assessor)". The raw text stays in Record details.
  const titleCase = t => String(t).toLowerCase().replace(/(^|[\s/-])([a-z])/g, (m, a, b) => a + b.toUpperCase());
  const WORDS = {comm: "commercial", res: "residential", resid: "residential", conv: "conventional", apt: "apartment",
    apts: "apartments", mfg: "manufacturing", bldg: "building", bldgs: "buildings", sf: "single-family", ind: "industrial"};
  const plain = t => {
    const s = String(t).toLowerCase().replace(/\b[a-z]+\b/g, w => WORDS[w] || w);
    return s.charAt(0).toUpperCase() + s.slice(1);
  };
  function useOf(use) {
    const m = /^\s*imputed\s*-\s*(.*)$/i.exec(use || ""), osm = /^OpenStreetMap \w+=(.*)$/.exec(use || "");
    if (osm) return osm[1] === "yes" ? "" : plain(osm[1].replace(/_/g, " ")) + " (OpenStreetMap)"; // "yes" says only that it is a building
    return m ? plain(m[1]) + ` (${BY_CITY})` : plain(use || "");
  }
  // Footprint area of a record's outline (rings in tenths of a foot): outer ring less its holes.
  function areaOf(rings) {
    let a = 0;
    for (const poly of rings || [])
      poly.forEach((r, k) => {
        let s2 = 0;
        for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) s2 += r[j] * r[i + 1] - r[i] * r[j + 1];
        a += (k ? -1 : 1) * Math.abs(s2) / 200;
      });
    return a;
  }
  // The City's planning, environment and permit records for a parcel, read when the first card opens.
  let factsDoc = null;
  function parcelFacts() {
    return factsDoc ||= fetch("data/walk/parcel-facts.json").then(r => (r.ok ? r.json() : Promise.reject(new Error("HTTP " + r.status))))
      .catch(err => (console.warn("The parcel facts could not load: " + err.message), factsDoc = null));
  }
  function factsHTML(d, p) {
    if (!p) return "";
    const row = (k, v) => v ? `<dt>${k}</dt><dd>${v}</dd>` : "";
    const list = a => a.length === 1 ? a[0] : `<ul>${a.map(s => `<li>${s}</li>`).join("")}</ul>`;
    const historic = [p.protected && "Individually protected property", p.adc && `${esc(p.adc)} architectural design control district`,
      p.conservation && `${esc(p.conservation)} historic conservation district`].filter(Boolean);
    const flood = p.flood100 ? `${p.flood100}% of the parcel is in the 1% annual chance flood area` :
      p.flood500 ? `${p.flood500}% of the parcel is in the 0.2% annual chance flood area` : "";
    const [n, latest] = p.permits || [0, []];
    return (historic.length ? `<dl class="facts">${row("Historic", list(historic))}</dl>` : "") +
      `<details class="fold"><summary>Planning and environment</summary><dl>` +
      row("Neighborhood", esc(p.hood || "")) + row("Zoning", esc(p.zone || "")) +
      row("Entrance corridor", esc(p.corridor || "")) + row("Elementary zone", esc(p.school || "")) + row("Voting precinct", esc(p.precinct || "")) +
      row("Tree cover, 2025", p.canopy === undefined ? "" : p.canopy + "% of the parcel") + row("Flood map", flood) +
      row("Rooftop solar", p.solar ? `About ${p.solar.toLocaleString("en-US")} kWh a year, ${BY_CITY}, for all roofs on the parcel` : "") +
      row("Green building", p.green ? list(p.green.map(g => `${esc(g[0])}: ${esc(g[1])}`)) : "") +
      `</dl><p class="small">City of Charlottesville records for the parcel, not only this building. Not an official zoning or flood determination.</p></details>` +
      (n ? `<details class="fold"><summary>Building permits (${n})</summary>${list(latest.map(x => `${esc(x[2])}: ${esc(x[0])}, ${esc(x[1].toLowerCase())}, ${esc(x[3])}`))}` +
        `<p class="small">${n > latest.length ? "The latest " + latest.length + " by application date. " : ""}City records to ${esc(d.permits_to)}. Cancelled permits are left out.</p></details>` : "");
  }
  // Rooms, the City's value by year and past sales, in 64 small files (build/house_facts.py): a card reads one of them.
  const homeFiles = new Map();
  function homeFacts(loc) {
    const n = Number(loc) % 64;
    if (!homeFiles.has(n)) homeFiles.set(n, fetch(`data/walk/homes/${n}.json`).then(r => (r.ok ? r.json() : Promise.reject(new Error("HTTP " + r.status))))
      .catch(err => (console.warn("The home records could not load: " + err.message), homeFiles.delete(n), null)));
    return homeFiles.get(n);
  }
  const dollars = n => "$" + Math.round(n).toLocaleString("en-US");
  const dayOf = s => new Date(s + "T12:00:00Z").toLocaleDateString("en-US", {year: "numeric", month: "short", day: "numeric", timeZone: "UTC"});
  /** The value by year as a small line. The table under it holds every number. */
  function valueLine(years) {
    const known = years.filter(y => y[1] !== null), W = 260, H = 54, top = Math.max(...known.map(y => y[1])) || 1;
    const first = known[0][0], last = known.at(-1)[0];
    if (last - first < 2) return "";
    const at = ([y, v]) => `${(4 + (W - 8) * (y - first) / (last - first)).toFixed(1)} ${(H - 4 - (H - 10) * v / top).toFixed(1)}`;
    return `<svg class="values" viewBox="0 0 ${W} ${H}" role="img" aria-label="The City's value from ${first} to ${last}"><path class="base" d="M4 ${H - 4}H${W - 4}"/>` +
      `<path d="M${known.map(at).join("L")}"/></svg><p class="small ends"><span>${first}: ${dollars(known[0][1])}</span><span>${last}: ${dollars(known.at(-1)[1])}</span></p>`;
  }
  function homeHTML(d, p) {
    if (!p) return "";
    if (p.units) return `<p class="small">The City keeps ${p.units} separate property records here, such as condominiums. Rooms, values and sales are not shown, because one unit's would pass for the whole building's.</p>`;
    const row = (k, v) => v || v === 0 ? `<dt>${k}</dt><dd>${v}</dd>` : "";
    const [beds, full, half, rooms, sqft, basement, heating, fires] = p.home || [];
    const count = (n, one, many = one + "s") => n === null || n === undefined ? "" : `${n} ${n === 1 ? one : many}`;
    const inside = row("Rooms", [count(beds, "bedroom"), count(full, "full bath"), half ? count(half, "half bath") : "", rooms ? `${rooms} rooms in all` : ""].filter(Boolean).join(", ")) +
      row("Finished area", sqft ? sqft.toLocaleString("en-US") + " ft²" : "") + row("Basement", esc(basement || "")) + row("Heating", esc(heating || "")) + row("Fireplaces", fires || "") +
      row("Homes", p.homes ? `${p.homes} on this parcel, so no rooms are shown` : "");
    const home = inside || p.lot ? `<details class="fold"><summary>${inside ? "Home and lot" : "Lot"}</summary><dl>${inside}${row("Lot", p.lot ? p.lot.toLocaleString("en-US") + " ft²" : "")}</dl>` +
      `<p class="small">City assessor's record for the parcel, not only this building. Read ${dayOf(d.read)}.</p></details>` : "";
    let value = "";
    if (p.value) {
      const years = p.value.slice(1).map((v, i) => [p.value[0] + i, v === null ? null : v * 100]), [year, now] = years.at(-1);
      value = `<details class="fold"><summary>City value, ${year}: ${dollars(now)}</summary>${valueLine(years)}` +
        `<dl>${row("Land", p.split[0] === null ? "Not recorded" : dollars(p.split[0] * 100))}${row("Buildings", p.split[1] === null ? "Not recorded" : dollars(p.split[1] * 100))}</dl>` +
        `<details><summary>Every year</summary><table class="years"><tbody>${years.slice().reverse().map(([y, v]) => `<tr><th scope="row">${y}</th><td>${v === null ? "No record" : dollars(v)}</td></tr>`).join("")}</tbody></table></details>` +
        `<p class="small">The City's value for tax, to the nearest $100. It is not a price, and not adjusted for inflation.</p></details>`;
    }
    const sales = p.sales ? `<details class="fold"><summary>Past sales (${p.sales.length})</summary><ul>${p.sales.map(([day, amount, together]) =>
      `<li>${day ? dayOf(day) : "Date not recorded"}: ${amount ? dollars(amount) : amount === 0 ? "$0 recorded" : "Amount not recorded"}${together > 1 ? `, recorded for ${together} parcels on the same day` : ""}</li>`).join("")}</ul>` +
      `<p class="small">City records to ${dayOf(d.sales_to)}. A sale at $0 or a low price may be a gift or a transfer. A price recorded for several parcels may be for all of them together.</p></details>` : "";
    return home + value + sales;
  }
  /** What of a roof is measured, tagged or drawn as a guess (data/walk/roofs.json). */
  function roofRows(rec, row) {
    const r = rec.roof, k = r?.known;
    if (!r || rec.measured) return ""; // a landmark drawn whole has its own roof, not the one worked out for its outline
    const drawing = ctx.style().name === "illustrated", guess = t => drawing ? `<span class="illus">${t}</span>` : "";
    const words = form => ({flat: "Flat", gable: "Gable", hip: "Hip"}[form]);
    const slope = v => `rising ${Math.max(1, Math.round(v * 12))} in 12`;
    let shape;
    if (r.levels) shape = "Flat parts, at the roof levels measured by laser";
    else if (k?.form && k.shapeFrom === "osm") shape = `${words(k.form)}<br><small>From OpenStreetMap.${drawing && r.drawn !== "flat" ? " Its slope is drawn." : ""}</small>`;
    else if (k?.form) shape = `${words(k.form)}${k.pitch ? ", " + slope(k.pitch) : ""}<br><small>Measured: USGS lidar, ${k.shapeFrom.slice(-4)}.` +
      (drawing && k.form !== r.drawn ? ` Drawn ${r.drawn === "flat" ? "flat" : "as a " + r.drawn}, because this outline or height cannot carry it.` :
        drawing && k.pitch - r.pitch > 0.1 ? " Drawn less steep, to stay within the recorded height." : "") + "</small>";
    else if (r.parts) shape = `${r.parts > 1 ? "Gables, one ridge for each part of the house" : "Gable"}, ${slope(k.wings.pitch)}<br><small>Measured: USGS lidar, ${k.wings.from.slice(-4)}.` +
      (drawing && k.wings.pitch - r.pitch > 0.1 ? " Drawn less steep, to stay within the recorded height." : "") + "</small>";
    else shape = guess(`Drawn: ${words(r.drawn).toLowerCase()}. Not measured.`);
    const colour = k?.colour ? `<i style="display:inline-block;width:.8em;height:.8em;margin-right:.4em;border:1px solid #0006;background:${k.colour}"></i>` +
      `<small>${{"photo 2018": "Measured on the City's air photo of 2018 (CC BY 4.0). One colour for the whole roof.",
        "photo 2025": "Measured on the air photo of summer 2025 by the US Department of Agriculture. One colour for the whole roof, its tone matched to the City's photo of 2018.", osm: "From OpenStreetMap."}[k.colourFrom]}</small>` : guess("Drawn. Not measured.");
    return row("Roof shape", shape) + row("Roof colour", colour);
  }
  // A building beyond the city line has a row after the city's own (build/county.py).
  // The last rows are in the city again: buildings that the City's outlines leave out.
  const leftOut = row => row >= (data.manifest.city_rows?.left_out?.[0] ?? Infinity);
  const beyond = row => row > (data.manifest.city_rows?.buildings ?? Infinity) && !leftOut(row);
  // The card's one line: what of this building is recorded, estimated, missing and drawn (real.mjs).
  function realLine(rec, storeys) {
    const drawing = ctx.style().name === "illustrated", tall = rec.height !== null && rec.height !== undefined;
    if (rec.measured?.height) return cardLine({recorded: ["shape", "height"], drawn: drawing ? rec.measured.byHand || ["colours", "glass"] : []});
    const height = tall ? (estimatedHeight(rec.heightSource) ? "estimated" : "recorded") : storeys && drawing ? "estimated" : "missing";
    const drawn = !drawing ? [] : height !== "missing" ? (facadeOf(rec.row) ? ["the whole front"] : ["windows", "doors"]) : rec.drawnAs ? ["a shed or garage"] : [];
    const parts = {recorded: ["outline"], estimated: [], missing: [], drawn};
    parts[height].push("height");
    return cardLine(parts);
  }
  function showBuilding(rec, byKey) {
    const old = ctx.get("then").card(rec); // a building on an old map (then.mjs)
    if (old) return showInfo(old, byKey);
    const m = data.manifest;
    // Recorded height, or (Illustrated, buildings piece) the assessor storeys it is drawn from as illustration.
    const storeys = rec.drawnFrom || rec.storeys;
    let h;
    if (rec.measured?.height)
      h = `${rec.measured.height} ft<small>${rec.measured.note ? esc(rec.measured.note) :
        `From the Lawn to the tip of the skylight, measured. The terraces beside it are about ${Math.round(rec.height)} ft. Source: 2015 USGS lidar.`}</small>`;
    else if (rec.height !== null && rec.height !== undefined)
      h = `${rec.height.toFixed(rec.levels ? 0 : 1)} ft${estimatedHeight(rec.heightSource) ? " <b>estimated</b>" : ""}<small>${rec.levels ? `This part only. The building has ${rec.levels} roof levels, measured by laser from the air. ` : ""}Source: ${esc(rec.heightSource)}.` +
        `${rec.was ? ` ${rec.wasSource === "City HeightFt" ? "The City records" : esc(rec.wasSource) + ":"} ${rec.was} ft${rec.levels ? " for the whole building" : ""}.` : ""}</small>`;
    else if (storeys && ctx.style().name === "illustrated")
      h = `<span class="illus">Estimated from ${storeys} storeys. No height is on record.</span>` +
        `<small>Storeys: City assessor or OpenStreetMap record. In Geometry it stays a low marker.</small>`;
    // [gauntlet buildings] a small outbuilding with no height and no storeys, drawn as a shed or garage
    else if (rec.drawnAs && ctx.style().name === "illustrated")
      h = `<span class="illus">Missing. Drawn as ${esc(rec.drawnAs)}.</span><small>No storeys are on record either. In Geometry it stays a low marker.</small>`;
    else h = "Missing. Drawn as a low marker.";
    const f = rec.front;
    const row = (k, v) => v ? `<dt>${k}</dt><dd>${v}</dd>` : "";
    const area = areaOf(rec.whole || rec.rings);
    // [gauntlet buildings] Illustrated fronts: what is drawn from the assessor record, and what is illustration.
    const assessor = f && !beyond(rec.row) && !leftOut(rec.row) ? `<dt>Assessor (parcel ${esc(f.loc)})</dt><dd>${esc(f.style || "no style")}` +
      `${f.stories ? ", " + f.stories + " storeys" : ""}${f.year ? ", built " + f.year : ""}` +
      `${f.use ? "; " + esc(f.use) : ""}${f.main ? "" : ". Not the largest structure on the parcel."}</dd>` : "";
    const illustrated = rec.illustration ? `<dt>Drawn</dt><dd>${esc(rec.illustration)}</dd>` : "";
    const loc = parcelOf(rec), county = beyond(rec.row);
    // [gauntlet buildings] The rank 1 parcel's assessor site address titles the card when there is one;
    // otherwise the parcel, renamed once the address list is in. [gauntlet feel r3] IDs sit in Record details.
    const title = rec.name ? esc(rec.name) : rec.address ? esc(titleCase(rec.address)) : loc ? "Structure on parcel " + esc(loc) : "Structure";
    showInfo(`<h2 id="infoTitle">${title}</h2>` +
      `<p class="sub">${f && !f.main ? "One of several structures on its parcel" : "Structure"} · ${/^OpenStreetMap/.test(rec.struct) ? "OpenStreetMap record" : /^Overture/.test(rec.struct) ? "Overture Maps record" : /^VGIN/.test(rec.struct) ? "Virginia statewide record, Albemarle County" : "City of Charlottesville records"}</p>` +
      `<p class="real">${realLine(rec, storeys)}</p>` +
      `<dl class="facts">` +
      row("Use", f && f.use ? esc(useOf(f.use)) : "") +
      row("Style", f && f.style ? esc(plain(f.style)) : "") +
      // [gauntlet buildings] a front steered by the recorded use (fronts.mjs TRADES)
      row("Front", f && f.trade && ctx.style().name === "illustrated" ?
        `<span class="illus">Drawn as a ${esc(f.trade)}, because the City records its use as ${esc(f.use)}.</span>` : "") +
      row("Address", rec.name && rec.address && norm(rec.name) !== norm(rec.address) ? esc(titleCase(rec.address)) : "") +
      row("Walls", rec.walls ? esc(plain(rec.walls)) : rec.roof?.known?.brick ? "Brick<small> (OpenStreetMap)</small>" : "") +
      row("Roof", rec.roofCover ? esc(plain(rec.roofCover)) : "") +
      roofRows(rec, row) +
      row("Row", rec.home ? `One of ${rec.home[1]} homes in this building<br><small>The walls between them are drawn on the lot lines.</small>` : "") +
      row("Steeple", rec.steeple ? `${rec.steeple.feet} ft to its tip<br><small>Measured: USGS lidar, ${rec.steeple.survey}. A simple shape fitted to the points.</small>` : "") +
      (rec.skywalks || []).map(s => row("Bridge", `Over ${esc(s.over)}<br><small>Place: OpenStreetMap. Roof: USGS lidar, 2015. Underside ${s.measured ? "measured too" : "estimated"}.</small>`)).join("") +
      row("Storeys", f && f.stories ? esc(String(f.stories)) : "") +
      row("Built", f && f.year && f.main ? esc(String(f.year)) : f && f.year ? `No year on record<small> (the parcel's main building: ${f.year})</small>` :
        ctx.get("time").on() ? "No year on record" : "") +
      row("Footprint", area > 1 ? Math.round(area).toLocaleString("en-US") + " ft²" : "") +
      `</dl><dl class="height"><dt>Height</dt><dd>${h}</dd></dl><div id="parcelFacts"></div><div id="homeFacts"></div>
      <details class="fold"><summary>Record details</summary><dl>
      ${rec.address ? `<dt>Site address (as recorded)</dt><dd>${esc(rec.address)}</dd>` : ""}
      <dt>Structure</dt><dd>${esc(rec.struct)}</dd>
      <dt>Snapshot and row</dt><dd>${esc(m.snapshot)}, row ${rec.row}</dd>
      ${loc ? `<dt>${county ? "Albemarle County parcel" : "Parcel GPIN"}</dt><dd>${esc(loc)}</dd>` : ""}
      <dt>Outline</dt><dd>${esc(rec.type)}</dd>
      ${rec.measured?.about ? `<dt>History</dt><dd>${esc(rec.measured.about)}</dd>` : ""}${rec.measured ? `<dt>Measured shape</dt><dd>${esc(rec.measured.text)}</dd>` : ""}${assessor}${illustrated}</dl>
      <p class="small">${leftOut(rec.row) ? "The City's outlines leave this building out. Its shape comes from another map, and it was checked by eye on the air photo of 2025." : county ? "The State's outline gives no use, storeys, year or height. A use or a name comes from OpenStreetMap." :
        "Use, style, walls, roof, storeys and year come from the City assessor record of the parcel the building stands on;"}
      ${county || leftOut(rec.row) ? "The" : "the"} footprint is the outline's area. Records can be out of date or wrong.</p></details>`, byKey);
    if (loc) parcelFacts().then(d => {
      const box = $("#parcelFacts");
      if (d && box && ctx.W.selected === rec) box.innerHTML = factsHTML(d, d.parcels[loc]);
    });
    if (loc && !county) homeFacts(loc).then(d => {
      const box = $("#homeFacts");
      if (d && box && ctx.W.selected === rec) box.innerHTML = homeHTML(d, d.parcels[loc]);
    });
    // The heading becomes the parcel's site address once the address list is in (it loads on first use).
    if (!rec.name && !rec.address && loc && search) search.addressOf(loc).then(name => {
      const t = $("#infoTitle");
      if (name && t && ctx.W.selected === rec) t.textContent = titleCase(name);
    });
  }

  function showGround(x, y, parcels, illustration = null) {
    const parts = parcelsAt({p: parcels || []}, x * 10, y * 10);
    const lots = parts.map(p => `<li><b>${esc(p[0])}</b>${p[1] ? " · " + esc(p[1]) : ""}${p[2] === "TAX" ? " · Albemarle County, from the State's parcel layer" : p[2] ? " · " + esc(p[2]) : ""}` +
      `</li>`);
    showInfo(`<h2>Ground</h2><dl><dt>Point</dt><dd>${x.toFixed(1)} ft east, ${y.toFixed(1)} ft north of the map origin;
      ground ${data.terrain.surface(x, y).toFixed(1)} ft NAVD88 (USGS 3DEP)</dd>
      <dt>Parcel</dt><dd>${lots.length ? `<ul>${lots.join("")}</ul>` : "No parcel here (street, water or outside the area with records)."}</dd></dl>
      <p class="small">Parcel lines are for planning, not legal or surveyed boundaries.</p>` +
      // [integration r1] A tap on an illustrated object (a lamp, a car, a person, paving) names it before the ground under it.
      (illustration ? `<p class="small illus">You tapped ${esc(illustration)}: drawn, not a record. The record below is the ground under it.</p>` : ""));
  }

  function showAddress(it) {
    const county = (data.manifest.areas || []).some(a => inRings(it.x * 10, it.y * 10, a.outline));
    ctx.W.selected = {address: it.name, loc: it.loc, keep: true};
    showInfo(`<h2>${esc(it.name)}</h2><dl>
      <dt>${county ? "Albemarle County parcel" : "Parcel GPIN"}</dt><dd>${esc(it.loc)}</dd>
      <dt>Where</dt><dd>You face ${county ? "the address point" : "a point inside the parcel"}, ${it.x.toFixed(0)} ft east and ${it.y.toFixed(0)} ft north of the map origin,
      from the nearest mapped street.</dd></dl>
      <p class="small">${county ? "Address from Virginia's statewide address points." : "Address from the City parcel table."} The point is not a surveyed door; parcel lines are for planning only.</p>`);
    // The next move closes it, as with any other record.
    setTimeout(() => ctx.W.selected && (ctx.W.selected.keep = false), 600);
  }

  function showShop(it) {
    ctx.W.selected = {address: it.name, keep: true};
    showInfo(`<h2>${esc(it.name)}</h2><dl>
      <dt>What</dt><dd>${esc(it.detail || it.what)}</dd>
      <dt>Where</dt><dd>You face the point where OpenStreetMap puts it, from the nearest mapped street.</dd></dl>
      <p class="small">Name and kind from <a href="https://www.openstreetmap.org/${esc(it.osm)}" target="_blank" rel="noopener">OpenStreetMap</a>. A business may have moved or closed since. Tap the building for its own records.</p>`);
    setTimeout(() => ctx.W.selected && (ctx.W.selected.keep = false), 600);
  }

  // The structure record a hit belongs to: a structures mesh face, or near relief (bays, doors, stoops,
  // porches, shopfronts) standing on or against a structure.
  function ownerOf(hit) {
    let o = hit.object, u = o.userData;
    while (!u.kind && o.parent && o.parent !== ctx.world) {
      o = o.parent;
      u = o.userData;
    }
    return {o, u};
  }
  function structureOf(hit) {
    const {u} = ownerOf(hit);
    if (u.kind === "structures" && u.starts) {
      let lo = 0, hi = u.starts.length - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        u.starts[mid] <= hit.faceIndex ? (lo = mid) : (hi = mid - 1);
      }
      return u.records[lo];
    }
    const label = hit.object.userData.illustration || u.illustration;
    const b = ctx.get("buildings");
    if (!u.kind && label && /window|door|stoop|porch|shopfront|bays/.test(label) && b.structureAt) return b.structureAt(hit.point.x, -hit.point.z);
    return null;
  }
  // A building of a later year than the chosen one is not drawn (time.mjs), so a tap goes through it.
  const visibleHit = h => {
    if (h.object.visible === false) return false;
    const rec = ctx.get("time").past() && h.object.userData.kind === "structures" ? structureOf(h) : null;
    return !(rec && ctx.get("time").gone(rec.row));
  };
  function castAt(cx, cy, r, objects) {
    ray.setFromCamera(new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1), camera);
    return ray.intersectObjects(objects, true).filter(visibleHit);
  }
  // [feel r2] A click means the building you are looking at: a structure just behind a tree crown, a lamp
  // or a car, or a few pixels to the side of a click on the pavement, wins over the tree, prop or ground.
  function structureNear(cx, cy, r, hits) {
    const first = hits[0];
    // --- green.mjs (trees): a click that lands on a tree's leaves or trunk is the tree (leaf gaps already
    // let the ray through to what is behind) ---
    if (first.object.userData.kind === "trees" && first.object.userData.treeRanges) return null;
    // --- end green.mjs ---
    for (const h of hits) {
      if (h.distance > first.distance + 80) break;
      const rec = structureOf(h);
      if (rec) return rec;
    }
    const meshes = [];
    ctx.world.traverse(o => o.isMesh && o.visible !== false && o.userData.kind === "structures" && meshes.push(o));
    if (!meshes.length) return null;
    const reach = ctx.phone() ? 26 : 16;
    for (const k of [0.5, 1])
      for (let a = 0; a < 8; a++) {
        const h = castAt(cx + Math.cos(a * Math.PI / 4) * reach * k, cy + Math.sin(a * Math.PI / 4) * reach * k, r, meshes)[0];
        if (h && h.distance < first.distance + 80) return structureOf(h);
      }
    return null;
  }

  // Enter on the view: the building nearest the middle of it, for a visitor who cannot point at one.
  function pickAhead() {
    const r = ctx.renderer.domElement.getBoundingClientRect();
    ctx.world.updateMatrixWorld();
    for (const u of [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8, 0.1, 0.9])
      for (const v of [0.48, 0.38]) {
        const hit = castAt(r.left + r.width * u, r.top + r.height * v, r, ctx.world.children)[0], rec = hit && structureOf(hit);
        if (rec) return showBuilding((ctx.W.selected = rec), true);
      }
    // From the air the first ones in view may all be far away.
    for (const v of [0.48, 0.38, 0.58, 0.3])
      for (const u of [0.5, 0.4, 0.6, 0.3, 0.7]) {
        const hit = castAt(r.left + r.width * u, r.top + r.height * v, r, ctx.world.children)[0];
        if (pickFar(r, hit, true)) return;
      }
    hideInfo();
    ctx.emit("say", "No building in view. Turn with the left and right arrows, then press Enter again.");
  }

  // Far away there are only boxes for the buildings, and the ground without its records. Both are read when somebody asks for one.
  let asks = 0, chosen = null; // {rec, box} of the far building whose card is open
  /** What a click far away means: true when it opens a card. `first`: what it hits close by. `keys`: for Enter, which wants a building and reads its card. */
  function pickFar(r, first, keys = false) {
    const {origin: o, direction: d} = ray.ray, line = {x: o.x, y: -o.z, z: o.y, dx: d.x, dy: -d.z, dz: d.y}, near = first ? first.distance : Infinity;
    const dots = 2 * Math.tan(camera.fov * Math.PI / 360) / r.height, got = ctx.get("distance").find(line, dots * (matchMedia("(pointer:coarse)").matches ? 14 : 6));
    const land = hitGround(line, data.terrain.surface), b = data.terrain.bounds;
    if (got && got.d < near && got.d < land + 60) return farBuilding(got.box, line, got.d, keys), true;
    const x = line.x + line.dx * land, y = line.y + line.dy * land;
    if (keys || first || land === Infinity || ctx.style().name !== "illustrated" || x < b.west || x > b.east || y < b.south || y > b.north) return false;
    farGround(x, y, land);
    return true;
  }
  const farLine = ft => `<p class="far"><span>${distanceWords(ft)}</span><button type="button" id="goThere">Go there</button></p>`;
  /** The line with the distance stands under the heading of the card. */
  function addFar(ft, x, y) {
    const head = $("#info h2");
    head.insertAdjacentHTML("afterend", farLine(ft));
    $("#goThere").addEventListener("click", () => {
      hideInfo();
      mv().goStreet(x, y);
      ctx.renderer.domElement.focus({preventScroll: true});
    });
  }
  function farBuilding(box, line, ft, keys) {
    const mine = ++asks, wait = ctx.W.selected = {wait: true}, key = box.tile, x = line.x + line.dx * (ft + 2), y = line.y + line.dy * (ft + 2);
    chosen = {rec: wait, box};
    showInfo(`<h2>Building</h2><p>Reading its record…</p>`, false, false);
    addFar(ft, box.x, box.y);
    Promise.all([data.walkTile(key), ctx.get("buildings").ready()]).then(([t]) => {
      if (mine !== asks || ctx.W.selected !== wait) return;
      const rec = pickRecord(ctx.get("buildings").records({key, data: t}).filter(r => r.row === box.row), x, y);
      if (!rec) throw new Error("no record of row " + box.row);
      ctx.W.selected = rec;
      chosen = {rec, box};
      showBuilding(rec, keys);
      addFar(ft, box.x, box.y);
    }).catch(err => {
      console.warn("A far building's record could not be read: " + err.message);
      if (mine !== asks || ctx.W.selected !== wait) return;
      showInfo(`<h2>Building</h2><p>Its record could not load. Please try again.</p>`, false, false);
      addFar(ft, box.x, box.y);
    });
  }
  /** The name of far ground, from records only: a park, a place of the walk, the City's neighborhood, or else the city or the county. */
  function farGround(x, y, ft) {
    const mine = ++asks, wait = ctx.W.selected = {ground: [x, y]};
    const inside = f => f.tags?.name && (typeof f.g?.[0]?.[0] === "number" ? inRings(x * 10, y * 10, f.g) : (f.g || []).some(g => inRings(x * 10, y * 10, g)));
    const park = [...(data.layers["osm:parks"] || [])].find(f => f.kind !== "line" && inside(f))?.tags.name;
    const place = data.manifest.places.map(p => [Math.hypot(p.point[0] / 10 - x, p.point[1] / 10 - y), p.name]).sort((a, b) => a[0] - b[0])[0];
    const inCity = !data.boundary?.length || inRings(x * 10, y * 10, data.boundary), land = inCity ? "Charlottesville" : "Albemarle County";
    const show = (parcels, hood) => {
      showGround(x, y, parcels);
      const name = park || (place[0] < 800 ? place[1] : hood || (place[0] < NEAR_PLACE ? "Near " + place[1] : land));
      $("#info h2").textContent = name;
      $("#info").setAttribute("aria-label", name);
      if (name !== land) $("#info h2").insertAdjacentHTML("afterend", `<p class="sub">${hood && hood !== name ? esc(hood) + ", " : ""}${land}</p>`);
      addFar(ft, x, y);
    };
    show([], "");
    data.walkTile(tileKey(...tileOf(x, y))).then(async t => {
      const loc = parcelsAt({p: t?.p || []}, x * 10, y * 10)[0]?.[0], facts = inCity && loc ? await parcelFacts() : null;
      if (mine === asks && ctx.W.selected === wait) show(t?.p || [], facts?.parcels[loc]?.hood || "");
    }).catch(() => {}); // the name stays as it is
  }

  function pick(cx, cy) {
    const el = ctx.renderer.domElement, r = el.getBoundingClientRect();
    screen.close(false);
    const surveyed = ctx.get("survey").pick(cx, cy);
    if (surveyed) {
      ctx.W.selected = surveyed.selected;
      return showInfo(surveyed.html);
    }
    // Moving vehicles are posed every frame; bring their matrices up to date before the ray is cast.
    ctx.world.updateMatrixWorld();
    const hits = castAt(cx, cy, r, ctx.world.children), hit = hits[0];
    if (pickFar(r, hit)) return;
    if (!hit) return hideInfo();
    for (let o = hit.object; o && o !== ctx.world; o = o.parent)
      if (o.userData.kind === "travel") return ctx.get("travel").open();
      else if (o.userData.transit) {
        ctx.W.selected = {transit: true};
        return showInfo(`<h2>CAT bus${o.userData.route ? ", route " + esc(o.userData.route) : ""}</h2><p>Drawn. The route is the City's map of a Charlottesville Area Transit route. ` +
          `The bus, its place and its timing are drawn, not live.</p>`);
      }
    const stop = ctx.get("busstops").pick(cx, cy, hit);
    if (stop) {
      ctx.W.selected = stop.selected;
      return showInfo(stop.html);
    }
    const drain = ctx.get("drains").pick(cx, cy, hit);
    if (drain) {
      ctx.W.selected = drain.selected;
      return showInfo(drain.html);
    }
    const near = structureNear(cx, cy, r, hits);
    if (near) {
      ctx.W.selected = near;
      return showBuilding(near);
    }
    const {o, u} = ownerOf(hit);
    // [integration r1] Modules that own a kind of object describe it: inspect(hit) -> {selected, html}.
    for (const name of ["green", "life", "distance", "buildings"]) {
      const m = ctx.get(name), card = m && m.inspect && m.inspect(hit, o);
      if (card) {
        ctx.W.selected = card.selected;
        return showInfo(card.html);
      }
    }
    const label = hit.object.userData.illustration || u.illustration;
    if (u.kind === "ground") {
      ctx.W.selected = {ground: [hit.point.x, -hit.point.z]};
      showGround(hit.point.x, -hit.point.z, u.parcels);
    } else if (u.record && u.describe) {
      // Any module may describe its own objects: userData.describe() returns the card's HTML.
      ctx.W.selected = u.record;
      showInfo(u.describe());
    } else {
      // Anything else stands on a parcel or a street: read the ground under it.
      const x = hit.point.x, y = -hit.point.z;
      const tile = ctx.W.tiles.get(tileKey(...tileOf(x, y)));
      ctx.W.selected = {ground: [x, y]};
      showGround(x, y, tile && tile.data ? tile.data.p : [], label);
    }
  }

  return {
    wire,
    mode,
    credits,
    legend,
    pick,
    // Open one building's card (tools/check.mjs).
    card: rec => showBuilding(ctx.W.selected = rec),
    addSwitch,
    hideInfo,
    show(html, selected) {
      screen.close(false);
      ctx.W.selected = {...selected, keep: true};
      showInfo(html, document.activeElement?.matches(":focus-visible"), false);
      setTimeout(() => ctx.W.selected && (ctx.W.selected.keep = false), 600);
    },
    /** The city map with its Find homes panel (the Menu). */
    findHomes() {
      cityMap.open();
      if ($("#findHomes").hidden) $("#findOpen").click();
      $("#findHomes [data-tab]").focus({preventScroll: true}); // in the panel, and not on the map behind it
    },
    cityMap: () => cityMap,
    roundMap: () => minimap,
    notice,
    frame(dt, now) {
      cover(now);
      screen.frame(dt, now);
      if (minimap) minimap.draw();
      ctx.get("distance")?.mark(chosen && ctx.W.selected === chosen.rec ? chosen.box : null);
      if (now - vicinityAt > 400) {
        vicinityAt = now;
        vicinity();
      }
      status(now);
    },
  };
}
