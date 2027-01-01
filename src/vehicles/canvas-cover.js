import * as THREE from 'three';
import { GeoBuilder } from '../world/geo-builder.js';

/** A folded dust sheet. It follows the chassis until someone takes the wheel.
 * @param {object} ctx @param {number} id */
export function coverCar(ctx, id) {
  const g = new GeoBuilder();
  const ribs = [[-2.16, -0.27], [-2.08, 0.29], [-1.48, 0.42], [-0.68, 0.48], [-0.17, 0.92], [0.4, 0.82], [0.88, 0.84], [1.42, 0.42], [1.99, 0.33], [2.14, -0.25]];
  const point = (i, j) => {
    const [z, h] = ribs[i];
    const fold = ((i * 7 + j * 5) % 3) * 0.028;
    const side = Math.abs(j);
    return [Math.sign(j) * (side === 5 ? 1.16 + fold : side * 0.255), side === 5 ? -0.31 + fold : h + fold - side * 0.023, z];
  };
  for (let i = 1; i < ribs.length; i++) for (let j = -5; j < 5; j++) {
    g.quad(point(i - 1, j), point(i, j), point(i, j + 1), point(i - 1, j + 1), j === 2 ? 0x73644e : 0xb5aa89);
  }
  const sheet = new THREE.Mesh(g.build(), ctx.world.materials.plain);
  sheet.castShadow = true;
  ctx.scene.add(sheet);
  const v = ctx.entities.get(id, 'vehicle');
  const t = ctx.entities.get(id, 'transform');
  return () => {
    sheet.visible = v.needsRepair && !v.stolen && !v.away && !v.slot.hidden;
    if (!sheet.visible) return;
    sheet.position.copy(t.render.position);
    sheet.quaternion.copy(t.render.rotation);
  };
}
