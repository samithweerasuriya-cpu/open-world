/**
 * The benchmark with rows of bins down the middle of every downtown lane, so that the car and the
 * stand-in traffic knock them over all the time. Open ./?debug=1&quality=high&size=1920x1080 on
 * a fresh page in Chrome, in a visible window, then:
 *   (await import('./tests/bins-load.js')).start()
 * The figures appear on the page after about 25 seconds, and in `window.binsResult`.
 * `start({ spacing: 0 })` gives the same run without bins.
 * `hits.byPlayer` is low because a bin pushed over by another bin counts for no car.
 */
import { createBenchmark, DOWNTOWN_ROUTE } from '../src/debug/benchmark.js';
import { createCrowdLoad } from '../src/debug/crowd-load.js';
import { PLAY_LIMIT } from '../src/config.js';
import { chunkKey, chunkOf } from '../src/world/city-plan.js';

const MARGIN = 60; // metres past the route, since the car may cut through there

/** Chunks read their props when they load, so everything has to unload first. */
function unloadAll(game) {
  const { x } = DOWNTOWN_ROUTE;
  const far = x > 0 ? -PLAY_LIMIT + 20 : PLAY_LIMIT - 20;
  game.focus.position.set(far, 0, far);
  game.focus.velocity.set(0, 0, 0);
  game.camera.position.set(far, 2, far);
  game.world.fixedUpdate();
  game.world.update(0);
}

function addRows(game, spacing) {
  const { x, z, radius } = DOWNTOWN_ROUTE;
  let added = 0;
  for (const { points } of game.plan.network.graph.edges) {
    for (let i = 0; i + 1 < points.length; i++) {
      const a = points[i];
      const b = points[i + 1];
      const length = Math.hypot(b.x - a.x, b.z - a.z);
      for (let d = spacing / 2; d < length; d += spacing) {
        const px = a.x + ((b.x - a.x) * d) / length;
        const pz = a.z + ((b.z - a.z) * d) / length;
        if (Math.hypot(px - x, pz - z) > radius + MARGIN) continue;
        const chunk = game.plan.chunks.get(chunkKey(chunkOf(px), chunkOf(pz)));
        chunk.props.push({ type: 'bin', x: px, y: Math.max(0, game.plan.terrain.height(px, pz)), z: pz, yaw: 0, scale: 1 });
        added += 1;
      }
    }
  }
  return added;
}

export function start({ game = window.openWorld, spacing = 4, seconds = 20, load = true } = {}) {
  game.loop.paused = true;
  unloadAll(game);
  const placed = spacing > 0 ? addRows(game, spacing) : 0;
  const { position } = game.player.transform.current;
  game.focus.position.copy(position);
  game.world.preload(position.x, position.z); // the ground under the player's first car
  const hits = { all: 0, byPlayer: 0 };
  game.events.on('prop_hit', ({ type, vehicleId }) => {
    if (type !== 'bin') return;
    hits.all += 1;
    if (vehicleId === game.player.state.vehicleId) hits.byPlayer += 1;
  });
  const awake = [];
  const bench = createBenchmark(game, { qualities: [game.qualityName], seconds, load: load ? createCrowdLoad(game) : null });
  game.vitals.health.least = 1;
  game.autoQuality.enabled = false;
  // The loop holds on to its own functions, so step in through the first and last things they call.
  const { vitals, hud } = game;
  const step = vitals.fixedUpdate;
  const draw = hud.update;
  vitals.fixedUpdate = (dt) => {
    bench.fixedUpdate(dt);
    step.call(vitals, dt);
  };
  hud.update = (dt) => {
    draw.call(hud, dt);
    if (bench.finished) return;
    bench.update(dt);
    awake.push(game.world.propBodies.awakeCount);
    if (!bench.finished) return;
    awake.sort((a, b) => a - b);
    window.binsResult = { placed, hits, awakeMedian: awake[awake.length >> 1], awakeMost: awake[awake.length - 1], ...bench.results[0] };
  };
  game.resume();
}
