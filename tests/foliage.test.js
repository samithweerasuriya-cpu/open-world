import { createFoliageTexture, LEAF_EDGE } from '../src/world/atlases.js';
import { tree } from '../src/world/props.js';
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

  await test('a fine tree turns into exactly the coarse one, so nobody sees them change places', () => {
    const points = (values) => {
      const corners = new Map();
      for (let i = 0; i < values.length; i += 18) {
        const quad = Array.from(values.slice(i, i + 18));
        const wide = Math.max(...[0, 1, 2].map((k) => Math.abs(quad[k] - quad[k + 6])));
        if (wide > 1e-4) corners.set(quad.map((v) => v.toFixed(3).replace('-0.000', '0.000')).join(), true); // the others shrank to nothing
      }
      return [...corners.keys()].sort();
    };
    for (const east of [false, true]) for (const shape of [0, 1, 2]) {
      const fine = tree(shape, false, east);
      const coarse = tree(shape, true, east);
      const from = fine.position.view();
      assert(fine.morphs.length === from.length && !coarse.morphs, `tree ${shape}: ${fine.morphs.length} of ${from.length}`);
      const turned = points(from.map((v, i) => v + fine.morphs[i]));
      const wanted = points(coarse.position.view());
      assert(coarse.position.length < from.length / 2, `tree ${shape} saves too little`);
      assert(turned.length === wanted.length && turned.every((quad, i) => quad === wanted[i]), `tree ${shape}: ${turned.length} parts, ${wanted.length} wanted`);
    }
  });
}
