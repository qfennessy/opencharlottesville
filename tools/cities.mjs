// Do the other cities still answer? node tools/cities.mjs
// Asks for the home page of every city on the departures board (charlottesville/cities.json) and fails if one is gone.
import {readFile} from "node:fs/promises";

const {cities} = JSON.parse(await readFile(new URL("../charlottesville/cities.json", import.meta.url), "utf8"));
const gone = (await Promise.all(cities.map(async c => {
  if (!c.link.startsWith(c.home) || !c.home.startsWith("https://")) return c.key + ": the link does not match the home page";
  const r = await fetch(c.home, {signal: AbortSignal.timeout(15000)}).catch(e => ({status: e.message}));
  console.log(c.city, r.status);
  return r.ok ? null : `${c.key}: ${r.status}`;
}))).filter(Boolean);
if (gone.length) console.error("FAIL " + gone.join("; "));
process.exit(gone.length ? 1 : 0);
