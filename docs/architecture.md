# Architecture details

Background for `CLAUDE.md`, which holds the rules. Read the part you are about to change.

## Vendored libraries

| File in `lib/` | Package | Version | Licence |
|---|---|---|---|
| `three.module.js`, `three.core.js` | three | 0.188.0 | MIT |
| `three-addons/` | three | 0.188.0 | MIT |
| `three-addons/libs/basis/` | Basis Universal transcoder, as shipped with three | 0.188.0 | Apache-2.0 |
| `three-addons/libs/ktx-parse.module.js`, `zstddec.module.js` | KTX-Parse, zstddec, as shipped with three | 0.188.0 | MIT (zstd: BSD) |
| `rapier.js` (renamed from `dist/rapier.mjs`) | @dimforge/rapier3d-compat | 0.21.0 | Apache-2.0 |

The two Three.js files are jsDelivr's minified copies (`build/three.module.min.js` and
`build/three.core.min.js`), renamed because the first imports `./three.core.js`.
`three-addons/` (from `examples/jsm/`, not minified) holds shadow cascades, bloom, SMAA and FXAA. For
now only the light test, `tests/light/`, uses them: `effects.js` there lists the effects and
`post-webgl.js` holds their passes. For WebGL, r188 has no ambient occlusion, screen reflections or
smoothing over frames, so the first two are written in `post-webgl.js` and the third is missing.
The `-compat` Rapier build has its WASM inlined, so there is no separate `.wasm` file
to fetch. Do not edit vendored files. Keep licence texts beside them. Update this
table when upgrading.

## Layout

```
index.html          import map, canvas, HUD markup
styles.css
lib/                vendored libraries
src/
  start.js          runs first: device and browser checks, download with a loading bar
  main.js           boot, system registration, game loop
  config.js         tuning constants shared across modules
  names.js          every display name: city, streets, shops, places and cars
  core/
    loop.js         fixed-step accumulator, interpolation alpha
    frame-limit.js  which screen refreshes get a picture
    reload.js       which changes of level need a reload; editing one part of the address
    events.js       event bus
    entities.js     entity store, component queries
    pool.js         object pools
    rng.js          seeded PRNG
    transform.js    previous, current and interpolated poses
    physics.js      Rapier world, collision groups, query helpers
    build-progress.js  lets the loading bar move while the city is built
  world/            chunk streaming; plan-*.js decide what goes where, chunk-builder.js and
                    building-mesh.js turn the plan into meshes and colliders, surfaces.js
                    holds the materials, atlases.js draws signs, decals and leaves,
                    shader-kit.js the shared shader code, atmosphere.js sky, sun and sea,
                    daylight.js the sky by the hour, city-lights.js lamps at night,
                    wet-streaks.js their streaks on wet roads, water-city.js the city in the water,
                    tone-curve.js the last step of every colour, street-picture.js what
                    windows, cars and puddles reflect; underfoot.js tells what is underfoot
  render/           last-pass.js: contact shade, reflections and bloom for ultra
  roads/            street-plan.js draws the streets of a seed, road-network.js turns them into junctions, segments and
                    blocks, lane-graph.js the lanes; polyline.js and nearest-road.js for anything that follows a street,
                    near-grid.js finds the few lines or blocks near a place, so that a search does not grow with the map
  owning/           ledger.js is the money and the cars of the player, earning.js what pays, goals.js the small goals, garage.js and room.js the garage, owned-cars.js the cars of the player in this city (v0.4.5), deeds.js what opens the papers of the specials (v0.4.6)
  police/           police.js is the one state of the police, wanted.js the level, witnesses.js who tells them, patrols.js their cars, chase.js and roadblock.js what those do, foot.js officers on foot, arrest.js, officer.js, figure.js, advice.js and respray.js the ends of a chase, duty.js when there are any (v0.4)
  player/           on-foot controller (walker.js moves the capsule), enter and exit, safety rules,
                    health and stamina (vitals.js applies damage)
    character/      reusable animated person: people.js loads the recorded ones, motion.js their clips, people-material.js
                    draws them; rig.js, body.js and pose.js are the person made by code, reach.js and limbs.js put hands
                    and feet where they belong
    boarding.js     getting in and out of cars, visual only
  vehicles/         handling.js holds every handling value; physics, models, visuals;
                    driving-mode.js decides which driving counts, engine.js is engine and gears
  camera/           first- and third-person rigs, collision
  input/            keyboard and mouse to named actions
  ui/               HUD, start and pause menu, settings, speedometer, street sign, race HUD; map-art.js draws the
                    static city and icons, minimap.js and city-map.js show it, navigation.js
                    holds the waypoint and its route
  activities/       checkpoint race: race-course.js plans it, race.js runs it, markers.js;
                    side-runs.js holds the small activities, more-runs.js plans the newer ones,
                    speed-traps.js, passenger.js, finds.js (hidden things, photo tasks), left-car.js
  save/             versioned localStorage; settings.js validates the player's settings,
                    save-file.js writes and checks save files
  audio/            sounds.js describes every sound, synth.js makes them, mixer.js plays them,
                    loops.js and loop-synth.js the same for sounds without an end,
                    music.js, music-pieces.js and music-synth.js the music,
                    spec.js holds the tuning; audio.js ties them to the game, footsteps.js and
                    impacts.js, doors.js, breath.js, signals.js, car-sounds.js (with vehicles/engine.js),
                    and beds.js and around.js (with places.js) decide what is heard
  traffic/          cars that drive by themselves: routes, ways, drivers, looks
  walkers/          people in the street: pavements and places, what they do, how they look
  debug/            profiler, benchmark, autopilot, full traffic and people for load=1, labels over cars and people
tests/              in-browser tests; tests/sounds/ is the listening page
tools/serve.py      local server, 127.0.0.1 only, case-sensitive like GitHub Pages
tools/bench.py      times the quality levels in Chrome and checks them against the limits
tools/check_paths.py  exact-case path check
tools/stamp.py      file versions and sizes in index.html
```

## Systems in detail

**Start.** `index.html` starts `ui/title.js` and `start.js`. The loader checks module support and
WebGL 2, then starts the stamped entry and requests its dependencies with `modulepreload`.
The bar counts the stamped size of each completed module. Browsers without preload support
load dependencies through the entry. Late events cannot overwrite building progress.
`createGame` yields between steps via messages so the bar moves even when animation frames stop.

**File versions.** `tools/stamp.py` follows the imports from `main.js` and writes an import map that gives
each module the address `file.js?v=<hash>`. Relative imports are looked up in that map too, so no module
mentions a version. A changed file gets a new address; the others stay cached.

**Handling.** Rapier's raycast vehicle controller does suspension and tyre forces.
`car-physics.js` adds body roll and pitch (`bodyRoll`, `bodyPitch`), hill assist, and slide
control: past `slideLimit` the rear grips again and yaw is damped, so the car recovers.
Only the coupe has `slideLimit: null`, so only it can spin on the handbrake.

**Two drivings.** Standard is the start value: `engine.js` drives the car through its gears, grip follows the weight on each wheel
(`LOAD`), springs hold firmly near their end (`SPRINGS`), a car in the air turns level (`AIR`) and hard hits are felt (`HARM`,
`harmOf`). Classic, the driving until v0.3.6, can be chosen (Settings, Game). `driving-mode.js` alone decides which counts: only the
car of the player has Standard, traffic never. Races and small activities are always Standard, without damage that is felt.
`driveCar` gets the answer as `controls.standard` and can change over in any step; going back to classic sets the springs as they were,
and a burst tyre comes up slowly, so nothing hops. With classic driving the engine runs along for the display and the sound, without
a force of its own. Speed traps count after ten seconds of standard driving (`TRAPS.standard`). Saves from before v0.3.7 have no
`drivingStyle`: they get Standard once, with a message (`settleDriving` in `save/settings.js`).

**World.** `city-plan.js` plans the whole city as plain data, with a random stream per block and
road segment, so load order never changes the result. Chunks build their meshes and colliders
from that plan and free both on unload.

**Detail levels.** Each chunk has three mesh layers: `far` (shells and ground), `mid`
(rooftop and wall relief) and `near` (shopfronts and street clutter). `QUALITY` sets how far
each reaches, and the `DETAIL` shader define. Prefer textures, shaders and instancing to
geometry. Layers build in slices, so a generator must yield between buildings and
between meshes. A finished layer joins the scene one mesh per frame, as each uploads its geometry
when first drawn.
Nothing small may be switched on at once. Details dissolve in the shader before the distance at which they are
hidden (`ranges` in surfaces.js, `FADE_OUT`), and are built `STREAMING.detailMargin` further out and ahead along
the way. Each piece of street furniture carries the distance at which it has shrunk to nothing (`vanish`). A fine
tree turns into the coarse one before they change places (`morph`); the coarse one is made of its cards.
`mid` and `near` meshes are split into quarters of a chunk, each hidden past its own distance;
`fine` holds bars and rungs too thin to cast a shadow or to see from further away.

**Out of view.** `core/view-cone.js` lets props and cars skip what is behind the camera; the lists
are sorted again after a turn of 6 degrees or, for props, a move of 7 m. The cone allows for that
distance in every direction, so nothing in view goes missing in between. Whole chunks outside the
cone are skipped before their props are looked at. The bodies of cars are open below, so they cast their
shadow by the sides turned to the sun (`shadowSide`); by the others light would fall through onto the road. Distant cars cast shadows through a separate mesh that
only the sun sees (`farShadow`).

**Shadows.** One square map, mostly ahead of the camera; `shadow` in `QUALITY` sets its size and reach
per level. It moves by whole shadow texels as seen from the sun, so edges do not crawl. `SHADOWS` holds
what all levels share, in metres: `soft` is the width of the fading edge, and much more than 0.15 washes
out a person's shadow. Ultra's map covers 200 m instead of 112 with finer texels, and there distant trees
cast shadows too. A wider square also needs more depth, so `atmosphere.js` moves the sun further away. It is not drawn while sun or moon give too little light
for a shadow to be seen (`SHADOWS.faint`): at dusk and under storm clouds.

**Street furniture.** `plan-decor.js` places it from its own random streams and gives it no
colliders. `tests/world.test.js` holds fingerprints of the colliders and roads; they must not
change by accident.

**Sky.** `ATMOSPHERE` in `config.js` sets sun, cloud cover and colours;
`world.atmosphere.set({ ... })` changes them live, and light, haze and reflections follow.

**Tone curve.** `world/tone-curve.js` replaces Three.js's `CustomToneMapping`, so every material ends
in our curve without a pass of its own. `exposure`, `saturation` and `shadows` in `ATMOSPHERE` set it,
per weather if needed. Haze is mixed in after the curve, so its colour goes through the same curve in
JavaScript; a test compares the two. New `ShaderMaterial`s need `tonemapping_fragment` before
`colorspace_fragment`; markers use `toneMapped: false`.

**Last pass.** Only on ultra. `ctx.draw()` draws the
picture on every level; draw through it, never with `renderer.render`. On ultra it calls
`render/last-pass.js`: the scene goes into a picture instead of onto the page, still ending in the
curve, sRGB and haze (`isXRRenderTarget` makes Three.js do that), so haze, markers and see-through
things mix as on high. The passes undo the curve (`plainLight`), add contact shade, reflections and bloom to plain
light and apply the curve again. Edges are smooth because the picture has 4 samples a pixel, as the page has on
the other levels. SMAA is not used: it broke thin distant things such as lamp posts. With `ctx.lastPass.effects` all
off the picture is that of high; a test compares them. Numbers are in `ULTRA` in `config.js`. Bloom
(`ULTRA.bloom`) is one wide bell in a quarter-size picture, for lamps, neon and headlamps by night only: its strength is `uNight`,
and by day its two passes are skipped.

**Screen reflections.** Part of the last pass. A material that adds `envColor` calls `MIRROR(share)` beside it.
On ultra (`MIRRORS`, set by `setDetail`) opaque materials then leave 1 minus that share in alpha; elsewhere it
compiles to nothing. Things blended on top reduce the share by themselves, so they need no code. The pass follows a
ray per pixel through the depth picture; where it meets something, it swaps the street picture for what is there, and
a miss changes nothing. It never removes more light than a pixel has: see-through things blend after the curve,
so dark ones take more light than alpha says. Only what is on screen can be reflected, with whatever see-through
things cover it there. The sea and car glass keep their own sky. Never draw ultra's materials straight to the page:
their alpha would let it show through.

**Reflections.** On medium and high, `envColor` in `shader-kit.js` reads one small picture of a
neutral street: sky, a soft roof line, walls and ground. `world/street-picture.js` draws it on the
processor from the colours of the sky, and `atmosphere.set()` has it redrawn when one of them changes.
The sun's glint is added in the shader, only where sky is seen. A material reads the picture if its
`DETAIL` is above 0, so world and car materials both need `setDetail`. Low works the sky out in the shader. The sea has
its own sky. A test compares the shader with the function.

**Fine patterns.** A pattern drawn in a shader has no smaller copies as a texture has, so in the distance it
shimmers unless it gives way to its average. Rules for `surfaces.js`: judge by `fwidth` (metres or pattern per
pixel), not by distance; take `fwidth` before `floor` or `fract`; no bare `step` on anything that can get small;
fade to the average share, not to nothing, so the brightness stays. `soft` in the walls also softens edges and picks
slightly smaller copies of the textures. `tests/shimmer.js` measures it and names the surfaces that shimmer most.

**Crowns.** `CROWNS` in props.js: lumps of many sizes that do not meet everywhere, filled with leaf cards. The light turns across a card (`round`), and the
picture on it thins out into single leaves at a wavy rim, so that no flat disc shows. Leaf cards must stay clear of the bark corner of that picture (`LEAF_UV`).

**Weather on walls.** At the end of `WALLS` in surfaces.js: brown runs and a dark foot, by the height above the street, half as much on painted shop fronts.
The road keeps a second, coarser grain further off, because the fine one becomes one grey there.

**Leaves.** `createFoliageTexture` makes its smaller copies itself, so that each keeps the same area of leaf. With
several samples a pixel, `alphaToCoverage` gives soft outlines. That leaves coverage in alpha, so the material adds
alpha up instead of writing it (`KEEP_ALPHA`).

**Poles.** Lamp posts and signals between the third-person camera and its target fade out
(`props.fadePoles`). The camera never pulls in for them, so their colliders use `COLLISION.pole`.
Fallen poles are skipped.

**Props that move.** `world/prop-behaviour.js` gives every prop type one behaviour: `loose`, `breaks`,
`solid`, `none` or `attached`. Standing props are fixed colliders built with their chunk. Each step,
`world/prop-bodies.js` looks ahead of every awake car and swaps a prop for a pooled moving body before
the car touches it; a prop that is still fixed would stop the car. A moving prop frees the standing
ones it runs into. Wheels and cameras ignore the `LOOSE` group, and cars pass over whatever is under
their bodywork. A car touches a pole too briefly to tip it, so a pole that breaks off is given the start
of its fall, clear of its own arm; one that comes to rest upright is tipped again. Props stay where they fall until
their chunk's colliders unload. Never call `sleep()` on one: next to something awake, Rapier then lets it sink through the ground.

**Characters.** `createCharacter(look)` returns one skinned mesh in one draw call. Looks differ
by hair, build, sleeves and palette; geometry is shared. States are lists of joint angles that
blend. Entering a car switches control at once and the animation catches up; only the
throttle waits.

**Streaming.** Meshes and colliders load separately. Meshes follow the view distance.
Colliders load near the player and along the velocity: the next second of travel is built
at once, four seconds ahead is queued. Cars get a pooled body only while the ground under
them is solid.

**Recovery.** Rules live in `player/safety.js`:

| Situation | Result |
|---|---|
| Falls through the world | Player to the last safe spot, car to the nearest road |
| Water deeper than 1.3 m on foot | Back to the last safe spot |
| Car in deep water | Engine floods, then car and driver return to the nearest road |
| R while driving | Car upright in place; again within 3 s, nearest road |
| Map edge | Ridge on land plus an invisible wall at 500 m, with a message |

**Health and stamina.** Both are components on the player entity (`player/health.js`,
`player/stamina.js`); numbers are in `config.js`. `player/vitals.js` watches for impacts after each
physics step. A crash is speed lost along the direction of travel within six steps, charged once; a
fall is judged by the distance really moved in the last step in the air. When `placements` on the
player or the car changes, both start afresh, so resets and teleports never hurt. At zero health the
race stops, keys are ignored, the screen goes dark and the player wakes at the start spot.
Scripted drives set `health.least = 1`, so they cannot be knocked out.

**Streets.** `street-plan.js` starts from a warped grid with a straight core, then bends the shore road, shifts rows into
T-junctions, removes streets, and adds a long slanting avenue, a roundabout and dead ends. A plan that breaks a rule
(kerbs that do not meet, a bend that is too sharp, a street nobody can reach) is thrown away and the next attempt of
the same seed is tried. A segment is a line of points with lengths; ask `pointAlong`, `closestOn` and `nearestRoad`, and never
assume that a street runs north or east. Blocks are polygons, cut into convex pieces by `world/block-shapes.js`;
`blockAt` says which one a spot is on. Buildings are convex quads facing their street (`tier.quad`).
`tests/layout.test.js` checks ten seeds. Whoever changes the streets on purpose raises `LAYOUT_VERSION`, and renews
the fingerprints only once those checks pass.

**The same city in every browser.** Browsers may differ in the last digit of `Math.sin`, `atan2`, `hypot`, `pow` and the like, and one
digit can decide between two houses. Everything that decides a city uses `core/exact-math.js` instead, which is built from `+ - * /` and
`Math.sqrt` only. Where two streets, lanes or places are equally good, `exact.clearlyLess` lets the first one win. Between equal sides of a
plot or a block the exact result decides; it is the same everywhere, but a change to the order of a sum there can move houses, and
the fingerprints will say so. `tests/exact.test.js` builds forty cities with the browser's own maths disturbed, and reads the source for
functions that are not allowed. `CONTENT_VERSION` in `world/city-plan.js` counts changes to buildings, props and places; only the
small activities depend on it.

**Input.** Gameplay asks `input` for named actions. An action has a strength from 0 to 1, so sticks, triggers and touch can be pushed
partly (`push(source, action, strength)`); keys count as 1. `input.source` is what the player used last: `keys`, `pad` or `touch`, and
`input.label(action)` is what a prompt calls it. `input/bindings.js` knows every key and button, their names and what the player changed
(`settings.keys`, `settings.pad`, only the differences); a key that is taken changes places. `ui/keys-menu.js` has the two pages for it. `input/gamepad.js` is read once a frame, before the fixed steps and also while paused,
because it moves the focus in the menu too. Start and go on with `ctx.play()`, stop with `ctx.stopPlay()`: only they know about the mouse.

**Comfort.** `ui/comfort.js` turns the settings for motion and sizes into `ctx.comfort.calm` and two CSS values, `--text` and `--hud`. Anything new that
moves the picture by itself must ask `ctx.comfort.calm`; `auto` follows the computer's own setting for less motion.

**Phones.** `start.js` decides once whether this is a phone or tablet: touch, and nothing precise to point with. That becomes `ctx.phone`: the
level `phone` below low, 30 frames a second, no single settings, and never high or ultra, also not through the address or an old save.
`input/touch.js` draws the controls and shows them while `input.source` is `touch`, so a laptop with a touch screen gets them at the
first touch and loses them at the first key. Every finger is followed by its `pointerId`; pausing lets go of all. Upright, a note asks to
turn the phone. A device that stays under 20 frames a second on the lowest level is told so once.

**Challenge links and the ghost.** `activities/challenge.js` writes and reads `?seed=7&race=coupe-83400-2-1`: car, milliseconds, layout and
handling version. The link comes from a stranger, so whatever does not fit exactly is ignored; one from another version only says so.
`activities/ghost.js` records the race ten times a second and shows the own best run with the same city, car and versions as a see-through
car without a body. `activities/ghost-path.js` holds the format (seven 16-bit numbers a sample, about 45 kB for four minutes), and
`save/ghosts.js` keeps the last twelve, of races up to 15 minutes (`LONGEST_GHOST`), under `open-world:ghosts`, apart from the save; when storage is full the oldest go. A ghost is shown
only when its time equals the stored best time. A small activity is `?seed=7&run=smash-23-2-1-1`, with `CONTENT_VERSION` last. It is not in the link: 32,000 characters are too many for a chat.

**Places and street life.** `choosePlaces` in `plan-blocks.js` gives every city one park, one square and one car park
(`block.place`); a large block is shared with houses. Some blocks have an alley (`block.alley`), open for a car from street to
street. `plan-places.js` puts in what stands there, and the tables and boards outside shops. The shapes are in `street-life.js`,
one instanced mesh each, tinted per instance, with a simpler one at mid distance. The single setting "Street life"
(`life` in `QUALITY`) is the share that is still drawn beyond `PROPS_NEAR`; closer by everything is drawn, because it is solid.

**Lane graph.** Built once for the whole map, independent of chunks, with no Three.js
dependency. Nodes are lane endpoints; directed edges are lanes or junction turns with
length, speed limit and road id. Traffic drives on the right. Minimap, parking and race
routes read it now; traffic and police AI will use it later.

**Maps.** `drawCity` draws the city once to a canvas; the maps only move, turn and scale it.
`ctx.locations` is plain data, `{ id, type, name, x, z }`, planned in `world/locations.js` from
the shops and landmarks that already exist. They are markers only until v0.7. Routes use
`findPath` on a copy of the lane graph with lane changes added (`createRouteGraph`), and are
planned again only when the player leaves the route.

**Race.** One loop per seed. The car that started must pass each checkpoint in order. R costs
time only. Best times are under `races[rules][seed][car]` in
the save, where rules is `LAYOUT_VERSION.HANDLING_VERSION`: times from other streets or other handling are kept, never compared.

**Screens.** The menu, the city map and play exclude each other. `ctx.pause`, `ctx.resume`,
`ctx.openMap` and `ctx.closeMap` are the only ways between them. A map opened from a menu leads back to it.
The menu (`ui/menu.js`) has two faces, `main` and `pause`, over the same pages; `ctx.toStart` shows the first, also in
the middle of a game, which waits. Behind it `menu-camera.js` moves the camera; on low it stands still. While loading, the
same panel shows `media/start.webp`, a picture of our own game. Esc goes back one page. The arrow keys use `moveFocus`,
which treats everything inside a `data-row` as one step; a gamepad can call it too.

**Lettering.** Barlow and Barlow Condensed, in `fonts/`, cut down by `tools/make_font.py`. A character that is missing
there falls back to a system font: add it to `CHARACTERS` and run the script on the original files again.

**Single settings.** `core/single-settings.js` lays the player's picks (`settings.graphics`) over the level, and
`ctx.quality` is the result: read that, never `QUALITY[ctx.qualityName]`. Each pick takes one part of another level.
Picking a level clears them, a level in the address ignores them. `edges` is fixed when the page loads, so it asks for a reload.

**Quality.** On `auto` the game starts at medium and steps down, and says so, when frames stay over 20 ms on average
for 4 s, or 1.2 times what the frame limit gives a frame if that is longer (`AUTO_QUALITY`). It also acts on earlier
signs, judged second by second, when 4 seconds in a row show one: a tenth of the frames late, or 3% late while the graphics
chip needs 90% of a frame's time. GPU time alone is never enough: on battery the chip slows down until it just keeps up,
and reads a full frame at a steady 60 fps. It waits while late frames are getting fewer. GPU time counts
only where the browser reports it. Not counted: the first 5 s after a change, frames right after a piece of city was
built, and gaps over a quarter of a second (hidden window). On ultra the
same watch only suggests a limit of 30, once ever (`limitSuggested` in the save). A level the player picks is never
changed. `?quality=` wins for one visit and is not saved.

Edges are smoothed by 4 samples a pixel on every level: the page's own on low, medium and high, those of the last pass on
ultra. The page's are fixed when it loads, so a change to or from ultra needs a reload (`core/reload.js`), which the menu
asks about. F2 (which leaves out ultra) and `auto` never ask. A picked level or limit is saved and its
parameter taken out of the address, which would win on the next load; if the browser stores nothing, the
address keeps the choice instead. Only settings and best times survive a reload.

**Warm-up.** The end of the loading bar (`warmUp` in `main.js`) compiles every shader of the level in use, then draws
two frames the normal way and waits for the graphics chip. That sends textures, meshes and shadows, so the first frame
of play has nothing left to do. A shader depends on where it draws to, so ultra compiles through `lastPass.compile()`.
Things that show up later need no new shader if their material is in the scene from the start, hidden or not.

**Picture size.** `core/pixel-ratio.js`. Low draws 0.8 pixels for each CSS pixel. Medium draws up to 1.25, so a screen
scaled to 125% gets its full size, but only as far as the picture stays within 1920x1080; a window larger than that
keeps a ratio of 1. High and ultra draw up to 1.5. `?size=` ignores all of this.

**Frame limit.** `core/frame-limit.js` is asked at every screen refresh, before anything else runs. A
refresh without a picture costs nothing, and physics gets its time with the next one, so it stays at
60 Hz. The rate is a whole share of the screen's, measured all the time: 30 is every second refresh at
60 Hz, every fifth at 144 Hz. Order: `?limit=screen|60|30` for one visit, the saved choice, `frameLimit`
of the level in `QUALITY`, no limit. `bench=1` ignores the saved choice.

**Day and night.** `ctx.clock` (`core/clock.js`) counts the minutes of the day in fixed steps, so it stops with the game. A
day lasts 24 minutes, or what the player sets. `world/daylight.js` holds a few skies by the hour and blends between them; the world
hands the result to `atmosphere.follow` four times a second. The daytime sky is `ATMOSPHERE`, and benchmarks stand still in it.
There is one light with shadows: the sun, and from 20:18 to 5:42 the moon. They change places while neither gives light.
`uNight` in `shader-kit.js` goes from 0 by day to 1; `uWindows` is the share of lit windows.

**Clock tower.** One on the market square of every city, `plan.clockTower`. `world/clock-tower.js` plans its walls as structures of
the chunk; dials and hands are two draw calls of their own, and the hands move when the time on screen does.

**Weather.** `ctx.weather` (`core/weather.js`) goes from one kind to the next (`WEATHER` in config.js) and blends each part of it
over 45 seconds; the ground gets wet and dries by itself, more slowly. It knows nothing of pictures: `underWeather` in
`daylight.js` changes the sky of the hour, `uWet` and `uRain` make streets dark, mirroring and full of rings in `surfaces.js`,
`world/rain.js` draws the drops as lines in a box that travels with the camera, `vehicles/wipers.js` moves the wipers of the player's car,
and the bed `rain` and the sound `thunder` are in `audio/`. `wetGrip` in handling.js is the grip on wet streets; loose ground
keeps `looseGrip`. In a race streets count as dry, and wet grip comes back over 4 seconds after it (`wetFelt` in vehicles.js).
Thunder has loudness limits of its own in `tests/ambience.test.js`: a near one lies between a footstep and a crash. `cloudy` is the usual sky, unchanged; benchmarks and driving checks stand still in it.
Lamps mirrored in the ground know nothing of walls. Pavements keep a faint sheen on dry nights. Asphalt film and pools disappear as the road dries. Ultra mirrors at most
`mirror.nightMost` of each colour at night: lamps are added after the tone curve, and taken back to plain light their red alone would grow.

**Car bodies.** `vehicles/car-body.js` describes a body as a skin: an outline seen from above, and for every height how far the panel lies inside it. `STYLES`
holds what makes each type look different; sizes, wheels and colliders stay in `BODIES`. Lamps, seams, grilles and the swinging door are laid on that skin (`patch`, `strip`,
`side`), so they follow any change of shape. `car-parts.js` adds them, the deck of the tow truck and the wheels, one kind of rim for each type. Three meshes by distance:
full detail within the reach of the level, `far` up to 110 m, `low` beyond and for shadows. `tests/cars.test.js` holds the limits.

**Field of view.** The setting `fov` counts degrees up and down. The distances in `CAMERA` are for 68; `standBack` moves the camera back for a narrower view, so
people and cars keep their size. From the player's own eyes it is at least `CAMERA.first`, and at top speed `CAMERA.fast` more.

**Photographed surfaces.** Two array textures, colours and relief (normal in red and green, roughness in blue), hold eleven surfaces, a layer for each; the
sizes by level are in `PHOTOS` in config.js. `tools/make-surfaces.py` makes them. Colours are divided by their average, so the plan's colour of a wall
still decides. They load after the start through `KTX2Loader`, one layer a frame goes to the graphics chip, then they fade in over 0.8 s. Asphalt, soil and grass
are read small near the camera and large further off to hide the repeat, each slab of pavement shows another piece, relief ends at 20 m, and below ultra at night, everything at 90 m. Ultra draws walls and ground with
`MeshStandardMaterial` and that roughness. `core/assets.js` adds the version from index.html to the address of a file in `assets/`.

**People.** `tools/make-people.py` turns figures and movement from Microsoft Rocketbox into four kinds of file in `assets/people/`:
`people.bin` (nine people, each with three meshes), `motion.bin` (clips at 15 pictures a second, as turns of 23 joints), and colours and relief
as array textures with a layer for each person. `PEOPLE.player` in config.js says who the player is, `inhabitants` in
`worlds/port-calder.js` who walks the streets: changing one is one word there. The person made by code (`rig.js`, `body.js`, `pose.js`) shows until the files are there, and stays when they never come. Both have the same joints.
`character.js` blends the two gaits nearest to the speed, at the pace that keeps the feet on the ground, and adds what no clip holds: leaning,
looking around, breath, jumps, and feet that stand on kerbs. Everything that touches a car is reached for with `reach` in `reach.js`, in the car's own frame, from the
places `car-models.js` gives (`doorPoint`, `wheelPoint`, `cabinFloor`). Without room beside the car for a door, `boarding.js` goes in without opening it.

**Rain cover.** `world/cover.js` draws the roofs, awnings and bridges near the camera from above into a small depth picture, only when it rains and only
after 8 m of driving or a change of chunks. Drops and splashes stop at that height, so it is dry under a roof. Phones have none.

**In the air.** `world/particles.js` draws every puff, drop and leaf in one draw call from one pool; the oldest gives way. Kinds are data (`PARTICLES` in
config.js). `vehicles/tyre-effects.js` throws up spray, smoke and dust from the tyres of the player's car, `world/drift.js` lets mist, leaves
and paper drift by. Colours are lit by the hour and by street lamps, never plain.

**Light in the haze.** `world/lamp-cones.js`: cones under street lamps and before headlamps, in fog and rain at night, on medium and up. They have a light of their own (`lamp.air`), not the light on the ground. `world/neon.js`: signs
of the plan's shops, one draw call, with a glow in the picture of the lamps. Ultra has shafts of sunlight in `render/last-pass.js`. A planar
reflection was timed on ultra (the scene once more at half size): 1.6 ms, above the 16 ms aim together with the rest, so there is none.

**World rules.** `worlds/world.js` names the world being played, `worlds/port-calder.js` holds its gravity, grip, sky, weather, hour, vehicles and
hazards. Values that belong to a place go there, values of the game stay in config.js. There is one world so far.

**Tower bell.** `audio/tower-bell.js` strikes the hour of `ctx.clock`, once for each hour on the dial.

**Outer roads.** Kerb, pavement, worn yards and cracks outside the city are drawn by the ground shader (`VERGE` in `config.js`, `uRoads` and `uYards`
in `surfaces.js`), level with the ground and without colliders; `underfoot.js` answers `pavement` there. Grass at the foot of fences belongs to the wire material.

**Lamps.** No lamp is a light source. `world/city-lights.js` adds up the pools of all street lamps in a picture of the ground seen
from above, 512 m wide, and draws it again every 24 m. `nightLight` in `shader-kit.js` reads it for every material made with
`extend()`, and works out the headlamps of the player's car there too. The lamps themselves are glowing points in one draw
call; `vehicles/car-lights.js` adds those of the car. A lamp that is knocked over goes out. The light has no shadows: it also
reaches behind walls.
Lamps over the front doors of homes (`doorLamps` in `world/shop-fronts.js`, `CITY_LIGHTS.door`) are painted into the same picture;
the wall shader lights the door and the stone around it. By night haze begins nearer (`NIGHT_HAZE` in `world/atmosphere.js`).

**Ground marks.** `world/ground-marks.js`: rubber where the tyres of the player's car slide on hard ground, tracks and footprints on
sand, soil and grass. One mesh with a ring of 1600 quads: the oldest is overwritten, and each fades after two minutes. The end of a line
follows its wheel at every step; only the quads that changed are sent to the graphics chip.

**Damage.** `vehicles/damage.js`. With standard driving it also changes how the car drives (`harmOf`). `vehicle_collided` says where a car was
hit (`point`); `takeHit` keeps for each side how hard it was hit in all, and from that follow cracked and missing
panes and dark lamps. `car-wrecks.js` lends a dented car meshes of its own, with more points than the shared ones, and pushes
them in around the hit. There are six; the car damaged longest ago becomes whole when a seventh is needed. A second R
and returning a car home repair it; a car of the player only so far that it drives (`makeDrivable`), and the rest costs money in the garage (`repairPrice`). A broken lamp is dim, never dark (`lampLeft`). Everything about a hit happens in its physics step, except the bending of the bodywork: `update()` does
one car in each drawn frame, as one takes 3 to 5 ms and a late frame has up to five steps.

**Broken hydrants.** `world/water-jets.js` answers `prop_hit` with a jet of drops from the shared particles, at most
three at once, each running dry after a while.

**Vibration and button hints.** `input/rumble.js` turns crashes, falls and knocked props into the two motors of a gamepad,
if the browser offers them. `ui/button-hints.js` shows what the buttons do while a gamepad is in use.

**Motion blur.** Part of the last pass, so on ultra only, and off unless picked. Each point is smeared along the way the camera
moved since the last picture. The player's car is kept sharp. A jump of the camera is a cut and leaves no smear.

**Small activities.** `activities/side-runs.js`: a delivery round against the clock, and breaking as many props as possible in a
minute. `planRuns` places them by the seed. Never together with the race, always with dry grip, so results stay
comparable. Best results are in the save under `runs`, challenge links use `?run=`.
Slides, the tow job and the taxi rides come from `planMoreRuns`, which runs after everything older so that nothing moves.
`RUN_KINDS` says for each kind what is counted, which way is better and which car it needs; a new kind there is kept by the save, its file,
links and the results page without more code. The four speed traps are kinds without a start: `speed-traps.js` measures
the player's car as it crosses their line. The tow job ends only with the marked car on the hook in the yard; a car put elsewhere by the game ends it.

**Race courses.** `planCourses` gives `loop` (the first course, never changed), `short` and `harbour`. The new two may change lanes
(`createRouteGraph`). `race.course` is the one whose start the player was at last. Times and ghosts are kept under the car, with
the course in front on every course but the first: `short-coupe` (`recordKey`).

**Leaving the car.** `activities/left-car.js`: an activity that belongs to a car gives a minute to come back to it.

**Hidden things and photo tasks.** `activities/finds.js`. Tin boats lie behind props that stand off the street, checked against walls, roads, water and
other props. A photo task is done when its place is in the picture, near enough, with nothing solid in front. Both are in the save under `found`: each boat by its place (`boatId`), so one that moves is new and the others stay found, and photo tasks by the city; two
tabs add up.

**Harbour, quay and skyline.** `plan-harbour.js` lines the harbour road with halls, wire fences, containers and cranes of real beams, of which
only the legs are solid. `plan-waterfront.js` puts a row of shops on the northern half of the boardwalk, with water beside it. `skyline.js` draws hills, sheds,
cranes and far blocks in the haze: one mesh, out of reach. `shore-gulls.js` holds nine gulls that walk, peck and fly off.

**Falls and feet.** `fallPose` in `pose.js` lets the knees give way first. Near the camera a planted foot is held where it
touched the ground until it lifts (`BODY.hold`).

**Photo mode.** `camera/photo-mode.js`. The loop is paused but `input.enabled` stays true, so keys, sticks and touch move the camera
with the actions they have in play. A ball is swept along each direction, so the camera stops at walls, cars and the ground, and it stays
within 14 m of the player. The picture is the canvas, read right after drawing it; it has the size the game is drawn at.

**Save.** One localStorage key, `open-world:save`, holding `{ version, ... }`. Handle
missing, corrupt and blocked storage without crashing. `upgradeSave` brings an older version up to date, from the browser and
from a file; version 1 (up to v0.1.3) kept best times without rules, which become `1.1`. The menu writes the save to a file and reads one
back: `readSaveFile` checks the whole file and copies only known parts, the player confirms, then the page
reloads. A file from a newer version is refused. A version 1 save is copied to `open-world:save-v1` before it is converted, a save from a newer
version is never written over, and nothing is stored after a save was replaced from a file. `core/visit.js`: a time or weather in the
address wins for one visit and does not reach the save.

Several tabs share the save. `set` works out what this tab changed, reads what is stored at that moment and changes only that: of two best
results the better one stays, and each setting has the value it was given last. Ghosts go the same way, so a ghost always belongs to the best
time that is kept. A loaded file leaves a mark (`loaded`); a tab that finds another mark than its own writes nothing more and asks for a reload.
What could not be stored is said once, at the finish. Times are rounded to thousandths before anything compares them (`roundTime`).

**Esc.** With the mouse captured the browser keeps the key and the game pauses because the mouse is free; without it `ui/escape.js` pauses.

**Sound.** Every sound is data in `audio/sounds.js`: layers of noise, ringing modes and grains.
A worker (`sound-worker.js`), started before anything else, computes them while the city is built, with a fixed seed, so they are the
same on every start; `make-sounds.js` collects them, or makes them itself where no worker runs.
A voice goes through its own low-pass, level and pan to a bus (effects or ambience), then a gate that closes
for a pause, the map and a hidden tab, the limiter, and the volume. All fades run on the audio
clock. In first person inside a car, one low-pass in front of the limiter makes everything duller
(`setInside`). The mixer has 32 voices: when all are busy, a new sound takes the quietest one or is dropped.
Each sound has a `gap`, the least time before it plays again; only a clearly harder one may break it.
Strength, 0 to 1, sets level, brightness and pitch together. The audio context starts on the first
click on Play, and without audio everything else runs as usual. `mixer.js` knows nothing of the game,
so `tests/sounds/` plays through the same code. How loud a sound is to the ear is measured by
`tests/loudness.js`; the audio tests keep the order of steps, landings and hits, also without bass.

**Music.** `audio/music-pieces.js` holds the notes, two versions of each piece; `music-synth.js` turns them into sound in a worker
(`music-worker.js`), one piece at a time and only shortly before it is heard, at half the samples on phones. `music.js` decides: a piece
in the start menu, another in the city from evening to early morning, once through and then minutes of quiet. A pause or photo mode holds it
where it is, a race, a small activity, a knockout or fast driving fades it out. It joins at the limiter, past the cabin and the gate.

Sounds without an end are loops: `loop-synth.js` makes them so that the end leads into the start, and
`mixer.createLoops` plays a group of them outside the 32 voices. Every frame `set` gives level, speed and
brightness, and the audio clock follows smoothly. An engine is three engine speeds, each pulling and
coasting; all six hold the same number of cycles and start together, so they stay in step and blend
without beating. With classic driving `engine.js` invents engine speed and gears from the car's speed and throttle, only for
the ear; it keeps a gear for a while before going back on a change, so a speed held by touching the key
does not make it hunt. `car-sounds.js` plays engine, tyres and wind for the car the player sits in and for no other.
It reads `throttle`, `slip`, `pace`, `locked`, `loose` and `grounded` from the car body, which `driveCar`
writes and never reads. `doors.js` hears what the climbing animation counts, so it knows no times.
A collision reports every physics step while it lasts;
`impacts.js` makes one sound of it. A loose prop that stops falling sends `prop_landed`, at most five times
a second, and plays the sound of its material again, softer. `underfoot.js` answers from the plan, not from meshes, and
`tests/world.test.js` compares it with what is drawn: change it together with the ground.

Ambience has two parts. `places.js` says how much of each place is around a point: city, waves, boardwalk,
wasteland and industry, without hard edges. `beds.js` follows that over a few seconds and plays two or three
loops for each place. The loops are plain hiss and hum of unequal length; every swell, such as a wave, is
made while playing, so nothing comes back in time. `around.js` starts single sounds at uneven intervals from
where they belong: gulls over the water, a horn at sea, a siren in the streets, a yard in the industrial
strip, and the signs and vents that stand in the plan. Such a sound may carry further than others (`near`,
`far` in `sounds.js`). `tests/ambience.test.js` keeps the beds 7.5 dB and single sounds 2 dB below a walking step.

Clicks and race signals (`signals.js`) use a third bus that goes round the cabin, the limiter and the gate of
the pause, so the menu can click while the city is silent. They follow the volume and effects sliders. Sounds
without highs are kept at half the samples (`coarse`), to stay below 20 MB.

**Traffic.** `roads/junction-rules.js` knows the lamps, which ways across a junction touch, and who gives way; `signals` is one clock for the
lamps that are drawn, for drivers and for people who cross. `traffic/routes.js` finds the way from street to street, `way.js` turns it into one line with
steps to the side (a lane change, a parking space, round something in the way), and `traffic.js` drives cars along it. A driver decides ten times a second:
how fast for the bend, what is ahead in its corridor, whether it may cross, when to sound the horn, when to go round what does not move. Within
68 m of the player a car has a body that follows its line, further away only a place. A car that is hit stops, and drives on after a while. It belongs to the
player once they take it. Cars come and go only where `world/sight.js` says that nobody can see it.
Cars that wait for each other in a ring (`ringOf`) first let one creep past, always with a little air between them. When that does not help, the last
one backs up, and whoever stands close behind it does so first.
How many there are is `quality.crowd` (`TRAFFIC` in `config.js` has the share for each hour). Races close their streets (`traffic.close`), small activities
ask for an empty city (`traffic.empty`). Anything else drivers should see goes in with `traffic.addOther`. `?crowd=off` leaves traffic and people out, and so does `bench=1` without
`load=1`. With `?debug=1`, F4 writes over every car what it does and why.

**Earning and owning** (v0.4.5). `owning/ledger.js` keeps money and cars in the save under `owning`, the same in every city. Money also goes down, so "the better result
wins" would be wrong: each visit keeps its own totals earned and spent, which only it changes, and the money is their sum. `save.join` puts what this visit did on top of what is stored, as often as
needed with the same result. Visits without a change for two days are added up; a tab that wakes up later finds itself on the list `folded` and goes on with a new visit. For a car the newest word counts,
and one that was given away leaves a mark. `owning/earning.js` pays for what the events tell: in full for the first finish of each kind, in three cities at most, well for a new best, little for the rest,
and less each time on the same day.

Whatever costs money or takes a place goes through `spend`, `buy`, `work` or `giveUp`, which answer later (`await` them): one step across all tabs, under a lock of the browser, with money and places asked for inside it. Then it
is read again: where there are no locks and two tabs paid at the same instant, both see the two payments (`deals`, kept for a minute) and the later one takes its own back. A save that holds less than nothing begins again with nothing.

**Garage** (v0.4.5). `owning/garage.js` takes in a car that stops at the kerb of the auto parts shop, or somebody on foot with the key for doors. The room (`owning/room.js`) is one mesh and a few
colliders far below the shop, so the streets above stay loaded and nothing in the city changes. Layers of Three.js keep the two apart: the camera sees `INDOORS` or the city, and only cars, the player and
the light are on both. The light is that of noon at any hour (`world.setIndoors`). `main.js` hands the fixed step to `garage.step` while the player is inside. Cars that come in are only shown there: their
bodies stay in the street, with whatever is on the hook, and the pictures go back to them on leaving. The Haul Job starts at the same kerb, so a lone tow truck gets the job at its start and the garage beside it.

**Own cars** (v0.4.5). `owning/owned-cars.js` gives each car of the ledger an entity of its own (`vehicle.owned` is its key), made when it is first needed and kept out of sight while it waits.
In the garage they stand in the bays, to be looked at only; one that is driven out gets a body like any other car. Its colour and condition go into the save every `OWNING.look` seconds, when it comes
back, and when the page closes. `wearOf` and `damage.restore` turn damage into the few numbers of the save and back, so dents come back on the same side but not to the centimetre. Buying papers leaves the
city its own car: one of the traffic goes back to it, a parked one to its place. There is room for `OWNING.places`, and for one more with each place that is bought (`OWNING.more`, `ledger.addPlace`; a claim `place:0:n`), where the room has a barrier until then. The wrecks with dents (`DAMAGE.cars`) take room from the player's cars last. A new visit begins with all of them in the garage. One is out at a time: taking out another brings it home, and so does leaving it far behind for a while (`OWNING.left`).
The same car may be out in several tabs. Each writes only what changed there since it last read or wrote, colour and condition each by itself, and takes over what is newer; paid work (`paid` on the car) is never undone by an older tab.
`ui/cars-menu.js` is the page about all of them, opened in the garage at the bench or the desk: also those without a bay, should a save hold more than there is room for. There they are repaired and painted: `PALETTE` in `car-models.js` has the colours for each type. With the setting `freeGarage` nothing there costs money; a car whose papers were free is marked `free` and pays nothing back, or it would be a source of money. The small goals (`goals.js`) pay once for each player; what the save shows as done counts from the first start, and at most one is suggested at a time. The setting `startMoney` pays `OWNING.start` once for each player (`giveStart`).

**New vehicles** (v0.4.6). Everything that goes by type reads one table for it (`BODIES`, `HANDLING`, `STYLES`, names, prices, sounds); `like` borrows the tables of another type, and `tests/types.test.js` finds a missing entry.
What stands parked beside the old four comes from `WORLD.rare`, `WORLD.specials` and `WORLD.bike`, each drawn from a random stream of its own, so every other car stays where it was. `vehicles/extras.js` gives the key `car_extra` to
whatever the driven vehicle can do: `ride-height.js` (estate), `fire-engine.js`, `ice-cream-van.js`, `street-sweeper.js`, `buggy-jumps.js`. The motorbike has geometry of its own (`bike-body.js`) and four wheels in the physics, in pairs in one place;
`bike-balance.js` leans it by the angle of its front wheel, and `player/fall.js` throws the rider off in a crash.
There is one of each special in a city. `owning/deeds.js` opens its papers after a deed, whose steps are claims with a name each (`did:seed:type-step`), so tabs add up, nothing counts twice and a reload loses none.
While the player owns one, the city's own is away (`ownedCars.onlyOne`, `vehicle.away`); the tow truck is no special, as the Haul Job needs the city's.

**Police** (v0.4). `police/police.js` goes through six phases: clear, report (somebody is on the phone), chase (a police car sees the player),
search (they know where the player was), cooling (the level falls step by step) and arrest. `PHASES` says what may follow what; `end` ends everything at once.
It moves on in `fixedUpdate` only, so it stands still with the game. `police/witnesses.js` listens to what happens: a police car that sees a crime knows at once, somebody in the street has to be near, have a free view and stay on
the phone until the call is through (`react: 'call'`); fear, a fall or leaving ends it. `police/patrols.js` has their cars: the type `patrol`, a saloon with its own paint (`vehicles/car-livery.js`), made last so that other cars
keep their numbers, and taken into the traffic in place of others (`traffic.setPatrols`). `vehicle.siren` starts the siren (`audio/siren.js`) and the roof lights, which change at most twice a second.
`police/chase.js` sends them after the player: far off along the lanes (`traffic.setUrgent`; the others make way for a siren), within 60 m by eye (`traffic.pursue`, state `hunt`), with
standard driving. All it knows of the player goes through `watch` and `police.lastSeen`; never read the player's place anywhere else in it. `police/roadblock.js` puts two cars across a street from level 4. `police/foot.js` sends one or two officers on foot (drawn by `police/figure.js`) after a player whom no car can reach: slower than a sprint, along the way where the player was seen, and back to their car, which waits (`car.halt`); they add their eyes to `watch`. Past people, on the pavement too, police cars slow down (`care` in `chase.js`), and people jump aside for a siren and wait at the kerb. `ui/wanted-view.js` shows the level as five badges with one word. The level comes from points for each crime (`POLICE` in `config.js`), kept in `police/wanted.js`.
Getting away: `police.area` is the circle in which they look, drawn on both maps; it shrinks, and time passes twice as fast for a player outside it. A change of car or colour that nobody saw is not known to them (`watch`), and somebody
who does not move is seen from less far. `police/respray.js` paints the car at the auto parts shop. `police/arrest.js` catches who stands still for three seconds beside a police car or an officer on foot, and `police/officer.js` draws the officer who gets out; the player then stands before the
offices, and it has cost a small part of the money (`OWNING.arrest`). `police/duty.js` says when there are police at all. `police/advice.js` explains the first call, chase and search, once for each player (`told` in the save). Every observation carries the time when it was made (`police.now`): an older one raises the level and changes nothing else. Whoever keeps knowledge of a crime apart drops it through `police.whenEnded`. A car that crashed, or stood across the street, finds back into a lane or leaves once nobody looks (`recover`, `comeRound`). `?bench=1&load=1&chase=1` times a full chase.

**People in the street.** `walkers/pavements.js` makes a line along every pavement and one along the boardwalk, joined at the crossings and by straight ways past the houses; `CROWD.beside`: of those who appear, half do so in the street the player is in; `places.js` lists real benches, tables, shop
windows, stalls and bus stops beside them. `walkers.js` is data only: each person has a role (`CROWD.roles`), picks a place that suits the hour, the weather
and the role, walks there, waits for the light or for a gap, does what one does there and goes on. Eight times a second one looks a few metres ahead and picks the
side of the pavement with most room. Some walk in pairs: the second keeps beside the first. How many are out is `outAt` times `quality.crowd.people`;
they come and go out of sight, like cars. On a crossing they are in `traffic.others`, and so is the player on foot, so drivers brake.
`look.js` gives each a character, made when first needed and kept, with the clothes in one of a few tints, and draws umbrellas and phones. Close to the player people are solid for the player only.

**Tow truck.** `WORLD.workhorse` takes the kerb place nearest to the start that is not along the race. `vehicles/towing.js` offers the nearest car end behind the boom,
and joins it with a Rapier rope joint, made anew at each step while the winch winds. Wound in all the way, a ball joint takes over and
holds that end under the tip, so the car follows like a trailer without swinging. The towed car gets controls of its own (`setDriver`): it rolls,
and turns its front wheels to the cable. The joint goes when either car is set somewhere by hand, driven by the player, or loses its ground.
Cars with somebody at the wheel cannot be hooked. Its engine is the recording of the off-roader (`recording` in `audio/spec.js`), as the sounds are near their limit.

**Reactions and falls.** `walkers/reactions.js` listens to events with a place (horn, near miss, crash, theft, somebody hit) and lets everybody near enough
answer after a moment: `answer()` picks look, step back, shout, flee, film or help from the temperament, the distance and how wary they already are, which fades in
`REACT.forget` seconds. Somebody in the way of the player's car jumps aside, or not in time: then they fall, lie, sit up and get up, and badly hurt ones stay sitting until helped.
At most `REACT.fall.most` lie at once, the rest are only pushed. Taking a car that somebody drives puts the driver on the ground beside it (`driver_pulled_out`) and lets a passenger run.

## The motorboat (0.5.5)

`src/boats/` holds it, and the bay around it. `boats.js` owns the body, the boarding, the papers, the wear and the place it was left in;
`hull.js` is what the water does to it in one fixed step; `boat-spec.js` has every figure.

- **Waves.** `world/sea-waves.js` gives the height of the water to the physics (`waveHeight`) and to the shader (`WAVES_GLSL`), from one set of
  numbers. They are low near the beach and grow towards the open bay and with the weather. Near the camera the sea is a grid that really
  moves, and flattens out between 70 and 115 m.
- **Hull.** Five points are carried by the water under each. The rudder needs water flowing past it. The boat rights itself from any angle;
  after four seconds on its back on a beach it is set afloat as with R.
- **Aboard.** `player.state.aboard` is true and `vehicleId` stays null. Whoever climbs out at sea can swim beside it for 25 seconds, and is
  then brought back to the last dry place.
- **Other boats.** Three of them follow closed lines (`other-boats.js`), slow down for whatever lies ahead, and cannot be taken.
- **Bay Run.** One of the small activities (`RUN_KINDS.bay`), with its ghost kept among those of the races under the name `motorboat`.
- **Owning.** Its papers are the claim `deed:0:motorboat` in the ledger. Only then the save keeps `boat: { wear, at: { [seed]: [x, z, yaw] } }`.
- **Edge.** The bay is open to x = -1350. The far shore stands behind that.

## Atmosphere (0.5.2)

The fog chunks installed with the tone curve use radial distance, increasing it slightly near the ground.
`AIR_GLSL` adds the same display-space tint to the dome, skyline and fog colour. The horizontal
sun vector fades with weather and night. `underWeather` extends the warm light at low sun only in
clear weather. The shadow map keeps its existing size. Medium adds the leaf transmission used on high.
Character shading uses the animated normal for the rim of backlit skin.

On asphalt, one noise sample sets the depth of depressions. The relief picture where available
and the existing grain determine the film between them. The paint mesh carries wheel tracks
with lateral coordinates that follow the lane. Its centre stripes share endpoints on the road curve.
The plan retains its original markings and oil decals. Road oil is omitted when drawing.

`world/wet-streaks.js` draws one instanced batch on wet ground from medium up: a long broken streak for each lamp, signal, neon sign,
lit shop window and car lamp near the camera. Depth hides the strips under cars and raised pavements. A light
that a house covers, on its way to the road or from there to the eye, throws none (`lineCovered` in `world/sight.js`), and fades rather than snaps.

`world/water-city.js` lays the outline of the city into a small table, which the shader of the sea reads to mirror houses and their lights
from medium up. `uGlint` is how low and golden the sun is: window panes flash with it, and the sea shows its path.
Roof fittings occupy the end of the relief buffer. Low and phone stop at the original vertex count.

## City and eastern region (0.5.1)

The tall lamps at the mill use the streetlight texture. The shader raises the height cutoff
around the hoist. Content version 4 keeps version 3's side-run key because the added props
are outside the courses. The race and handling versions stay at 2.

The map runs from −500 to 1500 on x and −1000 to 1000 on z, in metres. The city keeps its origin.
The city plan supplies a seed and a junction height on the map to the east module worker at startup.
If workers fail, the same generator yields between groups of scenery, giving the browser a turn every
two milliseconds of work. Only plain records cross the worker boundary.

Plan the old courses, activities, traps and finds before calling attachEast. The combined network
keeps the old lanes and appends new lanes and turns at the gate. Route searches, traffic, police and
both maps use the combined plan. Only the new circuit uses the outer lanes for a race.
The old ghost format uses 2 cm steps. A horizontal coordinate outside 655 m switches the recording
to 5 cm horizontal steps and adds a leading tilde. Height and rotation keep their old precision.

Parked cars keep a reserved number, colour and home. On leaving a cell the game can release their
components and reuse the visual slots. A moved car keeps its pose and wear. Active cars, owned cars,
the last driven car, the car on the hook, job and race cars and unique vehicles stay available.
Walkers look up their waiting places nearby and activities reuse a pool of markers.

The map extent includes two closed corners. West of x = 420 the original ridges and invisible
walls still stop the player at z = ±500. The eastern road leaves the old outer junction at x = 405.
During attachment only, clear its shoulders and slide any obstructing power mast along the line
with both of its crossbars. The city generator and its random streams stay independent of the region.

The road mesh and colliders use the same clipped bend polygons. The surface lookup checks the
unclipped polygons for footsteps, tyre sounds, dust and tracks. Hedges, crops and mailboxes share
the scenery batches without adding physics bodies. Trees still use the normal prop system.

## The harbour island (0.5.5)

A road leaves the outer road at its south-east corner (405, 372), turns west in a flat valley at z = 620 and crosses the channel on
a bridge of 378 m, 4.7 m high in its middle, so that the motorboat passes below. The island lies west of the city, from −1230 to −600
on x and 210 to 810 on z.

- `world/island.js` is a generator of plain records with its own random stream, like `world/east.js`. `world/region-worker.js` runs
  either of them beside the game; `world/region-plans.js` names them. Without workers the same generators yield in the page.
- `attachEast` and then `attachIsland` (`world/regions.js`) append roads, things and a wrapper round the terrain. The gates are the
  joints of the outer road, found before anything is attached. Old lanes keep their numbers.
- The valley changes the height of the hills only within 62 m of its road; scrub and posts there go away or come down with the ground.
  `WALLS` holds the two blocks of hills that stay closed; `roomLeft` says how near an edge is. The sea is open to z = 1000.
- The bridge is made of `hexa` structures, eight corners each, that share their edges, so that no wheel finds a step. `terrain.road`
  gives its height; `terrain.height` is the bed of the sea below. Lines on it carry `rise`, the difference in height of their ends.
- The waves and the picture of the water know the shore of the island by `offIsland`, the same function in both languages.
- `world/beacons.js` draws red lamps, work lamps and the harbour light as points, and its beam as one cone. Nothing of it lights the
  ground: the pools below come from ordinary lamps of the street.
- Concrete is `ISLAND_YARDS`: the ground shader, the tyres, the feet and the map read the same rectangles.
- The three containers of Box Shift (`island/cargo.js`) slide on friction. A rope from the bar of the harbour tractor or the boom of
  the tow truck pulls them. They go home when the job begins, or when the player is 320 m away.
