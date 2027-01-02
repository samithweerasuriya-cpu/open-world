import { planDecks, quayOf } from '../world/plan-waterfront.js';

/**
 * Where a motorboat can lie: beside the two narrow docks, and at the quay of the boardwalk. Each has its bow to the open sea or along
 * the quay, and a deck within a step of it.
 * @returns {{ id: string, x: number, z: number, yaw: number }[]}
 */
export function planBerths(plan) {
  const { cityRect } = plan.network;
  const [boardwalk, ...docks] = planDecks(cityRect);
  const quay = quayOf(cityRect);
  const berths = docks.filter((d) => !d.cargo).map((d, i) => ({ id: `dock${i + 1}`, x: d.x0 + 3.5, z: d.z1 + 1.7, yaw: Math.PI / 2 }));
  berths.push({ id: 'quay', x: boardwalk.x0 - 2.3, z: (quay.z0 + quay.z1) / 2, yaw: 0 });
  return berths;
}
