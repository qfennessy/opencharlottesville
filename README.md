# Open Charlottesville

A walkable 3D Charlottesville, Virginia, built from open data. See it at [opencharlottesville.org](https://opencharlottesville.org). Walk or bike from the Downtown Mall to the Rotunda, go up Route 29 to Forest Lakes and the airport, cross the river to Pantops and Key West, go south to 5th Street Station and Mill Creek, west to Boar's Head and Farmington, north-east to Belvedere, up the mountain to Monticello, cross town on a map, search for an address, take the train to another city's walk, and tap a building to see its City record. Pick a year to see which of today's buildings were already there.

This is an independent project. It is not a City of Charlottesville or University of Virginia site, and neither endorses it.

To report a mistake, share a source or change the code, read [how to help](CONTRIBUTING.md).

## Built on

| Project | What came from it |
|---|---|
| [Open Cambridge](https://github.com/burhanazeem/open-cambridge) by [burhanazeem](https://github.com/burhanazeem) | The original walkable city, and most of the drawing modules in `viewer/` |
| [OpenMedford](https://github.com/natea/OpenMedford) by [natea](https://github.com/natea) | A fork of Open Cambridge for Medford, MA. The walk viewer and the method here are adapted from it, starting at commit [`ea11a70`](https://github.com/natea/OpenMedford/commit/ea11a70fa5941bbb8d761645ad777114b2d0620e). See [how it was made](https://openmedford.org/medford/how-it-was-made/). |
| [Boston-Drive](https://github.com/acoh64/Boston-Drive) | Code reused through Open Cambridge, with its [licence](viewer/BOSTON-DRIVE-LICENSE) |
| [Open Brookline](https://github.com/citizenlee/openbrookline) | How the jet pack flies, with its [licence](viewer/OPEN-BROOKLINE-LICENSE) |
| [blender-vehicles](https://github.com/mcfletch/blender-vehicles) | Car models (CC0) |
| [three.js](https://github.com/mrdoob/three.js), [Earcut](https://github.com/mapbox/earcut), [MiniSearch](https://github.com/lucaong/minisearch) | 3D drawing, polygon triangulation and search |

## Run it

You need Node.js.

```sh
npm ci --prefix viewer
node charlottesville/walk/bundle.mjs
python3 -m http.server --directory dist 8000
```

Then open http://localhost:8000 for the landing page, or http://localhost:8000/walk/ for the walk. `dist/` is a static site that any web server can host.

## Test it

```sh
npm ci --prefix tools
node tools/check.mjs downtown-mall the-lawn
```

This opens the built site in Google Chrome, checks the landing page and the places you name, and saves pictures in `shots/`. After a change to how the walk looks, `node tools/pictures.mjs` retakes the landing page's pictures. `node tools/speed.mjs` times how long a first visit waits for the street on a phone (`--on computer` for a computer). Times depend on how busy the machine is, so run it before and after a change, one right after the other. With `--check` it fails when a first visit needs over a fifth more megabytes than the figures in the script, and with `--times` too, more seconds. GitHub checks the megabytes.

GitHub runs these checks by itself on every pull request and after every merge. Open the Checks tab of a pull request to see them. A failed check keeps its pictures for a week.

Three more checks take seconds and need no packages, downloads or network:

```sh
node tools/data.mjs                        # no private details, licences and sources stated, in everything we publish
node --test tools/*.test.mjs               # breaks copies of those files and expects the check to notice
python3 -m unittest discover -s build      # the choices the build makes
```

## Deploy

`vercel.json` holds the settings for [Vercel](https://vercel.com/new): import this repository and keep the defaults. Each push to `main` then updates the site. The production address is open to anyone unless Deployment Protection is set to All Deployments.

## The screen

Five controls are always there: **Where to?**, **Menu**, the round map, **Walk** and **Bike**. Everything else is one tap inside one of them, or shows only when it is of use, such as the streets at a corner. `screen/` holds this first screen: `screen.html`, `screen.css`, `screen.mjs`, and `access.mjs` for screen readers. The files there are made to be the same in Open Charlottesville and Open Belmont, so make a change in both. Each town has its own lines of the Menu and its own words, here in `charlottesville/walk/src/menu.mjs`.

The walk works without a mouse, and with a screen reader. **Menu → Settings → Keys** lists the keys, and a switch there turns the letter keys off. What changes is said in one hidden line (`screen/access.mjs`): where you are, Walk and Stop, the streets at a corner, a card, the view from above and the year. `node tools/check.mjs keyboard` goes through it with keys only.

A new feature gets a line in the Menu, a switch in Settings or a place on a card, not a button of its own. `node tools/check.mjs screens` goes through the screen at six sizes, by touch on a phone.

## Fly a drone

**Menu → Fly a drone** sends up a small camera drone from where you stand. It is flown as the jet pack is: hold Space or **Up** to climb and Q or **Down** to sink. W, S, A and D fly, and the left and right arrows turn. Hold W for two seconds and it goes fast, or press Shift. On a phone one round pad flies and turns, and a game controller works too. Let go and it holds its place. **Stop flying** brings you back to the street below at any time. **Land** brings the drone down, **Home** takes you back to where it took off, and **Picture** saves what you see.

It flies up to 400 ft over the ground. It stays as high as a person's eyes over the ground and over roofs, and a step away from walls. While it flies, every window has its blind down. It passes through leaves, wires and lamp posts. The flying and the drone's shape are from Open Cambridge. Its code loads only when you choose it.

## Put on a jet pack

**Menu → Put on a jet pack**, or **J**, takes you over the roofs yourself. Hold Space or **Up** to climb and Q or **Down** to sink. W, S, A and D fly, and the left and right arrows turn. Hold W for two seconds and you go fast, up to 60 mph, or press Shift. Let go and you hover. On a phone one round pad flies and turns. Buildings are solid below their roofs, and you slide along a wall.

Land on any roof and walk about, with your feet on its slope. Step off the edge and you fall, until Space or Up catches you. **Look ahead** shows what the flyer sees. **J** or **Stop flying** brings you back to the street below. The pack goes up to 600 ft over the ground. As with the drone, every window has its blind down, and the code loads only when you choose it. The flying is from Open Brookline. The person and the pack are our own drawing.

The round map stays with you in the air, and shows more of the city the higher you are. A tap opens the whole map.

In the air a small compass turns with the view and says which way you look, such as "Facing NE". A tap on it turns you to north. N, E, S and W stand on the horizon.

## Drive a car

**Menu → Drive a car** puts you at the wheel on the street beside you. W goes, S brakes and then backs up, A and D steer, and Space is the handbrake. On a phone a round pad steers and two pedals say Go and Brake. A game controller works too. **Change car** takes you from the hatchback to the pickup and the van, and each drives in its own way. **From the seat** (V) shows what the driver sees. **Back on street** (R) puts the car back in its lane. **Sound** turns on the sound of the whole walk, and H is the horn. **Stop driving** puts you on the sidewalk, or at the edge of the street where there is none near. The car stays where you left it, and near it the Menu gets you back in.

The car starts on a street. From there it goes over curbs, sidewalks, grass and plazas too, and grass makes it slower. Walls, trees, poles, hydrants, benches, other cars, water, steep banks and the sides of bridges stop it. It can always get away from them again. Cars stay off the Downtown Mall. No record here has fences or the walls of gardens, so nothing stops a car there. Nobody is ever hit: the car brakes by itself for people, and for the car ahead. A note tells you when you drive against a one-way street. No record here gives speed limits, so the page shows none. The van does not fit under every railway bridge.

How the cars drive is a game, not a record. It is worked out from a simple model of four wheels on two axles, written for this walk in `car-physics.mjs`. `node --test tools/drive.test.mjs` holds the numbers of the three cars. The sound of the engine, the tires and the horn is made in the browser (`car-sound.mjs`), not recorded, and stays off until you turn on the sound. The code of the car loads only when you choose it. `node tools/check.mjs bumps` drives into things more than a thousand times and out again.

## What is real and what is drawn

Records and illustration stay apart. At first, facades, windows, doors, tree shapes, cars and people are drawn in. **Menu → What is real? → Show only what is on record** takes them away. In the code and in links that view is called Geometry (`?mode=geometry`), and the usual one Illustrated.

**Menu → Time and weather** has Real sun, and a date and a time. Either puts the sun where it really stands over Charlottesville, on Charlottesville's clock, with a night after it sets. The places of the sun and the moon, the moon's phase, sunrise and sunset are computed, in our own code, to within half a degree of the [US Naval Observatory](https://aa.usno.navy.mil/data). The weather, the stars, the colours and which windows, lamps, signs and headlights are lit are drawn. A link keeps the choice: `walk/?date=2026-06-21&time=20:15`, or `walk/?light=time` for now.

Known gaps in this first version:

- About 180 buildings, many around the University, have no recorded height. They are drawn from their storey count or as a low block.
- The City's outlines leave out some buildings that stand, such as part of Walker Upper Elementary School, parking decks and storage buildings. 320 of them, each over 600 sq ft, come from OpenStreetMap and Overture Maps instead. Smaller ones are still missing, and so are parking decks that are level with the street on one side.
- In Albemarle County the records are the State's, which give no use, year or height. About 2,200 of the 20,440 buildings there have no height: half are sheds, and most of the larger ones were not there on the day of the laser survey, in spring 2025.
- Old Cabell Hall, Rouss Hall and Cocke Hall, at the south end of the Lawn, have mapped outlines and measured roofs. Their columns, windows and doors are drawn. So it is with Memorial Gymnasium and John Paul Jones Arena.
- The Albemarle County Courthouse comes from measured drawings of 1976. The windows and doors of the court offices beside it are drawn.
- Inge's Store on West Main Street, the filling station at Fry's Spring, the Carter-Gilmer House, the Farm and the old county jail come from measured drawings of 1979 to 1996, and are drawn as they stood then. The garage doors of the station are drawn.
- On the West Range, Hotels A, C and E and their arcades come from measured drawings. No drawing of the East Range was found, so its arches and the front of Hotel D are drawn. Hotels B and F are still plain buildings.
- The tent of the Ting Pavilion has the shape that the laser survey of 2024 measured. Its poles, its stage and the thin bars of its arch are drawn, not measured.
- Scott Stadium is drawn from the laser survey of 2015, so nothing built there since is in it. The rows, the piers and the walls under its upper deck are drawn, not measured.
- At night the Lawn and the parks are dim: lamps are drawn along streets only, and light from a window or a shop does not fall on the ground. Moonlight casts no shadows. A sunrise or sunset is for a flat horizon, without the Blue Ridge.
- Tree crowns are found by a script in the USGS laser surveys, flown in November 2015 and spring 2025, or in satellite images where no survey was read. Two trees close together can show as one, and both surveys were flown when most leaves were down.
- The Rotunda is drawn from measurements: the University of Virginia Library's laser scan and USGS lidar. Its colours, glass and column capitals are illustration.
- The fronts of the Paramount and Jefferson theaters, Miller's, the Whiskey Jar, Mudhouse, the Twisted Branch Tea Bazaar and the Anderson Brothers Building are drawn by hand after photographs. Only their main heights are measured.

## Layout

| Folder | Holds |
|---|---|
| `charlottesville/landing/` | The landing page, its pictures and the script that fills in its counts and places |
| `charlottesville/walk/` | The Charlottesville viewer and the build script for the whole site |
| `viewer/`, `walk/`, `tour/`, `trees/`, `journey/`, `audio/` | Modules and assets from Open Cambridge and OpenMedford |
| `data/` | Converted Charlottesville data |
| `build/` | Python scripts that convert the raw downloads into `data/` |
| `docs/` | How we work with other cities' walks: [the shared list of cities](docs/shared-city-list.md) |

## Weekly refresh

Every Tuesday, and on demand from the Actions tab, `.github/workflows/refresh.yml` reads two things again:

- the facts on building cards (zoning, districts, flood areas, tree cover, rooftop solar and building permits), in `data/walk/parcel-facts.json`
- the shared list of cities to travel to, in `charlottesville/cities.json`

Nothing else is refreshed: not the outlines, addresses, values, sales or terrain. When something changed, it opens one pull request with the counts, or adds to the one still open. If the records go back to what the site already has, it closes the open one. It never merges. It stops if the City's server refuses it, if more than 1% of parcels would be removed, if any one fact would go from more than 2% of the parcels that had it (and more than 5), if building permits would fall by more than 2%, or if more than 2 cities would be removed.

The repository must allow it to open pull requests: Settings, Actions, General, Workflow permissions, "Allow GitHub Actions to create and approve pull requests". GitHub holds the checks on such a pull request until a person presses "Approve workflows to run".

## Rebuild the data

`data/` is already converted, so you need this only to refresh the sources.

1. `pip install -r build/requirements.txt` (Python 3.11 or newer)
2. `python3 build/fetch_city.py raw` downloads the City layers.
3. `python3 build/fetch_other.py raw` unpacks the saved OpenStreetMap extract and lidar, and downloads terrain, tree canopy, land cover, the national land cover map and Overture heights.
4. `python3 build/build_data.py raw data`
5. `python3 build/roof_levels.py raw data` measures roofs in the USGS laser surveys. It downloads about 500 MB the first time. Run `python3 build/fetch_other.py raw downtown` before it for the newer survey of downtown, about 15 minutes.
6. `python3 build/parcel_facts.py raw data`, then `python3 build/house_facts.py raw data` (rooms, City value by year and past sales), then `python3 build/schools.py raw data`
7. `python3 build/sidewalk_survey.py raw data`
8. `python3 build/storm_drains.py raw data`. `python3 build/timetable.py raw data` writes the times of a bus stop's card from `raw/gtfs.zip`, CAT's [timetable file](https://apps.charlottesville.gov/publicfiles/GTFS.zip) (1 second). With a newer file, read CAT's schedules page again and update `CHANGES` and `CLOSED` in it.
9. `python3 build/old_map.py raw data` (the map of 1907, about 45 seconds after the download). `python3 build/then.py data` writes downtown in 1907 and 1920, one block of Vinegar Hill in 1920, and the Corner and the University in 1907, from `build/map_1907.json`, `map_1920.json`, `map_1920_hill.json` and `map_1907_corner.json` (3 seconds). Run it again whenever the building rows change
10. `python3 build/air_photo.py raw data` (the air photo of 2018, about 90 seconds), then `python3 build/map_layers.py raw data` (the layers of the city map, about 8 seconds)
11. `python3 build/fetch_county.py raw`, then `python3 build/county.py raw data` for Route 29, the airport, Pantops, the south, west and north-east sides, Monticello, Forest Lakes, Key West and Farmington (about 40 seconds after the download). Run it after the steps above: it adds to what they made, and can be run again. Then, in this order: `python3 build/road_edges.py raw data` for the edges of the City's streets (45 seconds), `python3 build/fine_ground.py raw data` for the ground every 25 ft inside the city and along every street, level as it was surveyed (15 seconds), `python3 build/bridge_decks.py raw data` for the bridges (about 10 seconds), `python3 build/rail_bridges.py raw data` for the railway (about 10 seconds), `python3 build/level_walks.py raw data` for sidewalks and streets that lie level beside a bank (20 seconds), and `python3 build/roof_ground.py raw data`, which keeps each measured roof where the laser saw it (5 seconds). On a fresh copy start with `county.py`: `fine_ground.py` needs the ground that it leaves in `raw/`, and says so. The bridges and the railway read the laser surveys of step 5. `python3 build/fetch_survey.py raw data` downloads the 2024 survey of the county, 123 squares of about 140 MB each, the most needed first. It takes about 13 hours, and can be stopped and started again. `python3 build/county_survey.py raw data` then keeps the points on buildings, bridges and tracks, and the ground, and the scripts of this step use whatever squares are there.
12. `python3 build/fetch_naip.py raw data` downloads the USDA's air photo of 2025 under the walk (about 8 minutes, 1.8 GB), and `python3 build/naip_map.py raw data` makes it a layer of the city map. Then run `map_layers.py` again, `python3 build/county_levels.py raw data` for the roof levels of large county buildings (10 seconds), and `python3 build/roof_look.py raw data` for the colour and shape of each roof (about 3 minutes), and `python3 build/wing_roofs.py raw data` for the houses with wings (25 seconds, needs Node). It also reads the laser surveys of steps 5 and 11 and the photo of step 10. `python3 build/steeples.py raw data` measures the church steeples from the same surveys (45 seconds). `python3 build/skywalks.py raw data` opens the ground under the bridges between buildings (5 seconds), and `python3 build/offices.py data` decides which offices have shopfronts (3 seconds). `python3 build/row_houses.py raw data` cuts rows of houses into homes by their lots (3 seconds).
13. `python3 build/land_cover.py raw data` for the forest, field, pavement and water beyond the city (1 second). Run it after step 11: it reads the county's building outlines.
14. `python3 build/lidar_trees.py raw data` finds the tree crowns in the laser surveys. Run it after `county.py`, which puts the satellite crowns back, and after `bridge_decks.py`. The first time it downloads about 1 GB of the 2015 survey, and it takes about an hour. It keeps what it read in `raw/trees`: delete `raw/trees/cells` after changing how it reads.
15. `python3 build/views.py`

`python3 build/rotunda_scan.py raw` is separate. It prints the Rotunda sizes held in `charlottesville/walk/src/landmarks.mjs`, and downloads about 750 MB the first time.

`python3 build/landmark_scans.py raw` does the same for The Haven, Woolen Mills Chapel and McIntire Amphitheatre in `charlottesville/walk/src/scanned.mjs`. It downloads about 2.3 GB of scan samples the first time.

`python3 build/tent.py raw data` measures the tent of the Ting Pavilion in the 2024 laser survey and writes `charlottesville/walk/src/tent-sizes.mjs`. It needs the tile over the Downtown Mall (`python3 build/fetch_other.py raw downtown`).

`python3 build/stadium.py raw` measures Scott Stadium and writes `charlottesville/walk/src/stadium-sizes.mjs`. It needs the downloads of `fetch_county.py` and `roof_levels.py`.

`raw/` takes about 500 MB and is not committed. Sources and terms are in [SOURCES.md](SOURCES.md).

The grid is EPSG:2284 (US survey feet) minus (11486000, 3901000), stored as integers in tenths of a foot.

## Licences

The code keeps the [MIT licence](LICENSE) of Open Cambridge. Data and assets keep their own terms, listed in [SOURCES.md](SOURCES.md). Two to know about:

- City of Charlottesville open data is [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), so keep the credit. The exceptions are the bus routes, the 2023 sidewalk survey and the city map layers marked "No licence stated", for which the City states no licence.
- The State's outlines, parcels and addresses in Albemarle County (VGIN) are [CC0](https://creativecommons.org/publicdomain/zero/1.0/).
- The AI-generated [sound clips](audio/sfx/SOURCES.md) come with a non-commercial condition.
