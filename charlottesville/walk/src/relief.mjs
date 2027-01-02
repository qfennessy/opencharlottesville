// Relief near the walker: window bays with casings, sills, heads and sashes, glass that opens onto a
// room, storey belts and cornices, corner boards, the front door with its hood and stoop, and
// shopfronts on the street wall of a structure whose assessor use is retail or mixed use. All of it is
// illustration, built from the shared Cambridge bay generators: viewer/details.js (detailBay, belt),
// viewer/shop.js (storefront), viewer/depth.js (deepBay) and viewer/rooms.js (instanceRooms).
// The bays sit exactly where shell.mjs paints windows on far walls (fronts.mjs bays()).
//
// reliefSteps(THREE, plans, opts) is a generator: it yields between structures so a frame never spends
// long on it, and returns a Group of instanced meshes. opts: {eye: [x, y], fine, mats, sky, ground,
// mobile}. With opts.flights, a list, it draws nothing and adds every flight of outside steps to that list: how many steps, how
// high each is, which way it turns, and how far the lowest stands over the ground (tools/floors.mjs).
import {detailBay, belt} from "../../../viewer/details.js";
import {storefront} from "../../../viewer/shop.js";
import {deepBay, depthLimits} from "../../../viewer/depth.js";
import {HOME, SHOP, OFFICE, instanceRooms} from "../../../viewer/rooms.js";
import {wallRows, coveredBays, bays, doorBay, porchLevels, porchDepth, porchRoof, porchSpan, levelZ, storeyH, frontSegments, segBays, groundAlong, signRoom, boardText, deckWall, shopBays, shopH, signH, SEG_INSET} from "./fronts.mjs";
import {letteringMesh} from "./lettering.mjs";

const RAIL = "#2f3134";
// Sign boards: a dark painted board with a light letter colour, or the reverse.
const BOARDS = [["#1f2a24", "#e8d9a8"], ["#2a1e1c", "#efe6d2"], ["#1c2433", "#e9e1cc"], ["#2b2b2b", "#d9b65c"],
  ["#3a2a1a", "#f0e2bc"], ["#efe6d2", "#2a2420"], ["#6b1f24", "#f3ead6"], ["#24403a", "#f1e7c9"]];
// A board with no recorded name: a painted signboard in a mid or light colour with a raised panel, a
// lighter pinstripe and a moulded cap, never a dark void.
const PAINTED = [["#5f6e52", "#8b9a78"], ["#8a3b2e", "#a9584a"], ["#35596a", "#5a7e8e"], ["#c4ae84", "#ddcaa2"],
  ["#7c6a57", "#9b8872"], ["#41634b", "#66886c"], ["#a35a33", "#c07c55"], ["#d9d0bb", "#eee6d4"], ["#6a4d63", "#8a6c82"]];
// Shop doors: a painted leaf with a glazed upper half.
const DOORS = ["#2f4a3a", "#6b1f24", "#22385c", "#3d3a36", "#7a5a2a", "#1f4b4b", "#5a2d4a"];
// Warm awnings for a bakery or restaurant (assessor Style, fronts.mjs TRADES).
const WARM = [["#9a4a24", "#f3e2c0"], ["#b5652e", "#f6ead2"], ["#7a3420", "#efd9a6"], ["#a8322c", "#f4e6cc"]];
// Warm boards for a bakery: cream on brown, brown on cream.
const WARM_BOARDS = [["#4a2c1c", "#f3dfae"], ["#f1e4c4", "#5a2e1a"], ["#6b2a1c", "#f6e7c4"]];
const STRIPES = [["#2f5d3a", "#efe8d8"], ["#7a2430", "#efe8d8"], ["#22385c", "#e9e1cc"], ["#3d3a36", "#c9b27a"],
  ["#8a5a1f", "#efe8d8"]];

// The room behind a shop's windows and its window display (walls.mjs MEDFORD_GLASS): steered by the
// OpenStreetMap tag of the name on its board where there is one, otherwise by the segment's seed. Returns
// [room kind, display]: display 0 shelves only, 1 flowers or produce, 2 a clothes rail, 3 a cafe
// curtain, 4 blinds, 5 posters on the glass, 6 bread shelves over a pastry case. With no telling OSM tag,
// a trade named by the assessor Style (fronts.mjs TRADES) steers it. Illustration.
export function shopDisplay(sign, seed, cls, trade = null) {
  const tag = sign ? sign.tag : "";
  if (trade && !(sign && /florist|greengrocer|supermarket|convenience|deli|food|garden|bakery|pastry|clothes|shoes|boutique|tailor|fashion|department_store|second_hand|dry_cleaning|restaurant|cafe|fast_food|bar|pub|ice_cream|hairdresser|beauty|massage|tattoo|optician|dentist|clinic|office=|bank|doctors|post_office|library/.test(tag)))
    return trade.show < 0 ? [OFFICE, 0] : [SHOP, trade.show];
  if (/bakery|pastry/.test(tag)) return [SHOP, 6];
  if (sign && signRoom(tag) === 2) return [OFFICE, 0];
  if (/florist|greengrocer|supermarket|convenience|deli|food|garden|bakery|pastry/.test(tag)) return [SHOP, 1];
  if (/clothes|shoes|boutique|tailor|fashion|department_store|second_hand|dry_cleaning/.test(tag)) return [SHOP, 2];
  if (/restaurant|cafe|fast_food|bar|pub|ice_cream/.test(tag)) return [SHOP, 3];
  if (/hairdresser|beauty|massage|tattoo|optician|dentist|clinic/.test(tag)) return [SHOP, 4];
  if (sign) return [SHOP, [0, 5, 1, 2][(seed >>> 9) % 4]];
  if (cls === "office" || cls === "workplace" || (seed >>> 3) % 6 === 0) return [OFFICE, 0];
  return [SHOP, (seed >>> 9) % 6];
}

const STRAIGHT = 10, RISER = 0.7; // steps, and feet: a flight with more steps than this turns along the wall, and the most that one step rises on a bank

/**
 * A flight of steps down from a door: as many as `drop` ft in front of the door need, and `most` at the most. On a bank the
 * ground is lower at the foot, so the flight goes on down to where it meets the ground. Where that would take it over the
 * sidewalk, it turns along the wall, as real steps up a bank do. fall(k, turn): how far the ground at the foot of k steps lies
 * below the door, straight out (turn 0) or along the wall (-1 or 1). past(k, turn): what it costs, in steps, that those steps
 * would leave the wall or meet another.
 */
export function flight(drop, most, fall, past) {
  const first = Math.min(most, Math.max(1, Math.round(drop / 0.62)));
  if (fall(first, 0) <= drop + 0.3) return {steps: first, riser: drop / first, drop, turn: 0};
  let best = null;
  for (const turn of [0, -1, 1]) {
    if (turn && best?.steps <= Math.max(STRAIGHT, first)) break;
    for (let k = turn ? 2 : first; k <= 48; k++) {
      const down = Math.max(0, fall(k, turn)), cost = k + (turn ? past(k, turn) : k > Math.max(STRAIGHT, first) ? 6 : 0);
      if (down > k * Math.max(RISER, k === first && !turn ? drop / first : 0)) continue;
      if (!best || cost < best.cost) best = {steps: k, riser: down / k, drop: down, turn, cost};
      break;
    }
  }
  return best || {steps: first, riser: drop / first, drop, turn: 0};
}

export function* reliefSteps(THREE, plans, opts) {
  const {eye, fine, mats, ground, mobile} = opts;
  const lim = depthLimits(mobile);
  const blocks = [], glass = [], labels = [];
  const colors = new Map();
  const color = c => (colors.has(c) ? colors.get(c) : (colors.set(c, new THREE.Color(c)), colors.get(c)));
  let count = 0;
  for (const p of plans) {
    if (++count % 6 === 0) yield;
    const L = p.look;
    const named = p.signs || new Map();
    const kind = p.cls === "shop" ? SHOP : p.cls === "house" || p.cls === "threedecker" || p.cls === "apartment" ? HOME : OFFICE;
    const shopWalls = new Set(p.shopWalls || []);
    // A side entry on some wood houses: the longest body wall square to the front, on the bay nearest it.
    let side = -1, sideBay = -1;
    if ((p.cls === "house" || p.cls === "threedecker") && L.kind === "wood" && p.front >= 0 && L.seed % 5 < 3) {
      const f = p.walls[p.front];
      p.walls.forEach((w, wi) => {
        if (wi === p.front || !w.body || w.facet || w.len < 24 || bays(w).n < 3) return;
        if (Math.abs(w.nx * f.nx + w.ny * f.ny) > 0.3) return;
        if (side < 0 || w.len > p.walls[side].len) side = wi;
      });
      if (side >= 0) {
        const w = p.walls[side], {n, slot, inset} = bays(w);
        const fm = [(f.x0 + f.x1) / 2, (f.y0 + f.y1) / 2];
        const ex = (w.x1 - w.x0) / w.len, ey = (w.y1 - w.y0) / w.len;
        const along = (fm[0] - w.x0) * ex + (fm[1] - w.y0) * ey;
        sideBay = along > w.len / 2 ? n - 2 : 1;
        if (sideBay < 0 || sideBay >= n || inset + slot * (sideBay + 0.5) < 6) side = -1;
      }
    }
    p.walls.forEach((w, wi) => {
      // A facet of a curved run keeps its painted windows (shell.mjs); no relief bays there.
      if (!w.body || w.facet || p.drawn?.has(wi) || p.store && !shopWalls.has(wi)) return; // a front drawn by hand: facades.mjs
      const mx = (w.x0 + w.x1) / 2, my = (w.y0 + w.y1) / 2;
      const dist = Math.hypot(mx - eye[0], my - eye[1]);
      const ex = (w.x1 - w.x0) / w.len, ey = (w.y1 - w.y0) / w.len;
      const {n, slot, inset} = bays(w);
      // Frame for one bay: centre u along the wall, bottom z.
      let cu = 0, bz = 0, room = null, shear = null;
      const put = (arr, x, y, z, bw, bh, bd, c) => {
        if (!(bw > 0 && bh > 0 && bd > 0)) return;
        const u = cu + x;
        arr.push([w.x0 + ex * u + w.nx * z, w.y0 + ey * u + w.ny * z, bz + y, w.nx, w.ny, bw, bh, bd, c,
          room, arr === glass ? [room ? x : 0, y, bw, bh] : null, shear]);
      };
      const box = (x, y, z, bw, bh, bd, c) => put(blocks, x, y, z, bw, bh, bd, c);
      // A sloped board: its centre line rises kx ft a foot along the wall and kz ft a foot out from it.
      const slope = (kx, kz, x, y, z, bw, bh, bd, c) => {
        shear = [kx, kz];
        box(x, y, z, bw, bh, bd, c);
        shear = null;
      };
      const pane = (x, y, z, bw, bh, c) => put(glass, x, y, z, bw, bh, 0.01, c);
      const near = dist < fine;
      const front = p.front === wi;
      const wood = L.kind === "wood";
      const style = {kind: L.kind === "stucco" ? "stucco" : L.kind, style: L.bayStyle || L.style, year: L.year,
        trim: L.trim, accent: L.accent, front, levels: p.levels};
      if (shopWalls.has(wi)) return shopRow();
      if (p.decks) {
        // Parking decks are in the shell. Near the walker the way in gets a sign with the word of the record.
        const {decks, way} = deckWall(p, w, wi);
        if (!way || !near) return;
        const H = Math.min(decks[0].h - 1.2, 9.5), u = (way[0] + way[1]) / 2;
        cu = u;
        bz = decks[0].z;
        box(0, H + 1, 0.9, 12, 1.9, 0.25, "#24403a");
        box(0, H - 0.3, 0.9, 20, 0.35, 0.3, "#d9b23a");
        labels.push({X: w.x0 + ex * u + w.nx * 1.05, Y: w.y0 + ey * u + w.ny * 1.05, H: bz + H + 1, nx: w.nx, ny: w.ny, w: 11, h: 1.5, text: "PARKING", fg: "#f3ead6", face: 1});
        return;
      }
      // Water table and corner boards on wood; a stone base course on masonry.
      const {foot, rows} = wallRows(p, w);
      cu = w.len / 2;
      bz = foot;
      box(0, 0.08, 0.06, w.len + (wood ? 0.3 : 0), 0.18, wood ? 0.16 : 0.12, wood ? L.trim : "#c9c0b0");
      // The foundation, standing a little proud of the wall from below the ground to just over the first
      // floor: poured concrete, brick or fieldstone under a house, a granite course under masonry.
      {
        const g = Math.min(ground(w.x0 + w.nx, w.y0 + w.ny), ground(w.x1 + w.nx, w.y1 + w.ny), ground(mx + w.nx, my + w.ny));
        const drop = foot - g;
        if (drop > -0.5 && drop < 12) {
          const fc = wood ? ["#9a958c", "#8a4a3a", "#7f786d", "#a29c91"][L.seed % 4] : "#aaa294";
          box(0, (0.35 - drop - 0.8) / 2, 0.1, w.len + (wood ? 0.36 : 0.2), drop + 0.35 + 0.8, 0.2, fc);
          if (!wood && p.levels >= 2 && near) box(0, 1.1, 0.12, w.len + 0.2, 1.4, 0.16, "#b8b0a2");
        }
      }
      bz = p.floor;
      const bodyH = levelZ(p, p.levels);
      if (wood && near)
        for (const s of [-1, 1]) box(s * (w.len / 2 - 0.2), bodyH / 2, 0.06, 0.42, bodyH, 0.12, L.trim);
      const porch = front ? porchLevels(p, ground) : 0;
      const door = front && (p.cls === "house" || p.cls === "threedecker" || p.cls === "apartment" ||
        p.cls === "civic" || p.cls === "workplace" || (p.cls === "office" && !shopWalls.has(wi))) ? doorBay(p, w) : wi === side ? sideBay : -1;
      // A two-storey box bay window on some wood houses: the front bay farthest from the door.
      const bayAt = front && wood && !porch && p.cls === "house" && p.levels >= 2 && n >= 3 && L.seed % 3 === 1 ?
        (door <= n / 2 ? n - 1 : 0) : -1;
      // The wall's storeys: its own down to the ground, then the building's. The door is in the lowest one that
      // the ground outside it does not cover, or over the foundation on a wood house.
      const stack = [...rows.map(r => ({...r, level: 0, covered: coveredBays(p, w, r.z)})),
        ...Array.from({length: p.levels - 1}, (_, k) => ({z: p.floor + levelZ(p, k + 1), h: storeyH(p, k + 1), level: k + 1}))];
      const doorGround = door < 0 ? 0 : groundAlong(ground, w, inset + slot * door, inset + slot * (door + 1));
      const doorRow = wood ? rows.length - 1 : Math.max(0, rows.findIndex(r => doorGround < r.z + 2));
      for (const [k, {z, h: sh, level, covered}] of stack.entries()) {
        const under = wood && k < rows.length - 1; // a lower storey in the foundation of a wood house
        bz = z;
        cu = w.len / 2;
        room = null;
        // A pitched roof's eave and fascia finish the top storey; a flat roof gets the cornice from belt().
        if (level < p.levels - 1 || p.roof.form === "flat")
          belt({...style, width: w.len, height: sh, story: level, seed: L.seed + level}, box);
        if (porch && k === doorRow) {
          const span = porchSpan(p, w);
          cu = span.cu;
          porchFront(span.wide, porch, span.side, near);
          cu = w.len / 2;
        }
        for (let i = 0; i < n; i++) {
          cu = inset + slot * (i + 0.5);
          const width = Math.min(10.9, slot - 0.22);
          if (width < 3.2) continue;
          if (under && porch) continue; // behind the porch
          if (level === 0 && i === door) {
            if (k < doorRow || under) continue;
            if (k > doorRow) {
              detailBay({...style, width, height: Math.min(14, Math.max(6, sh)), story: 1, seed: L.seed, quality: near ? 1 : 0}, box, pane);
              continue;
            }
            bz = Math.max(z, Math.min(z + 2, doorGround + 0.15));
            entry(p, w, box, pane, width, near, porch);
            bz = z;
            continue;
          }
          if (covered?.[i]) continue; // the slope covers this one: shell.mjs leaves plain wall
          if (i === bayAt) {
            if (level === 0 && !under) bayWindow(Math.min(slot * 1.1, 9.5), Math.min(2, p.levels), near);
            continue;
          }
          const seed = (L.seed + k * 109 + i * 31) >>> 0;
          room = [Math.max(slot - 0.3, width), sh, (seed % 9973) * 0.37,
            kind === OFFICE && seed % 3 === 0 ? HOME : kind === SHOP ? 1 + 0.08 * (p.trade && p.trade.show >= 0 ? p.trade.show : (L.seed >>> 9) % 6) : kind];
          const q = {...style, width, height: Math.min(14, Math.max(6, sh)), story: level, seed, quality: near ? 1 : 0};
          const deep = near && dist < lim.bayFt ? deepBay(box, pane, lim) : null;
          detailBay(q, deep ? deep.box : box, deep ? deep.pane : pane);
          deep?.flush();
          room = null;
        }
      }
      // A shop or office street wall as a row of storefront buildings (fronts.mjs frontSegments, the same
      // segments shell.mjs paints): shopfront bays in each one's own colour under a framed sign board,
      // a striped awning on some, and its own upper windows. A board is lettered only with a business
      // name recorded in OpenStreetMap nearest it (fronts.mjs matchSigns); otherwise it stays plain.
      function shopRow() {
        const segs = frontSegments(p, w, wi);
        segs.forEach((sg, si) => {
          const len = sg.u1 - sg.u0, mid = (sg.u0 + sg.u1) / 2;
          const skind = sg.finish === "brick" || sg.finish === "tan" ? "brick" : "stucco";
          const sign = named.get(wi + ":" + si);
          bz = sg.floor;
          const H = shopH(sg);
          room = null;
          // The stone under a shopfront, down to the lower end of its own pavement.
          cu = mid;
          const under = sg.floor - Math.min(...[sg.u0, mid, sg.u1].map(u => ground(w.x0 + ex * u + w.nx, w.y0 + ey * u + w.ny)));
          if (under > 0 && under < 12) box(0, -(under + 0.8) / 2, 0.1, len, under + 0.8, 0.2, "#aaa294");
          // A shop door in its own entry bay at one end of the segment where there is room, with the
          // display windows across the rest; a narrow shop keeps the storefront's own recessed door.
          const {DW, entry, atLeft, a0, eu, m, s, rolls} = shopBays(p, sg);
          const fasH = signH(H), fy = H - 0.5 - fasH / 2;
          if (s >= 7.2 && !sg.shut) {
            const [roomKind, show] = shopDisplay(sign, sg.seed, p.cls, p.trade);
            const board = boardText(sign, p.trade, p.tradeSeg === wi + ":" + si);
            const warm = p.trade?.awning === "warm";
            const shopRoom = roomKind === SHOP ? 1 + 0.08 * show : roomKind;
            for (let j = 0; j < m; j++) {
              if (rolls(j)) continue; // a roll-up door: shell.mjs
              cu = a0 + s * (j + 0.5);
              room = [s - 0.1, H, (sg.seed % 997) + j * 7.3, shopRoom];
              storefront({width: s - 0.04, height: H, year: L.year || 1925, kind: skind, accent: sg.accent,
                seed: sg.seed + j * 71, door: entry ? false : m < 3 ? j === Math.floor(m / 2) : j % 2 === 0,
                quality: near ? 1 : 0, fittedAwning: true}, box, pane);
              room = null;
              if (sg.awning || warm) {
                const [c0, c1] = (warm ? WARM : STRIPES)[(sg.seed >>> 7) % (warm ? WARM : STRIPES).length];
                awning(s, H, warm || (sg.seed >>> 25) % 2 ? [c0, c1] : [c0, c0], near);
              }
            }
            if (entry) {
              cu = eu;
              room = [DW + 3, H, (sg.seed % 991) * 0.7, roomKind === SHOP ? 1 : roomKind];
              shopDoor(DW, H, fy - fasH / 2, sg, near, atLeft ? 1 : -1);
              room = null;
            }
            // The sign board across the segment: a moulded frame round a painted board. A board is
            // lettered only with a name OpenStreetMap records nearest it; otherwise it is a painted
            // signboard with a raised panel, a pinstripe and a cap.
            const bw = len - 2.6;
            cu = mid;
            if (board) {
              const set = warm ? WARM_BOARDS : BOARDS;
              const [bg, fg] = set[(sg.seed >>> 11) % set.length];
              box(0, fy, 0.47, bw + 0.5, fasH + 0.34, 0.1, sg.trim);
              box(0, fy, 0.53, bw, fasH - 0.06, 0.08, bg);
              const u = mid, X = w.x0 + ex * u + w.nx * 0.6, Y = w.y0 + ey * u + w.ny * 0.6;
              labels.push({X, Y, H: bz + fy, nx: w.nx, ny: w.ny, w: bw - 0.4, h: fasH - 0.3, text: board.text, fg,
                face: (sg.seed >>> 15) % 4});
              // A sign on a bracket at the end of the segment, over the sidewalk, with the same name on both faces.
              if (near && H > 10) {
                const y = Math.max(8.4, fy - 0.3), out = 2.35, u = sg.u0 + 1;
                cu = u;
                box(0, y, out, 0.16, 2.3, 3.1, sg.trim);
                box(0, y, out, 0.24, 2.05, 2.85, bg);
                box(0, y + 1.32, out - 0.75, 0.1, 0.1, 3.3, RAIL);
                for (const z of [out - 1.1, out + 0.9]) box(0, y + 1.22, z, 0.05, 0.22, 0.05, RAIL);
                for (const d of [-1, 1])
                  labels.push({X: w.x0 + ex * (u + d * 0.15) + w.nx * out, Y: w.y0 + ey * (u + d * 0.15) + w.ny * out, H: bz + y,
                    nx: ex * d, ny: ey * d, w: 2.7, h: 1.85, text: board.text, fg, face: (sg.seed >>> 15) % 4, wrap: true});
                cu = mid;
              }
            } else {
              const [bg, panel] = PAINTED[(sg.seed >>> 11) % PAINTED.length];
              box(0, fy, 0.47, bw + 0.5, fasH + 0.34, 0.1, sg.trim);
              box(0, fy, 0.53, bw, fasH - 0.06, 0.08, bg);
              if (near) {
                box(0, fy, 0.58, bw - 1.2, fasH - 0.55, 0.06, panel);
                box(0, fy + (fasH - 0.55) / 2 + 0.08, 0.6, bw - 1.0, 0.06, 0.05, sg.trim);
                box(0, fy - (fasH - 0.55) / 2 - 0.08, 0.6, bw - 1.0, 0.06, 0.05, sg.trim);
                for (const sx of [-1, 1]) box(sx * (bw / 2 - 0.35), fy, 0.6, 0.3, fasH - 0.2, 0.1, sg.trim);
              }
            }
            if (near) {
              box(0, fy + fasH / 2 + 0.1, 0.62, bw + 0.8, 0.2, 0.26, sg.trim);
              box(0, fy + fasH / 2 + 0.25, 0.7, bw + 1.0, 0.1, 0.4, sg.trim);
              box(0, fy - fasH / 2 - 0.05, 0.6, bw + 0.7, 0.12, 0.18, sg.trim);
              // Gooseneck lamps over the board.
              const lamps = Math.max(2, Math.round(bw / 9));
              for (let k = 0; k < lamps; k++) {
                cu = mid + (k - (lamps - 1) / 2) * (bw / lamps);
                const y0 = fy + fasH / 2 + 0.3;
                box(0, y0 + 0.45, 0.62, 0.09, 0.9, 0.09, RAIL);
                slope(0, -0.55, 0, y0 + 0.72, 1.05, 0.08, 0.08, 0.9, RAIL);
                box(0, y0 + 0.4, 1.5, 0.55, 0.26, 0.55, RAIL);
                box(0, y0 + 0.25, 1.5, 0.35, 0.06, 0.35, "#f1dfae");
              }
              cu = mid;
            }
          }
          // Upper storeys: the segment's own windows, trim and accent, where shell.mjs paints them.
          const {n: un, slot: us} = segBays(sg);
          const ustyle = {kind: skind, style: L.style, year: L.year, trim: sg.trim, accent: sg.accent, front: false,
            levels: p.levels};
          const upper = sg.mids.filter(r => !r.blank).map((r, k) => ({z: r.z, sh: r.h, level: k + 20}));
          for (let level = sg.from; level < p.levels; level++) upper.push({z: p.floor + levelZ(p, level), sh: storeyH(p, level), level});
          for (const {z, sh, level} of upper) {
            bz = z;
            for (let i = 0; i < un; i++) {
              cu = sg.u0 + SEG_INSET + us * (i + 0.5);
              const width = Math.min(10.9, us - 0.22);
              if (width < 3.2) continue;
              const seed = (sg.seed + level * 109 + i * 31) >>> 0;
              room = [Math.max(us - 0.3, width), sh, (seed % 9973) * 0.37, (sg.seed >>> 5) % 3 ? HOME : OFFICE];
              const q = {...ustyle, width, height: Math.min(14, Math.max(6, sh)), story: level, seed, quality: near ? 1 : 0};
              const deep = near && dist < lim.bayFt ? deepBay(box, pane, lim) : null;
              detailBay(q, deep ? deep.box : box, deep ? deep.pane : pane);
              deep?.flush();
              room = null;
            }
          }
          // Brackets under a heavy cornice, near the walker.
          if (near && sg.cornice === 0 && p.levels > 1 && p.roof.form === "flat") {
            const top = p.top + sg.parapet;
            bz = top - 1.35;
            for (let u = sg.u0 + 1.2; u < sg.u1 - 0.8; u += 2.6) {
              cu = u;
              box(0, -0.35, 0.4, 0.4, 0.7, 0.8, sg.trim);
            }
          }
        });
      }
      // A striped cloth awning over one shopfront bay, sloping 2 ft down over 3.2 ft out, with a valance.
      function awning(width, H, [c0, c1], near) {
        const top = H - 0.5 - signH(H) - 0.2, drop = Math.min(2, top - 7.5);
        if (drop < 0.8) return;
        const D = 3.2, k = -drop / D, aw = width - 1.4;
        const stripes = near ? Math.max(3, Math.round(aw / 0.9)) : 1, sw = aw / stripes;
        for (let t = 0; t < stripes; t++) {
          const x = -aw / 2 + sw * (t + 0.5), c = stripes === 1 || t % 2 ? c0 : c1;
          slope(0, k, x, top - drop / 2, D / 2, sw + 0.01, 0.1, D, c);
          box(x, top - drop - 0.32, D, sw + 0.01, 0.64, 0.06, c);
        }
        for (const sx of [-1, 1]) box(sx * aw / 2, top - drop * 0.55, D / 2, 0.06, drop * 0.9, D, c0);
      }
      // A shop entry bay `dw` wide: deep return jambs that set the door back from the display windows, a
      // painted door with a glazed upper half and a kick plate, a transom up to the sign board, a step
      // and a lantern. `side` points away from the display windows.
      function shopDoor(dw, H, head, sg, near, side) {
        const dc = DOORS[(sg.seed >>> 17) % DOORS.length], jamb = sg.trim, dh = 7.3, lw = 3.2;
        for (const sx of [-1, 1]) box(sx * (dw / 2 - 0.28), head / 2, 0.45, 0.56, head, 0.9, jamb);
        box(0, head - 0.2, 0.5, dw, 0.4, 0.8, jamb);
        box(0, 0.16, 0.55, dw - 0.5, 0.32, 1.1, "#a39d92");
        box(0, dh / 2, 0.05, lw + 0.5, dh + 0.25, 0.1, jamb);
        box(0, dh / 2, 0.09, lw, dh, 0.1, dc);
        pane(0, dh * 0.64, 0.15, lw - 0.8, dh * 0.5, "#2a3640");
        if (near) {
          box(0, 0.55, 0.16, lw - 0.3, 0.7, 0.04, "#b9a46a");
          box(0, dh * 0.38, 0.15, lw - 0.6, 0.18, 0.05, dc);
          box(side * (lw / 2 - 0.45), 3.4, 0.22, 0.1, 1.1, 0.12, "#c9b27a");
        }
        if (head - dh > 1.0) {
          box(0, dh + 0.14, 0.12, lw + 0.5, 0.28, 0.18, jamb);
          pane(0, (dh + 0.28 + head - 0.4) / 2, 0.08, lw, head - 0.4 - dh - 0.28, "#2a3640");
        }
        if (near) {
          box(side * (dw / 2 - 0.28), Math.min(head - 1.2, dh + 0.6), 0.95, 0.12, 0.12, 0.5, RAIL);
          box(side * (dw / 2 - 0.28), Math.min(head - 1.2, dh + 0.6) - 0.45, 1.2, 0.42, 0.7, 0.42, RAIL);
          box(side * (dw / 2 - 0.28), Math.min(head - 1.2, dh + 0.6) - 0.45, 1.2, 0.3, 0.5, 0.44, "#f1dfae");
        }
      }
      // The front door: a casing, a panelled door with a lit transom, a hood on brackets and a stoop down
      // to the ground in front of it.
      // A front porch on the door's two bays, one deck a storey up to `levels`, under a flat porch roof:
      // turned columns, railings with balusters, a lattice skirt and steps down from the lowest deck.
      function porchFront(pw, levels, doorSide, near) {
        const D = porchDepth(p), trim = L.trim, deck = "#8d867c", s = p.storey;
        const gap = (out, side) => p.floor - ground(w.x0 + ex * (cu + side) + w.nx * out, w.y0 + ey * (cu + side) + w.ny * out);
        const under = Math.max(0.6, gap(D, 0)), stepsAt = doorSide * (pw / 4);
        const {steps, riser, drop, turn} = flight(under, 8, (k, turn) => turn ? gap(D - 2.3, turn * (pw / 2 + k - 1)) : gap(D + (k - 1) * 0.95, stepsAt),
          (k, turn) => past(turn * pw / 2, turn * (pw / 2 + k - 1), D - 2.3));
        box(0, -under / 2 - 0.4, D / 2, pw - 0.3, under - 0.8, D - 0.3, "#6f685f");
        // Where the house's own roof comes down lower, the porch roof meets the wall under its edge, and has no gable that would stand over it.
        const roof = porchRoof(p, levels), fall = roof.fall, top = roof.top - 0.15, ceiling = Math.min(levels * s - 0.1, top - fall - 0.1), 
          rise = Math.min(3.2, pw * 0.2, p.levels > levels ? 2.1 : Infinity); // a gable keeps under the windows of the storey over it
        for (let l = 0; l < levels; l++) {
          const y = l * s, tall = l < levels - 1 ? s : Math.min(s, ceiling - y + 0.1);
          box(0, y - 0.35, D / 2, pw, 0.7, D, l ? trim : deck);
          box(0, y - 0.35, D - 0.05, pw + 0.1, 0.75, 0.12, trim);
          for (const x of pw > 13 ? [-pw / 2 + 0.35, 0, pw / 2 - 0.35] : [-pw / 2 + 0.35, pw / 2 - 0.35])
            box(x, y + tall / 2, D - 0.35, 0.5, tall - 0.7, 0.5, trim);
          // Railings: front (with a gap for the steps on the lowest deck) and both ends.
          const runs = l || turn ? [[-pw / 2 + 0.6, pw / 2 - 0.6]] :
            [[-pw / 2 + 0.6, stepsAt - 2.2], [stepsAt + 2.2, pw / 2 - 0.6]];
          for (const [a, b] of runs) {
            if (b - a < 0.6) continue;
            box((a + b) / 2, y + 3.0, D - 0.35, b - a, 0.22, 0.3, trim);
            box((a + b) / 2, y + 0.45, D - 0.35, b - a, 0.18, 0.25, trim);
            if (near) for (let x = a + 0.25; x < b - 0.1; x += 0.45) box(x, y + 1.72, D - 0.35, 0.12, 2.35, 0.12, trim);
            else box((a + b) / 2, y + 1.72, D - 0.38, b - a, 2.3, 0.06, trim);
          }
          for (const sg of [-1, 1]) {
            const open = !l && sg === turn ? D - 4.3 : D - 0.6; // the steps leave at this end
            if (open < 0.6) continue;
            box(sg * (pw / 2 - 0.35), y + 3.0, open / 2 + 0.12, 0.3, 0.22, open, trim);
            if (near) for (let z = 0.3; z < open; z += 0.45) box(sg * (pw / 2 - 0.35), y + 1.72, z, 0.12, 2.35, 0.12, trim);
            else box(sg * (pw / 2 - 0.35), y + 1.72, open / 2 + 0.12, 0.06, 2.3, open, trim);
          }
        }
        // Porch roof: a shed roof in the house's roof colour, sloping 1.2 ft down from the wall to a
        // fascia, over a soffit; a pediment over a one-storey porch.
        const roofHex = L.cover || "#" + color("#000000").clone().setRGB(...L.roofTint).getHexString();
        slope(0, -fall / (D + 0.6), 0, top - fall / 2, (D + 0.6) / 2, pw + 0.8, 0.3, D + 0.6, roofHex);
        box(0, ceiling, D / 2, pw + 0.4, 0.14, D - 0.1, trim);
        box(0, top - fall - 0.35, D + 0.55, pw + 0.9, 0.7, 0.16, trim);
        for (const sx of [-1, 1]) slope(0, -fall / (D + 0.6), sx * (pw / 2 + 0.42), top - fall / 2 - 0.3, (D + 0.6) / 2, 0.14, 0.6, D + 0.6, trim);
        if (levels === 1 && near !== null && top - fall + rise + 0.3 <= roof.room) pediment(0, top - fall - 0.05, D + 0.45, pw + 0.7, rise, trim);
        // Steps from the lowest deck to the ground.
        opts.flights?.push({steps, riser, turn, up: gap(turn ? D - 2.3 : D + (steps - 1) * 0.95, turn ? turn * (pw / 2 + steps - 1) : stepsAt) - drop + riser});
        // The stone under them goes down to the ground on both sides.
        if (turn) for (let j = 1; j < steps; j++) {
          const side = turn * (pw / 2 + j - 0.5), foot = Math.max(drop, j * riser + 0.3, gap(D - 0.5, side + turn / 2) + 0.2);
          box(side, (-foot - j * riser) / 2, D - 2.3, 1.0, foot - j * riser, 3.6, "#9c958a");
        }
        const foot = Math.max(drop, ...[-2, 2].map(side => gap(D + (steps - 1) * 0.95, stepsAt + side) + 0.2));
        if (!turn) for (let j = 1; j < steps; j++)
          box(stepsAt, (-foot - j * riser) / 2, D + (j - 0.5) * 0.95, 4.0, foot - j * riser, 0.95, "#9c958a");
      }
      // A pediment: two rake boards rising to a peak and a stepped tympanum, centred at x, base at y,
      // its face at z out from the wall.
      function pediment(x, y, z, width, rise, trim) {
        const k = rise / (width / 2);
        for (const s of [-1, 1])
          slope(-s * k, 0, x + s * width / 4, y + rise / 2 + 0.2, z, width / 2 + 0.25, 0.42, 0.5, trim);
        for (let j = 0; j < 4; j++) {
          const h = rise * (j + 0.5) / 4, half = (width / 2) * (1 - (j + 1) / 4.4);
          box(x, y + h, z - 0.12, 2 * half, rise / 4 + 0.02, 0.2, trim);
        }
        box(x, y + 0.05, z, width + 0.2, 0.3, 0.5, trim);
      }
      // A box bay window, `storeys` high, projecting 2.2 ft: paint-coloured sides, a pane per storey and a
      // flat cap. Illustration on wood houses only.
      function bayWindow(bw, storeys, near) {
        const D = 2.2, h = storeys * p.storey, trim = L.trim;
        box(0, h / 2 - 0.4, D / 2, bw, h + 0.8, D, L.wall);
        box(0, h + 0.3, D / 2 + 0.15, bw + 0.6, 0.45, D + 0.4, trim);
        box(0, h + 0.62, D / 2 + 0.1, bw + 0.4, 0.2, D + 0.2, "#6e6a66");
        box(0, -0.35, D / 2 + 0.05, bw + 0.3, 0.3, D + 0.15, trim);
        for (const s of [-1, 1]) box(s * (bw / 2 - 0.15), h / 2, D + 0.02, 0.32, h, 0.1, trim);
        for (let l = 0; l < storeys; l++) {
          const y0 = l * p.storey + 2.2, ph = Math.min(5.6, p.storey - 3.4);
          box(0, y0 - 0.15, D + 0.1, bw - 0.9, 0.3, 0.25, trim);
          box(0, y0 + ph + 0.2, D + 0.06, bw - 0.9, 0.4, 0.14, trim);
          for (const s of [-1, 0, 1]) box(s * (bw - 1.6) / 3, y0 + ph / 2, D + 0.05, 0.22, ph, 0.1, trim);
          room = [bw, p.storey, (L.seed % 991) * 0.31 + l, HOME];
          pane(0, y0 + ph / 2, D + 0.02, bw - 1.3, ph, "#2a3640");
          room = null;
          if (l < storeys - 1) box(0, (l + 1) * p.storey, D + 0.05, bw, 0.4, 0.14, trim);
        }
      }
      // What is in the way of steps along this wall, `out` ft from it, from a to b ft beside the door: another wall of the house, or its corner.
      function past(a, b, out) {
        const at = (x, y) => [(x - w.x0) * ex + (y - w.y0) * ey - cu, (x - w.x0) * w.nx + (y - w.y0) * w.ny], lo = Math.min(a, b), hi = Math.max(a, b);
        const hit = p.walls.some(v => {
          if (v === w) return false;
          const [u0, o0] = at(v.x0, v.y0), [u1, o1] = at(v.x1, v.y1), clip = o => u0 + (u1 - u0) * (o - o0) / (o1 - o0);
          return [out - 1, out + 1].some(o => o0 > o !== o1 > o && clip(o) > lo && clip(o) < hi);
        });
        return hit ? 12 : cu + lo < -2 || cu + hi > w.len + 2 ? 4 : 0;
      }
      // A landing with its steps along the wall, and an iron railing on the open sides.
      function along(half, deep, steps, riser, drop, turn, stone, near) {
        const low = side => bz - ground(w.x0 + ex * (cu + side) + w.nx * deep, w.y0 + ey * (cu + side) + w.ny * deep) + 0.2;
        box(0, -Math.max(0.5, low(-half), low(half)) / 2, deep / 2, 2 * half, Math.max(0.5, low(-half), low(half)), deep, stone);
        for (let j = 1; j < steps; j++) {
          const foot = Math.max(drop, j * riser + 0.3, low(turn * (half + j)));
          box(turn * (half + j - 0.5), -(foot + j * riser) / 2, deep - 1.6, 1.0, foot - j * riser, 3.2, stone);
        }
        if (!near) return;
        const H = 2.9, run = steps - 1.25, z = deep - 0.15, end = -turn * (half - 0.1), x = turn * half;
        for (const [px, py, pz] of [[end, 0, 0.25], [end, 0, z], [x, 0, z], [x + turn * run, -run * riser, z]]) box(px, py + H / 2, pz, 0.14, H, 0.14, RAIL);
        box(end, H, z / 2 + 0.12, 0.1, 0.12, z - 0.25, RAIL);
        box(0, H, z, 2 * half, 0.12, 0.1, RAIL);
        for (const [y, h] of [[H, 0.12], [0.35, 0.08]]) slope(-turn * riser, 0, x + turn * run / 2, y - run * riser / 2, z, run, h, 0.1, RAIL);
        for (let d = 0.7; d < z - 0.05; d += 0.55) box(end, H / 2, d, 0.05, H, 0.05, RAIL);
        for (let d = 0.45 - 2 * half; d < run - 0.1; d += 0.5) box(x + turn * d, d < 0 ? H / 2 : (H + 0.35) / 2 - d * riser, z, 0.05, d < 0 ? H : H - 0.35, 0.05, RAIL);
      }
      function entry(p, w, box, pane, width, near, porch = 0) {
        const dw = 3.1, dh = Math.min(7.2, p.storey - 1.6);
        const trim = L.trim, door = L.accent;
        box(-(dw / 2 + 0.22), dh / 2 + 0.25, 0.1, 0.44, dh + 0.5, 0.2, trim);
        box(dw / 2 + 0.22, dh / 2 + 0.25, 0.1, 0.44, dh + 0.5, 0.2, trim);
        box(0, dh + 0.75, 0.14, dw + 1.1, 0.5, 0.28, trim);
        box(0, dh / 2 - 0.15, 0.03, dw, dh - 0.3, 0.06, door);
        if (near) {
          for (const y of [dh * 0.27, dh * 0.62]) box(0, y, 0.07, dw - 0.9, dh * 0.24, 0.04, door);
          box(dw / 2 - 0.45, dh * 0.47, 0.09, 0.12, 0.12, 0.12, "#c9b27a");
        }
        room = [dw + 4, p.storey, (L.seed % 977) * 0.41, HOME];
        pane(0, dh + 0.25, 0.05, dw - 0.3, 0.42, "#2a3640");
        // Sidelights each side of the door, in a wide enough bay.
        if (near && width >= 7.4 && L.seed % 3 !== 2)
          for (const s of [-1, 1]) {
            const x = s * (dw / 2 + 0.95);
            pane(x, dh / 2 + 0.7, 0.05, 0.85, dh - 1.6, "#2a3640");
            box(x, 0.55, 0.06, 1.0, 1.0, 0.1, door);
            box(s * (dw / 2 + 1.55), dh / 2 + 0.25, 0.1, 0.3, dh + 0.5, 0.2, trim);
          }
        room = null;
        // The house number from the assessor site address (a record), on the head board over the door.
        const num = near && front && /^(\d+[A-Z]?)\b/.exec((p.info && p.info.address) || "");
        if (num) labels.push({X: w.x0 + ex * cu + w.nx * 0.3, Y: w.y0 + ey * cu + w.ny * 0.3, H: bz + dh + 0.75,
          nx: w.nx, ny: w.ny, w: 1.6, h: 0.42, text: num[1], fg: L.kind === "wood" ? "#2b2b2b" : "#e8d9a8", face: 1});
        // A wall lantern beside the door.
        if (near && !(p.levels >= 4 && !wood)) {
          const lx = (L.seed % 2 ? 1 : -1) * (dw / 2 + (width >= 7.4 && L.seed % 3 !== 2 ? 2.05 : 0.95));
          box(lx, dh * 0.8, 0.2, 0.14, 0.3, 0.4, RAIL);
          box(lx, dh * 0.8 - 0.1, 0.55, 0.48, 0.75, 0.48, RAIL);
          box(lx, dh * 0.8 - 0.1, 0.55, 0.36, 0.55, 0.5, "#efd9a0");
          box(lx, dh * 0.8 + 0.34, 0.55, 0.6, 0.12, 0.6, RAIL);
        }
        if (porch) return;
        const portico = wood && L.seed % 2 === 0;
        if (p.levels >= 4 && !wood) {
          // The entrance of a tall block: a flat metal canopy on two rods, over glazed double doors.
          const cw = Math.min(width + 1.5, 11);
          box(0, dh + 1.5, 2.4, cw, 0.7, 4.8, "#3a3d40");
          box(0, dh + 1.92, 2.4, cw - 0.2, 0.14, 4.6, "#4a4d51");
          for (const s of [-1, 1]) slope(0, 0.55, s * (cw / 2 - 0.5), dh + 2.9, 2.2, 0.08, 0.08, 4.2, RAIL);
          room = [dw + 4, p.storey, (L.seed % 977) * 0.41, OFFICE];
          for (const s of [-1, 1]) pane(s * dw / 4, dh / 2 + 0.2, 0.06, dw / 2 - 0.3, dh - 1.2, "#2a3640");
          room = null;
        } else if (portico) {
          // A portico: two columns on the landing, an entablature and a pediment.
          for (const s of [-1, 1]) {
            box(s * (dw / 2 + 0.95), (dh + 1.1) / 2, 2.75, 0.42, dh + 1.1, 0.42, trim);
            box(s * (dw / 2 + 0.95), 0.15, 2.75, 0.6, 0.3, 0.6, trim);
            box(s * (dw / 2 + 0.95), 0.2, 0.15, 0.3, 0.4, 0.3, trim);
          }
          box(0, dh + 1.35, 1.6, dw + 2.9, 0.5, 3.25, trim);
          box(0, dh + 1.62, 1.6, dw + 2.7, 0.08, 3.1, "#77706a");
          pediment(0, dh + 1.6, 3.15, dw + 3.0, 1.35, trim);
        } else {
          // Hood on two brackets.
          box(0, dh + 1.3, 1.25, dw + 2.4, 0.22, 2.6, trim);
          if (near) for (const s of [-1, 1]) box(s * (dw / 2 + 0.7), dh + 0.85, 0.45, 0.22, 0.75, 0.8, trim);
        }
        // Stoop: risers from the first floor down to the ground at the foot of the steps.
        const fall = (out, side) => bz - ground(w.x0 + ex * (cu + side) + w.nx * out, w.y0 + ey * (cu + side) + w.ny * out);
        const half = dw / 2 + 1.1, deep = 3.2;
        const {steps, riser, drop, turn} = flight(Math.max(0, fall(4, 0)), 8, (k, turn) => turn ? fall(deep - 1.6, turn * (half + k - 1)) : fall(deep + k - 1, 0),
          (k, turn) => past(turn * half, turn * (half + k - 1), deep - 1.6));
        const stone = wood ? "#b8b0a2" : "#a9a196";
        opts.flights?.push({steps, riser, turn, up: (turn ? fall(deep - 1.6, turn * (half + steps - 1)) : fall(deep + steps - 1, 0)) - drop + riser});
        if (turn) return along(half, deep, steps, riser, drop, turn, stone, near);
        // The stone goes down to the ground at the foot, so that no step hangs in the air.
        const foot = Math.max(drop, ...[-half, half].map(side => fall(deep + steps - 1, side) + 0.2));
        box(0, -foot / 2, deep / 2, 2 * half, foot, deep, stone);
        for (let j = 1; j < steps; j++)
          box(0, -(foot + j * riser) / 2, deep + j * 1.0 - 0.5, 2 * half + j * 0.02, foot - j * riser, 1.0, stone);
        if (near && steps >= 3)
          for (const s of [-1, 1]) {
            // Iron railing: a newel at the landing edge and at the foot, a level rail over the landing and
            // one sloped rail down the flight, with pickets under both.
            const x = s * (dw / 2 + 1.05), run = steps - 1, foot = 3.2 + run - 0.25;
            const H = 2.9, k = riser; // the flight drops one riser a foot
            box(x, H / 2, 0.25, 0.14, H, 0.14, RAIL);
            box(x, H / 2, 3.05, 0.14, H, 0.14, RAIL);
            box(x, H / 2 - run * k, foot, 0.14, H, 0.14, RAIL);
            box(x, H, 1.65, 0.1, 0.12, 2.8, RAIL);
            slope(0, -k, x, H - (foot - 3.05) / 2 * k, (3.05 + foot) / 2, 0.1, 0.12, foot - 3.05, RAIL);
            slope(0, -k, x, 0.35 - (foot - 3.05) / 2 * k, (3.05 + foot) / 2, 0.06, 0.08, foot - 3.05, RAIL);
            for (let z = 0.7; z < 3.0; z += 0.55) box(x, H / 2, z, 0.05, H, 0.05, RAIL);
            for (let z = 3.5; z < foot - 0.2; z += 0.5) {
              const t = (z - 3.05) * k;
              box(x, (H + 0.35) / 2 - t, z, 0.05, H - 0.35, 0.05, RAIL);
            }
          }
      }
    });
  }
  if (opts.flights) return;
  yield;
  return yield* assemble(THREE, {blocks, glass, labels, mats, sky: opts.sky, name: "front relief",
    illustration: "window bays, doors, stoops, porches, bay windows, belts, shopfronts, awnings, sign boards and cornice brackets"});
}

/**
 * Boxes, panes of glass and sign letters as one Group of instanced meshes: a generator, shared with the fronts
 * drawn by hand (facades.mjs). A box is [X, Y, H, nx, ny, w, h, d, colour, room, pane, lean]: its centre, the way
 * it faces, its size, and a lean of [rise a foot along, rise a foot out, turn in its own plane]. `lit` holds boxes
 * that shine at dusk, drawn with the `lantern` material.
 */
export function* assemble(THREE, {blocks, glass, labels, lit = [], lantern = null, mats, sky, name, illustration}) {
  const colors = new Map();
  const color = c => (colors.has(c) ? colors.get(c) : (colors.set(c, new THREE.Color(c)), colors.get(c)));
  const group = new THREE.Group();
  group.name = name;
  group.userData.illustration = illustration;
  const m = new THREE.Matrix4();
  for (const [items, isGlass] of [[blocks, false], [glass, true], [lantern ? lit : [], false]]) {
    if (!items.length) continue;
    const geo = isGlass ? new THREE.PlaneGeometry() : new THREE.BoxGeometry(), shines = items === lit;
    const mesh = new THREE.InstancedMesh(geo, isGlass ? mats.glassFor(sky) : shines ? lantern : mats.solid, items.length);
    for (let i = 0; i < items.length; i++) {
      const [X, Y, H, nx, ny, w, h, d, c, , , k] = items[i];
      const cos = k?.[2] ? Math.cos(k[2]) : 1, sin = k?.[2] ? Math.sin(k[2]) : 0;
      m.set(-ny * w * cos, ny * h * sin, nx * d, X, k ? k[0] * w + w * sin : 0, h * cos, k ? k[1] * d : 0, H, -nx * w * cos, nx * h * sin, -ny * d, -Y, 0, 0, 0, 1);
      mesh.setMatrixAt(i, m);
      if (!shines) mesh.setColorAt(i, isGlass ? color(c).clone().lerp(color("#eaf1f2"), 0.67) : color(c));
      if (i && i % 4096 === 0) yield;
    }
    if (isGlass) {
      const {room, pane} = instanceRooms(items.map(q => q[9] || [0, 0, 0, -1]), items.map(q => q[10] || [0, 0, 0, 0]));
      geo.setAttribute("room", room);
      geo.setAttribute("pane", pane);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow = !isGlass && !shines;
    mesh.receiveShadow = !shines;
    mesh.computeBoundingSphere();
    mesh.name = isGlass ? "front glazing" : "front trim";
    mesh.userData = {illustration: isGlass ? "window glass and rooms" : illustration};
    mesh.raycast = () => {};
    group.add(mesh);
  }
  const letters = letteringMesh(THREE, labels);
  if (letters) group.add(letters);
  group.userData.counts = {boxes: blocks.length, panes: glass.length, names: labels.length};
  group.userData.names = labels.map(l => l.text);
  return group;
}
