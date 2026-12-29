import { createGhostStore } from './ghosts.js';
import { readSaveFile, SAVE_VERSION, upgradeSave, writeSaveFile } from './save-file.js';

const KEY = 'open-world:save';
/** The save of v0.1 to v0.1.3, exactly as it was found; the game never reads or changes it again. */
const FIRST_COPY = 'open-world:save-v1';

/** Versioned localStorage. Missing, corrupt or blocked storage falls back to memory. */
export function createSave(storage = safeStorage()) {
  let data = { version: SAVE_VERSION };
  let replaced = false; // by a file: nothing of this visit may be written over it before the reload
  let safe = true; // the first save has its copy, or there is none
  const read = () => {
    try {
      return JSON.parse(storage?.getItem(KEY) ?? 'null');
    } catch {
      return null; // corrupt or blocked: start fresh
    }
  };
  /** Another tab may have loaded a newer version since, so this looks every time. */
  const isNewer = () => read()?.version > SAVE_VERSION;
  const parsed = read();
  if (parsed && typeof parsed === 'object') data = upgradeSave(parsed) ?? data; // stored with the next change
  if (parsed?.version === 1) {
    try {
      if (storage.getItem(FIRST_COPY) === null) storage.setItem(FIRST_COPY, storage.getItem(KEY));
    } catch {
      safe = false; // no room for the copy, so the save stays as it is
    }
  }
  const ghosts = createGhostStore(storage);
  return {
    /** The best runs, stored apart. */
    ghosts,
    get: (key, fallback) => data[key] ?? fallback,
    /** The browser holds a save from a newer version of the game, which is never touched. */
    get newer() {
      return isNewer();
    },
    /** @returns {boolean} false when storage is full or blocked; the value then lasts until the page closes */
    set(key, value) {
      data[key] = value;
      try {
        if (!storage || replaced || !safe || isNewer()) return false;
        storage.setItem(KEY, JSON.stringify(data));
        return true;
      } catch {
        return false;
      }
    },
    /** Would the browser store anything? Leaves what is stored as it is. */
    canStore() {
      if (!safe || isNewer()) return false;
      try {
        const before = storage.getItem(KEY);
        storage.setItem(KEY, before ?? '{}');
        if (before === null) storage.removeItem(KEY);
        return true;
      } catch {
        return false;
      }
    },
    toFile: () => writeSaveFile(ghosts.all().length ? { ...data, ghosts: ghosts.all() } : data),
    /** Look at a file without changing anything. */
    checkFile: (text) => readSaveFile(text),
    /**
     * Replace the whole save with data from `checkFile`. Reload the page afterwards.
     * @returns {boolean} false when nothing was stored; the save is then unchanged
     */
    replace({ ghosts: runs = [], ...next }) {
      try {
        if (!storage || isNewer()) return false;
        storage.setItem(KEY, JSON.stringify(next));
      } catch {
        return false;
      }
      data = next;
      replaced = true;
      ghosts.replace(runs);
      return true;
    },
  };
}

function safeStorage() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
