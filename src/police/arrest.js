import { KNOCKOUT, OWNING, POLICE } from '../config.js';
import { formatMoney } from '../owning/earning.js';
import { nearestRoad } from '../roads/nearest-road.js';

const { arrest: A } = POLICE;

/**
 * The end of a chase: who stands still for a few seconds with the police beside them is taken away, and stands in front of the offices again.
 * It costs a little money and the way: the car is back where it was parked, and a car on the hook is let go.
 */
export function createArrest(ctx, { police, chase, foot = null }) {
  const { player, vehicles, plan, world } = ctx;
  let held = 0; // seconds the player has stood still beside them
  let told = false;
  let dark = null; // seconds since the light went out, or null
  let moved = false;
  let paid = 0; // dollars, for this arrest
  let broughtBack = ''; // where a car is now: not one of the traffic, and not on foot

  /** The police car that stands beside the player, else an officer on foot, or null. */
  const beside = () => {
    const { x, z } = ctx.focus.position;
    let best = null;
    let least = A.near;
    for (const car of chase.hunters) {
      const { position } = car.transform.current;
      const far = Math.hypot(position.x - x, position.z - z);
      if (far < least && car.body && Math.abs(car.v) < A.still) [best, least] = [car, far];
    }
    if (best || !foot) return best;
    const reach = POLICE.foot.hold[vehicles.drivenId === null ? 'foot' : 'car'];
    return foot.officers.find((one) => {
      const { position } = one.transform.current;
      return one.car && !one.returns && Math.hypot(position.x - x, position.z - z) < reach;
    }) ?? null;
  };
  const speed = () => {
    const { drivenId } = vehicles;
    if (drivenId !== null) return Math.abs(ctx.entities.get(drivenId, 'vehicle').speed);
    return player.state.grounded ? Math.hypot(player.state.velocity.x, player.state.velocity.z) : 9;
  };

  /** In front of the offices, on the pavement, facing the street. */
  const place = () => {
    const offices = ctx.locations.find((l) => l.type === A.place);
    if (!offices) return { ...plan.spawn.player };
    const road = nearestRoad(plan.network, offices.x, offices.z, {});
    const [dx, dz] = [(offices.x - road.x) / road.distance, (offices.z - road.z) / road.distance];
    const out = road.segment.half + A.kerb;
    return { x: road.x + dx * out, z: road.z + dz * out, yaw: Math.atan2(dx, dz) };
  };
  /** Asked for at once, so that the other tabs have answered before the light comes back. */
  const fine = async () => {
    paid = 0;
    const { share, least, most } = OWNING.arrest;
    const sum = (await ctx.ledger?.pay((money) => Math.min(most, Math.max(least, money * share)))) ?? 0;
    if (!sum) return;
    paid = sum;
    ctx.events.emit('money_changed', { sum: -sum, money: ctx.ledger.money, reason: 'arrest' });
  };
  const takeAway = () => {
    const { vehicleId } = player.state;
    if (ctx.towing.state.vehicleId !== null) ctx.towing.release();
    if (vehicleId !== null) {
      player.exitCar();
      const own = Boolean(ctx.entities.get(vehicleId, 'vehicle').owned);
      broughtBack = own ? 'back in the garage' : ctx.traffic.cars.some((car) => car.id === vehicleId) ? '' : 'where it was parked';
      if (broughtBack) vehicles.returnHome(vehicleId);
    }
    const { x, z, yaw } = place();
    world.preload(x, z);
    player.teleport(x, plan.terrain.height(x, z) + 0.2, z);
    player.face(yaw);
    ctx.cameraRig.face(yaw);
    police.end('arrest');
  };

  const arrest = {
    place,
    /** 0 to 1: how near it is. */
    get held() {
      return held / A.seconds;
    },
    /** The car whose officer is on the way to the player, or null. */
    officer: null,
    get active() {
      return dark !== null;
    },
    fixedUpdate(dt) {
      if (dark !== null) {
        ctx.input.clear();
        dark += dt;
        if (!moved && dark >= KNOCKOUT.moveAfter) {
          moved = true;
          takeAway();
        }
        if (dark >= KNOCKOUT.wakeAfter || ctx.vitals.down) {
          dark = null;
          if (ctx.vitals.down) return;
          ctx.hud.fade(false);
          ctx.hud.help(`The police let you go again${paid ? `. It cost you ${formatMoney(paid)}` : ''}${broughtBack && `. Your car is ${broughtBack}`}`);
        }
        return;
      }
      if (police.phase !== 'chase') {
        held = 0;
        arrest.officer = null;
        if (!police.level) told = false;
        return;
      }
      const car = speed() < A.still ? beside() : null;
      held = car && police.lastSeen.seconds < 0.5 ? held + dt : 0;
      arrest.officer = held > A.out && !car?.walker && !car?.officerOut ? car : null;
      if (held > A.out && !told) {
        told = true;
        ctx.hud.toast('Stay here and you are arrested. Go on, and you may still get away', 4);
      }
      if (held < A.seconds) return;
      held = 0;
      arrest.officer = null;
      dark = 0;
      moved = false;
      broughtBack = '';
      police.arrest();
      fine();
      const { x, y, z } = ctx.focus.position;
      ctx.events.emit('player_arrested', { playerId: player.id, vehicleId: player.state.vehicleId, position: { x, y, z } });
      vehicles.holdStill(KNOCKOUT.moveAfter);
      ctx.hud.fade(true);
    },
  };
  return arrest;
}
