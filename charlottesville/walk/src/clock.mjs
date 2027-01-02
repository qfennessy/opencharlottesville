// "Date and time" under Time and weather in the Menu: the walk's light follows the real sun at that instant (night.mjs). Times are
// Charlottesville's, whatever zone the visitor is in. light.mjs keeps the choice and puts it in the link.
import {clockText, parseDate, sunTimes, wallTime} from "./sun.mjs";

/** {sync(chosen, live, date, minutes, enabled)}. on: {set(date, minutes), now(), usual()} */
export function clockPanel(on) {
  const holder = typeof document !== "undefined" && document.getElementById("clock");
  if (!holder) return {sync() {}};
  const $ = id => holder.querySelector("#" + id);
  const date = $("clockDate"), time = $("clockTime");
  let shown = null;
  date.addEventListener("change", () => parseDate(date.value) && on.set(date.value, +time.value));
  time.addEventListener("input", () => shown && on.set(parseDate(date.value) || shown, +time.value));
  $("clockNow").addEventListener("click", on.now);
  $("clockUsual").addEventListener("click", on.usual);
  return {
    sync(chosen, live, day, minutes, enabled) {
      holder.disabled = !enabled;
      if (!chosen) ({date: day, minutes} = wallTime(Date.now())); // what the controls start from
      shown = day;
      date.value = day;
      time.value = minutes;
      time.setAttribute("aria-valuetext", clockText(minutes));
      $("clockShown").textContent = clockText(minutes);
      $("clockNow").setAttribute("aria-pressed", String(chosen && live));
      $("clockUsual").hidden = !chosen;
      const {rise, set} = sunTimes(day);
      $("clockSun").textContent = `Sunrise ${clockText(rise)}, sunset ${clockText(set)}.`;
    },
  };
}
