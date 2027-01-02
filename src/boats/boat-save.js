/** What the save keeps of the motorboat: how worn it is, and where it was left in each city. */
const MOST_CITIES = 24;
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isSpot = (s) => Array.isArray(s) && s.length === 3 && s.every(Number.isFinite) && Math.abs(s[0]) < 5000 && Math.abs(s[1]) < 5000;

/** Takes what makes sense and leaves out the rest. @returns {{ wear: number, at: Record<string, [number, number, number]> }} */
export function readBoat(value) {
  const from = isObject(value) ? value : {};
  const at = Object.entries(isObject(from.at) ? from.at : {}).filter(([seed, spot]) => /^-?\d{1,16}$/.test(seed) && isSpot(spot)).slice(-MOST_CITIES);
  return { wear: Number.isFinite(from.wear) ? Math.max(0, Math.min(1, from.wear)) : 0, at: Object.fromEntries(at) };
}
