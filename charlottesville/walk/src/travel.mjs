// Travel to other cities' walks: the departures board at the Amtrak station, the list it opens, the way back for a
// visitor who came from another city, and a link to this spot that the other projects can read (docs/city-links.md).
// The station is a City record. The board is illustration: no such board stands there, and it shows no train times.
// The cities come from charlottesville/cities.json when the site is built, so the page asks no other site for anything.
//
// Interface: createTravel(ctx) -> {wire(), open(), arrived(from), mode(), at}
import doc from "../../cities.json";
import {writeAt} from "./geo.mjs";

export const BOARD = {x: -727, y: -1821, faces: 38}; // feet, and the way it faces, in degrees from north
const WIDE = 9, TALL = 4.6, FOOT = 3.4; // ft: the panel, and its height above the ground
const $ = s => document.querySelector(s);

/** The face of the board: a heading, the first cities, and what a tap does. */
function face(THREE) {
  const c = document.createElement("canvas"), g = c.getContext("2d"), FONT = "system-ui,-apple-system,'Segoe UI',Roboto,sans-serif";
  c.width = 1024;
  c.height = Math.round(1024 * TALL / WIDE);
  g.fillStyle = "#14262b";
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = "#ffce62";
  g.font = `800 92px ${FONT}`;
  g.fillText("Departures", 54, 122);
  g.fillStyle = "#fdf3df";
  doc.cities.slice(0, 2).forEach((city, k) => {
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
  let board = null;

  function build() {
    const group = new THREE.Group(), post = new THREE.MeshLambertMaterial({color: "#2c3a3d"});
    const add = (w, h, d, x, y, z, mat) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      group.add(m);
    };
    // The box faces +z. The posts go 2 ft into the ground, which slopes.
    const front = new THREE.MeshBasicMaterial({map: face(THREE)});
    add(WIDE, TALL, 0.4, 0, FOOT + TALL / 2, 0, [post, post, post, post, front, post]);
    for (const s of [-1, 1]) add(0.35, FOOT + 2, 0.35, s * (WIDE / 2 - 0.8), FOOT / 2 - 1, 0, post);
    group.name = "departures board";
    group.userData = {kind: "travel", illustration: "the departures board at the Amtrak station"};
    group.position.set(BOARD.x, data.terrain.surface(BOARD.x, BOARD.y), -BOARD.y);
    group.rotation.y = Math.PI - BOARD.faces * Math.PI / 180;
    return group;
  }
  // Geometry mode draws records only, and the board is not part of another year.
  function mode() {
    const on = ctx.state.mode === "illustrated" && !ctx.get("time")?.past();
    if (on && !board) board = build();
    if (!board) return;
    if (on) ctx.world.add(board);
    else ctx.world.remove(board);
  }
  ctx.on("year", mode);

  function open() {
    ctx.get("movement").setWalking(false);
    if (!box.open) box.showModal();
  }

  /** A visitor came from another city's walk: offer the way back. Only a city on our own list gets a link. */
  function arrived(from) {
    const city = doc.cities.find(c => c.key === from), back = $("#backTo");
    back.hidden = !city;
    if (!city) return;
    $("#backLink").href = city.link;
    $("#backLink").textContent = "← Back to " + city.city;
  }

  function wire() {
    $("#cities").replaceChildren(...doc.cities.map(city => {
      const li = document.createElement("li"), a = document.createElement("a"), b = document.createElement("b"), s = document.createElement("span");
      a.href = city.link;
      b.textContent = city.city;
      s.textContent = `${city.project}. You arrive at ${city.arrive}.`;
      a.append(b, s);
      li.append(a);
      return li;
    }));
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

  return {wire, open, arrived, mode, at: () => (board && board.parent ? BOARD : null)};
}
