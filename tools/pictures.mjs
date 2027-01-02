// Retake the landing page's pictures: node tools/pictures.mjs [name ...]
// Opens the built walk in Google Chrome (or CHROME=/path/to/chrome) and saves charlottesville/landing/img/<name>.jpg.
// Run it after a change to how the walk looks, then look at every picture before committing.
import {mkdir, readFile} from "node:fs/promises";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {chromium} from "playwright-core";
import {serve} from "./serve.mjs";

const out = fileURLToPath(new URL("../charlottesville/landing/img/", import.meta.url));
const {places} = JSON.parse(await readFile(new URL("../data/walk/manifest.json", import.meta.url), "utf8"));
const BARE = "body>:not(#scene){visibility:hidden!important}";
const shots = [
  {name: "hero", at: "#downtown-mall", size: [1600, 1000], css: BARE},
  {name: "share", at: "#downtown-mall", size: [1200, 630], css: BARE},
  {name: "card", at: "#downtown-mall", size: [960, 600], pick: [[0.7, 0.42], [0.95, 0.42], [0.8, 0.3], [0.05, 0.55], [0.6, 0.4]],
    // The card is let grow, so that its historic district and zoning show.
    css: "body>:not(#scene):not(#info){visibility:hidden!important}#info{top:20px!important;max-height:560px!important}"},
  {name: "above", at: "?view=roof#downtown-mall", size: [960, 600], css: BARE},
  {name: "geometry", at: "?mode=geometry#downtown-mall", size: [960, 600], css: BARE},
  ...places.map(p => ({name: p.key, at: "#" + p.key, size: [640, 400], css: BARE})),
];
const wanted = process.argv.slice(2);

const {server, origin} = await serve();
const browser = await chromium.launch(process.env.CHROME ? {executablePath: process.env.CHROME} : {channel: "chrome"});
await mkdir(out, {recursive: true});
for (const s of shots) {
  if (wanted.length && !wanted.includes(s.name)) continue;
  const page = await browser.newPage({viewport: {width: s.size[0], height: s.size[1]}});
  await page.goto(`${origin}/walk/${s.at}`);
  await page.waitForFunction(() => window.cvilleWalk?.ready && cvilleWalk.stats().settled && document.querySelector("#cover").hidden, null, {timeout: 90000, polling: 500});
  await page.waitForTimeout(1500);
  for (const [u, v] of s.pick || []) {
    await page.evaluate(([x, y]) => cvilleWalk.pick(x, y), [s.size[0] * u, s.size[1] * v]);
    if (await page.waitForFunction(() => /design control district/.test(document.querySelector("#parcelFacts")?.innerText || ""), null, {timeout: 4000}).then(() => true, () => false)) break;
  }
  await page.addStyleTag({content: s.css});
  await page.screenshot({path: join(out, s.name + ".jpg"), type: "jpeg", quality: 74});
  console.log("saved", s.name);
  await page.close();
}
await browser.close();
server.close();
