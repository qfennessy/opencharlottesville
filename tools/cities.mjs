// The shared list of cities that visitors can go to (https://github.com/mjspeck/open-city-travel).
//   node tools/cities.mjs            do the addresses in our copy still answer?
//   node tools/cities.mjs --update   copy the newest list first, then ask
// Our copy is charlottesville/cities.json. Change our own entry in the shared list, not here.
import {readFile, writeFile} from "node:fs/promises";

const LIST = "https://raw.githubusercontent.com/mjspeck/open-city-travel/main/cities.json", copy = new URL("../charlottesville/cities.json", import.meta.url);
const https = u => typeof u === "string" && u.startsWith("https://");
if (process.argv.includes("--update")) {
  const r = await fetch(LIST, {signal: AbortSignal.timeout(15000)}), text = await r.text();
  if (!r.ok) throw new Error("the shared list answers " + r.status);
  if (JSON.parse(text).version !== 1) throw new Error("the shared list has a new format: read its TRAVEL.md before using it");
  await writeFile(copy, text);
}
const {cities} = JSON.parse(await readFile(copy, "utf8"));
const bad = (await Promise.all(cities.map(async c => {
  if (!https(c.url) || !https(c.opt_in) || !c.arrivals.length || !c.arrivals.every(a => https(a.link))) return c.key + ": an address or the owner's yes is missing";
  // The home page, and each page that a visitor arrives at. The spot after the # never reaches a server.
  const pages = new Set([c.url, ...c.arrivals.map(a => a.link)].map(u => u.split("#")[0]));
  return Promise.all([...pages].map(async u => {
    const r = await fetch(u, {signal: AbortSignal.timeout(15000)}).catch(e => ({status: e.message}));
    console.log(c.name, u, r.status);
    return r.ok ? null : `${c.key}: ${u} ${r.status}`;
  }));
}))).flat().filter(Boolean);
if (bad.length) console.error("FAIL " + bad.join("; "));
process.exit(bad.length ? 1 : 0);
