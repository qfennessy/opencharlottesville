// Travel to other cities' walks: the departures boards at the Amtrak station and the airport, the list they open, the way back for a
// visitor who came from another city, and a link to this spot that the other projects can read (docs/city-links.md).
// The station and the terminal are records. The boards are illustration: none stands there, and they show no times.
// The cities come from the shared list, https://github.com/mjspeck/open-city-travel, which holds only cities whose owners
// said yes. charlottesville/cities.json is our copy, built into the page, so the page asks no other site for anything.
// A train goes only to a city that our entry says a real passenger train can reach. Any other city is a flight.
//
// Interface: createTravel(ctx) -> {wire(), open(), arrived(from), mode(), at, show(list)}
import doc from "../../cities.json";
import {writeAt} from "./geo.mjs";

// Feet, the way each faces in degrees from north, and the kind of trip it lists.
export const BOARDS = [{x: -727, y: -1821, faces: 38, by: "train", where: "at the Amtrak station"}, {x: 11668, y: 37462, faces: 110, by: "plane", where: "at the airport"}];
const WIDE = 9, TALL = 4.6, FOOT = 3.4; // ft: the panel, and its height above the ground
const $ = s => document.querySelector(s);
const US = "charlottesville";

/** The other cities in a shared list: {key, city, project, by, arrive, link}. An unknown format gives none. */
export function others(list) {
  if (list.version !== 1) return [];
  const trains = new Set(list.cities.find(c => c.key === US)?.arrivals.flatMap(a => a.trains || []));
  return list.cities.filter(c => c.key !== US).map(c => {
    const by = trains.has(c.key) ? "train" : "plane", spot = c.arrivals.find(a => a.kind === (by === "train" ? "station" : "airport")) || c.arrivals[0];
    return {key: c.key, city: c.city, project: c.name, by, arrive: spot.name, link: spot.link + (c.reads_at ? "&from=" + US : "")};
  }).filter(c => c.link.startsWith("https://"));
}

/** The face of the board: a heading, the first cities, and what a tap does. */
function face(THREE, cities) {
  const c = document.createElement("canvas"), g = c.getContext("2d"), FONT = "system-ui,-apple-system,'Segoe UI',Roboto,sans-serif";
  c.width = 1024;
  c.height = Math.round(1024 * TALL / WIDE);
  g.fillStyle = "#14262b";
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = "#ffce62";
  g.font = `800 92px ${FONT}`;
  g.fillText("Departures", 54, 122);
  g.fillStyle = "#fdf3df";
  cities.slice(0, 2).forEach((city, k) => {
    g.font = `700 76px ${FONT}`;
    g.fillText(city.city, 54, 250 + k * 104, 916);
  });
  g.fillStyle = "#a9c6c4";
  g.font = `600 50px ${FONT}`;
  g.fillText("Tap to walk in another city", 54, c.height - 48, 916);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export function createTravel(ctx) {
  const {THREE, data} = ctx, box = $("#travel");
  let boards = [], cities = others(doc);

  function build(at) {
    const group = new THREE.Group(), post = new THREE.MeshLambertMaterial({color: "#2c3a3d"});
    const add = (w, h, d, x, y, z, mat) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      group.add(m);
    };
    // The box faces +z. The posts go 2 ft into the ground, which slopes.
    const front = new THREE.MeshBasicMaterial({map: face(THREE, cities.filter(c => c.by === at.by))});
    add(WIDE, TALL, 0.4, 0, FOOT + TALL / 2, 0, [post, post, post, post, front, post]);
    for (const s of [-1, 1]) add(0.35, FOOT + 2, 0.35, s * (WIDE / 2 - 0.8), FOOT / 2 - 1, 0, post);
    group.name = "departures board";
    group.userData = {kind: "travel", illustration: "the departures board " + at.where, at};
    group.position.set(at.x, data.terrain.surface(at.x, at.y), -at.y);
    group.rotation.y = Math.PI - at.faces * Math.PI / 180;
    return group;
  }
  // Geometry mode draws records only, and the boards are not part of another year.
  function mode() {
    const on = ctx.state.mode === "illustrated" && !ctx.get("time")?.past();
    if (on && !boards.length) boards = BOARDS.filter(at => cities.some(c => c.by === at.by)).map(build);
    if (boards.length) ctx.world[on ? "add" : "remove"](...boards);
  }
  ctx.on("year", mode);

  function open() {
    ctx.get("movement").setWalking(false);
    if (!box.open) box.showModal();
  }

  /** A visitor came from another city's walk: offer the way back. Only a city on our own list gets a link. */
  function arrived(from) {
    const city = cities.find(c => c.key === from), back = $("#backTo");
    back.hidden = !city;
    if (!city) return;
    $("#backLink").href = city.link;
    $("#backLink").textContent = "← Back to " + city.city;
  }

  function fill() {
    $("#noCities").hidden = cities.length > 0;
    $("#cities").replaceChildren(...cities.map(city => {
      const li = document.createElement("li"), a = document.createElement("a"), b = document.createElement("b"), s = document.createElement("span");
      a.href = city.link;
      b.textContent = city.city;
      s.textContent = `${city.project}. By ${city.by}, to ${city.arrive}.`;
      a.append(b, s);
      li.append(a);
      return li;
    }));
  }
  /** Take another list, for the check in tools/check.mjs. */
  function show(list) {
    if (boards.length) ctx.world.remove(...boards);
    boards = [];
    cities = others(list);
    fill();
    mode();
  }

  function wire() {
    fill();
    $("#openTravel").addEventListener("click", () => {
      $("#views").open = false;
      open();
    });
    $("#travelClose").addEventListener("click", () => box.close());
    box.addEventListener("click", e => e.target === box && box.close()); // a tap outside the panel
    box.addEventListener("keydown", e => e.stopPropagation()); // the keys here do not walk; keyup goes on, so a held key is let go
    $("#backClose").addEventListener("click", () => ($("#backTo").hidden = true));
    $("#spotLink").addEventListener("click", async () => {
      const {x, y, heading} = ctx.state, link = location.origin + location.pathname + writeAt(x, y, heading), said = $("#spotSaid");
      try {
        await navigator.clipboard.writeText(link);
        said.textContent = "Link copied.";
      } catch {
        said.textContent = link;
      }
    });
  }

  return {wire, open, arrived, mode, show, at: (by = "train") => boards.find(b => b.parent && b.userData.at.by === by)?.userData.at || null};
}
