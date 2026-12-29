import * as THREE from 'three';
import { TYRE_EFFECTS } from '../config.js';
import { groundAt } from '../world/underfoot.js';

const share = (value, [from, to]) => Math.min(1, Math.max(0, (value - from) / (to - from)));
const LOOSE = { sand: new THREE.Color(0xd6cbb2), soil: new THREE.Color(0xb09f86), grass: new THREE.Color(0x9a9478) };

/**
 * What a wheel throws up, by the ground and how the car moves. Shares from 0 to 1.
 * @param {{ spray: number, smoke: number, dust: number }} out
 * @param {{ pace: number, slip: number, locked: boolean, surface: string, wet: number }} from pace in m/s, slip in degrees
 */
export function thrownUp(out, { pace, slip, locked, surface, wet }) {
  const loose = surface in LOOSE;
  const slide = Math.max(share(slip, TYRE_EFFECTS.slip), locked ? 0.8 : 0) * share(pace, TYRE_EFFECTS.slidePace);
  out.spray = loose || surface === 'planks' ? 0 : share(wet, [0.2, 0.7]) * share(pace, TYRE_EFFECTS.sprayPace);
  out.smoke = loose ? 0 : slide * (1 - Math.min(1, wet * 1.4));
  out.dust = loose ? (1 - Math.min(1, wet * 1.4)) * Math.max(slide, share(pace, TYRE_EFFECTS.dustPace) * 0.7) : 0;
  return out;
}

/** Spray, smoke and dust behind the rear wheels of the car being driven. It only reads the car. */
export function createTyreEffects(ctx) {
  const { entities, plan } = ctx;
  const { particles } = ctx.world;
  const due = [0, 0]; // particles owed to each rear wheel
  const at = new THREE.Vector3();
  const out = { spray: 0, smoke: 0, dust: 0 };
  const now = { pace: 0, slip: 0, locked: false, surface: 'asphalt', wet: 0 };
  let lookIn = 0;
  return {
    fixedUpdate(dt) {
      const id = ctx.player.state.vehicleId;
      const vehicle = id === null ? null : entities.get(id, 'vehicle');
      if (!vehicle?.car || vehicle.flooded || vehicle.car.pace < 1) return;
      const { car } = vehicle;
      const v = car.rigid.linvel();
      for (let i = 0; i < 2; i++) {
        if (!car.controller.wheelIsInContact(i + 2) || !car.controller.wheelContactPoint(i + 2, at)) continue;
        if (i === 0 && (lookIn -= dt) <= 0) {
          lookIn = 0.1;
          now.surface = groundAt(plan, at.x, at.z, at.y);
        }
        now.pace = car.pace;
        now.slip = car.slip;
        now.locked = car.locked;
        now.wet = ctx.weather?.wet ?? 0;
        thrownUp(out, now);
        const kind = out.dust > 0 ? 'dust' : out.spray > out.smoke ? 'spray' : 'smoke';
        const much = out[kind];
        if (much < 0.04) continue;
        due[i] += much * TYRE_EFFECTS.rate[kind] * dt;
        while (due[i] >= 1) {
          due[i] -= 1;
          const spread = () => (Math.random() - 0.5) * 2;
          const { carried, up } = TYRE_EFFECTS[kind];
          particles.emit(kind, at.x + spread() * 0.12, at.y + 0.12, at.z + spread() * 0.12,
            v.x * carried + spread() * 0.7, up * (0.5 + Math.random()), v.z * carried + spread() * 0.7,
            0.35 + 0.65 * much, 0.7 + 0.6 * much, at.y, LOOSE[now.surface] ?? null);
        }
      }
    },
  };
}
