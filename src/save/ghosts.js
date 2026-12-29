import { readPath } from '../activities/ghost-path.js';

const KEY = 'open-world:ghosts';
const VERSION = 1;
export const MOST_GHOSTS = 6;

/** Is this a ghost the game could have written? */
export function isGhost(g) {
  return g !== null && typeof g === 'object' && /^\d{1,4}\.\d{1,4}$/.test(g.rules) && Number.isSafeInteger(g.seed)
    && /^[a-z]{1,30}$/.test(g.car) && readPath(g.path, g.time) !== null;
}
const clean = ({ rules, seed, car, time, path }) => ({ rules, seed, car, time, path });

/**
 * Best runs, apart from the save because they are large. The oldest make room for new ones, also when the
 * browser's storage is full; the best times never depend on it.
 */
export function createGhostStore(storage) {
  let list = [];
  let newer = false; // written by a newer version: left alone
  try {
    const stored = JSON.parse(storage?.getItem(KEY) ?? 'null');
    newer = stored?.version > VERSION;
    if (stored?.version === VERSION && Array.isArray(stored.list)) list = stored.list.filter(isGhost).slice(-MOST_GHOSTS).map(clean);
  } catch {
    // Damaged or blocked: no ghosts.
  }
  const write = () => {
    if (newer) return false;
    for (let first = 0; first <= list.length; first++) {
      try {
        if (!storage) return false;
        if (first === list.length) storage.removeItem(KEY);
        else storage.setItem(KEY, JSON.stringify({ version: VERSION, list: list.slice(first) }));
        list = list.slice(first);
        return list.length > 0;
      } catch {
        // Full: try again without the oldest.
      }
    }
    return false;
  };
  return {
    all: () => list,
    get: (rules, seed, car) => list.find((g) => g.rules === rules && g.seed === seed && g.car === car) ?? null,
    /** @returns {boolean} whether the browser stored it */
    put(ghost) {
      list = [...list.filter((g) => g.rules !== ghost.rules || g.seed !== ghost.seed || g.car !== ghost.car), clean(ghost)].slice(-MOST_GHOSTS);
      return write();
    },
    replace(next) {
      list = next.slice(-MOST_GHOSTS).map(clean);
      return write();
    },
  };
}
