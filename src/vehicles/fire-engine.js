import { FIRES } from '../config.js';
import { createRng } from '../core/rng.js';
import { nearestRoad } from '../roads/nearest-road.js';
import { BODIES } from './car-models.js';

/** Bins that burn in a city, always the same for a seed, and beside a street, where a fire engine gets to them. @returns {{ x: number, y: number, z: number, prop: object }[]} */
export function planFires(plan) {
  const bins = [...plan.chunks.values()].flatMap(({ props }) => props.filter(({ type, x, z }) => type === 'bin' && nearestRoad(plan.network, x, z).beyond < FIRES.beside));
  const rng = createRng(plan.seed, 'fires');
  const fires = [];
  for (let tries = 0; tries < 400 && fires.length < FIRES.count && bins.length; tries++) {
    const prop = bins[Math.floor(rng.next() * bins.length)];
    if (fires.some((fire) => Math.hypot(fire.x - prop.x, fire.z - prop.z) < FIRES.apart)) continue;
    fires.push({ x: prop.x, y: prop.y + 0.9 * prop.scale, z: prop.z, prop });
  }
  return fires;
}

/** How far from the cannon the water comes down on level ground, `high` metres below it. */
export const reachOf = (high, { ahead, up, falls }) => ahead * ((up + Math.sqrt(up * up + 2 * falls * Math.max(0, high))) / falls);

/**
 * The water of the fire engine, and what it is for: bins that burn here and there. The water puts them out, wets the street, and pushes light things and
 * people a little. It harms nobody.
 */
export function createFireEngine(ctx) {
  const { plan, vehicles, entities, input, events, world, physics } = ctx;
  const { particles } = world;
  const fires = planFires(plan).map((fire) => ({ ...fire, left: FIRES.seconds, back: 0, gone: false }));
  const jet = { on: false, x: 0, y: 0, z: 0, dirX: 0, dirZ: 0, far: 0 };
  const spread = () => (Math.random() - 0.5) * 2;
  let time = 0;
  let hiss = 0;
  let due = 0;
  let wet = 0;
  const driven = () => (vehicles.drivenId === null ? null : entities.get(vehicles.drivenId, 'vehicle'));

  const spray = (dt) => {
    const { cannon } = BODIES[driven().type];
    const { position: p, rotation: q } = entities.get(vehicles.drivenId, 'transform').current;
    const [fx, fz] = [-2 * (q.x * q.z + q.w * q.y), -(1 - 2 * (q.x * q.x + q.y * q.y))];
    const flat = Math.hypot(fx, fz) || 1;
    Object.assign(jet, { on: true, dirX: fx / flat, dirZ: fz / flat });
    // From the end of the barrel, which looks forward.
    const [x, y, z] = [p.x - jet.dirX * cannon[2], p.y + cannon[1], p.z - jet.dirZ * cannon[2]];
    const ground = p.y - BODIES[driven().type].hull / 2 - BODIES[driven().type].clearance;
    jet.far = reachOf(y - ground, FIRES.jet);
    // A wall stops it.
    jet.far = Math.min(jet.far, physics.wallAhead(x, y, z, jet.dirX, jet.dirZ, jet.far) ?? jet.far);
    Object.assign(jet, { x: x + jet.dirX * jet.far, y: ground, z: z + jet.dirZ * jet.far });
    for (let i = 0; i < FIRES.drops; i++) {
      const v = 1 + spread() * 0.06;
      particles.emit('jet', x, y, z, jet.dirX * FIRES.jet.ahead * v + spread() * 0.5, FIRES.jet.up * v + spread() * 0.3, jet.dirZ * FIRES.jet.ahead * v + spread() * 0.5, 1, 1, ground);
    }
    if (Math.random() < 0.5) particles.emit('spray', jet.x + spread(), ground + 0.1, jet.z + spread(), spread(), 0.8, spread(), 0.8, 1, ground);
    hiss -= dt;
    if (hiss <= 0) {
      hiss = FIRES.hiss;
      ctx.audio?.play('steam', 1, { x, y, z });
    }
    wet -= dt;
    if (wet <= 0) {
      wet = 0.25;
      ctx.marks?.wet(jet.x + spread() * 0.8, ground, jet.z + spread() * 0.8, 1.7);
    }
    // What stands along the last part of its way is touched too.
    for (const back of [0, 2.5]) world.propBodies.wash(jet.x - jet.dirX * back, jet.z - jet.dirZ * back, FIRES.wide, jet.dirX, jet.dirZ, FIRES.push.things);
    for (const person of ctx.walkers?.active ?? []) {
      const along = (person.x - x) * jet.dirX + (person.z - z) * jet.dirZ;
      const across = Math.abs((person.z - z) * jet.dirX - (person.x - x) * jet.dirZ);
      if (along < jet.far - 6 || along > jet.far + FIRES.wide || across > FIRES.wide || person.act === 'down' || person.act === 'sit') continue;
      if (!person.react) ctx.reactions.act(person, 'back', x, z);
      const [nx, nz] = [person.x + jet.dirX * FIRES.push.people * dt, person.z + jet.dirZ * FIRES.push.people * dt];
      if (ctx.walkers.isPavement(nx, nz)) Object.assign(person, { x: nx, z: nz });
    }
    for (const fire of fires) {
      if (fire.left <= 0 || Math.hypot(fire.x - jet.x, fire.z - jet.z) > FIRES.wide + 1) continue;
      fire.left -= dt;
      if (fire.left > 0) continue;
      fire.back = time + FIRES.again;
      for (let i = 0; i < 8; i++) particles.emit('spray', fire.x + spread() * 0.3, fire.y, fire.z + spread() * 0.3, spread(), 2 + Math.random(), spread(), 1, 1.4, fire.y - 0.9);
      events.emit('fire_put_out', { position: { x: fire.x, y: fire.y, z: fire.z } });
    }
  };
  // A bin that somebody runs over burns no longer, but nobody has put it out.
  const stops = [events.on('prop_hit', ({ type, position }) => {
    if (type !== 'bin') return;
    const fire = fires.find(({ prop }) => prop.x === position.x && prop.z === position.z);
    if (fire) Object.assign(fire, { left: 0, back: time + FIRES.again });
  })];

  return {
    fires, jet,
    get offered() {
      return Boolean(BODIES[driven()?.type]?.cannon);
    },
    fixedUpdate(dt) {
      time += dt;
      due += dt;
      jet.on = false;
      const now = due >= FIRES.every;
      if (now) due = 0;
      const { x, z } = ctx.camera.position;
      for (const fire of fires) {
        if (fire.left <= 0) {
          if (time > fire.back && Math.hypot(fire.x - x, fire.z - z) > FIRES.seen) fire.left = FIRES.seconds;
          continue;
        }
        if (!now || Math.hypot(fire.x - x, fire.z - z) > FIRES.seen) continue;
        const strong = 0.5 + 0.5 * (fire.left / FIRES.seconds);
        for (let i = 0; i < 2; i++) particles.emit('flame', fire.x + spread() * 0.17, fire.y - 0.05, fire.z + spread() * 0.17, spread() * 0.25, 1.1 + Math.random() * 1.2, spread() * 0.25, strong, strong);
        if (Math.random() < 0.35) particles.emit('soot', fire.x, fire.y + 0.7, fire.z, spread() * 0.2, 1.2, spread() * 0.2, 0.8, 0.8);
      }
      if (this.offered && input.isHeld('car_extra')) spray(dt);
    },
    dispose: () => stops.forEach((stop) => stop()),
  };
}
