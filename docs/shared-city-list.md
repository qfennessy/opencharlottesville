# The shared list of cities

Created: 2026-12-29. Last edited: 2026-12-29.

Volunteers in several cities make 3D walks like this one, and want visitors to be able to go from one to another. The cities that agreed to this are listed in one shared repository, [open-city-travel](https://github.com/mjspeck/open-city-travel). This page says how Open Charlottesville uses that list, changes its own entry and helps to look after it.

The shared repository holds the rules, and they win if this page disagrees:

- [CONTRIBUTING.md](https://github.com/mjspeck/open-city-travel/blob/main/CONTRIBUTING.md): who can change what, the file format and the checks.
- [TRAVEL.md](https://github.com/mjspeck/open-city-travel/blob/main/TRAVEL.md): the link format, and the rules for trains and flights.

Discussion is in [issue 24](https://github.com/qfennessy/opencharlottesville/issues/24) (travel between cities' walks).

## Who does what

| Place | What it holds | Who controls it |
|---|---|---|
| [open-city-travel](https://github.com/mjspeck/open-city-travel) | Cities whose owners agreed to travel links, one file each | Each city's owner controls their own file |
| `charlottesville/cities.json`, here | The cities on our own departures board | Us. Added by [pull request 32](https://github.com/qfennessy/opencharlottesville/pull/32) (the station and city links) |
| [Roam Here](https://roamhere.org) | A general directory of real places to explore in a browser | Its own maintainer |

Being in Roam Here does not mean that an owner agreed to travel links. Only the shared list says that.

## The main rules

- **Ask first.** No city goes on a travel board until its owner says yes in public.
- **Own file only.** Owners change or delete their own city's file without approval. Nobody edits another city's file, not even to add a train.
- **Trains** go only where a real passenger train can take you. Changes of train are fine.
- **Flights** can go to any city on the list, and don't need a real route.
- **Copy, don't load.** Each site keeps its own copy and builds it in, so its pages ask no other site for anything.

## Change our entry

Our entry is [`cities/charlottesville.json`](https://github.com/mjspeck/open-city-travel/blob/main/cities/charlottesville.json). Its `owners` field names who may change it.

1. Fork open-city-travel, and edit only `cities/charlottesville.json`.
2. Run `node scripts/build.mjs`. This remakes `cities.json` and `README.md`. Include them for now, because no robot builds them yet.
3. Run `node scripts/validate.mjs`, `node scripts/build.mjs --check` and `node scripts/links.mjs`.
4. Open a pull request. It needs no approval, but a maintainer still has to merge it by hand.

Keep the key `charlottesville`, because other cities use it.

**Due after pull request 32 is live:** the entry still uses our older link in feet. Check that https://opencharlottesville.org/walk/#at=38.03170,-78.49173,208 opens at the station, then set `link` to that address and `reads_at` to `true`.

## Put a city on our board

These steps need pull request 32 to be merged.

1. Find the city's file in open-city-travel. If it has none, ask the owner first. A yes from a contributor who is not the owner is not enough.
2. Read its `opt_in` link and check that an owner wrote it.
3. Add the city to `charlottesville/cities.json`. Use the shared file's values:

   | Ours | Theirs |
   |---|---|
   | `key` | `key`, unchanged |
   | `city` | `city`, with the state or country if it helps |
   | `project` | `name` |
   | `arrive` | the arrival's `name` |
   | `home` | `url` |
   | `link` | the arrival's `link` |

4. The board is at a train station, so add only cities that a real train can reach. Our entry's `trains` field should name the city too.
5. Run `node tools/cities.mjs`, open the link, and check that it arrives at the right spot.

Take a city off the board when its owner asks, when it leaves the shared list, or when its site is gone.

## Help to maintain the shared list

The aim is at least three maintainers from different cities, and then a move to a shared GitHub organization. On 2026-12-29 there was one maintainer, [mjspeck](https://github.com/mjspeck), and Open Charlottesville had offered to be the second.

**When a city asks to join**

1. The pull request adds one city file, plus the two files that the build remakes. It changes no other city.
2. The person can speak for the project. On the `opt_in` comment, GitHub should show Owner, Member or Collaborator next to their name. Contributor alone is not enough. This command shows the same thing: `gh api repos/<owner>/<repo>/issues/comments/<number> --jq .author_association`
3. The site is free and opens in a browser, and each arrival link lands where the file says.
4. Each train listed is a real passenger route.
5. The checks pass. Then a maintainer from another city approves it.

**When an owner changes or removes their own city**

Merge it soon after the checks pass. Look for the author in the `owners` list on `main`, not in the pull request, because anyone can add their own name in a pull request.

**When someone wants to change the format or the rules**

Leave the pull request open for a week. Two maintainers from different cities must agree. The shared repository has other rules while there are fewer maintainers.

## Not settled yet

- **Buses.** We suggested bus terminals as well as stations and airports. The format would list one as `other` today.
- **Words.** We suggested "traverse" and "traversal" for moving between maps.
- **Robots.** Automatic merging, building after each merge and daily link checks are planned, but do not exist yet.
- **Roam Here.** We asked it to [add Open Charlottesville](https://github.com/ivo/roamhere/issues/27). If it does, put our id there in the `roamhere_id` field of our entry.
