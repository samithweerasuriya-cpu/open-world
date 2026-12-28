/** Saves as a file: what is written, and the checks before a file may replace anything. */
const FORMAT = 'open-world-save';
export const MAX_FILE_BYTES = 200_000;

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/** @param {{ version: number }} data the whole save */
export function writeSaveFile(data) {
  return `${JSON.stringify({ format: FORMAT, ...data }, null, 2)}\n`;
}

/**
 * Checks a file completely and copies only what the game knows. Single settings out of range are
 * left to `createSettings`, which checks them on every start.
 * @param {string} text
 * @param {number} version the save version this game writes
 * @returns {{ data: object, times: number } | { error: string }} `times` is the number of best times
 */
export function readSaveFile(text, version) {
  if (text.length > MAX_FILE_BYTES) return { error: 'That file is too large to be a saved game.' };
  let file;
  try {
    file = JSON.parse(text);
  } catch {
    return { error: 'That file is not a saved game, or it is damaged.' };
  }
  if (!isObject(file) || file.format !== FORMAT || !Number.isInteger(file.version)) return { error: 'That file is not a saved game.' };
  if (file.version > version) return { error: 'That file comes from a newer version of the game. Reload the page and try again.' };
  if (file.version !== version) return { error: 'That file comes from a version of the game that is no longer supported.' };

  const damaged = { error: 'That saved game is damaged.' };
  const data = { version };
  if (file.settings !== undefined) {
    if (!isObject(file.settings)) return damaged;
    const { quality, sensitivity, invertY, frameLimit, limitSuggested, volume, effects, ambience, muted } = file.settings;
    data.settings = { quality, sensitivity, invertY, frameLimit, limitSuggested, volume, effects, ambience, muted };
  }
  let times = 0;
  if (file.races !== undefined) {
    if (!isObject(file.races)) return damaged;
    data.races = {};
    for (const [seed, cars] of Object.entries(file.races)) {
      if (!/^-?\d{1,16}$/.test(seed) || !isObject(cars)) return damaged;
      data.races[seed] = {};
      for (const [car, time] of Object.entries(cars)) {
        if (!/^[a-z]{1,30}$/.test(car) || !Number.isFinite(time) || time <= 0) return damaged;
        data.races[seed][car] = time;
        times += 1;
      }
    }
  }
  return { data, times };
}
