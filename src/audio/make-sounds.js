import { LOOPS, makeLoops } from './loops.js';
import { keepSound, makeSounds, SOUNDS } from './sounds.js';

const PATIENCE = 8000; // ms without a word from the worker

/** Whether nothing is missing. The browser may still hold older files for the worker than for the game. */
const complete = (buffers) =>
  Object.entries(SOUNDS).every(([id, { variants }]) => buffers[id]?.length === variants) && LOOPS.every((id) => buffers[id]?.length === 1);

/**
 * Starts making all sounds in a worker, so that loading takes no longer for them.
 * @param {Record<string, AudioBuffer[]>} buffers filled in
 * @param {() => Worker} [open] tests pass their own
 * @returns {{ finish: (progress: { reach: (done: number) => Promise<void> }) => Promise<void> }} finish waits for
 *   them; without a working worker it makes them itself
 */
export function startMakingSounds(buffers, open = () => new Worker(new URL('./sound-worker.js', import.meta.url), { type: 'module' })) {
  const made = {};
  const answered = new Promise((resolve) => {
    let worker = null;
    let timer = 0;
    const end = () => {
      clearTimeout(timer);
      worker?.terminate();
      resolve();
    };
    const wait = () => {
      clearTimeout(timer);
      timer = setTimeout(end, PATIENCE);
    };
    try {
      worker = open();
      worker.onerror = (event) => {
        event.preventDefault?.();
        end();
      };
      worker.onmessage = ({ data: sound }) => {
        if (!sound) return end();
        keepSound(made, sound);
        wait();
      };
      wait();
    } catch {
      end();
    }
  });
  return {
    async finish(progress) {
      await answered;
      if (complete(made)) {
        Object.assign(buffers, made);
        return;
      }
      for (const make of [makeSounds, makeLoops]) for (const done of make(buffers)) await progress.reach(0.98 + done * 0.02);
    },
  };
}
