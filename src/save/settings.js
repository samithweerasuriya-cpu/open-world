import { CAMERA } from '../config.js';
import { readSingles } from '../core/single-settings.js';
import { bindingsOf, ownOf } from '../input/bindings.js';
import { WEATHER_KINDS } from '../core/weather.js';

/**
 * graphics: single settings picked on top of the level, see core/single-settings.js.
 * frameLimit: null until the player picks one, so that each level can have its own start value.
 * limitSuggested: the game has already suggested 30 fps on ultra, which it does only once.
 * dayLength: real minutes in a day of the game, or 'off' for a day that stands still. hours24: how the time is shown.
 * weather: a kind the player wants to stay, see core/weather.js.
 * fov: degrees the camera sees up and down, behind the player.
 * sprint: held down, or one press to start and one to stop. keys, pad: only what the player changed, see input/bindings.js.
 * drivingStyle: 'standard' or 'classic', see vehicles/driving-mode.js. gears, damageDrives count only with the first: changed by the car or by hand, and hard hits change how a car drives.
 * Until v0.3.6 it was called `driving` and every save held 'classic', chosen or not, so that one is not read any more.
 * police: whether there are any, see police/duty.js.
 * freeGarage: papers, repair and colours cost nothing. startMoney: the player has asked for money to begin with, see `giveStart` in owning/earning.js.
 * motion: 'auto' does what the computer is set to. textSize, hudSize: against the normal size.
 * padVibrate: a gamepad shakes in a crash.
 * volume: everything, 0 to 1, moderate at first because many people wear headphones. effects, ambience, music: shares of it.
 */
const DEFAULTS = {
  quality: 'auto', fov: CAMERA.fov, sensitivity: 1, invertY: false, frameLimit: null, limitSuggested: false,
  graphics: {},
  touch: {},
  dayLength: 24, hours24: true, weather: 'auto',
  padVibrate: true, sprint: 'hold', keys: {}, pad: {},
  drivingStyle: 'standard', gears: 'auto', damageDrives: true, police: true, freeGarage: false, startMoney: false,
  motion: 'auto', textSize: 1, hudSize: 1,
  volume: 0.5, effects: 1, ambience: 1, music: 0.5, muted: false,
};
/** controls: 'auto' shows them while touch is used. size and opacity of the buttons; left: sides swapped; gas: accelerate by itself. */
const TOUCH = { controls: 'auto', size: 1, opacity: 0.7, left: false, gas: false, vibrate: true };
export const TOUCH_CHOICES = ['auto', 'on', 'off'];
export const TOUCH_RANGE = { size: { min: 0.8, max: 1.5 }, opacity: { min: 0.3, max: 1 } };

/** Only what exists and is in range. */
export function readTouch(stored) {
  const touch = { ...TOUCH };
  if (TOUCH_CHOICES.includes(stored?.controls)) touch.controls = stored.controls;
  for (const key in TOUCH_RANGE) {
    const { min, max } = TOUCH_RANGE[key];
    if (Number.isFinite(stored?.[key])) touch[key] = Math.min(max, Math.max(min, stored[key]));
  }
  for (const key of ['left', 'gas', 'vibrate']) if (typeof stored?.[key] === 'boolean') touch[key] = stored[key];
  return touch;
}

/** Shares of the normal size. */
export const TEXT_SIZE = { min: 0.85, max: 1.4 };
export const HUD_SIZE = { min: 0.8, max: 1.5 };
export const MOTION_CHOICES = ['auto', 'full', 'less'];
export const DRIVING_CHOICES = ['standard', 'classic'];
export const GEAR_CHOICES = ['auto', 'manual'];
export const SPRINT_CHOICES = ['hold', 'toggle'];
export const VOLUMES = ['volume', 'effects', 'ambience', 'music'];
export const FIELD_OF_VIEW = { min: 40, max: 75 };
export const SENSITIVITY = { min: 0.25, max: 3 };
/** 'phone' is offered on phones only, see `PHONE_CHOICES` in core/reload.js. */
export const QUALITY_CHOICES = ['auto', 'low', 'medium', 'high', 'ultra'];
export const WEATHER_CHOICES = ['auto', ...WEATHER_KINDS];
export const DAY_LENGTHS = [12, 24, 48, 'off'];
/** 'screen' draws at the screen's own rate, the others are frames per second. */
export const FRAME_LIMITS = ['screen', 60, 30];

/** Player settings, checked on the way in so a damaged save cannot break the game. */
export function createSettings(save) {
  const stored = save.get('settings', null);
  const values = { ...DEFAULTS };
  const quality = stored?.quality ?? save.get('quality', null); // where F2 kept it before there was a menu
  if (QUALITY_CHOICES.includes(quality) || quality === 'phone') values.quality = quality;
  if (Number.isFinite(stored?.sensitivity)) values.sensitivity = Math.min(SENSITIVITY.max, Math.max(SENSITIVITY.min, stored.sensitivity));
  if (Number.isFinite(stored?.fov)) values.fov = Math.min(FIELD_OF_VIEW.max, Math.max(FIELD_OF_VIEW.min, stored.fov));
  if (typeof stored?.invertY === 'boolean') values.invertY = stored.invertY;
  if (FRAME_LIMITS.includes(stored?.frameLimit)) values.frameLimit = stored.frameLimit;
  if (typeof stored?.limitSuggested === 'boolean') values.limitSuggested = stored.limitSuggested;
  if (DAY_LENGTHS.includes(stored?.dayLength)) values.dayLength = stored.dayLength;
  if (WEATHER_CHOICES.includes(stored?.weather)) values.weather = stored.weather;
  if (typeof stored?.hours24 === 'boolean') values.hours24 = stored.hours24;
  const hasStyle = DRIVING_CHOICES.includes(stored?.drivingStyle);
  if (hasStyle) values.drivingStyle = stored.drivingStyle;
  if (GEAR_CHOICES.includes(stored?.gears)) values.gears = stored.gears;
  if (typeof stored?.damageDrives === 'boolean') values.damageDrives = stored.damageDrives;
  for (const key of ['police', 'freeGarage', 'startMoney']) if (typeof stored?.[key] === 'boolean') values[key] = stored[key];
  values.graphics = readSingles(stored?.graphics);
  values.touch = readTouch(stored?.touch);
  for (const key of VOLUMES) if (Number.isFinite(stored?.[key])) values[key] = Math.min(1, Math.max(0, stored[key]));
  if (typeof stored?.padVibrate === 'boolean') values.padVibrate = stored.padVibrate;
  if (SPRINT_CHOICES.includes(stored?.sprint)) values.sprint = stored.sprint;
  if (MOTION_CHOICES.includes(stored?.motion)) values.motion = stored.motion;
  for (const [key, { min, max }] of [['textSize', TEXT_SIZE], ['hudSize', HUD_SIZE]]) if (Number.isFinite(stored?.[key])) values[key] = Math.min(max, Math.max(min, stored[key]));
  values.keys = ownOf('key', bindingsOf('key', stored?.keys));
  values.pad = ownOf('pad', bindingsOf('pad', stored?.pad));
  if (typeof stored?.muted === 'boolean') values.muted = stored.muted;
  // Only what this tab changes from here on is written over what another tab has stored.
  save.knows?.('settings', hasStyle ? values : { ...values, drivingStyle: undefined }); // it is stored by `settleDriving` or by the player, not with another setting
  let settled = hasStyle;
  return {
    values,
    /** @returns {boolean} whether the browser stored it */
    set(key, value) {
      values[key] = value;
      settled ||= key === 'drivingStyle';
      return save.set('settings', settled ? { ...values } : { ...values, drivingStyle: undefined });
    },
    /**
     * Once for every save from before standard driving was the standard: keeps the style, so that from now on it is the player's choice.
     * @returns {boolean} whether to tell the player, who has played before and knows the old one
     */
    settleDriving() {
      if (settled) return false;
      save.sync?.();
      const now = save.get('settings', null)?.drivingStyle; // another tab may have been first
      if (DRIVING_CHOICES.includes(now)) {
        values.drivingStyle = now;
        settled = true;
        return false;
      }
      this.set('drivingStyle', values.drivingStyle);
      return !save.fresh;
    },
  };
}
