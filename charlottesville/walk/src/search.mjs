// Place, street, shop and address search for the Medford Walk.
// Places: the walk manifest (OpenStreetMap place points). Streets: the names on the street graph
// (data.streets.paths), each found at the middle of its longest piece. Addresses: MassGIS parcel site
// addresses with their label points (data/walk/addresses.json, built by
// medford_walk/feel.py), loaded the first time the box is used. Shops: the businesses that OpenStreetMap maps
// (data/walk/signs.json, the names on the shop signs), found by name or by what they are ("coffee").
//
// Interface: createSearch(ctx) -> {find(text, limit) -> Promise<[{kind, name, detail?, x, y, loc?, osm?}]>, warm(), addressOf(loc) -> Promise<name or null>}
import {fromSteps} from "./steps.mjs";

const ROOT = "";
const ABBR = {street: "st", avenue: "av", ave: "av", road: "rd", place: "pl", court: "ct", terrace: "ter", parkway: "py",
  pkwy: "py", drive: "dr", lane: "ln", square: "sq", boulevard: "blvd", highway: "hwy", circle: "cir", north: "n", south: "s",
  east: "e", west: "w", saint: "st", mount: "mt"};
export const norm = s => String(s).toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter(Boolean)
  .map(w => ABBR[w] || w).join(" ");

async function getJSON(path) {
  const res = await fetch(ROOT + path);
  if (!res.ok) throw new Error(path + " " + res.status);
  return fromSteps(await res.json());
}

// Each street name once, at the middle vertex of its longest mapped piece.
export function streetIndex(paths) {
  const best = new Map();
  for (const p of paths) {
    const name = p[0], line = p[1];
    if (!name || !line || line.length < 4) continue;
    let len = 0;
    for (let k = 2; k < line.length; k += 2) len += Math.hypot(line[k] - line[k - 2], line[k + 1] - line[k - 1]);
    const b = best.get(name);
    if (!b || len > b.len) best.set(name, {len, line});
  }
  return [...best].map(([name, {line}]) => {
    const m = Math.floor(line.length / 4) * 2;
    return {kind: "Street", name, key: norm(name), x: line[m] / 10, y: line[m + 1] / 10};
  });
}

// What a business is, in plain words, by its OpenStreetMap tag, and other words a visitor may type for it.
const TRADE = {"amenity=cafe": ["Cafe", "coffee"], "amenity=fast_food": ["Fast food", "restaurant"], "amenity=fuel": ["Gas station", "gas fuel"],
  "amenity=doctors": ["Doctor", "medical"], "amenity=clinic": ["Clinic", "medical doctor"], "amenity=veterinary": ["Vet", "animal"], "amenity=pub": ["Pub", "bar"],
  "amenity=arts_centre": ["Arts center", ""], "amenity=community_centre": ["Community center", ""], "amenity=townhall": ["Government office", "city hall"],
  "amenity=pharmacy": ["Pharmacy", "drugstore"], "amenity=cinema": ["Movie theater", "cinema"], "amenity=theatre": ["Theater", ""], "amenity=childcare": ["Child care", ""],
  "shop=supermarket": ["Supermarket", "grocery"], "shop=convenience": ["Convenience store", ""], "shop=clothes": ["Clothing store", "clothes"], "shop=hairdresser": ["Hair salon", "barber"],
  "shop=beauty": ["Beauty salon", ""], "shop=car_repair": ["Car repair", "garage mechanic"], "shop=car": ["Car dealer", ""], "shop=car_parts": ["Car parts", ""], "shop=tyres": ["Tire shop", ""],
  "shop=books": ["Bookstore", "books"], "shop=chemist": ["Drugstore", "pharmacy"], "shop=dry_cleaning": ["Dry cleaner", ""], "shop=doityourself": ["Hardware store", ""],
  "shop=hardware": ["Hardware store", ""], "shop=alcohol": ["Liquor store", ""], "shop=wine": ["Wine shop", ""], "shop=mobile_phone": ["Phone store", ""], "shop=bicycle": ["Bike shop", "bicycle"],
  "shop=yes": ["Shop", ""], "shop=e-cigarette": ["Vape shop", ""], "shop=second_hand": ["Second-hand shop", "thrift"], "shop=charity": ["Thrift shop", ""], "shop=jewelry": ["Jewelry store", ""],
  "shop=shoes": ["Shoe store", ""], "shop=furniture": ["Furniture store", ""], "shop=optician": ["Eye care", "optician glasses"], "shop=pet": ["Pet store", ""], "shop=storage_rental": ["Storage", ""],
  "leisure=fitness_centre": ["Gym", "fitness"], "leisure=sports_centre": ["Sports center", "gym"], "tourism=guest_house": ["Guest house", "hotel inn"], "craft=brewery": ["Brewery", "beer"],
  "office=company": ["Office", ""], "office=yes": ["Office", ""], "office=government": ["Government office", ""], "office=estate_agent": ["Real estate office", ""], "office=lawyer": ["Law office", "lawyer"]};
export function trade(tag) {
  const [key, value = ""] = tag.split(";")[0].split("="), word = value.replace(/_/g, " ");
  return TRADE[tag] || [(word[0] || "").toUpperCase() + word.slice(1) + (key === "office" ? " office" : ""), ""];
}
/** The businesses to find, from the rows of signs.json: [x, y, name, tag, osm], in tenths of a foot. */
export function shopIndex(signs) {
  return signs.filter(s => s[3] !== "shop=vacant").map(([x, y, name, tag, osm]) => {
    const [what, also] = trade(tag);
    return {kind: "Shop", name, key: norm(name), what, also: norm(what + " " + also), x: x / 10, y: y / 10, osm};
  });
}
/** The businesses that match, best and then nearest first. A word for the trade counts when it is typed whole or nearly. */
export function rankShops(shops, q, limit, at) {
  const words = q.split(" ");
  return shops.map(s => {
    const k = s.key, whole = k.split(" ");
    const score = k === q ? 4 : k.startsWith(q) ? 3 : words.every(w => whole.some(t => t.startsWith(w))) ? 2
      : q.length > 2 && words.every(w => s.also.split(" ").some(t => t.startsWith(w))) ? 1 : 0;
    return {s, score, d: Math.hypot(s.x - at.x, s.y - at.y)};
  }).filter(o => o.score).sort((a, b) => b.score - a.score || a.d - b.d).slice(0, limit).map(o => ({...o.s, score: o.score}));
}
/** The name of the nearest named street, or "". */
export function streetBy(paths, x, y) {
  let best = 1e9, name = "";
  for (const p of paths) {
    const l = p[1];
    if (!p[0] || !l) continue;
    for (let k = 2; k < l.length; k += 2) {
      const ax = l[k - 2] / 10, ay = l[k - 1] / 10, dx = l[k] / 10 - ax, dy = l[k + 1] / 10 - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
      const d = Math.hypot(ax + dx * t - x, ay + dy * t - y);
      if (d < best) [best, name] = [d, p[0]];
    }
  }
  return name;
}

/** "The Rotunda" is found by "rotunda" as by its full name, and so goes before Rotunda Drive. */
export const bare = key => key.replace(/^the (?=.)/, "");

export function rank(items, q, limit) {
  const words = q.split(" ");
  const out = [];
  for (const it of items) {
    const k = it.key;
    let score = 0;
    if (k === q) score = 4;
    else if (k.startsWith(q)) score = 3;
    else if (words.every(w => k.split(" ").some(t => t.startsWith(w)))) score = 2;
    else if (k.includes(q)) score = 1;
    if (score) out.push([score, it]);
  }
  return out.sort((a, b) => b[0] - a[0] || a[1].name.length - b[1].name.length).slice(0, limit).map(a => a[1]);
}

/**
 * Where each of the City's neighborhoods opens: [name, x, y] in feet, by name. `lots` is [[neighborhood, x, y], ...] and `paths` those of
 * streetGraph, in tenths. It is the named street nearest to the middle one of its lots (east to west and south to north), at a spot with no
 * other street or driveway beside it, or the walker could stand in that one.
 */
export function neighborhoodSpots(lots, paths) {
  const of = new Map(), middle = list => list.sort((a, b) => a - b)[list.length >> 1];
  for (const [name, x, y] of lots) of.set(name, [...of.get(name) || [], [x, y]]);
  const pieces = paths.flatMap(([name, l], path) => Array.from({length: l.length / 2 - 1}, (_, k) => ({name, path, a: [l[2 * k], l[2 * k + 1]], b: [l[2 * k + 2], l[2 * k + 3]]})));
  const off = ({a, b}, x, y) => {
    const u = b[0] - a[0], v = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * u + (y - a[1]) * v) / (u * u + v * v || 1)));
    return Math.hypot(a[0] + u * t - x, a[1] + v * t - y);
  };
  return [...of].map(([name, l]) => {
    const [x, y] = [0, 1].map(k => middle(l.map(r => r[k])));
    const spots = [];
    for (const p of pieces) if (p.name && off(p, x, y) < 15000) {
      const n = Math.max(1, Math.ceil(Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1]) / 200));
      for (let k = 0; k <= n; k++) spots.push({path: p.path, x: p.a[0] + (p.b[0] - p.a[0]) * k / n, y: p.a[1] + (p.b[1] - p.a[1]) * k / n});
    }
    spots.sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y));
    const at = spots.find(s => !pieces.some(p => p.path !== s.path && off(p, s.x, s.y) < 300)) || spots[0] || {x, y};
    return [name, Math.round(at.x / 10), Math.round(at.y / 10)];
  }).sort((a, b) => (a[0] < b[0] ? -1 : 1));
}

export function createSearch(ctx) {
  let streets = null, streetsFor = null, addresses = null, loading = null, shops = null, asking = null;
  const places = () => ctx.data.manifest.places.map(p => ({kind: "Place", name: p.name, key: bare(norm(p.name)),
    x: p.point[0] / 10, y: p.point[1] / 10, place: p.key}));
  // The City's own neighborhoods (neighborhoodSpots, which bundle.mjs puts in the manifest).
  const hoods = () => (ctx.data.manifest.neighborhoods || []).map(([name, x, y]) => ({kind: "Neighborhood", name, key: norm(name), x, y}));
  function loadAddresses() {
    if (!loading) loading = getJSON("data/walk/addresses.json").then(d => {
      addresses = d.addresses.map(a => ({kind: "Address", name: a[0], key: norm(a[0]), x: a[1] / 10, y: a[2] / 10, loc: a[3]}));
    }).catch(err => {
      console.warn("address list unavailable", err);
      addresses = [];
    });
    return loading;
  }
  function loadShops() {
    if (!asking) asking = getJSON("data/walk/signs.json").then(d => (shops = shopIndex(d.signs))).catch(err => {
      console.warn("shop list unavailable", err);
      asking = null;
    });
    return asking;
  }
  async function find(text, limit = 8) {
    const q = norm(text);
    if (!q) return [];
    await ctx.data.wholeReady; // the streets of the whole city
    const paths = ctx.data.streets ? ctx.data.streets.paths : [];
    if (streetsFor !== paths) {
      streets = streetIndex(paths);
      streetsFor = paths;
    }
    const numbered = /^\d+[a-z]?( |$)/.test(q); // "215 E Main", not "5th Street Station"
    await Promise.all([(numbered || q.length > 2) && loadAddresses(), q.length > 1 && loadShops()]);
    const named = numbered ? [] : [...rank(places(), bare(q), 3), ...rank(hoods(), q.replace(/ and /g, " "), 3), ...rank(streets, q, 5)];
    // A business whose name begins with what was typed goes before a street that only holds the word.
    const sold = rankShops(shops || [], q, limit, ctx.get("movement").position()).map(s => ({...s, detail: [s.what, streetBy(paths, s.x, s.y)].filter(Boolean).join(", ")}));
    const first = sold.filter(s => s.score > 2), begins = it => it.key.startsWith(it.place ? bare(q) : q);
    const head = [...named.filter(begins), ...first, ...named.filter(it => !begins(it)), ...sold.filter(s => s.score <= 2)];
    return [...head, ...rank(addresses || [], q, limit - head.length)].slice(0, limit);
  }
  // The site address of a parcel (MassGIS LOC_ID), for the inspector's heading; null if it has none.
  let byLoc = null;
  async function addressOf(loc) {
    if (!loc) return null;
    await loadAddresses();
    if (!byLoc) {
      byLoc = new Map();
      for (const a of addresses) if (!byLoc.has(a.loc)) byLoc.set(a.loc, a.name);
    }
    return byLoc.get(loc) || null;
  }
  return {find, warm: () => (loadShops(), loadAddresses()), addressOf};
}
