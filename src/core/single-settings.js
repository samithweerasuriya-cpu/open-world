/**
 * Single graphics settings on top of a level. Each takes one part of a level, so every value has been
 * tried and measured as part of that level. `edges` and `effects` are switches instead.
 */
const LEVELS = ['low', 'medium', 'high'];
const PARTS = {
  resolution: ['pixelRatio', 'fullPixels'],
  shadows: ['shadow'],
  reflections: ['shaderDetail'],
  distance: ['viewDistance', 'near', 'mid', 'fine', 'props', 'cars'],
  life: ['life'],
  textures: ['photos', 'people'],
  crowd: ['crowd'],
};
const SWITCH = ['off', 'on'];
const CROWDS = ['off', 'few', ...LEVELS]; // few: what phones begin with
export const PHONE_CROWDS = ['off', 'few', 'low', 'medium'];
const BLUR = ['off', 'soft', 'strong']; // never part of a level: only who wants it gets it

export const SINGLES = {
  resolution: LEVELS, shadows: [...LEVELS, 'ultra'], reflections: LEVELS, distance: LEVELS, life: LEVELS, textures: ['off', ...LEVELS, 'ultra'], crowd: CROWDS, edges: SWITCH, effects: SWITCH, blur: BLUR,
};

/** What a level has when nothing is picked. Ultra shares most parts with high; phone has parts of its own. Phones have few people and cars on every level. */
export function singleOfLevel(key, level, phone = false) {
  if (key === 'crowd' && (phone || level === 'phone')) return 'few';
  if (SINGLES[key] === SWITCH) return 'on';
  if (SINGLES[key] === BLUR) return 'off';
  return SINGLES[key].includes(level) || level === 'phone' ? level : 'high';
}

/** Keeps only settings and values that exist, so a damaged save cannot break the game. */
export function readSingles(stored) {
  const singles = {};
  for (const key in SINGLES) if (SINGLES[key].includes(stored?.[key])) singles[key] = stored[key];
  return singles;
}

/** The stored settings that count on this device: a phone has only the crowd, and a computer has no 'few'. */
export function singlesFor(stored, phone) {
  const { crowd, ...others } = stored;
  const offered = phone ? PHONE_CROWDS : CROWDS.filter((value) => value !== 'few');
  return { ...(phone ? {} : others), ...(offered.includes(crowd) ? { crowd } : {}) };
}

/**
 * @param {Record<string, object>} levels QUALITY
 * @param {string} level
 * @param {Record<string, string>} singles only what the player picked
 * @param {boolean} [phone] a device with touch and nothing else
 * @returns {object} a level of its own, or the very same one when nothing was picked
 */
export function withSingles(levels, level, singles, phone = false) {
  const base = levels[level];
  let own = base;
  for (const key in PARTS) {
    const pick = singles[key] ?? (phone ? singleOfLevel(key, level, phone) : undefined);
    if (!pick || pick === singleOfLevel(key, level)) continue;
    if (own === base) own = { ...base };
    for (const part of PARTS[key]) own[part] = pick === 'off' ? null : levels[pick === 'few' ? 'phone' : pick][part];
  }
  return own;
}

/** Whether the page smooths edges itself. Fixed when it loads. Ultra's last pass does its own. */
export const smoothsEdges = (levels, level, singles) => !levels[level].lastPass && singles.edges !== 'off';
