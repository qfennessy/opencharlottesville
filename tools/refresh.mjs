// What the weekly refresh changed, and whether it is safe to propose (.github/workflows/refresh.yml).
//   node tools/refresh.mjs <out> [--cities-kept]
// Compares the two files the refresh writes with the last commit. Stops with an error when too much has gone,
// because that is more likely a broken download than a change in the City. Else it writes <out>/body.md, copies
// both files to <out>/files/, and says changed=true or false.
import {execFileSync} from "node:child_process";
import {appendFileSync, copyFileSync, mkdirSync, readFileSync, writeFileSync} from "node:fs";
import {dirname, join} from "node:path";
import {fileURLToPath, pathToFileURL} from "node:url";

export const FILES = ["charlottesville/cities.json", "data/walk/parcel-facts.json"];
// How much may go in one refresh. A parcel or a building permit is seldom withdrawn, and a district or a flood map
// seldom changes, so a loss past these means that a layer came back short.
export const LIMITS = {parcels: 0.01, fact: 0.02, few: 5, permits: 0.02, cities: 2};
const FACTS = {zone: "zoning", hood: "neighborhood", school: "school zone", precinct: "precinct", adc: "design control district", conservation: "conservation district",
  corridor: "entrance corridor", protected: "protected property", flood100: "1% flood area", flood500: "0.2% flood area", canopy: "tree cover", solar: "rooftop solar", green: "LEED or Energy Star", permits: "building permits"};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b), n = v => v.toLocaleString("en-US");

function records(before, after) {
  const a = Object.keys(before), b = Object.keys(after);
  return {had: a.length, added: b.filter(k => !(k in before)).length, removed: a.filter(k => !(k in after)).length,
    changed: a.filter(k => k in after && !same(before[k], after[k])).length};
}

export function compareParcels(before, after) {
  const stops = [], A = before.parcels, B = after.parcels, all = records(A, B);
  if (after.schema !== before.schema) stops.push("the facts file has a new format");
  if (all.removed > LIMITS.parcels * all.had) stops.push(`${n(all.removed)} of ${n(all.had)} parcels would be removed`);
  const facts = Object.keys(FACTS).map(f => {
    const had = Object.keys(A).filter(k => f in A[k]), has = Object.keys(B).filter(k => f in B[k]);
    const lost = had.filter(k => !(k in B) || !(f in B[k])).length, gained = has.filter(k => !(k in A) || !(f in A[k])).length;
    if (lost > Math.max(LIMITS.few, LIMITS.fact * had.length)) stops.push(`${n(lost)} of ${n(had.length)} parcels would lose their ${FACTS[f]}`);
    return {name: FACTS[f], had: had.length, gained, lost, changed: had.filter(k => k in B && f in B[k] && !same(A[k][f], B[k][f])).length};
  });
  const permits = d => Object.values(d).reduce((t, p) => t + (p.permits?.[0] || 0), 0), was = permits(A), is = permits(B);
  if (was - is > LIMITS.permits * was) stops.push(`building permits would fall from ${n(was)} to ${n(is)}`);
  if (!(after.permits_to >= before.permits_to)) stops.push("the newest permit is older than the one we have");
  return {stops, all, facts, permits: [was, is], to: [before.permits_to, after.permits_to]};
}

export function compareCities(before, after) {
  const by = d => Object.fromEntries(d.cities.map(c => [c.key, c])), all = records(by(before), by(after)), stops = [];
  if (all.had && !after.cities.length) stops.push("the list of cities would be empty");
  else if (all.removed > LIMITS.cities) stops.push(`${all.removed} cities would be removed`);
  return {stops, all};
}

export function report(cities, parcels, kept) {
  const rows = parcels.facts.filter(f => f.gained || f.lost || f.changed).map(f => `| ${f.name} | ${n(f.gained)} | ${n(f.lost)} | ${n(f.changed)} |`);
  const count = r => `${n(r.added)} added, ${n(r.removed)} removed, ${n(r.changed)} changed`;
  return `The weekly refresh read the City's records and the shared list of cities again. A person has to merge this: merging publishes it.

**Parcels with facts on building cards:** ${count(parcels.all)}.
**Building permits:** ${n(parcels.permits[0])} before, ${n(parcels.permits[1])} now. Newest: ${String(parcels.to[0]).replace(/[^\d-]/g, "")} before, ${String(parcels.to[1]).replace(/[^\d-]/g, "")} now.
**Cities to travel to:** ${count(cities.all)}.${cities.all.added ? " Merging links to a new city, so look at it first." : ""}${kept ? " The new list was not taken, because an address in it did not answer." : ""}
${rows.length ? "\n| Fact | Parcels that gained it | lost it | have a new value |\n|---|--:|--:|--:|\n" + rows.join("\n") + "\n" : ""}
\`tools/data.mjs\` and \`tools/floors.mjs\` passed before this was opened. GitHub does not start the other checks by itself on a pull request that its robot opened: press **Approve workflows to run**.

Opened by \`.github/workflows/refresh.yml\`, not by a person.
`;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = fileURLToPath(new URL("..", import.meta.url)), out = process.argv[2];
  const before = FILES.map(f => JSON.parse(execFileSync("git", ["show", "HEAD:" + f], {cwd: root, encoding: "utf8", maxBuffer: 1 << 28})));
  const after = FILES.map(f => JSON.parse(readFileSync(join(root, f), "utf8")));
  const cities = compareCities(before[0], after[0]), parcels = compareParcels(before[1], after[1]), stops = [...cities.stops, ...parcels.stops];
  if (stops.length) {
    for (const s of stops) console.log(`::error::Stopped, and nothing was changed: ${s}.`);
    console.log("If the City really did this, refresh by hand (README, Rebuild the data) and say why in the pull request.");
    process.exit(1);
  }
  const changed = FILES.some((f, i) => !same(before[i], after[i])), body = report(cities, parcels, process.argv.includes("--cities-kept"));
  console.log(changed ? body : "Nothing changed.");
  mkdirSync(out, {recursive: true});
  writeFileSync(join(out, "body.md"), body);
  for (const f of FILES) {
    mkdirSync(dirname(join(out, "files", f)), {recursive: true});
    copyFileSync(join(root, f), join(out, "files", f));
  }
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `changed=${changed}\n`);
}
