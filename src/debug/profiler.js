/**
 * CPU time per frame, and GPU time where the browser exposes timer queries. CPU time is all
 * JavaScript in a frame: physics steps, game logic and issuing draw calls.
 */
export function createProfiler(renderer) {
  const gl = renderer.getContext();
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  const free = [];
  const waiting = [];
  let active = null;
  let started = 0;
  let unread = null;
  /** Milliseconds spent this frame on work that comes in lumps. */
  const marks = { solids: 0, build: 0, show: 0, unload: 0, props: 0, draw: 0 };
  const profiler = {
    hasGpu: Boolean(ext),
    cpuMs: 0,
    get startedAt() {
      return started;
    },
    gpuMs: null,
    marks,
    /** Milliseconds this frame spent on building the city and taking it down. */
    get buildMs() {
      return marks.solids + marks.build + marks.show + marks.unload;
    },
    /** The newest GPU time, once; null when there is nothing new. */
    takeGpu() {
      const ms = unread;
      unread = null;
      return ms;
    },
    /** Add the time since `since` to a mark. */
    mark(name, since) {
      marks[name] += performance.now() - since;
    },
    /** @type {((ms: number) => void) | null} */
    onGpu: null,
    beginFrame() {
      started = performance.now();
      for (const name in marks) marks[name] = 0;
    },
    endFrame() {
      profiler.cpuMs = performance.now() - started;
    },
    beginGpu() {
      if (!ext || waiting.length > 6) return;
      active = free.pop() ?? gl.createQuery();
      gl.beginQuery(ext.TIME_ELAPSED_EXT, active);
    },
    endGpu() {
      if (active) {
        gl.endQuery(ext.TIME_ELAPSED_EXT);
        waiting.push(active);
        active = null;
      }
      if (!waiting.length || !gl.getQueryParameter(waiting[0], gl.QUERY_RESULT_AVAILABLE)) return;
      const query = waiting.shift();
      if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) {
        profiler.gpuMs = gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6;
        unread = profiler.gpuMs;
        profiler.onGpu?.(profiler.gpuMs);
      }
      free.push(query);
    },
  };
  return profiler;
}
