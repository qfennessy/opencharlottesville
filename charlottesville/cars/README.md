# Our own cars

Created 2026-12-31. Edited 2026-12-31.

Car models for the walk, free to use anywhere under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). They are illustration: no car, colour or plate is a record.

| File | Generic vehicle | Length | Wheelbase | Triangles near | Triangles far |
| --- | --- | ---: | ---: | ---: | ---: |
| `pickup22` | Crew cab pickup with an open bed | 5.42 m | 3.35 m | 29,000 | 5,900 |
| `minivan22` | Minivan | 5.10 m | 3.06 m | 29,000 | 7,400 |
| `roadster95` | Small open two-seater, its top folded | 3.95 m | 2.27 m | 25,000 | 4,600 |
| `evsedan24.far` | Electric sedan, for the distance only | | | | 6,900 |
| `suv90.far` | Utility, for the distance only | | | | 6,700 |

The first three are our own shapes at ordinary sizes of their type. No maker's car was traced, and none has a maker's name or badge. They were built on 2026-12-31 in Blender 5.3.1 with [blender-vehicles](https://github.com/mcfletch/blender-vehicles/tree/729850699941bc641c798d1437df8554d34609e1) by Mike C. Fletcher, whose models are CC0 and whose scripts are GPL-3.0. The scripts are not in this repository. The last two are that project's own cars.

For use in another walk:

- glTF 2.0, in metres, the front toward -Z, the wheels on the ground at 0. They need `KHR_mesh_quantization`, which three.js reads by itself, and no other extension.
- `<car>.glb` is for close by and `<car>.far.glb` for the distance.
- Body, doors and cabin are one part. Each wheel is a node of its own that turns about its x axis: `<car>.wheel.front.left` and so on.
- Materials have plain names to paint by: `paint`, `glass`, `headlamp`, `tail`, `turn`, `reverse`, `rubber`, `alloy`, `chrome`, `trim`, `dark`, `interior`, `seat` and `whitewall`, which is the number plate.
