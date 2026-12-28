/**
 * How many pixels to draw for one CSS pixel. Below 1, as on low, whatever the screen has.
 * With `fullPixels` the ratio rises above 1 only while the whole picture stays within that many pixels.
 * A window that is larger than that at a ratio of 1 keeps 1.
 * @param {{ pixelRatio: number, fullPixels?: number }} quality
 * @param {number} width of the window, in CSS pixels
 * @param {number} height
 * @param {number} screen window.devicePixelRatio
 */
export function pixelRatioFor({ pixelRatio, fullPixels = Infinity }, width, height, screen) {
  if (pixelRatio < 1) return pixelRatio;
  const ratio = Math.min(screen, pixelRatio);
  return Math.max(Math.min(ratio, 1), Math.min(ratio, Math.sqrt(fullPixels / (width * height))));
}
