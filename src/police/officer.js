import * as THREE from 'three';
import { POLICE } from '../config.js';
import { createCharacter } from '../player/character/character.js';
import { BODIES } from '../vehicles/car-models.js';

const { arrest: A } = POLICE;
const LOOK = { hair: 'crop', build: 'broad', sleeves: 'long', colors: { skin: 0x9c7150, hair: 0x2c211b, top: 0x14454b, trousers: 0x1d2a2e } };
const CLOTH = [0.3, 0.62, 0.68];

/** The officer who gets out when the player has stopped, walks up to them, and goes back to the car when they get away. Only drawn; made at the first time. */
export function createOfficer(ctx, { arrest }) {
  const { scene, plan } = ctx;
  let character = null;
  let car = null; // whose officer it is, while they are out
  let yaw = 0;
  const at = new THREE.Vector3();
  const door = new THREE.Vector3();
  const goal = new THREE.Vector3();
  const local = new THREE.Vector3();
  const back = new THREE.Quaternion();
  const state = { speed: 0, grounded: true, rise: 0, seated: 0, crouch: 0, steer: 0, turn: 0, tired: 0, bend: 0, groundAt: null, limbs: null, seat: 0.45, atTable: 0 };

  const doorOf = (from) => {
    const { position, rotation } = from.transform.render;
    const { width, eye } = BODIES[from.vehicle.type];
    return door.set(-width / 2 - 0.5, 0, eye[2]).applyQuaternion(rotation).add(position);
  };
  /** Where to go to the player: in a car to the door on this side of it, round the car and never through it. */
  const playerAt = (out) => {
    const { drivenId } = ctx.vehicles;
    if (drivenId === null) return out.copy(ctx.focus.renderPosition);
    const { position, rotation } = ctx.entities.get(drivenId, 'transform').render;
    const { width, length, eye } = BODIES[ctx.entities.get(drivenId, 'vehicle').type];
    local.copy(at).sub(position).applyQuaternion(back.copy(rotation).invert());
    const side = (local.x < 0 ? -1 : 1) * (width / 2 + 0.6);
    const beyond = Math.abs(local.z) > length / 2 && Math.abs(local.x) < Math.abs(side) - 0.1;
    return out.set(side, 0, beyond ? local.z : eye[2]).applyQuaternion(rotation).add(position);
  };
  const hide = () => {
    if (car) car.officerOut = false;
    car = null;
    if (character) character.root.visible = false;
  };
  return {
    get out() {
      return car;
    },
    update(dt) {
      if (!car && !arrest.officer) return;
      if (!character) {
        character = createCharacter(LOOK);
        ctx.people.dress(character, ctx.people.others[1 % ctx.people.others.length], CLOTH);
        scene.add(character.root);
      }
      if (!car) {
        car = arrest.officer;
        car.officerOut = true;
        at.copy(doorOf(car));
        yaw = Math.atan2(at.x - ctx.focus.position.x, at.z - ctx.focus.position.z);
      }
      // The car has gone, or is somebody else's: there is nobody to go back to.
      const gone = !car.hunt && !ctx.police.hunting && ctx.arrest.active === false;
      if (car.state === 'away' || car.state === 'taken' || gone) return void hide();
      const returns = arrest.officer !== car && !arrest.active;
      if (returns) goal.copy(doorOf(car));
      else playerAt(goal);
      const [dx, dz] = [goal.x - at.x, goal.z - at.z];
      const far = Math.hypot(dx, dz);
      const near = returns || ctx.vehicles.drivenId !== null ? 0.35 : A.reach;
      if (returns && far < near) return void hide();
      const speed = far > near ? (returns ? A.back : A.walk) : 0;
      at.x += (dx / (far || 1)) * Math.min(speed * dt, far);
      at.z += (dz / (far || 1)) * Math.min(speed * dt, far);
      // On arrival it turns to the player.
      const wants = speed > 0 ? Math.atan2(-dx, -dz) : Math.atan2(at.x - ctx.focus.renderPosition.x, at.z - ctx.focus.renderPosition.z);
      const turn = Math.atan2(Math.sin(wants - yaw), Math.cos(wants - yaw));
      yaw += Math.max(-9 * dt, Math.min(9 * dt, turn));
      state.speed = speed;
      const { root } = character;
      root.visible = true;
      root.position.set(at.x, ctx.walkers.isPavement(at.x, at.z) ? 0.15 : Math.max(0.02, plan.terrain.height(at.x, at.z)), at.z);
      root.rotation.y = yaw;
      character.update(dt, state, at.distanceTo(ctx.camera.position));
    },
  };
}
