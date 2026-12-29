import { PORT_CALDER } from './port-calder.js';

/** The world being played. */
export const WORLD = PORT_CALDER;

/** One of a table of likelihoods that add up to 1. @param {Record<string, number>} table @param {number} roll 0 to 1 */
export function pickShare(table, roll) {
  const ids = Object.keys(table);
  let sum = 0;
  return ids.find((id) => roll < (sum += table[id])) ?? ids.at(-1);
}
