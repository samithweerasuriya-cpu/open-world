import { MOST_PATH_TEXT, readPath } from '../activities/ghost-path.js';
import { isRecordKey } from '../activities/race.js';

const KEY = 'open-world:ghosts';
const VERSION = 1;
export const MOST_GHOSTS = 12;
/** Bytes the ghosts can take in a file: the longest paths, and what stands around each. */
export const MOST_GHOST_BYTES = MOST_GHOSTS * (MOST_PATH_TEXT + 400);

/** Is this a ghost the game could have written? */
export function isGhost(g) {
  return g !== null && typeof g === 'object' && /^\d{1,4}\.\d{1,4}$/.test(g.rules) && Number.isSafeInteger(g.seed)
    && isRecordKey(g.car) && readPath(g.path, g.time) !== null;
}
const clean = ({ rules, seed, car, time, path }) => ({ rules, seed, car, time, path });

const sameRun = (a, b) => a.rules === b.rules && a.seed === b.seed && a.car === b.car;

/**
 * Best runs, apart from the save because they are large. The oldest make room for new ones, also when the
 * browser's storage is full; the best times never depend on it. Other tabs write here too, so every change starts
 * from what is stored, and of two runs with the same car in the same city the faster one stays.
 * @param {Storage | null} storage
 * @param {() => boolean} [mayWrite] false once the save belongs to another tab
 */
export function createGhostStore(storage, mayWrite = () => true) {
  let list = [];
  let held = null;
  /** @returns {{ newer: boolean, list: object[] }} newer: written by a newer version, which is left alone */
  const read = () => {
    try {
      const stored = JSON.parse(storage?.getItem(KEY) ?? 'null');
      if (stored?.version > VERSION) return { newer: true, list: [] };
      if (stored?.version === VERSION && Array.isArray(stored.list)) return { newer: false, list: stored.list.filter(isGhost).slice(-MOST_GHOSTS).map(clean) };
    } catch {
      // Damaged or blocked: no ghosts.
    }
    return { newer: false, list: [] };
  };
  /** Only this tab's own ones that nobody has a faster run for go in front, as the oldest. */
  const merge = (stored) => {
    const mine = list.filter((g) => !stored.some((s) => sameRun(s, g)));
    const both = stored.map((s) => {
      const own = list.find((g) => sameRun(s, g));
      return own && own.time < s.time ? own : s;
    });
    return [...mine, ...both].slice(-MOST_GHOSTS);
  };
  /** The newest ones that fit. What was stored stays when nothing does. @returns {boolean} */
  const write = () => {
    for (let first = 0; storage && first < list.length; first++) {
      try {
        storage.setItem(KEY, JSON.stringify({ version: VERSION, list: list.slice(first) }));
        list = list.slice(first);
        return true;
      } catch {
        // Full: try again without the oldest.
      }
    }
    return false;
  };
  list = read().list;
  return {
    all: () => list,
    get: (rules, seed, car) => list.find((g) => g.rules === rules && g.seed === seed && g.car === car) ?? null,
    /** Look at what other tabs have stored. */
    sync() {
      if (!held && mayWrite()) list = merge(read().list);
    },
    /** @returns {boolean} whether the browser stored it, or already holds a faster one */
    put(ghost) {
      if (!isGhost(ghost)) return false; // it could not be read back
      const stored = held ? null : read();
      const writes = stored && !stored.newer && mayWrite();
      if (writes) list = merge(stored.list);
      const same = list.find((g) => sameRun(g, ghost));
      if (same && same.time < ghost.time) return true;
      list = [...list.filter((g) => g !== same), clean(ghost)].slice(-MOST_GHOSTS);
      return held ? true : Boolean(writes) && write();
    },
    /** @returns {number} how many the browser stored */
    replace(next) {
      if (read().newer) return 0;
      list = next.slice(-MOST_GHOSTS).map(clean);
      if (write()) return list.length;
      list = [];
      try {
        storage?.removeItem(KEY); // they belonged to the save that was replaced
      } catch {
        // Blocked: nothing was there.
      }
      return 0;
    },
    hold() {
      held = list;
      return () => {
        list = held;
        held = null;
      };
    },
  };
}
