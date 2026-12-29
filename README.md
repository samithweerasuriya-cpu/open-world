<h1 align="center">Port Calder</h1>

<p align="center">
  An open city to drive and walk, free in your browser. Nothing to install.
</p>

<p align="center">
  <a href="https://samithweerasuriya-cpu.github.io/open-world/"><img src="docs/media/race.webp" width="800" alt="At dusk a red coupe races through brick and glass city streets, with a minimap, a race clock and a speedometer on screen"></a>
</p>

<h3 align="center"><a href="https://samithweerasuriya-cpu.github.io/open-world/">▶ Play now</a></h3>

<p align="center">
  <sub>For computers with keyboard and mouse. About 6 to 14 MB to download, 21 with the ultra setting and 5 on a phone. Phones, tablets and gamepads are new, please report problems.</sub>
</p>

Port Calder is a fictional East Coast port city in the late 2000s: brick walk-ups, a dense downtown, a
grey working waterfront and industrial wasteland to the east. Take a car, find the race, or see how
the people in the street take it when you drive on the pavement.

| | |
|---|---|
| ![People wait and walk at a downtown crossing while a silver blue saloon turns the corner](docs/media/street.jpg) | ![An off-road car with its lamps on turns at a wet crossing at night, past lit office windows](docs/media/night.jpg) |
| **Traffic and people** that react to what you do. | **Day, night and weather.** Rain, storms, fog and wet roads. |
| ![A yellow tow truck pulls a white saloon, its front wheels off the ground, past a row of shops](docs/media/tow.jpg) | ![A dented red coupe in the rain at night, with neon signs and lit shops along the street](docs/media/damage.jpg) |
| **Tow any car** with the truck and its winch. | **Damage you can see:** dents, cracked glass and broken lamps. |
| ![The towers of the city from above at dusk, with many lit windows](docs/media/city.jpg) | ![A man stands on the wooden boardwalk, with a loading crane and a shed at the docks behind the beach](docs/media/boardwalk.jpg) |
| **The whole city is open** from the start. | **Walk the waterfront.** Boardwalk, beach and docks. |

## New in 0.3.0

- **Traffic.** Cars with drivers who keep to their lanes, stop at red lights, give way and use the horn.
- **People in the street.** They walk, talk, sit, wait at crossings and open umbrellas in the rain. They step back from a
  car that comes too close, run from danger, and fall if you hit them, without gore.
- **Take any car.** If somebody is at the wheel, the driver is pulled out.
- **A tow truck** with a winch and a hook. One stands somewhere in the city, and it tows any car.
- **New bodies for all cars**, and a calmer view with less stretching at the edges. The field of view is a setting.
- **Softer light:** haze by day, deep blue nights, and calmer streets and walls.
- **You decide how full it is:** "Traffic and people" in the settings goes down to none, on phones too. Phones start
  with few. Phones, tablets and gamepads are still new:
  please [report problems](https://github.com/samithweerasuriya-cpu/open-world/issues).
- **Race times stay.** Best results of the two small activities start again, because the streets now hold more to break.

**Earlier:** 0.1.6 brought photographed surfaces, visible damage, two small activities and the same city in every browser,
0.1.5 day, night and weather, streets with bends, challenge links and photo mode, 0.1.3 the first sounds,
0.1.2 the ultra setting and the frame limit, 0.1.1 richer light and reflections.

## What's in it

- **Four vehicles that handle differently:** the Marlow 4 saloon, the Corvane S coupe, the Brant X
  off-roader and the Haskin Tow truck. Only the coupe spins on the handbrake.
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
| <kbd>G</kbd> | LB | In the tow truck: hook up the car behind it, or let it go |
| <kbd>C</kbd> <kbd>X</kbd> | D-pad up, left | In the tow truck: winch in, winch out |
| <kbd>M</kbd> | View | City map |
| <kbd>P</kbd> | In the pause menu, and there A | Photo mode, and there the picture |
| <kbd>F</kbd> | B | Start the race or an activity, at its marker on the map |
| <kbd>R</kbd> | X | Reset the car; a second time repairs it |
| <kbd>Esc</kbd> | Menu | Pause and settings |

On a phone or tablet the left thumb walks or steers, dragging on the right looks around, and every other action has a
button with its name. Hold the phone sideways.

## Roadmap

What is planned, in this order. Plans can change, and there are no dates.

1. **Better looks:** finer buildings, shops, trees, harbour and water.
2. **More to do in the city:** more races, time trials, taxi rides and hidden things to find.
3. **More driving:** gears, weight you can feel in bends, damage that slows the car, and the first music.
4. **Police:** a wanted level, chases and ways to get away.
5. **A bigger map:** suburbs, farmland, hills and a beach town around the city, with wildlife.
6. **Combat:** stylised, with no gore.
7. **Missions and a story:** side jobs, money, a garage and a safehouse.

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
