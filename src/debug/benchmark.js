import { findPath, LANE_WIDTH, nearestLanePoint } from '../roads/lane-graph.js';
import { lengthsOf, offsetLine, pointAlong, tightestRadius } from '../roads/polyline.js';
import { CAMERA } from '../config.js';
import { createFrameLog } from './frame-log.js';

/** The same line with a point every few metres: aiming at a far one would cut the corner before it. */
function closeSet(points, apart = 4) {
  return points.flatMap((p, i) => {
    if (!i) return [p];
    const q = points[i - 1];
    const steps = Math.max(1, Math.ceil(Math.hypot(p.x - q.x, p.z - q.z) / apart));
    return Array.from({ length: steps }, (_, k) => ({ ...p, x: q.x + ((p.x - q.x) * (k + 1)) / steps, z: q.z + ((p.z - q.z) * (k + 1)) / steps }));
  });
}

/**
 * Drives a car around the lane graph with the normal controls.
 * @param {{ x: number, z: number, radius: number } | null} area keep to roads near a point
 * @param {{ x: number, z: number }[] | null} course follow these points instead, once
 * @returns {{ stats: { metres: number, recoveries: number }, step: () => void, stop: () => void }}
 */
export function createAutopilot(ctx, vehicleId, area = null, course = null) {
  const line = course && closeSet(course);
  const { graph } = ctx.plan.network;
  const transform = ctx.entities.get(vehicleId, 'transform');
  const vehicle = ctx.entities.get(vehicleId, 'vehicle');
  let points = [];
  let index = 0;
  let leg = 0;
  let stuckSteps = 0;
  const stats = { metres: 0, recoveries: 0 };
  const goals = graph.nodes.filter((n) => !area || Math.hypot(n.x - area.x, n.z - area.z) < area.radius);

  const plan = () => {
    if (course) {
      points = line;
      return;
    }
    const { x, z } = transform.current.position;
    const start = nearestLanePoint(graph, x, z).edge;
    leg += 1;
    const goal = goals[(start.to + leg * 251) % goals.length].id;
    const path = findPath(graph, start.to, goal) ?? [];
    points = [start.points[start.points.length - 1]];
    for (const id of path) points.push(...graph.edges[id].points.slice(1).map((p) => ({ ...p, speed: graph.edges[id].speed })));
    index = 0;
  };
  if (!course) ctx.vehicles.returnToRoad(vehicleId);
  plan();

  return {
    stats,
    /** Begin the course again, after the car was put back. */
    restart() {
      index = 0;
    },
    step() {
      const { position, rotation } = transform.current;
      stats.metres += Math.abs(vehicle.speed) / 60;
      stuckSteps = Math.abs(vehicle.speed) < 1 ? stuckSteps + 1 : 0;
      if (stuckSteps > 90) {
        stuckSteps = 0;
        stats.recoveries += 1;
        ctx.vehicles.returnToRoad(vehicleId);
        plan();
        // On a course the car may now stand before a corner it had already aimed past.
        const { x, z } = transform.current.position;
        const away = (p) => Math.hypot(p.x - x, p.z - z);
        if (course) for (let i = index - 1; i >= Math.max(0, index - 12); i--) if (away(points[i]) < away(points[index])) index = i;
      }
      const reach = 5 + Math.abs(vehicle.speed) * 0.35;
      while (index < points.length && Math.hypot(points[index].x - position.x, points[index].z - position.z) < reach) index += 1;
      if (index >= points.length) {
        if (course) index = points.length - 1;
        else plan();
      }
      const goal = points[index];
      const dx = goal.x - position.x;
      const dz = goal.z - position.z;
      const fx = -2 * (rotation.x * rotation.z + rotation.w * rotation.y);
      const fz = -(1 - 2 * (rotation.x ** 2 + rotation.y ** 2));
      const angle = Math.atan2(fx * dz - fz * dx, fx * dx + fz * dz); // > 0 means turn right
      // Slow down for the sharpest corner within braking distance.
      let limit = goal.speed ?? 12;
      let travelled = Math.hypot(dx, dz);
      for (let i = index; i + 1 < points.length && travelled < 45; i++) {
        const slow = points[i + 1].speed ?? 12;
        limit = Math.min(limit, Math.sqrt(slow * slow + 2 * 7 * travelled));
        travelled += Math.hypot(points[i + 1].x - points[i].x, points[i + 1].z - points[i].z);
      }
      ctx.input.simulate('right', angle > 0.05);
      ctx.input.simulate('left', angle < -0.05);
      ctx.input.simulate('forward', vehicle.speed < limit - 0.5);
      ctx.input.simulate('back', vehicle.speed > limit + 1.5);
    },
    stop() {
      for (const action of ['right', 'left', 'forward', 'back']) ctx.input.simulate(action, false);
    },
  };
}

/** Where the city is densest; the route the performance budget is measured on. */
export const DOWNTOWN_ROUTE = { x: -110, z: 20, radius: 170 };

/** Straights outside the city, from their end to their start. */
const STRAIGHTS = {
  ring: [{ x: 1360, z: -675 }, { x: 1360, z: 675 }],
  bridge: [{ x: -1160, z: 620 }, { x: -130, z: 620 }],
  quay: [{ x: -1120, z: 260 }, { x: -700, z: 260 }],
};

/** The straightest avenue from the south end of the city to the north end, driven flat out. */
function planFastRoute(plan, straight) {
  const { cityRect, roads, segments } = plan.network;
  let best = null;
  for (const road of roads) {
    if (road.axis !== 'z' || road.kind !== 'avenue') continue;
    const parts = segments.filter((s) => s.roadId === road.id).sort((a, b) => a.points[0].z - b.points[0].z);
    const line = parts.flatMap(({ points }, i) => (i ? points.slice(1) : points));
    if (line[0].x < cityRect.x0 + 60 || line[0].x > cityRect.x1 - 40) continue;
    const radius = tightestRadius(line);
    if (!best || radius > best.radius) best = { line, radius };
  }
  if (straight) best = { line: STRAIGHTS[straight] };
  const points = offsetLine([...best.line].reverse(), LANE_WIDTH / 2);
  const path = { points, lengths: lengthsOf(points) };
  const length = path.lengths[path.lengths.length - 1];
  const start = pointAlong(path, 20);
  const steps = Math.floor((length - 40) / 12);
  const course = Array.from({ length: steps }, (_, i) => ({ ...pointAlong(path, 32 + i * 12), speed: Infinity }));
  const end = pointAlong(path, length - 20);
  course.push({ x: end.x + end.dirX * 200, z: end.z + end.dirZ * 200, speed: Infinity });
  return { x: start.x, z: start.z, yaw: Math.atan2(-start.dirX, -start.dirZ), end, course };
}
const FAST_BRAKING = 25; // metres before the end where the car goes back to the start
const SETTLE = 1.5; // seconds after going back that are not measured
const TURN_EVERY = 5; // seconds
const TURN_SECONDS = 0.25; // to look the other way

const PROGRESS = 'open-world:bench';

/** Levels already measured by this benchmark before the page was reloaded. */
export function readProgress() {
  const saved = JSON.parse(sessionStorage.getItem(PROGRESS) ?? 'null');
  return saved?.page === location.search ? saved : { results: [] };
}

const WARM_UP = 3;
const GAP = 0.4; // seconds between frames that mean the window was hidden

/**
 * ?bench=1 drives downtown and reports frame times.
 *   quality=low,medium,high   run several levels, each on a fresh page
 *   size=1920x1080            render at a fixed resolution, whatever the window
 *   seconds=20                length of each run
 *   route=ring                the same drive on the eastern straight
 *   route=bridge, route=quay  the same over the bridge, and along the cranes of the island
 *   route=fast                the coupe flat out along the longest avenue, again and again
 *   turns=5                   look behind quickly this many times on the way
 *   load=1                    add stand-ins for v0.3: 30 awake cars and 40 people
 */
export function createBenchmark(ctx, { qualities, seconds = 20, load = null, chase = null, route: asked = null, turns = 0 }) {
  const { results } = readProgress();
  const queue = qualities.slice(results.length);
  let run = null;
  const route = asked === 'fast' || STRAIGHTS[asked] ? planFastRoute(ctx.plan, STRAIGHTS[asked] && asked) : null;
  const log = createFrameLog(ctx);
  let interruptions = 0;
  const gaps = [];
  let battery = null; // Chrome only
  navigator.getBattery?.().then((b) => (battery = b)).catch(() => {});
  const power = () => (battery ? (battery.charging ? 'plugged in' : 'battery') : 'unknown');

  const begin = () => {
    const { x, z } = route ? { x: route.x, z: route.z } : DOWNTOWN_ROUTE;
    if (ctx.qualityName !== queue[0]) ctx.setQuality(queue[0]);
    if (run === null) {
      const coupe = [...ctx.entities.all('vehicle')].find(([, vehicle]) => vehicle.type === 'coupe' && vehicle.car)?.[0];
      const car = route ? coupe : ctx.vehicles.nearest(ctx.player.transform.current.position);
      if (car === null || car === undefined) return;
      ctx.player.enterCar(car);
    }
    ctx.world.preload(x, z);
    const id = ctx.player.state.vehicleId;
    ctx.vehicles.placeCar(id, x, 1, z, route ? route.yaw : 0);
    run = { autopilot: route ? createAutopilot(ctx, id, null, route.course) : createAutopilot(ctx, id, DOWNTOWN_ROUTE), time: 0, turned: 0, turnLeft: 0, topSpeed: 0, settle: 0, power: power(), frames: [], cpu: [], gpu: [], physics: [], audio: [], calls: 0, triangles: 0, interruptions };
    log.clear(true);
    load?.start();
  };

  ctx.profiler.onGpu = (ms) => {
    if (!run || run.time <= WARM_UP || run.settle > 0) return;
    run.gpu.push(ms);
    log.gpu(run.time, ms);
  };

  /** Swing the camera half a circle with the mouse, as a player would. */
  const turnCamera = (dt) => {
    if (run.turned < turns && run.time > WARM_UP + TURN_EVERY * run.turned + 2) {
      run.turned += 1;
      run.turnLeft = Math.PI;
      log.turn(run.time);
    }
    if (run.turnLeft <= 0) return;
    const angle = Math.min(run.turnLeft, (Math.PI * dt) / TURN_SECONDS);
    run.turnLeft -= angle;
    ctx.input.simulateLook(angle / (CAMERA.mouseSensitivity * ctx.settings.values.sensitivity), 0);
  };

  /** Back to the south end. The long frame this causes is left out of the figures. */
  const restartRoute = () => {
    ctx.world.preload(route.x, route.z);
    ctx.vehicles.placeCar(ctx.player.state.vehicleId, route.x, 1, route.z, route.yaw);
    run.autopilot.restart();
    run.settle = SETTLE;
  };

  return {
    results,
    done: false,
    fixedUpdate(dt) {
      if (this.done) return;
      if (!run) begin();
      run?.autopilot.step();
      if (run && route) {
        const { vehicleId } = ctx.player.state;
        run.topSpeed = Math.max(run.topSpeed, ctx.entities.get(vehicleId, 'vehicle').speed);
        const { x, z } = ctx.entities.get(vehicleId, 'transform').current.position;
        if ((route.end.x - x) * route.end.dirX + (route.end.z - z) * route.end.dirZ < FAST_BRAKING) restartRoute();
      }
      load?.fixedUpdate?.(dt);
      chase?.fixedUpdate(dt);
    },
    update(rawDt) {
      if (this.done || !run) return;
      load?.update(rawDt);
      if (rawDt > GAP && run.time > 1) {
        // The browser stopped drawing, usually because the window was covered. Measure this level again.
        interruptions += 1;
        gaps.push(`${rawDt.toFixed(1)} s at ${run.time.toFixed(1)}, window ${document.hidden ? 'hidden' : 'visible'}, page age ${(performance.now() / 1000).toFixed(0)} s`);
        run.autopilot.stop();
        begin();
        return;
      }
      log.add(rawDt * 1000);
      if (run.settle > 0) {
        run.settle -= Math.min(rawDt, 0.05);
        log.clear();
        return;
      }
      run.time += Math.min(rawDt, 0.05); // a long compile must not eat the warm-up
      if (run.time < WARM_UP) return;
      if (turns) turnCamera(Math.min(rawDt, 0.05));
      const { info } = ctx.renderer;
      run.frames.push(rawDt * 1000);
      log.keep(run.time);
      run.cpu.push(ctx.profiler.cpuMs);
      run.physics.push(ctx.physics.stepMs);
      run.audio.push(ctx.profiler.marks.audio);
      run.calls = Math.max(run.calls, info.render.calls);
      run.triangles = Math.max(run.triangles, info.render.triangles);
      if (run.time < WARM_UP + seconds) return;
      run.autopilot.stop();
      const ended = power();
      results.push({ ...summarise(ctx, run), ...log.report(), ...(gaps.length && { gaps: gaps.splice(0) }), ...(route && { topSpeedKmh: Math.round(run.topSpeed * 3.6) }), power: ended === run.power || run.power === 'unknown' ? ended : `${run.power}, then ${ended}` });
      queue.shift();
      interruptions = 0;
      this.done = true;
      if (queue.length) {
        // Anti-aliasing is fixed when the page loads, so every level gets a fresh page.
        sessionStorage.setItem(PROGRESS, JSON.stringify({ page: location.search, results }));
        location.reload();
        return;
      }
      sessionStorage.removeItem(PROGRESS);
      this.finished = true;
      const gl = ctx.renderer.getContext();
      const gpu = gl.getExtension('WEBGL_debug_renderer_info');
      const report = { gpu: gpu ? gl.getParameter(gpu.UNMASKED_RENDERER_WEBGL) : 'unknown', load: Boolean(load), results };
      ctx.showPanel('Benchmark', JSON.stringify(report, null, 1));
    },
  };
}

const mean = (list) => list.reduce((a, b) => a + b, 0) / Math.max(1, list.length);
const spread = (list) => {
  if (!list.length) return null;
  const sorted = [...list].sort((a, b) => a - b);
  return { average: +mean(list).toFixed(2), p95: +sorted[Math.floor(sorted.length * 0.95)].toFixed(2), worst: +sorted[sorted.length - 1].toFixed(2) };
};

/** How evenly frames arrive. */
const intervals = (frames) => {
  const sorted = [...frames].sort((a, b) => a - b);
  const at = (share) => +sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))].toFixed(1);
  return { p5: at(0.05), median: at(0.5), p95: at(0.95), p99: at(0.99), over1_5xMedian: frames.filter((f) => f > at(0.5) * 1.5).length };
};

function summarise(ctx, run) {
  const canvas = ctx.renderer.domElement;
  return {
    quality: ctx.qualityName,
    render: `${canvas.width} x ${canvas.height}`,
    antialias: ctx.renderer.getContext().getContextAttributes().antialias,
    fps: +(1000 / mean(run.frames)).toFixed(1),
    worstFrameMs: +Math.max(...run.frames).toFixed(1),
    intervalMs: intervals(run.frames),
    framesOver20Ms: run.frames.filter((f) => f > 20).length,
    cpuMs: spread(run.cpu),
    physicsMs: spread(run.physics),
    audioMs: spread(run.audio),
    gpuMs: spread(run.gpu),
    slowestBuildMs: +ctx.world.stats.slowestBuildMs.toFixed(1),
    maxDrawCalls: run.calls,
    maxTriangles: run.triangles,
    metresDriven: Math.round(run.autopilot.stats.metres),
    recoveries: run.autopilot.stats.recoveries,
    interruptions: run.interruptions,
  };
}
