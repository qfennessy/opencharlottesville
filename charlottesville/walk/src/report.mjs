// "Spotted a mistake?" and "Street photo": two ways out of the walk, both plain links that open a new tab. The page asks
// GitHub, Google and the mail program for nothing until a link is pressed.
// Looking at Street View is fine. Copying is not: no measurement, name or picture from it may go into the walk.
// A report carries the spot, the street, and the open card's address or record numbers. Never add anything about a person.
// The idea of the report button is from Open DC, and of the street photo link from Open Cambridge and Open DC.
//
// Interface: createReport(ctx) -> {wire(), frame(dt, now)}
import {unproject} from "./vehicles.mjs";
import {writeAt} from "./geo.mjs";

const ISSUES = "https://github.com/qfennessy/opencharlottesville/issues/new";
const PANO = "https://www.google.com/maps/@?api=1&map_action=pano";
const PHOTO = `<a class="photo" target="_blank" rel="noopener" title="Opens Google Street View in a new tab. Google picks the nearest photo, which can be old, some way off or indoors. Look, but take no measurements, names or pictures from it for the walk.">Street photo ↗</a>`;
const $ = s => document.querySelector(s);
// The lines of a card's "Record details" that name the record. A card's heading can be a name, so a building's is not used.
const RECORD = ["Site address (as recorded)", "Structure", "Snapshot and row", "Parcel GPIN", "Albemarle County parcel", "Parcel"];

export function createReport(ctx) {
  const box = $("#report");
  let at = 0;

  /** Google's address for the nearest photo, from the nearest point on a street, so it is not one from inside a shop. */
  function photoLink() {
    let {x, y, heading} = ctx.state;
    const nav = ctx.data.nav, road = nav?.nearest(x, y);
    if (road) ({x, y} = nav.sample(road));
    const [lon, lat] = unproject(x, y);
    return `${PANO}&viewpoint=${lat.toFixed(6)},${lon.toFixed(6)}&heading=${((Math.round(heading) % 360) + 360) % 360}`;
  }
  function update() {
    const roof = ctx.get("movement").view() === "roof";
    const href = roof ? "" : photoLink();
    for (const photo of document.querySelectorAll(".photo")) {
      if (roof) photo.removeAttribute("href");
      else photo.href = href;
      photo.setAttribute("aria-disabled", String(roof));
    }
    // No car drives the Downtown Mall, and Google's link cannot ask for outdoor photos only.
    const text = roof ? "Street photo works at street level only." : mall() ? "Opens Google, here often an indoor photo. Look, don’t copy." :
      "Photo opens Google. Look, don’t copy.";
    for (const says of document.querySelectorAll(".photoSays")) if (says.textContent !== text) says.textContent = text;
  }

  // The City's outline of the Mall stops at each cross street, so a little way round counts too.
  const mall = () => [[0, 0], [45, 0], [-45, 0]].some(([dx, dy]) => ctx.data.streets?.onMall(ctx.state.x + dx, ctx.state.y + dy));

  /** The open card in a few words: its address or record numbers. "" with no card. */
  function card() {
    const info = $("#info");
    if (info.hidden) return "";
    const rows = [...info.querySelectorAll("dt")].filter(dt => RECORD.includes(dt.textContent))
      .map(dt => `${dt.textContent}: ${[...(dt.nextElementSibling.querySelectorAll("li b").length ? dt.nextElementSibling.querySelectorAll("li b") : [dt.nextElementSibling])]
        .map(e => e.textContent.replace(/\s+/g, " ").trim()).join(", ")}`);
    // A building's card is told by its record. Any other card is headed by an address or by what it is.
    const heading = ctx.W.selected?.row === undefined ? info.querySelector("h2")?.textContent : "";
    return [heading, ...rows].filter(Boolean).join("; ");
  }

  function open() {
    ctx.get("movement").setWalking(false);
    const {x, y, heading} = ctx.state, street = ctx.get("movement").street(), about = card();
    const title = "Mistake near " + (street || "this spot");
    // The public address of the walk, so that a report from a preview or a copy opens on the public site.
    const spot = $('link[rel="canonical"]').href + writeAt(x, y, heading) + "&from=report";
    const where = [spot, ...(about ? ["Card: " + about] : [])];
    const body = ["What is wrong?", "", "", "How do you know?", "", "", "Where: " + where[0], ...where.slice(1), "",
      "Leave faces, number plates and private spaces out of photos."];
    // The form asks the two questions itself. `where` is the id of its box for the place.
    $("#reportIssue").href = `${ISSUES}?template=mistake.yml&title=${encodeURIComponent(title)}&where=${encodeURIComponent(where.join("\n"))}`;
    const mail = $("#reportMail");
    mail.href = `${mail.href.split("?")[0]}?subject=${encodeURIComponent("Open Charlottesville: " + title)}&body=${encodeURIComponent(body.join("\r\n"))}`;
    $("#reportWhat").textContent = `Filled in for you: a link to this spot${street ? " on " + street : ""}${about ? ", and the open card (" + about + ")" : ""}.`;
    box.showModal();
  }

  function wire() {
    $("#reportOpen").addEventListener("click", open);
    $("#info").addEventListener("click", e => e.target.closest(".spotted") && open());
    $("#reportClose").addEventListener("click", () => box.close());
    box.addEventListener("click", e => (e.target === box || e.target.closest("a")) && box.close()); // the link still opens
    box.addEventListener("keydown", e => e.stopPropagation()); // the keys here do not walk
    // The link is kept current as the walker moves, and once more as it is pressed.
    for (const e of ["pointerdown", "click", "auxclick", "contextmenu", "focusin"]) addEventListener(e, e => e.target.closest?.(".photo") && update(), true);
    ctx.on("view", update);
    update();
  }

  return {
    wire,
    /** The foot of a card: the two ways out of the walk. */
    ways: () => `<div class="ways" role="group" aria-label="Street photo, and report a mistake">${PHOTO}<button type="button" class="spotted" aria-haspopup="dialog">Spotted a mistake?</button><p class="photoSays small"></p></div>`,
    frame(dt, now) {
      if (ctx.ready() && now - at > 500) (at = now), update();
    },
  };
}
