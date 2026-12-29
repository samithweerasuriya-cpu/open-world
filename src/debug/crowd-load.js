import { createRng } from '../core/rng.js';
import { createCharacter } from '../player/character/character.js';

const CARS = 30;
const PEOPLE = 40;
const RADIUS = 70;
const SKINS = [0xb48a6e, 0x8a5c42, 0x5e3d2c, 0xcaa285, 0x9c7150];
const HAIRS = [0x2c211b, 0x17130f, 0x5b3d25, 0x8a6f4a, 0x6d6a66];
const TOPS = [0x454a4c, 0x6e3b34, 0x3c5247, 0x7d7564, 0x34445c, 0x8d8a84];
const STYLES = ['short', 'crop', 'bob', 'bun', 'beanie', 'bald'];

/**
 * ?bench=1&load=1: the cost of v0.3 before it exists. Thirty extra cars run full physics,
 * shuttling back and forth, and forty animated people walk near the camera.
 */
export function createCrowdLoad(ctx) {
  const rng = createRng('crowd-load');
  let people = null;
  let drivers = [];
  let time = 0;

  const createPeople = () => Array.from({ length: PEOPLE }, (_, i) => {
    const character = createCharacter({
      hair: STYLES[i % STYLES.length], build: i % 2 ? 'slim' : 'broad', sleeves: i % 3 ? 'long' : 'short',
      colors: { skin: rng.pick(SKINS), hair: rng.pick(HAIRS), top: rng.pick(TOPS), trousers: rng.pick([0x384150, 0x2b2d30, 0x5b5243]) },
    });
    ctx.scene.add(character.root);
    ctx.people.dress(character, ctx.people.others[i % ctx.people.others.length]);
    return { character, angle: rng.range(0, 6.28), distance: 4 + (i / PEOPLE) * 50, speed: rng.range(1.2, 3), state: { speed: 0, grounded: true } };
  });

  return {
    start() {
      people ??= createPeople();
      for (const { id } of drivers) ctx.vehicles.setDriver(id, null);
      drivers = [];
      for (const [id] of ctx.entities.all('vehicle')) {
        if (id === ctx.player.state.vehicleId || drivers.length >= CARS) continue;
        drivers.push({ id, controls: { throttle: 0, steer: 0, handbrake: false, offRoad: false, flooded: false } });
      }
    },
    fixedUpdate(dt) {
      time += dt;
      const { position } = ctx.focus;
      drivers.forEach(({ id, controls }, i) => {
        const p = ctx.entities.get(id, 'transform').current.position;
        // Keep all thirty around the driver, as traffic would be.
        if (Math.hypot(p.x - position.x, p.z - position.z) > RADIUS + 40) {
          const angle = (i / CARS) * Math.PI * 2;
          ctx.vehicles.placeCar(id, position.x + Math.cos(angle) * RADIUS * 0.6, 1, position.z + Math.sin(angle) * RADIUS, angle);
        }
        controls.throttle = Math.sin(time * 1.3 + i) > 0 ? 0.6 : -0.6;
        controls.steer = Math.sin(time * 0.7 + i * 2) * 0.4;
        ctx.vehicles.setDriver(id, controls);
      });
    },
    update(dt) {
      const { position } = ctx.camera;
      for (const person of people) {
        const { character, distance, state, speed } = person;
        person.angle += (speed * dt) / distance;
        const { x, z } = position;
        character.root.position.set(x + Math.cos(person.angle) * distance, 0.15, z + Math.sin(person.angle) * distance);
        character.root.rotation.y = -person.angle + Math.PI;
        state.speed = speed;
        character.update(dt, state, distance);
      }
    },
  };
}
