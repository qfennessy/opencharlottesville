# Sources

| What | From | Terms |
|---|---|---|
| Structures, parcels, addresses, assessor facts, roads, sidewalks, walkways, driveways, parking, parks, water, cemeteries, bridges, city line, bus stops, rail | [City of Charlottesville Open Data](https://opendata.charlottesville.org) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), credit required. Converted, simplified and clipped for this walk. Owner fields were not downloaded. |
| Historic and design districts, protected properties, entrance corridors, neighborhoods, school zones, precincts, zoning, 2021 flood areas, 2025 tree cover by parcel, rooftop solar, LEED and Energy Star buildings, building permits | City of Charlottesville Open Data | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Permit descriptions, contacts and owners were not downloaded. |
| Which tree crowns still stood in 2025 | City of Charlottesville, Land Cover Classification 2025 GeoTIFF | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Trees mapped one by one | OpenStreetMap | ODbL. The City's Tree Inventory Point layer is in its catalogue, but its service answered "Layer not found" on 2026-12-28. |
| Sidewalk survey: curb ramps, and sidewalk points marked Small, Medium, Large or Replace, June to August 2023 | City of Charlottesville, [ADA Curb Ramps](https://gisweb.charlottesville.org/arcgis/rest/services/Public/OpenData_1_UpdateAll/MapServer/161) and [ADA Sidewalk Conditions](https://gisweb.charlottesville.org/arcgis/rest/services/Public/OpenData_1_UpdateAll/MapServer/164) | No licence stated. The owner chose to use it on 2026-12-28. Surveyor names were not downloaded. |
| Storm drains (inlets in use) | City of Charlottesville Open Data, [Storm Structure Point](https://opendata.charlottesville.org/datasets/567f74c9385f430db02196dd73d3c15e_86) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Staff names, notes and contractor comments were not downloaded. |
| Map of October 1907 (19 of 27 sheets) | Library of Congress, Geography and Map Division, Sanborn Maps Collection: [Sanborn Fire Insurance Map from Charlottesville](https://www.loc.gov/item/sanborn08995_005/) | Public domain. The Library says it is free to use and reuse. Checked 2026-12-29. |
| Shape of the Rotunda | University of Virginia Library, [The University of Virginia Rotunda 3D Data](https://doi.org/10.18130/V3/C1HNCH), scanned 2019 to 2021 | CC0 1.0 |
| Rotunda dome, porch roofs and position | USGS 3DEP, 2015 lidar | Public domain |
| Bus routes | City of Charlottesville Open Data, CAT Routes | Licence field is empty in the City's catalogue. Confirm with the City. |
| Building outlines, parcel outlines and address points along Route 29, in Albemarle County | Virginia Geographic Information Network (VGIN), statewide [building footprints](https://www.arcgis.com/home/item.html?id=994d0afa44c046498f9774613671ce9a), [parcels](https://www.arcgis.com/home/item.html?id=29627d7c051a47dc8ce71b4484531ab3) and [address points](https://www.arcgis.com/home/item.html?id=8105f26377d2495f8eb8aeed0794fe7c), downloaded 2026-12-29 | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). Editors' names, comments and owner tables were not downloaded. |
| Streets, paths, signs, buildings outside the city line | OpenStreetMap, extract 2026-12-28. Along Route 29, 2026-12-29, with parking lots, the airport's runway, taxiways and aprons, and what a building is for | ODbL, credit required |
| Extra building heights | Overture Maps | ODbL for OpenStreetMap-derived rows |
| Terrain, and building heights where the City has none | USGS 3DEP, 2024 lidar | Public domain |
| Roof levels of large buildings, and heights where the City's is missing or far off | USGS 3DEP, 2015 lidar (VA_ChesapeakeBaySouth_2015, from the open copy on Amazon S3), and 2024 lidar where downloaded | Public domain |
| Tree crowns | Meta and World Resources Institute, Canopy Height Maps v2, 2026, imagery (c) 2016 Vantor | CC BY 4.0 |
| Other cities to visit (`charlottesville/cities.json`) | [Open City Travel](https://github.com/mjspeck/open-city-travel), a list that each city's owner joins for themselves | CC0 1.0 |
| Viewer code | [OpenMedford](https://github.com/natea/OpenMedford) and [Open Cambridge](https://github.com/burhanazeem/open-cambridge) | MIT |
| Car models | Mike C. Fletcher, [blender-vehicles](https://github.com/mcfletch/blender-vehicles) | CC0 |
| Sound clips | AI-generated, Stable Audio 3 Small SFX | Non-commercial condition, see the clip notes |

The map of 1907 was cut at the sheet edges, turned, sized and joined by `build/old_map.py`. Nothing on it was changed. Of the buildings on it that still stand and that the assessor dates before 1908, 27 could be measured against today's outlines: half are within 6 ft and nine in ten within 13 ft. Its labels include racist words of its time, and the walk says so before it shows the map.

VGIN states CC0 on the pages of its three datasets, checked 2026-12-29. Its download files use a compressed format that free tools cannot open, so `build/fetch_county.py` asks VGIN's own live service for the same layers. It stops if a page no longer says CC0.

Along Route 29, heights come from the 2015 lidar and Overture Maps, and tree crowns from the 2016 imagery without the check against the City's 2025 land cover, which ends near the city line.

The Rotunda's drum, dome, porches, columns and outside steps are drawn from the scan and lidar measurements that `build/rotunda_scan.py` reads. Its windows and doors were read from pictures of the scan. Colours, glass, column capitals, the number of steps and the middle of each side of the drum are illustration. The scan itself is not in this repository.

The Rotunda scan is by Will Rourk, Natalie Chavez, Jie Zhang, Matthew Schneider, Chris MacDonnell, Wade Goodrich, Michelle Colbert, Hannah Wolfe and Shaheen Alikhan (2025), "The University of Virginia Rotunda 3D Data", University of Virginia Dataverse, V1, https://doi.org/10.18130/V3/C1HNCH.

The City licences were checked on 2026-12-28 against the City's [catalogue](https://opendata.charlottesville.org/api/feed/dcat-us/1.1.json), by matching the map service layer numbers this project downloaded.
