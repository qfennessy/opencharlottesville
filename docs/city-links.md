# Links between city walks

Created: 2026-12-29. Last edited: 2026-12-29.

Several cities now have a free 3D walk made by volunteers. This page says how one walk can send a visitor to a spot in another. It was agreed as a starting point with a contributor to [Open DC](https://github.com/gregmiller00/open-dc) in [issue 24](https://github.com/qfennessy/opencharlottesville/issues/24). Please suggest changes there.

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

Open Charlottesville keeps its list in [`charlottesville/cities.json`](../charlottesville/cities.json) until there is a shared one. The list is built into the page, so the page asks no other site for anything.

- A city is added only after its owner says yes.
- `key` is the name used in `from`. `link` is the full address of the arrival spot, in whatever format that city reads today.
- `node tools/cities.mjs` checks that every address answers. Take out a city that has gone.

| City | Key | Arrive at | Reads `#at=` |
|---|---|---|---|
| Charlottesville, VA | `charlottesville` | Amtrak station, `38.03170,-78.49173,208` | Yes |
| Washington, DC | `open-dc` | Union Station, `38.89600,-77.00700,25` | Not yet. It reads `#@latitude,longitude,heading`. |
