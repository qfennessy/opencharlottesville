// Place, street and address search for the Medford Walk.
// Places: the walk manifest (OpenStreetMap place points). Streets: the names on the street graph
// (data.streets.paths), each found at the middle of its longest piece. Addresses: MassGIS parcel site
// addresses with their label points (data/walk/addresses.json, built by
// medford_walk/feel.py), loaded the first time the box is used.
//
// Interface: createSearch(ctx) -> {find(text, limit) -> Promise<[{kind, name, detail, x, y, loc?}]>, warm(), addressOf(loc) -> Promise<name or null>}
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

export function createSearch(ctx) {
  let streets = null, streetsFor = null, addresses = null, loading = null;
  const places = () => ctx.data.manifest.places.map(p => ({kind: "Place", name: p.name, key: norm(p.name),
    x: p.point[0] / 10, y: p.point[1] / 10, place: p.key}));
  function loadAddresses() {
    if (!loading) loading = getJSON("data/walk/addresses.json").then(d => {
      addresses = d.addresses.map(a => ({kind: "Address", name: a[0], key: norm(a[0]), x: a[1] / 10, y: a[2] / 10, loc: a[3]}));
    }).catch(err => {
      console.warn("address list unavailable", err);
      addresses = [];
    });
    return loading;
  }
  async function find(text, limit = 8) {
    const q = norm(text);
    if (!q) return [];
    const paths = ctx.data.streets ? ctx.data.streets.paths : [];
    if (streetsFor !== paths) {
      streets = streetIndex(paths);
      streetsFor = paths;
    }
    const numbered = /^\d/.test(q);
    if (numbered || q.length > 2) await loadAddresses();
    const head = numbered ? [] : [...rank(places(), q, 3), ...rank(streets, q, 5)];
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
  return {find, warm: loadAddresses, addressOf};
}
