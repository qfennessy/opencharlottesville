// Build the site into dist/, ready to publish: node charlottesville/walk/bundle.mjs
// The landing page is dist/index.html. The walk and everything it loads are in dist/walk/.
// Uses esbuild and three from viewer/node_modules (npm ci --prefix viewer --ignore-scripts).
import {createRequire} from "node:module";
import {cpSync, mkdirSync, readFileSync, rmSync, writeFileSync} from "node:fs";
import {dirname, resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {buildLanding} from "../landing/build.mjs";

const here = dirname(fileURLToPath(import.meta.url)), root = resolve(here, "../.."), dist = resolve(root, "dist"), walk = resolve(dist, "walk");
const viewer = resolve(root, "viewer");
const esbuild = createRequire(resolve(viewer, "package.json"))("esbuild");
const read = f => readFileSync(resolve(root, f), "utf8");
const result = await esbuild.build({
  absWorkingDir: root, entryPoints: ["charlottesville/walk/src/app.mjs"], bundle: true, write: false, minify: true, format: "iife",
  platform: "browser", target: "es2022", nodePaths: [resolve(viewer, "node_modules")], legalComments: "none", metafile: true,
  // Open Cambridge and Open Medford modules are MIT; keep the licences of all the code they carry.
  banner: {js: "/*! Charlottesville Walk. " + [["Open Cambridge and Open Medford", "LICENSE"], ["three.js", "viewer/THREE-LICENSE"], ["earcut", "viewer/EARCUT-LICENSE"],
    ["Boston Drive (sky cloud banks in viewer/lighting.js)", "viewer/BOSTON-DRIVE-LICENSE"]]
    .map(([name, f]) => name + ": " + read(f).trim().replace(/\*\//g, "* /")).join("\n\n") + " */"},
});
rmSync(dist, {recursive: true, force: true});
mkdirSync(walk, {recursive: true});
writeFileSync(resolve(walk, "app.js"), result.outputFiles[0].text);
for (const [from, to] of [["charlottesville/walk/index.html", "index.html"], ["charlottesville/walk/walk.css", "walk.css"], ["data", "data"], ["LICENSE", "LICENSE.txt"]])
  cpSync(resolve(root, from), resolve(walk, to), {recursive: true});
for (const f of ["evsedan24", "suv90", "fastback24"]) cpSync(resolve(root, `tour/traffic/${f}.glb`), resolve(walk, `tour/traffic/${f}.glb`));
cpSync(resolve(root, "audio/sfx"), resolve(walk, "audio/sfx"), {recursive: true, filter: f => !f.endsWith(".py")});
buildLanding(root, dist);
console.log("dist/walk/app.js " + result.outputFiles[0].text.length + " bytes");
if (process.argv.includes("--inputs")) console.log(Object.keys(result.metafile.inputs).join("\n"));
