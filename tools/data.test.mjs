// Breaks copies of the published files and expects tools/data.mjs to notice: node --test tools/*.test.mjs
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import test from "node:test";
import {fileURLToPath} from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const check = dir => {
  try { return {ok: true, out: execFileSync(process.execPath, [join(root, "tools/data.mjs"), dir], {encoding: "utf8"})}; }
  catch (e) { return {ok: false, out: e.stdout + e.stderr}; }
};

test("what is published passes, and each kind of break fails", async t => {
  const dir = mkdtempSync(join(tmpdir(), "data-check-"));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  for (const f of ["data", "charlottesville", "SOURCES.md"]) cpSync(join(root, f), join(dir, f), {recursive: true});
  const clean = check(dir);
  assert.ok(clean.ok, clean.out);

  // Change one file, expect the words, put it back.
  async function broken(name, file, change, words) {
    await t.test(name, () => {
      const path = join(dir, file);
      let before = null;
      try { before = readFileSync(path, "utf8"); } catch {}
      writeFileSync(path, change(before));
      const r = check(dir);
      if (before === null) rmSync(path); else writeFileSync(path, before);
      assert.ok(!r.ok, "the check passed");
      assert.match(r.out, words);
    });
  }
  const json = change => text => { const d = JSON.parse(text); change(d); return JSON.stringify(d); };

  await broken("an owner's name on a record", "data/city/parking.json", json(d => d.features[0].p.OwnerName = "x"), /a field named OwnerName/);
  await broken("an editor in a list of columns", "data/walk/fronts.json", json(d => d.parcel_fields.push("LASTEDITOR")), /a field named LASTEDITOR/);
  await broken("an email address in a row with no names", "data/maplayers/civic.json", json(d => d.rows[0][3] = "ask someone@example.org"), /an email address/);
  await broken("a phone number", "data/maplayers/civic.json", json(d => d.rows[0][3] = "call (434) 555-0100"), /a phone number/);
  await broken("a staff login", "data/maplayers/civic.json", json(d => d.rows[0][3] = "CITY\\jdoe"), /a staff login/);
  await broken("a file that the DATA list does not have", "data/walk/new.json", () => '{"rows":[[1]]}', /data\/walk\/new\.json: not in the DATA list/);
  await broken("a layer with no licence", "data/maplayers/index.json", json(d => d.layers[1].licence = ""), /no licence/);
  await broken("a source missing from the credits", "SOURCES.md", s => s.replace("| Viewer code", "| Something | A new place | CC0 |\n| Viewer code"), /does not know/);
  await broken("a building a mile high", "data/walk/heights.json", json(d => d.rows[0][1] = 5280), /ft tall/);
  await broken("a place with no picture", "data/walk/manifest.json", json(d => d.places[0].key = "nowhere"), /no picture for the place nowhere/);
  await broken("a link that is not https", "charlottesville/cities.json", json(d => d.cities[0].url = "http://example.org/"), /not https/);
});
