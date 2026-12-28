# Open Charlottesville

A walkable 3D Charlottesville, Virginia, built from open data. See it at [opencharlottesville.org](https://opencharlottesville.org). Walk or bike from the Downtown Mall to the Rotunda, search for an address, and tap a building to see its City record.

This is an independent project. It is not a City of Charlottesville or University of Virginia site, and neither endorses it.

## Built on

| Project | What came from it |
|---|---|
| [Open Cambridge](https://github.com/burhanazeem/open-cambridge) by [burhanazeem](https://github.com/burhanazeem) | The original walkable city, and most of the drawing modules in `viewer/` |
| [OpenMedford](https://github.com/natea/OpenMedford) by [natea](https://github.com/natea) | A fork of Open Cambridge for Medford, MA. The walk viewer and the method here are adapted from it, starting at commit [`ea11a70`](https://github.com/natea/OpenMedford/commit/ea11a70fa5941bbb8d761645ad777114b2d0620e). See [how it was made](https://openmedford.org/medford/how-it-was-made/). |
| [Boston-Drive](https://github.com/acoh64/Boston-Drive) | Code reused through Open Cambridge, with its [licence](viewer/BOSTON-DRIVE-LICENSE) |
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

This opens the built site in Google Chrome, checks the landing page and the places you name, and saves pictures in `shots/`. After a change to how the walk looks, `node tools/pictures.mjs` retakes the landing page's pictures.

## Deploy

`vercel.json` holds the settings for [Vercel](https://vercel.com/new): import this repository and keep the defaults. Each push to `main` then updates the site. The production address is open to anyone unless Deployment Protection is set to All Deployments. The settings ask search engines not to list the site. Remove the `X-Robots-Tag` header when you want the site to be found.

## What is real and what is drawn

Records and illustration stay apart. **Geometry** mode draws records only. In **Illustrated** mode, facades, windows, doors, tree shapes, cars and people are drawn in, and the legend says so.

Known gaps in this first version:

- 500 buildings, many around the University, have no recorded height. They are drawn from their storey count or as a low block.
- Scott Stadium is missing from the source data.
- Tree crowns are estimated from satellite images.
- The Rotunda's dome, drum and porticoes are an illustration at the published 77 ft height, not surveyed geometry.

## Layout

| Folder | Holds |
|---|---|
| `charlottesville/landing/` | The landing page, its pictures and the script that fills in its counts and places |
| `charlottesville/walk/` | The Charlottesville viewer and the build script for the whole site |
| `viewer/`, `walk/`, `tour/`, `trees/`, `journey/`, `audio/` | Modules and assets from Open Cambridge and OpenMedford |
| `data/` | Converted Charlottesville data |
| `build/` | Python scripts that convert the raw downloads into `data/` |

## Rebuild the data

`data/` is already converted, so you need this only to refresh the sources.

1. `pip install -r build/requirements.txt` (Python 3.11 or newer)
2. `python3 build/fetch_city.py raw` downloads the City layers.
3. `python3 build/fetch_other.py raw` unpacks the saved OpenStreetMap extract and lidar, and downloads terrain, tree canopy, land cover and Overture heights.
4. `python3 build/build_data.py raw data`
5. `python3 build/parcel_facts.py raw data`
6. `python3 build/views.py`

`raw/` takes about 500 MB and is not committed. Sources and terms are in [SOURCES.md](SOURCES.md).

The grid is EPSG:2284 (US survey feet) minus (11486000, 3901000), stored as integers in tenths of a foot.

## Licences

The code keeps the [MIT licence](LICENSE) of Open Cambridge. Data and assets keep their own terms, listed in [SOURCES.md](SOURCES.md). Two to know about:

- City of Charlottesville open data is [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), so keep the credit. The one exception is the bus routes, whose licence the City's catalogue leaves blank.
- The AI-generated [sound clips](audio/sfx/SOURCES.md) come with a non-commercial condition.
