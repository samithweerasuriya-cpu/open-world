import { readSaveFile, writeSaveFile } from './save-file.js';

const KEY = 'open-world:save';
const VERSION = 1;

/** Versioned localStorage. Missing, corrupt or blocked storage falls back to memory. */
export function createSave(storage = safeStorage()) {
  let data = { version: VERSION };
  try {
    const parsed = JSON.parse(storage?.getItem(KEY) ?? 'null');
    if (parsed && typeof parsed === 'object' && parsed.version === VERSION) data = parsed;
  } catch {
    // Corrupt save: start fresh.
  }
  return {
    get: (key, fallback) => data[key] ?? fallback,
    /** @returns {boolean} false when storage is full or blocked; the value then lasts until the page closes */
    set(key, value) {
      data[key] = value;
      try {
        if (!storage) return false;
        storage.setItem(KEY, JSON.stringify(data));
        return true;
      } catch {
        return false;
      }
    },
    /** Would the browser store anything? Leaves what is stored as it is. */
    canStore() {
      try {
        const before = storage.getItem(KEY);
        storage.setItem(KEY, before ?? '{}');
        if (before === null) storage.removeItem(KEY);
        return true;
      } catch {
        return false;
      }
    },
    toFile: () => writeSaveFile(data),
    /** Look at a file without changing anything. */
    checkFile: (text) => readSaveFile(text, VERSION),
    /**
     * Replace the whole save with data from `checkFile`. Reload the page afterwards.
     * @returns {boolean} false when nothing was stored; the save is then unchanged
     */
    replace(next) {
      try {
        if (!storage) return false;
        storage.setItem(KEY, JSON.stringify(next));
      } catch {
        return false;
      }
      data = next;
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
