// For visitors who cannot see the 3D view, or who use a keyboard (WCAG 2.1 AA). It says politely, in one hidden
// line, where the walker is, what card opened and what a notice says, and it names the choices under a search box
// for a screen reader. It marks the view when the keyboard comes to it (body.keys). The same file in Open Charlottesville and Open Belmont: change both.
//
// Interface: createAccess(ctx, {name}) -> {say(text), frame(dt, now)}. name: what the walk calls itself.
// Listens for: vicinity, card, say, shown, walking, view. Needs from movement: riding().
const $ = s => document.querySelector(s);
const SETTLE = 1200; // ms: a street or place is said once it has held this long, so a corner or an edge does not chatter

export function createAccess(ctx, {name}) {
  const line = $("#announce");
  let timer = 0;
  // Emptied first, so the same words said twice are heard twice.
  function say(text) {
    line.textContent = "";
    clearTimeout(timer);
    clearTimeout(low);
    timer = setTimeout(() => (line.textContent = text), 80);
  }
  // For what comes with many other things, such as a stop: anything else said at that moment says more, and goes before it.
  let low = 0, saidAt = 0;
  const maybe = text => {
    clearTimeout(low);
    if (performance.now() - saidAt > 300) low = setTimeout(() => say(text), 300);
  };

  // where: what was last heard; here: where the walker is now, and since when.
  let where = "", here = "", since = 0, shown = false;
  ctx.on("vicinity", ({street, place}) => {
    const text = [street, place].filter(Boolean).join(", ");
    if (text !== here) [here, since] = [text, performance.now()];
  });
  ctx.on("shown", () => {
    shown = true;
    where = here;
    say(name + " is ready." + (here ? " You are at " + here + "." : ""));
  });
  const told = text => {
    saidAt = performance.now();
    say(text);
  };
  ctx.on("card", told);
  ctx.on("say", told);
  ctx.on("walking", on => maybe(on ? (ctx.get("movement").riding() ? "Riding" : "Walking") + (here ? " on " + here : "") + "." : "Stopped."));
  let above = false;
  ctx.on("view", v => {
    if (above === (v === "roof")) return;
    above = !above;
    maybe(above ? "You look down from above. The up and down arrows move you, the left and right arrows turn. Plus and minus zoom, Page Up and Page Down tilt. The button Back to the street brings you down." : "You are back on the street.");
  });

  // Tab to the view, or a card closed with a key, draws a line round it. A click on it does not, nor do the walking keys after a click.
  const view = $("#scene"), keys = on => document.body.classList.toggle("keys", on);
  view.addEventListener("focus", () => keys(view.matches(":focus-visible")));
  view.addEventListener("blur", () => keys(false));
  view.addEventListener("pointerdown", () => keys(false));

  // A search box and the list under it, as a combo box: the list is rebuilt as the visitor types and arrows.
  function combo(input, list) {
    input.setAttribute("role", "combobox");
    input.setAttribute("aria-autocomplete", "list");
    input.setAttribute("aria-controls", list.id);
    input.setAttribute("aria-expanded", "false");
    let last = "";
    new MutationObserver(() => {
      const options = [...list.querySelectorAll("[role=option]")];
      options.forEach((o, i) => (o.id = list.id + i));
      const chosen = options.find(o => o.getAttribute("aria-selected") === "true");
      input.setAttribute("aria-expanded", String(options.length > 0));
      if (chosen) input.setAttribute("aria-activedescendant", chosen.id);
      else input.removeAttribute("aria-activedescendant");
      // How many there are, or that there are none; the chosen one is read by the box itself.
      const text = options.length ? `${options.length} ${options.length === 1 ? "result" : "results"}` : list.textContent;
      // Inside an open dialog the page's line is out of reach, so the dialog has its own.
      const box = list.closest("dialog")?.querySelector(".sr[role=status]");
      if (text !== last) box ? (box.textContent = text) : text && say(text);
      last = text;
    }).observe(list, {childList: true});
  }
  combo($("#search"), $("#results"));
  combo($("#citySearch"), $("#cityResults"));

  return {
    say,
    frame(dt, now) {
      if (!shown || !here || here === where || now - since < SETTLE) return;
      where = here;
      say(here);
    },
  };
}
