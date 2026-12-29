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
};
const SWITCH = ['off', 'on'];
const BLUR = ['off', 'soft', 'strong']; // never part of a level: only who wants it gets it

export const SINGLES = {
  resolution: LEVELS, shadows: [...LEVELS, 'ultra'], reflections: LEVELS, distance: LEVELS, life: LEVELS, textures: ['off', ...LEVELS, 'ultra'], edges: SWITCH, effects: SWITCH, blur: BLUR,
};

/** What a level has when nothing is picked. Ultra shares most parts with high; phone has parts of its own. */
export function singleOfLevel(key, level) {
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

/**
 * @param {Record<string, object>} levels QUALITY
 * @param {string} level
 * @param {Record<string, string>} singles only what the player picked
 * @returns {object} a level of its own, or the very same one when nothing was picked
 */
export function withSingles(levels, level, singles) {
  const base = levels[level];
  let own = base;
  for (const key in PARTS) {
    const pick = singles[key];
    if (!pick || pick === singleOfLevel(key, level)) continue;
    if (own === base) own = { ...base };
    for (const part of PARTS[key]) own[part] = pick === 'off' ? null : levels[pick][part];
  }
  return own;
}

/** Whether the page smooths edges itself. Fixed when it loads. Ultra's last pass does its own. */
export const smoothsEdges = (levels, level, singles) => !levels[level].lastPass && singles.edges !== 'off';
