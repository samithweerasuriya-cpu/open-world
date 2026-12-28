# Architecture details

Background for `CLAUDE.md`, which holds the rules. Read the part you are about to change.

## Vendored libraries

| File in `lib/` | Package | Version | Licence |
|---|---|---|---|
| `three.module.js`, `three.core.js` | three | 0.188.0 | MIT |
| `three-addons/` | three | 0.188.0 | MIT |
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
                    tone-curve.js the last step of every colour, street-picture.js what
                    windows, cars and puddles reflect; underfoot.js tells what is underfoot
  render/           last-pass.js: contact shade, reflections and bloom for ultra
  roads/            road grid, lane graph, path queries
  player/           on-foot controller (walker.js moves the capsule), enter and exit, safety rules,
                    health and stamina (vitals.js applies damage)
    character/      reusable animated person: rig, body, material, poses
    boarding.js     getting in and out of cars, visual only
  vehicles/         handling.js holds every handling value; physics, models, visuals
  camera/           first- and third-person rigs, collision
  input/            keyboard and mouse to named actions
  ui/               HUD, pause menu, speedometer, street sign, race HUD; map-art.js draws the
                    static city and icons, minimap.js and city-map.js show it, navigation.js
                    holds the waypoint and its route
  activities/       checkpoint race: race-course.js plans it, race.js runs it, markers.js
  save/             versioned localStorage; settings.js validates the player's settings,
                    save-file.js writes and checks save files
  audio/            sounds.js describes every sound, synth.js makes them, mixer.js plays them,
                    loops.js and loop-synth.js the same for sounds without an end,
                    spec.js holds the tuning; audio.js ties them to the game, footsteps.js and
                    impacts.js, doors.js, breath.js, signals.js, car-sounds.js (with engine.js),
                    and beds.js and around.js (with places.js) decide what is heard
  debug/            profiler, benchmark, autopilot, stand-in for v0.3 load
tests/              in-browser tests; tests/sounds/ is the listening page
tools/serve.py      local server, 127.0.0.1 only, case-sensitive like GitHub Pages
tools/bench.py      times the quality levels in Chrome and checks them against the limits
tools/check_paths.py  exact-case path check
tools/stamp.py      file versions and sizes in index.html
```

## Systems in detail

**Start.** `index.html` loads only `ui/title.js` (the city name) and `start.js`. `start.js` stops with a
message on a device with touch and no fine pointer, in a browser without import maps, and without
WebGL 2. Otherwise it fetches every game file, counting bytes for the bar, and then adds `main.js`; the
modules come from the browser's cache. `createGame` pauses between steps (`build-progress.js`), so the bar
also moves while the city is built. Those pauses use messages, since animation frames stop in a hidden tab.

**File versions.** `tools/stamp.py` follows the imports from `main.js` and writes an import map that gives
each module the address `file.js?v=<hash>`. Relative imports are looked up in that map too, so no module
mentions a version. A changed file gets a new address; the others stay cached.

**Handling.** Rapier's raycast vehicle controller does suspension and tyre forces.
`car-physics.js` adds body roll and pitch (`bodyRoll`, `bodyPitch`), hill assist, and slide
control: past `slideLimit` the rear grips again and yaw is damped, so the car recovers.
Only the coupe has `slideLimit: null`, so only it can spin on the handbrake.

**World.** `city-plan.js` plans the whole city as plain data, with a random stream per block and
road segment, so load order never changes the result. Chunks build their meshes and colliders
from that plan and free both on unload.

**Detail levels.** Each chunk has three mesh layers: `far` (shells and ground), `mid`
(rooftop and wall relief) and `near` (shopfronts and street clutter). `QUALITY` sets how far
each reaches, and the `DETAIL` shader define. Prefer textures, shaders and instancing to
geometry. Layers build in slices, so a generator must yield between buildings and
between meshes. A finished layer joins the scene one mesh per frame, as each uploads its geometry
when first drawn.
`mid` and `near` meshes are split into quarters of a chunk, each hidden past its own distance;
`fine` holds bars and rungs too thin to cast a shadow or to see from further away.

**Out of view.** `core/view-cone.js` lets props and cars skip what is behind the camera; the lists
are sorted again after a turn of 6 degrees or, for props, a move of 7 m. The cone allows for that
distance in every direction, so nothing in view goes missing in between. Whole chunks outside the
cone are skipped before their props are looked at. Distant cars cast shadows through a separate mesh that
only the sun sees (`farShadow`).

**Shadows.** One square map, mostly ahead of the camera; `shadow` in `QUALITY` sets its size and reach
per level. It moves by whole shadow texels as seen from the sun, so edges do not crawl. `SHADOWS` holds
what all levels share, in metres: `soft` is the width of the fading edge, and much more than 0.15 washes
out a person's shadow. Ultra's map covers 200 m instead of 112 with finer texels, and there distant trees
cast shadows too. A wider square also needs more depth, so `atmosphere.js` moves the sun further away.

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
off the picture is that of high; a test compares them. Numbers are in `ULTRA` in `config.js`. Bloom is off
(`ULTRA.bloom.on`) until v0.1.5 brings lamps at night; its pass and pictures are then not made at all.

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

**Lane graph.** Built once for the whole map, independent of chunks, with no Three.js
dependency. Nodes are lane endpoints; directed edges are lanes or junction turns with
length, speed limit and road id. Traffic drives on the right. Minimap, parking and race
routes read it now; traffic and police AI will use it later.

**Maps.** `drawCity` draws the city once to a canvas; the maps only move, turn and scale it.
`ctx.locations` is plain data, `{ id, type, name, x, z }`, planned in `world/locations.js` from
the shops and landmarks that already exist. They are markers only until v0.5. Routes use
`findPath` on a copy of the lane graph with lane changes added (`createRouteGraph`), and are
planned again only when the player leaves the route.

**Race.** One loop per seed. The car that started must pass each checkpoint in order. R costs
time only. Best times are under `races[seed][car]` in the save.

**Screens.** The menu, the city map and play exclude each other. `ctx.pause`, `ctx.resume`,
`ctx.openMap` and `ctx.closeMap` are the only ways between them.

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

**Light and weather.** v0.1.5 adds night and rain, so new code must not assume daylight or dry
roads: take light from `world.atmosphere`, and keep markers unlit.

**Save.** One localStorage key, `open-world:save`, holding `{ version, ... }`. Handle
missing, corrupt and blocked storage without crashing. The menu writes the save to a file and reads one
back: `readSaveFile` checks the whole file and copies only known parts, the player confirms, then the page
reloads. A file from a newer version is refused.

**Sound.** Every sound is data in `audio/sounds.js`: layers of noise, ringing modes and grains.
A worker (`sound-worker.js`), started before anything else, computes them while the city is built, with a fixed seed, so they are the
same on every start; `make-sounds.js` collects them, or makes them itself where no worker runs.
A voice goes through its own low-pass, level and pan to a bus (effects or ambience), then the limiter,
the volume, and a gate that closes for a pause, the map and a hidden tab. All fades run on the audio
clock. In first person inside a car, one low-pass in front of the limiter makes everything duller
(`setInside`). The mixer has 32 voices: when all are busy, a new sound takes the quietest one or is dropped.
Each sound has a `gap`, the least time before it plays again; only a clearly harder one may break it.
Strength, 0 to 1, sets level, brightness and pitch together. The audio context starts on the first
click on Play, and without audio everything else runs as usual. `mixer.js` knows nothing of the game,
so `tests/sounds/` plays through the same code. How loud a sound is to the ear is measured by
`tests/loudness.js`; the audio tests keep the order of steps, landings and hits, also without bass.

Sounds without an end are loops: `loop-synth.js` makes them so that the end leads into the start, and
`mixer.createLoops` plays a group of them outside the 32 voices. Every frame `set` gives level, speed and
brightness, and the audio clock follows smoothly. An engine is three engine speeds, each pulling and
coasting; all six hold the same number of cycles and start together, so they stay in step and blend
without beating. `engine.js` invents engine speed and gears from the car's speed and throttle, only for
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
