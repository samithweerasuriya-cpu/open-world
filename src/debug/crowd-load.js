import { CROWD, TRAFFIC } from '../config.js';

/** ?bench=1&load=1: all the traffic and all the people there can be, whatever the hour. */
export function createCrowdLoad(ctx) {
  return {
    start() {
      ctx.traffic.setAmount(TRAFFIC.most);
      ctx.traffic.setShare(1);
      ctx.walkers.setAmount(CROWD.most);
      ctx.walkers.setShare(1);
    },
    update() {},
  };
}
