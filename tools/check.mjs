// Browser check: node tools/check.mjs [place ...] [--size 390x844] [--mode geometry] [--out shots]
// Checks the landing page: it must not load the walk's code or data, scroll sideways or break old walk links.
// Checks the place pages and the files for search engines and agents.
// Then opens each place in the walk, waits for the scene to settle, taps a building or a surveyed curb ramp, saves a screenshot and
// fails on a page error, a missing file, a request to another site, or a card without its City facts.
// The place `screens` goes through the first screen (screen/screen.mjs) at six sizes, by touch on a phone: what is in view at rest, that no
// panel or card lies over another, the size of each button, and the eight things most visitors come to do. It picks its own sizes.
// `screens-390x844` does one of them. GitHub does three, and leaves out the old links, which take it minutes. The place `keyboard` goes
// through the walk without a mouse, at 1280x800. The place `homes` goes through Find homes, and the place
// `address` through Back, Forward, a reload, and links and jumps with no good heading. The place `drone` flies from the Rotunda over the Lawn to
// Scott Stadium and back, and makes 210 random flights that may go through nothing. `drone-390x844` does that at the size of a phone, whatever --size says.
// The place `drive` drives from the Mall to the Rotunda, makes random drives with the three cars, and drives in the traffic (also `drive-390x844`). The place `starts` gets into a car at
// every named place, the place `walkers` tries to run somebody over, hundreds of times with each car (tools/walkers.mjs), and the place `bumps` drives into things more than a
// thousand times and out again (tools/bumps.mjs). The place `stuck` holds files back on their way, and counts the shader programs that a jump makes.
// Needs `npm ci --prefix tools` and Google Chrome (or CHROME=/path/to/chrome). Software rendering takes
// about 20 seconds a place; a real graphics card is far quicker. SLOW=4 waits four times as long, for a slow computer.
import {mkdir, readFile} from "node:fs/promises";
import {join} from "node:path";
import {chromium} from "playwright-core";
import {drives, route as driven} from "./drives.mjs";
import {flights} from "./flights.mjs";
import {serve} from "./serve.mjs";
import {runOver} from "./walkers.mjs";
import {intoThings} from "./bumps.mjs";
import {VIEWS} from "../charlottesville/walk/src/views.mjs";

const args = process.argv.slice(2), options = {size: "1280x720", mode: "illustrated", out: "shots"}, places = [];
for (let i = 0; i < args.length; i++) args[i].startsWith("--") ? (options[args[i].slice(2)] = args[++i]) : places.push(args[i]);
if (!places.length) places.push("downtown-mall", "the-lawn");
const [width, height] = options.size.split("x").map(Number);
const SLOW = Number(process.env.SLOW) || 1;

const {server, origin} = await serve();
const browser = await chromium.launch({...(process.env.CHROME ? {executablePath: process.env.CHROME} : {channel: "chrome"}),
  args: process.env.GPU ? [] : ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]}); // GPU=1: much faster on a Mac, and not what GitHub does
await mkdir(options.out, {recursive: true});
let failed = 0, listed = [];
// The lists of what is real (walk/src/real.mjs), as text.
const realLists = (page, at) => page.locator(at + " li, " + at + " p").allTextContents();
/** Opens the cards of each kind of building now loaded: the line on each says what is estimated or missing, uses
    "Drawn" only where something is, and takes one line on a computer and two at most on a phone. */
const cards = page => page.evaluate(() => {
  const {modules, ctx, card} = cvilleWalk, p = modules.movement.position(), drawing = ctx.state.mode === "illustrated", seen = new Set(), bad = [];
  let estimated = 0;
  for (const rec of modules.buildings.near(p.x, p.y, 2500)) {
    const kind = [rec.heightSource, rec.height === null, !!rec.drawnFrom, !!rec.drawnAs, !!rec.measured, !!rec.levels].join();
    if (seen.has(kind)) continue;
    seen.add(kind);
    card(rec);
    const line = document.querySelector("#info p.real"), text = line.textContent, box = line.getBoundingClientRect();
    const lines = Math.round(box.height / parseFloat(getComputedStyle(line).lineHeight));
    const overture = rec.heightSource === "Overture Maps height" && !rec.measured?.height, height = document.querySelector("#info dl.height").textContent;
    if (overture) estimated++;
    if (overture && (!/Estimated: height/.test(text) || !/ft estimated/.test(height))) bad.push("an Overture height is not called estimated: " + text);
    if (rec.height === null && !(rec.drawnFrom && drawing) && !/Missing: height/.test(text)) bad.push("a missing height is not said: " + text);
    if (!drawing && /Drawn:/.test(text)) bad.push("Geometry says something is drawn: " + text);
    if (lines > (innerWidth < 791 ? 2 : 1) || box.bottom > document.querySelector("#info").getBoundingClientRect().bottom) bad.push(`the card's line takes ${lines} lines: ${text}`);
  }
  document.querySelector("#info .close").click();
  return {bad, estimated, kinds: seen.size};
});
// What the walk is busy with, for a wait that ran out: a slow machine gives few long frames, and something that never ends gives many short ones.
const busy = page => Promise.race([page.evaluate(() => {
  const W = window.cvilleWalk, m = W?.modules, last = W?.frameTimes?.slice(-10) || [];
  if (!W?.ready) return "the walk is not ready";
  const waits = {"the cover": !document.querySelector("#cover").hidden, "the whole walk": !W.ctx.data.whole, tiles: W.loading > 0, ground: !m.ground.settled(), trees: !m.green.settled(), "the distance": !m.distance.settled(), "the street life": m.life.waiting(), "parts of tiles": [...W.tiles.values()].some(t => t.late.length)};
  return `${W.frameTimes.length} frames so far, the last of ${Math.round(last.reduce((a, b) => a + b, 0) / (last.length || 1))} ms; still to come: ${Object.keys(waits).filter(k => waits[k]).join(", ") || "nothing"}`;
}).catch(e => e.message.split("\n")[0]), new Promise(done => setTimeout(done, 20000, "the page does not answer"))]);
async function open(touch = width < 600, size = {width, height}) {
  const page = await browser.newPage({viewport: size, hasTouch: touch}), problems = [];
  page.setDefaultTimeout(30000 * SLOW);
  // Each problem is printed as it comes, so a job that GitHub stops at its limit still says what was wrong.
  const from = Date.now(), add = problems.push.bind(problems), wait = page.waitForFunction.bind(page);
  problems.push = (...all) => (all.forEach(p => console.log(`  after ${Math.round((Date.now() - from) / 1000)} s: ${p}`)), add(...all));
  page.waitForFunction = (...all) => wait(...all).catch(async e => {
    if (/Timeout/.test(e.message)) e.message = e.message.split("\n")[0] + ` (${await busy(page)})`;
    throw e;
  });
  page.on("pageerror", e => problems.push("page error: " + e.message));
  page.on("response", r => r.status() > 399 && problems.push(r.status() + " " + r.url()));
  page.on("request", r => !r.url().startsWith(origin) && !/^(data|blob):/.test(r.url()) && problems.push("outside request: " + r.url()));
  // In every check, on every frame: the page's address, the walker's spot and heading, and the camera are numbers.
  await page.exposeFunction("notNumbers", what => problems.some(p => p.startsWith("not a number: ")) || problems.push("not a number: " + what));
  await page.addInitScript(() => {
    let said = false;
    const say = what => said || ((said = true), window.notNumbers(what));
    for (const name of ["pushState", "replaceState"]) {
      const was = history[name];
      history[name] = function (...all) {
        if (/NaN|undefined/.test(all[2])) say(`the page's address ${all[2]}`);
        return was.apply(this, all);
      };
    }
    const frame = () => {
      const {ready, ctx, modules} = window.cvilleWalk || {};
      if (ready) {
        const {x, y, heading} = ctx.state, {position: p, rotation: r} = ctx.camera, all = {x, y, heading, yaw: modules.movement.position().yaw, camera: p.x + p.y + p.z, turn: r.x + r.y};
        if (!Object.values(all).every(Number.isFinite) || /NaN|undefined/.test(location.href)) say(location.href + " " + Object.entries(all).map(e => e.join(" ")).join(", "));
      }
      if (!said) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
  return {page, problems};
}
/** Waits until the walk has gone through `n` more pictures: the camera and the place follow a press or a jump only with the next one, which a slow machine may not
 *  have made in any fixed time. */
const pass = (page, n = 2) => page.evaluate(n => new Promise(done => { const next = () => (n-- > 0 ? requestAnimationFrame(next) : done()); next(); }), n);
// For the checks of buttons, panels and cards. A machine without a graphics card needs seconds to draw the city once, and each press waits for a few
// frames. So once the first view is there, the city itself is drawn only for a picture. All the rest of the walk runs as it always does.
const sparing = page => page.addInitScript(() => {
  let draw = true, asked = 0;
  window.drawCity = () => new Promise(done => { asked = 2; requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done))); });
  const frame = () => {
    draw = asked-- > 0 || !window.cvilleWalk?.ready || !document.querySelector("#cover").hidden;
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  const gl = WebGL2RenderingContext.prototype, {viewport} = gl;
  // The picture from which the drone reads the heights of the roofs (air.mjs) is always drawn. It is 512 wide and high, or 1024 for the jet pack.
  let roofs = false;
  gl.viewport = function (x, y, w, h) { roofs = w === h && (w === 512 || w === 1024); viewport.call(this, x, y, w, h); };
  for (const name of ["clear", "drawElements", "drawArrays", "drawElementsInstanced", "drawArraysInstanced"]) {
    const was = gl[name];
    gl[name] = function (...all) { if (draw || roofs) was.apply(this, all); };
  }
});
// A line of the Menu, by its id or the panel it opens.
async function menu(page, line) {
  await page.evaluate(() => document.querySelector(".panel:not([hidden]) [data-close]")?.click());
  await page.locator("#menuButton").click();
  await page.locator(`#menuList [data-panel="${line}"], #menuList #${line}`).click();
}
const shut = page => page.evaluate(() => document.querySelector(".panel:not([hidden]) [data-close]")?.click());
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
  await page.waitForFunction(() => [...document.images].every(i => i.complete && i.naturalWidth), null, {timeout: 10000 * SLOW}).catch(() => problems.push("a picture did not load"));
  if (asked.some(p => p.startsWith("/walk/"))) problems.push("the landing page loaded part of the walk");
  if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) problems.push("the landing page scrolls sideways");
  listed = await realLists(page, ".real-lists");
  if (listed.join() === "" || (await page.locator(".real-lists h3").allTextContents()).join() !== "Recorded,Estimated,Drawn,Missing") problems.push("the landing page does not give the four lists of what is real");
  await page.evaluate(() => scrollTo({top: 0, behavior: "instant"}));
  await page.screenshot({path: join(options.out, `landing-${options.size}.jpg`), type: "jpeg", quality: 80, fullPage: true});
  // The walk is not needed to check where a link goes, so it is not loaded.
  await page.route(/\/walk\/app\.js/, r => r.fulfill({contentType: "text/javascript", body: ""}));
  const keys = await page.evaluate(() => [...document.querySelectorAll(".places a:not(.about)")].map(a => a.hash));
  for (const old of ["#2618.0,-2260.0,297", "#to=2618,-2260", "?mode=geometry#rotunda", "?view=roof#-3955.0,-70.0,201", "#at=38.0307,-78.4811,297", ...keys]) {
    await page.goto("about:blank");
    await page.goto(origin + "/" + old);
    await page.waitForURL(origin + "/walk/" + old, {timeout: 5000 * SLOW}).catch(() => problems.push("old link not sent on: " + old));
  }
  for (const own of ["#places", "#records"]) {
    await page.goto("about:blank");
    await page.goto(origin + "/" + own);
    if (page.url() !== origin + "/" + own || !(await page.locator(own).count())) problems.push("section link broken: " + own);
  }
  await report("landing page", page, problems);
}

{
  // The pages and files for search engines and agents: each answers with the right type, and pages read well with no JavaScript.
  const {problems} = await open(), get = async path => {
    const r = await fetch(origin + path);
    return {ok: r.ok, type: r.headers.get("content-type"), text: await r.text()};
  };
  for (const [path, type] of [["/robots.txt", "text/plain"], ["/llms.txt", "text/plain"], ["/.well-known/security.txt", "text/plain"], ["/sitemap.xml", "application/xml"], ["/data/index.json", "application/json"],
    ["/manifest.webmanifest", "application/manifest+json"], ["/favicon.ico", "image/x-icon"], ["/apple-touch-icon.png", "image/png"], ["/icon-192.png", "image/png"], ["/icon-512.png", "image/png"], ["/404.html", "text/html"]]) {
    const r = await get(path);
    if (!r.ok || r.type !== type || !r.text) problems.push(path + " is missing or has the wrong type");
  }
  const listed = [...(await get("/sitemap.xml")).text.matchAll(/<loc>(https:\/\/[^/]+)(.*?)<\/loc>/g)], site = listed[0][1], plain = await browser.newContext({javaScriptEnabled: false, viewport: {width, height}}), page = await plain.newPage();
  if (listed.length < 14) problems.push("the site map lists only " + listed.length + " pages");
  for (const [, , path] of listed) {
    const {ok, text} = await get(path);
    if (!ok || !text.includes(`<link rel="canonical" href="${site}${path}">`)) problems.push(path + " does not answer, or does not name itself as its main address");
    for (const [, json] of text.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)) if (JSON.parse(json)["@context"] !== "https://schema.org") problems.push(path + " has bad structured data");
    if (/\{\{|undefined|NaN/.test(text.replace(/<script>.*?<\/script>/gs, ""))) problems.push(path + " has a gap in its text");
    if (!path.startsWith("/places/")) continue;
    await page.goto(origin + path);
    if (!/Buildings drawn/.test(await page.locator("main").innerText())) problems.push(path + " has no facts");
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) problems.push(path + " scrolls sideways");
  }
  await page.goto(origin + "/places/court-square/");
  await page.screenshot({path: join(options.out, `place-page-${options.size}.jpg`), type: "jpeg", quality: 80, fullPage: true});
  for (const f of JSON.parse((await get("/data/index.json")).text).files) if (!f.units || !(await get(f.url.replace(site, ""))).ok) problems.push("no data file or no units for " + f.url);
  await plain.close();
  failed += problems.length;
  console.log(problems.length ? "FAIL" : "ok  ", "pages and files for search engines", [...new Set(problems)].join("; "));
}

// Find homes (find.mjs): filter, open a match, go to it, keep it over a reload, and open a shared link.
async function findHomes(page, problems) {
  const asked = [], wait = fn => page.waitForFunction(fn, null, {timeout: 60000 * SLOW, polling: 250});
  const shot = name => page.screenshot({path: join(options.out, `find-${name}-${options.size}.jpg`), type: "jpeg", quality: 80});
  const ready = () => wait(() => window.cvilleWalk?.ready && cvilleWalk.stats().settled && document.querySelector("#cover").hidden);
  const matched = () => page.evaluate(() => Number(document.querySelector("#findSaid").textContent.replace(/\D/g, "")));
  const openPanel = async () => {
    await page.evaluate(() => cvilleWalk.modules.ui.cityMap().open());
    if (await page.locator("#findHomes").isHidden()) await page.locator("#findOpen").click();
    await wait(() => /homes match/.test(document.querySelector("#findSaid").textContent));
  };
  page.on("request", r => asked.push(new URL(r.url()).pathname));
  await page.goto(`${origin}/walk/${options.mode === "geometry" ? "?mode=geometry" : ""}#belmont`);
  await ready();
  if (asked.some(p => /find\.json|schools\.json/.test(p))) problems.push("Find homes loaded before its panel was opened");
  await openPanel();
  const all = await matched();
  if (!/not a home for sale/.test(await page.locator("#findHomes").innerText())) problems.push("Find homes does not say that a match is not for sale");
  await page.locator('#findForm [data-key="beds"]').selectOption("3");
  await page.locator('#findForm [data-key="year"][data-end="low"]').fill("1950");
  await wait(() => document.querySelector("#findBody .findList small") && [...document.querySelectorAll("#findBody .findList small")].every(e => Number(e.textContent.match(/built (\d+)/)?.[1]) >= 1950));
  const some = await matched();
  if (!(all > 5000 && some > 100 && some < all)) problems.push(`the filters match ${some} of ${all} homes`);
  // The matches are coloured on the map.
  const marked = () => {
    const c = document.querySelector("#cityCanvas"), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - 168) < 8 && Math.abs(d[i + 1] - 50) < 8 && Math.abs(d[i + 2] - 111) < 8) n++;
    return n > 60;
  };
  await wait(marked).catch(() => problems.push("no match is coloured on the city map"));
  await shot("matches");
  const first = page.locator("#findBody .findList button").first(), address = await first.locator("b").innerText();
  await first.click();
  await wait(() => !/Measuring|Loading/.test(document.querySelector("#findFacts")?.textContent || "Loading"));
  const facts = await page.locator("#findFacts").innerText();
  if ((facts.match(/ mi \(/g) || []).length < 3 || !/value for tax/.test(facts) || /accessible|safe|minute/i.test(facts)) problems.push("the card of a home says: " + facts.replace(/\s+/g, " "));
  await shot("home");
  await page.locator('#findFacts + p').scrollIntoViewIfNeeded();
  await page.locator('#findBody [data-do="keep"]').click();
  await page.locator('#findBody [data-do="go"]').click();
  const there = await page.evaluate(() => ({open: document.querySelector("#cityMap").open, card: document.querySelector("#info h2")?.textContent, away: cvilleWalk.modules.movement.away()}));
  if (there.open || there.card !== address || there.away > 30) problems.push("Go did not reach " + address + ": " + JSON.stringify(there));
  await page.reload();
  await ready();
  await openPanel();
  await page.locator('#findHomes [data-tab="list"]').click();
  await wait(() => document.querySelector("#findCompare") && !/Measuring|Loading/.test(document.querySelector("#findCompare").textContent));
  if (!(await page.locator("#findCompare thead").innerText()).includes(address)) problems.push("the shortlist did not survive a reload");
  await shot("shortlist");
  // A link carries the list to a browser that has none.
  const id = await page.evaluate(() => JSON.parse(localStorage.getItem("cvilleWalk.homes")));
  await page.evaluate(() => localStorage.removeItem("cvilleWalk.homes"));
  await page.goto("about:blank");
  await page.goto(`${origin}/walk/#homes=${id.join(",")},999999999`);
  await wait(() => document.querySelector("#cityMap").open && document.querySelector("#findCompare") && !/Measuring|Loading/.test(document.querySelector("#findCompare").textContent));
  if (!(await page.locator("#findCompare thead").innerText()).includes(address) || !/not in these records/.test(await page.locator("#findBody").innerText())) problems.push("a shared link does not open its homes");
  if (await page.evaluate(() => localStorage.getItem("cvilleWalk.homes")) !== "[]" && await page.evaluate(() => localStorage.getItem("cvilleWalk.homes")) !== null) problems.push("a shared link changed the visitor's own shortlist");
  await page.locator('#findBody [data-do="save"]').click();
  if (!(await page.locator("#findCompare thead").innerText()).includes(address)) problems.push("a shared home could not be saved");
  await shot("shared");
}

// A tap on a bus stop's pole (busstops.mjs): the card names it and gives its scheduled times, which load only then.
// The city map's layer of bus times gives the same.
async function busStop(page, problems, asked) {
  const settled = () => page.waitForFunction(() => cvilleWalk.stats().settled, null, {timeout: 60000 * SLOW, polling: 250});
  if (asked.some(p => p.endsWith("timetable.json"))) problems.push("the bus timetable loaded before a stop was tapped");
  // Stand 22 ft out in the street from the nearest pole, facing it. Records only marks the City's point instead.
  const pole = await page.evaluate(() => {
    const {ctx, modules} = cvilleWalk, me = modules.movement.position();
    // Records only plans and draws no poles, so there the street is where the line that Walk follows is nearest.
    const marks = () => ctx.data.transit.bus.stops.map(s => {
      const [x, y] = s.point, road = ctx.data.nav.sample(ctx.data.nav.nearest(x, y)), far = Math.hypot(road.x - x, road.y - y) || 1;
      return {id: s.id, name: s.name, x, y, u: (road.x - x) / far, v: (road.y - y) / far};
    });
    const p = (ctx.state.mode === "geometry" ? marks() : modules.life.stopPoles()).sort((a, b) => Math.hypot(a.x - me.x, a.y - me.y) - Math.hypot(b.x - me.x, b.y - me.y))[0];
    const [tx, ty] = [p.x, p.y], x = tx + p.u * 22 + p.v * 8, y = ty + p.v * 22 - p.u * 8;
    modules.movement.goTo(x, y, Math.atan2(tx - x, ty - y) * 180 / Math.PI);
    return {...p, x: tx, y: ty, up: ctx.state.mode === "geometry" ? [0.4] : [8.5, 5, 2]};
  });
  await page.waitForTimeout(1000);
  await settled();
  // A passing car can stand in front, so try for a while.
  const tapped = await page.waitForFunction(({x, y, name, up}) => {
    const {ctx} = cvilleWalk, r = ctx.renderer.domElement.getBoundingClientRect(), v = ctx.camera.position.clone();
    return up.some(h => {
      v.set(x, ctx.get("decks").stand(x, y) + h, -y).project(ctx.camera);
      cvilleWalk.pick((v.x + 1) / 2 * r.width + r.left, (1 - v.y) / 2 * r.height + r.top);
      return !document.querySelector("#info").hidden && [...document.querySelectorAll("#busCard h2")].some(h => h.textContent === name);
    });
  }, pole, {timeout: 30000 * SLOW, polling: 500}).then(() => true, () => false);
  if (!tapped) return void problems.push("a tap on the bus stop " + pole.name + " does not open its card");
  await page.waitForFunction(() => document.querySelector("#busCard .what"), null, {timeout: 10000 * SLOW}).catch(() => problems.push("the bus timetable did not load"));
  const said = await page.locator("#info").innerText();
  if (!/Scheduled, not live\. Timetable of \w+ \d+, \d{4}/.test(said) || !/Route \d+|Trolley/.test(said) || !/\d:\d\d|No time|lists no bus/.test(said) || /accessible/i.test(said)) problems.push("the card of a bus stop says: " + said.replace(/\s+/g, " "));
  await page.screenshot({path: join(options.out, `bus-${options.size}-${options.mode}.jpg`), type: "jpeg", quality: 80});
  const onMap = await page.evaluate(([x, y]) => cvilleWalk.modules.busstops.mapText(x, y, 60), [pole.x, pole.y]);
  if (!/Next buses, scheduled, not live/.test(onMap)) problems.push("the city map says nothing of the next buses: " + onMap);
}

// The real sun after dark (light.mjs, night.mjs): a link with a date and a time brings night, with the street lamps lit,
// and the clock in Time and weather goes back to the usual light.
async function atNight(page, problems, place) {
  await page.goto("about:blank");
  await page.goto(`${origin}/walk/?date=2026-12-21&time=21:30#${place}`);
  await page.waitForFunction(() => window.cvilleWalk?.ready && cvilleWalk.stats().settled && document.querySelector("#cover").hidden, null, {timeout: 90000 * SLOW, polling: 500});
  await page.waitForTimeout(1000);
  await page.screenshot({path: join(options.out, `night-${options.size}.jpg`), type: "jpeg", quality: 80});
  const see = () => page.evaluate(() => {
    let lamps = 0;
    cvilleWalk.scene.traverse(o => o.name === "lit lanterns" && o.material.visible && lamps++);
    return {light: cvilleWalk.stats().light, lamps, link: cvilleWalk.ctx.link(), said: document.querySelector("#clock").textContent.replace(/\s+/g, " ")};
  });
  const night = await see();
  if (night.light.look !== "time" || !(night.light.altitude < -10) || night.light.shadows || !night.lamps) problems.push("there is no night: " + JSON.stringify(night.light) + ", " + night.lamps + " lit lamps");
  if (!night.link.startsWith("?light=time&date=2026-12-21&time=21:30#")) problems.push("the link loses the date and time: " + night.link);
  if (!/Sunrise 7:2\d am, sunset 4:5\d pm\./.test(night.said) || !/weather, stars and lights are drawn/.test(night.said)) problems.push("the clock says: " + night.said);
  await menu(page, "weather");
  await page.locator("#clockUsual").click();
  await shut(page);
  // The lamps go out on the next frame, which is slow where Chrome draws in software.
  await page.waitForFunction(() => {
    let lit = 0;
    cvilleWalk.scene.traverse(o => o.name === "lit lanterns" && o.material.visible && lit++);
    return !lit;
  }, null, {timeout: 30000 * SLOW, polling: 250}).catch(() => {});
  const day = await see();
  if (day.light.look !== "springAfterRain" || day.lamps) problems.push("Usual light does not bring back the day: " + JSON.stringify(day.light));
  await page.waitForFunction(() => !/light=|date=|time=/.test(location.search), null, {timeout: 5000 * SLOW}).catch(() => problems.push("the usual light stays in the page's address"));
}

// ---------- the page's address: Back, Forward, a reload, and links and jumps with no good heading ----------

async function addressChecks(page, problems) {
  // Open a spot, go to a second one in the same page and choose a light, the proposal and an old map: Back brings all of it back with the first spot,
  // Forward the choices, and a reload keeps them.
  const from = "#1900,-1500,90", to = "#1500,-1800,297", chosen = [1500, -1800, 297, "golden", 1907, "1"], plain = [1900, -1500, 90, "springAfterRain", 0, ""];
  // The address must say what is on the screen, the way the walker faces too, or the next reload turns them.
  const shows = (want, what) => page.waitForFunction(w => {
    const {ctx, modules, ready, stats} = window.cvilleWalk || {}, near = ([x, y, h = 0]) => Math.hypot(x - w[0], y - w[1]) < 2 && Math.abs(h - w[2]) < 1;
    return ready && !modules.then.busy() && near([ctx.state.x, ctx.state.y, ctx.state.heading]) && near(location.hash.slice(1).split(",").map(Number)) && ctx.state.light === w[3] && modules.then.on() === w[4] && (ctx.state.proposal || "") === w[5] && stats().settled;
  }, want, {timeout: 60000 * SLOW, polling: 250}).catch(async () => problems.push(what + ": " + await page.evaluate(() => JSON.stringify([location.search + location.hash, cvilleWalk.ctx.state]))));
  await page.goto(`${origin}/walk/${from}`);
  await shows(plain, `the address ${from} does not open its spot`);
  await page.evaluate(h => (location.hash = h), to);
  await shows([1500, -1800, 297, ...plain.slice(3)], `the address ${to} does not open its spot`);
  await page.evaluate(() => {
    const light = [...document.querySelectorAll("select")].find(s => [...s.options].some(o => o.value === "golden"));
    light.value = "golden";
    light.dispatchEvent(new Event("change", {bubbles: true}));
    document.querySelector("#proposalPlan").click();
    document.querySelector('#then [data-year="1907"]').click();
  });
  await shows(chosen, "the light, the proposal and the old map do not show together");
  await page.waitForFunction(() => ["light=golden", "proposal=1", "then=1907"].every(s => location.search.includes(s)), null, {timeout: 5000 * SLOW}).catch(async () => problems.push("the page's address misses a choice: " + page.url()));
  for (const again of ["", "a second time "]) {
    await page.goBack();
    await shows(plain, `Back ${again}does not bring back the spot and what it showed`);
    await page.goForward();
    await shows(chosen, `Forward ${again}does not bring back the choices`);
  }
  await page.reload();
  await shows(chosen, "a reload loses a choice");
  // A link with no heading faces north, and a jump with none, or a bad one, keeps the way the walker faces.
  await page.evaluate(() => (location.hash = "#1900,-1500"));
  await shows([1900, -1500, 0, ...chosen.slice(3)], "the address #1900,-1500, with no heading, does not open its spot");
  const faced = await page.evaluate(() => {
    const {movement} = cvilleWalk.modules, out = [];
    for (const h of [undefined, null, NaN]) for (const go of ["goTo", "goSpot"]) {
      movement.goTo(1900, -1500, 123);
      movement[go](1900, -1500, h);
      const p = movement.position();
      if (![p.heading, cvilleWalk.ctx.state.heading].every(v => Math.abs(v - 123) < 0.01)) out.push(`${go} with the heading ${h} faces ${p.heading}, ${cvilleWalk.ctx.state.heading}`);
    }
    return out;
  });
  problems.push(...faced);
}

// ---------- the first screen (screen/screen.mjs), with a mouse and by touch ----------

const PARTS = "#whereButton,#menuButton,.panel,#map,#go,#extras,#hint,#years,#trail,#info,#proposal,#survey,.banner,#backTo,#corner button,.foot";
/** Parts of the screen that lie on one another or go past its edge, and on a phone the buttons under 44 px. */
const overlaps = (page, touch) => page.evaluate(([parts, touch]) => {
  const drawn = e => e.checkVisibility({visibilityProperty: true}) && e.getBoundingClientRect().width > 0, name = e => e.id || e.className || e.textContent.slice(0, 20);
  const all = [...document.querySelectorAll(parts)].filter(drawn).map(e => [name(e), e.getBoundingClientRect()]), bad = [];
  all.forEach(([n, a], k) => {
    if (a.left < -1 || a.top < -1 || a.right > innerWidth + 1 || a.bottom > innerHeight + 1) bad.push(n + " goes past the edge");
    for (const [m, b] of all.slice(k + 1)) if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) bad.push(`${n} and ${m} lie on each other`);
  });
  if (touch) for (const e of document.querySelectorAll("button,summary,select,input:not([type=checkbox])")) {
    const r = e.getBoundingClientRect();
    if (drawn(e) && Math.min(r.width, r.height) < 43.5) bad.push(`${name(e)} is ${Math.round(r.width)} by ${Math.round(r.height)} px`);
  }
  for (const e of document.querySelectorAll(".panel,.cardBody,#years")) if (drawn(e) && e.scrollWidth > e.clientWidth + 1) bad.push(name(e) + " scrolls sideways");
  return bad;
}, [PARTS, touch]);

const settled = page => page.waitForFunction(() => window.cvilleWalk?.ready && cvilleWalk.stats().settled && document.querySelector("#cover").hidden, null, {timeout: 90000 * SLOW, polling: 300});
const aCard = page => page.evaluate(() => {
  const {modules, card} = cvilleWalk, at = modules.movement.position();
  card(modules.buildings.near(at.x, at.y, 300)[0]);
});

// What went wrong, and at which line of this file.
const said = e => e.message.split("\n").slice(0, 3).join(" ") + (/check\.mjs:\d+/.exec(e.stack || "") ? ` (${/check\.mjs:\d+/.exec(e.stack)[0]})` : "");
async function screenChecks(only) {
  for (const [w, h, touch] of [[1440, 900], [1280, 800], [390, 844, true], [844, 390, true], [360, 740, true], [667, 375, true]].filter(([w, h]) => !only || only === `${w}x${h}`)) {
    const size = `${w}x${h}`, {page, problems} = await open(touch);
    await sparing(page);
    const press = selector => { const e = page.locator(selector).first(); return touch ? e.tap() : e.click(); };
    const visit = async link => {
      await page.goto("about:blank");
      await page.goto(`${origin}/walk/${link}`);
      await settled(page);
      await page.waitForTimeout(400);
    };
    const clear = async what => problems.push(...(await overlaps(page, touch)).map(b => `${what}: ${b}`));
    const line = async name => { await press("#menuButton"); await press(`#menuList [data-panel="${name}"], #menuList #${name}`); await page.waitForTimeout(300); };
    const wait = (fn, arg) => page.waitForFunction(fn, arg, {timeout: 30000 * SLOW, polling: 100});
    const need = async (what, test) => { if (!await test.catch(() => false)) problems.push(what); };
    const is = (fn, arg) => page.evaluate(fn, arg);
    const shot = async name => await is(() => drawCity()) || page.screenshot({path: join(options.out, `screen-${name}-${size}.jpg`), type: "jpeg", quality: 80});
    await page.setViewportSize({width: w, height: h});
    try {
      // At rest: five controls and the credits. The hint shows on a first visit, goes at the first touch and stays away.
      await visit("#downtown-mall");
      const shown = await is(() => [...document.querySelectorAll("button,a,input,select,summary")].filter(e => e.checkVisibility({visibilityProperty: true}) && e.getBoundingClientRect().width).map(e => e.id || e.textContent));
      if (shown.sort().join() !== "bike,map,menuButton,walk,whereButton,© OpenStreetMap contributors") problems.push("at rest the screen shows " + shown);
      if (!/Drag to look around/.test(await page.locator("#hint").innerText())) problems.push("no hint on a first visit");
      await clear("at rest, with the hint");
      await shot("rest");
      await (touch ? page.touchscreen.tap(w / 2, 90) : page.mouse.click(w / 2, 90));
      await shut(page);
      if (await page.locator("#hint").isVisible()) problems.push("the hint stays after the first touch");

      // Every panel: it has a name, takes the keyboard, closes with Escape, and gives the keyboard back. Nothing lies on it.
      for (const [opener, panel] of [["whereButton", "where"], ["menuButton", "menu"], ...["weather", "real", "share", "settings"].map(p => ["menuButton", p])]) {
        if (panel === opener.replace("Button", "")) await press("#" + opener);
        else await line(panel);
        await page.waitForTimeout(200);
        await clear("the panel " + panel);
        const got = await is(id => { const p = document.getElementById(id); return {in: p.contains(document.activeElement), name: p.getAttribute("aria-label") || document.getElementById(p.getAttribute("aria-labelledby"))?.textContent, role: p.getAttribute("role")}; }, panel);
        if (!got.in || !got.name || got.role !== "dialog") problems.push(`the panel ${panel} has no name or does not take the keyboard: ${JSON.stringify(got)}`);
        await page.keyboard.press("Escape");
        if (await page.locator("#" + panel).isVisible() || await is(() => document.activeElement.id) !== opener) problems.push(`Escape does not close ${panel} and give the keyboard back to ${opener}`);
      }
      // At the end of a street Turn around makes the row of Walk wider. On a small phone held sideways it must not reach under a panel.
      if (touch && w > h) {
        for (const [W, H] of [[667, 375], [568, 320]]) {
          await page.setViewportSize({width: W, height: H});
          for (const opener of ["whereButton", "menuButton"]) {
            await is(() => cvilleWalk.ctx.emit("end"));
            await wait(() => !document.querySelector("#turnBack").hidden);
            await press("#" + opener);
            await page.waitForTimeout(300);
            await clear(`${opener} at the end of a street, ${W}x${H}`);
            await page.keyboard.press("Escape");
          }
        }
        await page.setViewportSize({width: w, height: h});
        await visit("#downtown-mall");
      }
      await line("real");
      await press('#real [data-panel="sources-panel"]');
      if (!await page.locator("#sources-panel").isVisible()) problems.push("the sources are not one tap inside What is real?");
      await shut(page);

      // The eight things most visitors come to do. 1: go to a place by its name.
      const at = () => is(() => ({...cvilleWalk.ctx.state}));
      await press("#whereButton");
      await press('#placeList [data-key="rotunda"]');
      await settled(page);
      await need("the list of places does not lead to the Rotunda", at().then(a => Math.hypot(a.x + 4061, a.y + 347) < 700));
      // 2: find an address, with one answer and with many. The tap lands on the first answer.
      for (const words of ["Main", "215 E Main"]) {
        const was = await at();
        await press("#whereButton");
        await page.locator("#search").fill(words);
        await wait(() => document.querySelector("#results button"));
        await page.waitForTimeout(500);
        if (await page.locator("#whereList").isVisible()) problems.push("the list of places stays under the answers");
        await clear(`the answers to "${words}"`);
        await press("#results button");
        await need(`a tap on the first answer to "${words}" does not open it`, wait(a => Math.hypot(cvilleWalk.ctx.state.x - a.x, cvilleWalk.ctx.state.y - a.y) > 500, was).then(() => is(() => !document.querySelector(".panel:not([hidden])"))));
      }
      // 3: read about a building. The card's close button stays while the card scrolls, and the card has both ways out.
      await visit("#downtown-mall");
      await need("a tap on a building opens no card", (async () => {
        for (const [u, v] of [[0.85, 0.35], [0.8, 0.3], [0.7, 0.42], [0.1, 0.4], [0.6, 0.4], [0.5, 0.38], [0.65, 0.35], [0.75, 0.25], [0.9, 0.25], [0.55, 0.42]]) {
          await (touch ? page.touchscreen.tap(w * u, h * v) : page.mouse.click(w * u, h * v));
          await page.waitForTimeout(500);
          if (await is(() => !document.querySelector("#info").hidden && cvilleWalk.ctx.W.selected?.row !== undefined)) return true;
        }
      })());
      await aCard(page);
      await page.waitForTimeout(500);
      await clear("a building's card");
      await shot("card");
      await is(() => { const b = document.querySelector(".cardBody"); b.scrollTop = b.scrollHeight; });
      const foot = await is(() => ["#info .close", "#info .spotted", "#info .photo"].filter(q => { const e = document.querySelector(q), r = e.getBoundingClientRect(), hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !e.contains(hit); }));
      if (foot.length) problems.push("at the end of a card, out of sight: " + foot);
      // 8 (with the card open): report a mistake. The report carries the building's record.
      await press("#info .spotted");
      if (!/Card: .*(Structure: |GPIN: |parcel: )/.test(await is(() => new URL(document.querySelector("#reportIssue").href).searchParams.get("where")))) problems.push("a report from a card does not name the building's record");
      await press("#reportClose");
      await press("#info .close");
      // 4: walk, run, stop, and turn at a corner.
      await press("#walk");
      await wait(() => cvilleWalk.modules.movement.walking());
      await clear("while walking");
      await press("#paceRun");
      if (await is(() => cvilleWalk.modules.movement.pace()) !== 2) problems.push("Run does not run");
      const from = await is(() => cvilleWalk.modules.movement.position());
      await wait(a => { const p = cvilleWalk.modules.movement.position(); return Math.hypot(p.x - a.x, p.y - a.y) > 2; }, from);
      // A frame walks a tenth of a second at most, so a computer that needs seconds for one takes minutes to the corner. Steps go most of the way.
      await is(() => { const mv = cvilleWalk.modules.movement; for (let k = 0; k < 200 && !mv.corner(70).length; k++) mv.stepBy(8); });
      await press("#walk");
      await wait(() => document.querySelectorAll("#corner button").length > 1);
      await clear("at a corner");
      await shot("corner");
      await press("#walk");
      await need("no Turn around at a corner", wait(() => !document.querySelector("#turnBack").hidden).then(() => true));
      await clear("standing at a corner");
      // It turns the walker round, here and not after the turn: there the button goes with the next few frames, which take seconds on a slow machine.
      const way = await is(() => cvilleWalk.modules.movement.position().yaw);
      await press("#turnBack");
      await need("Turn around does not turn", wait(y => Math.cos(cvilleWalk.modules.movement.position().yaw - y) < -0.9, way).then(() => true));
      await is(() => cvilleWalk.modules.movement.reverse());
      await wait(() => document.querySelectorAll("#corner button").length > 1);
      const side = page.locator("#corner .right button, #corner .side:first-child button").first(), name = (await side.getAttribute("aria-label")).replace(/^\w+: |, toward.*/g, "");
      await (touch ? side.tap() : side.click());
      await need(`a tap on ${name} at the corner does not turn into it`, wait(n => cvilleWalk.modules.movement.street() === n, name).then(() => is(() => !cvilleWalk.modules.movement.walking())));
      await page.waitForTimeout(500);
      // 5: see it from above, and come back.
      await line("above");
      await need("See it from above does not show the way back", wait(() => cvilleWalk.ctx.state.view === "roof" && [...document.querySelectorAll(".banner")].some(b => !b.hidden && b.textContent === "Back to the street")).then(() => true));
      await clear("from above");
      await press(".banner:not([hidden])");
      if ((await at()).view !== "street") problems.push("Back to the street does not come back");
      // 6: another year, with a card open too, and back to today.
      await visit("#downtown-mall");
      await line("past");
      await wait(() => !document.querySelector("#then").hidden && !document.querySelector('#then [data-year="1907"]').hidden);
      await clear("Go back in time");
      await press('#then [data-year="1907"]');
      await wait(() => cvilleWalk.modules.then.on() === 1907 && cvilleWalk.stats().settled);
      await clear("Go back in time, in 1907");
      await shot("1907");
      await aCard(page);
      await page.waitForTimeout(600);
      await clear("a card in 1907");
      await need("a card covers the way back to today", wait(() => { const on = e => e?.checkVisibility() && (r => e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)))(e.getBoundingClientRect()); return on(document.querySelector('#then [data-year="0"]')) || [...document.querySelectorAll(".banner")].some(b => /Back to today/.test(b.textContent) && on(b)); }).then(() => true));
      await press("#info .close");
      await press('#then [data-year="0"]');
      await wait(() => !cvilleWalk.modules.then.on());
      await press("#yearsClose");
      if (await page.locator("#years").isVisible()) problems.push("Go back in time does not close");
      // 7: share this spot, and only what is on record.
      await line("share");
      if (!await page.locator("#share .photo").isVisible()) problems.push("Share this spot has no Street photo");
      await shut(page);
      await line("real");
      await press("#records");
      if ((await at()).mode !== "geometry") problems.push("the switch in What is real? does not show only records");
      await press("#records");
      await shut(page);

      // The Rivanna Trail's card stays in reach with the years open.
      await visit("#rivanna-trail");
      await clear("on the trail");
      await line("past");
      await clear("on the trail, with the years open");
      if (!await page.locator("#trailNext").isVisible()) problems.push("the years hide the trail's card");
      await press("#yearsClose");
      // Old links open what they always did.
      if (!process.env.CI) for (const [link, what, test] of [["?view=roof#downtown-mall", "from above", () => cvilleWalk.ctx.state.view === "roof"], ["?year=1922#belmont", "in 1922", () => cvilleWalk.modules.time.year() === 1922],
        ["?then=1907#downtown-mall", "in 1907", () => cvilleWalk.modules.then.on() === 1907], ["?proposal=1#940.0,-1560.0,140", "with the proposal", () => document.querySelector("#proposal").checkVisibility()],
        ["?survey=1#downtown-mall", "with the sidewalk survey", () => document.querySelector("#survey").checkVisibility()]]) {
        await visit(link);
        await wait(test).catch(() => problems.push(`the link ${link} does not open ${what}`));
        await clear("the link " + link);
      }
      await shot("survey");
    } catch (e) {
      problems.push(said(e));
      await shot("failed");
    }
    await report("the first screen at " + size, page, problems);
  }
}

// By keyboard (from Open Belmont): cards and dialogs give the focus back, the walk says where you are, and letter keys can be turned off.
async function keyboardChecks(page, problems, visit) {
  await visit("#downtown-mall");
  const focused = () => page.evaluate(() => document.activeElement.id || document.activeElement.tagName);
  const press = async (selector, key = "Enter") => {
    await page.locator(selector).focus();
    await page.keyboard.press(key);
    await page.waitForTimeout(200);
  };
  const back = async (what, want) => {
    const got = await focused();
    if (got !== want) problems.push(`after ${what}, the keyboard is on ${got}, not ${want}`);
  };
  // The first Tab lands on the view, which shows it: a line all round, with nothing over it.
  await page.keyboard.press("Tab");
  const ring = await page.evaluate(() => { const s = getComputedStyle(document.body, "::after"); return [document.activeElement.id, s.content, s.borderTopWidth, s.position].join(); });
  if (ring !== 'scene,"",4px,fixed') problems.push("the first Tab shows no focus on the view: " + ring);
  await page.evaluate(() => drawCity());
  await page.screenshot({path: join(options.out, "keyboard-first.jpg"), type: "jpeg", quality: 80});
  // Each thing that can be pressed has a name for a screen reader.
  const named = async what => {
    const cdp = await page.context().newCDPSession(page), {nodes} = await cdp.send("Accessibility.getFullAXTree");
    for (const n of nodes.filter(n => !n.ignored && /^(button|link|textbox|searchbox|checkbox|combobox|slider|switch|option|application|dialog|DisclosureTriangle)$/.test(n.role?.value) && !String(n.name?.value || "").trim())) {
      const {node} = await cdp.send("DOM.describeNode", {backendNodeId: n.backendDOMNodeId});
      problems.push(`${what}: a ${n.role.value} has no name: <${node.localName} ${(node.attributes || []).join(" ").slice(0, 80)}>`);
    }
    await cdp.detach();
  };
  const scene = await page.evaluate(() => cvilleWalk.ctx.renderer.domElement.id || "CANVAS"), view = scene === "CANVAS" ? "canvas:not(#overview)" : "#" + scene;
  await press("#map");
  await named("the city map");
  await page.keyboard.press("Escape");
  await back("the city map", "map");
  for (const id of ["openTravel", "reportOpen"]) {
    await press("#menuButton");
    await named("the Menu");
    await press("#" + id);
    await named(id);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(200);
    await back(id, "menuButton");
  }
  for (const id of ["where", "settings", "weather", "real"]) {
    await press(id === "where" ? "#whereButton" : "#menuButton");
    if (id !== "where") await press(`#menuList [data-panel=${id}]`);
    await named(id);
    await page.keyboard.press("Escape");
  }
  // Enter on the view reads the building ahead. Its card takes the keyboard, and closing it gives it back.
  await press(view);
  await back("Enter on the view", "info");
  await named("a building's card");
  // A key counts only when a frame is drawn while it is down, and a machine without a graphics card may draw one a second.
  const frames = n => page.evaluate(n => new Promise(done => { const next = () => (n-- ? requestAnimationFrame(next) : done()); next(); }), n);
  await page.keyboard.down("ArrowDown");
  await frames(5);
  await page.keyboard.up("ArrowDown");
  await frames(2);
  if (!await page.locator("#info").isVisible()) problems.push("an arrow key in the card walked and closed it");
  // End goes to the foot of a long card, and Home back to its head.
  const foot = await page.evaluate(() => { const b = document.querySelector("#info .cardBody"); return b.scrollHeight - b.clientHeight; }), down = () => page.evaluate(() => document.querySelector("#info .cardBody").scrollTop);
  await page.keyboard.press("End");
  if (foot > 20 && await down() < foot - 2) problems.push("End does not go to the foot of the card");
  await page.keyboard.press("Home");
  if (await down() > 0) problems.push("Home does not go to the head of the card");
  await press("#info .close");
  await back("closing the card", scene);
  // What a key changes is said aloud, and the keyboard is on the thing that the next key is for.
  const says = (what, text) => page.waitForFunction(t => document.querySelector("#announce").textContent.includes(t), text, {timeout: 20000 * SLOW}).catch(() => problems.push(`${what} is not said aloud: "${text}"`));
  if (await page.evaluate(() => cvilleWalk.ctx.renderer.domElement.getAttribute("role")) !== "application") problems.push("a screen reader keeps the walking keys to itself: the view is no application");
  await press("#walk");
  await says("Walk", "Walking on ");
  await press("#walk");
  await says("Stop", "Stopped.");
  await press("#menuButton");
  await press("#above");
  await back("See it from above", scene);
  await says("the view from above", "You look down from above.");
  const eye = () => page.evaluate(() => { const c = cvilleWalk.ctx.camera; return [c.position.y, c.rotation.x]; });
  const holds = async (key, what, k, sign) => {
    const was = (await eye())[k];
    await page.keyboard.down(key);
    await frames(5);
    await page.keyboard.up(key);
    await frames(2);
    if (((await eye())[k] - was) * sign <= 0.01) problems.push(`${key} does not ${what}`);
  };
  await frames(3);
  await holds("+", "come nearer from above", 0, -1);
  await holds("-", "go farther from above", 0, 1);
  await holds("PageDown", "look more steeply down from above", 1, -1);
  await page.evaluate(() => cvilleWalk.modules.movement.setView("street"));
  await says("the way back down", "You are back on the street.");
  await frames(3);
  await holds("PageUp", "look up", 1, 1);
  await holds("PageDown", "look down", 1, -1);
  await press("#menuButton");
  await press("#homes");
  if (!await page.evaluate(() => document.querySelector("#findHomes").contains(document.activeElement))) problems.push("Find homes leaves the keyboard on " + await focused());
  for (let i = 0; i < 3 && await page.locator("#cityMap").isVisible(); i++) await page.keyboard.press("Escape");
  // A place found and chosen with the keys opens its card, and the keyboard is on it.
  await press("#whereButton");
  await page.locator("#search").fill("Paramount");
  await page.waitForFunction(() => document.querySelector("#search").getAttribute("aria-activedescendant"), null, {timeout: 15000 * SLOW}).catch(() => problems.push("no answer for the Paramount"));
  await page.keyboard.press("Enter");
  await page.waitForTimeout(300);
  await back("choosing an answer", "info");
  await page.keyboard.press("Escape");
  await press("#whereButton");
  await page.locator("#search").fill("Main");
  await page.waitForFunction(() => document.querySelector("#search").getAttribute("aria-activedescendant") && /result/.test(document.querySelector("#announce").textContent), null, {timeout: 15000 * SLOW}).catch(() => problems.push("the answers are not told to a screen reader"));
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.evaluate(() => cvilleWalk.modules.movement.goPlace(-3339, -487, 0));
  await page.waitForFunction(() => /The Corner/.test(document.querySelector("#announce").textContent), null, {timeout: 30000 * SLOW}).catch(() => problems.push("a move to the Corner is not announced"));
  // Letter keys off: M opens no map and W walks nowhere.
  await page.evaluate(() => document.querySelector("#letters").click());
  await page.locator(view).focus();
  const at = () => page.evaluate(() => JSON.stringify(cvilleWalk.modules.movement.position())), from = await at();
  await page.keyboard.press("m");
  await page.keyboard.down("w");
  await frames(5);
  await page.keyboard.up("w");
  if (await page.locator("#cityMap").isVisible() || await at() !== from) problems.push("letter keys still act when turned off");
  await page.evaluate(() => document.querySelector("#letters").click());
  await page.keyboard.down("w");
  await page.waitForFunction(from => JSON.stringify(cvilleWalk.modules.movement.position()) !== from, from, {timeout: 15000 * SLOW}).catch(() => problems.push("W does not walk"));
  await page.keyboard.up("w");
  // The extra walking buttons, and the end of a street: its note goes with a jump.
  await page.evaluate(() => document.querySelector("#extrasSwitch").click());
  const over = await overlaps(page);
  if (over.length || !await page.locator("#extras").isVisible()) problems.push("the extra walking buttons: " + (over.join(", ") || "not there"));
  await page.evaluate(() => document.querySelector("#extrasSwitch").click());
  await page.evaluate(() => { cvilleWalk.ctx.emit("notice", "End of this street. Press Turn around."); });
  await page.evaluate(() => cvilleWalk.modules.movement.goPlace(2591, -2218, 0));
  await page.waitForTimeout(300);
  if (await page.locator("#notice").isVisible() && /End of this street/.test(await page.locator("#notice").innerText())) problems.push("End of this street stays after a jump");
}

// ---------- the drone ----------

/** What the drone and the jet pack have in common (cockpit.mjs): the card with its buttons, the keys while a panel is open, and random flights. */
function cockpitChecks(page, problems, size, kind, id) {
  const touch = size.width < 600;
  const wait = (what, test, arg) => page.waitForFunction(test, arg, {timeout: 60000 * SLOW, polling: 200}).catch(async () => problems.push(what + ": " + await page.evaluate(kind => JSON.stringify(cvilleWalk.modules.flight[kind]()?.state() || null), kind)));
  // Whatever words the buttons show, none leaves the card or the screen, is cut, or lies under a pad or anything else, at four sizes.
  const bare = () => page.evaluate(([parts, id]) => {
    const all = [...document.querySelectorAll(parts + `,#${id} :is(button,p,output),#${id}Pads :is(div,button),#notice`)].filter(e => e.checkVisibility() && e.offsetWidth), R = e => e.getBoundingClientRect(), name = e => e.id || e.dataset.stick || e.dataset.lift || e.className || e.tagName, bad = [], card = R(document.querySelector("#" + id));
    all.forEach((e, k) => {
      const a = R(e), inside = e.closest("#" + id);
      if (a.left < -1 || a.top < -1 || a.right > innerWidth + 1 || a.bottom > innerHeight + 1 || (inside && (a.right > card.right || a.bottom > card.bottom))) bad.push(name(e) + " leaves the card or the screen");
      if (inside && (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1)) bad.push(name(e) + " is cut");
      if (e.matches(`#${id} button,#${id}Pads :is(div,button)`) && Math.min(a.width, a.height) < 43.5) bad.push(name(e) + " is too small");
      for (const f of all.slice(k + 1)) if (!e.contains(f) && !f.contains(e)) {
        const b = R(f);
        if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) bad.push(`${name(e)} and ${name(f)} lie on each other`);
      }
    });
    return bad;
  }, [PARTS, id]);
  // The pads stand over the credits by their real height, which the page measures before it paints. On a slow machine this script can look sooner than that.
  const settle = async w => {
    await wait("the pads do not stand over the credits at a width of " + w, w => innerWidth === w && parseFloat(document.documentElement.style.getPropertyValue("--foot")) === document.querySelector(".foot").offsetHeight, w);
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  };
  // `parts` are the buttons and numbers by the end of their id, and the longest thing each says. The first two come with `words`.
  const fits = async (words, [one, two] = ["Land", "Eye"], numbers = [["High", "400"], ["Fast", "42"]]) => {
    const sizes = touch ? [[430, 932], [390, 844], [844, 390], [667, 375], [375, 667], [568, 320], [320, 568]] : [[1280, 720], [1024, 768], [700, 800], [1000, 500], [1240, 600]];
    for (const [w, h] of sizes) {
      await page.setViewportSize({width: w, height: h});
      await settle(w);
      // A long name of a street, under the round map.
      const sign = name => page.evaluate(name => { const v = document.querySelector("#vicinity"); v.innerHTML = `<b>${name}</b><small>Albemarle High School</small>`; const b = v.firstChild; return b.scrollHeight > b.clientHeight + 2 || b.scrollWidth > b.clientWidth + 1; }, name);
      if (await sign("Heather Heyer Way")) problems.push(`the name of a street is cut at ${w}x${h} (${kind})`);
      await sign("Near Martin Luther King Jr Blvd");
      // On a small phone the words about the pads stand in the place of the buttons, so the card is looked at with them and without.
      for (const told of touch ? [true, false] : [false]) for (const [land, eye] of words) {
        if (touch) await page.evaluate(([id, told]) => document.getElementById(id + "Help").hidden === told && document.getElementById(id + "How").click(), [id, told]);
        await page.waitForTimeout(100);
        await page.evaluate(([id, all]) => {
          for (const [name, text] of all) document.getElementById(id + name).textContent = text;
        }, [id, [[one, land], [two, eye], ...numbers]]);
        const bad = await bare();
        if (bad.length) problems.push(`the buttons of the ${kind} at ${w}x${h} (${told ? "with the words about the pads" : land}): ${bad.join(", ")}`);
        const card = await page.evaluate(id => { const e = document.getElementById(id); return [e.offsetHeight, e.querySelector(".acts").checkVisibility(), e.querySelector(".help").checkVisibility()]; }, id);
        const small = touch && (w < 390 || h < 390);
        if (small && told === card[1]) problems.push(`the words of the ${kind} at ${w}x${h} do not take the place of the buttons`);
        if (small && card[0] > 125) problems.push(`the card of the ${kind} at ${w}x${h} is ${card[0]} px high`);
        if (!touch && (card[2] || !card[1])) problems.push(`with a mouse the card of the ${kind} at ${w}x${h} shows the words about the pads, or no buttons`);
      }
      // With larger letters, as on some phones, the credits take more lines. All of it moves up, and the link in the credits still works.
      // What a notice says for a few seconds may lie on the card then.
      await page.evaluate(() => { document.querySelector(".foot").style.fontSize = "18px"; document.querySelector("#notice").hidden = true; });
      await settle(w);
      const bad = await bare();
      if (!await page.evaluate(() => { const a = document.querySelector(".foot a").getBoundingClientRect(); return document.elementFromPoint(a.left + a.width / 2, a.top + a.height / 2)?.closest(".foot a"); })) bad.push("the link in the credits is covered");
      if (bad.length) problems.push(`the buttons of the ${kind} at ${w}x${h} with large credits: ${bad.join(", ")}`);
      await page.evaluate(() => { document.querySelector(".foot").style.fontSize = ""; });
    }
    if (touch) {
      // Somebody who uses only one pad gets the buttons too, some seconds later.
      await page.evaluate(id => document.getElementById(id + "Help").hidden && document.getElementById(id + "How").click(), id);
      const b = await page.locator(`#${id}Pads > div`).first().boundingBox();
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
      await page.mouse.down();
      await pass(page);
      await page.mouse.up();
      await wait(`one pad of the ${kind} was used, and the buttons stay away`, id => document.querySelector(`#${id} .acts`).checkVisibility(), id);
    }
    await page.setViewportSize(size);
    if (touch) await page.evaluate(id => document.getElementById(id + "Help").hidden && document.getElementById(id + "How").click(), id); // as at the start
  };
  // The compass: it says and shows the way the picture looks, and a press turns to north. `key`: what the flyer calls its heading.
  const compass = async key => {
    const north = `#${id}Pads .north`, face = deg => page.evaluate(([kind, key, a]) => { const d = cvilleWalk.modules.flight[kind](); d.put({...d.state(), [key]: a}); }, [kind, key, deg * Math.PI / 180]);
    const says = (words, name) => wait(`the compass does not say "${words}" and "${name}"`, ([q, words, name]) => { const b = document.querySelector(q); return b.innerText.trim().endsWith(words) && b.getAttribute("aria-label").includes(name); }, [north, words, name]);
    for (const [deg, words, name] of [[45, "Facing NE", "Facing north-east"], [180, "Facing S", "Facing south."], [262, "Facing W", "Facing west."]]) {
      await face(deg);
      await says(words, name);
    }
    // The dial is turned back by the heading, so N on it points to the north, and W stands on the horizon just right of the middle.
    const [dial, west] = await page.evaluate(q => [document.querySelector(q + " svg g").getAttribute("transform"), [...document.querySelectorAll("#skyNames:not([hidden]) i:not([hidden])")].map(e => e.textContent).join()], north);
    const off = ((Number(/-?[\d.]+/.exec(dial)[0]) + 262) % 360 + 360) % 360;
    if (Math.min(off, 360 - off) > 1) problems.push(`the dial of the ${kind} is off by ${off} degrees`);
    if (west && west !== "W") problems.push(`facing west, the ${kind} shows ${west} on the horizon`);
    for (const reducedMotion of ["reduce", "no-preference"]) {
      await page.emulateMedia({reducedMotion});
      await face(120);
      await says("Facing SE", "Facing south-east");
      await page.locator(north).click();
      await wait("the compass does not turn to north", ([kind, key]) => Math.abs(Math.sin(cvilleWalk.modules.flight[kind]().state()[key])) < 0.03 && Math.cos(cvilleWalk.modules.flight[kind]().state()[key]) > 0, [kind, key]);
      await says("Facing N", "Facing north.");
    }
    await page.emulateMedia({reducedMotion: null});
  };
  // The same keys and pads for both (flykeys.mjs): up, down, ahead, round, and fast after two seconds ahead. `slow`: ft a second at most before that.
  const hands = async slow => {
    const press = (name, on, far = 4) => touch ? page.evaluate(([id, name, on, far]) => {
      const pad = document.querySelector(`#${id}Pads ${name === "ahead" ? "[data-stick]" : `[data-lift=${name}]`}`), b = pad.getBoundingClientRect(), send = (type, y) => pad.dispatchEvent(new PointerEvent(type, {pointerId: 7, pointerType: "touch", bubbles: true, cancelable: true, clientX: b.left + b.width / 2, clientY: y}));
      pad.setPointerCapture = () => {};
      if (on) send("pointerdown", b.top + b.height / 2), name === "ahead" && send("pointermove", b.top + far);
      else send("pointerup", b.top + far);
    }, [id, name, on, far]) : page.keyboard[on ? "down" : "up"]({up: "Space", down: "q", ahead: "w"}[name]);
    const state = () => page.evaluate(kind => cvilleWalk.modules.flight[kind]().state(), kind), over = ([kind, ft]) => { const s = cvilleWalk.modules.flight[kind]().state(); return s.z - cvilleWalk.ctx.data.terrain.surface(s.x, s.y) > ft; };
    const still = kind => { const s = cvilleWalk.modules.flight[kind]().state(); return !s.landed && Math.hypot(s.vx, s.vy, s.vz) < 0.3; };
    await press("up", true);
    await wait(`the ${kind} does not climb`, over, [kind, 90]);
    await press("up", false);
    await wait(`the ${kind} does not hover`, still, kind);
    let was = await state();
    await press("down", true);
    await wait(`the ${kind} does not sink`, ([kind, z]) => cvilleWalk.modules.flight[kind]().state().z < z - 8, [kind, was.z]);
    await press("down", false);
    await wait(`the ${kind} does not hover again`, still, kind);
    // High over the roofs, the round pad well forward but not at its edge: slow at first, and fast by itself.
    await page.evaluate(kind => { const d = cvilleWalk.modules.flight[kind](), s = d.state(); d.put({x: s.x, y: s.y, z: cvilleWalk.ctx.data.terrain.surface(s.x, s.y) + 250}); }, kind);
    was = await state();
    await press("ahead", true, touch ? (await page.locator(`#${id}Pads [data-stick]`).boundingBox()).height * 0.17 : 4);
    await wait(`the ${kind} does not fly ahead`, ([kind, x, y]) => { const s = cvilleWalk.modules.flight[kind]().state(); return Math.hypot(s.x - x, s.y - y) > 12; }, [kind, was.x, was.y]);
    const first = await state();
    if (Math.hypot(first.vx, first.vy) > slow + 1) problems.push(`a short push makes the ${kind} fast: ${Math.hypot(first.vx, first.vy)}`);
    await wait(`the ${kind} does not get fast by itself`, ([kind, v]) => { const s = cvilleWalk.modules.flight[kind]().state(); return Math.hypot(s.vx, s.vy) > v; }, [kind, slow * 1.5]);
    await press("ahead", false);
    await wait(`the ${kind} does not stop`, still, kind);
    const now = await state();
    if (Math.hypot(now.x - was.x, now.y - was.y) < 60) problems.push(`the ${kind} went nowhere`);
    if (touch) {
      // The words about the pads: gone once each was used, and back with a tap.
      const shown = () => page.evaluate(id => !document.getElementById(id + "Help").hidden, id), gone = !await shown();
      await page.evaluate(id => document.getElementById(id + "How").click(), id);
      if (!gone || !await shown()) problems.push(`the words about the pads of the ${kind} do not go and come back`);
      return;
    }
    // The pad and the button work with a mouse too. At its edge the pad is fast at once.
    const pad = await page.locator(`#${id}Pads [data-stick]`).boundingBox(), up = await page.locator(`#${id}Pads [data-lift=up]`).boundingBox();
    await page.mouse.move(pad.x + pad.width / 2, pad.y + pad.height / 2);
    await page.mouse.down();
    await page.mouse.move(pad.x + pad.width / 2, pad.y + 3);
    if (!await page.evaluate(kind => cvilleWalk.modules.flight[kind]().pads.stick?.fast, kind)) problems.push("the edge of a pad is not fast");
    await page.mouse.up();
    await page.mouse.move(up.x + up.width / 2, up.y + up.height / 2);
    await page.mouse.down();
    await wait(`Up does not lift the ${kind} with a mouse`, ([kind, z]) => cvilleWalk.modules.flight[kind]().state().z > z + 20, [kind, now.z]);
    await page.mouse.up();
    for (const [key, way, sign] of [["ArrowLeft", "turn", -1], ["ArrowRight", "turn", 1], ["a", "side", -1], ["d", "side", 1], ["s", "ahead", -1]]) {
      await wait(`the ${kind} does not hover before ${key}`, still, kind);
      const s = await state(), a = s.yaw ?? s.heading;
      await page.keyboard.down(key);
      await wait(`${key} does not move the ${kind}`, ([kind, s, a, way, sign]) => {
        const d = cvilleWalk.modules.flight[kind]().state(), dx = d.x - s.x, dy = d.y - s.y;
        return sign * (way === "turn" ? (d.yaw ?? d.heading) - a : way === "side" ? dx * Math.cos(a) - dy * Math.sin(a) : dx * Math.sin(a) + dy * Math.cos(a)) > (way === "turn" ? 0.1 : 3);
      }, [kind, s, a, way, sign]);
      await page.keyboard.up(key);
    }
  };
  // The round map: it follows the flight, its arrow says what the compass says, it shows more from higher up, and it opens the city map and comes back.
  const roundMap = async () => {
    const car = kind === "car"; // it stays on the ground, its map keeps one size, and Space is its handbrake
    const place = (up, a) => page.evaluate(([kind, up, a]) => { const d = cvilleWalk.modules.flight[kind](), s = d.state(); d.put({x: s.x, y: s.y, z: cvilleWalk.ctx.data.terrain.surface(s.x, s.y) + up, yaw: a, heading: a}); }, [kind, up, a]);
    const feet = [];
    if (car) {
      await page.evaluate(() => cvilleWalk.modules.flight.car().put({h: 1}));
      await wait("the round map does not follow the car", () => { const s = cvilleWalk.modules.flight.car().state(), v = cvilleWalk.modules.ui.roundMap().view(); return Math.hypot(v.x - s.x, v.y - s.y) < 3 && Math.cos(v.yaw - s.h) > 0.99; });
    } else for (const up of [60, 350]) {
      await place(up, 1);
      await wait(`the round map does not follow the ${kind}`, ([kind, id, up]) => {
        const s = cvilleWalk.modules.flight[kind]().state(), v = cvilleWalk.modules.ui.roundMap().view(), dial = Number(/-?[\d.]+/.exec(document.querySelector(`#${id}Pads .north svg g`).getAttribute("transform"))[0]);
        return Math.hypot(v.x - s.x, v.y - s.y) < 3 && Math.cos(v.yaw + dial * Math.PI / 180) > 0.999 && Math.abs(v.feet - 1400 - 5 * up) < 150;
      }, [kind, id, up]);
      feet.push(await page.evaluate(() => cvilleWalk.modules.ui.roundMap().view().feet));
    }
    if (!car && !(feet[1] > feet[0] * 1.5)) problems.push("the round map shows no more from higher up: " + feet);
    const ink = await page.evaluate(() => { const c = document.querySelector("#overview"), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data, seen = new Set(); for (let k = 0; k < d.length; k += 4) seen.add(d[k] >> 4 << 8 | d[k + 1] >> 4 << 4 | d[k + 2] >> 4); return seen.size; });
    if (ink < 8 || !await page.locator("#map").isVisible() || !(await page.locator("#vicinity").innerText()).trim()) problems.push(`the round map is empty or hidden for the ${kind}: ${ink} colours`);
    await page.locator("#map").click({position: {x: 30, y: 30}});
    await wait("the round map does not open the city map", () => cvilleWalk.modules.ui.cityMap().isOpen());
    const was = await page.evaluate(kind => cvilleWalk.modules.flight[kind]().state(), kind);
    await page.keyboard.press("Escape");
    await wait("the city map does not close", () => !cvilleWalk.modules.ui.cityMap().isOpen());
    await pass(page);
    const now = await page.evaluate(kind => cvilleWalk.modules.flight[kind]().state(), kind);
    if (!now || Math.hypot(now.x - was.x, now.y - was.y, now.z - was.z) > 3) problems.push(`the ${kind} does not wait behind the city map`);
    if (touch) return;
    // Space climbs after the city map was closed with Escape or with a click on its ×, and where a screen reader left the keyboard on the round map.
    // It opens the map only for somebody who went to it with Tab.
    const isOpen = () => cvilleWalk.modules.ui.cityMap().isOpen(), close = {Escape: () => page.keyboard.press("Escape"), "×": () => page.locator("#cityClose").click()};
    for (const way of ["Escape", "×", "a screen reader"]) {
      if (close[way]) {
        await page.locator("#map").click({position: {x: 30, y: 30}});
        await wait("the round map does not open the city map", isOpen);
        await close[way]();
        await wait("the city map does not close with " + way, () => !cvilleWalk.modules.ui.cityMap().isOpen());
        await pass(page);
        if (await page.evaluate(() => document.activeElement !== cvilleWalk.ctx.renderer.domElement)) problems.push(`the city map, closed with ${way}, does not give the keyboard back to the view`);
      } else await page.evaluate(() => document.querySelector("#map").focus());
      const {z} = await page.evaluate(kind => cvilleWalk.modules.flight[kind]().state(), kind);
      await page.keyboard.down("Space");
      if (car) await wait("Space is not the handbrake after " + way, () => cvilleWalk.modules.flight.car().held.has("hand"));
      else await wait(`Space does not lift the ${kind} after ${way}`, ([kind, z]) => cvilleWalk.modules.flight[kind]().state().z > z + 5, [kind, z]);
      await page.keyboard.up("Space");
      await pass(page);
      if (await page.evaluate(isOpen)) problems.push(`Space opens the city map again after ${way}`), await page.keyboard.press("Escape");
    }
    await page.evaluate(() => { const all = [...document.querySelectorAll("button, a[href], input, select, summary, [tabindex='0']")].filter(e => e.checkVisibility({visibilityProperty: true}) && !e.disabled), k = all.indexOf(document.querySelector("#map")); all[k + 1].focus(); });
    await page.keyboard.press("Shift+Tab");
    if (await page.evaluate(() => document.activeElement.id !== "map")) problems.push("Shift and Tab do not lead to the round map, so this check shows nothing");
    await page.keyboard.press("Space");
    await wait("Space does not open the round map for somebody who went there with Tab", isOpen);
    await page.keyboard.press("Escape");
    await wait("the city map does not close", () => !cvilleWalk.modules.ui.cityMap().isOpen());
    await page.evaluate(() => cvilleWalk.ctx.renderer.domElement.focus());
    if (!car) await wait(`the ${kind} does not hover after the city map`, kind => { const s = cvilleWalk.modules.flight[kind]().state(); return Math.hypot(s.vx, s.vy, s.vz) < 0.05; }, kind);
  };
  const panels = async () => {
    // With the Menu or the search open the keys are theirs, and the flyer waits in the air.
    for (const button of ["#menuButton", "#whereButton"]) {
      await page.locator(button).click();
      const was = await page.evaluate(kind => cvilleWalk.modules.flight[kind]().state(), kind);
      for (const key of ["ArrowUp", "ArrowDown", "ArrowRight"]) await page.keyboard.down(key);
      await page.waitForTimeout(1200);
      for (const key of ["ArrowUp", "ArrowDown", "ArrowRight"]) await page.keyboard.up(key);
      const far = await page.evaluate(([kind, s]) => { const d = cvilleWalk.modules.flight[kind]().state(); const way = o => o.yaw ?? o.heading ?? o.h; return Math.hypot(d.x - s.x, d.y - s.y, d.z - s.z) + Math.abs(way(d) - way(s)); }, [kind, was]);
      if (far > 0.5) problems.push(`the keys move the ${kind} while ${button} is open: ${far}`);
      await page.keyboard.press("Escape");
      if (touch) continue;
      // Closed with its ×, it does not open again with Space, which is the flyer's.
      await page.locator(button).click();
      await page.locator(".panel:not([hidden]) [data-close]").first().click();
      await page.keyboard.press("Space");
      await pass(page);
      if (await page.evaluate(() => !!document.body.dataset.panel)) problems.push(`Space opens ${button} again after its × (${kind})`), await page.keyboard.press("Escape");
    }
  };
  const tried = async (what, x, y, seed) => {
    await page.evaluate(([kind, x, y]) => cvilleWalk.modules.flight[kind]().put({x, y, z: cvilleWalk.ctx.data.terrain.surface(x, y) + 200}), [kind, x, y]);
    await pass(page, 3);
    await wait("the city below does not load at " + what, kind => { const d = cvilleWalk.modules.flight[kind](), s = d.state(); return cvilleWalk.street() && d.air.covers(s.x, s.y) && d.air.fresh(); }, kind);
    await page.waitForTimeout(500);
    const r = await page.evaluate(flights, {n: 70, seed, kind});
    if (r.steps < 15000 || r.bumps < 50 || r.triangles < (options.mode === "geometry" ? 250 : 500)) problems.push(`the random flights at ${what} show nothing: ${JSON.stringify(r)}`);
    problems.push(...r.faults.slice(0, 3).map(f => `${what}: ${f}`));
  };
  // Along a way, a second of flight for each frame, which is faster than anybody flies. The city below must be there all the way. Only frames in which one
  // flies count towards the 400: a slow machine draws many more while the flyer waits for the city below.
  const route = async (what, points) => {
    const way = await page.evaluate(async ([kind, points]) => {
      const W = cvilleWalk, d = W.modules.flight[kind](), ground = W.ctx.data.terrain.surface, known = new Set(W.manifest.tiles.map(t => t.tile.join("_"))), out = {frames: 0, bare: 0, reached: 0};
      d.put({x: points[0][0], y: points[0][1], z: ground(...points[0]) + 200});
      for (const [x, y] of points.slice(1)) for (let n = 0, since = performance.now(); n < 400 && performance.now() - since < 120000;) {
        await new Promise(requestAnimationFrame);
        let s = d.state();
        if (d.air.covers(s.x, s.y)) n++;
        else out.waits = (out.waits || 0) + 1;
        if (Math.hypot(x - s.x, y - s.y) < 60) { out.reached++; break; }
        out.frames++;
        const key = Math.floor(s.x / 1000) + "_" + Math.floor(s.y / 1000);
        if (known.has(key) && !W.tiles.has(key)) out.bare++;
        for (let k = 0; k < 30 && d.air.covers(s.x, s.y); k++) {
          const to = Math.atan2(x - s.x, y - s.y), up = s.z - ground(s.x, s.y) < 180 ? 1 : 0;
          s = kind === "drone" ? d.fly({...s, yaw: to}, {ahead: 1, climb: up}, 1 / 30) : d.fly({...s, heading: to}, {ahead: 1, lift: up, fast: true}, 1 / 30);
        }
        const {view, home, down, ...craft} = s;
        d.put(craft);
      }
      return out;
    }, [kind, points]);
    if (way.reached < points.length - 1 || way.bare) problems.push(`the flight from ${what}: ${JSON.stringify(way)}`);
  };
  // From the air no window shows a room or what stands in a shop's window, upstairs too: by the brick house on 2nd Street nothing behind the
  // glass is red, green or yellow. Before, pots of flowers stood in every window there.
  const blinds = async () => {
    await page.evaluate(([kind]) => {
      const d = cvilleWalk.modules.flight[kind](), a = 112 * Math.PI / 180;
      d.put({x: 2521, y: -2278.2, z: cvilleWalk.ctx.data.terrain.surface(2521, -2278.2) + 22, vx: 0, vy: 0, vz: 0, ...(kind === "drone" ? {yaw: a} : {heading: a})});
      d.eye(true);
    }, [kind]);
    await page.waitForTimeout(500);
    await wait("the street by the windows does not load", () => cvilleWalk.stats().settled);
    await page.waitForTimeout(700 * SLOW);
    await pass(page);
    const [seen, drawn] = await page.evaluate(async () => {
      const src = cvilleWalk.ctx.renderer.domElement, c = document.createElement("canvas"), pen = c.getContext("2d");
      [c.width, c.height] = [300, 200];
      window.drawCity?.();
      await new Promise(requestAnimationFrame);
      cvilleWalk.modules.light.render();
      pen.drawImage(src, src.width * 0.3, src.height * 0.1, src.width * 0.6, src.height * 0.65, 0, 0, 300, 200); // the window fills this part
      const p = pen.getImageData(0, 0, 300, 200).data;
      let bright = 0, light = 0;
      for (let k = 0; k < p.length; k += 4) if (Math.max(p[k], p[k + 1], p[k + 2]) - Math.min(p[k], p[k + 1], p[k + 2]) > 75) bright++;
      for (let k = 0; k < p.length; k += 4) if (p[k] > 60) light++;
      return [bright / 60000, light / 60000];
    });
    console.log(`  ${(seen * 100).toFixed(2)} % of the window upstairs is colourful`);
    if (drawn < 0.3) problems.push("the picture of the window upstairs is black, so it shows nothing");
    if (seen > 0.004) problems.push(`a window upstairs shows what is in it: ${(seen * 100).toFixed(1)} % of it is colourful`);
    await page.evaluate(kind => cvilleWalk.modules.flight[kind]().eye(false), kind);
  };
  return {wait, fits, hands, roundMap, panels, compass, tried, route, blinds};
}

async function droneChecks(page, problems, size) {
  const asked = [], touch = size.width < 600, cockpit = cockpitChecks(page, problems, size, "drone", "flight"), {wait} = cockpit;
  page.on("request", r => asked.push(new URL(r.url()).pathname));
  await page.goto(`${origin}/walk/${options.mode === "geometry" ? "?mode=geometry" : ""}#rotunda`);
  await settled(page);
  if (asked.some(a => /drone/.test(a))) problems.push("the drone loads before anybody chooses it");
  const before = await page.evaluate(() => [cvilleWalk.ctx.state.x, cvilleWalk.ctx.state.y, cvilleWalk.ctx.camera.near, cvilleWalk.ctx.camera.far]);
  const fly = async () => {
    await menu(page, "fly");
    await wait("the drone does not take off", () => { const s = cvilleWalk.modules.flight.drone()?.state(); return s && !s.waiting && s.rise === null; });
  };
  await fly();
  if (!asked.some(a => /drone\.js$/.test(a))) problems.push("drone.js is not asked for");
  await cockpit.fits([["Land", "Look ahead"], ["Stop landing", "From behind"], ["Take off", "Look ahead"]]);
  await page.evaluate(() => cvilleWalk.modules.flight.drone().eye(false)); // its own word again
  await cockpit.hands(34);
  await cockpit.roundMap();
  await page.evaluate(() => window.drawCity?.());
  await page.screenshot({path: join(options.out, `drone-${size.width}x${size.height}-${options.mode}.jpg`), type: "jpeg", quality: 80});
  await cockpit.panels();
  await cockpit.compass("yaw");
  // Random flights where the way goes: by the Rotunda, at the railway bridge over University Avenue, and at Scott Stadium.
  if (options.mode !== "geometry") await cockpit.blinds();
  await cockpit.tried("the Rotunda", -4060, -252, 11);
  await cockpit.tried("University Avenue", -2978, -883, 12);
  await cockpit.route("the Rotunda to the stadium and back", [[-4060, -252], [-4300, -1100], [-7000, -2000], [-4300, -1100], [-4060, -252]]);
  await cockpit.tried("Scott Stadium", -7100, -1920, 13); // its goal posts are the thinnest solid things
  // Down onto the field. A picture is saved, and Home ends the flight where it began.
  await page.evaluate(() => { const d = cvilleWalk.modules.flight.drone(), {x, y} = d.state(); d.put({x, y, z: d.air.floor(x, y, 2000) + 25, vx: 0, vy: 0, vz: 0}); });
  await page.locator("#flightLand").click();
  await wait("the drone does not land", () => cvilleWalk.modules.flight.drone().state().landed);
  const picture = page.waitForEvent("download", {timeout: 30000 * SLOW});
  await page.locator("#flightPicture").click();
  if (!/\.jpg$/.test(await picture.then(p => p.suggestedFilename(), () => ""))) problems.push("Picture saves no picture");
  await page.locator("#flightHome").click();
  const home = await page.evaluate(() => [cvilleWalk.ctx.state.x, cvilleWalk.ctx.state.y, cvilleWalk.ctx.camera.near, cvilleWalk.ctx.camera.far]);
  if (home.some((v, k) => Math.abs(v - before[k]) > 2) || await page.locator("#flight").isVisible() || !await page.locator("#walk").isVisible()) problems.push(`Home does not bring the walker back: ${home}, not ${before}`);
  await settled(page);
  // J, in the air: the visitor walks on from the street below.
  await fly();
  await page.evaluate(() => { const d = cvilleWalk.modules.flight.drone(), {x, y, z} = d.state(); d.put({x: x + 150, y, z: z + 150}); });
  await page.keyboard.press("j");
  await pass(page, 3);
  const out = await page.evaluate(() => [cvilleWalk.modules.flight.flying(), cvilleWalk.ctx.state.x, cvilleWalk.ctx.state.y, cvilleWalk.ctx.camera.position.y - cvilleWalk.ctx.data.terrain.surface(cvilleWalk.ctx.state.x, cvilleWalk.ctx.state.y)]);
  if (out[0] || Math.hypot(out[1] - before[0] - 150, out[2] - before[1]) > 200 || out[3] > 8 || await page.locator("#flight").isVisible() || !await page.locator("#walk").isVisible()) problems.push("J does not lead back to the street: " + out);
  await settled(page);
  // A jump ends a flight, and the visitor is where they jumped to.
  await fly();
  await page.evaluate(() => cvilleWalk.modules.movement.goPlace(-3339, -487, 0));
  const jumped = await page.evaluate(() => [cvilleWalk.modules.flight.flying(), Math.hypot(cvilleWalk.ctx.state.x + 3339, cvilleWalk.ctx.state.y + 487) < 60]);
  if (jumped.join() !== "false,true") problems.push("a jump does not end the flight: " + jumped);
}

// ---------- the jet pack ----------

async function jetChecks(page, problems, size) {
  const asked = [], touch = size.width < 600, cockpit = cockpitChecks(page, problems, size, "jetpack", "jet"), {wait} = cockpit, state = () => page.evaluate(() => cvilleWalk.modules.flight.jetpack().state());
  const shot = async name => {
    await page.evaluate(() => window.drawCity?.());
    await page.screenshot({path: join(options.out, `jetpack-${name}-${size.width}x${size.height}-${options.mode}.jpg`), type: "jpeg", quality: 80});
  };
  page.on("request", r => asked.push(new URL(r.url()).pathname));
  await page.goto(`${origin}/walk/${options.mode === "geometry" ? "?mode=geometry" : ""}#2591,-2218,110`);
  await settled(page);
  if (asked.some(a => /jetpack|drone/.test(a))) problems.push("the jet pack loads before anybody chooses it");
  const before = await page.evaluate(() => [cvilleWalk.ctx.state.x, cvilleWalk.ctx.state.y, cvilleWalk.ctx.camera.near, cvilleWalk.ctx.camera.far]);
  const wear = async () => {
    await menu(page, "jetpack");
    await wait("the jet pack is not put on", () => { const s = cvilleWalk.modules.flight.jetpack()?.state(); return s && !s.waiting && s.landed; });
  };
  await wear();
  if (!asked.some(a => /jetpack\.js$/.test(a))) problems.push("jetpack.js is not asked for");
  await cockpit.fits([["Land", "Look ahead"], ["Stop landing", "From behind"], ["Take off", "Look ahead"]]);
  await page.evaluate(() => cvilleWalk.modules.flight.jetpack().eye(false)); // its own word again
  await cockpit.hands(42);
  await cockpit.roundMap();
  await shot("air");
  await cockpit.panels();
  await cockpit.compass("heading");
  // Down onto three roofs near the Mall: a flat one, the side of a steeple, and the ridge of a gable.
  for (const [what, x, y] of [["flat roof", 2624, -2218], ["steeple", 2523.5, -1419.8], ["gable", 2576, -1999]]) {
    await page.evaluate(([x, y]) => cvilleWalk.modules.flight.jetpack().put({x, y, z: cvilleWalk.ctx.data.terrain.surface(x, y) + 140}), [x, y]);
    await pass(page, 3);
    await wait("the roofs are not measured by the " + what, () => { const d = cvilleWalk.modules.flight.jetpack(), s = d.state(); return d.air.covers(s.x, s.y) && d.air.fresh(); });
    await page.evaluate(() => { const d = cvilleWalk.modules.flight.jetpack(), {x, y} = d.state(); d.put({x, y, z: d.air.body(x, y).column(2000).floor + 12}); });
    await page.locator("#jetLand").click();
    await wait("one does not land on the " + what, () => cvilleWalk.modules.flight.jetpack().state().landed);
    const s = await state();
    if (!await page.evaluate(() => cvilleWalk.modules.flight.jetpack().onRoof()) || Math.hypot(s.x - x, s.y - y) > 3) problems.push(`one does not stand on the ${what}: ${JSON.stringify(s)}`);
    await page.waitForTimeout(400 * SLOW);
    await shot(what.replace(" ", "-"));
  }
  // On foot over the gable: down its slope with the feet on it. Then off the edge, a fall, and the pack catches it.
  const ways = await page.evaluate(() => {
    const d = cvilleWalk.modules.flight.jetpack(), out = [];
    for (let k = 0; k < 8; k++) { // the shortest way off that roof
      let s = {...d.state(), x: 2576, y: -1999, heading: k * Math.PI / 4, vx: 0, vy: 0, vz: 0, landed: true, falling: false, dropping: false};
      s.z = d.air.body(s.x, s.y).column(2000).floor;
      const top = s.z;
      let low = top, steps = 0;
      while (s.landed && steps++ < 400) (s = d.fly(s, {ahead: 1}, 1 / 30)), s.landed && (low = Math.min(low, s.z));
      const over = s.z - cvilleWalk.ctx.data.terrain.surface(s.x, s.y);
      if (!s.falling) { out.push({k, steps, stays: true}); continue; }
      let fall = 0;
      for (let n = 0; n < 12 && !s.landed; n++) s = d.fly(s, {}, 1 / 30);
      fall = s.vz;
      for (let n = 0; n < 60 && !s.landed && s.vz <= 1; n++) s = d.fly(s, {lift: 1}, 1 / 30);
      out.push({k, steps, slope: top - low, over, fall, caught: !s.landed && s.vz > 0});
    }
    return out;
  });
  // With records only most roofs are flat, this one too.
  if (!ways.some(w => w.slope > (options.mode === "geometry" ? -1 : 3) && w.over > 12 && w.fall < -8 && w.caught)) problems.push("nobody walks down the gable, steps off and is caught by the pack: " + JSON.stringify(ways));
  if (options.mode !== "geometry") await cockpit.blinds();
  // Land, over the Rivanna: nobody stands on the water, and the page says why.
  await page.evaluate(() => cvilleWalk.modules.flight.jetpack().put({x: 10240, y: -4960, z: cvilleWalk.ctx.data.terrain.surface(10240, -4960) + 60}));
  await pass(page, 3);
  await wait("the river does not load", () => { const d = cvilleWalk.modules.flight.jetpack(), s = d.state(); return d.air.covers(s.x, s.y) && d.air.fresh(); });
  await page.locator("#jetLand").click();
  await wait("nothing says that one cannot land on water", () => /That is water/.test(document.querySelector("#notice")?.textContent));
  await page.waitForTimeout(500 * SLOW);
  await pass(page);
  const river = await state();
  if (river.landed || river.dropping) problems.push("one stands on the Rivanna: " + JSON.stringify(river));
  await cockpit.tried("the Mall", 2591, -2218, 21);
  await cockpit.route("the Mall to University Avenue", [[2591, -2218], [1000, -1700], [-2978, -883]]);
  await cockpit.tried("University Avenue", -2978, -883, 22);
  await cockpit.tried("the Belmont Bridge", 3700, -3000, 23);
  // J, in the air: the visitor walks on from the street below. J again puts the pack on.
  await page.evaluate(() => { const d = cvilleWalk.modules.flight.jetpack(), {x, y} = d.state(); d.put({x, y, z: cvilleWalk.ctx.data.terrain.surface(x, y) + 150}); });
  const over = await state();
  await page.keyboard.press("j");
  await pass(page, 3);
  const out = await page.evaluate(() => { const {state: s, camera: c, data} = cvilleWalk.ctx; return [cvilleWalk.modules.flight.flying(), s.x, s.y, c.position.y - Math.max(data.terrain.surface(s.x, s.y), ...cvilleWalk.modules.decks.at(s.x, s.y).map(h => h.z)), c.near, c.far]; });
  if (out[0] || Math.hypot(out[1] - over.x, out[2] - over.y) > 250 || out[3] > 8 || out[4] !== before[2] || out[5] !== before[3] || await page.locator("#jet").isVisible() || !await page.locator("#walk").isVisible()) problems.push("J does not lead back to the street: " + out);
  await settled(page);
  await page.keyboard.press("j");
  await wait("J does not put the pack on", () => { const s = cvilleWalk.modules.flight.jetpack().state(); return s && !s.waiting; });
  await page.locator("#jetStop").click();
  if (await page.evaluate(() => cvilleWalk.modules.flight.flying())) problems.push("Stop flying does not take the pack off");
  // With a card, a panel, the Menu or the search open, a single key starts nothing: J no flight, and M no map.
  await settled(page);
  const quiet = async what => {
    await page.evaluate(() => document.activeElement?.blur());
    for (const key of ["j", "m"]) await page.keyboard.press(key);
    await page.waitForTimeout(700 * SLOW);
    await pass(page);
    const got = await page.evaluate(() => [cvilleWalk.modules.flight.flying() && "J flies", document.querySelector("dialog[open]") && "M opens the map"].filter(Boolean));
    if (got.length) problems.push(`with ${what} open ${got.join(" and ")}`);
    await page.evaluate(() => (cvilleWalk.modules.flight.stop(), document.querySelector("dialog[open]")?.close()));
  };
  // A tap on a building opens its card. On the Mall, where buildings stand on both sides, and at a place on the screen where the walk says that one is:
  // after the flight the walker may look at nothing but the sky. Two frames later the camera is the walker's again.
  await page.evaluate(() => (cvilleWalk.modules.movement.goTo(2591, -2218, 110), new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))));
  await settled(page);
  const spot = await page.evaluate(() => {
    const W = cvilleWalk, {ui} = W.modules, canvas = W.ctx.renderer.domElement;
    for (const v of [0.4, 0.3, 0.5]) for (const u of [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8, 0.1, 0.9]) {
      const x = innerWidth * u, y = innerHeight * v;
      if (document.elementFromPoint(x, y) !== canvas) continue;
      W.pick(x, y);
      const found = W.selected?.row !== undefined;
      ui.hideInfo();
      if (found) return [x, y];
    }
  });
  if (!spot) problems.push("no building in view on the Mall");
  else {
    await (touch ? page.touchscreen.tap(...spot) : page.mouse.click(...spot));
    await wait("a tap on a building opens no card", () => !document.querySelector("#info").hidden && cvilleWalk.selected?.row !== undefined);
  }
  await quiet("a building's card");
  await page.evaluate(() => cvilleWalk.modules.ui.hideInfo());
  for (const [what, button] of [["the Menu", "#menuButton"], ["the search", "#whereButton"]]) {
    await page.locator(button).click();
    await quiet(what);
    await page.evaluate(() => document.querySelector(".panel:not([hidden]) [data-close]")?.click());
  }
}

// ---------- the car to drive ----------

/** Where the four wheels of the car do not stand on the street near it: words, one for each place. */
const wheelsOff = (page, most = 0.12) => page.evaluate(async most => {
  const d = cvilleWalk.modules.flight.car(), {ctx} = cvilleWalk, r = d.road(), m = ctx.scene.children.find(o => o.userData.kind === "drive"), v = ctx.camera.position.clone(), s = d.state(), far = [];
  for (let k = 0; k < 40; k++) {
    const c = d.lane(s.x + 300 * Math.sin(k * 2.4) * k / 40, s.y + 300 * Math.cos(k * 2.4) * k / 40, k);
    if (!c) continue;
    d.put({x: c.x, y: c.y, z: c.z, h: c.h + 0.1 * (k % 3)});
    for (let n = 0; n < 8; n++) await new Promise(requestAnimationFrame); // a wheel climbs a curb in some frames
    m.updateMatrixWorld(true);
    const gaps = [];
    m.traverse(o => { if (/wheel(front|rear)(left|right)$/.test(o.name)) o.getWorldPosition(v), gaps.push(v.y - r.level(v.x, -v.z, c.z) - (r.lift?.(v.x, -v.z, c.z) || 0)); });
    const g = Math.max(...gaps) - Math.min(...gaps);
    if (gaps.length !== 4 || g > most) far.push(`${c.x.toFixed(0)},${c.y.toFixed(0)} ${gaps.length} wheels, ${g.toFixed(2)} ft apart`);
  }
  return far;
}, most);
async function carChecks(page, problems, size) {
  const asked = [], touch = size.width < 600, records = options.mode === "geometry", cockpit = cockpitChecks(page, problems, size, "car", "drive"), {wait} = cockpit, state = () => page.evaluate(() => cvilleWalk.modules.flight.car().state());
  const shot = async name => {
    await page.evaluate(() => window.drawCity?.());
    await page.screenshot({path: join(options.out, `drive-${name}-${size.width}x${size.height}-${options.mode}.jpg`), type: "jpeg", quality: 80});
  };
  page.on("request", r => asked.push(new URL(r.url()).pathname));
  await page.goto(`${origin}/walk/${records ? "?mode=geometry" : ""}#2591,-2218,110`);
  await settled(page);
  if (asked.some(a => /drive\.js$/.test(a))) problems.push("the car loads before anybody chooses it");
  const before = await page.evaluate(() => [cvilleWalk.ctx.camera.near, cvilleWalk.ctx.camera.far]);
  const sit = async () => {
    await menu(page, "driveCar");
    await wait("nobody gets into the car", () => { const s = cvilleWalk.modules.flight.car()?.state(); return s && !s.waiting && !s.left; });
  };
  // On a slow line the page says all the time that the car is coming.
  await page.route("**/drive.js", async r => { await new Promise(done => setTimeout(done, 10000)); await r.continue(); });
  page.waitForTimeout(9000).then(() => page.evaluate(() => document.querySelector("#notice").checkVisibility() && /car ready/.test(document.querySelector("#notice").textContent))).then(on => on || problems.push("nothing says that the car is still coming"), () => {});
  await sit();
  if (!asked.some(a => /drive\.js$/.test(a))) problems.push("drive.js is not asked for");
  // The whole car is on the pavement, and never on the Mall, where the visitor stood.
  const stands = async what => {
    const bad = await page.evaluate(() => { const d = cvilleWalk.modules.flight.car(), s = d.state(), r = d.road(); return [!(r.ok(s) && r.paved(s)) && "not on free pavement", r.onWalk(s.x, s.y) && !r.outlined(s.x, s.y) && "on a sidewalk"].filter(Boolean); });
    if (bad.length) problems.push(`${what} the car stands ${bad.join(" and ")}: ${JSON.stringify(await state())}`);
  };
  await stands("at the start");
  await cockpit.fits([["Change car", "From the seat"], ["Change car", "From behind"]], ["Kind", "Eye"], [["Fast", "54"]]);
  await page.evaluate(() => cvilleWalk.modules.flight.car().eye(false)); // its own word again
  // Silent at first. With the button Sound the engine is heard, louder things on top of it, and after Stop driving nothing of the car.
  const hear = async () => {
    const level = () => page.evaluate(async () => {
      const s = cvilleWalk.modules.flight.car().sound, out = s.out();
      if (!out) return {...s.stats(), loud: 0};
      const ear = out.context.createAnalyser(), data = new Float32Array(ear.fftSize);
      out.connect(ear);
      let loud = 0;
      for (let k = 0; k < 8; k++) await new Promise(r => setTimeout(r, 50)), ear.getFloatTimeDomainData(data), (loud = Math.max(loud, Math.hypot(...data) / Math.sqrt(data.length)));
      out.disconnect(ear);
      return {...s.stats(), loud};
    });
    await fresh();
    await page.keyboard.down("w");
    await page.waitForTimeout(500);
    const silent = await level();
    await page.keyboard.up("w");
    if (silent.on || silent.loud) problems.push("the car is heard before anybody turned on the sound: " + JSON.stringify(silent));
    await page.locator("#driveSound").click();
    if (await page.locator("#driveSound").getAttribute("aria-pressed") !== "true" || await page.locator("#sfx").getAttribute("aria-pressed") !== "true") problems.push("the button Sound does not turn on the sound of the whole walk");
    await fresh();
    await page.keyboard.down("w");
    await wait("the engine is not heard", () => cvilleWalk.modules.flight.car().sound.stats().on);
    const going = await level();
    await page.keyboard.down("h");
    await wait("the horn does not sound", () => cvilleWalk.modules.flight.car().sound.stats().horn);
    const horn = await level();
    await page.keyboard.up("h");
    await page.keyboard.up("w");
    if (!(going.loud > 0.01) || !(horn.loud > going.loud * 1.02) || horn.loud > 0.5) problems.push("how loud the car is: " + JSON.stringify({going, horn}));
    await page.locator("#driveStop").click();
    await wait("the car is heard after Stop driving", () => !cvilleWalk.modules.flight.car().sound.stats().on);
    await page.evaluate(() => cvilleWalk.modules.sound.toggle());
    await sit();
    if (await page.locator("#driveSound").getAttribute("aria-pressed") !== "false") problems.push("the button Sound does not follow the Menu");
  };
  // Go, stop and back up, by key or by pedal, and a turn by key or with the pad.
  const press = (name, on) => touch ? page.evaluate(([name, on]) => {
    const pad = document.querySelector(name === "right" ? "#drivePads [data-stick]" : `#drivePads [data-foot=${name}]`), b = pad.getBoundingClientRect(), send = (type, x) => pad.dispatchEvent(new PointerEvent(type, {pointerId: 7, pointerType: "touch", bubbles: true, cancelable: true, clientX: x, clientY: b.top + b.height / 2}));
    pad.setPointerCapture = () => {};
    if (on) send("pointerdown", b.left + b.width / 2), name === "right" && send("pointermove", b.right - 4);
    else send("pointerup", b.right - 4);
  }, [name, on]) : page.keyboard[on ? "down" : "up"]({go: "w", brake: "s", right: "d"}[name]);
  // On a wide and quiet street: West Market Street.
  const fresh = () => page.evaluate(() => { const d = cvilleWalk.modules.flight.car(), c = d.lane(1660, -1120, 5); d.put({x: c.x, y: c.y, z: c.z, h: c.h}); return d.state(); });
  const from = await fresh();
  await press("go", true);
  await wait("the car does not drive", ([x, y]) => { const s = cvilleWalk.modules.flight.car().state(); return s.held || s.v > 8 && Math.hypot(s.x - x, s.y - y) > 15; }, [from.x, from.y]);
  await press("go", false);
  await press("brake", true);
  await wait("the car does not stop and back up", () => cvilleWalk.modules.flight.car().state().v < -2);
  await press("brake", false);
  await wait("the car does not roll out", () => cvilleWalk.modules.flight.car().state().v === 0);
  await press("right", true);
  await wait("the front wheels do not turn", () => cvilleWalk.modules.flight.car().state().steer > 0.2);
  await press("right", false);
  if (touch && await page.evaluate(() => !document.querySelector("#driveHelp").hidden)) problems.push("the words about the pads stay after both were used");
  await cockpit.panels();
  await shot("street");
  await cockpit.roundMap();
  // Over the curb: onto a sidewalk and the grass beside West Market Street, with each wheel up on the curb, and back.
  const over = await page.evaluate(() => {
    const d = cvilleWalk.modules.flight.car(), r = d.road(), from = d.lane(1660, -1120, 5), drive = (c, secs, by = {go: 1}) => { for (let t = 0; t < secs; t += 1 / 30) c = d.step(c, by, 1 / 30, {alone: true}); return c; };
    for (let f = 0; f < 200; f += 4) for (const turn of [0.5, -0.5, 0.9, -0.9]) {
      let c = {...from, x: from.x + Math.sin(from.h) * f, y: from.y + Math.cos(from.h) * f, h: from.h + turn, v: 0, u: 0, r: 0, steer: 0, held: null, wait: 0}, walk = false, grass = 0;
      if (!r.ok(c) || !r.paved(c)) continue;
      const start = c;
      for (let t = 0; t < 5; t += 1 / 30) (c = d.step(c, {go: 1}, 1 / 30, {alone: true})), (walk ||= r.onWalk(c.x, c.y) && !r.outlined(c.x, c.y)), r.soft(c.x, c.y, c.z) && grass++;
      if (!walk || grass < 40) continue;
      const back = drive({...c, v: 0}, 4, {brake: 1});
      d.put({x: c.x, y: c.y, z: c.z, h: c.h});
      return {v: c.v, back: Math.hypot(back.x - c.x, back.y - c.y), lift: r.lift(c.x, c.y, c.z), ft: Math.hypot(c.x - start.x, c.y - start.y)};
    }
  });
  if (!over || over.back < 3 || !(records ? over.lift === 0 : over.lift > 0.2)) problems.push("the car does not drive over the curb onto the grass: " + JSON.stringify(over));
  await pass(page, 3);
  await shot("grass");
  if (!touch && !records) await hear();
  // R does nothing while the Menu is open. With nothing open it puts the car back on a street, from a yard too.
  await page.evaluate(() => { const d = cvilleWalk.modules.flight.car(), s = d.state(); d.put({x: s.x + 60, y: s.y + 60}); });
  await page.keyboard.press("r");
  await pass(page);
  await stands("after R");
  // All three cars, and the view from the seat.
  for (const name of ["Pickup", "Van", "Hatchback"]) {
    await page.evaluate(() => { const d = cvilleWalk.modules.flight.car(); d.put({v: 0}); });
    await page.locator("#driveKind").click();
    await wait("the next car is no " + name, name => document.querySelector("#driveName").textContent === name, name);
    await page.waitForTimeout(200);
    await stands("as a " + name);
  }
  await page.locator("#driveEye").click();
  await pass(page, 3);
  await shot("seat");
  await page.locator("#driveEye").click();
  // Somebody who crosses the street is under the car all at once: it stays, whichever pedal is pressed, and they walk out from under it. And nobody comes
  // under a car that stands.
  const people = async () => {
    await page.evaluate(() => cvilleWalk.modules.flight.car().put({x: 2890, y: -2700, z: cvilleWalk.ctx.data.terrain.surface(2890, -2700)}));
    await pass(page);
    await wait("Water Street does not load", () => cvilleWalk.modules.flight.car().road().loaded(2890, -2700) && cvilleWalk.modules.flight.car().lane(2890, -2700, 5));
    await page.evaluate(() => { const d = cvilleWalk.modules.flight.car(), c = d.lane(2890, -2700, 5); d.put({x: c.x, y: c.y, z: c.z, h: c.h}); });
    await pass(page);
    await wait("Water Street does not settle", () => cvilleWalk.stats().settled);
    const r = await page.evaluate(async ms => {
      const d = cvilleWalk.modules.flight.car(), life = cvilleWalk.modules.life, frame = () => new Promise(requestAnimationFrame), out = {tried: 0, freed: 0, faults: []};
      const under = (c, p) => { const s = Math.sin(c.h), o = Math.cos(c.h), x = p.x - c.x, y = p.y - c.y; return Math.abs(x * s + y * o) < 6.6 && Math.abs(x * o - y * s) < 2.6; };
      for (let since = performance.now(), end = since + ms; out.tried < 4 && performance.now() < end;) {
        await frame();
        const s = d.state(), all = life.inStreet(s.x, s.y, 240).people, q = all.find(p => p.road && d.road().at(p.x, p.y, d.road().level(p.x, p.y, s.z))) || performance.now() - since > 6000 && all.find(p => p.vx || p.vy);
        if (!q) continue;
        const pedal = out.tried++ % 2 ? "go" : "brake", h = out.tried, at = {x: q.x + Math.sin(h) * 2, y: q.y + Math.cos(h) * 2, h};
        d.put({...at, z: d.road().level(at.x, at.y, s.z), wait: 0});
        d.held.add(pedal);
        for (let was = d.state(), n = 0, clear = false; n < 900; n++) {
          await frame();
          const c = d.state(), on = life.inStreet(c.x, c.y, 30).people.filter(p => under(c, p)).length;
          if (on && Math.hypot(c.x - was.x, c.y - was.y) > 0.01) { out.faults.push(`it moves over somebody with ${pedal} at ${c.x.toFixed(1)},${c.y.toFixed(1)}`); break; }
          if (on && clear) { out.faults.push(`somebody walks under it at ${c.x.toFixed(1)},${c.y.toFixed(1)}`); break; }
          if (!on && !clear) (clear = true), out.freed++, (n = Math.max(n, 840));
          was = c;
        }
        d.held.delete(pedal);
        since = performance.now();
      }
      return out;
    }, 40000);
    console.log(`  ${r.tried} times somebody under the car, ${r.freed} walked out`);
    problems.push(...r.faults);
    if (!r.tried) problems.push("nobody walks on Water Street");
    if (r.freed < r.tried) problems.push(`${r.tried - r.freed} of ${r.tried} people do not come out from under the car`);
  };
  // All four wheels stand on the street, where it is twisted too.
  const wheels = await wheelsOff(page);
  if (wheels.length) problems.push("wheels off the street: " + wheels.slice(0, 4).join("; "));
  // Random drives with each car: no corner of it comes into a building, water, another car, a tree, a pole or a person, or onto the Mall, and it stays on the ground or its bridge.
  const tried = async (what, x, y, kind, seed) => {
    await page.evaluate(([x, y]) => { const d = cvilleWalk.modules.flight.car(), c = d.lane(x, y, 1.9); if (c) d.put({x: c.x, y: c.y, z: c.z, h: c.h}); else d.put({x, y, z: cvilleWalk.ctx.data.terrain.surface(x, y)}); }, [x, y]);
    await pass(page, 3);
    await wait("the streets do not load at " + what, () => { const s = cvilleWalk.modules.flight.car().state(); return cvilleWalk.street() && cvilleWalk.modules.flight.car().road().loaded(s.x, s.y); });
    await page.evaluate(([x, y]) => { const d = cvilleWalk.modules.flight.car(), c = d.lane(x, y, 1.9); d.put({x: c.x, y: c.y, z: c.z, h: c.h}); }, [x, y]);
    const r = await page.evaluate(drives, {n: 16, seed, kind});
    if (r.steps < 9000 || r.ft < 1500 || r.bumps < 20) problems.push(`the random drives at ${what} show nothing: ${JSON.stringify(r)}`);
    if (!r.walks) problems.push(`the random drives at ${what} never come onto a sidewalk`);
    problems.push(...r.faults.slice(0, 3).map(f => `${what}, ${kind}: ${f}`));
  };
  if (!records) await people();
  await tried("the Mall", 2591, -2218, "hatch16", 31);
  await tried("the Ting Pavilion", 3700, -2600, "van19", 32);
  // To the Rotunda along the mapped streets, ahead of the clock: the streets are there all the way, and the car falls through nothing and leaves no bridge.
  await page.evaluate(() => { const d = cvilleWalk.modules.flight.car(), c = d.lane(2591, -2218, 2); d.put({x: 2591, y: -2218, z: cvilleWalk.ctx.data.terrain.surface(2591, -2218)}); });
  await wait("the Mall does not load again", () => cvilleWalk.street());
  await page.keyboard.press("r");
  await pass(page);
  // With records only the bridge of West Main Street over the railway is left out, because it was not measured. The car stops before it and goes round.
  const way = await page.evaluate(driven, {points: [[-4060, -252]], secs: 900});
  if (!way.reached || way.lost || way.stuck.length > (records ? 4 : 0) || way.ft < 6000) problems.push("the drive from the Mall to the Rotunda: " + JSON.stringify(way));
  await tried("University Avenue", -2978, -883, "pickup94", 33);
  await tried("the Belmont Bridge", 3700, -3000, "hatch16", 34);
  // Against a one-way street the page says so in words.
  const street = await page.evaluate(() => {
    const d = cvilleWalk.modules.flight.car(), {x, y} = d.state(), list = [];
    d.road().graph.index.near(x, y, 900, e => e.oneway && e.len > 220 && e.rank > 0 && list.push(e));
    for (const e of list) for (let i = 4; i < e.pts.length; i += 2) {
      const dx = (e.pts[i] - e.pts[i - 2]) * -e.oneway, dy = (e.pts[i + 1] - e.pts[i - 1]) * -e.oneway, c = {x: e.pts[i - 2], y: e.pts[i - 1], h: Math.atan2(dx, dy)};
      if (Math.hypot(dx, dy) < 60) continue;
      c.z = d.road().level(c.x, c.y, cvilleWalk.ctx.data.terrain.surface(c.x, c.y));
      if (d.road().loaded(c.x, c.y) && d.road().ok(c)) return d.put(c), e.name || "This street";
    }
  });
  if (!street) problems.push("no one-way street near the Belmont Bridge");
  else {
    await press("go", true);
    await wait(`nothing says that ${street} is one-way`, () => /is one-way, and you are driving against it/.test(document.querySelector("#notice")?.textContent));
    await press("go", false);
  }
  // The van is too tall for the railway bridge over 4th Street, and the page says so, also where it comes at the bridge from the side.
  if (!records) {
    await page.evaluate(() => { const d = cvilleWalk.modules.flight.car(); d.put({x: 2708.5, y: -2844.3, z: cvilleWalk.ctx.data.terrain.surface(2708.5, -2844.3)}); });
    await pass(page);
    await wait("4th Street does not load", () => { const r = cvilleWalk.modules.flight.car().road(); return r.loaded(2708, -2844) && r.loaded(2740, -2810); });
    for (const name of ["Van", "Hatchback"]) {
      for (let k = 0; k < 2 && await page.locator("#driveName").innerText() !== name; k++) {
        const was = await page.locator("#driveName").innerText();
        await page.locator("#driveKind").click();
        await wait("the car does not change", was => document.querySelector("#driveName").textContent !== was, was);
      }
      if (name !== "Van") break;
      for (const h of [37.6, 44.8, 30]) {
        await page.evaluate(h => { const d = cvilleWalk.modules.flight.car(); cvilleWalk.modules.ui.notice(""); d.put({x: 2708.5, y: -2844.3, h: h * Math.PI / 180, z: d.road().level(2708.5, -2844.3, cvilleWalk.ctx.data.terrain.surface(2708.5, -2844.3))}); d.held.add("go"); }, h);
        await wait(`nothing says that the van is too tall at ${h} degrees`, () => /too low for the van/.test(document.querySelector("#notice")?.textContent));
        await page.evaluate(() => { const d = cvilleWalk.modules.flight.car(); d.held.delete("go"); cvilleWalk.modules.ui.notice(""); });
      }
    }
  }
  // A truck stands right behind the car: the camera stays out of it, in front of it or over it.
  const inTruck = await page.evaluate(async () => {
    const d = cvilleWalk.modules.flight.car(), life = cvilleWalk.modules.life, real = life.inStreet, bad = [];
    for (const ft of [16, 22, 28, 34]) {
      const s = d.state(), truck = {x: s.x - Math.sin(s.h) * (ft + 6), y: s.y - Math.cos(s.h) * (ft + 6), h: s.h, half: 13, wide: 3.2, v: 0};
      life.inStreet = (...all) => { const r = real(...all); return {...r, cars: [...r.cars, truck]}; };
      for (let k = 0; k < 4; k++) await new Promise(requestAnimationFrame);
      const c = cvilleWalk.ctx.camera.position, x = c.x - truck.x, y = -c.z - truck.y, sin = Math.sin(truck.h), cos = Math.cos(truck.h);
      if (Math.abs(x * sin + y * cos) < 14 && Math.abs(x * cos - y * sin) < 4.2 && c.y < s.z + 13) bad.push(ft);
    }
    life.inStreet = real;
    return bad;
  });
  if (inTruck.length) problems.push("the camera stands in a truck behind the car at " + inTruck.join(" and ") + " ft");
  // In the traffic, with the pedals: nobody is under the car, and no other car in it.
  if (!records) {
    await page.evaluate(() => { const d = cvilleWalk.modules.flight.car(); d.put({x: 2591, y: -2218, z: cvilleWalk.ctx.data.terrain.surface(2591, -2218)}); });
    await wait("the Mall does not load again", () => cvilleWalk.stats().settled);
    await page.keyboard.press("r");
    const live = await page.evaluate(driven, {points: [[-4060, -252]], live: true, secs: 45});
    console.log(`  in the traffic: ${Math.round(live.ft)} ft, ${live.met} others near at most`);
    if (live.hits.length || live.lost || live.ft < 20) problems.push("the drive in the traffic: " + JSON.stringify(live));
  }
  // Out of the car: on a sidewalk or beside the street, with the car where it was. Near it, the same car is there to drive on with.
  await page.keyboard.press("r");
  await pass(page, 3);
  const parked = await state();
  await page.locator("#driveStop").click();
  await pass(page, 3);
  const out = await page.evaluate(() => { const {state: s, camera: c} = cvilleWalk.ctx, d = cvilleWalk.modules.flight.car(), r = d.road(); return [cvilleWalk.modules.flight.flying(), s.x, s.y, r.onWalk(s.x, s.y) || !r.at(s.x, s.y, cvilleWalk.ctx.data.terrain.surface(s.x, s.y)) || /on foot again/.test(document.querySelector("#notice").textContent), c.near, c.far, d.state().left]; });
  if (out[0] || !out[3] || !out[6] || Math.hypot(out[1] - parked.x, out[2] - parked.y) > 80 || out[4] !== before[0] || out[5] !== before[1] || await page.locator("#drive").isVisible() || !await page.locator("#walk").isVisible()) problems.push("Stop driving does not put one on the sidewalk by the car: " + out + " " + JSON.stringify(parked));
  await shot("left");
  await sit();
  const again = await state();
  if (Math.hypot(again.x - parked.x, again.y - parked.y) > 20) problems.push(`the car is not where it was left: ${again.x},${again.y}, left at ${parked.x},${parked.y}`);
  await page.locator("#driveStop").click();
}

const isDrone = p => /^(drone|jetpack|drive)(-|$)/.test(p);
for (const p of places.filter(isDrone)) {
  const [w, h] = (p.split("-")[1] || options.size).split("x").map(Number), size = {width: w, height: h}, {page, problems} = await open(w < 600, size);
  await sparing(page);
  const [what, checks] = {drone: ["the drone", droneChecks], jetpack: ["the jet pack", jetChecks], drive: ["the car", carChecks]}[p.split("-")[0]];
  await checks(page, problems, size).catch(e => problems.push(said(e)));
  await report(`${what} at ${w}x${h}`, page, problems);
}
if (places.includes("starts")) {
  // At every named place a visitor who gets into a car has a street ahead: about 150 ft of it, and the car gets on. And who gets out stands where the words say.
  const {page, problems} = await open(false, {width: 480, height: 320}), poor = [];
  await sparing(page);
  await page.goto(`${origin}/walk/#2591,-2218,110`);
  await settled(page);
  await page.evaluate(() => cvilleWalk.modules.flight.start("drive"));
  await page.waitForFunction(() => { const s = cvilleWalk.modules.flight.car?.()?.state(); return s && !s.waiting; }, null, {timeout: 60000 * SLOW});
  for (const [key, {x, y, heading}] of Object.entries(VIEWS)) {
    await page.evaluate(([x, y]) => cvilleWalk.modules.flight.car().put({x, y, z: cvilleWalk.ctx.data.terrain.surface(x, y)}), [x, y]);
    await pass(page);
    const here = await page.waitForFunction(([x, y]) => {
      const r = cvilleWalk.modules.flight.car().road();
      return [0, 1, 2, 3, 4, 5, 6, 7, 8].every(k => { const a = x + (k ? 300 * Math.sin(k * Math.PI / 4) : 0), b = y + (k ? 300 * Math.cos(k * Math.PI / 4) : 0); return r.loaded(a, b) || !r.inside(a, b); });
    }, [x, y], {timeout: 60000 * SLOW}).then(() => true, () => false);
    const r = here && await page.evaluate(([x, y, h]) => {
      const d = cvilleWalk.modules.flight.car(), road = d.road(), from = d.lane(x, y, h);
      if (!from) return null;
      // Nine seconds on along the street, at the wheel: towards the middle of the lane 30 ft ahead.
      let c = from, ft = 0;
      for (let t = 0; t < 9; t += 1 / 30) {
        // The way with the most street ahead: nothing else would stop it from driving over the lawn at the end of a street.
        const clear = a => { const k = [8, 16, 24, 32].findIndex(f => !(f => { const a2 = c.h + a, x = c.x + Math.sin(a2) * f, y = c.y + Math.cos(a2) * f; return !road.loaded(x, y) || [-3, 0, 3].every(w => road.at(x + Math.cos(a2) * w, y - Math.sin(a2) * w, road.level(x, y, c.z))); })(f)); return k < 0 ? 4 : k; };
        let turn = 0, most = -1;
        for (const a of [0, 0.15, -0.15, 0.3, -0.3, 0.5, -0.5, 0.75, -0.75, 1.1, -1.1]) if (clear(a) > most) (most = clear(a)), (turn = a);
        const was = c;
        c = d.step(c, {go: c.v < 25 ? 1 : 0, steer: turn * 2}, 1 / 30, {alone: true});
        ft += Math.hypot(c.x - was.x, c.y - was.y);
      }
      const out = road.curb(from.x, from.y, from.z, from.h);
      return {free: Math.round(from.free), ft: Math.round(ft), at: [from.x, from.y, from.h * 57.3].map(v => v.toFixed(0)).join(), street: from.street, off: Math.round(Math.hypot(from.x - x, from.y - y)),
        out: out && (out.walk ? road.onWalk(out.x, out.y) || cvilleWalk.modules.decks.at(out.x, out.y).some(h => h.d.walks) : !!road.at(out.x, out.y, road.level(out.x, out.y, from.z))), walk: out?.walk};
    }, [x, y, heading * Math.PI / 180]);
    if (!r) problems.push(`${key}: ${here ? "no place for a car" : "the streets do not load"}`);
    else {
      if (r.free < 150) poor.push(`${key} ${r.at} (${r.free} ft)`);
      if (r.ft < Math.min(100, r.free * 0.6)) problems.push(`${key}: in nine seconds the car gets ${r.ft} ft on: ${JSON.stringify(r)}`);
      if (!r.out) problems.push(`${key}: who gets out stands neither on a sidewalk nor at the edge of the street: ${JSON.stringify(r)}`);
    }
  }
  console.log(`  ${Object.keys(VIEWS).length} places, ${poor.length} with less than 150 ft of street ahead: ${poor.join("; ")}`);
  if (poor.length) problems.push("too little street ahead at " + poor.join("; "));
  await report("a car at every place", page, problems);
}
if (places.includes("stuck")) {
  {
    // Shader programs stay when the walker jumps away: the second time at a place none is compiled, or the walk jerks at every jump.
    const {page, problems} = await open(false, {width: 640, height: 400}), jump = async (x, y) => {
      await page.evaluate(([x, y]) => (cvilleWalk.modules.movement.goTo(x, y, 110), new Promise(r => setTimeout(r, 600))), [x, y]);
      await settled(page);
    };
    await page.addInitScript(() => {
      const link = WebGL2RenderingContext.prototype.linkProgram;
      window.links = 0;
      WebGL2RenderingContext.prototype.linkProgram = function (p) { window.links++; return link.call(this, p); };
    });
    await page.goto(origin + "/walk/#2591,-2218,110");
    await settled(page);
    for (const at of [[-695, 10226], [2591, -2218]]) await jump(...at);
    const first = await page.evaluate(() => { const n = window.links; window.links = 0; return n; });
    for (const at of [[-695, 10226], [2591, -2218]]) await jump(...at);
    const second = await page.evaluate(() => window.links);
    console.log(`  ${first} programs compiled at first, ${second} on the way back to the same two places`);
    if (first < 30) problems.push("hardly a program was counted, so this check shows nothing: " + first);
    if (second > 6) problems.push(`${second} programs are compiled again at places where the walker has been`);
    await report("programs that stay", page, problems);
  }
  // Files that hang on the way, as on a phone in a tunnel: no answer and no error. Each is held back once, after a jump to Stonefield.
  for (const [name, held] of [["one file of squares that hangs", /\/tiles\/-1_2\.json/], ["the trees of a square that hang", /\/crowns\/-1_2\.json/], ["every file of squares and trees that hangs", /\/(tiles|crowns)\//]]) {
    const {page, problems} = await open(false, {width: 640, height: 400}), hung = new Set();
    await sparing(page);
    await page.goto(origin + "/walk/#2591,-2218,110");
    await settled(page);
    await page.route(held, r => (hung.has(r.request().url()) ? r.continue() : void hung.add(r.request().url())));
    await page.evaluate(() => cvilleWalk.modules.movement.goTo(-695, 10226, 120));
    await page.waitForTimeout(1000);
    const from = Date.now(), all = name.startsWith("every");
    // The other squares come at once.
    if (!all) await page.waitForFunction(() => [...cvilleWalk.tiles.keys()].some(k => Number(k.split("_")[1]) > 7), null, {timeout: 12000 * SLOW}).catch(() => problems.push("no square is built while one file hangs"));
    const early = await page.evaluate(() => cvilleWalk.loading);
    // And all of it when the walk asks again, 20 quiet seconds later.
    await page.waitForFunction(() => cvilleWalk.loading === 0 && cvilleWalk.modules.green.trunks([-900, 10000, -500, 10450])?.length > 0 && cvilleWalk.street(), null, {timeout: 22000 + 20000 * SLOW}).catch(async () => problems.push("the city does not become whole: " + await page.evaluate(() => JSON.stringify({loading: cvilleWalk.loading, near: cvilleWalk.nearby, trees: cvilleWalk.modules.green.trunks([-900, 10000, -500, 10450])}).slice(0, 200))));
    console.log(`  ${hung.size} files held back, ${early} squares missing after the first look, whole after ${Math.round((Date.now() - from) / 1000)} s`);
    if (!hung.size) problems.push("no file was held back, so this check shows nothing");
    await report(name, page, problems);
  }
}
if (places.includes("walkers")) {
  // On Wertland Street, where people once jumped from one side to the other and under a car. Each car in a page of its own.
  for (const [k, name] of ["Hatchback", "Pickup", "Van"].entries()) {
    const {page, problems} = await open(false, {width: 480, height: 320});
    await sparing(page);
    await page.goto(`${origin}/walk/#-2249.2,-775,65.4`);
    await settled(page);
    await page.evaluate(() => cvilleWalk.modules.flight.start("drive"));
    await page.waitForFunction(() => { const s = cvilleWalk.modules.flight.car?.()?.state(); return s && !s.waiting; }, null, {timeout: 60000 * SLOW});
    for (let n = 0; n < k; n++) {
      const was = await page.locator("#driveName").innerText();
      await page.evaluate(() => document.querySelector("#driveKind").click());
      await page.waitForFunction(was => document.querySelector("#driveName").innerText !== was, was, {timeout: 30000 * SLOW}).catch(() => problems.push("the car does not change"));
    }
    const r = await page.evaluate(runOver, {tries: Number(process.env.TRIES || 250), ms: 75000, seed: 11 + k});
    console.log(`  ${name}: ${r.tries} tries, ${r.steps} steps, the car stood still for somebody in ${r.met}, began over somebody in ${r.over}`);
    if (r.moved || r.entered) problems.push(`the car moved over somebody in ${r.moved} steps, and somebody came under it in ${r.entered}: ${JSON.stringify(r.first)}`);
    if (r.tries < 60 || r.met < r.tries / 10) problems.push(`too few tries to know: ${JSON.stringify(r)}`);
    await report(`walkers and the ${name.toLowerCase()}`, page, problems);
  }
}
if (places.includes("bumps")) {
  // The car never gets stuck: at ten places it drives into what is there at random, more than a thousand times in all, and each time Brake or Go gets it away.
  const spots = {"6th Street Northeast": [2618, -2260, 297], "Lewis Mountain": [-6566, 1009, 90], "University Avenue": [-2978, -883, 110], "Water Street": [2375, -2530, 10], "the Belmont Bridge": [3700, -3500, 0], "Pantops": [12486, -2407, 100],
    "Stonefield": [-695, 10226, 120], "the Rotunda": [-4060, -252, 0], "West Market Street": [1660, -1120, 5], "Locust Avenue": [4200, 1200, 30]}, all = {bumps: 0, stuck: 0};
  const {page, problems} = await open(false, {width: 480, height: 320});
  await sparing(page);
  await page.goto(`${origin}/walk/#2618,-2260,297`);
  await settled(page);
  const sits = () => page.waitForFunction(() => { const s = cvilleWalk.modules.flight.car?.()?.state(); return s && !s.waiting && !s.left; }, null, {timeout: 60000 * SLOW})
    .catch(async () => { throw new Error("nobody gets into the car: " + await page.evaluate(() => document.querySelector("#notice").textContent + JSON.stringify(cvilleWalk.modules.flight.car?.()?.state()))); });
  for (const [k, [name, [x, y, h]]] of Object.entries(spots).entries()) {
    await page.evaluate(at => { cvilleWalk.modules.flight.stop(); cvilleWalk.modules.movement.goTo(...at); }, [x, y, h]);
    await pass(page, 10);
    await settled(page);
    await page.evaluate(() => cvilleWalk.modules.flight.start("drive"));
    await sits();
    await pass(page, 10);
    const r = await page.evaluate(intoThings, {bumps: 130, seed: 7 + k, kind: ["hatch16", "pickup94", "van19"][k % 3], ms: 30000});
    console.log(`  ${name}: ${r.bumps} bumps at ${r.places} spots, ${Math.round(r.off * 100)}% of the drive off the street, ${r.excused} times somebody in the way`);
    all.bumps += r.bumps;
    if (r.refused.length) problems.push(`${name}: with the way free, the car does not move in ${r.refused.length} of ${r.asked} tries: ${r.refused.slice(0, 3).join("; ")}`);
    if (r.stuck.length) problems.push(`${name}: the car is stuck at ${r.stuck.slice(0, 3).join("; ")}`);
    problems.push(...r.faults.slice(0, 2).map(f => `${name}: ${f}`));
  }
  // On a street that leans far to one side no wheel stands in the air: Thomas Jefferson Parkway.
  await page.evaluate(() => { cvilleWalk.modules.flight.stop(); cvilleWalk.modules.movement.goTo(8745, -10717.4, 307.4); });
  await pass(page, 10);
  await settled(page);
  await page.evaluate(() => cvilleWalk.modules.flight.start("drive"));
  await sits();
  const air = await wheelsOff(page, 0.45);
  if (air.length) problems.push("wheels off Thomas Jefferson Parkway: " + air.slice(0, 4).join("; "));
  if (all.bumps < 1000) problems.push(`only ${all.bumps} bumps`);
  await report("a car that bumps into things", page, problems);
}
if (places.includes("keyboard")) {
  const {page, problems} = await open();
  await sparing(page);
  await page.setViewportSize({width: 1280, height: 800});
  const visit = async link => {
    await page.goto(`${origin}/walk/${link}`);
    await settled(page);
  };
  await keyboardChecks(page, problems, visit).catch(e => problems.push(said(e)));
  await report("the walk without a mouse", page, problems);
}
if (places.includes("homes")) {
  const {page, problems} = await open();
  await sparing(page);
  await findHomes(page, problems).catch(e => problems.push(said(e)));
  await report("Find homes", page, problems);
}
if (places.includes("address")) {
  const {page, problems} = await open();
  await sparing(page);
  await addressChecks(page, problems).catch(e => problems.push(said(e)));
  await report("the page's address", page, problems);
}
const isScreens = p => /^screens(-|$)/.test(p);
for (const p of places.filter(isScreens)) await screenChecks(p.split("-")[1]);
for (const place of places.filter(p => !isScreens(p) && p !== "keyboard" && p !== "starts" && p !== "stuck" && p !== "walkers" && p !== "bumps" && p !== "homes" && p !== "address" && !isDrone(p))) {
  const {page, problems} = await open();
  const asked = [];
  page.on("request", r => asked.push(new URL(r.url()).pathname));
  try {
    await page.goto(`${origin}/walk/${options.mode === "geometry" ? "?mode=geometry" : ""}#${place}`);
    // The lamps, signals, cars and people are worked out in slices once the street is on screen. Nothing a visitor does then may ask for
    // them at once, or a phone stands still for seconds. All of this runs in one go, so a plan that is there afterwards was forced.
    if (place === "downtown-mall" && options.mode !== "geometry") {
      const forced = await page.waitForFunction(() => {
        const W = window.cvilleWalk, life = W?.modules?.life;
        if (!W?.ready || W.opening) return false;
        if (!life.waiting()) return ["the street life was there before the cover lifted, so this shows nothing"];
        const $ = s => document.querySelector(s), got = [], key = (type, name, code) => $("#scene").dispatchEvent(new KeyboardEvent(type, {key: name, code, bubbles: true}));
        const shut = () => $(".panel:not([hidden]) [data-close]")?.click();
        const acts = {"a tap": () => [[0.5, 0.45], [0.2, 0.4], [0.8, 0.5], [0.5, 0.75]].forEach(([x, y]) => W.pick(innerWidth * x, innerHeight * y)), "a key": () => (key("keydown", "w", "KeyW"), key("keyup", "w", "KeyW")),
          Walk: () => ($("#walk").click(), $("#walk").click()), Bike: () => ($("#bike").click(), $("#walk").click(), $("#walk").click()), Menu: () => ($("#menuButton").click(), shut()),
          "Where to?": () => ($("#whereButton").click(), ($("#search").value = "avon"), $("#search").dispatchEvent(new Event("input", {bubbles: true})), $("#whereButton").click(), shut()),
          "the round map": () => ($("#map").click(), $("dialog[open]")?.close()), Enter: () => (key("keydown", "Enter", "Enter"), key("keyup", "Enter", "Enter"))};
        for (const [name, act] of Object.entries(acts)) {
          act();
          if (!life.waiting()) return [...got, name + " makes the whole street life at once"];
        }
        W.modules.ui.hideInfo();
        W.modules.movement.setWalking(false);
        W.modules.movement.goPlace(W.ctx.data.manifest.places.find(p => p.key === "downtown-mall").point[0] / 10, W.ctx.data.manifest.places.find(p => p.key === "downtown-mall").point[1] / 10, W.ctx.data.manifest.start.heading_deg);
        return ["fine"];
      }, null, {timeout: 90000 * SLOW, polling: "raf"}).then(h => h.jsonValue());
      if (forced[0] !== "fine") problems.push("right after the cover lifts: " + forced);
    }
    // The street that opens has kerbs wherever the one of the whole walk has them. At Boar's Head it once had none.
    const kerbs = () => page.evaluate(() => !!cvilleWalk.ctx.data.section(cvilleWalk.ctx.state.x, cvilleWalk.ctx.state.y).illustration.curbs);
    await page.waitForFunction(() => window.cvilleWalk?.ready && !cvilleWalk.opening, null, {timeout: 90000 * SLOW, polling: "raf"});
    const first = await page.evaluate(() => !cvilleWalk.ctx.data.whole) ? await kerbs() : null; // null: the whole walk was in already, so this shows nothing
    await page.waitForFunction(() => window.cvilleWalk?.ready && cvilleWalk.ctx.data.whole && cvilleWalk.stats().settled && document.querySelector("#cover").hidden, null, {timeout: 90000 * SLOW, polling: 500});
    if (first !== null && first !== await kerbs()) problems.push("the first street and the one of the whole walk do not both have kerbs: " + first);
    await page.waitForTimeout(1000);
    await page.screenshot({path: join(options.out, `${place}-${options.size}-${options.mode}.jpg`), type: "jpeg", quality: 80});
    // A storm drain with asphalt all round it is a flat grate, not a raised curb opening. No drawn parked car stands on a crossing or an island.
    // An old year has no cars or people of today: Vinegar Hill opens in 1920, and is asked again below, once it is back in today.
    const lively = () => options.mode === "geometry" ? null : page.waitForFunction(() => cvilleWalk.modules.life.near(0, 0, 1), null, {timeout: 60000 * SLOW}).catch(() => problems.push("the street life did not come"));
    if (!await page.evaluate(() => cvilleWalk.modules.then.on())) await lively();
    const flat = await page.evaluate(() => {
      const {modules, ctx} = cvilleWalk, {x, y} = ctx.state;
      return [modules.drains.raised().slice(0, 3).map(d => Math.round(d.x) + "," + Math.round(d.y)), (modules.life.near(x, y, 500)?.inTheWay || []).slice(0, 3)];
    });
    if (flat[0].length) problems.push("storm drains stand up in the middle of the road at " + flat[0].join(" "));
    if (flat[1].length) problems.push("cars are parked on a crossing or a traffic island at " + flat[1].join(" "));
    // A place that is gone opens in the year of its map, and the next place turns back to today. The checks below are about today's city.
    if (place === "vinegar-hill") {
      const year = () => page.evaluate(() => cvilleWalk.modules.then.on()), turned = want => page.waitForFunction(y => cvilleWalk.modules.then.on() === y && cvilleWalk.stats().settled, want, {timeout: 60000 * SLOW, polling: 500}).catch(() => {});
      if (await year() !== 1920) problems.push("Vinegar Hill does not open in 1920");
      const choose = key => page.evaluate(k => document.querySelector(`#placeList [data-key="${k}"]`).click(), key);
      for (const [key, want] of [["west-main", 0], [place, 1920]]) {
        await choose(key);
        await turned(want);
        if (await year() !== want) problems.push(`the list of places opens ${key} in ${await year() || "today's city"}`);
      }
      const address = () => page.evaluate(() => location.search + location.hash);
      await page.evaluate(() => document.querySelector('#then [data-year="0"]').click());
      await turned(0);
      // A reload, or a link copied from the address bar, opens the year on the screen.
      if (/then=|#vinegar-hill/.test(await address())) problems.push("the page's address still asks for 1920 after Today: " + await address());
      await page.evaluate(() => document.querySelector('#then [data-year="1920"]').click());
      await turned(1920);
      if (!/[?&]then=1920\b/.test(await address())) problems.push("the page's address does not say 1920: " + await address());
      await page.evaluate(() => document.querySelector('#then [data-year="0"]').click());
      await turned(0);
      await lively();
    }
    // Under the round map stands the street the walker is on, in full.
    const bar = await page.evaluate(() => {
      const el = document.querySelector("#vicinity b"), box = document.querySelector("#map").getBoundingClientRect(), mv = cvilleWalk.modules.movement, street = mv.street();
      const p = mv.position(), [here, ft] = cvilleWalk.ctx.data.manifest.places.map(q => [q.name, Math.hypot(q.point[0] / 10 - p.x, q.point[1] / 10 - p.y)]).sort((a, b) => a[1] - b[1])[0];
      return {street, here: ft < 1500 ? here : "", near: mv.away() > 60, text: el?.textContent || "", cut: !!el && el.scrollWidth > el.clientWidth + 1 && el.textContent.length < 22, out: box.left < 0 || box.right > innerWidth || box.bottom > innerHeight};
    });
    // Records only says so at the top, with the way back, and its key is in What is real?.
    if (options.mode === "geometry") {
      if (!/Only what is on record/.test(await page.locator("#banners").innerText())) problems.push("nothing on the screen says that only records are shown");
      await menu(page, "real");
      if (!await page.locator("#geoKey").isVisible() || await page.locator("#records").getAttribute("aria-checked") !== "true") problems.push("What is real? has no key of Records only, or its switch is off");
      await shut(page);
    }
    // Nothing of the first screen lies on anything at the widths where its layout changes.
    if (place === "downtown-mall" && width >= 791 && options.mode !== "geometry") {
      for (const w of [570, 700, 800, 960, 1180, 1190]) {
        await page.setViewportSize({width: w, height});
        await page.waitForTimeout(200);
        const over = await overlaps(page);
        if (over.length) problems.push(`on the first screen at ${w} px: ${over.join(", ")}`);
      }
      await page.setViewportSize({width, height});
    }
    // A phone shortens some words, such as "Street" to "St". A street with the place's own name, such as West Main Street, shows as the place.
    const short = {Street: "St", Avenue: "Ave", Road: "Rd", Square: "Sq", Parkway: "Pkwy", Boulevard: "Blvd", Drive: "Dr", Lane: "Ln", Place: "Pl", Terrace: "Ter", Court: "Ct", Northwest: "NW", Northeast: "NE", Southwest: "SW", Southeast: "SE"};
    const wanted = width < 791 ? bar.street.split(" ").map(w => short[w] || w).join(" ") : bar.street;
    if (bar.street && bar.text !== (bar.street === bar.here ? bar.street : (bar.near ? "Near " : "") + wanted)) problems.push(`the name under the round map is "${bar.text}", not "${wanted}"`);
    if (bar.cut || bar.out) problems.push("the name under the round map is cut off: " + bar.text);
    if (/^(the-corner|west-main)$/.test(place) && options.mode !== "geometry") {
      // Benches, planters and the rest are built a tile at a time once the trees and the shop names are in.
      const pieces = () => Object.values(cvilleWalk.modules.life.stats().plan.shopStreets || {}).reduce((a, n) => a + n, 0) > 60;
      if (!await page.waitForFunction(pieces, null, {timeout: 20000 * SLOW}).then(() => true, () => false)) problems.push("the shopping street has no furniture");
    }
    if (place === "the-corner" && options.mode !== "geometry") {
      // Rugby Road crosses the railway on its bridge: the walker is up on it, and down by the track when going along the track.
      const up = await page.evaluate(async () => {
        const {ctx, modules} = cvilleWalk, d = ctx.data.decks.list.find(d => d.name === "Rugby Road" && !d.join), k = Math.round((d.over[0] + d.over[1]) / 2), [x, y, z] = d.point(k, 0), out = [];
        const h = Math.atan2(d.dir[k][0], d.dir[k][1]) * 180 / Math.PI, bridge = modules.decks;
        modules.movement.goTo(x, y, h);
        for (let i = 0; i < 200 && Math.abs(ctx.camera.position.y - z - 5.5) > 0.5; i++) await new Promise(r => setTimeout(r, 50));
        out.push(ctx.camera.position.y - z - 5.5, z - ctx.data.terrain.surface(x, y), bridge.level(x, y, d.dir[k][1], -d.dir[k][0]));
        return out;
      });
      if (Math.abs(up[0]) > 0.5 || up[1] < 12 || up[2] !== null) problems.push("Rugby Road does not cross the railway on its bridge: " + up);
      // Below the bridge and off the street, a step must not carry the walker up through the deck.
      const below = await page.evaluate(async () => {
        const {ctx, modules} = cvilleWalk, d = ctx.data.decks.list.find(d => d.name === "Rugby Road" && !d.join), k = Math.round((d.over[0] + d.over[1]) / 2), [x, y] = d.point(k, d.left + 40), h = Math.atan2(d.dir[k][0], d.dir[k][1]) * 180 / Math.PI;
        const wait = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))), feet = () => ctx.camera.position.y - 5.5 - ctx.data.terrain.surface(ctx.camera.position.x, -ctx.camera.position.z);
        // A link to the far edge of the bridge's sidewalk opens up on the bridge.
        modules.movement.goTo(...d.point(k, 1.5 - d.right).slice(0, 2), h);
        await wait();
        const side = feet();
        modules.movement.goTo(x, y, h + 90);
        for (let i = 0; i < 6; i++) modules.movement.stepBy(8); // all before the next frame, as on a slow computer
        await wait();
        const ft = feet();
        modules.movement.goTo(...d.point(k, 0).slice(0, 2), h);
        await wait();
        return [ft, side];
      });
      if (Math.abs(below[0]) > 1) problems.push("a step under Rugby Road's bridge went up " + below[0].toFixed(1) + " ft");
      if (below[1] < 12) problems.push("a link to the sidewalk of Rugby Road's bridge opens below it");
      await page.evaluate(() => cvilleWalk.modules.movement.lookAhead());
      await page.waitForFunction(() => cvilleWalk.stats().settled, null, {timeout: 60000 * SLOW, polling: 250});
      // Cars and people can stand in front, so a few spots on the road ahead are tapped.
      const card = await page.evaluate(() => [[0.5, 0.9], [0.45, 0.8], [0.55, 0.8], [0.5, 0.7], [0.4, 0.9], [0.6, 0.9]].some(([u, v]) => {
        cvilleWalk.pick(innerWidth * u, innerHeight * v);
        return /^Rugby Road, bridge/.test(document.querySelector("#info h2")?.textContent || "") && /lidar/.test(document.querySelector("#info").innerText);
      }));
      if (!card) problems.push("a tap on the bridge does not open its record");
      await page.screenshot({path: join(options.out, `bridge-${options.size}.jpg`), type: "jpeg", quality: 80});
      // The railway crosses University Avenue on its bridge, and the walker stays on the street below it.
      await page.evaluate(async () => {
        const {ctx, modules} = cvilleWalk, d = ctx.data.decks.list.find(d => d.kind === "rail" && d.name.startsWith("University Avenue")), k = Math.round((d.spans[0][0] + d.spans[0][1]) / 2), [x, y] = d.point(k, 0);
        const s = ctx.data.nav.sample(ctx.data.nav.nearest(x, y, {maxDist: 60}));
        modules.movement.goTo(x - s.dx * 60, y - s.dy * 60, Math.atan2(s.dx, s.dy) * 180 / Math.PI);
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); // until then the old spot still counts as settled
      });
      await page.waitForFunction(() => cvilleWalk.stats().settled, null, {timeout: 60000 * SLOW, polling: 250});
      await page.waitForTimeout(1000); // the view turns to face the bridge
      await pass(page);
      const over = await page.evaluate(() => [0.3, 0.35, 0.25, 0.4, 0.2, 0.45].some(v => [0.5, 0.4, 0.6, 0.3, 0.7].some(u => {
        cvilleWalk.pick(innerWidth * u, innerHeight * v);
        return /^Railway over University Avenue/.test(document.querySelector("#info h2")?.textContent || "");
      })));
      if (!over) problems.push("a tap on the railway bridge does not open its record");
      await page.screenshot({path: join(options.out, `railway-${options.size}.jpg`), type: "jpeg", quality: 80});
      // The walk comes last: every 110 ft the trees are planted anew, which takes minutes where the browser draws in software.
      const rail = await page.evaluate(async () => {
        const {ctx, modules} = cvilleWalk, d = ctx.data.decks.list.find(d => d.kind === "rail" && d.name.startsWith("University Avenue")), k = Math.round((d.spans[0][0] + d.spans[0][1]) / 2), [x, y] = d.point(k, 0), low = ctx.data.terrain.surface;
        const s = ctx.data.nav.sample(ctx.data.nav.nearest(x, y, {maxDist: 60})), mv = modules.movement, cam = ctx.camera.position, frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        const out = {high: modules.decks.rail(x, y) - low(x, y), off: 0, gone: 0, shut: 0, banks: 0, open: 0};
        // In from one side and out at the other, a step at a time, along the street line.
        mv.goTo(x - s.dx * 60, y - s.dy * 60, Math.atan2(s.dx, s.dy) * 180 / Math.PI);
        await frame();
        const from = [cam.x, -cam.z];
        for (let i = 0; i < 15; i++) {
          mv.stepBy(8);
          if (i % 3 !== 2) continue;
          // The eye climbs a slope over a few frames, so give it time before measuring.
          let off = Infinity;
          for (let n = 0; n < 60 && off > 0.5; n++) {
            await frame();
            off = Math.abs(cam.y - 5.5 - low(cam.x, -cam.z));
          }
          out.off = Math.max(out.off, off);
        }
        out.gone = Math.hypot(cam.x - from[0], -cam.z - from[1]);
        // The same way on foot, to the side of the street line: nothing stops the walker, who stays on the ground.
        const at = ft => [x + s.dx * ft - s.dy * 8, y + s.dy * ft + s.dx * 8];
        for (let ft = -60; ft < 60; ft += 2) if (!modules.decks.may(at(ft), at(ft + 2), low(...at(ft)))) out.shut++;
        // A bank stops a walker who comes up to it from the side.
        for (const r of ctx.data.decks.list.filter(d => d.kind === "rail")) for (let k = 0; k < r.n - 1; k++) for (const side of [1, -1]) {
          const p = o => r.point(k, side * (8.5 + o)).slice(0, 2);
          if (modules.decks.underBank(...p(3)) < 4) continue;
          out.banks++;
          let stopped = false;
          for (let o = 61; o > 3 && !stopped; o -= 2) stopped = !modules.decks.may(p(o), p(o - 2), low(...p(o)));
          if (!stopped) out.open++;
        }
        return out;
      });
      if (rail.high < 13 || rail.off > 1) problems.push("the railway does not pass over the walker on University Avenue: " + JSON.stringify(rail));
      if (rail.gone < 100 || rail.shut) problems.push("the way under the railway on University Avenue is shut: " + JSON.stringify(rail));
      if (rail.banks < 20 || rail.open) problems.push("a walker can go into the bank of the railway: " + JSON.stringify(rail));
    }
    if (place === "the-corner") {
      // Away from the street the name says "Near". It is written a few times a second, or once a frame on a slow computer.
      const off = await page.evaluate(async () => {
        const mv = cvilleWalk.modules.movement, said = () => document.querySelector("#vicinity b")?.textContent || "", wait = ms => new Promise(r => setTimeout(r, ms));
        mv.goPlace(-3339, -487, 0);
        await wait(1000);
        const a = mv.position(), h = a.yaw + Math.PI / 2;
        for (const ft of [70, 80, 90, 100, 120, -70, -80, -90, -100, -120]) {
          mv.goTo(a.x + Math.sin(h) * ft, a.y + Math.cos(h) * ft, a.yaw * 180 / Math.PI);
          if (mv.away() < 61 || !mv.street()) continue;
          for (let n = 0; n < 80 && !said().startsWith("Near "); n++) await wait(250);
          return said();
        }
        return "";
      });
      if (!/^Near ./.test(off)) problems.push(`the name under the round map is "${off}" away from the street, not "Near"`);
    }
    const read = await cards(page);
    problems.push(...read.bad);
    if (!read.kinds) problems.push("no building card could be opened");
    if (place === "downtown-mall") {
      if (!read.estimated) problems.push("no building with an Overture height near the Downtown Mall to check");
      // "What is real?" gives the landing page's lists.
      await menu(page, "real");
      const here = await realLists(page, "#real .real-lists");
      if (!await page.locator("#real").isVisible() || !here.length || (listed.length && here.join() !== listed.join())) problems.push("the walk's What is real? is not the landing page's list");
      await page.screenshot({path: join(options.out, `real-${options.size}.jpg`), type: "jpeg", quality: 80});
      await shut(page);
      // A shop is found by its name, and choosing it leads there and opens what is known of it.
      const back = await page.evaluate(() => ({...cvilleWalk.ctx.state}));
      await page.locator("#whereButton").click();
      await page.locator("#search").fill("mudhouse");
      await page.waitForFunction(() => /Mudhouse[\s\S]*Cafe, /.test(document.querySelector("#results").innerText), null, {timeout: 8000 * SLOW}).catch(() => problems.push("the search does not find a shop by its name"));
      await page.screenshot({path: join(options.out, `search-${options.size}.jpg`), type: "jpeg", quality: 80});
      await page.locator("#search").press("Enter");
      await page.waitForTimeout(800);
      const shop = await page.evaluate(() => ({card: document.querySelector("#info").innerText, x: cvilleWalk.ctx.state.x, y: cvilleWalk.ctx.state.y}));
      if (!/Mudhouse[\s\S]*Cafe, /.test(shop.card) || !/OpenStreetMap/.test(shop.card) || Math.hypot(shop.x - 1948, shop.y + 1950) > 200) problems.push("choosing a shop does not lead to it: " + JSON.stringify(shop));
      await page.screenshot({path: join(options.out, `shop-${options.size}.jpg`), type: "jpeg", quality: 80});
      await page.evaluate(b => cvilleWalk.modules.movement.goTo(b.x, b.y, b.heading), back);
      await page.waitForTimeout(800);
      // Sound is off on a first visit, a tap on its button turns it on, and the choice is kept.
      const sound = () => page.locator("#sfx").getAttribute("aria-pressed");
      if (await sound() !== "false") problems.push("sound is on at a first visit");
      await page.locator("#menuButton").click();
      await page.locator("#sfx").click();
      if (await sound() !== "true" || !await page.evaluate(() => JSON.parse(localStorage.getItem("open-cambridge.sfx.v1")).on)) problems.push("the sound button does not turn sound on");
      await page.locator("#sfx").click();
      if (await sound() !== "false") problems.push("the sound button does not turn sound off");
      await shut(page);
      // A tap can land on a tree or the sky, so try a few spots: one must open a card with its historic district.
      const facts = () => /architectural design control district/.test(document.querySelector("#parcelFacts")?.innerText || "");
      let found = false;
      for (const [u, v] of [[0.7, 0.42], [0.95, 0.42], [0.8, 0.3], [0.05, 0.55], [0.6, 0.4]]) {
        await page.evaluate(([x, y]) => cvilleWalk.pick(x, y), [width * u, height * v]);
        if ((found = await page.waitForFunction(facts, null, {timeout: 4000 * SLOW}).then(() => true, () => false))) break;
      }
      if (!found) problems.push("no building card showed its City facts");
      // The same card has the City's value and past sales, or says why not.
      else if (!await page.waitForFunction(() => /City value, 20\d\d: \$|separate property records/.test(document.querySelector("#homeFacts")?.innerText || ""), null, {timeout: 4000 * SLOW}).then(() => true, () => false)) problems.push("no building card showed its City value");
      // It says which parts of the roof are measured and which are a guess.
      else if (options.mode !== "geometry" && !/Roof shape[\s\S]*Roof colour/.test(await page.locator("#info").innerText())) problems.push("no building card says what is known of its roof");
      await page.screenshot({path: join(options.out, `card-${options.size}.jpg`), type: "jpeg", quality: 80});
      // The Omni hotel is drawn with its tower and its low base, not as one box.
      const omni = await page.evaluate(() => cvilleWalk.modules.buildings.near(1559, -1757, 100).filter(r => r.row === 5533).map(r => Math.round(r.height)));
      if (omni.length < 2 || Math.max(...omni) - Math.min(...omni) < 40) problems.push("the Omni hotel has roof heights " + omni);
      // Storm drains: some are drawn on the Mall, and a tap on one that is in view opens its record.
      // They are built a little in each frame, so a slow computer draws them late. Then a passer-by can stand in front of one, so keep trying for a while.
      if (options.mode !== "geometry") {
        // With no graphics card a frame can take seconds, and the drains get a few thousandths of one. So stop drawing and build in large slices, as under the opening cover.
        await page.evaluate(() => (cvilleWalk.covered = 1));
        await page.waitForFunction(() => cvilleWalk.modules.drains.placed().length, null, {timeout: 60000 * SLOW}).catch(() => problems.push("no storm drain was drawn"));
        await page.evaluate(() => (cvilleWalk.covered = 0));
      }
      const drained = await page.evaluate(async tries => {
        const {modules, ctx, pick} = cvilleWalk, geometry = ctx.state.mode === "geometry", cam = ctx.camera, v = cam.position.clone(), opened = new Set();
        for (let k = 0; k < tries; k++) {
          const list = geometry ? ctx.data.drains : modules.drains.placed();
          for (const d of list.filter(d => Math.hypot(d.x - cam.position.x, d.y + cam.position.z) < 150)) {
            v.set(d.x, ctx.data.terrain.surface(d.x, d.y) + 0.3, -d.y).project(cam);
            if (v.z > 1 || Math.abs(v.x) > 0.95 || Math.abs(v.y) > 0.95) continue;
            pick((v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight);
            if (/^Storm drain/.test(document.querySelector("#info h2")?.textContent || "") && !document.querySelector("#info").hidden) return "";
            opened.add(document.querySelector("#info h2")?.textContent || "nothing");
          }
          await new Promise(r => setTimeout(r, 250));
        }
        return "no storm drain could be tapped. Taps opened: " + ([...opened].join(", ") || "none was in view");
      }, 40 * SLOW);
      if (drained) problems.push(drained);
      if (options.mode !== "geometry") {
        // With the City layers off the drains go, and with them on again they come back.
        const drains = async want => {
          await page.evaluate(() => {
            cvilleWalk.covered = 1; // build in large slices, as under the opening cover: frames are slow here
            document.querySelector("#city").click();
          });
          return page.waitForFunction(w => cvilleWalk.ready && cvilleWalk.stats().settled && !!cvilleWalk.modules.drains.placed().length === w, want, {timeout: 20000 * SLOW}).then(() => page.waitForTimeout(800))
            .then(() => page.evaluate(w => !!cvilleWalk.modules.drains.placed().length === w, want), () => false);
        };
        if (!await drains(false)) problems.push("storm drains stay when the City layers are off");
        if (!await drains(true)) problems.push("storm drains do not come back with the City layers");
        await page.evaluate(() => (cvilleWalk.covered = 0));
      }
      await page.screenshot({path: join(options.out, `drain-${options.size}-${options.mode}.jpg`), type: "jpeg", quality: 80});
      // The city map: a tap off the streets goes nowhere, and a tap across town, then Go here, moves the walker.
      const where = () => page.evaluate(() => (({x, y}) => [x, y])(cvilleWalk.modules.movement.position()));
      await page.evaluate(() => document.querySelector("#info .close")?.click()); // on a phone the round map waits while a card is open
      const from = await where(), wide = await page.locator("#map").click().then(() => page.locator("#cityCanvas").boundingBox());
      await page.waitForFunction(() => cvilleWalk.modules.ui.cityMap().view().buildings, null, {timeout: 15000 * SLOW});
      await page.waitForTimeout(400);
      await page.screenshot({path: join(options.out, `map-${options.size}.jpg`), type: "jpeg", quality: 80});
      await page.mouse.click(wide.x + 4, wide.y + wide.height - 40);
      if (await page.locator("#cityGo").isVisible()) problems.push("the city map offers to go where there is no street");
      // The map of 1907: a note comes first, then the old map up to a line that the hand and the keys move.
      const view = () => page.evaluate(() => cvilleWalk.modules.ui.cityMap().view()), kept = await view(), old = () => page.evaluate(() => cvilleWalk.modules.ui.cityMap().old());
      await page.locator("#cityOld").click();
      if ((await old()).on) problems.push("the map of 1907 shows before its note");
      await page.keyboard.press("Shift+Tab");
      if (await page.evaluate(() => document.querySelector("#cityMap").contains(document.activeElement) && !document.activeElement.closest("#cityOldNote") && document.activeElement.id !== "cityMap")) problems.push("the keyboard leaves the open note about 1907");
      await page.locator("#cityOldNo").focus();
      await page.keyboard.press("Escape");
      if (!await page.locator("#cityCanvas").isVisible() || await page.locator("#cityOldNote").isVisible()) problems.push("Escape does not put away only the note about 1907");
      await page.locator("#cityOld").click();
      await page.locator("#cityOldYes").click();
      // The walker stands on the Mall, which 1907 covers, so the map stays with the walker, even before the pictures are here.
      await page.waitForFunction(() => cvilleWalk.modules.oldmap.covers(2591, -2218), null, {timeout: 15000 * SLOW}).catch(() => {});
      await page.waitForTimeout(300);
      const seen = await view(), me = await where();
      if (Math.hypot(seen.cx - me[0], seen.cy - me[1]) > 60) problems.push("the first look at 1907 does not stay with the walker");
      // Pink brick on the map of 1907, left of the line; none of it on today's map, right of the line.
      const pink = () => page.evaluate(() => {
        const c = document.querySelector("#cityCanvas"), at = cvilleWalk.modules.ui.cityMap().old().line * c.width / c.clientWidth, d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data, n = [0, 0];
        for (let i = 0; i < d.length; i += 4) if (d[i] - d[i + 1] > 45 && d[i] - d[i + 1] < 100 && d[i] > 190 && d[i + 2] > 130) n[(i / 4) % c.width < at ? 0 : 1]++;
        return n;
      });
      if (!await page.waitForFunction(() => performance.getEntriesByType("resource").filter(r => r.name.includes("/oldmap/1907/") && r.name.endsWith(".webp")).length > 5, null, {timeout: 15000 * SLOW}).then(() => true, () => false)) problems.push("the pictures of 1907 do not load");
      await page.waitForTimeout(1200);
      await page.screenshot({path: join(options.out, `map-1907-${options.size}.jpg`), type: "jpeg", quality: 80});
      const [then, now] = await pink(), was = (await old()).line;
      if (then < 500 || now > then / 10) problems.push(`the map of 1907 has ${then} pink pixels on its side and ${now} on today's`);
      await page.locator("#citySplit").focus();
      for (let i = 0; i < 20; i++) await page.keyboard.press("ArrowLeft");
      const keyed = (await old()).line;
      if (keyed > was - 40) problems.push("the arrow keys do not move the line between 1907 and today");
      const grip = await page.locator("#citySplit").boundingBox();
      await page.mouse.move(grip.x + keyed, grip.y + 24);
      await page.mouse.down();
      await page.mouse.move(grip.x + keyed + 60, grip.y + 24, {steps: 4});
      await page.mouse.up();
      if (Math.abs((await old()).line - keyed - 60) > 12) problems.push("dragging does not move the line between 1907 and today");
      await page.locator("#cityOld").click();
      if ((await old()).on || await page.locator("#citySplit").isVisible()) problems.push("the map of 1907 stays on");
      // Every layer of the city map draws something, and shows its key and its source. The whole city is in view, since some are only by the river.
      await page.evaluate(() => {
        const map = cvilleWalk.modules.ui.cityMap();
        map.look(map.view().fit, 1000, 1000);
        dispatchEvent(new Event("resize")); // draws it sharp now, not when the hand rests
      });
      await page.waitForTimeout(500);
      // The resize empties the picture until the next frame, which can be over half a second away on a slow computer.
      await page.waitForFunction(() => document.querySelector("#cityCanvas").getContext("2d").getImageData(0, 0, 1, 1).data[3] === 255, null, {timeout: 15000 * SLOW});
      // Counts the dots of the picture that a layer changes. A few change by a shade each time the browser draws the same map.
      const changed = () => page.evaluate(() => {
        const c = document.querySelector("#cityCanvas"), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data, was = (window.plainMap ||= d);
        let n = 0;
        for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - was[i]) + Math.abs(d[i + 1] - was[i + 1]) + Math.abs(d[i + 2] - was[i + 2]) > 60) n++;
        return n;
      });
      await changed();
      // Made-up closures, so the check does not depend on the day: one is on, one is ahead and one is over. The real list can be empty.
      const lot = (x, y) => [[x, y, 900, 0, 0, 900, -900, 0]], closures = [[0, lot(0, 0), "on", "2020-01-01", "2999-01-01"], [0, lot(2000, 0), "ahead", "2998-01-01", "2999-01-01"], [0, lot(4000, 0), "over", "2020-01-01", "2020-02-01"]];
      await page.route("**/data/maplayers/closures.json", r => r.fulfill({json: {read: "2026-12-30", rows: closures}}));
      const layers = await page.evaluate(() => [...document.querySelector("#cityLayer").options].map(o => o.value).filter(Boolean));
      if (layers.length < 6) problems.push("the city map lists only " + layers.length + " layers");
      const colours = Object.fromEntries(JSON.parse(await readFile(new URL("../data/maplayers/index.json", import.meta.url), "utf8")).layers.map(l => [l.name, l.key.length]));
      for (const l of layers) {
        await page.locator("#cityLayer").selectOption(l);
        await page.waitForFunction(() => cvilleWalk.modules.maplayers.loaded(), null, {timeout: 15000 * SLOW}).catch(() => problems.push(`the map layer ${l} does not load`));
        // Pictures in squares come a few at a time.
        let drawn = 0; // counting takes a second on GitHub's machine, so the last count is kept
        for (let i = 0; i < 40 * SLOW && drawn < 20; i++) await page.waitForTimeout(150), drawn = await changed();
        if (drawn < 20) problems.push(`the map layer ${l} draws nothing`);
        if (l === "closures") {
          const said = await page.evaluate(() => [450, 2450, 4450].map(x => cvilleWalk.modules.maplayers.at(x, 450, 10)).join());
          if (said !== "on,ahead,") problems.push("the closures on the map are " + said);
        }
        if (l === "land-2025") {
          const said = await page.evaluate(() => cvilleWalk.modules.maplayers.at(12000, 30000, 10));
          if (!said.endsWith("on the national map of 2025")) problems.push("a tap on the land cover says: " + said);
        }
        if (!await page.locator("#cityLayerKey a").count() || await page.locator("#cityLayerKey li").count() !== colours[l]) problems.push(`the map layer ${l} has no key or source`);
      }
      await page.screenshot({path: join(options.out, `map-layer-${options.size}.jpg`), type: "jpeg", quality: 80});
      await page.locator("#cityLayer").selectOption("");
      let left = Infinity; // a slow computer takes a while to draw the plain map again
      for (let i = 0; i < 20 * SLOW && left > 20; i++) await page.waitForTimeout(150), left = await changed();
      if (left > 20 || await page.locator("#cityLayerKey").isVisible()) problems.push(`a map layer stays on: ${left} dots still differ`);
      for (let i = 0; i < 9 && (await view()).k > kept.k * 1.05; i++) await page.locator("#cityOut").click();
      const [px, py] = await page.evaluate(() => cvilleWalk.modules.ui.cityMap().view().toScreen(-396, 6690)); // Rugby Road, far from the Mall
      await page.mouse.click(wide.x + px, wide.y + py);
      const name = await page.locator("#cityPick").innerText();
      await page.locator("#cityGo").click();
      const to = await where();
      if (Math.hypot(to[0] + 396, to[1] - 6690) > 1000 || Math.hypot(to[0] - from[0], to[1] - from[1]) < 5000) problems.push(`the city map went to ${to.map(Math.round)} for ${name}`);
      if (await page.evaluate(() => document.querySelector("#cityMap").open)) problems.push("the city map stayed open");
    }
    if (place === "amtrak-station") {
      // The shared list may hold no other city yet. Then no board stands here, and the list says so.
      const none = await page.evaluate(() => (cvilleWalk.modules.travel.show({version: 1, cities: []}), [cvilleWalk.modules.travel.at(), document.querySelector("#noCities").hidden, document.querySelectorAll("#cities a").length]));
      if (none[0] || none[1] || none[2]) problems.push("an empty list of cities is shown wrongly");
      // Two made-up cities: one that a train reaches and one that it does not.
      const city = (key, kind, reads_at) => ({key, city: key, name: "Open " + key, url: `https://${key}.example/`, reads_at, arrivals: [{name: key + " " + kind, kind, link: `https://${key}.example/#at=1,2,3`}]});
      await page.evaluate(list => cvilleWalk.modules.travel.show(list), {version: 1, cities: [{key: "charlottesville", arrivals: [{kind: "station", trains: ["railtown"]}]}, city("railtown", "station", true), city("skytown", "airport", false)]});
      const offered = await page.evaluate(() => [...document.querySelectorAll("#cities a")].map(a => a.href + " " + a.querySelector("span").textContent));
      if (!/^https:\/\/railtown\.example\/#at=1,2,3&from=charlottesville .*By train/.test(offered[0]) || !/^https:\/\/skytown\.example\/#at=1,2,3 .*By plane/.test(offered[1])) problems.push("trains, planes or links are wrong: " + offered);
      // The departures board: a tap opens the list of cities, and Geometry mode, which shows records only, has no board.
      const board = await page.evaluate(() => cvilleWalk.modules.travel.at());
      if (!!board !== (options.mode !== "geometry")) problems.push("the departures board is wrong for this mode");
      if (board) {
        await page.evaluate(({x, y}) => {
          const {ctx, pick} = cvilleWalk, v = ctx.camera.position.clone().set(x, ctx.data.terrain.surface(x, y) + 5.5, -y).project(ctx.camera);
          pick((v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight);
        }, board);
        if (!await page.locator("#travel").isVisible()) problems.push("a tap on the departures board opens nothing");
        else await page.locator("#travelClose").click();
      }
      await menu(page, "openTravel");
      const stood = await page.evaluate(() => cvilleWalk.modules.movement.position().yaw);
      await page.keyboard.press("ArrowLeft", {delay: 300});
      await page.keyboard.press("m");
      if (await page.evaluate(y => document.querySelector("#cityMap").open || cvilleWalk.modules.movement.position().yaw !== y, stood)) problems.push("keys pressed in the list of cities move the walker");
      await page.screenshot({path: join(options.out, `travel-${options.size}-${options.mode}.jpg`), type: "jpeg", quality: 80});
      if (!(await page.locator("#cities a").count()) || await page.evaluate(() => [...document.querySelectorAll("#cities a")].some(a => a.protocol !== "https:" || a.host === location.host))) problems.push("the list of cities is wrong");
      await page.locator("#travelClose").click();
      // Links from other cities: the right corner and heading, a way back only to a city we list, and the start for a spot far away.
      const go = async hash => {
        await page.evaluate(h => (location.hash = h), hash);
        await page.waitForTimeout(500);
        return page.evaluate(() => ({...cvilleWalk.modules.movement.position(), h: Math.round(cvilleWalk.modules.movement.position().yaw * 180 / Math.PI), back: document.querySelector("#backTo").hidden ? null : document.querySelector("#backLink").href, said: document.querySelector("#notice").textContent}));
      };
      const near = await go("#at=38.03186,-78.48023,297&from=railtown"), other = await go("#at=38.03186,-78.48023,90&from=//example.com"), far = await go("#at=38.8977,-77.0365,10");
      const turned = await go("#at=38.03186,-78.48023,297"), ahead = Math.cos(Math.atan2(turned.dx, turned.dy) - turned.yaw), back = await go("#at=38.03186,-78.48023,117");
      if (ahead < 0 || Math.cos(Math.atan2(back.dx, back.dy) - back.yaw) < 0) problems.push("Walk goes backwards after a link from another city");
      if (!/Downtown Mall/.test((await go("#at=-38,145,0")).said)) problems.push("a link to the other side of the world is not handled");
      if (Math.hypot(near.x - 2608, near.y + 1722) > 50 || near.h !== 297) problems.push("a link from another city landed at " + [near.x, near.y, near.h].map(Math.round));
      if (!/^https:\/\/railtown\.example/.test(near.back || "") || other.back) problems.push("the way back is wrong: " + [near.back, other.back]);
      if (Math.hypot(far.x - 2618, far.y + 2260) > 50 || !/outside the city/.test(far.said)) problems.push("a link to a spot outside the city is not explained");
    }
    if (place === "belmont") {
      // The years panel: 1920 leaves out newer buildings here and on the maps, a tap goes through them, and the close button brings them back.
      const state = () => page.evaluate(() => {
        const {modules, ctx} = cvilleWalk, all = modules.buildings.near(3940, -4224, 700), {time} = modules;
        return {gone: all.filter(r => time.gone(r.row)).length, wrong: all.filter(r => time.gone(r.row) && !(time.built(r.row) > time.year())).length, here: all.length,
          said: document.querySelector("#yearNow").textContent + " " + document.querySelector("#yearCount").textContent, life: ctx.world.getObjectByName("street life")?.visible, link: ctx.link()};
      });
      const details = () => page.waitForFunction(() => cvilleWalk.modules.buildings.stats().relief?.boxes, null, {timeout: 15000 * SLOW}).then(h => h.jsonValue());
      const drawn = options.mode === "geometry" ? 0 : await details();
      const before = await state();
      await menu(page, "past");
      await page.locator("#yearRange").fill("1920");
      await page.waitForFunction(() => /buildings standing today were here/.test(document.querySelector("#yearCount").textContent), null, {timeout: 15000 * SLOW});
      await page.waitForTimeout(1500);
      const old = await state();
      if (before.gone || !old.gone || old.gone === old.here || old.wrong || old.life || !/^1920 [\d,]+ buildings/.test(old.said) || !/year=1920/.test(old.link)) problems.push("the year 1920 is wrong: " + JSON.stringify(old));
      if (!/torn down are missing/.test(await page.locator("#years").innerText())) problems.push("the years panel does not say what is missing");
      await page.screenshot({path: join(options.out, `year-${options.size}-${options.mode}.jpg`), type: "jpeg", quality: 80});
      const tapped = await page.evaluate(() => {
        const {modules, pick, ctx} = cvilleWalk, seen = [];
        for (let u = 0.1; u < 1; u += 0.2) for (let v = 0.3; v < 0.6; v += 0.1) {
          pick(innerWidth * u, innerHeight * v);
          if (ctx.W.selected?.row !== undefined) seen.push(ctx.W.selected.row);
        }
        return seen.filter(r => modules.time.gone(r)).length;
      });
      if (tapped) problems.push(tapped + " taps opened a building that is not there in 1920");
      await page.locator("#yearRange").focus();
      await page.keyboard.press("ArrowRight");
      if (!/^1921 /.test((await state()).said)) problems.push("the arrow keys do not move the year");
      await page.locator("#yearsClose").click();
      const after = await state();
      if (after.gone || /year=/.test(after.link) || await page.locator("#years").isVisible()) problems.push("closing the years does not go back to today");
      if (drawn) {
        await page.waitForTimeout(500);
        const again = await details();
        if (again !== drawn) problems.push(`${again} pieces of near detail came back of ${drawn}`);
      }
    }
    // Forest and field are painted on open ground beyond the city line (cover.mjs), and Geometry mode paints none.
    if (place === "rio-hill") {
      const painted = await page.evaluate(() => {
        let n = 0;
        cvilleWalk.ctx.scene.traverse(o => o.userData.kind === "ground" && o.userData.painted?.some(p => p.layer === "land cover") && n++);
        return n;
      });
      if (!painted !== (options.mode === "geometry")) problems.push(`${painted} ground tiles show the national land cover`);
    }
    if (["stonefield", "pantops", "mill-creek", "belvedere"].includes(place)) {
      // Beyond the city line a card gives the State as its source, names the county's parcel, and shows no City facts.
      const card = await page.evaluate(() => {
        for (let u = 0.95; u > 0; u -= 0.1) for (let v = 0.35; v < 0.6; v += 0.05) {
          cvilleWalk.pick(innerWidth * u, innerHeight * v);
          if (cvilleWalk.ctx.W.selected?.row !== undefined) return document.querySelector("#info").textContent.replace(/\s+/g, " ");
        }
        return "";
      });
      for (const words of ["Virginia statewide record, Albemarle County", "Albemarle County parcel", "VGIN"]) if (!card.includes(words)) problems.push(`the county building card does not say "${words}"`);
      if (/City of Charlottesville records|Parcel GPIN|assessor/i.test(card)) problems.push("the county building card names a City record");
    }
    if (place === "pantops") {
      // When the models of the cars change, as they do once the detailed ones are in, the cars that stand stay until the new ones do.
      if (options.mode !== "geometry") {
        const parked = await page.evaluate(() => {
          const {ctx, modules} = cvilleWalk, was = modules.life.stats().carDetail.mode;
          const count = () => { let n = 0; ctx.world.traverse(o => { if (o.name === "parked cars") n += o.count; }); return n; };
          const got = [count()];
          modules.life.setCarDetail(was === "simple" ? "auto" : "simple");
          got.push(count());
          modules.life.setCarDetail(was);
          return got;
        });
        if (!(parked[0] > 0 && parked[1] > 0)) problems.push("the parked cars vanish when their models change: " + parked.join(" before, ") + " after");
      }
      // Free Bridge joins the city and Pantops: the walker is up on it, not down at the river.
      const [off, air] = await page.evaluate(async () => {
        const {ctx, modules} = cvilleWalk, d = ctx.data.decks.list.find(d => d.name === "US 250;VA 20" && !d.join), k = Math.round((d.over[0] + d.over[1]) / 2), [x, y, z] = d.point(k, 0);
        const back = modules.movement.position(), out = [];
        modules.movement.goTo(x, y, Math.atan2(d.dir[k][0], d.dir[k][1]) * 180 / Math.PI);
        for (let i = 0; i < 200 && Math.abs(ctx.camera.position.y - z - 5.5) > 0.5; i++) await new Promise(r => setTimeout(r, 50));
        out.push(ctx.camera.position.y - z - 5.5, z - ctx.data.terrain.surface(x, y));
        modules.movement.goTo(back.x, back.y, back.heading);
        return out;
      });
      if (Math.abs(off) > 0.5 || air < 12) problems.push(`Free Bridge is not walked on its deck: ${off.toFixed(1)} ft off it, and it is ${air.toFixed(1)} ft over the river`);
    }
    if (place === "airport") {
      // The runway is a record, so both modes draw it. The board lists cities that a plane reaches, and stands in Illustrated mode only.
      const city = {key: "skytown", city: "skytown", name: "Open skytown", url: "https://skytown.example/", reads_at: false, arrivals: [{name: "skytown airport", kind: "airport", link: "https://skytown.example/#at=1,2,3"}]};
      const card = await page.evaluate(() => {
        for (let v = 0.35; v < 0.6; v += 0.03) {
          cvilleWalk.pick(innerWidth / 2, innerHeight * v);
          if (cvilleWalk.ctx.W.selected?.row !== undefined) return document.querySelector("#info").textContent.replace(/\s+/g, " ");
        }
        return "";
      });
      if (!card.includes("Charlottesville-Albemarle Airport Terminal") || !/\d+(\.\d)? ft/.test(card)) problems.push("the terminal's card has no name or no height: " + card.slice(0, 200));
      const [board, runways] = await page.evaluate(c => {
        const {ctx, modules} = cvilleWalk;
        modules.travel.show({version: 1, cities: [c]});
        return [modules.travel.at("plane"), ctx.data.layers["osm:aeroway"].filter(f => f.tags.aeroway === "runway").length];
      }, city);
      if (!!board !== (options.mode !== "geometry")) problems.push("the airport's departures board is wrong for this mode");
      if (!runways) problems.push("the runway is missing");
      if (board) {
        await page.evaluate(({x, y}) => {
          const {ctx, pick, modules} = cvilleWalk;
          modules.movement.goSpot(x + 14, y - 5, 290);
          return new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => {
            const v = ctx.camera.position.clone().set(x, ctx.data.terrain.surface(x, y) + 5.5, -y).project(ctx.camera);
            done(pick((v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight));
          })));
        }, board);
        await page.screenshot({path: join(options.out, `airport-board-${options.size}.jpg`), type: "jpeg", quality: 80});
        if (!await page.locator("#travel").isVisible()) problems.push("a tap on the airport's departures board opens nothing");
        else await page.locator("#travelClose").click();
      }
    }
    if (place === "rivanna-trail") {
      // The walker starts on the trail, Walk stays on it, and the card carries them over the gap to the next stretch.
      const here = () => page.evaluate(() => {
        const mv = cvilleWalk.modules.movement, p = mv.position(), t = mv.trail();
        return {street: mv.street(), stretch: t?.stretch, onStreet: p.onStreet, off: cvilleWalk.ctx.data.trail.nav.nearest(p.x, p.y).dist,
          feet: cvilleWalk.camera.position.y - 5.5 - cvilleWalk.ctx.data.terrain.surface(p.x, p.y), x: p.x, y: p.y};
      });
      const settle = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
      const start = await here();
      if (start.stretch !== 0 || start.street !== "Rivanna Trail" || start.off > 4) problems.push("does not start on the trail: " + JSON.stringify(start));
      await page.evaluate(() => { for (let i = 0; i < 20; i++) cvilleWalk.modules.movement.stepBy(28); });
      // The eye climbs a slope over a few frames, so give it time before measuring.
      await page.waitForFunction(() => {
        const p = cvilleWalk.modules.movement.position();
        return Math.abs(cvilleWalk.camera.position.y - 5.5 - cvilleWalk.ctx.data.terrain.surface(p.x, p.y)) < 1;
      }, null, {timeout: 10000 * SLOW}).catch(() => {});
      await settle();
      const walked = await here();
      if (walked.stretch !== 0 || walked.off > 6 || Math.abs(walked.feet) > 3 || Math.hypot(walked.x - start.x, walked.y - start.y) < 100) problems.push("Walk leaves the trail: " + JSON.stringify(walked));
      // To the end of the stretch: it stops there.
      await page.evaluate(() => cvilleWalk.modules.movement.stepBy(1e6));
      await page.waitForFunction(() => /stretch ends here/.test(document.querySelector("#trailSays").textContent), null, {timeout: 10000 * SLOW}).catch(() => problems.push("the end of a stretch is not said"));
      if (!await page.locator("#trail a[href='https://www.rivannatrails.org']").isVisible()) problems.push("the trail card has no link to the Foundation's map");
      if (await page.locator("#corner button").count()) problems.push("the trail offers a street to turn into");
      await page.screenshot({path: join(options.out, `trail-end-${options.size}-${options.mode}.jpg`), type: "jpeg", quality: 80});
      await page.locator("#trailNext").click();
      await settle();
      const next = await here();
      if (next.stretch !== 1 || next.off > 4 || Math.abs(next.feet) > 3) problems.push("Next stretch does not reach the next stretch: " + JSON.stringify(next));
      // Turned round, the same button goes back over the gap.
      await page.evaluate(() => cvilleWalk.modules.movement.reverse());
      await page.locator("#trailNext").click();
      await settle();
      const back = await here(), over = await page.evaluate(() => cvilleWalk.modules.movement.trail());
      if (back.stretch !== 0 || back.off > 4) problems.push("Next stretch does not go back the way it came: " + JSON.stringify(back));
      if (over && over.left > (await page.evaluate(() => cvilleWalk.ctx.data.trail.stretches[0].feet)) + 5) problems.push("gone back, the card gives more trail ahead than the stretch has: " + Math.round(over.left));
      if (options.mode === "geometry") {
        // Stretch 15 crosses a footbridge that no survey measured. Geometry leaves the bridge out, so the trail is drawn across.
        const drawn = await page.evaluate(() => {
          const {ctx, modules} = cvilleWalk, d = ctx.data.decks.list.find(d => d.ways.includes("way/673198809")), [x, y] = d.point((d.n - 1) / 2, 0);
          const g = modules.trail.tile({i: Math.floor(x / 1000), j: Math.floor(y / 1000)}), p = g?.geometry.attributes.position;
          for (let i = 0; p && i < p.count; i += 4) if (Math.hypot((p.getX(i) + p.getX(i + 2)) / 2 - x, -(p.getZ(i) + p.getZ(i + 2)) / 2 - y) < 8) return true;
          return !!d.year;
        });
        if (!drawn) problems.push("the trail has a hole at a bridge that Geometry does not draw");
      }
      await page.evaluate(() => cvilleWalk.modules.movement.reverse());
      await page.locator("#trailNext").click();
      await settle();
      // A link copied on the trail opens on the trail.
      const link = await page.evaluate(() => cvilleWalk.ctx.link());
      await page.evaluate(() => cvilleWalk.modules.movement.goPlace(2591, -2218, 0));
      await page.evaluate(l => cvilleWalk.modules.movement.goTo(...l, 0), [next.x, next.y]);
      await settle();
      if ((await here()).stretch !== 1 || !link) problems.push("going back to a spot on the trail lands off it");
      await page.locator("#map").click();
      await page.waitForFunction(() => document.querySelector("#cityLayer").value === "rivanna-trail" && cvilleWalk.modules.maplayers.loaded(), null, {timeout: 15000 * SLOW}).catch(() => problems.push("the city map does not show the trail"));
      await page.locator("#cityOut").click();
      await page.waitForTimeout(1500);
      await page.screenshot({path: join(options.out, `trail-map-${options.size}-${options.mode}.jpg`), type: "jpeg", quality: 80});
      await page.locator("#cityClose").click();
    }
    if (place === "monticello") {
      // Monticello, from its measured drawings, stands once, up to the top of its dome, and its card says who lived there.
      const got = await page.evaluate(() => {
        const {ctx, modules} = cvilleWalk, drawn = ctx.world.getObjectByName("Monticello");
        return {top: drawn && new ctx.THREE.Box3().setFromObject(drawn).max.y, records: modules.buildings.near(10653, -9567, 60).filter(r => r.measured).length};
      });
      if (!(Math.abs(got.top - 910.7) < 1.5) || got.records !== 1) problems.push("Monticello is not drawn once from its drawings: " + JSON.stringify(got));
    }
    if (place === "the-lawn") {
      // Ten Pavilions and eight rows of rooms, each drawn once, with their roofs at the measured height.
      const got = await page.evaluate(() => {
        const {ctx, modules} = cvilleWalk, box = new ctx.THREE.Box3(), top = name => { const g = ctx.world.getObjectByName(name); return g ? Math.round(box.setFromObject(g).max.y) : 0; };
        return {tops: ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"].map(n => top("Pavilion " + n)), records: modules.buildings.near(-4200, -650, 420).filter(r => /^(Pavilion|Student rooms)/.test(r.name) && r.measured).length};
      });
      if (got.records !== 18 || got.tops.some(t => t < 608 || t > 626)) problems.push("the Lawn is not drawn once from its drawings: " + JSON.stringify(got));
      // The three halls at its south end, up to the measured top of each gable (or of a roof box over it).
      const halls = await page.evaluate(() => {
        const {ctx, modules} = cvilleWalk, box = new ctx.THREE.Box3(), top = name => { const g = ctx.world.getObjectByName(name); return g ? box.setFromObject(g).max.y : 0; };
        return {tops: ["Old Cabell Hall", "Rouss Hall", "Cocke Hall"].map(top), records: modules.buildings.near(-4450, -1270, 420).filter(r => /^(Old Cabell|Rouss|Cocke) Hall/.test(r.name) && r.measured).length};
      });
      if (halls.records !== 3 || halls.tops.some((t, k) => Math.abs(t - [604.5, 599, 597.8][k]) > 1)) problems.push("the halls at the south end of the Lawn are not drawn once: " + JSON.stringify(halls));
      // The Ranges behind it: four Hotels and four rows of rooms, up to the top of the highest chimney of each Hotel.
      const ranges = await page.evaluate(() => {
        const {ctx, modules} = cvilleWalk, box = new ctx.THREE.Box3(), top = name => { const g = ctx.world.getObjectByName(name); return g ? box.setFromObject(g).max.y : 0; };
        return {tops: ["Hotel A", "Hotel C (Jefferson Hall)", "Hotel D", "Hotel E"].map(top), records: modules.buildings.near(-4200, -650, 620).filter(r => /^(Hotel [ACDE]|(West|East) Range)/.test(r.name) && r.measured).length};
      });
      if (ranges.records !== 8 || ranges.tops.some((t, k) => Math.abs(t - [591.8, 593.7, 577.2, 599.75][k]) > 1.2)) problems.push("the Ranges are not drawn once: " + JSON.stringify(ranges));
      // Walk follows the paths here and does not stop at a wall. In a closed yard it has to stop, and says how to go on.
      // Nothing is drawn meanwhile (covered), because with no graphics card a frame takes over a second.
      const until = (fn, says) => page.waitForFunction(fn, null, {timeout: 60000}).catch(() => problems.push(says));
      const put = (...at) => page.evaluate(([go, x, y, h]) => (cvilleWalk.modules.movement[go](x, y, h), cvilleWalk.covered = 1), at).then(() => page.waitForFunction(() => cvilleWalk.street() && !cvilleWalk.loading, null, {timeout: 90000}));
      const click = id => page.evaluate(q => document.querySelector(q).click(), id);
      await put("goPlace", -4275.8, -853, 0);
      await click("#walk");
      await until(() => cvilleWalk.modules.movement.walking() && Math.hypot(cvilleWalk.ctx.state.x + 4205, cvilleWalk.ctx.state.y + 700) > 110, "Walk does not lead along the Lawn");
      await click("#walk");
      await put("goTo", 3869, 5851, 90);
      await click("#walk");
      await until(() => /in the way/.test(document.querySelector("#notice").textContent) && !document.querySelector("#turnBack").hidden, "a wall stops Walk without a way on");
      const says = await page.evaluate(() => [matchMedia("(pointer: coarse)").matches, document.querySelector("#notice").innerText]);
      if (says[0] && /W A S D|key/i.test(says[1])) problems.push("a message on a touch screen names a key: " + says[1]);
      await click("#turnBack");
      await until(() => Math.hypot(cvilleWalk.ctx.state.x - 3869, cvilleWalk.ctx.state.y - 5851) > 100, "Turn around does not lead out of a closed yard");
      // A walker who stands 1 ft from a wall, closer than Walk keeps to one, gets away from it. Three spots where they once stood still.
      for (const [x, y, h] of [[2879, -2540, -69], [-3033, -725, 125], [-3707, -543, -155]]) {
        await put("goTo", x, y, h);
        await click("#walk");
        await page.waitForFunction(([x, y]) => Math.hypot(cvilleWalk.ctx.state.x - x, cvilleWalk.ctx.state.y - y) > 8, [x, y], {timeout: 60000}).catch(async () => problems.push(`Walk does not leave the wall at ${x}, ${y}: ${await page.evaluate(() => document.querySelector("#notice").textContent)}`));
        await page.evaluate(() => cvilleWalk.modules.movement.setWalking(false));
      }
      // Walk pressed while the houses on one side are still on their way: it waits for them. It once went off toward 14th Street, and stopped at the railway.
      await put("goTo", -3033, -725, 125);
      await page.waitForFunction(() => cvilleWalk.tiles.has("-3_-1") && !cvilleWalk.loading, null, {timeout: 60000}).catch(() => problems.push("the houses at -3033, -725 do not come"));
      const early = await page.evaluate(() => {
        const {ctx, modules: {movement}} = cvilleWalk, far = () => Math.hypot(ctx.state.x + 3033, ctx.state.y + 725), on = n => { for (let k = 0; k < n && far() < 20; k++) movement.frame(0.05); return far(); };
        ctx.emit("untile", "-3_-1");
        movement.goTo(-3033, -725, 125);
        document.querySelector("#walk").click();
        const before = on(20);
        ctx.emit("tile", "-3_-1");
        const after = on(200);
        movement.setWalking(false);
        return [before, after, document.querySelector("#notice").textContent];
      });
      if (early[0] > 0 || early[1] < 20) problems.push("Walk pressed before the houses have come: " + early);
      // Each of the City's neighborhoods, typed in the search box and opened with Enter, puts the walker on a street with a name.
      const unnamed = await page.evaluate(async () => {
        const box = document.querySelector("#search"), {movement} = cvilleWalk.modules, bad = [], list = cvilleWalk.ctx.data.manifest.neighborhoods;
        for (const [name] of list) {
          const was = movement.position();
          box.value = name;
          box.dispatchEvent(new Event("input", {bubbles: true}));
          const first = () => document.querySelector("#results [role=option]"), until = async ok => { for (let k = 0; k < 100 && !ok(); k++) await new Promise(done => setTimeout(done, 50)); };
          await until(() => first()?.textContent.includes(name));
          box.dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", bubbles: true}));
          await until(() => movement.position().x !== was.x);
          if (!movement.street() || movement.away() > 3 || movement.position().x === was.x) bad.push(name);
        }
        return list.length < 15 ? ["only " + list.length + " in the list"] : bad;
      });
      if (unnamed.length) problems.push("these neighborhoods do not open on a street with a name: " + unnamed.join(", "));
      await page.evaluate(() => (cvilleWalk.covered = 0));
    }
    if (place === "ting-pavilion") {
      // Walk has somewhere to go from the opening view: it once stopped after 13 ft.
      const walked = await page.evaluate(async () => {
        const {modules} = cvilleWalk, a = modules.movement.position();
        document.querySelector("#walk").click();
        await new Promise(done => setTimeout(done, 6000));
        const b = modules.movement.position();
        document.querySelector("#walk").click();
        return {feet: Math.hypot(b.x - a.x, b.y - a.y), says: document.querySelector("#notice").hidden ? "" : document.querySelector("#notice").textContent};
      });
      if (walked.feet < 15 || /End of this street/.test(walked.says)) problems.push("Walk stops by the opening view: " + JSON.stringify(walked));
      // The tent is drawn once, up to its arch, and the open space under it has no wall.
      const got = await page.evaluate(() => {
        const {ctx, modules} = cvilleWalk, drawn = ctx.world.getObjectByName("Ting Pavilion");
        return {top: drawn && new ctx.THREE.Box3().setFromObject(drawn).max.y, records: modules.buildings.near(3647, -2680, 60).filter(r => r.measured && /Pavilion/.test(r.name)).length, names: modules.buildings.near(3647, -2680, 60).filter(r => r.measured).map(r => r.name)};
      });
      if (!(Math.abs(got.top - 538.2) < 1.5) || got.records !== 1) problems.push("the tent is not drawn once from its measurements: " + JSON.stringify(got));
    }
    if (place === "belmont" && options.mode !== "geometry") {
      // A simple car leans with its street: kept level, its uphill wheels were up to 8 inches in the road. 4th Street NW is steep.
      const cars = await page.evaluate(async () => {
        const {ctx, modules} = cvilleWalk, v = new ctx.THREE.Vector3(), box = new ctx.THREE.Box3(), mode = modules.life.carState().mode, out = [];
        modules.movement.goTo(940, -1560, 140);
        modules.life.setCarDetail("simple");
        for (let k = 0; k < 60 && out.length < 80; k++) {
          await new Promise(done => setTimeout(done, 400));
          for (const o of ctx.world.getObjectByName("street life").children) {
            const shape = !o.isInstancedMesh && o.visible && o.children[0]?.geometry?.attributes?.position, long = shape ? box.setFromBufferAttribute(shape).getSize(v).z : 0;
            if (long < 14 || long > 27 || ctx.get("decks").level(o.position.x, -o.position.z, 0, 1) !== null) continue;
            o.updateMatrixWorld(true);
            out.push(Math.min(...[[-3, -1], [3, -1], [-3, 1], [3, 1]].map(([x, z]) => (v.set(x, 0, z * long * 0.32).applyMatrix4(o.matrixWorld), v.y - ctx.data.terrain.surface(v.x, -v.z)))));
          }
        }
        modules.life.setCarDetail(mode);
        return {seen: out.length, sunk: out.filter(d => d < -0.2).length};
      });
      if (!cars.seen || cars.sunk > cars.seen / 20) problems.push(`${cars.sunk} of ${cars.seen} readings have a car's wheels in the road`);
    }
    if (place === "scott-stadium") {
      // The stadium is drawn once, up to its light masts, and the ground under it leaves the field and the seats clear.
      const got = await page.evaluate(() => {
        const {ctx, modules} = cvilleWalk, drawn = ctx.world.getObjectByName("Scott Stadium"), at = modules.buildings.near(-7005, -1998, 420).filter(r => r.measured);
        return {top: drawn && new ctx.THREE.Box3().setFromObject(drawn).max.y, records: at.length, high: at[0]?.measured.height, field: ctx.data.terrain.surface(-7030, -1998)};
      });
      if (!(Math.abs(got.top - 734.2) < 1.5) || got.records !== 1 || !(Math.abs(got.high - 94) < 3) || !(Math.abs(got.field - 516.5) < 0.3)) problems.push("Scott Stadium is not drawn once from its measurements: " + JSON.stringify(got));
    }
    if (place === "belmont") {
      // Each landmark drawn from a laser scan (scanned.mjs), the two sports halls (arenas.mjs) the courthouse (courthouse.mjs) and the old houses (oldhouses.mjs), is drawn once, up to its measured top, in both modes.
      const all = [["The Haven", "City BIN 245671", 536.5, 2266, -1845, 201], ["Woolen Mills Chapel", "City BIN 242249", 395.5, 9382, -5361, 89], ["McIntire Amphitheatre", "OpenStreetMap way/44528583", 550, -4747, -1015, 180],
        ["Memorial Gymnasium", "OpenStreetMap way/44528512", 585.3, -5080, 480, 247], ["John Paul Jones Arena", "OpenStreetMap way/44528080", 609.5, -5240, 3560, 330],
        ["Albemarle County Courthouse", "City BIN 4397378", 561.3, 3374, -1922, 11],
        ["Inge's Store", "City BIN 245331", 514.4, 812, -2199, 28], ["Fry's Spring Filling Station", "City BIN 243276", 538, -7349, -3886, 332], ["Carter-Gilmer House", "City BIN 245583", 531.2, 4035, -2041, 215],
        ["Old Albemarle County Jail", "City BIN 4397389", 509.6, 3365, -1508, 40], ["The Farm", "City BIN 244631", 451.8, 5862, -2905, 35]];
      // GitHub's machine needs up to a minute for each new part of the city, so in color it sees three. Its job with records only sees them all.
      const some = process.env.CI && options.mode !== "geometry" ? all.filter(([name]) => /Haven|Courthouse|Inge/.test(name)) : all;
      for (const [name, struct, top, x, y, heading] of some) {
        await page.evaluate(to => cvilleWalk.modules.movement.goTo(...to), [x, y, heading]);
        // Wait for the landmark itself: on a slow machine the walk still counts as settled before the new tiles are asked for.
        await page.waitForFunction(name => cvilleWalk.ctx.world.getObjectByName(name) && cvilleWalk.stats().settled, name, {timeout: 60000 * SLOW, polling: 500}).catch(() => {});
        const got = await page.evaluate(([name, struct, x, y]) => {
          const {ctx, modules} = cvilleWalk, drawn = ctx.world.getObjectByName(name);
          return {top: drawn && new ctx.THREE.Box3().setFromObject(drawn).max.y, records: modules.buildings.near(x, y, 250).filter(r => r.struct === struct).map(r => !!r.measured)};
        }, [name, struct, x, y]);
        if (!(Math.abs(got.top - top) < 1.5) || got.records.join() !== "true") problems.push(`${name} is not drawn once from its scan: ${JSON.stringify(got)}`);
      }
    }
    if (place === "rotunda") {
      // The measured Rotunda stands on its terraces in both modes, and its record says so.
      const top = await page.evaluate(() => {
        const {ctx, modules} = cvilleWalk, record = modules.buildings.near(-4061, -347, 80).find(r => r.measured), drawn = ctx.world.getObjectByName("The Rotunda");
        return record && drawn && new ctx.THREE.Box3().setFromObject(drawn).max.y - record.top;
      });
      if (!(top > 70 && top < 73)) problems.push("the Rotunda's skylight is " + top + " ft above its terraces, not 71");
      // Its card once said "Roof shape: drawn, flat", which is what the walk would draw on its bare outline.
      const card = await page.evaluate(() => {
        const {modules} = cvilleWalk, of = [...modules.buildings.near(-4061, -347, 80), ...modules.buildings.near(-4200, -650, 620)].filter(r => r.measured).map(r => {
          modules.ui.card(r);
          return document.querySelector("#info").innerText;
        });
        document.querySelector("#info .close").click();
        return {cards: of.length, roofs: of.filter(t => /Roof (shape|colour)/i.test(t)).length, dome: of.some(t => /Rotunda/.test(t) && /80 ft/.test(t))};
      });
      if (card.cards < 5 || card.roofs || !card.dome) problems.push("the card of a landmark drawn whole speaks of another roof: " + JSON.stringify(card));
    }
    if (place === "downtown-mall") {
      // The steeple of First United Methodist Church, up to its measured tip, on the record of its church.
      // Go there first: the checks above leave the walker somewhere else, at a distance that depends on how fast the machine is.
      await page.evaluate(() => cvilleWalk.modules.movement.goTo(2470, -1560, 20));
      await page.waitForFunction(() => cvilleWalk.modules.buildings.near(2520, -1420, 60).some(r => r.steeple) && cvilleWalk.stats().settled, null, {timeout: 60000 * SLOW, polling: 500}).catch(() => {});
      const got = await page.evaluate(() => {
        const {ctx, modules} = cvilleWalk, tops = [];
        ctx.world.traverse(o => { if (o.name === "Steeple") tops.push(new ctx.THREE.Box3().setFromObject(o).max.y); });
        return {tops, feet: Math.max(...modules.buildings.near(2520, -1420, 60).map(r => r.steeple?.feet || 0))};
      });
      if (!got.tops.some(t => Math.abs(t - 611.6) < 0.5) || !(got.feet > 120 && got.feet < 140)) problems.push("the steeple on Jefferson Street is not drawn: " + JSON.stringify(got));
      const arches = await page.evaluate(() => { let n = 0; cvilleWalk.ctx.world.traverse(o => { if (o.name === "Church windows") n++; }); return n; });
      if (options.mode === "geometry" ? arches : arches < 3) problems.push(arches + " churches with tall windows near the Mall");
    }
    // The city on old maps: the switch brings a year's buildings with their cards and takes away today's, and then back again.
    // GitHub draws in software, and there this took the desktop job to 14 of its 15 minutes, so it runs there on a phone's size and in Geometry.
    const OLD = {
      "downtown-mall": {spot: [2618, -2260, 297], years: {1907: ["October 1907", 60], 1920: ["February 1920", 40]}, left: /Vinegar Hill/},
      "the-corner": {spot: [-3150, -820, 330], years: {1907: ["October 1907", 10]}, left: /Jefferson Park Avenue/, back: 5},
      "vinegar-hill": {spot: [1060, -1640, 250], years: {1920: ["February 1920", 40]}, left: /rest of Vinegar Hill is not drawn[^]*first version/, back: 3}, // opens in 1920
    }[place];
    if (OLD && (width < 791 || options.mode === "geometry" || process.env.GPU)) {
      const [x, y] = OLD.spot;
      await page.evaluate(spot => { document.querySelector("#info .close")?.click(); cvilleWalk.modules.movement.goTo(...spot); }, OLD.spot);
      const state = year => page.evaluate(([x, y, year]) => {
        const {ctx, modules} = cvilleWalk, close = r => Math.hypot((r.bbox[0] + r.bbox[2]) / 2 - x, (r.bbox[1] + r.bbox[3]) / 2 - y) < 350;
        const list = modules.buildings.near(x, y, 500).filter(close), old = list.filter(r => r.row >= 1e6);
        return {old: old.length, today: list.length - old.length, hidden: list.filter(r => modules.then.hidesRow(r.row)).length, link: ctx.link().includes("then=" + (year || "")), ground: !!ctx.world.getObjectByName("The city in " + year)};
      }, [x, y, year]);
      const settle = year => page.waitForFunction(([x, y, year]) => cvilleWalk.modules.then.on() === year && cvilleWalk.stats().settled && cvilleWalk.modules.buildings.near(x, y, 500).some(r => r.row >= 1e6) === !!year, [x, y, year], {timeout: 90000 * SLOW, polling: 500}).catch(() => problems.push(place + " does not turn to " + (year || "today")));
      await menu(page, "past");
      await page.waitForFunction(years => !document.querySelector("#then").hidden && [...document.querySelectorAll("#then [data-year]")].filter(b => !b.hidden).map(b => b.dataset.year).join() === years, ["0", ...Object.keys(OLD.years)].join(), {timeout: 15000 * SLOW}).catch(() => {});
      const offered = await page.evaluate(() => [...document.querySelectorAll("#then [data-year]")].filter(b => !b.hidden).map(b => b.dataset.year).join());
      if (!await page.locator("#then").isVisible() || offered !== ["0", ...Object.keys(OLD.years)].join()) problems.push(`the switch at ${place} offers ${offered || "nothing"}`);
      else {
        for (const [year, [when, least]] of Object.entries(OLD.years)) {
          await page.locator(`#then [data-year="${year}"]`).click();
          await settle(Number(year));
          await page.waitForTimeout(1500);
          const old = await state(year);
          if (old.old < least || old.today > 3 || old.hidden || !old.link || !old.ground) problems.push(`${place} in ${year} is wrong: ` + JSON.stringify(old));
          await page.screenshot({path: join(options.out, `then-${place}-${year}-${options.size}-${options.mode}.jpg`), type: "jpeg", quality: 80});
          const text = await page.evaluate(([x, y]) => {
            const {modules, card} = cvilleWalk;
            card(modules.buildings.near(x, y, 400).find(r => r.row >= 1e6));
            const t = document.querySelector("#info").innerText;
            document.querySelector("#info .close").click();
            return t;
          }, [x, y]);
          if (!text.includes("map of " + when) || !/Floors/.test(text) || !/Height/.test(text) || /Assessor|parcel/i.test(text)) problems.push(`a building of ${year} has the wrong card: ` + text.slice(0, 200));
          if (options.mode === "geometry" && /Drawn:/.test(text)) problems.push(`Geometry says something of ${year} is drawn`);
          await page.locator("#thenAbout").click();
          const about = await page.locator("#info").innerText();
          if (!OLD.left.test(about) || !about.includes(when)) problems.push(`the note on ${place} in ${year} does not say what is left out`);
          await page.evaluate(() => document.querySelector("#info .close").click());
        }
        await page.locator('#then [data-year="0"]').click();
        await settle(0);
        const now = await state(0);
        await page.locator("#yearsClose").click();
        if (now.old || now.today < (OLD.back || 20) || now.link || now.ground) problems.push(place + " does not come back to today: " + JSON.stringify(now));
      }
    }
    if (place === "court-square") {
      // The sidewalk survey: turn it on, then tap the nearest curb ramp in view and read its card.
      await page.evaluate(() => cvilleWalk.modules.movement.goTo(3527, -1752, 206)); // on Park Street, with ramps in view
      await page.evaluate(() => document.querySelector("#surveySwitch").click());
      await page.waitForFunction(() => cvilleWalk.modules.survey.dots().length && document.querySelector("#surveyNear li"), null, {timeout: 15000 * SLOW});
      await page.waitForTimeout(1500);
      await pass(page);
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
    // The two ways out of the walk (report.mjs). Their addresses are read, never opened.
    await menu(page, "share");
    const out = await page.evaluate(() => {
      const {ctx, modules} = cvilleWalk, photo = document.querySelector("#share .photo"), says = () => document.querySelector("#share .photoSays").textContent;
      document.querySelector("#info .close")?.click(); // no card
      photo.dispatchEvent(new Event("focusin", {bubbles: true}));
      const pano = new URL(photo.href || location.href), [lat, lon] = (pano.searchParams.get("viewpoint") || "").split(",").map(Number);
      document.querySelector("#reportOpen").click();
      const issue = new URL(document.querySelector("#reportIssue").href), mail = document.querySelector("#reportMail").href;
      const open = document.querySelector("#report").open, spot = /#at=(-?[\d.]+),(-?[\d.]+),(\d+)/.exec(issue.searchParams.get("where"));
      document.querySelector("#reportClose").click();
      modules.movement.setView("roof");
      const above = {href: photo.getAttribute("href"), disabled: photo.getAttribute("aria-disabled"), says: says()};
      modules.movement.setView("street");
      return {pano: pano.href, lat, lon, heading: Number(pano.searchParams.get("heading")), want: Math.round(ctx.state.heading) % 360, rel: photo.rel + " " + photo.target,
        issue: issue.origin + issue.pathname, title: issue.searchParams.get("title"), form: issue.searchParams.get("template"), mail, open, body: issue.searchParams.get("where"), spot: spot && spot.slice(1).map(Number), above};
    });
    if (!out.pano.startsWith("https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=") || !(out.lat > 37.9 && out.lat < 38.2 && out.lon > -78.6 && out.lon < -78.3) ||
      out.heading !== out.want || out.rel !== "noopener _blank") problems.push("the street photo link is wrong: " + out.pano);
    if (!out.open || out.issue !== "https://github.com/qfennessy/opencharlottesville/issues/new" || !/^Mistake near ./.test(out.title) || !out.spot || out.form !== "mistake.yml" || !/&from=report(\n|$)/.test(out.body) || !out.mail.startsWith("mailto:qfennessy@gmail.com?subject=") || !out.mail.includes("%23at%3D"))
      problems.push("the mistake report is wrong: " + JSON.stringify([out.issue, out.title, out.spot, out.mail]));
    if (!/^    id: where$/m.test(await readFile(new URL("../.github/ISSUE_TEMPLATE/mistake.yml", import.meta.url), "utf8"))) problems.push("the report fills a box that the GitHub form does not have");
    // The words follow the walker twice a second, later on a slow machine. An earlier test may have sent the walker to the Mall.
    const words = await page.waitForFunction(() => { const {x, y} = cvilleWalk.ctx.state; return /indoor/.test(document.querySelector("#share .photoSays").textContent) === (x > 2200 && x < 3490 && Math.abs(y + 2109 + (x - 2242) * 0.4016) < 60); }, null, {timeout: 10000 * SLOW, polling: 250}).catch(() => null);
    if (!words) problems.push("the words by the Street photo button are wrong: " + await page.evaluate(() => [document.querySelector("#share .photoSays").textContent, cvilleWalk.ctx.state.x, cvilleWalk.ctx.state.y, location.hash].join(" ")));
    if (out.above.href !== null || out.above.disabled !== "true" || !/street level/.test(out.above.says)) problems.push("the street photo link is not off above the roofs: " + JSON.stringify(out.above));
    if (out.spot) {
      // The link in the report puts the walker back on that spot, facing the same way. A card's records come along.
      const back = await page.evaluate(async ([lat, lon, heading]) => {
        const {modules, ctx} = cvilleWalk, before = modules.movement.position(), frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        modules.movement.goPlace(2591, -2218, 0);
        location.hash = `#at=${lat},${lon},${heading}&from=report`;
        await frame();
        await frame();
        const now = modules.movement.position();
        let body = "";
        for (let u = 0.9; u > 0 && !body; u -= 0.1) for (let v = 0.35; v < 0.6 && !body; v += 0.05) {
          cvilleWalk.pick(innerWidth * u, innerHeight * v);
          if (ctx.W.selected?.row === undefined) continue;
          document.querySelector("#info .spotted").click();
          body = new URL(document.querySelector("#reportIssue").href).searchParams.get("where");
          document.querySelector("#reportClose").click();
        }
        return {off: Math.hypot(now.x - before.x, now.y - before.y), turned: Math.abs(((ctx.state.heading - heading + 540) % 360) - 180), body};
      }, out.spot);
      if (back.off > 12 || back.turned > 1) problems.push(`the link in a report lands ${Math.round(back.off)} ft off and turned ${Math.round(back.turned)} degrees`);
      if (back.body && !/\nCard: .*(Structure: |GPIN: |parcel: )/.test(back.body)) problems.push("a report with a building's card open does not name its record: " + back.body);
    }
    if (/^(downtown-mall|the-corner)$/.test(place)) await busStop(page, problems, asked); // last: it moves the walker
    if (place === "the-corner" && options.mode !== "geometry") await atNight(page, problems, place); // loads the page anew
  } catch (e) {
    problems.push(e.message.split("\n")[0]);
  }
  await report(place, page, problems);
}
await browser.close();
server.close();
process.exit(failed ? 1 : 0);
