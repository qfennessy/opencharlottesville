// The first screen of a walk: five controls, and everything else one tap behind them. Where to? (search and places),
// Menu, the round map, Walk and Bike. A panel opens over the view, takes the keyboard, and gives it back when it closes.
// Speed shows while you move, and the streets show by name at a corner. Nothing here knows which town it is in:
// the town gives its own menu lines and words. The same file in Open Charlottesville and Open Belmont: change both.
//
// Interface: createScreen(ctx, {menu, words, key}) -> {wire(), open(name), close() -> bool, isOpen(), banner(text, go), frame(dt, now)}.
//   menu: lines {label, id?, note?, and one of panel (the id of a panel), go (what it does) or href}, or {heading}.
//   key: the name this browser keeps the visitor's choices under. Events emitted: panel (its id), say (words for a screen reader).
//   Needs from movement: corner(feet), turnTo(item), chooseTurn, clearTurn, turn, reverse and the event "end".
const $ = s => document.querySelector(s);
const CORNER = 80, AHEAD = 4; // the arrows show this many ft before a corner, or this many seconds at speed
const STRAIGHT = 22; // degrees: a street within this of the way ahead is ahead

/** Where each street at a corner goes: {side: -1 | 0 | 1, name, toward} in the order given. Two on one side with one name say where they lead. */
export function cornerNames(options, next = () => []) {
  const side = o => (o.angle < -STRAIGHT ? -1 : o.angle > STRAIGHT ? 1 : 0), name = o => o.name || "Unnamed road";
  return options.map(o => {
    const twin = options.some(p => p !== o && side(p) === side(o) && name(p) === name(o));
    const to = twin && next(o).filter(n => n.name && n.name !== o.name).sort((a, b) => Math.abs(a.angle) - Math.abs(b.angle))[0];
    return {side: side(o), name: name(o), toward: to ? to.name : ""};
  });
}

/** A choice kept in this browser. Without storage it lasts for the visit. */
export function keep(storage, key) {
  let value = null;
  return {
    get: () => { try { return storage().getItem(key) ?? value; } catch { return value; } },
    set: v => { value = v; try { storage().setItem(key, v); } catch {} },
  };
}

export function createScreen(ctx, {menu, words, key}) {
  const mv = () => ctx.get("movement"), view = () => ctx.renderer.domElement;
  const kept = name => keep(() => localStorage, key + "." + name);

  // ---------- the menu ----------

  const notes = [];
  for (const line of menu) {
    if (line.heading) {
      const h = document.createElement("h3");
      h.textContent = line.heading;
      $("#menuList").append(h);
      continue;
    }
    const b = document.createElement(line.href ? "a" : "button"), note = document.createElement("small");
    b.className = "row";
    if (line.href) b.href = line.href;
    else b.type = "button";
    if (line.id) b.id = line.id;
    if (line.panel) b.dataset.panel = line.panel;
    b.append(line.label, note);
    if (line.note) notes.push([note, line.note]);
    // A line that only has an id is some module's button: the menu closes first, and then that module acts.
    if (!line.panel && !line.href) b.addEventListener("click", () => {
      if (!line.stay) close();
      line.go?.(ctx);
    });
    $("#menuList").append(b);
  }

  // ---------- panels ----------

  let open = null, from = null;
  function show(name) {
    const panel = $("#" + name);
    if (!panel || open === panel) return;
    close(false);
    mv().setWalking(false);
    for (const [el, text] of notes) el.textContent = text(ctx);
    open = panel;
    from = name === "where" ? $("#whereButton") : $("#menuButton");
    panel.hidden = false;
    panel.scrollTop = 0;
    document.body.dataset.panel = name;
    document.body.dataset.side = panel.classList.contains("left") ? "left" : "right";
    ctx.emit("panel", name);
    // On a touch screen a box that takes the focus brings up the keys, which would lie over the list.
    const first = panel.querySelector("[data-first]");
    (first && !(first.matches("input") && matchMedia("(pointer:coarse)").matches) ? first : panel).focus({preventScroll: true});
  }
  /** Close the open panel. back: give the keyboard to the button that opened it, or else to the view, where the next Space does not open it again. False when none was open. */
  function close(back = true) {
    if (!open) return false;
    const had = open.contains(document.activeElement);
    open.hidden = true;
    open = null;
    delete document.body.dataset.panel;
    delete document.body.dataset.side;
    if (back || had) (back ? from : view()).focus({preventScroll: true});
    ctx.emit("panel", "");
    return true;
  }

  // ---------- Walk, Run, Bike ----------

  const slow = () => ($("#stroll")?.checked ? "stroll" : 1), fast = () => ($("#quick")?.checked ? 4 : 2), wheels = () => ($("#quick")?.checked ? 2 : 1);
  let linked = false; // a link that asks for a speed keeps it for the first Walk
  function showGo() {
    const on = mv().walking(), riding = mv().riding(), run = !riding && (mv().pace() === 2 || mv().pace() === 4);
    $("#walk").textContent = on ? "Stop" : "Walk";
    $("#walk").classList.toggle("on", on);
    $("#go").classList.toggle("moving", on);
    for (const [id, lit] of [["paceWalk", !riding && !run], ["paceRun", run], ["bike", riding]]) {
      const b = $("#" + id);
      if (id !== "bike") b.hidden = !on;
      b.classList.toggle("on", on && lit);
      b.setAttribute("aria-pressed", String(on && lit));
    }
  }
  function speed(pace) {
    if (linked) linked = false;
    else if (mv().pace() !== pace) mv().setPace(pace);
  }
  function wireGo() {
    linked = mv().pace() === 2 || mv().pace() === 4;
    $("#walk").addEventListener("click", () => {
      if (mv().walking()) return mv().setWalking(false);
      speed(slow());
      mv().toggleWalk();
    });
    for (const [id, pace] of [["paceWalk", slow], ["paceRun", fast]]) $("#" + id).addEventListener("click", () => {
      linked = false;
      speed(pace());
      if (mv().riding()) mv().toggleWalk(); // off the bike, and on foot the same way
    });
    $("#bike").addEventListener("click", () => {
      speed(wheels());
      if (!mv().riding()) mv().toggleRide();
    });
    for (const [id, on] of [["stroll", mv().pace() === "stroll"], ["quick", mv().pace() === 4]]) if ($("#" + id)) {
      $("#" + id).checked = on;
      $("#" + id).addEventListener("change", () => {
        const p = mv().pace();
        linked = false;
        speed(mv().riding() ? wheels() : p === 2 || p === 4 ? fast() : slow());
      });
    }
    $("#turnBack").addEventListener("click", back);
    for (const event of ["walking", "riding", "pace"]) ctx.on(event, showGo);
    showGo();
  }
  function back() {
    mv().reverse();
    ended = false;
    corner(performance.now(), true);
    if ($("#turnBack").hidden && document.activeElement === document.body) $("#walk").focus({preventScroll: true});
  }

  // A tap on − or + steps 28 ft. Holding it walks on until released, as a phone has no keys.
  function wireExtras() {
    for (const [id, dir] of [["prev", -1], ["next", 1]]) {
      const b = $("#" + id);
      let timer = 0;
      const stop = () => {
        clearTimeout(timer);
        mv().hold(0);
      };
      b.addEventListener("pointerdown", e => {
        if (e.button) return;
        stood = true;
        mv().stepBy(28 * dir);
        clearTimeout(timer);
        timer = setTimeout(() => mv().hold(dir), 350);
      });
      for (const ev of ["pointerup", "pointerleave", "pointercancel", "blur"]) b.addEventListener(ev, stop);
      b.addEventListener("contextmenu", e => e.preventDefault());
      b.addEventListener("keydown", e => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        stood = true;
        mv().stepBy(28 * dir);
      });
    }
    $("#reverse").addEventListener("click", back);
    $("#center").addEventListener("click", () => mv().lookAhead());
    const choice = kept("buttons"), box = $("#extrasSwitch");
    const set = on => {
      $("#extras").hidden = !on;
      document.body.classList.toggle("extras", on);
    };
    if (!box) return;
    box.checked = choice.get() === "on";
    set(box.checked);
    box.addEventListener("change", () => {
      choice.set(box.checked ? "on" : "off");
      set(box.checked);
    });
  }

  // ---------- the streets at a corner ----------

  // stood: the visitor walked to where they stand, so a place that opens at a corner opens with five controls.
  let stood = false, ended = false, shown = "", options = [], cornerAt = 0;
  ctx.on("walking", on => on && (stood = $("#turnBack").hidden = true)); // at once: with it, the row is too wide for a phone
  ctx.on("jump", () => (stood = ended = false));
  ctx.on("moved", () => (ended = false));
  ctx.on("end", () => (ended = true));
  const same = (a, b) => !!a && !!b && a.pos.i === b.pos.i && a.pos.dir === b.pos.dir;
  const lit = () => $("#corner").querySelectorAll("button").forEach(b => {
    const on = same(mv().turn(), options[b.dataset.n]);
    b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", String(on));
  });
  function corner(now, at = false) {
    if (!at && now - cornerAt < 120) return;
    cornerAt = now;
    const moving = mv().walking(), covered = open || document.querySelector("dialog[open]");
    const list = ((moving || stood) && !covered ? mv().corner(Math.max(CORNER, moving ? AHEAD * mv().rate() : 0)) : [])
      .map(o => (!o.name && ctx.data.footway?.(o.pos.i) ? {...o, name: "Path"} : o));
    options = list;
    const names = cornerNames(list, o => ctx.data.nav?.junctions(o.pos, {maxAhead: 1500, limit: 1})[0] || []);
    const now2 = list.map((o, k) => [o.pos.i, o.pos.dir, names[k].name, names[k].side].join()).join(";");
    $("#turnBack").hidden = moving || !(ended || list.length);
    if (now2 === shown) return;
    shown = now2;
    const box = $("#corner"), had = box.contains(document.activeElement);
    const buttons = list.map((o, k) => {
      const {name, toward, side} = names[k], b = document.createElement("button"), arrow = document.createElement("span");
      b.type = "button";
      b.dataset.n = k;
      arrow.textContent = "↑";
      arrow.setAttribute("aria-hidden", "true");
      arrow.style.transform = `rotate(${Math.max(-135, Math.min(135, Math.round(o.angle / 15) * 15))}deg)`;
      b.append(arrow, name);
      if (toward) b.append(Object.assign(document.createElement("small"), {textContent: "toward " + toward}));
      b.setAttribute("aria-label", ["Left", "Ahead", "Right"][side + 1] + ": " + name + (toward ? ", toward " + toward : ""));
      b.addEventListener("click", () => {
        const item = mv().corner(5280).find(p => same(p, o)); // as far off as it is now
        if (same(mv().turn(), o)) mv().clearTurn();
        else if (item) mv().walking() ? mv().chooseTurn(item) : mv().turnTo(item);
      });
      return b;
    });
    [...box.children].forEach((side, k) => side.replaceChildren(...buttons.filter((b, n) => names[n].side === k - 1)));
    box.hidden = !list.length;
    lit();
    if (had && !box.contains(document.activeElement)) $("#walk").focus({preventScroll: true});
    if (list.length) ctx.emit("say", "Corner. " + [...box.querySelectorAll("button")].map(b => b.getAttribute("aria-label")).join(". ") + ".");
  }
  ctx.on("turn", lit);

  // ---------- the button at the top, for a view that is not the usual one ----------

  const banners = [];
  function banner(text, go) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "banner";
    b.hidden = true;
    b.addEventListener("click", () => {
      go();
      signs();
      if (b.hidden) view().focus({preventScroll: true});
    });
    $("#banners").append(b);
    banners.push([b, text]);
  }
  function signs() {
    for (const [b, text] of banners) {
      const says = text() || "";
      if (b.textContent !== says) b.textContent = says;
      b.hidden = !says;
    }
  }

  // ---------- the hint of a first visit ----------

  function hint() {
    const seen = kept("hint");
    if (seen.get() || document.querySelector("dialog[open]")) return;
    $("#hint").textContent = words.hint;
    $("#hint").hidden = false;
    const acts = ["pointerdown", "keydown", "wheel"];
    const done = () => {
      $("#hint").hidden = true;
      seen.set("seen");
      for (const e of acts) removeEventListener(e, done, true);
    };
    for (const e of acts) addEventListener(e, done, true);
  }
  ctx.on("shown", hint);

  function wire() {
    // The town's own parts that live in a place of the first screen: <div data-in="low">.
    for (const el of document.querySelectorAll("[data-in]")) $("#" + el.dataset.in).prepend(el);
    $("#whereButton").addEventListener("click", () => show("where"));
    $("#menuButton").addEventListener("click", () => show("menu"));
    addEventListener("click", e => {
      const to = e.target.closest?.("[data-panel]:not(body)"), shut = e.target.closest?.("[data-close]");
      if (to) show(to.dataset.panel);
      else if (shut && open?.contains(shut)) close(!(e.detail && matchMedia("(pointer:fine)").matches)); // closed with a mouse
    });
    // A tap on the view puts a panel away. The keys in a panel do not walk; keyup goes on, so a held key is let go.
    addEventListener("pointerdown", e => e.target === view() && close(false));
    for (const p of document.querySelectorAll(".panel")) p.addEventListener("keydown", e => e.code !== "Escape" && e.stopPropagation());
    wireGo();
    wireExtras();
  }

  let signsAt = 0;
  return {
    wire, open: show, close, banner,
    isOpen: () => open?.id || "",
    frame(dt, now) {
      corner(now);
      if (now - signsAt < 200) return;
      signsAt = now;
      signs();
    },
  };
}
