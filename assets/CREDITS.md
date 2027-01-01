# Files that were not made by the game's own code

Every file in this folder is listed here; `tests/assets.test.js` checks it.

## Surfaces

Photographed by [ambientCG](https://ambientcg.com/) and published under
[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) (public domain; no credit is required, it is given gladly).
Licence read at <https://docs.ambientcg.com/license/> and files downloaded on 2026-12-29.
Converted by `tools/make-surfaces.py`, which also says how: colours are divided by their average, and colour, normals and
roughness of all surfaces are packed as layers.

| Layer | Source | Used for |
|---|---|---|
| 0 | [Asphalt031](https://ambientcg.com/view?id=Asphalt031) | streets |
| 1 | [Asphalt026C](https://ambientcg.com/view?id=Asphalt026C) | worn stretches of streets |
| 2 | [Concrete042A](https://ambientcg.com/view?id=Concrete042A) | pavement and kerbs |
| 3 | [Concrete034](https://ambientcg.com/view?id=Concrete034) | concrete walls |
| 4 | [Bricks097](https://ambientcg.com/view?id=Bricks097) | brick walls |
| 5 | [Bricks074](https://ambientcg.com/view?id=Bricks074) | older brick walls |
| 6 | [Metal022](https://ambientcg.com/view?id=Metal022) | rust |
| 7 | [Grass004](https://ambientcg.com/view?id=Grass004) | grass and scrub |
| 8 | [Ground103](https://ambientcg.com/view?id=Ground103) | bare soil |
| 9 | [Gravel043](https://ambientcg.com/view?id=Gravel043) | gravel |
| 10 | [Bark014](https://ambientcg.com/view?id=Bark014) | bark |

All layers are in each of these files:

- `surfaces/color-512.ktx2`
- `surfaces/color-1024.ktx2`
- `surfaces/color-2048.ktx2`
- `surfaces/relief-512.ktx2`
- `surfaces/relief-1024.ktx2`

## People and movement

From the [Microsoft Rocketbox Avatar Library](https://github.com/microsoft/Microsoft-Rocketbox), MIT License, downloaded on 2026-12-29.
Converted by `tools/make-people.py`: our own skeleton of 17 joints, two simpler meshes each, smaller pictures, and clips as turns of those joints.

| Name in the game | Source |
|---|---|
| jacket | Male_Adult_07 |
| blazer | Female_Adult_05 |
| tweed | Male_Adult_03 |
| cardigan | Female_Adult_09 |
| denim | Male_Adult_12 |
| dress | Female_Adult_11 |
| hooded | Male_Adult_04 |
| linen | Female_Adult_06 |
| shirt | Male_Adult_14 |

Clips, for men and women: idle_neutral_02, idle_breathe_01, idle_look_around_01, idle_shake_leg_01, walk_neutral_01, walk_fast_01,
run_slow_01, run_neutral_01, run_fast_01.

- `people/people.bin`
- `people/motion.bin`
- `people/color-256.ktx2`
- `people/color-512.ktx2`
- `people/color-1024.ktx2`
- `people/relief-512.ktx2`

```
MIT License

Copyright (c) 2020 Microsoft

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Countryside (0.5.0)

The game generates the fields, mill, barn, jetty, fuel pumps, racing car and its cover in code. The countryside reuses the existing surface and character assets listed above.
