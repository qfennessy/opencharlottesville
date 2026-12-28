// Browser check: node tools/check.mjs [place ...] [--size 390x844] [--mode geometry] [--out shots]
// Serves dist/, opens each place, waits for the scene to settle, taps a building, saves a screenshot and
// fails on a page error, a missing file, a request to another site, or a card without its City facts.
// Needs `npm ci --prefix tools` and Google Chrome (or CHROME=/path/to/chrome). Software rendering takes
// about 20 seconds a place; a real graphics card is far quicker.
import {createServer} from "node:http";
import {mkdir, readFile} from "node:fs/promises";
import {extname, join, normalize} from "node:path";
import {fileURLToPath} from "node:url";
import {chromium} from "playwright-core";

const root = fileURLToPath(new URL("../dist/", import.meta.url));
const TYPES = {".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".glb": "model/gltf-binary", ".mp3": "audio/mpeg"};
const args = process.argv.slice(2), options = {size: "1280x720", mode: "illustrated", out: "shots"}, places = [];
for (let i = 0; i < args.length; i++) args[i].startsWith("--") ? (options[args[i].slice(2)] = args[++i]) : places.push(args[i]);
if (!places.length) places.push("downtown-mall", "the-lawn");
const [width, height] = options.size.split("x").map(Number);

const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/\/$/, "/index.html");
  try {
    const body = await readFile(join(root, path));
    res.writeHead(200, {"content-type": TYPES[extname(path)] || "text/plain"}).end(body);
  } catch {
    res.writeHead(404).end();
  }
}).listen(0, "127.0.0.1");
await new Promise(r => server.once("listening", r));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({...(process.env.CHROME ? {executablePath: process.env.CHROME} : {channel: "chrome"}),
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]});
await mkdir(options.out, {recursive: true});
let failed = 0;
for (const place of places) {
  const page = await browser.newPage({viewport: {width, height}, hasTouch: width < 600}), problems = [];
  page.on("pageerror", e => problems.push("page error: " + e.message));
  page.on("response", r => r.status() > 399 && problems.push(r.status() + " " + r.url()));
  page.on("request", r => !r.url().startsWith(origin) && !/^(data|blob):/.test(r.url()) && problems.push("outside request: " + r.url()));
  try {
    await page.goto(`${origin}/${options.mode === "geometry" ? "?mode=geometry" : ""}#${place}`);
    await page.waitForFunction(() => window.cvilleWalk?.ready && cvilleWalk.stats().settled && document.querySelector("#cover").hidden, null, {timeout: 90000, polling: 500});
    await page.waitForTimeout(1000);
    await page.screenshot({path: join(options.out, `${place}-${options.size}-${options.mode}.jpg`), type: "jpeg", quality: 80});
    if (place === "downtown-mall") {
      // A tap can land on a tree or the sky, so try a few spots: one must open a card with its historic district.
      const facts = () => /architectural design control district/.test(document.querySelector("#parcelFacts")?.innerText || "");
      let found = false;
      for (const [u, v] of [[0.7, 0.42], [0.95, 0.42], [0.8, 0.3], [0.05, 0.55], [0.6, 0.4]]) {
        await page.evaluate(([x, y]) => cvilleWalk.pick(x, y), [width * u, height * v]);
        if ((found = await page.waitForFunction(facts, null, {timeout: 4000}).then(() => true, () => false))) break;
      }
      if (!found) problems.push("no building card showed its City facts");
      await page.screenshot({path: join(options.out, `card-${options.size}.jpg`), type: "jpeg", quality: 80});
    }
  } catch (e) {
    problems.push(e.message.split("\n")[0]);
  }
  failed += problems.length;
  console.log(problems.length ? "FAIL" : "ok  ", place, [...new Set(problems)].join("; "));
  await page.close();
}
await browser.close();
server.close();
process.exit(failed ? 1 : 0);
