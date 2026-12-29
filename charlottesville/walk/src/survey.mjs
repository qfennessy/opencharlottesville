// The City's 2023 sidewalk survey: curb ramps and marked sidewalk points, off until a walker turns it on.
// Every marker is a record, drawn the same in both modes. Its position and values are the City's; its shape and
// colour only show the recorded slope or class. It never says that a route is accessible: the survey is old,
// repairs are not in it, and the City does not define its Small, Medium, Large and Replace classes.
//
// Interface: createSurvey(ctx) -> {wire(), frame(), pick(x, y) -> card HTML or null, dots() -> [[x, y, colour]], version()}
const FILE = "data/walk/sidewalk-survey.json";
const DRAW = 450, NEAR = 300; // feet: markers drawn, and markers counted on the card
const SLOPES = {LT8: ["●", "#0f6f7d", "under 8%"], "8to12": ["◆", "#c98a00", "8 to 12%"], GT12: ["▲", "#b3261e", "over 12%"]};
const POINTS = {Small: 0.5, Medium: 0.8, Large: 1.15, Replace: 1.15}, POINT_COLOUR = "#6b3fa0";
const $ = s => document.querySelector(s);
const plain = v => v === null || v === undefined || v === "N/A" ? "not recorded" : String(v)
  .replace(/^LT ?/, "under ").replace(/^GT ?/, "over ").replace(/^([\d.]+) to ([\d.]+)$/, "$1 to $2").replace(/([\d.]+)$/, "$1%").replace("No Counter Slope", "none");

export function createSurvey(ctx) {
  const {THREE, data, camera} = ctx;
  let on = false, doc = null, loading = null, at = null, group = null, shown = [], version = 0;

  const load = () => loading || (loading = fetch(FILE).then(r => {
    if (!r.ok) throw new Error(FILE + " " + r.status);
    return r.json();
  }).then(d => {
    const read = (rows, fields) => rows.map(r => ({x: r[0] / 10, y: r[1] / 10, ...Object.fromEntries(fields.map((f, k) => [f, d.values[r[k + 2]]]))}));
    doc = {ramps: read(d.ramps, d.ramp_fields), points: read(d.points, d.point_fields), surveyed: d.surveyed};
  }).catch(e => {
    loading = null;
    throw e;
  }));

  // ---------- markers ----------

  const paint = c => new THREE.MeshBasicMaterial({color: c});
  const pin = new THREE.CylinderGeometry(0.12, 0.12, 7, 6).translate(0, 3.5, 0);
  const heads = {LT8: new THREE.SphereGeometry(0.85, 16, 12).translate(0, 7.5, 0), "8to12": new THREE.OctahedronGeometry(1.15).translate(0, 7.6, 0),
    GT12: new THREE.ConeGeometry(1.15, 2, 4).translate(0, 7.7, 0)};
  const disc = new THREE.CylinderGeometry(1, 1, 0.9, 20).translate(0, 0.45, 0), square = new THREE.BoxGeometry(1.7, 0.9, 1.7).translate(0, 0.45, 0);
  const mats = Object.fromEntries(Object.entries(SLOPES).map(([k, s]) => [k, paint(s[1])]));
  const post = paint("#263752"), purple = paint(POINT_COLOUR);

  function clear() {
    if (group) {
      ctx.world.remove(group);
      for (const m of group.children) m.dispose();
    }
    group = null;
    shown = [];
  }
  function draw(x, y) {
    clear();
    at = [x, y];
    const within = list => list.filter(p => Math.hypot(p.x - x, p.y - y) < DRAW);
    const ramps = within(doc.ramps), points = within(doc.points), m = new THREE.Matrix4();
    group = new THREE.Group();
    group.name = "sidewalk survey";
    const add = (geometry, material, list, size = () => 1) => {
      if (!list.length) return;
      const mesh = new THREE.InstancedMesh(geometry, material, list.length);
      list.forEach((p, k) => {
        const s = size(p);
        mesh.setMatrixAt(k, m.makeScale(s, 1, s).setPosition(p.x, data.terrain.surface(p.x, p.y) + 0.3, -p.y));
      });
      mesh.frustumCulled = false;
      mesh.raycast = () => {}; // taps are matched on the screen, in pick()
      group.add(mesh);
    };
    add(pin, post, ramps);
    for (const k of Object.keys(SLOPES)) add(heads[k], mats[k], ramps.filter(r => r.RunningSlope === k));
    add(disc, purple, points.filter(p => p.Condition !== "Replace"), p => POINTS[p.Condition]);
    add(square, purple, points.filter(p => p.Condition === "Replace"));
    ctx.world.add(group);
    shown = [...ramps.map(r => ({r, up: 7.5})), ...points.map(p => ({p, up: 0.8}))];
    version++;
  }

  // ---------- the card of what is near ----------

  function summary(x, y) {
    const near = list => list.filter(p => Math.hypot(p.x - x, p.y - y) < NEAR);
    const ramps = near(doc.ramps), points = near(doc.points), count = (list, f, v) => list.filter(p => p[f] === v).length;
    const row = (mark, colour, name, n) => `<li><i style="color:${colour}" aria-hidden="true">${mark}</i>${name}<b>${n}</b></li>`;
    $("#surveyNear").innerHTML = `<h3>Curb ramp slope</h3><ul>${Object.entries(SLOPES).map(([k, [mark, colour, name]]) => row(mark, colour, name, count(ramps, "RunningSlope", k))).join("")}</ul>` +
      `<h3>Marked sidewalk</h3><ul>${Object.keys(POINTS).map(k => row(k === "Replace" ? "■" : "●", POINT_COLOUR, k, count(points, "Condition", k))).join("")}</ul>`;
  }

  async function set(value) {
    on = value;
    $("#surveySwitch").checked = on;
    $("#survey").hidden = !on;
    version++;
    if (!on) return clear();
    try {
      await load();
      at = null;
    } catch {
      set(false);
      ctx.get("ui").notice("The sidewalk survey could not load. Try again.");
    }
  }

  // ---------- a tap ----------

  const esc = s => String(s).replace(/[&<>"]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"})[c]);
  const row = (k, v) => `<dt>${k}</dt><dd>${esc(v)}</dd>`;
  const months = d => new Date(d + "T00:00Z").toLocaleDateString("en-US", {month: "long", year: "numeric", timeZone: "UTC"});
  const note = () => `<p class="small">City of Charlottesville survey, ${months(doc.surveyed[0])} to ${months(doc.surveyed[1])}. Later repairs are not shown, and the marker can be a few feet off.</p>`;
  const rampCard = r => `<h2>Curb ramp</h2><p class="sub">Surveyed in 2023</p><dl class="facts">` +
    row("Slope along the ramp", plain(r.RunningSlope === "8to12" ? "8 to 12" : r.RunningSlope)) + row("Slope across it", plain(r.CrossSlope)) + row("Slope of the street at its foot", plain(r.CounterSlope)) +
    row("Flush with the street", plain(r.FlushTransition)) + row("Level turning space, 4 by 4 ft", plain(r.Landing4x4)) + row("Bumpy warning strip", plain(r.DetWarn)) +
    row("Water pools here", plain(r.Ponding)) + row("Trip hazard", plain(r.TripHazardsPresent)) + row("Marked for replacement", plain(r.Replace)) +
    row("Marked inaccessible", plain(r.Inaccessible)) + `</dl>` + note();
  const pointCard = p => `<h2>Marked sidewalk</h2><p class="sub">Surveyed in 2023</p><dl class="facts">` +
    row("Class", p.Condition) + row("Size recorded", `${p.Width} by ${p.Length}`) + row("Trees affecting it", plain(p.TreesAffectingSidewalk)) +
    `</dl><p class="small">The City does not say what Small, Medium, Large and Replace mean, or what unit the size is in.</p>` + note();

  function pick(cx, cy) {
    if (!on || !doc) return null;
    const r = ctx.renderer.domElement.getBoundingClientRect(), v = new THREE.Vector3();
    let best = null, reach = ctx.phone() ? 24 : 16;
    for (const s of shown) {
      const o = s.r || s.p, far = Math.hypot(o.x - camera.position.x, -o.y - camera.position.z);
      if (far > 160) continue;
      v.set(o.x, data.terrain.surface(o.x, o.y) + s.up, -o.y).project(camera);
      if (v.z > 1) continue;
      const d = Math.hypot((v.x + 1) / 2 * r.width + r.left - cx, (1 - v.y) / 2 * r.height + r.top - cy);
      if (d < reach) [best, reach] = [s, d];
    }
    return best && {selected: {survey: best.r || best.p}, html: best.r ? rampCard(best.r) : pointCard(best.p)};
  }

  let countedAt = 0, counted = "";
  return {
    pick,
    version: () => version,
    dots: () => on && doc ? shown.filter(s => s.r).map(s => [s.r.x, s.r.y, (SLOPES[s.r.RunningSlope] || SLOPES.LT8)[1]]) : [],
    wire() {
      ctx.get("ui").addSwitch({id: "surveySwitch", label: "Sidewalk survey, 2023", checked: false, onChange: set,
        title: "Curb ramps and marked sidewalk from the City's 2023 survey. Not a check that a route is accessible."});
      $("#surveyClose").addEventListener("click", () => set(false));
      if (new URLSearchParams(location.search).get("survey") === "1") set(true);
    },
    frame(dt, now) {
      if (!on || !doc) return;
      const {x, y} = ctx.get("movement").position();
      if (!at || Math.hypot(x - at[0], y - at[1]) > 100) draw(x, y);
      const key = Math.round(x / 20) + "," + Math.round(y / 20);
      if (now - countedAt < 400 || key === counted && $("#surveyNear").childElementCount) return;
      countedAt = now;
      counted = key;
      summary(x, y);
    },
  };
}
