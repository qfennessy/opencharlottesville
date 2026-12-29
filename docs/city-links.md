# Links between city walks

Created: 2026-12-29. Last edited: 2026-12-29.

Several cities now have a free 3D walk made by volunteers. This page says how a visitor can traverse from one walk to a spot in another. It was agreed as a starting point with a contributor to [Open DC](https://github.com/gregmiller00/open-dc) in [issue 24](https://github.com/qfennessy/opencharlottesville/issues/24). Please suggest changes there.

## The link

```
https://<walk address>#at=<latitude>,<longitude>,<heading>&from=<city>
```

| Part | Meaning | Example |
|---|---|---|
| latitude, longitude | Ordinary map degrees (WGS84). Five decimals is about 3 ft. | `38.03170,-78.49173` |
| heading | Which way the visitor faces: degrees clockwise from north. Leave it out for north. | `208` |
| from | Optional. The key of the city the visitor came from, for a way back. | `open-dc` |

Example: https://opencharlottesville.org/walk/#at=38.03170,-78.49173,208

## What a site should do

1. Put the visitor on the nearest street or path, facing the heading.
2. If the spot is outside the city, open the normal start and say so.
3. If `from` names a city on the site's own list, offer a link back. Ignore any other name. Never build a link from the text in `from`.
4. Do not record where visitors came from.

## The list of cities

The cities that visitors can traverse to are in a shared list, [Open City Travel](https://github.com/mjspeck/open-city-travel). Each owner adds, changes or removes their own city there. Its [TRAVEL.md](https://github.com/mjspeck/open-city-travel/blob/main/TRAVEL.md) now holds the rules for every site, and this page explains what Open Charlottesville does with them.

- [`charlottesville/cities.json`](../charlottesville/cities.json) is our copy. It is built into the page, so the page asks no other site for anything.
- `node tools/cities.mjs --update` takes the newest list and checks that every address answers.
- A train goes only to a city that our entry lists under `trains`, because a real passenger train can reach it. Any other city is offered by plane.
- The departures board stands at the Amtrak station only when a city that a train can reach has joined.

Our own entry is [`cities/charlottesville.json`](https://github.com/mjspeck/open-city-travel/blob/main/cities/charlottesville.json). Visitors arrive at the Amtrak station, `38.03170,-78.49173,208`.
