# Performance measurements

The limits and rules are in `CLAUDE.md`. These are the figures behind them, from the reference
machine (Chrome, Intel integrated graphics).

## v0.5.5, the boat and the harbour island

Reference machine, Chrome, 1920x1080, plugged in, against v0.5.2. Median GPU 95th percentile in ms; three runs
of each for the load and the night in a storm on medium and high, three for the load on low and ultra, one for the rest.

| Run | Low | Medium | High | Ultra |
|---|---|---|---|---|
| `load=1`, before | 6.79 | 9.16 | 9.87 | 15.85 |
| `load=1`, now | 6.75 | 9.72 | 10.02 | 15.83 |
| Night in a storm, before | | 9.16 | 9.56 | |
| Night in a storm, now | 8.3 | 9.61 | 10.26 | 13.75 |
| Ring road, before | 8.44 | 10.96 | 11.27 | 13.84 |
| Ring road, now | 8.47 | 11.11 | 11.29 | 14.08 |
| Over the bridge | 7.74 | 9.6 | 9.19 | 14.62 |
| Along the cranes | 7.05 | 8.37 | 8.19 | 14.37 |

60 fps everywhere, and no frame over 20 ms on low, medium and high. In two of four chases by day on ultra one frame
took 33 ms: the benchmark had put its own car, which was stuck, back on the road. Ultra needs 16.2 ms in that chase (16.4 before).
The first picture on high comes after 2.42 s (2.27 before).

## Calmer view and new car bodies

2026-12-29, after the field of view went to 50 and the four cars got new bodies. Plugged in, 1920x1080, visible window, 30 cars and 40 people with `load=1`.
GPU per frame, 95th percentile in ms (median of three where there were three), then the slowest frame.

| Level | No load | Load | Storm at night | Clear night | Fast route |
|---|---|---|---|---|---|
| low | 6.9, 16.9 | 7.6, 16.9 | 8.2, 17.5 | not run | 7.2, 16.9 |
| medium | 9.0, 16.9 | 9.0, 16.9 | 9.2, 16.9 | not run | 9.1, 16.9 |
| high | 9.7, 17.0 | 9.8, 17.0 | 9.0, 17.7 | 10.2, 16.9 | 10.1, 16.9 |
| ultra | 15.9, 17.0 | 15.2, 17.1 | 13.3, 18.6 | 16.5, 50.2 | 15.5, 17.1 |

One of nine ultra runs on a clear night had a frame of 50.2 ms, over the limit of 40; it did not come back in six more. The code before had single frames of 33 and 24 ms in six runs. Cause unknown.

On the released code, 36 runs plugged in: 35 had no frame over their limit. One of nine runs on high under a clear night had three frames over 20 ms close together (50.2, 33.4 and 33.3 ms).
The game's own work in them was 5 to 8 ms. An empty page also drops a frame of 33 ms now and then on this machine, but that does not explain three together. Cause unknown.

`gpu-cost.js` on high, mean of ten views: calmer view 5.82 to 5.69 ms, new bodies 5.59 to 5.70 (three loads each). A first dent takes 3 to 5 ms, before 5 to 10.

## v0.4.6, new vehicles

2026-12-31, plugged in, 1920x1080, visible window. GPU per frame, 95th percentile in ms (median of three where there were three), then the slowest frame.

| Level | No load | Load | Storm at night | Fast route | Load and a chase |
|---|---|---|---|---|---|
| low | 8.7, 16.9 | 8.8, 16.9 | 9.0, 17.5 | 8.7, 17.0 | 8.1, 19.2 |
| medium | 9.9, 16.9 | 9.4, 33.4 | 8.3, 17.0 | 9.6, 16.9 | 9.3, see below |
| high | 9.8, 16.9 | 9.3, 17.7 | 8.7, 17.0 | 9.7, 17.0 | 9.4, 17.4 |
| ultra | 17.1, 17.0 | 18.3, 33.4 | 13.3, 17.1 | 17.6, 17.2 | 18.5, 33.4 |

**Slow frames in a chase on medium.** 40 runs each of v0.4.0 and v0.4.6, in turn: 2 runs with a frame over 20 ms in each (at most 50 and 66.6 ms), GPU and CPU the same. The game's own work in them was under 9 ms.
So the rare hitch is older than v0.4.5. Cause unknown.

**Medium with load:** one of three runs had one frame of 33.4 ms, own work 7.9 ms. In nine more runs of each version, in turn, there was none.

**Ultra with load:** six runs each in turn, v0.4.0 17.8 ms and v0.4.6 18.2 ms; three of six runs of each dropped single frames to 33 ms. On another day v0.4.0 had 16.1 ms: compare only runs in turn.

## Benchmark options

`quality=low,medium,high` runs the levels in turn, `size=1920x1080` fixes
the resolution, `seconds=15` sets the length, `load=1` adds 30 driven cars and 40 people.
`route=fast` drives the coupe flat out (about 193 km/h) along the longest avenue, going back to
the start at the end; the jump back is left out of the figures. Every result lists the frames that
took over 25 ms with the three frames before each, and the six frames with the most CPU time, split
into colliders, building, showing, unloading, sorting props and drawing (`src/debug/frame-log.js`).
`turns=5` swings the camera half a circle in a quarter of a second, that many times on the way, and
lists the meshes uploaded and the worst frame of each turn.
`tests/shots.js` holds the fixed camera spots for before-and-after screenshots.
`tests/gpu-cost.js` lists what each part of the picture costs.
`tests/contact-sheet.js` shows the cars from several angles in one picture. Every benchmark result
records whether the laptop was on battery. Chrome stops drawing while its window is covered; the
benchmark then starts that level again and counts it under `interruptions`.

## Results

**v0.1.6**, high, plugged in, 1920x1080, `load=1`, three runs each, 2026-12-29: clear night 60 fps, GPU p95 10.6 ms, CPU p95 5.9 ms;
storm at 22:00 60 fps, 8.5 ms, 4.8 ms. No frame over 16.9 ms.

Measured on battery at 1920x1080, December 2026 (fps, CPU p95, GPU p95). Ranges come from
repeat runs; the slow end had a virus scan running, so check for one before measuring.

| Level | No load | `load=1` |
|---|---|---|
| low | 60, 3.7 ms, 13.0 ms | 60, 5.9 ms, 14.8 ms |
| medium | 60, 4.6 ms, 15.4 ms | 57-60, 7.1-20.5 ms, 14.8-16.0 ms |
| high | 60, 4.6 ms, 15.2 ms | 54-58, 20.0-23.2 ms, 16.0-17.6 ms |

Measured plugged in, same setup, ranges from two runs (low: one run). No frame was over 20 ms:

| Level | No load | `load=1` |
|---|---|---|
| low | 60, 4.0 ms, 6.2 ms | 60, 7.1 ms, 6.7 ms |
| medium | 60, 4.9-5.0 ms, 9.8-10.1 ms | 60, 8.3-9.3 ms, 12.4 ms |
| high | 60, 4.4-5.4 ms, 11.0 ms | 60, 7.4-9.9 ms, 13.7 ms |

### After cutting hidden geometry and shadow area

Plugged in, 60 fps (CPU p95, GPU p95). With load: median of three runs, GPU range in brackets.

| Level | No load | `load=1` |
|---|---|---|
| medium | 4.7 ms, 9.0 ms | 8.9 ms, 10.7 ms (10.0-10.7) |
| high | 5.0 ms, 9.6 ms | 10.4 ms, 11.6 ms (11.2-11.9) |

High misses the GPU limit with load by 0.3 ms (11.3 ms passes). One medium run with load had 8
frames over 20 ms, the worst 50 ms; no other run had any.

Possible cuts on high, none made: a shadow map of 1024 instead of 1536 saves 0.1-0.4 ms and makes
shadow edges coarser; 1280 saves up to 0.1 ms. Less relief, street level, props or view distance
saves under 0.1 ms each.

### Fast route, before any fix

Plugged in, 30 seconds a run:

| Level | fps | Late frames (over 25 ms) | CPU p95, worst | GPU p95 |
|---|---|---|---|---|
| medium, run 1 | 60 | 0 | 6.9, 12.4 ms | 9.8 ms |
| medium, run 2 | 59.9 | 4 | 6.7, 13.0 ms | 9.7 ms |
| high | 60 | 0 | 7.2, 13.1 ms | 10.6 ms |

- The heaviest frames spend 5-8 ms building chunks, and up to 9.5 ms in the runs with load, though
  the budget is 3 ms: it is only checked between steps.
- The 4 late frames came in a row, about 33 ms each. The game used about 4 ms of CPU in them and
  loaded, sorted and showed nothing; one GPU reading in that run was 66 ms. The cause is not known.

### Fast route, building one mesh per step

The last step of a layer copied up to eight meshes at once, up to 6.4 ms. Each mesh is now its own
step and joins the scene in its own frame. Plugged in, 30 seconds, one run each:

| Run | fps | Late frames (over 25 ms) | CPU p95, worst | GPU p95 | Most building in the heaviest frames |
|---|---|---|---|---|---|
| medium | 60 | 0 | 6.6, 10.0 ms | 9.3 ms | 3.9 ms |
| high | 60 | 0 | 8.5, 11.6 ms | 7.7 ms | 5.7 ms |
| medium, `load=1` | 60 | 0 | 11.4, 15.5 ms | 8.7 ms | 4.1 ms |

- CPU p95 on high did not improve here, but was lower in the repeat below.
- With load the car crashed and covered only 523 m, so that run says little about fast driving.

Repeat runs, plugged in, 30 seconds, no load:

| Run | fps | Late frames (over 25 ms) | CPU p95, worst | GPU p95 |
|---|---|---|---|---|
| medium, run 1 | 60 | 1 (33 ms) | 6.6, 9.4 ms | 9.3 ms |
| medium, run 2 | 60 | 0 | 6.5, 9.0 ms | 9.5 ms |
| medium, run 3 | 60 | 0 | 6.5, 8.6 ms | 9.5 ms |
| high | 60 | 0 | 6.7, 8.7 ms | 10.2 ms |
| medium, `turns=5` | 60 | 0 | 6.3, 9.2 ms | 9.6 ms |

- The burst of 4 late frames did not return: closed as not reproduced. The single late frame in run 1
  had 8.6 ms of CPU work and no loading in it; its cause is not known.
- The jump back to the start used to be counted in the GPU figures, which gave one high reading per
  run, always at the same moment. It is left out from run 3 on, and the reading is gone. The 66 ms
  reading above may have been the same thing.
- Quick camera turns: 6 to 40 meshes were first drawn per turn, at most 8 in one frame, and the worst
  frame was 17 ms. No limit on first draws is needed.

### On battery, after these changes

1920x1080, Balanced power plan, 100% charge, one run each:

| Run | fps | Frames over 25 ms | Worst frame | CPU p95 | GPU p95 |
|---|---|---|---|---|---|
| fast route, medium, 30 s | 60 | 0 | 17.5 ms | 10.8 ms | 14.5 ms |
| low, `load=1`, 20 s | 60 | 0 | 20.9 ms | 11.5 ms | 12.5 ms |
| medium, `load=1`, 20 s | 59.9 | 1 | 33.3 ms | 15.7 ms | 13.7 ms |
| high, `load=1`, 20 s | 59.7 | 6 | 33.5 ms | 16.8 ms | 14.0 ms |

Low holds 60 fps with load, which is the rule on battery. No level falls into a steady lower rate, so
the 30 fps lock was not built. With load the limit on battery is the processor, not the graphics chip.

### High with load, end of the round

Plugged in, `load=1`, 20 seconds a run, in this order. "Before" is commit 2aadade. No run of the new
version had a frame over 20 ms; one run of the old version had one of 83 ms.

| Version | GPU p95 | CPU p95 |
|---|---|---|
| now | 12.2, 12.4, 12.1 ms | 11.4, 10.8, 9.7 ms |
| before | 12.5, 10.3, 10.0 ms | 11.2, 11.9, 12.1 ms |
| now | 12.3, 12.1, 11.9 ms | 10.4, 11.3, 10.6 ms |

- High misses the GPU limit (11 ms, 11.3 ms passes): the median of the six new runs is 12.1 ms. CPU passes
  at 10.7 ms.
- `tests/gpu-cost.js` on high, worst view, five page loads each in turn: 5.08 ms before, 4.92 ms now. So a
  still picture does not cost more. Whether the two low runs before come from the chip's clock or from
  something that only shows while driving is not known.

### After movable props, health and stamina

Plugged in, `load=1`, 20 seconds a run, commit d4303b4. No frame was over 20 ms:

| Level | fps | CPU p95 | GPU p95 | Worst frame |
|---|---|---|---|---|
| medium, one run | 60 | 11.0 ms | 11.3 ms | 17.1 ms |
| high, three runs | 60 | 10.5, 10.0, 11.3 ms | 12.3, 12.4, 12.3 ms | 17.0 ms |

High passes the CPU limit with a median of 10.5 ms. Its GPU time misses the limit, as it did before
these changes (12.1 ms).

### Knocking over rows of bins

`tests/bins-load.js`: the normal route with `load=1` on high, plus a bin every 4 m on every downtown
lane (2873 bins). Plugged in, 20 seconds a run, each on a fresh page. 84 bins are hit in a run; 9 are
moving at a time (median), 25 at most.

| Run | CPU p95 | Physics, average | GPU p95 | Worst frame |
|---|---|---|---|---|
| bins, five runs | 5.2, 4.9, 5.2, 5.8, 4.9 ms | 1.2 ms | 11.0, 10.9, 10.7, 11.3, 10.8 ms | 17.0 ms; third run 33.2 ms |
| no bins, one run | 4.9 ms | 0.8 ms | 11.3 ms | 16.9 ms |

- The bins cost about 0.4 ms of physics. CPU stays far below the limit of 11 ms.
- One run had a single frame of 33 ms. No frame of that run took more than 7.8 ms CPU or 13.2 ms GPU, and
  it did not come back in two more runs. Its cause is not known.
- The laptop was faster in this session: plain `bench=1&load=1` gave 4.8 ms CPU p95, against 10.5 ms in
  the table above. Compare these runs only with each other.

GPU cost of the round, `tests/gpu-cost.js` on high, worst view, five page loads each in turn. "Before" is
commit 6dee765:

| Version | Worst view | Median |
|---|---|---|
| before | 5.23, 5.39, 5.15, 5.19, 5.20 ms | 5.20 ms |
| now | 5.35, 5.17, 5.22, 5.10, 5.16 ms | 5.17 ms |

Movable props, health and stamina add no GPU cost.

GPU cost of the tone curve, softer shadow edge and street reflections, measured the same way. "Before" is
commit 9526724, "now" is e729dab. Plugged in, 1920x1080:

| Version | Worst view | Median | Average of all ten views, median |
|---|---|---|---|
| before | 6.16, 5.82, 5.65, 5.62, 5.56 ms | 5.65 ms | 5.05 ms |
| now | 5.90, 5.69, 6.06, 5.40, 5.71 ms | 5.71 ms | 5.10 ms |

The new look costs a still picture on high less than 0.1 ms, which is less than page loads differ from each other.

### Release v0.1.1 against v0.1, with load

Plugged in, 1920x1080, `load=1`, 20 seconds a run, versions in turn. "Main" is commit 8aeacd4, "new" is
446db70. GPU p95, median:

| Level | main | new | Difference | Runs of each |
|---|---|---|---|---|
| medium | 9.24 ms | 9.29 ms | +0.05 ms | three |
| high | 10.11 ms | 10.66 ms | +0.55 ms | seven, in two sessions |

- High is slower but passes its limits: 60 fps, no frame over 20 ms, CPU p95 under 5 ms. The extra time is
  accepted for v0.1.1.
- It came with the street reflections: with only the tone curve, clouds and softer shadow edge, high was no
  slower than main (10.33 and 10.14 ms against 10.29 ms, four runs each). The cause itself is not tested. It
  may be the paint of the 30 moving cars, which `tests/gpu-cost.js` does not have. (It is not: next section.)
- `tests/gpu-cost.js` on medium, worst view, five page loads each: 5.04 ms on main, 5.02 ms new.
- A third session was disturbed: other work on the laptop raised CPU p95 from 6 to 17 ms on every version.
  Its figures are left out.

### All four levels, round L2

`python tools/bench.py`, plugged in, 1920x1080, 20 seconds a run, commit 20ab75f, bloom off on ultra. Every
run held 60 fps. GPU p95 / CPU p95 in ms; with load the median of three runs, GPU range in brackets:

| Level | No load | `load=1` | Fast route |
|---|---|---|---|
| low | 5.8 / 3.2 | 5.8 (5.8-5.8) / 3.8 | 6.3 / 2.9 |
| medium | 8.7 / 2.9 | 9.3 (9.2-9.8) / 4.5 | 9.0 / 3.6 |
| high | 9.7 / 3.1 | 10.6 (10.3-10.7) / 4.3 | 9.9 / 3.7 |
| ultra | 14.5 / 3.1 | 14.5 (14.1-14.5) / 4.5 | 14.1 / 3.6 |

- Every limit is met but one: a single 50 ms frame on low without load, in the first run (see below).
- High passes its GPU limit here. It missed it with 12.1 ms in an earlier session, on older code; speeds differ
  between sessions, so this does not show that the code got faster.
- In a maximised window on the same screen (1920x912, 125% scaling), `load=1`: high 9.4 ms, ultra 14.1 ms.
- Ultra holds 60 fps with load, but a frame at 60 has only 16.7 ms: about 2 ms are left. Its slowest single
  GPU reading was 20.3 ms, without a late frame.

**The single slow frame.** 50 to 67 ms, right after the warm-up, only ever on the first page after Chrome
starts, whatever the level: three of three batches, and none of the 33 later runs. Tried headless: a new
Chrome that opened the game at once was slow both times, one that waited 15 seconds on an empty page was not,
though its profile was just as new. So it most likely comes from Chrome's own start, not from the game.
The laptop went on battery during the second of these two rounds. `tools/bench.py` now waits first.

**Car paint does not cost the 0.5 ms.** High, `load=1`, cars with the street picture against cars with the
old calculated sky, five runs each in turn: GPU p95 10.58 against 10.54 ms, average 8.46 against 8.64 ms.
The cause of the 0.5 ms is still not known.

### Shimmer in the distance

`tests/shimmer.js`, 1920x1080 (low 1536x864), 2026-12-28: how much a distant pixel's error changes per 13 cm of
walking, in levels of 0 to 255, and the share of distant pixels that jump by more than 8.

| Level | Street before | after | Shore before | after | Boardwalk before | after |
|---|---|---|---|---|---|---|
| Low | 2.48, 7.0% | 1.77, 4.8% | 3.40, 9.4% | 2.61, 6.5% | 2.40, 6.2% | 1.82, 4.4% |
| Medium | 1.98, 4.9% | 1.26, 2.7% | 2.63, 7.6% | 1.67, 4.5% | 1.92, 5.1% | 1.21, 2.9% |
| High | 1.96, 4.8% | 1.25, 2.7% | 2.60, 7.6% | 1.67, 4.5% | 1.87, 5.0% | 1.18, 2.8% |
| Ultra | 2.45, 7.3% | 1.31, 2.8% | 3.11, 9.5% | 1.69, 4.5% | 2.25, 6.5% | 1.21, 2.9% |

Street again on 2026-12-30, after the look rounds, before and after far window edges were drawn wider than a pixel:
low 1.05 to 0.95, medium 1.09 to 1.01, high 1.14 to 1.05, ultra 1.19 to 1.11. It should stay at 1.15 or less.

What is left is mostly leaves and the outlines of thin things. Cost, old and new in turn, plugged in:

| Run | Old | New |
|---|---|---|
| High, `gpu-cost.js`, worst view, median of five | 5.10 ms | 5.08 ms |
| High, `load=1`, GPU p95, median of three | 10.69 ms | 10.45 ms |
| Medium, the same | 9.44 ms | 9.53 ms |
| Ultra, the same | 14.43 ms | 15.61 ms |

Ultra's other ways, `load=1`: 4 samples with 16 bits a colour 16.92 ms, with SMAA on top 17.08 ms (and more shimmer
than without), with 8 bits but a pass of its own for the curve 16.07 ms.

### Medium at full size

Medium draws up to 1.25 pixels for each CSS pixel, never more than 1920x1080 in total. On the reference machine (125%
scaling) a maximised window is then 1920x912 instead of 1536x730. `load=1`, plugged in, 20 seconds a run: 60 fps, no
frame over 17.1 ms.

| Picture | GPU p95 | CPU p95 |
|---|---|---|
| 1920x1080, three runs | 9.97, 9.71, 9.58 ms | 4.6, 4.0, 4.2 ms |
| 1920x912, one run | 9.15 ms | 4.5 ms |

### On battery: low with 4 samples, and ultra

`load=1`, 1920x1080, 20 seconds a run, three runs each, commit db56a7d:

| Level | fps | GPU average | GPU p95 | CPU p95 | Worst frame |
|---|---|---|---|---|---|
| low, now with 4 samples a pixel | 60 | 12.2, 12.4, 12.5 ms | 14.5, 14.5, 14.7 ms | 7.2, 6.9, 6.8 ms | 18.3 ms |
| ultra, no limit applies | 60 | 15.0, 15.1, 15.1 ms | 16.8, 17.4, 17.3 ms | 10.8, 10.1, 10.0 ms | 21.1 ms |

Low holds 60 fps, so the 4 samples stay. In play it draws only 0.64 times these pixels. The chip slows down on battery until it
just keeps up: ultra reads almost a full frame and still had one late frame in three runs. So GPU time alone does not
tell that a level is too heavy.

### The first 30 seconds: warm-up during loading

A new Chrome with an empty profile for each run, 15 s of rest, then load, look round, walk and drive. Plugged in,
1920x1080, two runs each, in turn. "Before" is commit 4628670:

| Level | Longest frame before | now | Loading bar gone after | now | First picture after | now |
|---|---|---|---|---|---|---|
| medium | 633, 567 ms | 17, 33 ms | 1.29, 1.61 s | 1.76, 1.78 s | 1.91, 2.16 s | 1.77, 1.79 s |
| ultra | 1000, 1017 ms | 33, 33 ms | 1.11, 1.17 s | 2.16, 1.91 s | 1.98, 2.03 s | 2.16, 1.92 s |

The long frame was always the first one. In all four runs now, no frame after the second one took over 20 ms. The files came from
this machine, so downloading is not in these times.

### Release checks for v0.1.2

`python tools/bench.py`, plugged in, 1920x1080, 20 seconds a run, commit b87a106. Every run held 60 fps, no frame was
over 18.8 ms, and every limit is met. GPU p95 / CPU p95 in ms; with load the median of three runs, GPU range in brackets:

| Level | No load | `load=1` | Fast route |
|---|---|---|---|
| low | 6.8 / 2.8 | 7.4 (7.3-7.6) / 3.6 | 7.2 / 3.2 |
| medium | 8.8 / 3.1 | 9.5 (9.3-9.6) / 4.2 | 8.8 / 3.5 |
| high | 9.8 / 3.2 | 10.8 (10.7-10.9) / 4.8 | 10.0 / 3.5 |
| ultra | 14.7 / 3.2 | 15.4 (15.4-15.6) / 4.8 | 14.7 / 3.9 |

Shimmer (`tests/shimmer.js`): medium, high and ultra as in "Shimmer in the distance". Low is lower with its 4 samples:

| Low | Street | Shore | Boardwalk |
|---|---|---|---|
| one sample a pixel | 1.77, 4.8% | 2.61, 6.5% | 1.82, 4.4% |
| 4 samples | 1.34, 3.1% | 1.81, 5.2% | 1.36, 3.4% |

### Release checks for v0.1.3

`python tools/bench.py`, plugged in, 1920x1080, 20 seconds a run, commit 2c75076. Every run held 60 fps, no frame was over
17.1 ms, and every limit is met. GPU p95 / CPU p95 in ms; with load the median of three runs, GPU range in brackets:

| Level | No load | `load=1` | Fast route |
|---|---|---|---|
| low | 7.0 / 2.7 | 7.5 (7.4-7.5) / 3.7 | 7.4 / 3.1 |
| medium | 8.9 / 3.0 | 9.6 (9.5-9.7) / 4.2 | 8.9 / 3.6 |
| high | 9.4 / 3.2 | 10.4 (8.4-10.5) / 4.4 | 9.9 / 3.5 |
| ultra | 15.0 / 3.4 | 15.4 (15.4-15.6) / 5.0 | 14.7 / 4.2 |

A complete run one commit earlier met the limits too, except for one frame of 83 ms on ultra with load. Its cause is not
known, and it did not come back in the eight runs of ultra with load after it.

| Sound | Measured | Limit |
|---|---|---|
| CPU per frame, highest p95 of the 20 runs | 0.2 ms | 0.5 ms |
| All sounds in memory | just under 20 MB | 20 MB |
| Longer loading than v0.1.2 (high, median of 9) | 172 ms | 300 ms |

### Single settings (after v0.1.3)

`singleCosts()` in `tests/gpu-cost.js`, worst view, 1920x1080 at a pixel ratio of 1, plugged in, in ms against the cheapest value:

| Setting | On high | On ultra |
|---|---|---|
| Resolution medium, high | 1.24, 1.00 (the same picture at this ratio; high is more on a scaled screen) | 2.24, 2.44 |
| Shadows medium, high, ultra | 0.95, 1.56, 4.73 | 0.38, 0.79, 4.48 |
| Reflections medium, high | 0.02, 0.07 | 0.83, 0.05 (noise) |
| View distance medium, high | 0.18, 0.36 | 0.42, 0.54 |
| Light effects on | | 1.47 |

Smooth edges, on medium, three page loads each in turn: 4.93 ms with, 2.69 ms without. It is the dearest single setting.
Loading to the start menu, medium, median of five in turn: 2.50 s, v0.1.3 2.47 s. Fonts and the start picture add 121 kB.

### v0.1.5 and the skid marks, first timing

Plugged in, 1920x1080, 20 seconds a run, commit 4ab77af. Other programs were open and used 15 to 25% of the processor, so
the CPU figures are too high to compare with v0.1.3. GPU p95 / CPU p95 in ms; with load the median of three runs, GPU range in
brackets. The night is `time=23&weather=storm`. The night column for high comes from a separate set of runs.

| Level | No load | `load=1` | `load=1`, night and storm | Fast route |
|---|---|---|---|---|
| low | 6.6 / 4.2 | 7.0 (7.0-7.1) / 6.9 | 7.3 (7.0-7.7) / 6.3 | 7.0 / 5.5 |
| medium | 8.3 / 4.5 | 9.2 (9.1-9.2) / 7.8 | 9.4 (9.3-9.6) / 7.3 | 8.4 / 6.7 |
| high | 10.0 / **7.6** | 9.7 (9.6-9.8) / 7.7 | 10.0 (9.9-10.2) / 8.0 | 9.1 / 7.0 |
| ultra | 16.7 / 4.9 | 16.7 (16.5-16.8) / 8.2 | 16.7 (16.7-16.9) / 7.5 | 16.3 / 6.9 |

High with `load=1`, that separate set, three runs each in turn: day dry 9.7, day storm 10.0, night dry 9.9, night storm 10.0 ms GPU.

Missed, causes not known:
- High without load: CPU 7.6 ms, limit 7.5. One run.
- Ultra, night and storm: one of three runs had frames of 50 and 33 ms, limit 40.
- High with load, day dry: one of the six runs had a frame of 33 ms, limit 20.
- Ultra is over its aim of 16 ms GPU at 60 fps. v0.1.3 had 15.4 with load.

Still to do: v0.1.3 and this version in turn, for the CPU time.

### v0.1.5 by day and at night in a storm

Plugged in, visible window, 1920x1080, 20 seconds a run, commit 91e1e53, 2026-12-29. Every run held 60 fps and every limit is met. GPU p95 /
CPU p95 in ms, then the worst frame; with load the median of three runs. Night is 22:00 in a storm.

| Level | No load | `load=1`, day | `load=1`, night and storm | Fast route |
|---|---|---|---|---|
| low | 6.95 / 3.7, 16.9 | 6.95 / 4.2, 16.9 | 7.66 / 4.0, 16.9 | 7.06 / 4.1, 16.9 |
| medium | 8.55 / 4.1, 16.9 | 9.35 / 4.6, 17.0 | 10.09 / 4.6, 18.2 | 8.33 / 4.3, 16.9 |
| high | 9.03 / 3.2, 18.9 | 9.70 / 4.9, 17.0 | 10.60 / 5.1, 17.9 | 9.10 / 4.1, 16.9 |
| ultra | 15.07 / 3.7, 16.9 | 14.95 / 5.2, 18.2 | 15.88 / 5.8, 17.2 | 14.61 / 4.6, 16.9 |

- High with load, v0.1.3 and this version in turn, three runs each: GPU p95 10.1 and 9.69 ms, CPU p95 4.3 and 4.7 ms.
- Driving through the full market, two rows: high GPU p95 10.2 and 9.2 ms, worst frame 19.6 ms. Medium 9.4 and 8.8 ms, but 7 of 722 frames
  took 20 to 21.1 ms. These are not on the benchmark's route.
- The ghost costs nothing that can be measured (0.02 ms at 7 m).
- Street life, `singleCosts()`: under 0.4 ms between low and high, on high and on ultra. Contact shade and mirrors on ultra: 1.6 ms.

### Particles, rain cover, cones, neon and shafts of light

Measured as in the section above. GPU p95 / CPU p95 in ms, then the worst frame.

| Level | No load | `load=1`, day | `load=1`, night and storm | Fast route |
|---|---|---|---|---|
| low | 6.60 / 2.7, 16.9 | 6.91 / 4.1, 16.9 | 7.68 / 4.2, 17.1 | 6.70 / 4.1, 16.9 |
| medium | 8.17 / 3.0, 16.9 | 9.70 / 4.9, 17.0 | 10.34 / 4.7, 16.9 | 8.24 / 4.5, 16.9 |
| high | 8.84 / 3.3, 17.0 | 9.70 / 4.7, 17.0 | 10.56 / 5.0, 17.2 | 8.84 / 4.4, 16.9 |
| ultra | 14.75 / 3.5, 16.9 | 14.07 / 5.4, 17.1 | 14.93 / 6.0, 17.7 | 14.18 / 4.9, 16.9 |

All limits are met. Off and on in turn on high: cones 0.15 ms, rain and splashes 0.05, neon 0.05, 120 puffs of smoke before the camera 0.14. On ultra: cones 0.27 ms,
shafts 0.19, smoke 0.30. Drawing the rain cover takes 0.1 ms of the processor, only after 8 m. A second, half-size drawing of the scene for
a planar reflection costs 1.59 ms on ultra, so it was left out.

### Photographed surfaces

Measured as in the section above. GPU p95 / CPU p95 in ms, then the worst frame.

| Level | No load | `load=1`, day | `load=1`, night and storm | `load=1`, clear night | Fast route |
|---|---|---|---|---|---|
| low | 6.90 / 2.7, 33.6 | 7.18 / 4.0, 17.3 | 7.89 / 4.5, 16.9 | 7.58 / 4.5, 16.9 | 7.01 / 4.2, 16.9 |
| medium | 8.89 / 3.0, 16.9 | 9.89 / 4.8, 33.4 | 8.73 / 4.6, 18.0 | 10.54 / 5.3, 50.1 | 9.08 / 4.3, 16.9 |
| high | 9.38 / 3.1, 16.9 | 10.29 / 4.7, 17.0 | 8.36 / 4.9, 16.9 | 10.50 / 5.7, 16.9 | 9.72 / 4.6, 16.9 |
| ultra | 15.54 / 4.1, 16.9 | 15.51 / 7.0, 21.1 | 13.24 / 5.1, 17.8 | 15.78 / 8.2, 17.9 | 15.22 / 5.4, 16.9 |

GPU and CPU times meet every limit. Three runs missed the frame limit: low without load (12 frames of 33 ms, while other work ran on the computer), one of three on medium with load (one frame of 33 ms) and one of three on medium under a clear night (two of 50 ms). The game's own work in those frames was under 10 ms, and 7 repeated runs of the same three cells had no frame over 17.1 ms.

First, with the photographs read at a slant with up to 8 samples and always at two sizes, high took 11.64 ms and medium 11.38 at night in a storm. What was changed: no slant samples below ultra, one size read near and one far off, nothing past 90 m, relief to 20 m and below ultra only by day. That left 11.2 on high. The rest came from the shadow map: under storm clouds and at dusk the sun or moon gives too little light for a shadow to be seen, so the map is not drawn then (`SHADOWS.faint`). It took about 3 ms at night.

Measured but not taken: 480 m of view instead of 540 on high saved nothing. Materials that shine by how rough the photograph is cost 0.1 ms on ultra and are used there only.

`singleCosts()` puts the photographs of any level at 0 to 0.5 ms above the look made in code, on high and on ultra. While they arrive during play, no
frame took longer than usual (19 ms; without loading up to 30 ms in that window). Download: 0.5 MB on low, 2.8 on medium, 4.8 on high,
11.5 on ultra, nothing on phones.

### People with recorded movement

Measured as in the section above. GPU p95 / CPU p95 in ms, then the worst frame.

| Level | No load | `load=1`, day | `load=1`, night and storm | `load=1`, clear night | Fast route |
|---|---|---|---|---|---|
| low | 6.61 / 2.7, 17.2 | 7.03 / 4.4, 16.9 | 7.79 / 4.2, 17.9 | 7.60 / 4.2, 17.3 | 6.99 / 3.9, 17.0 |
| medium | 8.70 / 3.1, 16.9 | 10.21 / 5.0, 17.5 | 8.68 / 4.4, 17.0 | 10.65 / 5.3, 17.0 | 8.99 / 4.5, 17.0 |
| high | 9.47 / 3.2, 18.1 | 10.63 / 5.1, 18.1 | 8.73 / 4.7, 16.9 | 10.81 / 5.3, 17.3 | 9.72 / 4.4, 17.0 |
| ultra | 15.33 / 4.0, 17.0 | 15.34 / 7.0, 17.3 | 13.05 / 5.1, 17.1 | 15.70 / 7.0, 18.3 | 15.65 / 6.9, 33.3 |

All limits are met. The 40 people of the load test are the new ones. Against the table before, high with load went from 10.29 to 10.63 ms GPU and medium from 9.89 to 10.21; the difference is
within what two runs of the same code differ by, or a little over it. Download: 2.2 MB on phone and low, 3.0 on medium, 6.4 on high and ultra.

### Damage, sparks, water, motion blur and small activities

Measured as in the section above. GPU p95 / CPU p95 in ms, then the worst frame.

| Level | No load | `load=1`, day | `load=1`, night and storm | `load=1`, clear night | Fast route |
|---|---|---|---|---|---|
| low | 6.90 / 2.9, 17.0 | 7.26 / 4.3, 16.9 | 8.00 / 4.7, 22.6 | 7.63 / 4.4, 17.9 | 6.87 / 3.8, 16.9 |
| medium | 8.74 / 3.1, 16.9 | 9.98 / 4.9, 17.9 | 8.60 / 4.8, 16.9 | 10.35 / 4.9, 16.9 | 8.98 / 4.4, 50.1 |
| high | 9.50 / 3.3, 17.1 | 10.46 / 5.4, 18.0 | 8.48 / 5.0, 17.0 | 10.62 / 5.2, 17.3 | 9.65 / 4.4, 16.9 |
| ultra | 15.70 / 3.9, 17.0 | 15.63 / 6.6, 17.6 | 13.46 / 5.4, 33.4 | 16.13 / 7.2, 18.8 | 15.82 / 5.4, 17.6 |

Measured on 2026-12-29. Two of 44 runs missed their frame limit: one frame of 22.6 ms on low at night, and four frames within 1.2 s on the fast route on medium (up to 50.1 ms, with little work for the processor in them). Six repeats of these two had no frame over 17.5 ms. Motion blur (strong, ultra only, off by default) costs about 0.5 ms: GPU p95 16.21 without load and 16.20 with `load=1`, so slightly over the aim of 16. The first dent of a car takes 5 to 6 ms of the processor, later ones 2 to 3.

### Reading GPU times

The graphics chip lowers its clock when it has little to do, so `bench=1` hides savings: halving
the triangles did not change its figure. `tests/gpu-cost.js` keeps the chip busy with a fixed
extra load outside the timer (`src/debug/ballast.js`), and then repeats to about 0.1 ms. Compare
its figures only with each other, not with the limits. High, worst of ten downtown views:

| | ms |
|---|---|
| Whole frame, shadow map 2048 over 150 m | 6.0 |
| Whole frame, shadow map 1536 over 112 m, moved ahead of the camera | 4.8 |
| of which anti-aliasing (4x) | 1.5 |
| shadow map | 1.2 |
| walls | 1.2 |
| rooftop and wall relief | 0.7 |
| trees and scrub | 0.6 |
| ground | 0.6 |
| cars | 0.4 |
| roof edges and masts | 0.4 |
| lamp posts and signals | 0.3 |

Shader detail costs almost nothing: level 0 instead of 2 saved under 0.1 ms.

### Release check for v0.1.5

High with `load=1` at 22:00 in a storm, plugged in, 1920x1080, three runs: GPU p95 10.0 to 10.3 ms, CPU p95 6.0 ms, worst frame 17 ms.

### Real traffic and people

`load=1` is now 30 real cars with drivers and 40 real people, on every level. Measured as in the section above, median of three
with load. GPU p95 / CPU p95 in ms, then the worst frame.

| Level | No traffic | `load=1`, day | `load=1`, night and storm | `load=1`, clear night | Fast route |
|---|---|---|---|---|---|
| low | 6.70 / 3.0, 16.9 | 7.65 / 3.9, 16.9 | 8.01 / 4.3, 16.9 | 7.83 / 4.5, 16.9 | 7.24 / 4.3, 16.9 |
| medium | 8.84 / 3.3, 16.9 | 9.10 / 4.8, 16.9 | 9.03 / 4.1, 17.0 | 9.67 / 4.9, 16.9 | 9.29 / 4.8, 16.9 |
| high | 9.98 / 3.9, 17.0 | 9.81 / 5.0, 16.9 | 8.87 / 4.7, 17.0 | 10.00 / 5.3, 17.7 | 9.83 / 4.8, 16.9 |
| ultra | 15.95 / 3.9, 17.1 | 15.57 / 6.6 at most, 17.5 | 13.02 / 5.3 at most, 17.0 | 16.40 / 10.1 at most, 17.1 | 15.84 / 6.2, 17.0 |

All limits are met. The runs with traffic look no dearer than those without because the chip slows its clock when it has little to do.
At a steady clock, eight views, each with the whole crowd out: 0.40, 0.48 and 0.46 ms for low, medium and high amounts on the level high
(at most 0.8), and 0.27, 0.37 and 0.40 on the level low (at most 1.3, where many stand close by).
Deciding takes 0.5 ms of the processor a frame, 95th percentile 0.6 to 0.9; the limit for that is 2. An hour in the city, sped up:
112 MB at the end, 110 after 20 minutes, no jam.

### Release check for v0.3.6

With details that dissolve instead of switching on. Plugged in, 1920x1080, three runs with load, one without and one on the fast route.
GPU p95 / CPU p95 in ms (median of three), then the worst frame of all runs. Low was timed before the last change, which only concerns
ground with relief, and low has none.

| Level | No load | `load=1`, day | `load=1`, night and storm | Fast route |
|---|---|---|---|---|
| low | 7.02 / 3.1, 16.9 | 6.92 / 4.1, 17.4 | 7.30 / 4.3, 17.2 | 7.44 / 4.8, 16.9 |
| medium | 9.55 / 4.1, 17.0 | 9.49 / 5.0, 17.0 | 8.70 / 4.7, 16.9 | 10.25 / 5.8, 16.9 |
| high | 10.38 / 4.1, 16.9 | 10.28 / 5.5, 17.7 | 9.05 / 5.0, 83.4 | 10.57 / 6.0, 16.9 |
| ultra | 15.84 / 5.3, 16.9 | 16.38 / 8.0, 17.2 | 13.31 / 5.3, 17.1 | 16.53 / 7.4, 17.1 |

All limits are met but one: of nine runs on high at night, one had two slow frames close together (50.1 and 83.4 ms). The game's own work in them was
7.3 and 8.8 ms of the processor, and the other eight runs had no frame over 17 ms. Cause unknown. Ultra is at its aim of 16 ms, so anything new there has to be
paid for with a cut.

### Release check for v0.3.7

The new driving and the finer look together. Measured as for v0.3.6.

| Level | No load | `load=1`, day | `load=1`, night and storm | Fast route |
|---|---|---|---|---|
| low | 7.16 / 3.3, 16.9 | 6.88 / 4.0, 17.0 | 7.51 / 4.3, 16.9 | 7.79 / 5.1, 16.9 |
| medium | 9.57 / 4.0, 18.5 | 9.66 / 4.9, 50.1 | 8.82 / 4.8, 17.1 | 10.16 / 5.9, 17.0 |
| high | 10.31 / 4.4, 16.9 | 9.93 / 4.8, 17.1 | 9.17 / 4.9, 17.0 | 10.54 / 5.9, 17.0 |
| ultra | 16.15 / 6.3, 50.1 | 16.22 / 8.1, 17.1 | 13.26 / 5.2, 18.4 | 16.28 / 7.2, 16.9 |

Two runs missed a limit once: ultra without load (one frame of 50.1 ms) and medium with load (four, within half a second, while the chip itself
took up to 66 ms). The game's own work in them was at most 11 ms of the processor. Repeated nine times each, in turn with the version before the
look round: no frame over 18.3 ms in either. Night, nine runs each in turn: high 0 slow, low 1 (33.2 ms); the version before had none.

### The police (v0.4)

Measured on 2026-12-30 as above; "chase" is `load=1&chase=1`: the police after the player at the highest level all the time. Median of three runs, the others one run each. GPU p95 / CPU p95, worst frame.

| Level | No load | `load=1`, day | `load=1`, night and storm | Chase, day | Chase, night and storm | Fast route |
|---|---|---|---|---|---|---|
| low | 7.06 / 3.2, 16.9 | 6.64 / 3.9, 16.9 | 7.48 / 4.5, 83.3 | 6.72 / 4.2, 17.0 | 7.45 / 4.2, 16.9 | 7.56 / 4.9, 17.3 |
| medium | 9.66 / 3.7, 16.9 | 9.27 / 4.8, 16.9 | 8.82 / 4.7, 17.0 | 9.47 / 4.9, 17.5 | 8.84 / 5.0, 16.9 | 9.81 / 5.7, 16.9 |
| high | 10.02 / 4.0, 16.9 | 9.82 / 4.8, 17.4 | 9.11 / 5.2, 16.9 | 10.08 / 5.4, 17.5 | 9.26 / 5.3, 17.2 | 10.15 / 5.8, 16.9 |
| ultra | 15.34 / 5.1, 16.9 | 15.25 / 6.3, 17.4 | 12.66 / 5.9, 16.9 | 15.87 / 7.7, 17.9 | 12.82 / 5.2, 17.1 | 15.70 / 6.9, 17.3 |

A chase keeps every limit. Without one, a single run on low at night had four slow frames (up to 83.3 ms); nine repeats had none over 17.1 ms. The graphics cost
of the worst view on high is the same as before the police (2.77 and 2.70 ms, five loads each in turn).

### Release check for v0.4.0

Measured on 2026-12-31 as above, on the released code. A police car now comes when it is called however few cars are out, so there are more of them at night on low.

| Level | No load | `load=1`, day | `load=1`, night and storm | Chase, day | Chase, night and storm | Fast route |
|---|---|---|---|---|---|---|
| low | 7.16 / 3.8, 16.9 | 6.76 / 3.9, 17.0 | 7.37 / 4.4, 24.7 | 6.72 / 4.3, 17.6 | 7.45 / 4.4, 16.9 | 7.60 / 5.0, 16.8 |
| medium | 9.58 / 3.9, 16.9 | 9.59 / 5.3, 16.9 | 8.70 / 5.2, 17.1 | 9.49 / 5.4, 16.9 | 8.95 / 5.0, 18.1 | 9.93 / 5.9, 16.9 |
| high | 10.01 / 4.5, 16.9 | 10.09 / 5.3, 17.0 | 9.05 / 5.3, 16.9 | 10.29 / 5.4, 16.9 | 9.29 / 5.7, 17.0 | 10.95 / 6.3, 22.3 |
| ultra | 16.14 / 5.6, 17.0 | 16.08 / 6.9, 17.1 | 13.56 / 5.2, 16.9 | 16.23 / 8.3, 17.0 | 13.66 / 5.4, 17.0 | 16.37 / 7.3, 17.4 |

Every limit is met but one: of nine runs on low at night, one had a single frame of 24.7 ms. The game's own work in it was under 7 ms of the processor. The heaviest
frame of each of those runs took 11.5 to 20.7 ms of the processor, against 9.8 to 13.9 in v0.3.7, and all but that one came in time. Cause of the slow frame unknown.

A chase in the phone mode of desktop Chrome, driven with the touch buttons: 59.6 fps, 95th percentile 16.8 ms, worst frame 66.7 ms. Not measured on a real phone.

### Release check for v0.4.5

Measured on 2026-12-31 as above.

| Level | No load | `load=1`, day | `load=1`, night and storm | Chase, day | Chase, night and storm | Fast route |
|---|---|---|---|---|---|---|
| low | 7.19 / 3.2, 16.9 | 6.75 / 3.9, 17.0 | 7.35 / 4.3, 17.3 | 6.84 / 4.4, 16.9 | 7.59 / 4.5, 17.6 | 7.73 / 4.9, 16.9 |
| medium | 9.79 / 4.0, 16.8 | 9.47 / 5.2, 17.2 | 8.68 / 5.2, 17.1 | 9.52 / 5.1, 27.3 | 9.05 / 5.1, 50.1 | 10.25 / 6.1, 16.9 |
| high | 10.02 / 4.0, 16.9 | 10.10 / 5.2, 17.0 | 9.27 / 5.1, 16.9 | 10.19 / 6.0, 16.9 | 9.30 / 5.3, 17.1 | 10.65 / 6.0, 16.9 |
| ultra | 15.98 / 5.4, 17.2 | 16.22 / 8.1, 17.1 | 13.53 / 5.2, 18.4 | 16.33 / 7.9, 17.3 | 13.60 / 5.6, 17.2 | 16.33 / 7.5, 17.0 |

Every limit is met but one: medium in a chase has now and then a frame over 20 ms. By day 1 of 12 runs had one (27.3 ms), at night in a storm 2 of 27 had one or three
(up to 50.1 ms). The game's own work in them was under 8 ms of the processor. v0.4.0, run in turn with this version, had none in 15 runs at night, and this version none in its 15
either: too few to say whether it is new. Cause unknown.

A chase in the phone mode of desktop Chrome, with the touch buttons: 60 fps, 95th percentile 16.8 ms, worst frame 17.0 ms in one run and 33.4 ms in another. Not measured on a real phone.

### Release check for v0.5.0

Measured on 2027-01-01, plugged in, 1920x1080, in a visible window, v0.4.6 and v0.5.0 in turn. GPU p95 / CPU p95, slowest frame, in ms. Load is the median of three runs,
the others are one run each (low: six at night, three in a chase). The last column is a different road: the fastest avenue of the city in v0.4.6, the eastern straight (`route=ring`) in v0.5.0.

| Level | Version | `load=1`, day | `load=1`, night and storm | Chase, day | Avenue or eastern straight |
|---|---|---|---|---|---|
| low | 0.4.6 | 6.86 / 4.4, 17.0 | 7.32 / 4.4, 17.0 | 6.75 / 4.4, 17.2 | 7.67 / 4.9, 50.0 |
| low | 0.5.0 | 7.34 / 4.3, 17.2 | 7.78 / 4.5, 33.5 | 6.81 / 5.0, 17.0 | 9.60 / 2.5, 16.9 |
| medium | 0.4.6 | 9.55 / 5.1, 16.9 | 8.83 / 4.5, 16.9 | 9.59 / 5.1, 17.3 | 10.31 / 6.0, 16.9 |
| medium | 0.5.0 | 9.56 / 5.6, 17.0 | 8.97 / 5.0, 16.9 | 9.52 / 5.2, 16.9 | 12.34 / 2.9, 16.9 |
| high | 0.4.6 | 10.26 / 5.8, 16.9 | 9.33 / 6.1, 17.0 | 10.32 / 6.2, 16.9 | 10.57 / 6.3, 16.9 |
| high | 0.5.0 | 10.05 / 5.5, 16.9 | 9.31 / 5.5, 16.9 | 10.08 / 6.1, 17.7 | 13.11 / 3.1, 16.9 |
| ultra | 0.4.6 | 16.38 / 8.6, 17.0 | 13.24 / 5.9, 17.0 | 16.58 / 9.6, 17.2 | 16.19 / 7.9, 16.9 |
| ultra | 0.5.0 | 16.46 / 8.4, 17.2 | 13.25 / 5.5, 16.9 | 16.39 / 8.4, 17.3 | 14.36 / 3.1, 17.0 |

The first picture missed its target too. On high it took 2.49 s against 2.20 s in v0.4.0.
The eastern straight also exceeded 11 ms GPU p95 on medium and high without added load.
One of six runs on low at night had a single frame of 33.5 ms. It did not come back in the five repeats. Cause unknown.
No run on the eastern straight had a frame over 17 ms. One chase on low took 12.1 ms of GPU; two repeats took 6.8.

On high, five page loads each in turn, v0.4.0 and v0.5.0: first picture after 2.20 and 2.49 s (median), the graphics cost of the view at the start 6.13 and 6.57 ms.
Not measured on a real phone.

## Checking the eastern road (0.5.0)

Use the benchmark with `route=ring` for the long eastern straight. This checks streaming at speed.
Also drive the bends and junctions by hand. Compare first picture against 0.4.0 in alternating runs
at the same resolution, on mains power with other applications idle. Record the worst frame as well
as the frame count over 20 ms. A desktop run on phone settings cannot establish phone performance.

### Repair check for v0.5.1

These timings describe the first release candidate. The final build restored the original
city tree geometry, kept the lighter trees in the east and added module error handling.
Final build timings are unverified because other windows covered the benchmark.

On 2027-01-01, plugged in, visible Chrome, Intel Graphics 0x7DD5, 1920×1080.
The local server alternated v0.5.0 and v0.5.1 for each case. Each drive measured 20 seconds.
We replaced three pairs after foreground checks caught reminders or Teams above Chrome.
All 64 accepted runs reported 60 fps and zero frames over 20 ms. Ordinary desktop apps
remained open. No other test ran alongside the timings.

Each cell gives GPU p95 / CPU p95, then worst frame in ms. Load uses three runs, with the
median of each p95 and the worst frame across all three. Other cells use one run each.
Night is 22:00 in a storm. Load, night and chase use `load=1` downtown. The last three
columns use `route=ring` without load, with load, then with load at night in a storm.

| Level | Version | Load | Night storm | Chase | Ring | Ring loaded | Ring loaded in storm |
|---|---|---|---|---|---|---|---|
| low | 0.5.0 | 7.08 / 4.2, 17.0 | 7.81 / 4.4, 16.9 | 6.88 / 4.5, 16.9 | 9.49 / 2.6, 16.9 | 9.78 / 3.0, 19.5 | 10.58 / 3.0, 17.0 |
| low | 0.5.1 | 6.84 / 4.3, 17.0 | 7.56 / 4.5, 16.8 | 6.81 / 4.3, 16.9 | 8.46 / 2.9, 16.8 | 8.39 / 2.7, 16.9 | 9.61 / 2.9, 16.9 |
| medium | 0.5.0 | 9.73 / 5.8, 16.9 | 9.13 / 5.4, 16.9 | 9.65 / 5.2, 17.0 | 12.39 / 3.0, 16.9 | 12.29 / 3.5, 17.0 | 11.41 / 3.2, 16.9 |
| medium | 0.5.1 | 9.18 / 5.2, 17.1 | 8.78 / 5.0, 16.9 | 9.31 / 6.3, 16.9 | 10.88 / 3.0, 16.9 | 11.14 / 3.2, 16.9 | 10.31 / 3.6, 16.9 |
| high | 0.5.0 | 10.11 / 5.8, 17.0 | 9.28 / 5.3, 16.9 | 10.07 / 5.6, 16.8 | 12.99 / 3.0, 17.0 | 12.87 / 3.4, 17.5 | 11.77 / 3.6, 16.9 |
| high | 0.5.1 | 9.79 / 5.6, 17.5 | 9.10 / 5.3, 16.9 | 10.19 / 10.7, 16.9 | 11.49 / 3.1, 17.2 | 11.42 / 3.4, 16.9 | 10.68 / 3.3, 16.9 |
| ultra | 0.5.0 | 16.36 / 8.0, 17.0 | 13.73 / 6.1, 17.0 | 16.35 / 8.1, 17.3 | 14.25 / 3.3, 16.9 | 13.88 / 3.5, 16.9 | 14.65 / 3.7, 17.0 |
| ultra | 0.5.1 | 16.27 / 8.8, 16.9 | 13.67 / 5.6, 16.9 | 16.60 / 8.7, 18.9 | 13.80 / 3.4, 16.9 | 14.03 / 3.5, 16.9 | 14.48 / 3.5, 16.9 |

**First picture.** High, city 1, five fresh pages per version in turn. The end point was the
first animation frame that saw the game loop available. The final pair of medians was
2.214 s for v0.4.0 and 2.312 s for v0.5.1, 62 ms above the 2.25 s target. During the
following 1.5 seconds the five page averages came to 58.75 and 59.44 fps, worst frames
66.7 and 56.0 ms respectively. Those cold frames fall outside the driving benchmark.

Before edits, instrumentation gave 2.254 s and 2.571 s for v0.4.0 and v0.5.0.
Median phases in ms (individual medians need not sum to the total) were 629 / 624 until
the entry reached the progress setup, 483 / 491 through initial world setup, 41 / 104
until vehicle creation, 430 / 618 from vehicle creation through activities, east attachment
and other systems, 284 / 264 through chunk preload, and 427 / 419 in warm-up.
Only 8 ms of the new path was spent waiting at the worker join. The largest increase
was building systems. The marks cannot separate all costs inside that interval.

Starting the module graph directly with preload links cut a second fetch pass on the local
server. That trial took 2.294 s against 2.269 s. Starting shader compilation before chunk
building took 2.384 s against 2.283 s, so the original warm-up order stays. The combined
network still has to exist for routes and activities at startup. A separate five-pair
high comparison of v0.5.0 and v0.5.1 with `gpu-cost.js` measured 7.05 and 6.98 ms for
the worst view and 2.485 and 2.278 s for startup. Hosted and physical phone timings remain unmeasured.

**Tree cost.** Removing eastern trees only for diagnosis took loaded medium from 12.50 to
7.72 ms. The first lighter branches and crowns cut loaded high from 13.09 to 12.13 ms.
The second attempt spread fewer leaf cards toward the canopy surface and drew close foliage
first. It measured 11.60 ms on high and 10.92 on medium before the scenery edits. A high
storm frame reached 49.9 ms during that trial. Its cause is unknown. In the final comparison
the daytime loaded road still missed 11 ms by 0.14 ms on medium and 0.42 ms on high.
Both storm runs met 11 ms. Ultra loaded daylight rose 0.15 ms on the ring. High chase CPU
p95 rose from 5.6 to 10.7 ms in the replacement pair. Single runs do not establish a trend.
The field revision removed 128 structure records and 16 painted rectangles in city 1.
The solid structure list matched. Separate field GPU cost was not measured.
