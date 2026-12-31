import { createCharacter } from '../player/character/character.js';

const LOOK = { hair: 'crop', build: 'broad', sleeves: 'long', colors: { skin: 0x9c7150, hair: 0x2c211b, top: 0x14454b, trousers: 0x1d2a2e } };
const CLOTH = [0.3, 0.62, 0.68];

/** How an officer looks who has got out. Only drawn; made at the first time. */
export function createFigure(ctx) {
  let character = null;
  const state = { speed: 0, grounded: true, rise: 0, seated: 0, crouch: 0, steer: 0, turn: 0, tired: 0, bend: 0, groundAt: null, limbs: null, seat: 0.45, atTable: 0 };
  return {
    /** @param {{ x: number, z: number }} at @param {number} y height of the feet */
    show(dt, at, y, yaw, speed) {
      if (!character) {
        character = createCharacter(LOOK);
        ctx.people.dress(character, ctx.people.others[1 % ctx.people.others.length], CLOTH);
        ctx.scene.add(character.root);
      }
      const { root } = character;
      state.speed = speed;
      root.visible = true;
      root.position.set(at.x, y, at.z);
      root.rotation.y = yaw;
      character.update(dt, state, root.position.distanceTo(ctx.camera.position));
    },
    hide() {
      if (character) character.root.visible = false;
    },
  };
}
