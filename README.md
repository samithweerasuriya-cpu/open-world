<h1 align="center">Port Calder</h1>

<p align="center">
  An open city to drive and walk, free in your browser. Nothing to install.
</p>

<p align="center">
  <a href="https://samithweerasuriya-cpu.github.io/open-world/"><img src="docs/media/race.webp" width="800" alt="A blue coupe races through brick and glass city streets, with a minimap, a race clock and a speedometer on screen"></a>
</p>

<h3 align="center"><a href="https://samithweerasuriya-cpu.github.io/open-world/">▶ Play now</a></h3>

<p align="center">
  <sub>For computers with a keyboard and mouse. About 2 MB to download. Phones and tablets are not supported yet.</sub>
</p>

Port Calder is a fictional East Coast port city in the late 2000s: brick walk-ups, a dense downtown, a
grey working waterfront and industrial wasteland to the east. Take a car, find the race, or see what
happens when you hit a traffic light.

| | |
|---|---|
| ![A coupe has hit a traffic light, which is falling over beside a row of newspaper boxes](docs/media/crash.jpg) | ![A man stands on a wooden boardwalk and looks out at a loading crane and the grey sea](docs/media/boardwalk.jpg) |
| **Drive badly.** Lights, bins and street furniture break off and fly. | **Walk the waterfront.** Boardwalk, beach and docks. |
| ![An off-road car beside stacked shipping containers and a tall brick chimney](docs/media/containers.jpg) | ![The city from above: brick blocks around a cluster of towers, with the sea behind](docs/media/city.jpg) |
| **Leave the road.** Scrub, containers and an old factory. | **The whole city is open** from the start. |

## New in 0.1.3

The first sounds. All of them are made by code; there is not one recording in the game.

- **Footsteps** that change with the ground, jumps, landings, and breath when stamina runs out.
- **Three engines**, one for each car, with tyres, wind and doors. It is duller inside in first person.
- **Crashes**, and a sound of its own for everything you can knock over, also when it lands.
- **A city you can hear:** hum downtown, waves and gulls by the sea, wind in the wasteland, and now and then a ship or a
  siren far away.
- **Race signals**, quiet clicks in the menu, and settings for volume, effects, ambience and mute.

## New in 0.1.2

- **Ultra**, a fourth graphics setting: reflections of what is really in the street, contact shadows and shadows that
  reach further. It starts at 60 fps. Choosing it reloads the page.
- **A frame limit** in the menu: the screen's own rate, 60 or 30 fps.
- **Calmer distance:** walls, boards and leaves far away shimmer much less while you move.
- **Smoother edges on low**, and a sharper picture on medium when the screen is scaled, as on many laptops.
- **No freeze at the start.** The game does that work while the loading bar shows.
- **Automatic graphics** notice sooner that the game runs slowly.

## New in 0.1.1

| | |
|---|---|
| ![A downtown street in version 0.1: grey light, pale windows](docs/media/look-0.1.jpg) | ![The same street in version 0.1.1: warmer brick, darker windows with reflections](docs/media/look-0.1.1.jpg) |
| **0.1** | **0.1.1** |

- **Richer colour and light** on every graphics setting, with deeper skies and clouds that have more shape.
- **Reflections of the street** in windows, cars and puddles, on medium and high.
- **Softer shadow edges** on high.

The controls, cars, race and city layout are the same as in 0.1.

## What's in it

- **Three cars that handle differently:** the Marlow 4 saloon, the Corvane S coupe and the Brant X
  off-roader. Only the coupe spins on the handbrake.
- **A 2.7 km checkpoint race**, with your best times saved.
- **First and third person**, on foot and at the wheel.
- **A minimap and a full city map** with waypoints.
- **Health and stamina**, so falls and hard crashes hurt.
- **Four graphics settings.** It is built to run at 60 fps on a laptop without a gaming graphics card.

## Controls

| Key | Does |
|---|---|
| <kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd> | Walk or drive |
| Mouse | Look around |
| <kbd>Shift</kbd> | Sprint |
| <kbd>Space</kbd> | Jump, or handbrake |
| <kbd>E</kbd> | Enter or exit a car |
| <kbd>V</kbd> | First or third person |
| <kbd>M</kbd> | City map |
| <kbd>F</kbd> | Start the race, at the orange start marker on the map |
| <kbd>R</kbd> | Reset the car |
| <kbd>Esc</kbd> | Pause and settings |

## Roadmap

What is planned, in this order. Plans can change, and there are no dates.

**Next updates**

| | |
|---|---|
| **Menus** | A start screen, a clearer menu and new lettering |
| **Surfaces** | More realistic walls, roads and ground |
| **People** | More natural characters and movement, also getting in and out of cars |
| **Streets** | Bends, alleys, a square and a park instead of a plain grid, with market stalls and café tables |
| **Challenges** | Send a friend a link with your race time to beat, and race the ghost of your own best run |
| **Phones and tablets** | Touch controls, and basic gamepad support |

**After that**

1. **Day, night and weather:** street lamps and lit windows, rain, storms and fog, wet roads, and a photo mode.
2. **Driving and damage:** gears, skid marks, dents, broken glass, and the first music.
3. **A living city:** traffic and pedestrians that react to what you do.
4. **A bigger map:** suburbs, farmland, hills and a beach town around the city, with wildlife.
5. **Police:** a wanted level, chases and ways to get away.
6. **Combat:** stylised, with no gore.
7. **Missions and a story:** side jobs, money, a garage and a safehouse.

## How it is made

Every building, car, texture and street is generated by code; the game loads no ready-made models, textures or sounds.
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

They are replaced only when the layout is meant to change. Another test builds one seed twice and expects
the same city both times.

**Not covered by a fingerprint:** colours, textures, decoration without collision, where cars are parked, and
the finished picture. Those are compared by eye, with screenshots from the fixed camera spots in
`tests/shots.js`. The tests are run by hand before a release; there is no automatic run on GitHub.

`python tools/check_paths.py` checks that every file path and file version is right before a commit.

## More

[Architecture](docs/architecture.md), [performance](docs/performance.md) and [working rules](CLAUDE.md).
