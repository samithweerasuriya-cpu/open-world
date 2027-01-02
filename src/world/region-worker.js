import { REGION_PLANS } from './region-plans.js';

/** Plans one region away from the game, so that no frame waits for it. */
self.onmessage = ({ data: [id, ...args] }) => {
  const work = REGION_PLANS[id](...args);
  let result;
  do result = work.next(); while (!result.done);
  self.postMessage(result.value);
};
