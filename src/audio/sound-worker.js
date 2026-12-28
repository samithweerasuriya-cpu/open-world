import { computeLoops } from './loops.js';
import { computeSounds } from './sounds.js';

/** Computes every sound beside the loading of the city and hands each one over. An empty message ends it. */
for (const compute of [computeSounds, computeLoops]) {
  for (const { id, data, rate } of compute()) postMessage({ id, data, rate }, [data.buffer]);
}
postMessage(null);
