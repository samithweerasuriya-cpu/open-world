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
    set(key, value) {
      data[key] = value;
      try {
        storage?.setItem(KEY, JSON.stringify(data));
      } catch {
        // Storage full or blocked: keep the value for this session.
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
