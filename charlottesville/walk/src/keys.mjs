// Single keys that start something (J for the jet pack, M for the map, V for the other view) do nothing while something else is open.
const OPEN = "#info, #proposal, #survey, #years, #findHomes";

/** With the Menu, a panel or the search open the keys are theirs. */
export const panelOpen = () => !!document.body.dataset.panel || !!document.querySelector("dialog[open]");
/** The same, or a card. The cards of the trail and of the way back to another city stand there all the time, so they do not count. */
export const somethingOpen = () => panelOpen() || [...document.querySelectorAll(OPEN)].some(c => c.checkVisibility?.() ?? !c.hidden);
