import { createFoliageTexture, LEAF_EDGE } from '../src/world/atlases.js';
import { assert } from './run.js';

export default async function (test) {
  await test('smaller copies of the leaves keep their area, so far trees do not grow thin', () => {
    const texture = createFoliageTexture();
    const share = ({ data, width, height }, half) => {
      let leaf = 0;
      for (let i = 0; i < width * height; i++) if ((i % width >= width / 2) === (half === 1) && data[i * 4 + 3] >= LEAF_EDGE * 255 - 1) leaf++;
      return leaf / ((width * height) / 2);
    };
    const { mipmaps } = texture;
    const last = mipmaps[mipmaps.length - 1];
    assert(last.width === 1 && last.height === 1, 'down to one texel');
    for (const half of [0, 1]) {
      const full = share(mipmaps[0], half);
      for (const level of mipmaps.slice(1, 6)) {
        const now = share(level, half);
        assert(Math.abs(now - full) < 0.04, `${half ? 'grass' : 'crown'} at ${level.width} px: ${now.toFixed(3)}, full size ${full.toFixed(3)}`);
      }
    }
    texture.dispose();
  });
}
