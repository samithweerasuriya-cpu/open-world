<h1 align="center">Port Calder</h1>

<p align="center">
  An open city to drive and walk, free in your browser. Nothing to install.
</p>

<p align="center">
  <a href="https://samithweerasuriya-cpu.github.io/open-world/"><img src="docs/media/race.webp" width="800" alt="At dusk a red coupe races through brick and glass city streets, with a minimap, a race clock and a speedometer on screen"></a>
</p>

<h3 align="center"><a href="https://samithweerasuriya-cpu.github.io/open-world/">▶ Play now</a></h3>

<p align="center">
  <sub>For computers with keyboard and mouse. About 9 to 14 MB to download, 21 with the ultra setting and 5 on a phone. Phones, tablets and gamepads are new, please report problems.</sub>
</p>

Port Calder is a fictional East Coast port city in the late 2000s: brick walk-ups, a dense downtown, a
grey working waterfront and industrial wasteland to the east. Take a car, find the race, or see what
happens when you hit a traffic light.

| | |
|---|---|
| ![A man walks along a city pavement of worn concrete, past a painted brick wall, shops and a red coupe](docs/media/street.jpg) | ![A red coupe drives in the rain at night, with lit shops and street lamps mirrored in the wet road](docs/media/night.jpg) |
| **Brick, concrete and asphalt** with real photographs. | **Day, night and weather.** Rain, storms, fog and wet roads. |
| ![The city from above at dusk: lit windows in the towers, street lamps between the brick blocks and a roundabout](docs/media/city.jpg) | ![A man stands on the wooden boardwalk and looks at a loading crane over a grey sea in the mist](docs/media/boardwalk.jpg) |
| **The whole city is open** from the start. | **Walk the waterfront.** Boardwalk, beach and docks. |

## New in 0.1.6

- **Real surfaces.** Brick, asphalt, pavement and ground carry photographs. The old look is one setting away.
- **People** with real clothes and faces, who walk, run and get into a car through the door that is free.
- **Damage you can see:** dents, cracked glass, broken lamps and smoke. It is only for looks; the car drives as before.
- **Two small activities:** bring parcels round against the clock, or break as much as you can in a minute. Both have links to
  challenge a friend.
- **Horn**, vibration on gamepads, motion blur if you want it, and water from broken hydrants.
- **Phones:** steering and accelerating at the same time works now. Phones, tablets and gamepads are still new:
  please [report problems](https://github.com/samithweerasuriya-cpu/open-world/issues).
- **The same city in every browser.** Houses and street furniture could differ a little between browsers.
- **No lost progress:** several open tabs no longer overwrite each other's best times and settings.

**Earlier:** 0.1.5 brought day, night and weather, streets with bends, challenge links and photo mode, 0.1.3 the first sounds,
0.1.2 the ultra setting and the frame limit, 0.1.1 richer light and reflections.

## What's in it

- **Three cars that handle differently:** the Marlow 4 saloon, the Corvane S coupe and the Brant X
  off-roader. Only the coupe spins on the handbrake.
- **A checkpoint race** and two small activities, with your best results saved and links to challenge a friend.
- **First and third person**, on foot and at the wheel.
- **A minimap and a full city map** with waypoints.
- **Health and stamina**, so falls and hard crashes hurt.
- **Four graphics settings**, and one for phones. It is built to run at 60 fps on a laptop without a gaming graphics card.

## Controls

| Keyboard and mouse | Gamepad | Does |
|---|---|---|
| <kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd> | Left stick, triggers in a car | Walk or drive |
| Mouse | Right stick | Look around |
| <kbd>Shift</kbd> | Left stick pressed | Sprint |
| <kbd>Space</kbd> | A | Jump, or handbrake |
| <kbd>E</kbd> | Y | Enter or exit a car |
| <kbd>H</kbd> | Left stick pressed | Horn |
| <kbd>V</kbd> | RB, or right stick pressed | First or third person |
| <kbd>M</kbd> | View | City map |
| <kbd>P</kbd> | In the pause menu, and there A | Photo mode, and there the picture |
| <kbd>F</kbd> | B | Start the race or an activity, at its marker on the map |
| <kbd>R</kbd> | X | Reset the car; a second time repairs it |
| <kbd>Esc</kbd> | Menu | Pause and settings |

On a phone or tablet the left thumb walks or steers, dragging on the right looks around, and every other action has a
button with its name. Hold the phone sideways.

## Roadmap

What is planned, in this order. Plans can change, and there are no dates.

1. **More driving:** gears, damage you can feel at the wheel, and the first music.
2. **A living city:** traffic and pedestrians that react to what you do.
3. **Better looks:** finer cars, buildings, trees and water, and calmer light.
4. **More to do in the city:** more races, time trials, taxi rides and hidden things to find.
5. **Police:** a wanted level, chases and ways to get away.
6. **A bigger map:** suburbs, farmland, hills and a beach town around the city, with wildlife.
7. **Combat:** stylised, with no gore.
8. **Missions and a story:** side jobs, money, a garage and a safehouse.

## How it is made

Every building, car, street and sound is generated by code. The photographs on walls and ground come from
[ambientCG](https://ambientcg.com) (CC0), the people and their movements from Microsoft's
[Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox) library (MIT). Every file is listed in
[assets/CREDITS.md](assets/CREDITS.md), the lettering in [fonts/README.md](fonts/README.md), and the game also runs without the
photographs and people.
It uses [Three.js](https://threejs.org) for drawing and [Rapier](https://rapier.rs) for physics, in plain
JavaScript modules with no build step. The same seed always gives the same city: add `?seed=2` to the
address for a different one.

To run it yourself you need Python 3:

```powershell
python tools/serve.py
```

Then open <http://127.0.0.1:8123/open-world/>.

## How it is checked

The tests run in the browser, on the real game code. There is nothing to install. Start the server as above
and open:

- <http://127.0.0.1:8123/open-world/?test=1> to run everything in `tests/*.test.js`. After up to
  a minute or two the page lists each test as `ok` or `FAIL`. The
  [hosted copy](https://samithweerasuriya-cpu.github.io/open-world/?test=1) runs them too.
- <http://127.0.0.1:8123/open-world/?debug=1> for the driving checks. Paste one of these into the browser
  console; each steps the real game with simulated keys, returns its measurements to read, and may freeze the
  page for up to a minute:

```js
(await import('./tests/drive-check.js')).measure() // acceleration, braking, cornering
(await import('./tests/drive-check.js')).safety()  // falls, water, flips, map edge
(await import('./tests/drive-check.js')).vitals()  // damage and knockout
(await import('./tests/race-check.js')).race()     // the whole race
```

**Does a refactor change the city?** For the layout, yes, this is checked. Seeds 1, 2, 7, 42 and 99 have
approved fingerprints (hashes) stored in the tests, and a test fails if any of them changes:

| Fingerprint | Covers | Test |
|---|---|---|
| Roads | the road grid and every traffic lane | `tests/roads.test.js` |
| Collisions | shape, size and place of everything solid: ground, buildings, structures and props | `tests/world.test.js` |

They are replaced only when the layout is meant to change. Another test builds forty cities twice, the second time with
the browser's own maths slightly disturbed, and expects the same cities.

**Not covered by a fingerprint:** colours, textures, decoration without collision, where cars are parked, and
the finished picture. Those are compared by eye, with screenshots from the fixed camera spots in
`tests/shots.js`. The tests are run by hand before a release; there is no automatic run on GitHub.

`python tools/check_paths.py` checks that every file path and file version is right before a commit.

## More

[Architecture](docs/architecture.md), [performance](docs/performance.md) and [working rules](CLAUDE.md).
