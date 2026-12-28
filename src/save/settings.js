/**
 * frameLimit: null until the player picks one, so that each level can have its own start value.
 * limitSuggested: the game has already suggested 30 fps on ultra, which it does only once.
 * volume: everything, 0 to 1, moderate at first because many people wear headphones. effects, ambience: shares of it.
 */
const DEFAULTS = {
  quality: 'auto', sensitivity: 1, invertY: false, frameLimit: null, limitSuggested: false,
  volume: 0.5, effects: 1, ambience: 1, muted: false,
};
export const VOLUMES = ['volume', 'effects', 'ambience'];
export const SENSITIVITY = { min: 0.25, max: 3 };
export const QUALITY_CHOICES = ['auto', 'low', 'medium', 'high', 'ultra'];
/** 'screen' draws at the screen's own rate, the others are frames per second. */
export const FRAME_LIMITS = ['screen', 60, 30];

/** Player settings, checked on the way in so a damaged save cannot break the game. */
export function createSettings(save) {
  const stored = save.get('settings', null);
  const values = { ...DEFAULTS };
  const quality = stored?.quality ?? save.get('quality', null); // where F2 kept it before there was a menu
  if (QUALITY_CHOICES.includes(quality)) values.quality = quality;
  if (Number.isFinite(stored?.sensitivity)) values.sensitivity = Math.min(SENSITIVITY.max, Math.max(SENSITIVITY.min, stored.sensitivity));
  if (typeof stored?.invertY === 'boolean') values.invertY = stored.invertY;
  if (FRAME_LIMITS.includes(stored?.frameLimit)) values.frameLimit = stored.frameLimit;
  if (typeof stored?.limitSuggested === 'boolean') values.limitSuggested = stored.limitSuggested;
  for (const key of VOLUMES) if (Number.isFinite(stored?.[key])) values[key] = Math.min(1, Math.max(0, stored[key]));
  if (typeof stored?.muted === 'boolean') values.muted = stored.muted;
  return {
    values,
    /** @returns {boolean} whether the browser stored it */
    set(key, value) {
      values[key] = value;
      return save.set('settings', { ...values });
    },
  };
}
