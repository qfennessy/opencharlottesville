// What is recorded, estimated, drawn or missing: the one list behind the landing page, the walk's "What is
// real?" list (both filled at build time by landing/build.mjs) and the line on every building card (ui.mjs).
// The idea of sorting it this way is from Open JP (https://github.com/aatmaj28/open-jp).
import {FACADES} from "./facades.mjs";
import {STYLES} from "./style.mjs";

export const WORDS = {recorded: "Recorded", estimated: "Estimated", drawn: "Drawn", missing: "Missing"};
const MEANING = {
  recorded: "A public record or a measurement gives it.",
  estimated: "Worked out or guessed from other facts, by us or by the source.",
  drawn: "Made up so that it looks like a street. It is evidence of nothing.",
  missing: "No record, so it is left out or marked.",
};
/** A height from this source is an estimate, not a record. */
export const estimatedHeight = source => source === "Overture Maps height";
/** How an estimate that the City made itself is marked. */
export const BY_CITY = "estimated, by the City";

/** The counts in the list, from the data files. json(path) reads one of data/. A height is counted by the source a card names. */
export function realCounts(json) {
  const m = json("walk/manifest.json"), heights = json("walk/heights.json"), buildings = m.counts.buildings;
  const source = new Map(heights.rows.map(([row, , s]) => [row, heights.sources[s]]));
  const levels = json("walk/levels.json"); // roof levels measured by laser replace the height on record
  for (const [row, survey] of levels.rows) source.set(row, levels.sources[survey]);
  const count = test => [...source.values()].filter(test).length;
  let noCity = 0, noCounty = 0;
  for (let row = 1; row <= buildings; row++) if (!source.has(row)) row > m.city_rows.buildings && !(row >= m.city_rows.left_out?.[0]) ? noCounty++ : noCity++;
  const {rows: roofs, wings} = json("walk/roofs.json"), decks = json("walk/decks.json").decks;
  return {
    buildings, parcels: m.counts.parcels, crowns: m.counts.trees, laserCrowns: m.counts.trees_laser || 0,
    cityHeights: count(s => s === "City HeightFt"), laserHeights: count(s => /lidar/.test(s)), taggedHeights: count(s => s === "OpenStreetMap height"),
    estimatedHeights: count(estimatedHeight), noHeight: noCity + noCounty, noCity, noCounty,
    photoRoofs: roofs.filter(r => r[2] === 1 || r[2] === 3).length, laserRoofs: roofs.filter(r => r[3] && r[6] < 3).length + wings.length,
    measuredDecks: decks.filter(d => d.year).length, lineDecks: decks.filter(d => !d.year).length, fronts: FACADES.length,
    steeples: json("walk/steeples.json").rows.length, then: ["then-1907", "then-1907-corner", "then-1920", "then-1920-hill"].flatMap(f => json(`walk/${f}.json`).buildings), homes: json("walk/rows.json").rows.reduce((s, r) => s + r[2].length, 0), skywalks: json("walk/skywalks.json").bridges.length, guessedUnder: json("walk/skywalks.json").bridges.filter(b => !b[5]).length,
  };
}

function lists(c, n) {
  return {
    recorded: [
      `Outlines of ${n(c.buildings)} buildings and ${n(c.parcels)} parcels`,
      `${n(c.cityHeights)} building heights from the City, ${n(c.laserHeights)} from laser surveys of 2015 and 2024` +
        (c.taggedHeights ? `, ${n(c.taggedHeights)} from OpenStreetMap` : ""),
      `${n(c.photoRoofs)} roof colours measured on air photos of 2018 and 2025, and ${n(c.laserRoofs)} roof shapes measured by laser`,
      "Streets, sidewalks, parks, water and the lie of the land",
      "Names of shops and landmarks",
      "Bus stops, and the scheduled times of Charlottesville Area Transit at each, from its published timetable. They are not live",
      `${n(c.measuredDecks)} bridge decks measured by laser`,
      `${n(c.laserCrowns)} tree crowns: place and height measured in laser surveys of 2015 and 2025`,
      `${n(c.steeples)} church steeples, their height and simple shape measured by laser`,
      `${n(c.skywalks)} bridges between buildings, over a street or a walkway: places from OpenStreetMap, roofs measured by laser`,
      "The seats of Scott Stadium, their slope and height",
      "The tent of the Ting Pavilion and the arch over it, measured by laser",
      "The Albemarle County Courthouse, from measured drawings of 1976, with its cupola measured by laser",
      "Inge’s Store, Fry’s Spring Filling Station, the Carter-Gilmer House, the Farm and the old county jail, from measured drawings of 1979 to 1996",
      "The walls and roofs of the three halls at the south end of the Lawn, of Memorial Gymnasium and of John Paul Jones Arena: outlines from OpenStreetMap, heights measured by laser",
      `The Rotunda’s shape, and the main heights of the ${n(c.fronts)} fronts drawn by hand`,
      "The shapes of The Haven, Woolen Mills Chapel and the amphitheatre’s seats, from laser scans",
      "The shapes of nine Pavilions on the Lawn, the West Range and Monticello, from the measured drawings of the Historic American Buildings Survey",
      `Downtown in 1907 and 1920, one block of Vinegar Hill in 1920, and the Corner and the University in 1907: the outlines and uses of ${n(c.then.length)} parts of buildings, the materials of ${n(c.then.filter(b => b.material !== "special").length)}, the floors of ${n(c.then.filter(b => b.read !== "guess").length)} and ${n(c.then.filter(b => b.printed).length)} heights, read from fire insurance maps with the help of AI`,
      "What a building’s card gives from City records, such as year built, zoning, permits, values and sales",
    ],
    estimated: [
      `${n(c.estimatedHeights)} building heights, from Overture Maps`,
      `In 1907 and 1920: the other heights, from the floors, and ${n(c.then.filter(b => b.read === "guess").length)} numbers of floors`,
      "A height worked out from the number of storeys, where a building has no height",
      `${n(c.crowns - c.laserCrowns)} tree crowns where no laser survey was read: place, height and width read from satellite pictures`,
      `How wide those measured tree crowns are, from the ground each one covers`,
      `The underside of ${n(c.guessedUnder)} of the bridges between buildings, which the laser did not show`,
      `The walls between ${n(c.homes)} homes that share a building, such as row houses: drawn on the lines between their lots`,
      "Where the sun and the moon stand at a date and time you choose: worked out, not observed",
      "The height of a sidewalk or the edge of a street beside a bank: kept close to level with the middle of the street, because the survey spreads the bank over it",
      "In the county, and on private drives in the city: street widths, from the number of lanes or the kind of street, where none is mapped",
      `${n(c.lineDecks)} bridge decks that were not measured: a straight line between their ends`,
      "Forest, field, pavement and water beyond the city, read from satellite pictures",
      `Marked “${BY_CITY}”: rooftop solar, and a building use that the assessor imputed`,
    ],
    drawn: [
      "The look of buildings: windows, doors, shopfronts and wall colours",
      "Roof colours and shapes that were not measured or mapped",
      `The colours and details of the Rotunda, of Scott Stadium, of the Ting Pavilion, of the halls at the south end of the Lawn, of the two sports halls of the University, of the scanned landmarks and of the ${n(c.fronts)} fronts drawn by hand`,
      "Tree shapes, people, cars, buses and the stalls of parking lots",
      "Lamps, benches, café tables, signals, poles and wires",
      "The drone and the jet pack that you can fly with, and the blinds in every window while you do",
      "The car that you can drive. How it drives is a game, not how a real car behaves",
      "A bikeway that the City proposed in 2025 for a block of 5th Street SW, shown only when you choose it. It is a proposal, not a record of what is there",
      "Sky, weather, stars, light and sounds, and which windows, lamps and signs are lit at night",
    ],
    missing: [
      "In the city, buildings under 600 square feet, and a few parking decks, that the City’s outlines leave out",
      `A height for ${n(c.noHeight)} buildings: ${n(c.noCity)} in the city and ${n(c.noCounty)} in Albemarle County`,
      "In Albemarle County, the year built and use on record: the State gives an outline, a parcel and an address",
      "What was built at Scott Stadium after the laser survey of 2015",
      "Buildings torn down: the years panel shows only those that still stand. The views of 1907 and 1920 are the exception: they cover downtown, one block of Vinegar Hill in 1920, and the Corner and the University in 1907. The rest of Vinegar Hill and the streets south of the railway are left out",
    ],
  };
}

/** The four lists as HTML, for both pages. n formats a number. */
export function realHTML(counts, n) {
  const all = lists(counts, n);
  return `<div class="real-lists">` + Object.keys(WORDS).map(k => `<div><h3>${WORDS[k]}</h3><p>${MEANING[k]}</p><ul>${all[k].map(t => `<li>${t}</li>`).join("")}</ul></div>`).join("") +
    `</div><details class="real-all"><summary>Everything that is drawn, one by one</summary><ul>${STYLES.illustrated.illustrations.map(t => `<li>${t}</li>`).join("")}</ul></details>`;
}

/** The note under the switch in "What is real?", while the drawn parts show. */
export const DRAWN_NOTE = `<b>${WORDS.drawn}:</b> the sky, light, surfaces, kerbs, wall colours, windows, posts and tree shapes are not records. Turn the switch on to take them away.`;

/** The line on a building card: {recorded: [], estimated: [], missing: [], drawn: []}. It has to fit one line on a
    computer, so when something is estimated or missing and something drawn, what is recorded goes unsaid. */
export function cardLine(parts) {
  const tight = parts.drawn?.length && (parts.estimated?.length || parts.missing?.length);
  return Object.keys(WORDS).filter(k => parts[k]?.length && !(tight && k === "recorded"))
    .sort((a, b) => (a === "drawn") - (b === "drawn"))
    .map(k => `<b>${WORDS[k]}:</b> ${parts[k].join(", ")}.`).join(" ");
}
