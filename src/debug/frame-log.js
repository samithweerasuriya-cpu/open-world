const SIZE = 4; // the slow frame and the three before it
const KEEP = 40;
const HEAVIEST = 6;
const SLOW_MS = 25; // 1.5 times a 60 Hz frame
const GPU_SPIKE_MS = 15;
const TURN_WATCH = 1.2; // seconds from the start of a turn

/**
 * Remembers what the last few frames did, so a late frame can be explained. A frame arrives
 * late because of the work before it, so each entry lists the earlier frames too.
 */
export function createFrameLog(ctx) {
  const { profiler, renderer } = ctx;
  const names = Object.keys(profiler.marks);
  const ring = Array.from({ length: SIZE }, () => ({ interval: 0, cpu: 0, physics: 0, geometries: 0, programs: 0, marks: { ...profiler.marks } }));
  const slow = [];
  const heavy = []; // most CPU time first
  const gpuSpikes = [];
  const turns = [];
  let count = 0;
  let geometries = 0;
  let programs = 0;

  const describe = (row) => {
    const parts = names.filter((n) => row.marks[n] >= 0.3).map((n) => `${n} ${row.marks[n].toFixed(1)}`);
    if (row.geometries) parts.push(`geometries ${row.geometries > 0 ? '+' : ''}${row.geometries}`);
    if (row.programs) parts.push(`shaders +${row.programs}`);
    return `${row.interval.toFixed(1)} ms: cpu ${row.cpu.toFixed(1)}, physics ${row.physics.toFixed(1)}, ${parts.join(', ')}`;
  };

  return {
    /** Call at the end of every frame, before the profiler closes it. */
    add(interval) {
      const row = ring[count % SIZE];
      count += 1;
      row.interval = interval;
      row.cpu = performance.now() - profiler.startedAt;
      row.physics = ctx.physics.stepMs;
      for (const name of names) row.marks[name] = profiler.marks[name];
      const { info } = renderer;
      row.geometries = info.memory.geometries - geometries;
      row.programs = info.programs.length - programs;
      geometries = info.memory.geometries;
      programs = info.programs.length;
    },
    /** A GPU reading. It arrives a few frames after the frame it belongs to. */
    gpu(time, ms) {
      if (ms > GPU_SPIKE_MS && gpuSpikes.length < KEEP) gpuSpikes.push({ readAt: +time.toFixed(2), ms: +ms.toFixed(1) });
    },
    /** Watch the uploads and frame times of the camera turn that starts now. */
    turn(time) {
      turns.push({ at: +time.toFixed(2), worstMs: 0, worstCpu: 0, uploads: 0, mostInOneFrame: 0 });
    },
    keep(time) {
      const now = ring[(count - 1) % SIZE];
      const turn = turns[turns.length - 1];
      if (turn && time - turn.at < TURN_WATCH) {
        turn.worstMs = Math.max(turn.worstMs, +now.interval.toFixed(1));
        turn.worstCpu = Math.max(turn.worstCpu, +now.cpu.toFixed(1));
        turn.uploads += Math.max(0, now.geometries);
        turn.mostInOneFrame = Math.max(turn.mostInOneFrame, now.geometries);
      }
      if (heavy.length < HEAVIEST || now.cpu > heavy[heavy.length - 1].cpu) {
        heavy.push({ cpu: now.cpu, text: `at ${time.toFixed(2)}, ${describe(now)}` });
        heavy.sort((a, b) => b.cpu - a.cpu);
        heavy.length = Math.min(heavy.length, HEAVIEST);
      }
      if (now.interval < SLOW_MS || slow.length >= KEEP) return;
      const rows = [];
      for (let i = Math.max(0, count - SIZE); i < count; i++) rows.push(describe(ring[i % SIZE]));
      slow.push({ at: +time.toFixed(2), frames: rows });
    },
    /** Forget the last frames, and with `all` the slow ones kept so far. */
    clear(all = false) {
      count = 0;
      if (all) slow.length = heavy.length = gpuSpikes.length = turns.length = 0;
    },
    report: () => ({ slow, gpuSpikes, ...(turns.length && { turns }), heaviestCpu: heavy.map((h) => h.text) }),
  };
}
