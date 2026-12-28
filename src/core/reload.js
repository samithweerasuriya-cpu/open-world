import { AUTO_QUALITY, QUALITY } from '../config.js';

/** @param {string} choice a level or 'auto' */
export const levelOf = (choice) => (choice === 'auto' ? AUTO_QUALITY.start : choice);

/**
 * Does a level picked in the menu need a reload? Only to and from ultra: its last pass smooths edges itself,
 * the others let the page do it, and that is fixed when the page loads.
 * @param {string} now the level drawn now
 * @param {string} choice the level picked, or 'auto'
 */
export const needsReload = (now, choice) => Boolean(QUALITY[now].lastPass) !== Boolean(QUALITY[levelOf(choice)].lastPass);

/**
 * Sets or removes one parameter of an address and leaves the others exactly as they were written.
 * @param {string} search as in location.search
 * @param {string} key
 * @param {string | null} value null removes it
 */
export function withParam(search, key, value) {
  const parts = search.replace(/^\?/, '').split('&').filter((part) => part && !new URLSearchParams(part).has(key));
  if (value !== null) parts.push(`${key}=${encodeURIComponent(value)}`);
  return parts.length ? `?${parts.join('&')}` : '';
}
