// This town's own lines in the Menu (screen/screen.mjs draws them), and its words on the first screen.
// A line opens a panel of index.html, does one thing, or goes to a page.
import {LOOKS} from "./light.mjs";

const from = name => ctx => ctx.get(name);
const move = from("movement");
export const MENU = [
  {label: "See it from above", id: "above", note: ctx => (move(ctx).view() === "roof" ? "On" : ""), go: ctx => {
    move(ctx).setView(move(ctx).view() === "roof" ? "street" : "roof");
    ctx.renderer.domElement.focus({preventScroll: true}); // the keys that move, tilt and zoom are for the view
  }},
  {label: "Go back in time", id: "past", go: ctx => ctx.get("time").enter()},
  {label: "Time and weather", panel: "weather", note: ctx => (ctx.state.mode === "geometry" ? "" : LOOKS.find(l => l[0] === ctx.get("light").look())?.[1] || "")},
  {label: "Sound", id: "sfx", stay: true}, // sound.mjs turns it on and off
  {label: "Find homes", id: "homes", go: ctx => ctx.get("ui").findHomes()},
  {label: "Visit another city", id: "openTravel"}, // travel.mjs
  {heading: "Ways to get around"},
  {label: "Fly a drone", id: "fly", go: ctx => ctx.get("flight").start()}, // flight.mjs
  {label: "Put on a jet pack", id: "jetpack", go: ctx => ctx.get("flight").start("jetpack")},
  {label: "Drive a car", id: "driveCar", go: ctx => ctx.get("flight").start("drive")}, // drive.mjs
  {heading: "About"},
  {label: "What is real?", panel: "real"},
  {label: "Share this spot", panel: "share"},
  {label: "Report a mistake", id: "reportOpen"}, // report.mjs
  {label: "Settings", panel: "settings"},
  {label: "Home page", href: "../"},
];
export const WORDS = {name: "Charlottesville Walk", hint: "Drag to look around. Tap a building to learn about it."};
