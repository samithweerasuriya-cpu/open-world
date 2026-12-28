# Performance measurements

The limits and rules are in `CLAUDE.md`. These are the figures behind them, from the reference
machine (Chrome, Intel integrated graphics).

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
  may be the paint of the 30 moving cars, which `tests/gpu-cost.js` does not have.
- `tests/gpu-cost.js` on medium, worst view, five page loads each: 5.04 ms on main, 5.02 ms new.
- A third session was disturbed: other work on the laptop raised CPU p95 from 6 to 17 ms on every version.
  Its figures are left out.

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
