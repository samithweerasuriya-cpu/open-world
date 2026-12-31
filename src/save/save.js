import { RUN_KINDS } from '../activities/side-runs.js';
import { createGhostStore } from './ghosts.js';
import { readSaveFile, SAVE_VERSION, upgradeSave, writeSaveFile } from './save-file.js';

const KEY = 'open-world:save';
/** The save of v0.1 to v0.1.3, exactly as it was found; the game never reads or changes it again. */
const FIRST_COPY = 'open-world:save-v1';

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const copyOf = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));

/** Best results, by rules, city and car or kind: of two, the better one stays, whoever writes last. */
const BETTER = { races: (a, b) => a < b, runs: (a, b, kind) => RUN_KINDS[kind]?.better(a, b) ?? true, found: () => false };
function bestOf(one, other, better, depth = 3) {
  if (!isObject(one)) return isObject(other) ? other : {};
  if (!isObject(other)) return one;
  const out = { ...one };
  for (const [key, value] of Object.entries(other)) {
    if (depth > 1) out[key] = bestOf(one[key], value, better, depth - 1);
    else if (Number.isFinite(value) && (!Number.isFinite(one[key]) || better(value, one[key], key))) out[key] = value;
  }
  return out;
}

/** What changed from one value to the next, part by part. A part that is gone is `undefined`. */
function changesFrom(before, after) {
  const out = {};
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (JSON.stringify(before[key]) === JSON.stringify(after[key])) continue;
    out[key] = isObject(before[key]) && isObject(after[key]) ? { parts: changesFrom(before[key], after[key]) } : { value: after[key] };
  }
  return out;
}
function withChanges(value, changes) {
  const out = isObject(value) ? { ...value } : {};
  for (const [key, change] of Object.entries(changes)) {
    if (change.parts) out[key] = withChanges(out[key], change.parts);
    else if (change.value === undefined) delete out[key];
    else out[key] = change.value;
  }
  return out;
}
/** Two sets of changes, one after the other. */
function joinChanges(first, second) {
  const out = { ...first };
  for (const [key, change] of Object.entries(second)) {
    const before = out[key];
    if (!before || !change.parts) out[key] = change;
    else out[key] = before.parts ? { parts: joinChanges(before.parts, change.parts) } : { value: withChanges(before.value, change.parts) };
  }
  return out;
}

/**
 * Versioned localStorage, shared by every open tab: each change is made to what is stored at that moment, never to an
 * old memory of it. Missing, corrupt or blocked storage falls back to memory.
 */
export function createSave(storage = safeStorage()) {
  let data = { version: SAVE_VERSION };
  let replaced = false; // by a file: nothing of this visit may be written over it before the reload
  let stale = false; // another tab loaded a file: the same
  let safe = true; // the first save has its copy, or there is none
  let held = null; // see hold()
  const seen = {}; // what this tab last knew of each part, to tell what it changed itself
  let waiting = {}; // changes that are not stored yet
  let looked = null; // what was stored when this tab last looked, or wrote
  const joined = {}; // parts that know themselves how to go together with what other tabs stored, see join()
  const text = () => {
    try {
      return storage?.getItem(KEY) ?? null;
    } catch {
      return null; // blocked
    }
  };
  const read = () => {
    try {
      return JSON.parse(text() ?? 'null');
    } catch {
      return null; // corrupt or blocked: start fresh
    }
  };
  /** Another tab may have loaded a newer version since, so this looks every time. */
  const isNewer = () => read()?.version > SAVE_VERSION;
  const parsed = read();
  if (isObject(parsed)) data = upgradeSave(parsed) ?? data; // stored with the next change
  const loaded = data.loaded; // every file that is loaded leaves its own mark here
  if (parsed?.version === 1) {
    try {
      if (storage.getItem(FIRST_COPY) === null) storage.setItem(FIRST_COPY, storage.getItem(KEY));
    } catch {
      safe = false; // no room for the copy, so the save stays as it is
    }
  }

  /** Take what is stored now, with the changes of this tab on top. */
  const sync = () => {
    if (held) return;
    looked = text();
    const now = read();
    const stored = isObject(now) ? upgradeSave(now) : null;
    if (stored && !replaced && stored.loaded !== loaded && !stale) {
      stale = true;
      save.onStale?.();
    }
    if (stored && !replaced && !stale) data = { ...stored };
    for (const [key, change] of Object.entries(waiting)) {
      if (change.best) data[key] = bestOf(data[key], change.best, BETTER[key]);
      else if (change.parts) data[key] = withChanges(data[key], change.parts);
      else data[key] = change.value;
    }
    for (const key in joined) data[key] = joined[key].onto(data[key]);
  };
  /** @returns {boolean} false when storage is full or blocked */
  const store = () => {
    try {
      if (!mayWrite()) return false;
      const next = JSON.stringify(data);
      storage.setItem(KEY, next);
      looked = next;
      waiting = {};
      for (const key in joined) joined[key].stored();
      return true;
    } catch {
      return false;
    }
  };
  const mayWrite = () => Boolean(storage) && safe && !replaced && !stale && !isNewer();
  const ghosts = createGhostStore(storage, mayWrite);

  const save = {
    /** The best runs, stored apart. */
    ghosts,
    /** Called once when another tab has loaded a save file, so that this one must be loaded again. */
    onStale: null,
    get stale() {
      return stale;
    },
    get: (key, fallback) => data[key] ?? fallback,
    /** Nothing was stored here before this visit: somebody who has never played, or blocked storage. */
    fresh: parsed === null,
    /** Nothing is stored now, see `hold`. */
    get held() {
      return held !== null;
    },
    /** The browser holds a save from a newer version of the game, which is never touched. */
    get newer() {
      return isNewer();
    },
    /** Look at what other tabs have stored. */
    sync() {
      sync();
      ghosts.sync();
    },
    /** The same, but nothing at all when nobody has stored anything since: cheap enough for every few seconds. */
    look() {
      if (!held && text() !== looked) sync();
    },
    /** What a part looks like before this tab changes anything, when that is more than what is stored. */
    knows(key, value) {
      seen[key] = copyOf(value);
    },
    /** @returns {boolean} false when storage is full or blocked; the value then lasts until the page closes */
    set(key, value) {
      if (held) {
        data[key] = value;
        return true;
      }
      const next = copyOf(value);
      const before = key in seen ? seen[key] : copyOf(data[key]);
      const last = waiting[key];
      if (BETTER[key]) waiting[key] = { best: bestOf(last?.best, next, BETTER[key]) };
      else if (isObject(next) && (before === undefined || isObject(before)) && !(last && !last.parts)) waiting[key] = { parts: joinChanges(last?.parts ?? {}, changesFrom(before ?? {}, next)) };
      else waiting[key] = { value: next };
      seen[key] = next;
      sync();
      return store();
    },
    /**
     * A part for which "the last one wins" and "the better one wins" are both wrong, such as money.
     * @param {string} key
     * @param {{ onto: (stored: unknown) => object, stored: () => void, hold: () => () => void }} part `onto` puts what this visit did on top of what is
     *   stored, and gives the same however often it is done; `stored`: that is kept now; `hold` as below
     */
    join(key, part) {
      joined[key] = part;
      sync();
    },
    /** Store what the joined parts hold by now. @returns {boolean} as for `set` */
    store() {
      if (held) {
        for (const key in joined) data[key] = joined[key].onto(data[key]);
        return true;
      }
      sync();
      return store();
    },
    /** Would the browser store anything? Leaves what is stored as it is. */
    canStore() {
      if (!mayWrite()) return false;
      try {
        const before = storage.getItem(KEY);
        storage.setItem(KEY, before ?? '{}');
        if (before === null) storage.removeItem(KEY);
        return true;
      } catch {
        return false;
      }
    },
    /**
     * For checks that drive by themselves: until the returned function is called, results and ghosts stay in memory,
     * and then everything is as before.
     */
    hold() {
      held = data;
      data = { ...data };
      const release = ghosts.hold();
      const releases = Object.values(joined).map((part) => part.hold());
      return () => {
        for (const back of releases) back();
        data = held;
        held = null;
        release();
      };
    },
    toFile() {
      sync();
      const { loaded: mark, ...rest } = data;
      return writeSaveFile(ghosts.all().length ? { ...rest, ghosts: ghosts.all() } : rest);
    },
    /** Look at a file without changing anything. */
    checkFile: (text) => readSaveFile(text),
    /**
     * Replace the whole save with data from `checkFile`. Reload the page afterwards.
     * @returns {false | { missing: number }} false when nothing was stored; the save is then unchanged. missing: ghosts of
     *   the file for which there was no room
     */
    replace({ ghosts: runs = [], ...next }) {
      const marked = { ...next, loaded: `${Date.now().toString(36)}-${Math.floor(Math.random() * 1e9).toString(36)}` };
      try {
        if (!storage || isNewer()) return false;
        storage.setItem(KEY, JSON.stringify(marked));
      } catch {
        return false;
      }
      data = marked;
      waiting = {};
      replaced = true;
      return { missing: runs.length - ghosts.replace(runs) };
    },
  };
  return save;
}

function safeStorage() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
