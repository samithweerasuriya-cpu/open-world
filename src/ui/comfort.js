/**
 * Calmer pictures and larger letters, from the settings.
 * `calm`: less movement of the camera, no motion blur, nothing that slides in the menus.
 * @param {object} ctx
 * @param {{ matches: boolean, addEventListener?: Function }} [system] what the computer is set to; replaced by the tests
 */
export function createComfort(ctx, system = window.matchMedia('(prefers-reduced-motion: reduce)')) {
  const { settings } = ctx;
  const comfort = {
    calm: false,
    /** After a change of a setting. */
    apply() {
      const { motion, textSize, hudSize } = settings.values;
      comfort.calm = motion === 'less' || (motion === 'auto' && system.matches);
      document.body.toggleAttribute('data-calm', comfort.calm);
      const { style } = document.documentElement;
      style.setProperty('--text', textSize);
      style.setProperty('--hud', hudSize);
      ctx.applyBlur?.();
    },
  };
  system.addEventListener?.('change', () => comfort.apply());
  comfort.apply();
  return comfort;
}
