# Open Charlottesville

A walkable 3D Charlottesville, Virginia, from open data. The goal is maximal coverage of the City's open data inside the walk. Live at https://opencharlottesville.org, open to anyone.

## Commands

```sh
npm ci --prefix viewer                        # once
node charlottesville/walk/bundle.mjs          # build dist/ (about 1 second)
python3 -m http.server --directory dist 8000  # run it at http://localhost:8000
npm ci --prefix tools                         # once, for the check
node tools/pictures.mjs                       # retake the landing page's pictures; add names to retake only some
node tools/check.mjs downtown-mall the-lawn   # browser check of the landing page and these places; --size 390x844 for a phone, --mode geometry for records only
node tools/cities.mjs --update                # copy the shared list of cities and ask if each still answers
node tools/floors.mjs                         # every shopfront and window in the city against the ground (1 second)
node tools/data.mjs                           # published files: no private details, a licence and a credit for each (1 second)
python3 -m unittest discover -s build         # the choices the build makes, in build/rules.py
```

Run the check at desktop and phone size after a viewer change. Add the places a change touches. Place keys are in `data/walk/manifest.json`. `tools/floors.mjs` also fails when the two halves of a street do not meet at the city line. Run it after `county.py` and after a change to `fronts.mjs`, `shell.mjs`, `relief.mjs` or the terrain. GitHub runs the build, `floors.mjs` and the browser check on nine places for every pull request and after every merge (`.github/workflows/check.yml`). Its machine draws in software, so it is slower than a Mac. `tools/data.mjs` and the unit tests run there too, with `node --test tools/*.test.mjs`. A new published file needs a row in `DATA` in `files.mjs`, and a new source a line in `tools/data.mjs`.

Rebuilding `data/` is in the README. `build_data.py` takes about 75 seconds, `roof_levels.py` about 15 after a one minute download, and `parcel_facts.py` about 10.

## Deploy

Vercel builds from `vercel.json`. **Merging to `main` updates the public site.** GitHub refuses a direct push to `main`, and a merge needs all eight jobs of `check.yml` to pass and every review comment closed. When a job there is renamed, added or removed, change the rule too (Settings, Rules, "Protect main"), or no pull request can merge. A pull request gets a preview that needs a Vercel login. Project `opencharlottesville`, team `sag-hes`. The domain is registered at Cloudflare, and its records must stay **DNS only** (grey cloud): with the proxy on, the site failed with error 525.

## Where things are

- `charlottesville/landing/`: the landing page at `/`. `build.mjs` fills its counts and places from `data/`, and holds the site address for sharing tags. The walk is at `/walk/`. Old walk links to `/` are sent on by the script at the top of `index.html`, so don't give a landing section the same id as a place key. `files.mjs` makes the place pages (`/places/<key>/`), `sitemap.xml`, `robots.txt`, `llms.txt`, `data/index.json`, structured data and the 404 page from `data/`. Change `EDITED` there when the words change, and add each new published data file to its `DATA` list. Say "none stated" when a file has no licence.
- `charlottesville/walk/src/`: the viewer. `app.mjs` starts it, `data.mjs` loads data, `ui.mjs` holds the cards, legend and credits, `style.mjs` lists what each mode draws, `green.mjs` draws trees, `landmarks.mjs` draws the Rotunda, `facades.mjs` draws famous fronts by hand, `survey.mjs` draws the sidewalk survey, `decks.mjs` draws the bridges, `drains.mjs` draws the storm drains, `time.mjs` is the years panel (which buildings stood when, and colour by age), `travel.mjs` is the departures board at the Amtrak station and the list of other cities (`charlottesville/cities.json`), `oldmap.mjs` draws the map of 1907 for both maps, `mall.mjs` places the Downtown Mall's lamps, planters, benches and cafe tables (`life-props.mjs` draws them), `shopstreets.mjs` does the same for the Corner and West Main Street, `citymap.mjs` is the full city map (its building outlines are written by `bundle.mjs`), `maplayers.mjs` draws one layer of City records over it, and `pyramid.mjs` draws its large pictures (1907 and 2018).
- `viewer/`, `tour/`, `trees/`, `journey/`, `walk/`, `audio/`: modules copied from Open Cambridge and OpenMedford (MIT). Change them only when the Charlottesville code can't do it.
- `build/build_data.py`: raw downloads to `data/`. `build/roof_levels.py`: roof levels and corrected heights from USGS lidar. `build/parcel_facts.py`: the planning, environment and permit facts on building cards. `build/roof_look.py`: the colour and shape of each roof (`data/walk/roofs.json`), from the 2018 air photo, the lidar and OpenStreetMap. Run it after `county.py`, and after `air_photo.py` has filled `raw/photo2018`. `build/house_facts.py`: their rooms, City value by year and past sales, in 64 small files. `build/sidewalk_survey.py`: the sidewalk survey. `build/storm_drains.py`: the storm drains. `build/old_map.py`: the map of 1907. `build/map_layers.py`: the layers of the city map. `build/air_photo.py`: its air photo of 2018. `build/fine_ground.py`: the ground every 25 ft inside the city, from the same USGS survey as the 50 ft grid. Run it after `county.py`. `build/bridge_decks.py`: the height of each bridge deck. Run it after `fine_ground.py`. `build/rotunda_scan.py`: prints the Rotunda sizes held in `landmarks.mjs`. `build/views.py`: opening views. `build/closures.py`: the street closures, with nothing but Python itself.
- `build/fetch_county.py` and `build/county.py`: the walk beyond the city line, along Route 29 and Airport Road to the airport. `county.py` runs last, in 30 seconds, and can be run again: `city_rows` in the manifest keeps where the city's rows end, and added map features carry `"c":1`. A building row after `city_rows.buildings` is a county one (`beyond` in `ui.mjs`), and a county parcel has the type `TAX`.
- Some internal names come from Boston. `mbta:*` layers are CAT buses and the City's rail lines, the `MassGIS` source key is City structures, and `city:trees` holds OpenStreetMap trees.

## Rules

- Keep records and illustration apart. Geometry mode draws records only, and anything invented carries an `illustration` label in `style.mjs`. Never invent a height or a fact.
- Every new source goes in `SOURCES.md` and in the credits (`ui.mjs`, `charlottesville/walk/index.html`, and the table in `charlottesville/landing/index.html`) with its licence.
- The site is public. Don't add a layer without a stated licence until the owner decides.
- Don't publish arrests, crime, owner names, contact details, permit descriptions or staff names, such as `Creator` and `Editor`. `fetch_city.py` never requests owner fields, so keep it that way.
- Don't copy code from The Grounds (AGPL-3.0).
- Other cities' walks: follow `docs/shared-city-list.md`. Change only our own file in the shared list, and get the owner's yes before linking to a city.
- The page loads nothing from other sites. Keep it that way.
- Coordinates are EPSG:2284 US survey feet minus (11486000, 3901000), stored as integers in tenths of a foot. The layers of the city map (`data/maplayers/`) use whole feet.

## Done

- City structures, parcels, addresses, assessor facts, roads, sidewalks, walkways, driveways, parking, parks, water, cemeteries, bridges, rail, and CAT routes and stops.
- Building cards: historic and design districts, protected properties, neighborhood, zoning, entrance corridor, school zone, precinct, 2021 flood areas, 2025 tree cover, rooftop solar, LEED and Energy Star, latest building permits.
- Rooms, lot size, the City's value for each year and past sales on building cards (issue #29). They are the parcel's, not the building's. A parcel with several records, such as condominiums, shows only how many, so no unit's figures pass for the building's. No owner's name or deed book is downloaded. Call the value the City's value for tax, never a price or an estimate.
- The Rotunda, measured from UVA Library's CC0 laser scan and 2015 USGS lidar. It is drawn in both modes, because its shape is a record.
- Sidewalk survey of 2023, off by default (Display menu, or `?survey=1`): curb ramps (161) and marked sidewalk points (164). No licence is stated; the owner chose to use them on 2026-12-28. Never say that a route is accessible.
- 6,890 storm drains (inlets in use), on in both modes. A tap opens the record. The City gives a kind for only 638, so `shapeOf` in `drains.mjs` picks a grate or a curb opening from the recorded size, and a drain within 4 to 6 ft of a drawn curb is moved onto it. The layer has almost none on the University Grounds. Manholes, junction boxes, outfalls and pipes are not drawn.
- Weekly refresh (issue #41): `refresh.yml` reads the parcel facts and the list of cities again and opens a pull request, never merging. `tools/refresh.mjs` stops it when too much has gone.
- The full city map (tap to travel), and the years panel. The year is the assessor's, for a parcel's main building only. The panel must keep saying that torn-down buildings are missing. Every material that draws a building goes through `eraMaterial`.
- Measured roof levels: a tower and its low base are drawn at their own heights (`roofParts` in `meshes.mjs`). The card says so and keeps the City's figure.
- Travel to other cities' walks: the Amtrak Station place with an illustrated departures board, `#at=latitude,longitude,heading&from=city` links (`docs/city-links.md`), and a way back. The list is a copy of the shared one, [open-city-travel](https://github.com/mjspeck/open-city-travel), where each owner joins for themselves: run `node tools/cities.mjs --update` before a release, and never add a city by hand. When our own links change, change our entry there too.
- The map of 1907 (Sanborn, Library of Congress, public domain), over part of the city map with a line to drag, and on the round map while it is on. The owner decided on 2026-12-29 to show its racist labels unchanged, with a note before the first look. Keep that note, and don't use the labels anywhere else. Sheets 20 and 22 to 27 are not placed.
- 2,260 trees mapped in OpenStreetMap, and satellite tree crowns checked against the City's 2025 land cover.

- Route 29 and the airport: 5,295 buildings, 4,050 parcels and 4,228 addresses in Albemarle County, from the State's layers (VGIN, CC0), with places at Stonefield, Rio Hill and the airport terminal. The runway, taxiways and aprons are OpenStreetMap records (`osm:aeroway`), so both modes draw them. No taxiway has a mapped width, and runway markings are not drawn, because no record gives them. A second departures board there lists the cities reached by plane. The State gives no use, year or height, so cards there show none.

- Colours of the illustrated view: `TUNE` and `FILM` in `light.mjs` (sun, sky, tree crowns, overall strength), the road, brick and lawn shaders in `surfaces.mjs`, and the paint lists in `fronts.mjs` and `cars.mjs`. `FAR` in `ground.mjs` paints the ground beyond the street block, so change it with the road or lawn. After a colour change, retake the landing page's pictures.

- Street detail on the Downtown Mall: lamp posts, planters, benches, bins, bike racks, cafe tables and folding boards. No record maps them, so all of it is illustration. Cafe tables stand only near a place to eat that OpenStreetMap names. The middle 23 ft stays open for the walk and the people. Everywhere, shop signs are larger, a named shop also has a hanging sign, shop windows are lit by day, and shopping streets have mailboxes.

- Street detail on the Corner and West Main (`shopstreets.mjs`): planters, benches, bins, bike racks, meters, tables and folding boards on both sides, and lantern posts on the Corner. All illustration. The City's sidewalk outline gives the room: pieces stand by the curb, tables and boards by the shop fronts, and the path between stays open (`pathAt`, which people also walk). Umbrellas need about 15 ft of sidewalk, small tables about 9. Tables stand only at a place to eat, and boards only at a shop or place to eat, that OpenStreetMap names. `tools/floors.mjs` checks that nothing stands in the path. The Boston transit badge was taken off the buses.

- Layers on the city map, one at a time: the air photo of 2018, tree cover, flood areas, wetlands and street heat; rain gardens, community gardens, fire stations and voting places; zoning and land owned by the City or UVA; storm pipes and hydrants; bus times, bus boardings, bike lanes, trails, bike racks, crosswalk slopes, sidewalk obstructions and the parking meters of 2017. The owner decided on 2026-12-30 to use those with no stated licence, and each says so. `build/map_layers.py` writes each one and `data/maplayers/index.json`, which holds every name, colour, note, source and licence. The picker, the key, the credits, the home page table and the list of data files are all made from that index, so a new layer needs a function there, its City layer in `fetch_city.py`, and a row in `SOURCES.md`. A tap says what the record is there. The browser check opens every layer.

- Seven fronts drawn by hand: the Paramount and Jefferson theaters, Miller's, the Whiskey Jar, Mudhouse, the Twisted Branch Tea Bazaar and the Anderson Brothers Building (`facades.mjs`). A front may be part of a longer City wall (Anderson), which `drawnWalls` cuts. The Omni's entrance (no record of which wall has the doors), the Bank of America (the photograph shows only its name plates) and University Corner (only a plaque) were left out. The owner wants one drawing style (2026-12-30), so every such front is a recipe made only from the shared parts in `kit()` and the colours in `TONE`, which use the same boxes, brick, glass, rooms and sign letters as every other building. Add a part there before drawing something special in one recipe. Photographs are a guide only: use openly licensed ones, name them in `SOURCES.md`, and never copy one into the site. Read the main heights from the 2024 lidar, or from the 2015 one where the 2024 tile does not reach (the Whiskey Jar, Mudhouse, Anderson). A front lists the OpenStreetMap places it names (`signs`), so no other sign board repeats them. Name no event on a marquee. `tools/floors.mjs` checks that each front still finds its walls.

- The kind of business steers the drawing (issue #50): `TRADES` in `fronts.mjs` maps the City's recorded use to a window display, or to roll-up doors on repair garages and fire stations, and `parkingDecks` gives parking garages open decks. The City records one use for a whole parcel, so `frontsTable` marks the other buildings on a garage's or fire station's parcel `astray` and draws them without it. That gave 503 to 513 East Main Street their shopfronts. Where OpenStreetMap maps no business, a sign shows the name recorded for the building, unless `buildingName` takes it for a place's or a person's. The City's business license records are not published.

- Street closures and City works, a layer of the city map that stays current. `.github/workflows/closures.yml` runs `build/closures.py` every morning and saves the result on the branch `city-now`, which holds nothing else and is never merged. `vercel.json` serves that file from our own address. If it cannot load, the map uses `data/maplayers/closures.json`. The browser leaves out a closure whose last day has passed. The City's titles name permit holders and staff, so never download `PROJECT_NAME`. Most City projects in the table still say Active years after their last day, so only those with a last day ahead are shown (none on 2026-12-30).

- Bridges (issue #57): `build/bridge_decks.py` measures the deck of each bridge that OpenStreetMap maps from the lidar points on it, and `decks.mjs` draws it. A deck that was not measured is a straight line between its ends, and says so. Geometry mode draws only the measured ones. Which level a thing is on comes from its direction: on the deck when it goes the deck's way, else on the ground (`level`), and what stands still follows the nearest street (`stand`). On foot the walker keeps the level they are on (`footing` in `movement.mjs`). A new thing that moves or stands on a street must ask `decks`, not the terrain. `tools/floors.mjs` checks the ends, slopes and headroom, and the browser check crosses Rugby Road.

- The bar at the top names the street the walker is on, with the place below it, and "Near" more than 60 ft from the middle of the street (`vicinity` in `ui.mjs`, taken from Open Belmont, so make later changes in both). The search box holds only what is typed. The bar hangs from the lowest row of buttons (`--head`). The browser check reads the name at every place.

- Land cover (issue #55): Annual NLCD, 100 ft squares. `build/land_cover.py` writes `data/walk/cover.json` (run after `county.py`) and `cover.mjs` colours open ground beyond the city line with it, in the far tiles, the street block's lawns and the distant ground. Nothing inside the city, only patches of an acre or more, and the walker is shown no square within 120 ft of a building. Geometry mode shows none. The city map has a layer for 1985, 1995, 2005, 2015 and 2025. Don't use it for a yard or a tree. `tools/floors.mjs` checks this.

- Roofs (issue #54): `build/roof_look.py` gives 11,800 buildings a roof colour from the 2018 air photo (not the 2022 one, which states no licence) and 4,200 a gable or hip, and 620 a flat roof, from the lidar. Only close fits are kept. A measured fit goes before an OpenStreetMap tag; a photo colour before a tagged one. `knownRoof` in `fronts.mjs` draws them inside the recorded height, and the card says what is measured, tagged or a guess. `tools/floors.mjs` fails if `roofs.json` does not match the buildings.

- The Rivanna Trail (issue #53): `build/trail.py` orders the OpenStreetMap paths that carry its name into 21 stretches (16.5 mi), from a list chosen by hand in the script, and `trail.mjs` draws them and gives them their own street graph, so Walk stays on the trail. A card on the trail says where the stretch ends and jumps to the next one. **Never draw or walk a line across a gap, and never say a stretch is open or accessible**: the trail crosses private land by permission. Spurs and the River North paths are left out. The Foundation's site refused automated visits: don't fetch it. `tools/floors.mjs` walks every stretch.

## Known gaps
- Most L-shaped and dormered roofs have no close fit and keep the guess. Buildings along Route 29 have no roof colour, because the photo stops at the city line. A colour can be wrong where bare trees hid a roof in 2018, or a building was not yet up and has no year on record.

- Along Route 29, 1,224 buildings have no height (692 are under 800 sq ft; of the rest, three in four are north of Rio Hill), and one rebuilt since the 2015 lidar may have the old one's. There are no sidewalk outlines, bus stops or storm drains. The class of a building (shop, house) is a guess from OpenStreetMap and its size, for drawing only. Parking beside a mapped aisle is illustration.
- Railway bridges over streets, such as the one over 14th Street, are not drawn: the tracks lie on the ground. 16 footpath bridges are left out of `decks.json`, because their ends did not meet the ground, mostly on the University Grounds. `bridge_decks.py` prints them.
- Two sides of a bridge share one height across, and a side street that joins a raised approach comes up in a straight line.
- The City's own ground heights of 2022 cannot be read: its service answers with an error (checked 2026-12-30). The walk uses the USGS survey.
- The files that load whole (terrain, trees, addresses, streets) are about 3.4 MB compressed. `county.py` writes the terrain and the trees as differences to keep them small, and measures the ground only every 400 ft where it is over 4,000 ft from the walk. Split them into tiles before the walk grows again.
- The City's Tree Inventory Point layer is in its catalogue, but its service answers "Layer not found" (checked 2026-12-28). Ask the City's GIS staff. The viewer already draws species and trunk size from `data/city/trees.json`.
- About 180 buildings have no height. Most were built since 2015 or stand under trees.
- `build/roof_levels.py` reads the 2015 USGS lidar for the whole city, and any 2024 tile in `raw/laz24/`. It writes `data/walk/levels.json` (large buildings cut into parts by roof level) and changes a height only when it is over 8 ft and 30 percent off. Run it after `build_data.py`. One 2024 tile, over the Downtown Mall, is used (`python3 build/fetch_other.py raw downtown`). The rest of that survey is not read, so a building altered between 2015 and 2024 may be drawn at its old height.
- 138 buildings are cut into parts. A roof level is a flat part of at least 700 sq ft, about 9 ft from the next. Smaller towers, spires and pitched wings are left out, and so are buildings under 2,500 sq ft.
- A building has one floor level, but each wall comes down to its own ground (`wallRows` and `frontSegments` in `fronts.mjs`), so a street wall has no tall blank stone under its windows. A wood house keeps up to 7 ft of plain foundation. `tools/floors.mjs` checks this. 292 stretches of shop wall stay plain, because no storey leaves room for a shopfront.
- A roof is drawn at its recorded height above the middle of the building. On a steep site with a low height, the uphill wall is mostly under the ground: about 60 buildings show less than 4 ft of it, and 6 none.
- Scott Stadium is missing. John Paul Jones Arena may lack a height.
- The query in `fetch_other.py osm` has not been run successfully: the public servers refused the build machine. The saved extract works.
- CAT Routes has a blank licence in the City's catalogue and is already on the site.

## Next, in order

The owner's next step is more famous fronts in `facades.mjs`. They are illustration, so label them. After that:

1. Historic districts as a layer of the city map. The City's urban heat service (OpenData_1 layers 88 to 90) answers "Layer not found", so the readings come from Heat Watch Charlottesville.
2. More of the CC BY 4.0 catalogue: https://opendata.charlottesville.org/api/feed/dcat-us/1.1.json. The 2021 floodway has a blank licence.
3. More CC0 laser scans from UVA Library, measured the same way as the Rotunda (`build/rotunda_scan.py`): the Amphitheater, Hotel A, The Haven and Woolen Mills Chapel. Links are in issue #12. The Memorial to Enslaved Laborers scan is All Rights Reserved, so don't use it.
4. Ask the City what the sidewalk classes Small, Medium, Large and Replace mean, what unit the sizes are in, and whether ramp width was checked at 3 ft or 4 ft (the field name and its label disagree, so the walk leaves it out).

Before any commercial use, read `audio/sfx/SOURCES.md`: the sound clips have a non-commercial condition.
