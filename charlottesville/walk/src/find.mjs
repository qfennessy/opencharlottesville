// Find homes: a panel on the city map (citymap.mjs). Filters the assessor's homes, colours the matches, shows how far a
// chosen one is from a bus stop, a park and a school (near.mjs), and keeps a shortlist in this browser. Nothing is sent
// anywhere: a shared link carries the list after the # of its address, which a browser does not send.
//
// Fair housing: the filters are the home's own records. Nothing here filters, scores, sorts or colours by who lives
// somewhere, by neighbourhood, by crime or by how good a school or an area is. Results are in street order.
//
// data/walk/find.json (bundle.mjs) loads when the panel first opens. A parcel with several homes or property records
// is not in it: its figures would pass for one home's.
//
// Interface: createFindHomes(ctx, {redraw(), clear(1 | -1), look(x, y), outline(rows), front(home) -> {x, y}, go(home, front)})
//   -> {open(), close(), isOpen(), paint(o, {px, k}), tap(toScreen, px, py) -> bool, shared(ids)}
import {createNear, walkLines} from "./near.mjs";
import {fromSteps} from "./steps.mjs";

const INDEX = "data/walk/find.json", KEPT = "cvilleWalk.homes", MOST = 30, PAGE = 50;
const MARK = "#a8326f"; // the matches on the map
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"})[c]);
const num = v => v.toLocaleString("en-US");
const money = v => (v ? "$" + num(v) : null);
const dayOf = s => new Date(s + "T12:00:00Z").toLocaleDateString("en-US", {year: "numeric", month: "short", day: "numeric", timeZone: "UTC"});
const far = ft => `${ft < 528 ? "under 0.1" : (ft / 5280).toFixed(1)} mi (${num(Math.round(ft / 10) * 10)} ft)`;
const json = path => fetch(path).then(r => (r.ok ? r.json().then(fromSteps) : Promise.reject(new Error(path + " " + r.status))));
const street = a => a.replace(/^\S*\d\S*\s+/, "");
const titleCase = t => t.toLowerCase().replace(/(^|[\s/-])([a-z])/g, (m, a, b) => a + b.toUpperCase()); // the City writes "1ST St"
const byStreet = (a, b) => street(a.address).localeCompare(street(b.address), "en", {numeric: true}) || a.address.localeCompare(b.address, "en", {numeric: true});

/** The ids of a link's list: #homes=12,345. */
export const linked = hash => (/^#homes=[\d,]+$/.test(hash) ? [...new Set(hash.slice(7).split(",").filter(Boolean))].slice(0, MOST) : null);

// The filters: what a home must record, and how each field reads it.
const FIELDS = {beds: h => h.beds, sqft: h => h.sqft, year: h => h.year, value: h => h.value, sold: h => h.sold && Number(h.sold.slice(0, 4))};
export function matches(home, want) {
  return Object.entries(FIELDS).every(([key, of]) => {
    const [low, high] = want[key] || [];
    if (low === undefined && high === undefined) return true;
    const v = of(home);
    return !!v && !(v < low) && !(v > high);
  });
}

export function createFindHomes(ctx, api) {
  const panel = $("#findHomes"), button = $("#findOpen"), form = $("#findForm");
  let doc = null, loading = null, byId = new Map(), found = [], shown = PAGE, view = "search", chosen = null, shared = null, outlines = null;
  let near = null, extra = null;
  const nearby = new Map(), files = new Map();

  const read = () => {
    try {
      const v = JSON.parse(localStorage.getItem(KEPT));
      return Array.isArray(v) ? v.filter(id => typeof id === "string").slice(0, MOST) : [];
    } catch {
      return [];
    }
  };
  let kept = read(), keeps = true;
  function keep(list) {
    kept = list.slice(0, MOST);
    try {
      localStorage.setItem(KEPT, JSON.stringify(kept));
      keeps = true;
    } catch {
      keeps = false;
    }
    $("#findCount2").textContent = kept.length ? ` (${kept.length})` : "";
  }
  keep(kept);
  addEventListener("storage", e => e.key === KEPT && ((kept = read()), keep(kept), doc && render()));

  function load() {
    return loading ||= json(INDEX).then(d => {
      doc = d;
      byId = new Map(d.rows.map(([id, address, x, y, beds, sqft, year, value, sold, rows]) =>
        [id, {id, address: titleCase(address), x: x / 10, y: y / 10, beds, sqft, year, value: value && value * 100, sold, rows}]));
      filter();
      render();
    }).catch(err => {
      loading = null;
      console.warn("Find homes could not load", err);
      $("#findSaid").textContent = "The list of homes could not load. Close this and try again.";
    });
  }

  // ---------- the filters ----------

  function wanted() {
    const want = {};
    for (const el of form.querySelectorAll("[data-key]")) {
      if (el.value === "" || !Number.isFinite(Number(el.value))) continue;
      (want[el.dataset.key] ||= [])[el.dataset.end === "high" ? 1 : 0] = Number(el.value);
    }
    return want;
  }
  function filter() {
    if (!doc) return;
    const want = wanted();
    found = [...byId.values()].filter(h => matches(h, want)).sort(byStreet);
    shown = PAGE;
    outlines = null;
    if (view === "search") render();
    api.redraw();
  }
  let wait = 0;
  form.addEventListener("input", () => {
    clearTimeout(wait);
    wait = setTimeout(filter, 250);
  });
  form.addEventListener("submit", e => e.preventDefault());
  form.addEventListener("reset", () => setTimeout(filter));

  // ---------- what is nearby ----------

  async function distances() {
    if (near) return near;
    if (!ctx.data.layers["osm:streets"]) throw new Error("the streets are still loading");
    const [bus, parks, schools] = await Promise.all([json("data/layers/bus-routes.json"), json("data/city/parks-rec.json"), json("data/walk/schools.json")]);
    const flat = g => (!g.length ? [] : typeof g[0] === "number" ? [g] : g.flatMap(flat));
    return (near ||= createNear(walkLines(ctx.data.layers), {
      stops: bus.stops.map(s => ({name: s.name, x: s.point[0], y: s.point[1]})),
      parks: parks.features.map(f => ({name: f.p.NAME, rings: flat(f.g)})),
      schools: schools.schools.map(s => ({name: s.name, rings: [s.g]})),
    }));
  }
  async function distancesOf(h) {
    if (!nearby.has(h.id)) {
      const n = await distances(), at = api.front(h);
      nearby.set(h.id, n.from(at.x, at.y));
    }
    return nearby.get(h.id);
  }
  /** The rooms, lot and sales of the home's parcel, and its school zone: the same files as a building's card. */
  async function records(h) {
    const n = Number(h.id) % 64;
    if (!files.has(n)) files.set(n, json(`data/walk/homes/${n}.json`).catch(err => (files.delete(n), Promise.reject(err))));
    extra ||= json("data/walk/parcel-facts.json").catch(err => ((extra = null), Promise.reject(err)));
    const [f, facts] = await Promise.all([files.get(n), extra]);
    return {p: f.parcels[h.id] || {}, zone: facts.parcels[h.id]?.school || ""};
  }

  // ---------- what the panel says ----------

  /** Each fact of a home as [name, text]. `more` is records(), `d` the distances: null while they load. */
  function facts(h, more, d) {
    const p = more?.p || {}, [, full, half] = p.home || [], sale = p.sales?.[0];
    const to = (key, none) => (d === null ? "Measuring…" : d === false ? "Could not be measured" : d[key] ? `${esc(d[key].name)}<br><small>${far(d[key].ft)}</small>` : none);
    return [
      ["Bedrooms", h.beds ?? "Not recorded"],
      ["Baths", full === undefined || full === null ? "Not recorded" : `${full} full${half ? `, ${half} half` : ""}`],
      ["Finished area", h.sqft ? num(h.sqft) + " ft²" : "Not recorded"],
      ["Lot", p.lot ? num(p.lot) + " ft²" : "Not recorded"],
      ["Year built<br><small>main building</small>", h.year || "Not recorded"],
      [`City's value for tax, ${doc.value_year}`, money(h.value) || "Not recorded"],
      ["Last recorded sale", h.sold ? dayOf(h.sold) + (sale && sale[1] !== null ? `<br><small>${money(sale[1]) || "$0 recorded"}${sale[2] > 1 ? `, recorded for ${sale[2]} parcels` : ""}</small>` : "") : "No dated sale"],
      ["Distance to a CAT bus stop", to("stop", "No mapped way found")],
      ["Distance to a City park", to("park", "No mapped way found")],
      ["Distance to a school<br><small>public or private</small>", to("school", "No mapped way found")],
      ["Elementary school zone", more ? esc(more.zone) || "Not recorded" : "Loading…"],
    ];
  }
  const nearNote = "Distances are along the streets and paths OpenStreetMap maps, from the street in front, to the nearest one found. A way that is not mapped is not counted. A park or school is reached at the edge of its mapped outline.";

  function card(h) {
    const on = kept.includes(h.id);
    return `<button type="button" data-do="back">‹ Back</button><h4>${esc(h.address)}</h4>` +
      `<div class="findActs"><button type="button" class="pine" data-do="go" data-id="${h.id}">Go to the street in front</button>` +
      `<button type="button" data-do="keep" data-id="${h.id}" aria-pressed="${on}">${on ? "✓ On my shortlist" : "Add to shortlist"}</button></div>` +
      `<dl id="findFacts"></dl><p class="small">${nearNote} City assessor records are for the parcel, not only one building.</p>`;
  }
  function fill(h) {
    let more = null, d = null;
    const show = () => {
      const box = $("#findFacts");
      if (box && view === "home" && chosen === h) box.innerHTML = facts(h, more, d).map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("");
    };
    show();
    records(h).then(m => ((more = m), show()), () => {});
    // A frame first, so the card is on screen before the measuring.
    setTimeout(() => distancesOf(h).then(v => ((d = v), show()), () => ((d = false), show())), 30);
  }

  function compare(ids) {
    const homes = ids.map(id => byId.get(id)).filter(Boolean);
    if (!homes.length) return "";
    return `<div class="findTable" tabindex="0" role="region" aria-label="Homes side by side"><table id="findCompare"></table></div><p class="small">${nearNote}</p>`;
  }
  function fillCompare(ids) {
    const homes = ids.map(id => byId.get(id)).filter(Boolean), more = [], d = homes.map(() => null), at = view;
    if (!homes.length) return;
    const show = () => {
      const table = $("#findCompare");
      if (!table || view !== at) return;
      const columns = homes.map((h, i) => facts(h, more[i], d[i]));
      table.innerHTML = `<thead><tr><td></td>${homes.map(h => `<th scope="col"><button type="button" data-do="home" data-id="${h.id}">${esc(h.address)}</button>` +
        `${at === "list" ? `<button type="button" data-do="drop" data-id="${h.id}" aria-label="Remove ${esc(h.address)}">Remove</button>` : ""}</th>`).join("")}</tr></thead><tbody>` +
        columns[0].map(([name], r) => `<tr><th scope="row">${name}</th>${columns.map(c => `<td>${c[r][1]}</td>`).join("")}</tr>`).join("") + "</tbody>";
    };
    show();
    homes.forEach(async (h, i) => {
      records(h).then(m => ((more[i] = m), show()), () => {});
      await new Promise(r => setTimeout(r, 30 * (i + 1)));
      distancesOf(h).then(v => ((d[i] = v), show()), () => ((d[i] = false), show()));
    });
  }

  function render() {
    const body = $("#findBody");
    form.hidden = view !== "search";
    panel.classList.toggle("wide", view === "list" || view === "shared");
    for (const b of panel.querySelectorAll("[data-tab]")) b.setAttribute("aria-pressed", String(b.dataset.tab === view));
    if (!doc) return;
    $("#findSaid").textContent = `${num(found.length)} ${found.length === 1 ? "home matches" : "homes match"}`;
    if (view === "home") {
      body.innerHTML = card(chosen);
      fill(chosen);
    } else if (view === "list") {
      body.innerHTML = kept.length ? `<div class="findActs"><button type="button" class="pine" data-do="link">Copy a link to this list</button></div><p id="findLink" role="status"></p>` +
        `<p class="small">${keeps ? "The list is kept in this browser only. Nothing is sent to us." : "This browser would not save the list, so it lasts until you leave the page."}</p>` + compare(kept)
        : `<p>No homes yet. Open a match and choose Add to shortlist. The list is kept in this browser only.</p>`;
      fillCompare(kept);
    } else if (view === "shared") {
      const known = shared.filter(id => byId.has(id)), gone = shared.length - known.length;
      body.innerHTML = `<p><b>${known.length} ${known.length === 1 ? "home" : "homes"} from a link.</b>${gone ? ` ${gone} more in the link ${gone === 1 ? "is" : "are"} not in these records.` : ""}</p>` +
        (known.length ? `<div class="findActs"><button type="button" class="pine" data-do="save">Add to my shortlist</button></div>` : "") + compare(known);
      fillCompare(known);
    } else {
      body.innerHTML = `<ul class="findList">${found.slice(0, shown).map(h => `<li><button type="button" data-do="home" data-id="${h.id}"><b>${esc(h.address)}</b><small>` +
        [h.beds ? `${h.beds} bed` : "", h.sqft ? `${num(h.sqft)} ft²` : "", h.year ? `built ${h.year}` : ""].filter(Boolean).join(" · ") + "</small></button></li>").join("")}</ul>` +
        (found.length > shown ? `<button type="button" data-do="more">Show ${Math.min(PAGE, found.length - shown)} more</button>` : "") +
        `<p class="small">In street order. Inside the city line only. ${num(doc.left_out)} parcels with several homes or property records, such as condominiums, are not searched. ` +
        `A home with nothing recorded for a filter you set is left out. City of Charlottesville assessor records (CC BY 4.0), read ${dayOf(doc.read)}. They can be out of date or wrong.</p>`;
    }
  }

  function show(to) {
    view = to;
    render();
    panel.classList.remove("small-panel");
    $("#findShow").textContent = "Show map";
    $(".findScroll").scrollTop = 0;
    api.redraw();
  }
  function choose(h) {
    chosen = h;
    api.look(h.x, h.y);
    show("home");
  }

  panel.addEventListener("click", async e => {
    const b = e.target.closest("button");
    if (!b) return;
    const {tab, do: what, id} = b.dataset;
    if (tab) return show(tab);
    if (what === "home") choose(byId.get(id));
    else if (what === "back") show("search");
    else if (what === "more") {
      shown += PAGE;
      render();
    } else if (what === "go") api.go(byId.get(id), api.front(byId.get(id)));
    else if (what === "keep") {
      const had = kept.includes(id);
      if (!had && kept.length >= MOST) return void (b.textContent = `The shortlist holds ${MOST} homes`);
      keep(had ? kept.filter(k => k !== id) : [...kept, id]);
      b.setAttribute("aria-pressed", String(!had));
      b.textContent = had ? "Add to shortlist" : "✓ On my shortlist";
      api.redraw();
    } else if (what === "drop") {
      keep(kept.filter(k => k !== id));
      show("list");
    } else if (what === "save") {
      keep([...new Set([...kept, ...shared.filter(k => byId.has(k))])]);
      show("list");
    } else if (what === "link") {
      const url = `${location.origin}${location.pathname}#homes=${kept.join(",")}`, said = $("#findLink");
      try {
        await navigator.clipboard.writeText(url);
        said.textContent = "Link copied. Anyone with it sees these homes.";
      } catch {
        said.innerHTML = `Copy this link:<input readonly value="${esc(url)}">`;
        said.querySelector("input").select();
      }
    }
  });
  $("#findShow").addEventListener("click", () => {
    const small = panel.classList.toggle("small-panel");
    $("#findShow").textContent = small ? "Show panel" : "Show map";
  });

  function open() {
    if (panel.hidden) {
      panel.hidden = false;
      api.clear(1);
    }
    button.setAttribute("aria-pressed", "true");
    $("#cityMap").classList.add("finding");
    api.redraw();
    render();
    return load();
  }
  function close() {
    panel.hidden = true;
    api.clear(-1);
    button.setAttribute("aria-pressed", "false");
    $("#cityMap").classList.remove("finding");
    api.redraw();
  }
  $("#findClose").addEventListener("click", () => (close(), button.focus()));
  button.addEventListener("click", () => (panel.hidden ? open() : close()));

  // ---------- the map ----------

  /** The homes to colour: the matches, or the homes of the list on show. */
  const onMap = () => (view === "list" ? kept : view === "shared" ? shared : null)?.map(id => byId.get(id)).filter(Boolean) || found;

  function paint(o, {px, k}) {
    if (panel.hidden || !doc) return;
    const homes = onMap(), close = k >= 0.12;
    if (close) {
      // The outlines of the buildings on each parcel.
      // Kept until other homes are on show: a shortlist is a new array each time, so its ids are compared.
      const of = homes === found ? found : homes.map(h => h.id).join();
      if (!outlines || outlines.of !== of) outlines = api.outline(homes.flatMap(h => h.rows));
      if (outlines) {
        outlines.of = of;
        o.fillStyle = MARK;
        o.fill(outlines.path, "evenodd");
      }
    }
    const dot = (h, r, fill) => {
      o.beginPath();
      o.arc(h.x, h.y, r * px, 0, 2 * Math.PI);
      o.fillStyle = fill;
      o.fill();
    };
    // Far out every match is a dot. Close up, only a home with no outlined building is.
    for (const h of homes) if (!close || !outlines || !h.rows.length) dot(h, Math.min(4, Math.max(1.4, k * 40)), MARK);
    if (view === "home" && chosen) {
      dot(chosen, 9, "#fff");
      dot(chosen, 6, "#263752");
    }
  }

  function tap(toScreen, x, y) {
    if (panel.hidden || !doc) return false;
    let best = null, bd = 14; // px: small, so a street between houses can still be tapped
    for (const h of onMap()) {
      const [a, b] = toScreen(h.x, h.y), d = Math.hypot(a - x, b - y);
      if (d < bd) [best, bd] = [h, d];
    }
    if (best) choose(best);
    return !!best;
  }

  return {
    open, close, paint, tap,
    isOpen: () => !panel.hidden,
    async shared(ids) {
      shared = ids;
      view = "shared";
      await open();
      if (!doc) return;
      show("shared");
      const first = ids.map(id => byId.get(id)).find(Boolean);
      if (first) api.look(first.x, first.y);
    },
  };
}
