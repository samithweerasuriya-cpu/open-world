import { PAVEMENT_HEIGHT } from '../config.js';
import { shapesAt } from '../roads/near-grid.js';
import { convexPieces, boundsOf, insetPolygon, insidePolygon } from './polygon.js';

export const KERB_WIDTH = 0.2;
export const GRASS_HEIGHT = PAVEMENT_HEIGHT + 0.03;
export const TARMAC_HEIGHT = PAVEMENT_HEIGHT + 0.014; // as low as it can lie over the paving: cars stand on the paving, and tyres must not sink in

/**
 * Cut every block into the convex pieces its ground is made of. `solid` is stood on, `paving` and `kerb` are drawn,
 * `green` is grass and `tarmac` a car park, both on top of the paving.
 */
export function shapeGround({ blocks }) {
  for (const block of blocks) {
    const kerbed = block.sides.map(({ type }) => type !== 'cut');
    const inside = insetPolygon(block.points, kerbed.map((on) => (on ? KERB_WIDTH : 0)));
    const boxed = (pieces) => pieces.map((points) => ({ points, ...boundsOf(points) }));
    block.solid = boxed(convexPieces(block.points));
    block.paving = boxed(convexPieces(inside));
    block.kerb = block.points.flatMap((p, i) => {
      if (!kerbed[i]) return [];
      const j = (i + 1) % block.points.length;
      const points = [p, block.points[j], inside[j], inside[i]];
      return [{ points, ...boundsOf(points) }];
    });
    const green = block.kind === 'island' ? insetPolygon(block.points, 1.2) : block.place?.use === 'park' ? block.place.points : block.kind === 'verge' || block.kind === 'promenade' ? block.inner : null;
    const cover = (points) => (points ? { points, pieces: boxed(convexPieces(points)) } : null);
    block.green = cover(green);
    block.tarmac = cover(block.place?.use === 'carPark' ? block.place.points : null);
  }
}

/** The block a point lies on, or null on the streets and outside the city. */
export function blockAt({ blocks }, x, z) {
  for (const block of shapesAt(blocks, x, z)) {
    if (x < block.x0 || x > block.x1 || z < block.z0 || z > block.z1) continue;
    if (insidePolygon(block.points, x, z)) return block;
  }
  return null;
}
