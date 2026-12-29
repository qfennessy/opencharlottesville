// Browser check: node tools/check.mjs [place ...] [--size 390x844] [--mode geometry] [--out shots]
// Checks the landing page: it must not load the walk's code or data, scroll sideways or break old walk links.
// Then opens each place in the walk, waits for the scene to settle, taps a building or a surveyed curb ramp, saves a screenshot and
// fails on a page error, a missing file, a request to another site, or a card without its City facts.
// Needs `npm ci --prefix tools` and Google Chrome (or CHROME=/path/to/chrome). Software rendering takes
// about 20 seconds a place; a real graphics card is far quicker.
import {mkdir} from "node:fs/promises";
import {join} from "node:path";
import {chromium} from "playwright-core";
import {serve} from "./serve.mjs";

const args = process.argv.slice(2), options = {size: "1280x720", mode: "illustrated", out: "shots"}, places = [];
for (let i = 0; i < args.length; i++) args[i].startsWith("--") ? (options[args[i].slice(2)] = args[++i]) : places.push(args[i]);
if (!places.length) places.push("downtown-mall", "the-lawn");
const [width, height] = options.size.split("x").map(Number);

const {server, origin} = await serve();
const browser = await chromium.launch({...(process.env.CHROME ? {executablePath: process.env.CHROME} : {channel: "chrome"}),
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]});
await mkdir(options.out, {recursive: true});
let failed = 0;
async function open() {
  const page = await browser.newPage({viewport: {width, height}, hasTouch: width < 600}), problems = [];
  page.on("pageerror", e => problems.push("page error: " + e.message));
  page.on("response", r => r.status() > 399 && problems.push(r.status() + " " + r.url()));
  page.on("request", r => !r.url().startsWith(origin) && !/^(data|blob):/.test(r.url()) && problems.push("outside request: " + r.url()));
  return {page, problems};
}
async function report(name, page, problems) {
  failed += problems.length;
  console.log(problems.length ? "FAIL" : "ok  ", name, [...new Set(problems)].join("; "));
  await page.close();
}

{
  const {page, problems} = await open(), asked = [];
  page.on("request", r => asked.push(new URL(r.url()).pathname));
  await page.goto(origin + "/");
  for (const img of await page.locator("img").all()) await img.scrollIntoViewIfNeeded();
  await page.waitForFunction(() => [...document.images].every(i => i.complete && i.naturalWidth), null, {timeout: 10000}).catch(() => problems.push("a picture did not load"));
  if (asked.some(p => p.startsWith("/walk/"))) problems.push("the landing page loaded part of the walk");
  if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) problems.push("the landing page scrolls sideways");
  await page.evaluate(() => scrollTo({top: 0, behavior: "instant"}));
  await page.screenshot({path: join(options.out, `landing-${options.size}.jpg`), type: "jpeg", quality: 80, fullPage: true});
  // The walk is not needed to check where a link goes, so it is not loaded.
  await page.route(/\/walk\/app\.js/, r => r.fulfill({contentType: "text/javascript", body: ""}));
  const keys = await page.evaluate(() => [...document.querySelectorAll(".places a")].map(a => a.hash));
  for (const old of ["#2618.0,-2260.0,297", "#to=2618,-2260", "?mode=geometry#rotunda", "?view=roof#-3955.0,-70.0,201", ...keys]) {
    await page.goto("about:blank");
    await page.goto(origin + "/" + old);
    await page.waitForURL(origin + "/walk/" + old, {timeout: 5000}).catch(() => problems.push("old link not sent on: " + old));
  }
  for (const own of ["#places", "#records"]) {
    await page.goto("about:blank");
    await page.goto(origin + "/" + own);
    if (page.url() !== origin + "/" + own || !(await page.locator(own).count())) problems.push("section link broken: " + own);
  }
  await report("landing page", page, problems);
}

for (const place of places) {
  const {page, problems} = await open();
  try {
    await page.goto(`${origin}/walk/${options.mode === "geometry" ? "?mode=geometry" : ""}#${place}`);
    await page.waitForFunction(() => window.cvilleWalk?.ready && cvilleWalk.stats().settled && document.querySelector("#cover").hidden, null, {timeout: 90000, polling: 500});
    await page.waitForTimeout(1000);
    await page.screenshot({path: join(options.out, `${place}-${options.size}-${options.mode}.jpg`), type: "jpeg", quality: 80});
    if (place === "downtown-mall") {
      // Sound is off on a first visit, a tap on its button turns it on, and the choice is kept.
      const sound = () => page.locator("#sfx").getAttribute("aria-pressed");
      if (await sound() !== "false") problems.push("sound is on at a first visit");
      await page.locator("#sfx").click();
      if (await sound() !== "true" || !await page.evaluate(() => JSON.parse(localStorage.getItem("open-cambridge.sfx.v1")).on)) problems.push("the sound button does not turn sound on");
      await page.locator("#sfx").click();
      if (await sound() !== "false") problems.push("the sound button does not turn sound off");
      // A tap can land on a tree or the sky, so try a few spots: one must open a card with its historic district.
      const facts = () => /architectural design control district/.test(document.querySelector("#parcelFacts")?.innerText || "");
      let found = false;
      for (const [u, v] of [[0.7, 0.42], [0.95, 0.42], [0.8, 0.3], [0.05, 0.55], [0.6, 0.4]]) {
        await page.evaluate(([x, y]) => cvilleWalk.pick(x, y), [width * u, height * v]);
        if ((found = await page.waitForFunction(facts, null, {timeout: 4000}).then(() => true, () => false))) break;
      }
      if (!found) problems.push("no building card showed its City facts");
      await page.screenshot({path: join(options.out, `card-${options.size}.jpg`), type: "jpeg", quality: 80});
      // The city map: a tap off the streets goes nowhere, and a tap across town, then Go here, moves the walker.
      const where = () => page.evaluate(() => (({x, y}) => [x, y])(cvilleWalk.modules.movement.position()));
      const from = await where(), wide = await page.locator("#map").click().then(() => page.locator("#cityCanvas").boundingBox());
      await page.waitForFunction(() => cvilleWalk.modules.ui.cityMap().view().buildings, null, {timeout: 15000});
      await page.waitForTimeout(400);
      await page.screenshot({path: join(options.out, `map-${options.size}.jpg`), type: "jpeg", quality: 80});
      await page.mouse.click(wide.x + 4, wide.y + wide.height - 40);
      if (await page.locator("#cityGo").isVisible()) problems.push("the city map offers to go where there is no street");
      const [px, py] = await page.evaluate(() => cvilleWalk.modules.ui.cityMap().view().toScreen(-396, 6690)); // Rugby Road, far from the Mall
      await page.mouse.click(wide.x + px, wide.y + py);
      const name = await page.locator("#cityPick").innerText();
      await page.locator("#cityGo").click();
      const to = await where();
      if (Math.hypot(to[0] + 396, to[1] - 6690) > 1000 || Math.hypot(to[0] - from[0], to[1] - from[1]) < 5000) problems.push(`the city map went to ${to.map(Math.round)} for ${name}`);
      if (await page.evaluate(() => document.querySelector("#cityMap").open)) problems.push("the city map stayed open");
    }
    if (place === "rotunda") {
      // The measured Rotunda stands on its terraces in both modes, and its record says so.
      const top = await page.evaluate(() => {
        const {ctx, modules} = cvilleWalk, record = modules.buildings.near(-4061, -347, 80).find(r => r.measured), drawn = ctx.world.getObjectByName("The Rotunda");
        return record && drawn && new ctx.THREE.Box3().setFromObject(drawn).max.y - record.top;
      });
      if (!(top > 70 && top < 73)) problems.push("the Rotunda's skylight is " + top + " ft above its terraces, not 71");
    }
    if (place === "court-square") {
      // The sidewalk survey: turn it on, then tap the nearest curb ramp in view and read its card.
      await page.evaluate(() => document.querySelector("#surveySwitch").click());
      await page.waitForFunction(() => cvilleWalk.modules.survey.dots().length && document.querySelector("#surveyNear li"), null, {timeout: 15000});
      await page.waitForTimeout(1500);
      await page.screenshot({path: join(options.out, `survey-${options.size}-${options.mode}.jpg`), type: "jpeg", quality: 80});
      const ramp = await page.evaluate(() => {
        const {camera, modules, ctx} = cvilleWalk;
        for (const [x, y] of modules.survey.dots().sort((a, b) => Math.hypot(a[0] - camera.position.x, a[1] + camera.position.z) - Math.hypot(b[0] - camera.position.x, b[1] + camera.position.z))) {
          const v = new ctx.THREE.Vector3(x, ctx.data.terrain.surface(x, y) + 7.5, -y).project(camera);
          if (v.z > 1 || Math.abs(v.x) > 0.9 || Math.abs(v.y) > 0.9) continue;
          cvilleWalk.pick((v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight);
          return document.querySelector("#info").innerText;
        }
      });
      if (!/^\W*Curb ramp[^]*Slope along the ramp/.test(ramp || "")) problems.push("no curb ramp card: " + (ramp || "none in view").slice(0, 60));
      await page.screenshot({path: join(options.out, `ramp-${options.size}-${options.mode}.jpg`), type: "jpeg", quality: 80});
    }
  } catch (e) {
    problems.push(e.message.split("\n")[0]);
  }
  await report(place, page, problems);
}
await browser.close();
server.close();
process.exit(failed ? 1 : 0);
