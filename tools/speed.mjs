// How fast the walk opens: node tools/speed.mjs [#place ...] [--on phone|computer] [--runs 3]
// phone: 390x844, a line of 10 Mbit/s and a processor slowed 4 times. computer: 1440x900, 50 Mbit/s, full speed.
// Prints, in seconds from the start: the first thing on the page, the street on screen (the cover is gone) and the walk settled,
// with the megabytes sent by then. FILES=1 also lists each file over 25 kB: when it was asked for, when it was there, and its size. Files are sent compressed, as the live site does. The middle run of each place is shown.
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {extname, join, normalize} from "node:path";
import {fileURLToPath} from "node:url";
import {brotliCompressSync, constants} from "node:zlib";
import {chromium} from "playwright-core";

const args = process.argv.slice(2), places = [], options = {on: "phone", runs: "3", dist: "../dist/"};
for (let i = 0; i < args.length; i++) args[i].startsWith("--") ? (options[args[i].slice(2)] = args[++i]) : places.push(args[i]);
if (!places.length) places.push("#downtown-mall");
const KINDS = {phone: {view: {width: 390, height: 844}, mbit: 10, wait: 40, slow: 4, touch: true}, computer: {view: {width: 1440, height: 900}, mbit: 50, wait: 20, slow: 1}};
const kind = KINDS[options.on], root = fileURLToPath(new URL(options.dist, import.meta.url)), held = new Map();
const TYPES = {".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".jpg": "image/jpeg", ".png": "image/png", ".webp": "image/webp"};
async function file(path) {
  if (!held.has(path)) {
    const body = await readFile(join(root, path)), packs = /\.(html|js|css|json)$/.test(path);
    held.set(path, {packs, body: packs ? brotliCompressSync(body, {params: {[constants.BROTLI_PARAM_QUALITY]: 5}}) : body});
  }
  return held.get(path);
}
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/\/$/, "/index.html");
  try {
    const {body, packs} = await file(path);
    res.writeHead(200, {"content-type": TYPES[extname(path)] || "application/octet-stream", "content-length": body.length, ...(packs ? {"content-encoding": "br"} : {})}).end(body);
  } catch {
    res.writeHead(404).end();
  }
}).listen(0, "127.0.0.1");
await new Promise(r => server.once("listening", r));
const origin = `http://127.0.0.1:${server.address().port}`, browser = await chromium.launch(process.env.CHROME ? {executablePath: process.env.CHROME} : {channel: "chrome"});

async function run(place) {
  const context = await browser.newContext({viewport: kind.view, hasTouch: !!kind.touch, isMobile: !!kind.touch}), page = await context.newPage(), cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.setCacheDisabled", {cacheDisabled: true});
  await cdp.send("Network.emulateNetworkConditions", {offline: false, latency: kind.wait, downloadThroughput: kind.mbit * 125000, uploadThroughput: kind.mbit * 125000 / 4});
  await cdp.send("Emulation.setCPUThrottlingRate", {rate: kind.slow});
  let sent = 0, from = 0;
  const files = new Map();
  cdp.on("Network.requestWillBeSent", e => (from ||= e.timestamp, files.set(e.requestId, [e.timestamp - from, new URL(e.request.url).pathname])));
  cdp.on("Network.loadingFinished", e => {
    sent += e.encodedDataLength;
    if (process.env.FILES && e.encodedDataLength > 25000) console.log(files.get(e.requestId)[0].toFixed(1), (e.timestamp - from).toFixed(1), Math.round(e.encodedDataLength / 1000) + " kB", files.get(e.requestId)[1]);
  });
  await page.addInitScript(() => {
    window.speed = {freeze: 0};
    new PerformanceObserver(list => list.getEntries().forEach(e => speed.street && e.startTime > speed.street && (speed.freeze = Math.max(speed.freeze, e.duration)))).observe({type: "longtask"});
    const look = () => {
      const cover = document.querySelector("#cover");
      if (!speed.street && window.cvilleWalk?.ready && cover && (cover.hidden || cover.classList.contains("gone"))) speed.street = performance.now();
      if (!speed.settled && speed.street && cvilleWalk.stats().settled) return void (speed.settled = performance.now());
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  await page.goto(`${origin}/walk/${place}`, {waitUntil: "commit"});
  await page.waitForFunction(() => speed.street, null, {timeout: 120000, polling: 50});
  const before = sent;
  await page.waitForFunction(() => speed.settled, null, {timeout: 120000, polling: 50});
  const got = await page.evaluate(() => ({...speed, first: performance.getEntriesByName("first-contentful-paint")[0]?.startTime || 0}));
  await context.close();
  return {first: got.first / 1000, street: got.street / 1000, settled: got.settled / 1000, freeze: got.freeze / 1000, before: before / 1e6, all: sent / 1e6};
}
for (const place of places) {
  const all = [];
  for (let k = 0; k < Number(options.runs); k++) all.push(await run(place));
  const r = all.sort((a, b) => a.street - b.street)[Math.floor(all.length / 2)];
  console.log(`${options.on} ${place}: first paint ${r.first.toFixed(1)} s, street ${r.street.toFixed(1)} s (${all[0].street.toFixed(1)} to ${all.at(-1).street.toFixed(1)}), settled ${r.settled.toFixed(1)} s, longest freeze after the street ${r.freeze.toFixed(2)} s, ${r.before.toFixed(2)} MB before the street, ${r.all.toFixed(2)} MB in all`);
}
await browser.close();
server.close();
