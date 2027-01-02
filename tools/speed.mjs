// How fast the walk opens: node tools/speed.mjs [#place ...] [--on phone|computer] [--runs 3]
// phone: 390x844, a line of 10 Mbit/s and a processor slowed 4 times. computer: 1440x900, 50 Mbit/s, full speed.
// --again: measures the second visit. The browser then asks for every file again, and the server says that it has not changed, as the live site does.
// --check: fails when a place needs over a fifth more than in LIMITS below. Megabytes do not depend on the machine, so they always count.
// The times count only with --times, on a machine that does nothing else. Without it nothing is slowed down, so that the check is quick, also on GitHub.
// Prints, in seconds from the start: the first thing on the page, the street on screen (the cover is gone) and the walk settled,
// with the megabytes sent by then. FILES=1 also lists each file over 25 kB: when it was asked for, when it was there, and its size. Files are sent compressed, as the live site does. The middle run of each place is shown.
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {extname, join, normalize} from "node:path";
import {fileURLToPath} from "node:url";
import {brotliCompressSync, constants} from "node:zlib";
import {chromium} from "playwright-core";

// What each place needed on 2027-01-01: [megabytes before the street, megabytes in all, seconds to the street].
// A slow machine fetches fewer of the detailed cars, so it needs less in all. Lower them when the walk gets lighter. Raise one only with a reason in the pull request.
const LIMITS = {phone: {"#downtown-mall": [1.5, 9.8, 6], "#pantops": [1.2, 17.2, 5.4]}, computer: {"#downtown-mall": [1.7, 10.7, 2], "#pantops": [1.2, 19, 1.6]}};
const flags = new Set(["--check", "--times", "--again"].filter(f => process.argv.includes(f)));
const args = process.argv.slice(2).filter(a => !flags.has(a)), places = [], options = {on: "phone", runs: "3", dist: "../dist/"};
for (let i = 0; i < args.length; i++) args[i].startsWith("--") ? (options[args[i].slice(2)] = args[++i]) : places.push(args[i]);
if (!places.length) places.push(...(flags.has("--check") ? Object.keys(LIMITS[options.on]) : ["#downtown-mall"]));
const KINDS = {phone: {view: {width: 390, height: 844}, mbit: 10, wait: 40, slow: 4, touch: true}, computer: {view: {width: 1440, height: 900}, mbit: 50, wait: 20, slow: 1}};
const kind = KINDS[options.on], root = fileURLToPath(new URL(options.dist, import.meta.url)), held = new Map();
let served = 0;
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
    const etag = `"${path.length}-${body.length}"`;
    if (req.headers["if-none-match"] === etag) return void res.writeHead(304, {etag}).end();
    res.on("finish", () => (served += body.length));
    res.writeHead(200, {"content-type": TYPES[extname(path)] || "application/octet-stream", "content-length": body.length, "cache-control": "public, max-age=0, must-revalidate", etag, ...(packs ? {"content-encoding": "br"} : {})}).end(body);
  } catch {
    res.writeHead(404).end();
  }
}).listen(0, "127.0.0.1");
await new Promise(r => server.once("listening", r));
const origin = `http://127.0.0.1:${server.address().port}`, SLOW = Number(process.env.SLOW || 1); // SLOW=4, as for check.mjs: GitHub's machine, which draws without a graphics card
const browser = await chromium.launch({...(process.env.CHROME ? {executablePath: process.env.CHROME} : {channel: "chrome"}), args: SLOW > 1 ? ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] : []});

async function run(place) {
  const context = await browser.newContext({viewport: kind.view, hasTouch: !!kind.touch, isMobile: !!kind.touch}), page = await context.newPage(), cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.setCacheDisabled", {cacheDisabled: !flags.has("--again")});
  const settle = async () => {
    await page.waitForFunction(() => window.cvilleWalk?.ready && cvilleWalk.stats().settled, null, {timeout: 120000 * SLOW, polling: 250});
    for (let last = -1; last !== served; await page.waitForTimeout(1500)) last = served; // until nothing more comes
  };
  if (flags.has("--again")) {
    await page.goto(`${origin}/walk/${place}`, {waitUntil: "commit"});
    await settle();
    await page.goto("about:blank");
  }
  const slowed = !flags.has("--check") || flags.has("--times");
  if (slowed) await cdp.send("Network.emulateNetworkConditions", {offline: false, latency: kind.wait, downloadThroughput: kind.mbit * 125000, uploadThroughput: kind.mbit * 125000 / 4});
  if (slowed) await cdp.send("Emulation.setCPUThrottlingRate", {rate: kind.slow});
  let from = 0;
  const start = served; // all that is sent is counted at the server, because the page is not told what a worker asks for
  const files = new Map();
  cdp.on("Network.requestWillBeSent", e => (from ||= e.timestamp, files.set(e.requestId, [e.timestamp - from, new URL(e.request.url).pathname])));
  cdp.on("Network.loadingFinished", e => {
    if (process.env.FILES && e.encodedDataLength > 25000) console.log(files.get(e.requestId)[0].toFixed(1), (e.timestamp - from).toFixed(1), Math.round(e.encodedDataLength / 1000) + " kB", files.get(e.requestId)[1]);
  });
  await page.addInitScript(() => {
    window.speed = {freeze: 0};
    new PerformanceObserver(list => list.getEntries().forEach(e => speed.street && e.startTime > speed.street && (speed.freeze = Math.max(speed.freeze, e.duration)))).observe({type: "longtask"});
    // The walk ends its opening two frames before the cover goes, and asks for the rest at once. Without a graphics card two frames take seconds,
    // so what comes in them is not counted as needed for the street.
    let walk;
    Object.defineProperty(window, "cvilleWalk", {configurable: true, get: () => walk, set(W) {
      let opening = (walk = W).opening;
      Object.defineProperty(W, "opening", {get: () => opening, set(on) {
        if (opening && !on) speed.shown = performance.now();
        opening = on;
      }});
    }});
    const look = () => {
      const cover = document.querySelector("#cover");
      if (!speed.street && window.cvilleWalk?.ready && cover && (cover.hidden || cover.classList.contains("gone"))) {
        speed.street = performance.now();
        speed.before = performance.getEntriesByType("navigation").concat(performance.getEntriesByType("resource")).reduce((sum, e) => sum + (e.responseEnd && e.responseEnd <= (speed.shown ?? speed.street) && e.transferSize > 1000 ? e.encodedBodySize : 0), 0);
      }
      if (!speed.settled && speed.street && cvilleWalk.stats().settled) return void (speed.settled = performance.now());
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  await page.goto(`${origin}/walk/${place}`, {waitUntil: "commit"});
  await page.waitForFunction(() => speed.street, null, {timeout: 120000 * SLOW, polling: 50});
  await page.waitForFunction(() => speed.settled, null, {timeout: 120000 * SLOW, polling: 50});
  await settle();
  const got = await page.evaluate(() => ({...speed, first: performance.getEntriesByName("first-contentful-paint")[0]?.startTime || 0}));
  await context.close();
  return {first: got.first / 1000, street: got.street / 1000, settled: got.settled / 1000, freeze: got.freeze / 1000, before: got.before / 1e6, all: (served - start) / 1e6};
}
for (const place of places) {
  const all = [];
  for (let k = 0; k < Number(options.runs); k++) all.push(await run(place));
  const r = all.sort((a, b) => a.street - b.street)[Math.floor(all.length / 2)];
  console.log(`${options.on} ${place}${flags.has("--again") ? ", second visit" : ""}: first paint ${r.first.toFixed(1)} s, street ${r.street.toFixed(1)} s (${all[0].street.toFixed(1)} to ${all.at(-1).street.toFixed(1)}), settled ${r.settled.toFixed(1)} s, longest freeze after the street ${r.freeze.toFixed(2)} s, ${r.before.toFixed(2)} MB before the street, ${r.all.toFixed(2)} MB in all`);
  if (!flags.has("--check")) continue;
  const limit = LIMITS[options.on][place];
  if (!limit) throw new Error(place + " has no row in LIMITS");
  const over = [["megabytes before the street", r.before, limit[0]], ["megabytes in all", r.all, limit[1]], ...(flags.has("--times") ? [["seconds to the street", r.street, limit[2]]] : [])]
    .filter(([, got, was]) => got > was * 1.2);
  for (const [what, got, was] of over) console.log(`FAIL ${options.on} ${place}: ${got.toFixed(2)} ${what}, over a fifth more than ${was}`);
  if (over.length) process.exitCode = 1;
}
await browser.close();
server.close();
