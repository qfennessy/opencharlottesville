// Opening views for the named places, written by build/views.py: a point on a mapped street and a heading.
// These are camera choices, not records.
//
// Interface: viewFor(key) -> {x, y, heading, street} in local feet, headings clockwise from north, or null.

export const VIEWS = {
  "downtown-mall": {x: 2618, y: -2260, heading: 297, street: "East Main Street"},
  "rotunda": {x: -3955, y: -70, heading: 201, street: "University Avenue"},
  "the-lawn": {x: -4205, y: -700, heading: 22, street: "the Lawn"},
  "the-corner": {x: -3339, y: -487, heading: 106, street: "University Avenue"},
  "west-main": {x: -1209, y: -1557, heading: 101, street: "West Main Street"},
  "vinegar-hill": {x: 940, y: -1560, heading: 140, street: "4th Street Northwest"},
  "ting-pavilion": {x: 3340, y: -2549, heading: 112, street: "East Main Street"},
  "court-square": {x: 3374, y: -1922, heading: 11, street: "East Jefferson Street"},
  "belmont": {x: 3940, y: -4224, heading: 159, street: "Monticello Road"},
  "ix-art-park": {x: 2121, y: -3911, heading: 318, street: "IX Art Park"},
  "amtrak-station": {x: -701, y: -1781, heading: 208, street: "service"},
  "dairy-market": {x: -289, y: 539, heading: 265, street: "Grady Avenue"},
  "mcintire-park": {x: 3050, y: 3847, heading: 50, street: "McIntire Park Drive"},
  "riverview-park": {x: 9220, y: -4085, heading: 94, street: "service"},
  "rivanna-trail": {x: 5750, y: -8376, heading: 248, street: "Rivanna Trail"},
  "scott-stadium": {x: -7128, y: -1893, heading: 147, street: "the field"},
  "stonefield": {x: -695, y: 10226, heading: 128, street: "Bond Street"},
  "rio-hill": {x: 4594, y: 18451, heading: 215, street: "service"},
  "airport": {x: 11725, y: 37400, heading: 305, street: "Bowen Loop"},
  "pantops": {x: 12486, y: -2407, heading: 100, street: "service"},
  "darden-towe": {x: 11325, y: 1830, heading: 242, street: "residential"},
  "fifth-street-station": {x: -2902, y: -9606, heading: 350, street: "Merchant Walk Avenue"},
  "mill-creek": {x: -2480, y: -13290, heading: 200, street: "service"},
  "boars-head": {x: -15066, y: 4473, heading: 40, street: "service"},
  "albemarle-high": {x: -2950, y: 14000, heading: 300, street: "service"},
  "belvedere": {x: 8983, y: 13293, heading: 45, street: "Belvedere Boulevard"},
  "monticello": {x: 10505, y: -9634, heading: 65, street: "West Lawn"},
  "michie-tavern": {x: 7480, y: -10040, heading: 235, street: "Thomas Jefferson Parkway"},
  "forest-lakes": {x: 15780, y: 30581, heading: 170, street: "Amberfield Drive"},
  "key-west": {x: 14424, y: 8414, heading: 20, street: "Blueberry Road"},
  "farmington": {x: -14691, y: 9065, heading: 290, street: "Farmington Drive"},
  "carter-mountain": {x: 5100, y: -16450, heading: 256, street: "service"},
};

export function viewFor(key) {
  return (key && VIEWS[key]) || null;
}
