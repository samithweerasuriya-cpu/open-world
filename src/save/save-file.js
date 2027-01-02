/** Saves as a file: what is written, and the checks before a file may replace anything. */
import { isFind } from '../activities/finds.js';
import { isRecordKey } from '../activities/race.js';
import { isResult, RUN_KINDS } from '../activities/side-runs.js';
import { readBoat } from '../boats/boat-save.js';
import { DAY_MINUTES } from '../core/clock.js';
import { WEATHER_KINDS } from '../core/weather.js';
import { readOwning } from '../owning/ledger.js';
import { readTold } from '../police/advice.js';
import { isGhost, MOST_GHOST_BYTES, MOST_GHOSTS } from './ghosts.js';

const FORMAT = 'open-world-save';
/** All ghosts, and more than a browser keeps for everything else. */
export const MAX_FILE_BYTES = MOST_GHOST_BYTES + 6_000_000;
/** The size of a file with this text, measured the same way when it is written and when it is read. */
export const bytesOf = (text) => new TextEncoder().encode(text).length;

export const SAVE_VERSION = 2;
/** Streets and handling of v0.1 to v0.1.3, whose best times carried no version. */
const FIRST_RULES = '1.1';

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * Bring an older save up to date. Version 1 kept best times by city and car only; version 2 also by the streets and
 * the handling they were driven with, so that times from other streets are kept but never compared.
 * @param {{ version: number }} data
 * @returns {{ version: number } | null} null when the version is unknown
 */
export function upgradeSave(data) {
  if (data.version === SAVE_VERSION) return data;
  if (data.version !== 1) return null;
  const { races, ...rest } = data;
  return { ...rest, version: SAVE_VERSION, ...(isObject(races) && Object.keys(races).length && { races: { [FIRST_RULES]: races } }) };
}

/** @param {{ version: number }} data the whole save, and `ghosts` */
export function writeSaveFile(data) {
  const text = `${JSON.stringify({ format: FORMAT, ...data }, null, 2)}\n`;
  // Nothing is written that could not be read again: without the ghosts, all results still fit.
  return bytesOf(text) > MAX_FILE_BYTES && data.ghosts?.length ? writeSaveFile({ ...data, ghosts: data.ghosts.slice(1) }) : text;
}

/**
 * Checks a file completely and copies only what the game knows. Single settings out of range are
 * left to `createSettings`, which checks them on every start.
 * @param {string} text
 * @returns {{ data: object, times: number } | { error: string }} `times` is the number of best times
 */
export function readSaveFile(text) {
  if (bytesOf(text) > MAX_FILE_BYTES) return { error: 'That file is too large to be a saved game.' };
  let file;
  try {
    file = JSON.parse(text);
  } catch {
    return { error: 'That file is not a saved game, or it is damaged.' };
  }
  if (!isObject(file) || file.format !== FORMAT || !Number.isInteger(file.version)) return { error: 'That file is not a saved game.' };
  if (file.version > SAVE_VERSION) return { error: 'That file comes from a newer version of the game. Reload the page and try again.' };
  if (file.version < 1) return { error: 'That file comes from a version of the game that is no longer supported.' };

  const damaged = { error: 'That saved game is damaged.' };
  if (file.races !== undefined && !isObject(file.races)) return damaged;
  file = upgradeSave(file); // a mark from another browser says nothing here, and is left out
  const data = { version: SAVE_VERSION };
  if (file.settings !== undefined) {
    if (!isObject(file.settings)) return damaged;
    const { quality, fov, sensitivity, invertY, frameLimit, limitSuggested, graphics, volume, effects, ambience, music, muted, touch, dayLength, hours24, weather, padVibrate, sprint, keys, pad, motion, textSize, hudSize, drivingStyle, gears, damageDrives, police, freeGarage, startMoney } = file.settings;
    data.settings = { quality, fov, sensitivity, invertY, frameLimit, limitSuggested, graphics, volume, effects, ambience, music, muted, touch, dayLength, hours24, weather, padVibrate, sprint, keys, pad, motion, textSize, hudSize, drivingStyle, gears, damageDrives, police, freeGarage, startMoney };
  }
  if (file.world !== undefined) {
    if (!isObject(file.world)) return damaged;
    const { time, weather } = file.world;
    data.world = {};
    if (Number.isFinite(time) && time >= 0 && time < DAY_MINUTES) data.world.time = time;
    if (WEATHER_KINDS.includes(weather)) data.world.weather = weather;
  }
  const told = readTold(file.told);
  if (Object.keys(told).length) data.told = told; // anything else in it is left out: at worst a message comes twice
  if (file.owning !== undefined) data.owning = readOwning(file.owning); // a damaged part loses only itself
  if (file.boat !== undefined) data.boat = readBoat(file.boat);
  let times = 0;
  if (file.races !== undefined) {
    if (!isObject(file.races)) return damaged;
    data.races = {};
    for (const [rules, cities] of Object.entries(file.races)) {
      if (!/^\d{1,4}\.\d{1,4}$/.test(rules) || !isObject(cities)) return damaged;
      data.races[rules] = {};
      for (const [seed, cars] of Object.entries(cities)) {
        if (!/^-?\d{1,16}$/.test(seed) || !isObject(cars)) return damaged;
        data.races[rules][seed] = {};
        for (const [car, time] of Object.entries(cars)) {
          if (!isRecordKey(car) || !Number.isFinite(time) || time <= 0) return damaged;
          data.races[rules][seed][car] = time;
          times += 1;
        }
      }
    }
  }
  if (file.runs !== undefined) {
    if (!isObject(file.runs)) return damaged;
    data.runs = {};
    for (const [rules, cities] of Object.entries(file.runs)) {
      if (!/^\d{1,4}(\.\d{1,4}){1,2}$/.test(rules) || !isObject(cities)) return damaged;
      data.runs[rules] = {};
      for (const [seed, kinds] of Object.entries(cities)) {
        if (!/^-?\d{1,16}$/.test(seed) || !isObject(kinds)) return damaged;
        data.runs[rules][seed] = {};
        for (const kind in RUN_KINDS) {
          const value = kinds[kind];
          if (value === undefined) continue;
          if (!Number.isFinite(value)) return damaged;
          if (isResult(kind, value)) data.runs[rules][seed][kind] = value;
        }
      }
    }
  }
  if (file.found !== undefined) {
    if (!isObject(file.found)) return damaged;
    data.found = {};
    for (const [rules, cities] of Object.entries(file.found)) {
      if (!/^\d{1,4}\.\d{1,4}$/.test(rules) || !isObject(cities)) return damaged;
      data.found[rules] = {};
      for (const [seed, things] of Object.entries(cities)) {
        if (!/^-?\d{1,16}$/.test(seed) || !isObject(things)) return damaged;
        data.found[rules][seed] = Object.fromEntries(Object.entries(things).filter(([id, value]) => isFind(id) && value === 1));
      }
    }
  }
  if (file.ghosts !== undefined) {
    if (!Array.isArray(file.ghosts)) return damaged;
    data.ghosts = file.ghosts.filter(isGhost).slice(-MOST_GHOSTS); // a bad one is left out, the rest is still good
  }
  return { data, times };
}
