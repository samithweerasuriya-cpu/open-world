# open-world

Low-poly open-world city sandbox for the browser. Setting: Port Calder, a fictional,
gritty late-2000s East Coast-style port city: brick walk-ups, concrete offices, a dense
downtown, a grey working waterfront, and industrial wasteland and scrub to the east.
Overcast light, muted colours, light haze.

v0.5.5 is released. Build only what the current round lists.

## Sessions

- If `STATUS.md` exists, read it first. It says where things stand and which file to read next.
- One round of work per session.
- At the end of a round, update `STATUS.md`, then tell the user to start a new session.
- `STATUS.md`, `NEXT.md`, `REVIEW.md` and `ROADMAP-DRAFT.md` are local notes: never commit them.

## Hard rules

- All names, characters, map layout, car models and branding are original. Never use or
  imitate real brands, real city layouts, real landmarks, or other games' names, logos,
  characters or UI.
- Display names live only in `src/names.js`. Code uses neutral ids (`saloon`, `coupe`,
  `offroader`).
- Geometry, textures and sounds are generated in code. Exceptions: the lettering in `fonts/` (OFL) and the free files in `assets/`, made by the scripts in
  `tools/`. Each is listed in `assets/CREDITS.md` and on the credits page. The game must stay playable with `assets/` blocked: load them after the start, swap them in.
- No build step, no npm, no CDN at runtime. Plain ES modules plus an import map.
- Relative paths only (`./src/main.js`, never `/src/main.js`). The site is hosted at
  `/open-world/` on GitHub Pages. File name case must match exactly.
- Keep `.nojekyll` in the repo root.
- Do not push until the user has tested the change and said to push.
- Commit in small steps; each commit must load without console errors.

## Branches and release

Start each update on a new branch from `main`: `git switch -c <name> main`. Never continue on the
`v0.1` branch, merge from it or push it: its history has the old names. After the user's final test,
squash-merge the update into `main` as one commit and push only `main`.

## Running it

```powershell
python tools/serve.py
```

Open <http://127.0.0.1:8123/open-world/>. The script serves only this repo, on this
machine only, under the same subpath as GitHub Pages and with caching off.
Opening `index.html` from disk does not work: ES modules need a server.

URL parameters: `?seed=<int>` picks the city, `?quality=low|medium|high|ultra|auto`,
`?limit=screen|60|30` sets the frame limit, `?edges=off` stops smoothing edges, on phones too, `?time=21.5` the hour, `?weather=clear|cloudy|rain|storm|fog` the weather it starts with, `?debug=1`
exposes the game as `openWorld` in the console, `?test=1` runs the in-browser tests,
`?bench=1` drives a fixed downtown route and
reports frame times. F3 shows fps, draw calls and
triangles; F2 cycles quality, without ultra.

Benchmark options, screenshot spots and past results: [docs/performance.md](docs/performance.md).

Before every commit:

```powershell
python tools/stamp.py
python tools/check_paths.py
```

The first writes file versions and sizes into `index.html`; never edit the parts between its `stamp`
marks. The second fails if any import, script or stylesheet path differs in case from the file on
disk, or if those versions are out of date. Raise `GAME_VERSION` in `config.js` with each release, and say in `ui/news.js` what is new.
After changing driving, streaming or cameras, also run `measure()`, `safety()` and `vitals()` from
`tests/drive-check.js` (instructions at the top of that file). `race()` in
`tests/race-check.js` drives the whole race and leaves the player's records alone.

`.github/workflows/check.yml` runs both and the tests in Chrome and Firefox after a push; `tools/browser_tests.py` is its part (it needs Playwright, which is not needed here).

`python tools/bench.py` times every level and checks the limits below: plugged in, nothing else running,
its window in front (about 17 minutes; `--levels` and `--runs` choose less; the run `night` is 22:00 in a storm).

Measure performance only in a normal, visible browser window with hardware acceleration
on. Report resolution, average fps and worst frame time.

## Vendored libraries

`lib/` holds Three.js and Rapier. Do not edit vendored files. Keep licence texts beside them.
Versions and sources are in [docs/architecture.md](docs/architecture.md); update that table when
upgrading.

## Architecture

File layout and how each system works: [docs/architecture.md](docs/architecture.md). Read the part you
are about to change.

**Systems.** Each module exports a factory, `createXSystem(ctx)`, returning any of
`fixedUpdate(dt)`, `update(dt, alpha)` and `dispose()`. `main.js` registers systems in
an explicit order. `ctx` holds shared services: scene, physics, events, entities,
input, rng, config, save.

**Loop.** Physics and gameplay run at a fixed 60 Hz in `fixedUpdate`. Rendering runs
once per frame and interpolates between the last two physics states using `alpha`.
Anything on screen, cameras included, reads `transform.render`, never `current`. Use
`snapTransform` after a teleport so nothing sweeps across the map.
Catch-up steps are capped so a slow frame cannot spiral. Pausing stops fixed steps.

**Entities.** An entity is a numeric id with plain-object components (`transform`,
`body`, `vehicle`, `player`). Queries go through the entity store. Spawn and despawn
through pools; do not create meshes or bodies during play outside a pool or chunk load.

**Events.** Systems talk across module boundaries through the event bus, not by
importing each other. Names are `snake_case`, past tense. Payloads are plain objects
carrying entity ids, not object references. Do not emit per-frame events.

| Event | Payload | Since |
|---|---|---|
| `vehicle_entered` | `{ vehicleId, driverId, position }` | v0.1 |
| `vehicle_exited` | `{ vehicleId, driverId, position }` | v0.1 |
| `vehicle_stolen` | `{ vehicleId, driverId, position }` | v0.1, first entry to a car the player does not own |
| `vehicle_collided` | `{ vehicleId, otherId, impulse, position, point }` | v0.1; `point`, where they touched, since v0.2 |
| `prop_hit` | `{ type, vehicleId, strength, position }` | v0.1, a prop is knocked loose or broken off; strength is the speed in m/s, `vehicleId` is null for a person or another prop |
| `prop_landed` | `{ type, strength, position }` | v0.1.3, a loose prop falls onto something or bounces; strength is the speed in m/s it lost, at most 5 a second for each prop |
| `props_restored` | `{}` | v0.2, fallen props were put back in their places at once, as before a smash run |
| `horn_sounded` | `{ vehicleId, reason, seconds, position }` | v0.3, a horn starts; reason is `player`, `blocked` or `close` |
| `chunk_loaded`, `chunk_unloaded` | `{ cx, cz }` | v0.1 |
| `run_started`, `run_step`, `run_finished` | state of a small activity | v0.2 |
| `trap_passed` | `{ kind, speed, record, position }` | v0.3.5, the player passes a speed trap; speed in km/h |
| `thing_found` | `{ id, count, of, position }` | v0.3.5, a hidden thing is picked up or a photo task done |
| `race_started`, `race_checkpoint_passed`, `race_finished` | race state, with `course` | v0.1 |
| `game_paused`, `game_resumed` | `{}` | v0.1 |
| `player_damaged` | `{ playerId, amount, cause, health }` | v0.1, cause is `crash`, `fall` or `car` |
| `player_knocked_out` | `{ playerId, cause, position }` | v0.1, health reached zero |
| `pedestrian_hit` | `{ pedestrianId, vehicleId, impulse, position }` | v0.3, a car touches somebody in the street |
| `near_miss` | `{ pedestrianId, vehicleId, speed, position }` | v0.3, the player's car passes somebody closely and fast |
| `driver_pulled_out` | `{ vehicleId, driverId, passenger, position }` | v0.3, before `vehicle_entered`, when somebody sat at the wheel; `driverId` is who takes the car |
| `person_called` | `{ pedestrianId, sound, strength, position }` | v0.3, somebody shouts or gasps |
| `car_hooked` | `{ truckId, vehicleId, position }` | v0.3, the tow truck takes a car on its hook |
| `car_unhooked` | `{ truckId, vehicleId, reason, position }` | v0.3, reason is `player`, `snapped`, or `gone`: set elsewhere, driven by the player, or without ground |
| `player_hit` | `{ vehicleId, speed, position }` | v0.3, a car of the traffic hits the player on foot |
| `police_phase_changed` | `{ phase, before, level, reason }` | v0.4, phase is `clear`, `report`, `chase`, `search`, `cooling` or `arrest` |
| `wanted_level_changed` | `{ level, before, reason }` | v0.4, level 0 to 5; reason is a crime, `time`, or why it ended |
| `crime_committed` | `{ crime, position }` | v0.4, the player did something that counts, seen or not; crime is `person`, `theft`, `ramming` or `police` |
| `crime_reported` | `{ crime, byPolice, position }` | v0.4, the police know of it now, from a caller or with their own eyes |
| `player_arrested` | `{ playerId, vehicleId, position }` | v0.4, before the player is taken to the offices |
| `roadblock_set`, `roadblock_ended` | `{ vehicleIds, position }`, `{ position }` | v0.4 |
| `car_resprayed` | `{ vehicleId, color, position }` | v0.4, at the auto parts shop |
| `car_bought` | `{ type, towed, price }` | v0.4.5, the player has bought papers; price is 0 in the free garage |
| `fire_put_out` | `{ position }` | v0.4.6, the water of the fire engine has put out a burning bin |
| `treat_served` | `{ pedestrianId, position }` | v0.4.6, somebody got an ice cream from the player's van |
| `street_swept` | `{ steps, position }` | v0.4.6, the sweeper has cleaned another stretch of street; `steps` names its squares |
| `long_jump` | `{ vehicleId, metres, position }` | v0.4.6, the scrap buggy has flown far and landed on its wheels |
| `rider_thrown` | `{ playerId, vehicleId, speed, position }` | v0.4.6, a crash throws the player off a motorbike; speed in m/s before it |
| `car_scraped` | `{ vehicleId, speed, position }` | v0.4.6, the floor of a very low car touches an edge; speed is the m/s it lost |
| `vehicle_unloaded` | `{ vehicleId }` | v0.5, a parked car far from the player gives its components back; its number, place and wear are kept |
| `roadster_repaired` | `{ vehicleId }` | v0.5, the player has freed the engine of the car in the barn |
| `boat_boarded`, `boat_left` | `{ position }`, `{ position, ashore }` | v0.5.5, the player gets into the motorboat or out of it; ashore is false in open water |
| `container_hooked`, `container_set` | `{ vehicleId, position }`, `{ position }` | v0.5.5, a container of the terminal goes on the rope; the harbour tractor has brought one into the yellow bay |
| `boat_bumped`, `boat_slapped` | `{ strength, position }` | v0.5.5, the motorboat hits something hard, or falls onto a wave; strength in m/s |
| `money_changed` | `{ sum, money, reason }` | v0.4.5, the player earned (sum above 0) or paid; money is what there is now |

**World.** Generation is deterministic: the same seed gives the same city, whatever the load
order and the browser. Never use `Math.random()` for world generation, nor `Math.sin`, `hypot`, `**` and the like:
use `core/exact-math.js`, the same to the last digit everywhere. A chunk builds its meshes and colliders
from the plan and frees both on unload. Generators must yield between buildings. Prefer textures,
shaders and instancing to geometry.

**Streets.** They bend: never assume that a street runs north or east. Use `roads/polyline.js`, `nearestRoad` and `blockAt`.
To change streets on purpose, raise `LAYOUT_VERSION`; a changed race course or handling raises `HANDLING_VERSION`,
changed buildings, props or places raise `CONTENT_VERSION`. The tin boats are known by their places.

**Fingerprints.** `tests/world.test.js` and `tests/roads.test.js` hold fingerprints of the colliders and roads; they must
not change by accident. Renew them only when `tests/layout.test.js` passes on its ten seeds. Street furniture has its own random streams and no colliders.

**Poles.** Lamp posts and signals fade out in front of the camera, so their colliders use
`COLLISION.pole`.

**Props.** Every type needs one entry in `world/prop-behaviour.js`. Never call `sleep()` on a prop body.

**Streaming.** Meshes and colliders load separately. Cars get a pooled body only while the ground
under them is solid.

**Driving.** Standard (gears, moving weight, damage that is felt), or Classic, the one until v0.3.6. Only `vehicles/driving-mode.js` decides which counts for a car (`ctx.driving`): ask it,
never the setting. Races, small activities and speed traps are always Standard, without damage that is felt. Classic must keep its figures;
traffic uses it too.

**Handling.** Every value is in `vehicles/handling.js`. Only the coupe has `slideLimit: null`, so
only it can spin on the handbrake.

**Recovery.** Rules for falling, water, R and the map edge live in `player/safety.js`.

**Tow truck.** `WORLD.workhorse`, one in the city, not in the traffic. Its winch is in `vehicles/towing.js`; take the car off the hook
before either body goes back to its pool.

**Damage.** Changes how a car looks, and with standard driving also how it drives (`harmOf`).

**Police.** `police/police.js` is their one state; `police/wanted.js` holds the level apart from it. Read them, or send `hear`, `see`, `calls` and
`end`; nothing else changes them. They know only `lastSeen`: never give them the place of the player.
There are none during races and small activities, or with the setting off (`police/duty.js`); no activity starts while `police.hunting`. The level is not saved.
After changing them also run `situations()` and `long()` from `tests/chase-check.js`.

**Health.** Hurt anyone through `health.damage(amount, cause)`. Whatever moves the player or a car by
hand must raise its `placements` (`teleport` and `placeCar` do), or it counts as a crash.

**Lane graph.** Built once for the whole map, independent of chunks, with no Three.js dependency.
Traffic drives on the right.

**Maps.** `ctx.locations` is plain data. They are markers only until v0.7.

**Race.** Three courses per seed, checkpoints in order; the first is as old as the game. R costs time only.

**Screens.** The menu, the city map, photo mode and play exclude each other. `ctx.pause`, `ctx.resume`, `ctx.openMap`, `ctx.closeMap`,
`ctx.openPhoto` and `ctx.closePhoto` are the only ways between them. Every page of the menu must work with the arrow keys.

**Quality.** Read `ctx.quality`, the level with the player's single settings on top. Only `auto` may change the level by itself, and it says so. A level the player picks
is never changed, and `auto` never picks ultra. `?quality=` and `?limit=` win for one visit and are not saved,
until the player picks something else in the menu. Changing to or from ultra needs a reload.

**Photographs.** `world/photo-surfaces.js` lays them over the surfaces made in code; `uPhotos` is 0 until they are there, and always with the textures setting off.
A material that uses them passes `photos: true` to `extend()` and keeps a look of its own without them.

**Light and weather.** It is day or night by `ctx.clock`: never assume daylight or dry roads. Take light from
`world.atmosphere`, and keep markers unlit. No light sources for lamps: a world material made with `extend()` gets street
lamps and headlamps by itself (`world/city-lights.js`). `uNight` is 0 by day, `uWet` is how wet the ground is. Races are driven with dry grip, so best times stay comparable. Anything drawn in a plain colour must darken with it.

**Sound.** Generated while loading, from the data in `audio/sounds.js`; no audio files. Play through
`ctx.audio.play(id, strength, position)`. A new prop type needs a material in `audio/spec.js`, a new
ground type an answer in `world/underfoot.js`. The game must run the same without audio. What
lasts (engine, tyres, wind) is a loop from `audio/loops.js`, changed every frame. Sound only reads the car, it
never drives it. Ambience: what never stops is in `audio/beds.js`, what comes now and then in `audio/around.js`; a loop there
must hold no swell, or it is recognised. Hear every sound at `tests/sounds/` on the local server.

**Save.** One localStorage key, `open-world:save`, holding `{ version, ... }`. Handle missing,
corrupt and blocked storage without crashing. A new activity is an entry in `RUN_KINDS`. Anything else new in the save must also be added to
`readSaveFile` in `save/save-file.js`, or loading a save file drops it. Tabs share the save: `save.set` stores only what changed here,
the better result always wins, and a check that drives by itself calls `save.hold()` first.

**Owning.** Money and cars belong to the player, not to a city: only through `ctx.ledger` (`owning/ledger.js`), never with `save.set`. Paying answers later: `await` it. Every price and reward is in `OWNING`; what the garage asks comes from `garage.repairCost` and the like, which know the setting "Free garage".
What earns is in `owning/earning.js` and listens to events, the small goals in `owning/goals.js`.
The cars there is only one of in a city (`WORLD.specials`) are away while the player owns one, and their papers want a deed first (`owning/deeds.js`).
A car of the player is an entity of its own (`owning/owned-cars.js`, `vehicle.owned`), never one of the city's. `vehicles.returnHome` puts it in the garage.

**Island.** `world/island.js` is plain data, planned in `region-worker.js` like the east, and joined by `attachIsland` after everything of the city is planned. Its road goes through a flat valley
and over a bridge: on it the ground is `terrain.road(x, z)`, not `terrain.height`. Walls are `WALLS` in `regions.js`. What there is to do is in `island/places.js`; the three loose containers
(`island/cargo.js`) are no vehicles and no props: they have their own bodies, and share the key of the winch after `ctx.towing`.

**Motorboat.** `boats/`, one in every city. It is no vehicle: with the player in it `player.state.aboard` is true and `vehicleId` null, so cars, races and traps do not count it. In the code `motorboat` is this one
and `boat` in `finds.js` a tin boat. The waves are one function in two languages, `waveHeight` and `WAVES_GLSL` in `world/sea-waves.js`: change both or neither.

**Garage.** One in every city, at the auto parts shop. Its room lies `GARAGE.below` under the street and is drawn on the layer `INDOORS` only. While `ctx.garage.inside`, only the player
moves on: no clock, no traffic, no step of the physics. The Haul Job, the respray and the garage share that kerb: never two prompts or two keys at once (`garage.claims`).

**Start.** `src/start.js` runs before the game and must stay a classic script in old syntax. Unsupported
browsers must get their message before anything large is downloaded. It also decides whether this is a phone (`ctx.phone`): phones
get the level `phone` and never high or ultra. Every new control needs a line in `input/bindings.js` and a touch version (`input/touch.js`).

## Conventions

- Units: metres, seconds, kilograms, radians. +Y up. Vehicles face -Z.
- File names `kebab-case.js`, functions `camelCase`, constants `UPPER_SNAKE_CASE`.
- Named exports only. JSDoc types on exported functions.
- Tuning numbers live in `config.js` or the module's spec file, not inline.
- No allocation in per-frame code: reuse scratch vectors.
- Gameplay code reads named actions from `input`, never key codes.

## Performance budget

60 fps at 1080p on a mid-range laptop with integrated graphics.

Limits are times, not counts. Measure with `bench=1` at 1920x1080 on the reference machine
(Chrome, Intel integrated graphics, plugged in). They apply to low, medium and high:

| Run | Limit |
|---|---|
| `load=1`, GPU per frame | 95th percentile 11 ms, median of three runs; up to 11.3 passes |
| `load=1`, CPU per frame | 95th percentile 11 ms |
| No load | 60 fps, CPU 95th percentile 7.5 ms |
| Any run on the normal route | no frame over 20 ms |
| `route=fast`, no load | no frame over 25 ms after warm-up |

The fast route is judged by its frames only. Record its CPU figures, but the 7.5 and 11 ms CPU
limits apply to the normal route. Do not combine `route=fast` with `load=1`; use the normal route
for load.

Ultra starts at 60 fps, and the player can choose an even 30. Its limits, with `load=1`: GPU 95th percentile
25 ms, no frame over 40 ms. At 60 fps it should stay under 16 ms GPU.

Anything new on high must be paid for with a cut.

There is no GPU limit without load: the chip slows its clock when it has little to do, so that
figure does not show what a frame costs.

Before keeping a change to rendering, compare the old and new code with `tests/gpu-cost.js` on
high, worst view: five page loads each, taken in turn, by median. More than 0.3 ms worse needs a
reason or a fix.

On battery the processor and graphics chip slow down, so the rule there is only that **low** holds
60 fps, also with `load=1`.

Measured results, and where they miss: [docs/performance.md](docs/performance.md).

- `load=1` is a full street of v0.3: about 30 moving cars and 40 pedestrians. Another 1.5 ms GPU above
  11 ms is kept for night and rain. Do not spend either on scenery.
- One slice of a chunk build stays under 6 ms.
- Over budget on high: cut distant detail first.
- Repeated props use `InstancedMesh`; chunk buildings are merged; share materials.
- One shadow-casting light, with its shadow area following the player.
- Pixel ratio, shadow size and view distance come from `QUALITY` in `config.js`; the
  ratio never exceeds 1.5. Spread chunk builds over frames.
- Static world uses fixed colliders. Distant parked cars sleep.

## Roadmap

Do not build ahead. Leave hooks (events, lane graph, entity components), not stubs.

- **v0.1** the first public release: city, on foot, three cars, maps, race, health and stamina
- **v0.1.1, v0.1.2** light, reflections, the ultra level and a frame limit
- **v0.1.3** first sounds
- **v0.1.5** day, night and weather, menus and fonts, streets, challenge links, gamepad, phones and tablets
- **v0.1.6** photographed surfaces, people with recorded movement, damage, two small activities, the same city in every browser
- **v0.3.0** traffic and people that react and flee, the tow truck, a calmer view, new cars
- **v0.3.5** more to do in the city: races, time trials, taxi rides, hidden things; the first music, own keys, finer streets
- **v0.3.6** the new driving as a trial (gears, weight transfer, damage that slows the car), nothing pops up, calmer traffic
- **v0.3.7** the new driving is the standard, Classic stays as a setting; finer nights, streets, trees, cars and people
- **Look rounds** finer view, light, cars, buildings, trees and water
- **v0.4.0** wanted level and police
- **v0.4.5** earning and owning: one garage, keeping and repairing cars, respray, money from the activities, small arrest costs
- **v0.4.6** eight new vehicles, four of them one of a kind, and eight places in the garage
- **v0.5.0** farmland east of the city: a ring road, a farm, a lake, a sawmill, a fourth race, a delivery and a car in a barn
- **v0.5.5** water that moves, a motorboat, and a harbour island behind a bridge: a terminal, a harbour tractor, a fifth race and two jobs
- **v0.5 onward** more regions, and wildlife
- **v0.6** combat, stylised with no gore
- **v0.7** missions, story and economy
- **v0.8 onward** not announced yet
- **v1.0** radio and extras
