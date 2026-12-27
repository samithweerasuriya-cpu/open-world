const DEFAULTS = { quality: 'auto', sensitivity: 1, invertY: false };
export const SENSITIVITY = { min: 0.25, max: 3 };
export const QUALITY_CHOICES = ['auto', 'low', 'medium', 'high'];

/** Player settings, checked on the way in so a damaged save cannot break the game. */
export function createSettings(save) {
  const stored = save.get('settings', null);
  const values = { ...DEFAULTS };
  const quality = stored?.quality ?? save.get('quality', null); // where F2 kept it before there was a menu
  if (QUALITY_CHOICES.includes(quality)) values.quality = quality;
  if (Number.isFinite(stored?.sensitivity)) values.sensitivity = Math.min(SENSITIVITY.max, Math.max(SENSITIVITY.min, stored.sensitivity));
  if (typeof stored?.invertY === 'boolean') values.invertY = stored.invertY;
  return {
    values,
    set(key, value) {
      values[key] = value;
      save.set('settings', { ...values });
    },
  };
}
