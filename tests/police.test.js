import * as THREE from 'three';
import { PLAYER, POLICE } from '../src/config.js';
import { createEventBus } from '../src/core/events.js';
import { createRng } from '../src/core/rng.js';
import { createLoop } from '../src/core/loop.js';
import { COLLISION, createPhysics } from '../src/core/physics.js';
import { createPolice, PHASES } from '../src/police/police.js';
import { createWantedView, WORDS } from '../src/ui/wanted-view.js';
import { createWanted, levelOf } from '../src/police/wanted.js';
import { ADVICE, createAdvice } from '../src/police/advice.js';
import { createArrest } from '../src/police/arrest.js';
import { createDuty, HUNTED } from '../src/police/duty.js';
import { createRespray } from '../src/police/respray.js';
import { createChase } from '../src/police/chase.js';
import { createFoot } from '../src/police/foot.js';
import { createTransform } from '../src/core/transform.js';
import { nearestRoad } from '../src/roads/nearest-road.js';
import { createCityPlan } from '../src/world/city-plan.js';
import { roofGlow } from '../src/police/patrols.js';
import { createWitnesses } from '../src/police/witnesses.js';
import { ENGINE, HORN } from '../src/audio/spec.js';
import { CAR_NAMES, POLICE_WORD } from '../src/names.js';
import { BODIES, buildCarGeometry } from '../src/vehicles/car-models.js';
import { HANDLING } from '../src/vehicles/handling.js';
import { WORLD } from '../src/worlds/world.js';
import { readSaveFile, SAVE_VERSION, writeSaveFile } from '../src/save/save-file.js';
import { createTown } from './traffic.test.js';
import { assert } from './run.js';

const same = (value, wanted, what) => assert(value === wanted, `${what}: ${value}, not ${wanted}`);
const crime = (name) => ({ crime: name, x: 5, z: 7, dirX: 1, dirZ: 0, car: { type: 'coupe', color: 1 } });

function station() {
  const events = createEventBus();
  const told = [];
  events.on('police_phase_changed', (e) => told.push(`${e.before}>${e.phase}`));
  events.on('wanted_level_changed', (e) => told.push(`level ${e.before}>${e.level}`));
  const police = createPolice({ events });
  return { police, events, told, run: (seconds) => { for (let i = 0; i < Math.round(seconds * 60); i++) police.fixedUpdate(1 / 60); } };
}
/** A fresh station in each phase. */
const IN = {
  clear: () => {},
  report: (p) => p.calls(1),
  chase: (p) => p.hear(crime('person'), true),
  search: (p) => p.hear(crime('person')),
  cooling: (p, run) => { p.hear(crime('person')); run(POLICE.search[0] + 0.1); },
  arrest: (p) => { p.hear(crime('person'), true); p.arrest(); },
};

export default async function policeTests(test) {
  await test('police: the level follows the points, from 0 to 5', () => {
    same([0, 1, 2, 3, 6, 10, 15, 99].map(levelOf).join(), '0,1,1,2,3,4,5,5', 'levels');
    const wanted = createWanted();
    same(wanted.add('police'), 2, 'a police car hit first');
    for (let i = 0; i < 30; i++) wanted.add('person');
    same(wanted.level, 5, 'many crimes');
    const falls = [];
    while (wanted.level) falls.push(wanted.lower());
    same(falls.join(), '4,3,2,1,0', 'falls one by one');
  });
  await test('police: a call that ends without a report leaves nothing', () => {
    const { police, told } = station();
    police.calls(1);
    same(police.phase, 'report', 'on the phone');
    police.calls(0);
    same(police.phase, 'clear', 'stopped');
    same(police.level, 0, 'level');
    same(told.join(), 'clear>report,report>clear', 'events');
  });
  await test('police: chase, search, cooling down, and the level falls step by step', () => {
    const { police, told, run } = station();
    police.hear(crime('police'), true);
    same(police.phase, 'chase', 'seen by the police');
    run(POLICE.lost - 0.5);
    police.see({ x: 9, z: 9 });
    run(POLICE.lost - 0.5);
    same(police.phase, 'chase', 'seen again in between');
    same(police.lastSeen.x, 9, 'the last place');
    run(1);
    same(police.phase, 'search', 'lost');
    run(POLICE.search[1] + 0.1);
    same(police.phase, 'cooling', 'not found');
    run(POLICE.cool + 0.1);
    same(police.level, 1, 'one less');
    run(POLICE.cool + 0.1);
    same(police.phase, 'clear', 'over');
    same(police.lastSeen, null, 'forgotten');
    same(told.filter((t) => t.startsWith('level')).join(), 'level 0>2,level 2>1,level 1>0', 'levels told');
  });
  await test('police: nobody who is not wanted is chased', () => {
    const { police } = station();
    police.see({ x: 1, z: 1 });
    police.arrest();
    same(police.phase, 'clear', 'phase');
    same(police.lastSeen, null, 'nothing kept');
  });
  await test('police: a report by somebody else does not count as a view', () => {
    const { police, run } = station();
    police.hear(crime('person'), true);
    run(POLICE.lost - 0.5);
    police.hear(crime('ramming'));
    run(1);
    same(police.phase, 'search', 'lost all the same');
  });
  await test('police: everything can end at once, from every phase', () => {
    for (const phase in PHASES) {
      const { police, run } = station();
      IN[phase](police, run);
      same(police.phase, phase, 'prepared');
      police.end('activity');
      same(police.phase, 'clear', `from ${phase}`);
      same(police.level, 0, `level from ${phase}`);
      run(200);
      same(police.phase, 'clear', `stays, from ${phase}`);
    }
  });
  await test('police: whoever blacks out is not wanted any more', () => {
    const { police, events } = station();
    police.hear(crime('person'), true);
    events.emit('player_knocked_out', {});
    same(police.phase, 'clear', 'phase');
    same(police.level, 0, 'level');
  });
  await test('police: nothing moves on while the game stands still', () => {
    const { police } = station();
    police.hear(crime('person'), true);
    const loop = createLoop({ fixed: police.fixedUpdate, render: () => {} });
    for (let i = 0; i < 600; i++) loop.advance(1 / 60);
    same(police.phase, 'chase', 'paused for ten seconds');
    same(police.lastSeen.seconds, 0, 'age of what they know');
    loop.paused = false;
    for (let i = 0; i < 600; i++) loop.advance(1 / 60);
    same(police.phase, 'search', 'ten seconds of play');
  });
  await witnessTests(test);
  await patrolTests(test);
  await chaseTests(test);
  await escapeTests(test);
  await arrestTests(test);
  await adviceTests(test);
  await dutyTests(test);
  await resprayTests(test);
}

/** A street with three people and two cars, and the real state of the police. */
async function street() {
  const physics = await createPhysics();
  const { RAPIER, world } = physics;
  const wall = world.createCollider(RAPIER.ColliderDesc.cuboid(20, 10, 0.5).setTranslation(0, 5, 500).setCollisionGroups(COLLISION.world));
  world.step();
  const events = createEventBus();
  const police = createPolice({ events });
  const person = (id, x, z) => ({ id, x, y: 0.15, z, active: true, act: 'walk', react: null, life: 1, temper: { patient: 0.5 }, reactUntil: 0 });
  const people = [person(0, 0, 6), person(1, 12, 0), person(2, 60, 0)];
  const cars = new Map([[7, { type: 'coupe' }], [8, { type: 'saloon' }], [9, { type: 'patrol' }]]);
  const body = (id, x, speed) => ({ id, x, z: 0, dirX: 1, dirZ: 0, speed });
  const others = [body(7, 0, 9), body(8, 5, 0), body(9, 5, 0)];
  const ctx = { events, physics, entities: { get: (id) => cars.get(id) }, vehicles: { drivenId: 7 }, traffic: { others } };
  const patrols = [];
  const witnesses = createWitnesses(ctx, {
    police, walkers: { active: people, onRoad: () => false }, patrols: () => patrols,
    reactions: { act: (who, kind) => (who.react = kind) },
  });
  const run = (seconds) => { for (let i = 0; i < Math.round(seconds * 60); i++) { witnesses.fixedUpdate(1 / 60); police.fixedUpdate(1 / 60); } };
  const at = { x: 0, y: 0, z: 0 };
  return {
    ctx, events, police, people, others, patrols, witnesses, run, wall: (z) => { wall.setTranslation({ x: 0, y: 5, z }); world.step(); },
    hit: (id = 5, impulse = 600) => events.emit('pedestrian_hit', { pedestrianId: id, vehicleId: 7, impulse, position: at }),
    crash: (other = 8, impulse = 9000) => events.emit('vehicle_collided', { vehicleId: other, otherId: 7, impulse, position: at }),
    steal: () => { events.emit('driver_pulled_out', { vehicleId: 7, position: at }); events.emit('vehicle_stolen', { vehicleId: 7, position: at }); },
  };
}

async function witnessTests(test) {
  await test('witnesses: somebody near calls, and only the finished call counts', async () => {
    const s = await street();
    s.hit();
    s.run(2);
    same(s.police.phase, 'report', 'on the phone');
    same(s.people.map((p) => p.react).join(), 'call,,', 'the nearest one calls');
    same(s.police.level, 0, 'not known yet');
    s.run(7);
    same(s.police.phase, 'search', 'known');
    same(s.police.level, 1, 'level');
  });
  await test('witnesses: a call that is stopped does not count', async () => {
    for (const stop of [(p) => (p.react = 'flee'), (p) => (p.act = p.react = 'down'), (p) => (p.active = false), (p) => (p.life += 1)]) {
      const s = await street();
      s.hit();
      s.run(3);
      stop(s.people[0]);
      s.run(12);
      same(s.police.level, 0, 'level');
      same(s.police.phase, 'clear', 'phase');
    }
  });
  await test('witnesses: whoever lies, flees, was hit, is far or sees nothing does not call', async () => {
    const lying = await street();
    lying.people[0].act = 'down';
    lying.people[1].react = 'flee';
    lying.hit();
    lying.run(12);
    same(lying.police.level, 0, 'nobody able');
    const own = await street();
    own.people.splice(1);
    own.hit(0);
    own.run(12);
    same(own.police.level, 0, 'only the one who was hit');
    const behind = await street();
    behind.people.splice(1);
    behind.wall(3);
    behind.hit();
    behind.run(12);
    same(behind.police.level, 0, 'behind a wall');
  });
  await test('witnesses: one crash is one crime, whatever touches how often', async () => {
    const s = await street();
    for (let i = 0; i < 20; i++) {
      s.crash();
      s.run(0.1);
    }
    s.run(10);
    same(s.police.level, 1, 'level after one crash');
    const theft = await street();
    theft.steal();
    theft.run(1.5);
    same(theft.witnesses.calls.length, 1, 'one call for one car');
  });
  await test('witnesses: only the player who drives into somebody is reported', async () => {
    const s = await street();
    s.others[0].speed = 0;
    s.others[1].speed = -12;
    s.crash();
    s.others[0].speed = 1;
    s.crash(8, 800);
    s.hit(5, 60);
    s.run(12);
    same(s.police.level, 0, 'hit by another car, and a light touch');
  });
  await test('witnesses: a police car that sees it knows at once', async () => {
    const s = await street();
    s.patrols.push({ id: 9, x: 5, z: 0 });
    s.crash(9);
    same(s.police.phase, 'chase', 'phase');
    same(s.police.level, 2, 'level for a police car');
  });
  await test('witnesses: nothing from before an end comes back, whoever saw it or is on the phone', async () => {
    for (const before of [0.5, 2, 4, 5.5]) for (const end of ['arrest', 'knockout', 'activity', 'off']) {
      const s = await street();
      s.hit(5);
      s.run(before);
      if (end === 'knockout') s.events.emit('player_knocked_out', {});
      else s.police.end(end);
      const [caller] = s.people;
      if (before > 1.5) same(caller.reactUntil, 0, 'puts the phone away');
      caller.react = 'call'; // and even if they stayed as they are
      s.hit(5); // the same person again, as when a car rolls on
      s.run(30);
      same(`${s.police.phase} ${s.police.level} ${s.witnesses.calls.length}`, 'clear 0 0', `${end} after ${before} s`);
      caller.react = null;
      s.hit(6);
      s.run(12);
      assert(s.police.level > 0, 'a new crime counts');
    }
  });
  await test('witnesses: what a car does while the player is out counts for nobody', async () => {
    for (const out of [{ vitals: { down: true } }, { arrest: { active: true } }]) {
      const s = await street();
      Object.assign(s.ctx, out);
      s.hit();
      s.crash();
      s.run(12);
      same(s.police.level, 0, 'level');
    }
  });
  await test('witnesses: an old report raises the level, and changes nothing that the police have seen since', async () => {
    const sight = { x: 300, z: 40, dirX: 0, dirZ: 1, speed: 20, car: { id: 8, type: 'saloon', color: 3 } };
    const known = (police) => { const { seconds, ...rest } = police.lastSeen; return JSON.stringify(rest); };
    for (const phase of ['chase', 'search', 'cooling']) {
      const s = await street();
      s.police.hear(crime('theft'));
      s.run(0.5);
      s.hit(); // seen by somebody, who calls about seven seconds later
      s.run(0.5);
      s.police.see(sight); // in another car by now, and nobody saw the change
      if (phase === 'chase') for (let i = 0; i < 30; i++) { s.run(0.2); s.police.see(sight); }
      const what = known(s.police);
      if (phase === 'cooling') {
        s.run(POLICE.lost + 0.1);
        s.police.lose('respray');
      }
      let [level, seconds, age] = [s.police.level, 0, 0];
      let raised = false;
      for (let i = 0; i < 12 * 60 && !raised; i++) {
        [seconds, age] = [s.police.seconds, s.police.lastSeen.seconds];
        if (phase === 'chase' && i % 60 === 0) { s.police.see({ ...sight, at: undefined }); [seconds, age] = [0, 0]; }
        s.run(1 / 60);
        raised = s.police.level > level;
      }
      assert(raised, `${phase}: the call got through`);
      if (phase !== 'chase') same(known(s.police), what, `${phase}: place, direction and car`);
      else same(`${s.police.lastSeen.x} ${s.police.lastSeen.car.id}`, '300 8', 'chase: place and car');
      assert(Math.abs(s.police.lastSeen.seconds - age - 1 / 60) < 1e-6, `${phase}: how long ago`);
      if (phase === 'search') assert(s.police.seconds > seconds, 'the search goes on, not from the beginning');
      s.run(1 / 60);
      same(s.police.phase, phase, 'phase');
    }
  });
  await test('witnesses: of two calls the later crime counts for the place, whichever gets through first', () => {
    for (const order of [[0, 1], [1, 0]]) {
      const { police, run } = station();
      run(10);
      const reports = [{ ...crime('person'), x: 1, at: 2 }, { ...crime('ramming'), x: 2, at: 6 }];
      for (const i of order) { police.hear(reports[i]); run(1); }
      same(`${police.lastSeen.x} ${police.level}`, '2 2', 'the later place, and both count');
      assert(Math.abs(police.lastSeen.seconds - (police.now - 6)) < 1e-6, 'as old as it is');
    }
  });
  await test('witnesses: two hundred random minutes with people, sightings, changes of car and ends', async () => {
    const rng = createRng(4, 'police');
    const random = () => rng.next();
    const s = await street();
    let [last, ended, old] = [null, 0, 0];
    const { hear } = s.police;
    s.police.hear = (report, seen) => {
      assert((report.at ?? s.police.now) >= ended, 'a crime from before the end');
      const before = s.police.lastSeen;
      hear(report, seen);
      if (before && report.at < before.at) {
        old += 1;
        assert(s.police.lastSeen === before, 'an old report changed what they know');
      }
    };
    s.police.whenEnded(() => { ended = s.police.now; last = null; });
    for (let i = 0; i < 24000; i++) {
      const what = random();
      if (what < 0.1) s.hit(5 + Math.floor(random() * 40));
      else if (what < 0.14) s.crash(8);
      else if (what < 0.17) s.steal();
      else if (what < 0.3) s.police.see({ x: random() * 500, z: 0, car: { id: random() < 0.5 ? 7 : 8, color: 1 } });
      else if (what < 0.31) s.police.end('off');
      else if (what < 0.32) s.events.emit('player_knocked_out', {});
      else if (what < 0.33) s.police.lose('respray');
      for (const person of s.people) if (random() < 0.05) person.react = null; // some hang up
      s.run(0.5);
      const { lastSeen } = s.police;
      if (last && lastSeen) assert(lastSeen.at >= last.at, 'what they know got older');
      last = lastSeen;
      if (lastSeen) assert(Math.abs(s.police.now - lastSeen.at - lastSeen.seconds) < 1e-3, 'its age');
    }
    assert(old > 50, `only ${old} old reports`);
  });
  await test('witnesses: nothing counts while the police are off', async () => {
    const s = await street();
    s.police.enabled = false;
    s.hit();
    s.steal();
    s.run(12);
    same(s.police.level, 0, 'level');
  });
}

async function patrolTests(test) {
  await test('patrols: their car is in every table, and no common car', () => {
    for (const table of [BODIES, HANDLING, CAR_NAMES, ENGINE, HORN]) assert(WORLD.patrol in table);
    assert(!(WORLD.patrol in WORLD.vehicles), 'nobody else drives one');
    for (const letter of POLICE_WORD) assert('CEILOP'.includes(letter), `no shape for the letter ${letter}`);
    const [own, plain] = ['patrol', 'saloon'].map((id) => buildCarGeometry(id).trim.getAttribute('position').count);
    assert(own > plain, 'band, word and lights');
  });
  await test('patrols: they take the place of other cars and add none', () => {
    const plain = createTown(3);
    const { traffic, run } = createTown(3, 1, 5);
    for (const town of [plain.traffic, traffic]) town.setShare(1);
    traffic.setPatrols(2);
    let [most, theirs, seen] = [0, 0, 0];
    for (let i = 0; i < 40; i++) {
      run(6);
      most = Math.max(most, traffic.active.length);
      theirs = traffic.active.filter((car) => car.vehicle.type === WORLD.patrol).length;
      assert(theirs <= 2, `${theirs} police cars`);
      seen = Math.max(seen, theirs);
    }
    same(seen, 2, 'police cars seen');
    assert(most <= plain.traffic.cars.length, `${most} cars`);
    traffic.setPatrols(0);
    run(60);
    assert(traffic.active.length > 10, 'the street is not empty without them');
  });
  await test('patrols: they come when called, also with the few cars of a phone, late at night, and not with the traffic off', () => {
    const theirs = (town) => town.traffic.active.filter((car) => car.vehicle.type === WORLD.patrol).length;
    for (const [amount, share] of [[5, 1], [5, 0.1], [14, 0.1], [0, 1]]) {
      const town = createTown(3, 1, 5);
      const { traffic, ctx, run } = town;
      traffic.setAmount(amount);
      traffic.setShare(share);
      traffic.setPatrols(2);
      let calm = 0;
      for (let i = 0; i < 20; i++) {
        run(6);
        calm = Math.max(calm, theirs(town));
        assert(calm <= Math.floor((amount * share) / 4), `${calm} police cars among ${amount * share}`);
      }
      const { x, z } = ctx.focus.position;
      let called = 0;
      for (let i = 0; i < 20; i++) {
        traffic.setPatrols(2, { x, z });
        run(3);
        called = Math.max(called, theirs(town));
        assert(traffic.active.length <= Math.max(2, Math.round(amount * share)) || !amount, 'more cars than allowed');
      }
      same(called, amount ? 2 : 0, `police cars called with ${amount} cars, share ${share}`);
    }
  });
  await test('patrols: the roof lights change at most twice a second, and are steady when calm', () => {
    const out = [0, 0];
    let [changes, before] = [0, 0];
    for (let i = 0; i < 600; i++) {
      roofGlow(out, i / 60, false);
      assert(out.every((v) => v >= 0 && v <= 1), `${out}`);
      const now = out[0] > 0.5 ? 1 : 2;
      if (before && now !== before) changes += 1;
      before = now;
    }
    assert(changes > 8 && changes <= 20, `${changes} changes in ten seconds`);
    const [a, b] = [roofGlow([0, 0], 0.1, true), roofGlow([0, 0], 0.9, true)];
    same(a.join(), b.join(), 'calm');
  });
}

/** A town with police in it, but without ground: the cars drive along their lanes. `ctx.focus` is the player, on foot. */
function hunt({ seed = 3, level = 3, sees = () => true } = {}) {
  const town = createTown(seed, 1, POLICE.cars);
  const { ctx, traffic } = town;
  const s = station();
  const cars = traffic.cars.filter((car) => car.vehicle.type === WORLD.patrol);
  const patrols = { cars, get out() { return cars.filter((car) => car.state !== 'away' && car.state !== 'taken'); } };
  const chase = createChase(ctx, { traffic, police: s.police, patrols, freeView: (...line) => sees(...line) });
  for (let i = 0; i < 9 && s.police.level < level; i++) s.police.hear({ crime: 'police', x: ctx.focus.position.x, z: ctx.focus.position.z });
  return {
    ...town, ...s, cars, chase, patrols,
    step(seconds, each = null) {
      for (let i = 0; i < seconds * 60; i++) {
        traffic.setPatrols(Math.max(2, chase.wanted), chase.wanted ? chase.guess : null);
        town.run(1 / 60);
        chase.fixedUpdate(1 / 60);
        s.police.fixedUpdate(1 / 60);
        each?.(i / 60);
      }
    },
  };
}

async function chaseTests(test) {
  await test('chase: they come from near by, unseen, and find the place', () => {
    for (const seed of [3, 7]) {
      const h = hunt({ seed });
      const at = h.ctx.focus.position;
      const known = new Map();
      let nearest = Infinity;
      h.step(60, () => {
        for (const car of h.cars) {
          const { x, z } = car.transform.current.position;
          if (car.state === 'drive' && known.get(car.id) === 'away') assert(h.sight.hidden(x, z), `car ${car.id} appears in view`);
          known.set(car.id, car.state);
          if (car.state === 'drive') nearest = Math.min(nearest, Math.hypot(x - at.x, z - at.z));
        }
        assert(h.chase.hunters.length <= POLICE.chase.cars[h.police.level], `${h.chase.hunters.length} cars at level ${h.police.level}`);
      });
      assert(nearest < 30, `seed ${seed}: nearest ${nearest.toFixed(0)} m`);
    }
  });
  for (const [who, pavement, react] of [['on the street', false, null], ['who jump aside on the pavement', true, 'dodge'], ['who walk calmly along the pavement', true, null]]) await test(`chase: past people ${who}`, () => {
    const h = hunt({ level: 5, sees: () => false });
    const active = [];
    for (const edge of h.plan.network.graph.edges) {
      if (edge.kind !== 'lane' || edge.length < 60) continue;
      const [a, b] = [edge.points[0], edge.points[1]];
      const long = Math.hypot(b.x - a.x, b.z - a.z);
      if (long < 50) continue;
      const [dx, dz] = [(b.x - a.x) / long, (b.z - a.z) / long];
      active.push({ x: (a.x + b.x) / 2 - dz * 1.9, z: (a.z + b.z) / 2 + dx * 1.9, v: 0, yaw: 0, act: 'walk', react }); // beside the car, never in front of it
    }
    h.ctx.walkers = { active, isPavement: () => pavement };
    let [passed, fast] = [0, 0];
    const since = new Map(); // one that is called in right beside somebody needs a moment to brake; a new route may still surprise one, so 9 and not 7
    h.step(60, (t) => {
      for (const car of [...since.keys()]) if (!h.chase.hunters.includes(car)) since.delete(car);
      for (const car of h.chase.hunters) {
        if (!since.has(car)) since.set(car, t);
        if (car.state !== 'drive' || t - since.get(car) < 2) continue;
        const { position: p, rotation: r } = car.transform.current;
        const [fx, fz] = [-2 * (r.x * r.z + r.w * r.y), -(1 - 2 * (r.x * r.x + r.y * r.y))];
        for (const { x, z } of active) {
          if (Math.abs((x - p.x) * fx + (z - p.z) * fz) > car.length / 2 || Math.abs((z - p.z) * fx - (x - p.x) * fz) > car.width / 2 + 1.2) continue;
          passed += 1;
          fast = Math.max(fast, car.v);
        }
      }
    });
    assert(passed > 0, 'nobody was passed');
    const calm = pavement && !react; // they are not in its way, and a chase that crawls past every one of them is none
    assert(calm ? fast > 9 : fast < 9, `${fast.toFixed(1)} m/s past somebody`);
  });
  await test('chase: they know only what they have seen', () => {
    const h = hunt({ sees: () => false });
    const { x, z } = h.police.lastSeen;
    h.step(20, (t) => (h.ctx.focus.position.x = x + t * 10));
    same(`${h.police.lastSeen.x},${h.police.lastSeen.z}`, `${x},${z}`, 'the last place');
    same(h.police.phase, 'search', 'phase');
    assert(h.police.lastSeen.seconds > 19, 'and it gets old');
  });
  await test('chase: the others make way for a siren, and nobody drives through anybody', () => {
    const h = hunt({ level: 5, sees: () => false });
    let aside = 0;
    h.step(40, () => {
      aside = Math.max(aside, h.traffic.active.filter((car) => car.aside && !car.urgent).length);
    });
    assert(aside > 0, 'somebody keeps to the kerb');
    h.police.end('off');
    h.step(40);
    same(h.traffic.active.filter((car) => car.aside && Math.abs(car.way.across()) > 0.3 && car.v > 2).length, 0, 'back in their lanes');
  });
  await test('chase: a roadblock comes unseen, only from level 4, and goes again', () => {
    let stood = 0;
    for (const [seed, level] of [[3, 3], [3, 4], [7, 5]]) {
      const h = hunt({ seed, level, sees: () => false });
      const { x, z } = h.ctx.focus.position;
      let was = null;
      h.step(70, () => {
        // Seen again and again, on the way in one direction.
        h.police.see({ x, z, dirX: seed === 3 ? 1 : 0, dirZ: seed === 3 ? 0 : 1, speed: 12, car: { id: 1, type: 'coupe', color: 1 } });
        const { now } = h.chase.roadblock;
        if (now && now !== was) {
          stood += 1;
          assert(level >= POLICE.block.level, 'too early');
          for (const car of now.cars) assert(h.sight.hidden(car.transform.current.position.x, car.transform.current.position.z), 'appears in view');
        }
        was = now;
      });
      h.police.end('off');
      h.step(1);
      same(h.chase.roadblock.now, null, 'over');
      same(h.cars.filter((car) => car.state === 'block').length, 0, 'cars left across the street');
    }
    assert(stood > 0, 'there was one');
  });
  await test('chase: it ends cleanly', () => {
    const h = hunt({ level: 5 });
    h.step(15);
    assert(h.chase.hunters.length > 0);
    h.police.end('off');
    h.step(1);
    same(h.chase.hunters.length, 0, 'cars after the player');
    same(h.cars.filter((car) => car.hunt || car.urgent || car.kind === 'police').length, 0, 'left over');
    same(h.chase.wanted, 0, 'called in');
  });
}

async function escapeTests(test) {
  await test('escape: the search area shrinks round the last known place, and is over sooner outside it', () => {
    const { police, run } = station();
    police.hear(crime('person'));
    const first = police.area.r;
    same(`${police.area.x},${police.area.z}`, '5,7', 'middle');
    run(10);
    assert(police.area.r < first && police.area.r > first * POLICE.area.least, `${police.area.r}`);
    police.leaves(true);
    run((POLICE.search[0] - 10) / 2 + 0.2);
    same(police.phase, 'cooling', 'outside');
    same(police.area, null, 'no area any more');
  });
  await test('escape: a new colour or a car nobody saw is not known, one they saw is', () => {
    const paint = (hex) => ({ getHex: () => hex });
    const drive = (h, id, hex) => {
      const wreck = h.addWreck(h.ctx.focus.position.x, h.ctx.focus.position.z, 1, 0);
      Object.assign(h.ctx.entities.get(wreck, 'vehicle').slot, { color: paint(hex) });
      h.ctx.vehicles.drivenId = wreck;
      return wreck;
    };
    // The officers stay where they are, 40 m away.
    const meet = (seen, known) => {
      const h = hunt({ level: 2 });
      h.step(1);
      const id = drive(h, 0, 5);
      const car = { id, type: 'saloon', color: known };
      h.police.see({ x: 0, z: 0, car });
      if (!seen) h.run(0);
      const [officer] = h.patrols.out;
      const at = h.ctx.focus.position;
      const out = h.patrols.out.length;
      for (const other of h.patrols.cars) other.transform.current.position.set(at.x + 40, 0.5, at.z);
      if (!seen) for (let i = 0; i < (POLICE.chase.change + 0.2) * 60; i++) h.police.fixedUpdate(1 / 60);
      const before = h.police.lastSeen;
      for (let i = 0; i < out * 3; i++) h.chase.fixedUpdate(1 / 60);
      assert(officer);
      return h.police.lastSeen !== before;
    };
    assert(meet(false, 5), 'the same car is known');
    assert(!meet(false, 6), 'another colour is not');
    assert(meet(true, 6), 'unless they saw the change');
  });
}

/** The messages that explain the police, with a hud that shows one message at a time. */
async function adviceTests(test) {
  const scene = (stored = {}) => {
    let left = 0;
    const shown = [];
    const hud = { message: '', toast(text, seconds) { hud.message = text; left = seconds; shown.push(text); }, withdraw(text) { if (hud.message === text) hud.message = ''; } };
    const save = { get: (key, fallback) => stored[key] ?? fallback, set: (key, value) => { stored[key] = value; } };
    const ctx = { save, hud, police: { phase: 'clear' }, firstGoal: { step: null } };
    const advice = createAdvice(ctx);
    const run = (seconds) => {
      for (let i = 0; i < Math.round(seconds * 60); i++) {
        advice.update(1 / 60);
        if (left > 0 && (left -= 1 / 60) <= 0) hud.message = '';
      }
    };
    return { ctx, hud, stored, shown, run };
  };
  await test('advice: call, chase and search are explained once for each player, for five seconds at least', () => {
    const s = scene();
    for (const phase of ['report', 'chase', 'search', 'cooling', 'clear', 'report', 'chase', 'search']) {
      s.ctx.police.phase = phase;
      s.run(8);
    }
    same(s.shown.join('|'), Object.values(ADVICE).join('|'), 'messages');
    same(JSON.stringify(s.stored.told), '{"report":1,"chase":1,"search":1}', 'in the save');
    assert(POLICE.advice.read >= 5 && POLICE.advice.seconds > POLICE.advice.read, 'long enough');
    const later = scene(s.stored);
    later.ctx.police.phase = 'chase';
    later.run(8);
    same(later.shown.length, 0, 'at the next visit');
  });
  await test('advice: it waits for the first goal and for other messages, and one that was cut short comes again', () => {
    const s = scene();
    s.ctx.firstGoal.step = 'car';
    s.ctx.police.phase = 'chase';
    s.run(5);
    same(s.shown.length, 0, 'over the first goal');
    s.ctx.firstGoal.step = null;
    s.hud.toast('Something else', 3);
    s.run(2.9);
    same(s.shown.length, 1, 'over another message');
    s.run(2);
    same(s.hud.message, ADVICE.chase, 'after it');
    s.hud.toast('More urgent', 2);
    s.run(1);
    same(s.stored.told, undefined, 'cut short, so not read');
    s.run(8);
    same(s.shown.filter((text) => text === ADVICE.chase).length, 2, 'told again');
    same(s.stored.told.chase, 1, 'read now');
    const damaged = scene({ told: 'nonsense' });
    damaged.ctx.police.phase = 'search';
    damaged.run(8);
    same(damaged.stored.told.search, 1, 'over a damaged part');
  });
  await test('advice: one that is not true any more goes at once, and does not count as read', () => {
    const s = scene();
    s.ctx.police.phase = 'report';
    s.run(3);
    s.ctx.police.phase = 'clear';
    s.run(1 / 60);
    same(s.hud.message, '', 'the call is over');
    same(s.stored.told, undefined, 'three seconds');
    s.ctx.police.phase = 'chase';
    s.run(2);
    s.ctx.police.phase = 'search';
    s.run(0.1);
    same(s.hud.message, ADVICE.search, 'the next one takes its place');
    s.run(5.1);
    same(JSON.stringify(s.stored.told), '{"search":1}', 'only that one was read');
    s.hud.toast('Something else', 3);
    s.ctx.police.phase = 'clear';
    s.run(1);
    same(s.hud.message, 'Something else', 'other messages stay');
  });
  await test('advice: a save file keeps what was told, and a damaged part loses only itself', () => {
    const file = (told) => readSaveFile(writeSaveFile({ version: SAVE_VERSION, settings: { fov: 60 }, told })).data;
    same(JSON.stringify(file({ report: 1, chase: 2, other: 1 }).told), '{"report":1}', 'only what the game knows');
    for (const nonsense of ['x', 7, null, [1], { chase: 'yes' }]) {
      same(file(nonsense).told, undefined, 'nonsense');
      same(file(nonsense).settings.fov, 60, 'the rest');
    }
  });
}

/** Somebody beside the street of a flat city, a police car on it, and the officers who can get out. */
async function yard() {
  const physics = await createPhysics();
  const { RAPIER, world } = physics;
  world.createCollider(RAPIER.ColliderDesc.cuboid(900, 0.5, 900).setTranslation(0, -0.5, 0));
  const plan = createCityPlan(3);
  let at = null;
  for (let x = -200; x < 200 && !at; x += 7) for (let z = -200; z < 200 && !at; z += 7) {
    const road = nearestRoad(plan.network, x, z, {});
    if (road.beyond > 14 && road.beyond < 18 && plan.terrain.waterDepth(x, plan.terrain.height(x, z), z) <= 0) at = { x, z, road: { x: road.x, z: road.z } };
  }
  const s = station();
  const car = { id: 1, body: true, state: 'hunt', v: 0, hunt: {}, vehicle: { type: WORLD.patrol, speed: 0, siren: true }, transform: createTransform() };
  car.transform.current.position.set(at.road.x, 0.6, at.road.z);
  const calls = [];
  const cars = [car];
  const traffic = { cars, others: [], time: 0, addOther: (o) => traffic.others.push(o), removeOther: (o) => (traffic.others = traffic.others.filter((one) => one !== o)), pursue() {}, rejoin: () => calls.push('rejoin') };
  const ctx = { plan, physics, vehicles: {}, scene: new THREE.Scene(), people: { others: [{}, {}], dress() {} }, sight: { hidden: () => true }, camera: new THREE.PerspectiveCamera() };
  world.step();
  const foot = createFoot(ctx, { traffic, police: s.police, chase: { hunters: cars }, freeView: () => true });
  s.police.hear({ ...crime('person'), x: at.x, z: at.z, car: null }, true);
  const player = { x: at.x, z: at.z };
  return {
    ...s, foot, car, player, at, add(x) {
      const more = { ...car, id: cars.length + 1, hunt: {}, vehicle: { ...car.vehicle }, transform: createTransform() };
      more.transform.current.position.set(at.road.x + x, 0.6, at.road.z);
      cars.push(more);
      return more;
    }, calls, traffic,
    step(seconds, each = null, seen = true) {
      for (let i = 0; i < seconds * 60; i++) {
        each?.(1 / 60);
        if (seen) s.police.see({ x: player.x, z: player.z, dirX: 1, dirZ: 0, speed: 0, car: null });
        foot.fixedUpdate(1 / 60);
        s.police.fixedUpdate(1 / 60);
        world.step();
      }
    },
    far: () => Math.min(...foot.out.map(({ transform: { current: { position: p } } }) => Math.hypot(p.x - player.x, p.z - player.z)), Infinity),
  };
}

async function arrestTests(test) {
  await test('on foot: an officer walks up to somebody beside the street, slower than they can run, and goes back', async () => {
    const y = await yard();
    y.step(12);
    same(y.foot.out.length, 1, 'officers out');
    assert(y.car.halt && y.car.officerOut, 'the car waits');
    assert(y.far() < POLICE.foot.hold.foot, `${y.far().toFixed(1)} m away`);
    // Off at a sprint: never caught up with.
    const from = y.far();
    const [dx, dz] = [y.at.x - y.at.road.x, y.at.z - y.at.road.z].map((v, _, both) => v / Math.hypot(...both));
    y.step(3, (dt) => { y.player.x += dx * PLAYER.sprintSpeed * dt; y.player.z += dz * PLAYER.sprintSpeed * dt; });
    assert(y.far() > from + 2, `still ${y.far().toFixed(1)} m behind`);
    y.police.end('time');
    y.step(1, null, false);
    same(y.foot.out.length, 0, 'gone');
    assert(!y.car.halt && !y.car.officerOut && !y.traffic.others.length, 'nothing left behind');
  });
  const scene = (foot = null) => {
    const s = station();
    const did = [];
    const officer = { body: true, v: 0, transform: { current: { position: { x: 8, y: 0, z: 0 } } } };
    const cars = { 7: { speed: 0 } };
    const ctx = {
      events: s.events, focus: { position: { x: 0, y: 0, z: 0 } }, locations: [], entities: { get: (id) => cars[id] },
      plan: { spawn: { player: { x: 50, z: 50, yaw: 1 } }, terrain: { height: () => 0 }, network: { segments: [] } }, world: { preload() {} },
      vehicles: { drivenId: 7, returnHome: (id) => did.push(`home ${id}`), holdStill() {} }, traffic: { cars: [] }, cameraRig: { face() {} },
      towing: { state: { vehicleId: 9 }, release: () => did.push('let go') }, vitals: { down: false }, input: { clear() {} },
      hud: { fade: (on) => did.push(on ? 'dark' : 'light'), toast() {}, help: (text) => did.push(text) },
      player: { state: { vehicleId: 7, grounded: true, velocity: { x: 0, z: 0 } }, exitCar: () => did.push('out'), teleport: (x, y, z) => did.push(`at ${x},${z}`), face() {} },
    };
    const arrest = createArrest(ctx, { police: s.police, chase: { hunters: [officer] }, foot });
    s.police.hear(crime('police'), true);
    return { ...s, ctx, did, officer, cars, arrest, run: (seconds, each) => { for (let i = 0; i < Math.round(seconds * 60); i++) { s.police.see({ x: 0, z: 0 }); each?.(); arrest.fixedUpdate(1 / 60); s.police.fixedUpdate(1 / 60); } } };
  };
  await test('on foot: a car that stops while both officers are out still goes on', async () => {
    const y = await yard();
    y.step(0.1);
    while (y.police.level < 3) y.police.hear({ ...crime('police'), x: y.at.x, z: y.at.z, car: null }, true);
    const [second, third] = [y.add(8), y.add(-8)];
    y.step(9);
    same(y.foot.out.length, POLICE.foot.most, 'officers out');
    const more = [y.car, second, third].find((car) => !car.halt);
    more.halt = true;
    y.step(0.1);
    assert(!more.halt && !more.officerOut, 'it waits for nobody');
  });
  await test('on foot: whoever stands still beside an officer is caught, and nobody else', () => {
    const at = (x, more = {}) => ({ car: {}, returns: false, transform: { current: { position: { x, y: 0, z: 0 } } }, ...more });
    const phase = (officers, still = true) => {
      const s = scene({ officers });
      s.officer.transform.current.position.x = 60; // no car near
      Object.assign(s.ctx.player.state, { vehicleId: null });
      s.ctx.vehicles.drivenId = null;
      if (!still) s.ctx.player.state.velocity.x = 5;
      s.run(POLICE.arrest.seconds + 0.2);
      return s.police.phase;
    };
    same(phase([at(2)]), 'arrest', 'beside one');
    same(phase([at(2)], false), 'chase', 'running');
    same(phase([at(9)]), 'chase', 'one further off');
    same(phase([at(2, { returns: true })]), 'chase', 'one who goes back');
    same(phase([at(2, { car: null })]), 'chase', 'one who is not out');
  });
  await test('arrest: three seconds still beside the police, then the player is let go and nothing is lost', () => {
    const s = scene();
    s.run(POLICE.arrest.seconds - 0.2);
    same(s.police.phase, 'chase', 'not yet');
    assert(s.arrest.officer, 'an officer has got out');
    s.run(0.4);
    same(s.police.phase, 'arrest', 'caught');
    s.run(3);
    same(s.did.join(), 'dark,let go,out,home 7,at 50,50,light,The police let you go again. Your car is where it was parked', 'what happened');
    same(`${s.police.phase} ${s.police.level}`, 'clear 0', 'over');
  });
  await test('arrest: a car of one\'s own is back in the garage, and that is what is said', () => {
    const s = scene();
    s.cars[7].owned = 'car1-1';
    s.run(POLICE.arrest.seconds + 3);
    same(s.did.at(-1), 'The police let you go again. Your car is back in the garage', 'said');
    assert(s.did.includes('home 7'), 'taken back');
  });
  await test('arrest: it costs money, and the message says how much', async () => {
    const s = scene();
    const sums = [];
    s.events.on('money_changed', ({ sum, reason }) => sums.push(`${reason} ${sum}`));
    s.ctx.ledger = { money: 950, pay: async (part) => part(1000) };
    s.run(POLICE.arrest.seconds + 0.2);
    await new Promise((done) => setTimeout(done));
    s.run(3);
    same(s.did.at(-1), 'The police let you go again. It cost you $50. Your car is where it was parked', 'said');
    same(sums.join(), 'arrest -50', 'told');
  });
  await test('arrest: only a car that was taken back is said to be back', () => {
    const last = (change) => {
      const s = scene();
      s.run(POLICE.arrest.seconds + 3); // an arrest with a car of the player before it, so nothing is left from that one
      s.did.length = 0;
      change(s.ctx);
      s.police.hear(crime('police'), true);
      s.run(POLICE.arrest.seconds + 3);
      assert(!s.did.some((what) => what.startsWith('home')), 'no car taken back');
      return s.did.at(-1);
    };
    same(last((ctx) => { ctx.player.state.vehicleId = ctx.vehicles.drivenId = null; }), 'The police let you go again', 'on foot');
    same(last((ctx) => ctx.traffic.cars.push({ id: 7 })), 'The police let you go again', 'in a car of the traffic');
  });
  await test('arrest: whoever moves, or has no police beside them, is not caught', () => {
    const moving = scene();
    moving.run(9, () => (moving.cars[7].speed = 2));
    const again = scene();
    let i = 0;
    again.run(9, () => (again.cars[7].speed = (i += 1) % 150 ? 0 : 2)); // off again after two and a half seconds each time
    const far = scene();
    far.officer.transform.current.position.x = POLICE.arrest.near + 1;
    far.run(9);
    const passing = scene();
    passing.officer.v = 9;
    passing.run(9);
    for (const s of [moving, again, far, passing]) same(`${s.police.phase} ${s.did.length}`, 'chase 0', 'phase and events');
  });
  await test('arrest: a knock-out in the middle of it leaves nothing dark', () => {
    const s = scene();
    s.run(POLICE.arrest.seconds + 0.3);
    s.events.emit('player_knocked_out', {});
    s.ctx.vitals.down = true;
    s.run(3);
    same(s.arrest.active, false, 'still going on');
    same(s.police.level, 0, 'level');
  });
}

async function dutyTests(test) {
  const shift = () => {
    const s = station();
    const did = [];
    s.police.whenEnded(() => did.push('forgotten'));
    const ctx = { race: { active: false }, runs: { active: false }, settings: { values: { police: true } } };
    const duty = createDuty(ctx, { police: s.police });
    return { ...s, ctx, did, duty };
  };
  await test('duty: a race, an activity or the setting ends everything, and nothing counts until it is over', () => {
    const starts = [(c) => (c.race.active = true), (c) => (c.runs.active = true), (c) => (c.settings.values.police = false)];
    const stops = [(c) => (c.race.active = false), (c) => (c.runs.active = false), (c) => (c.settings.values.police = true)];
    for (const name in IN) starts.forEach((start, i) => {
      const s = shift();
      IN[name](s.police, s.run);
      start(s.ctx);
      s.duty.fixedUpdate();
      same(`${s.police.phase} ${s.police.level} ${s.did.length}`, 'clear 0 1', name);
      s.police.hear(crime('police'), true);
      s.police.calls(2);
      s.duty.fixedUpdate();
      same(`${s.police.phase} ${s.police.level} ${s.did.length}`, 'clear 0 1', `${name}, later`);
      stops[i](s.ctx);
      s.duty.fixedUpdate();
      same(s.police.phase, 'clear', 'nothing comes back');
      s.police.hear(crime('person'));
      same(s.police.phase, 'search', 'on duty again');
    });
  });
  await test('duty: no activity starts while the police look for the player', () => {
    for (const name in IN) {
      const s = station();
      IN[name](s.police, s.run);
      same(s.police.hunting, ['chase', 'search', 'arrest'].includes(name), name);
    }
    assert(HUNTED.length > 10);
  });
}

async function resprayTests(test) {
  await test('respray: one new colour for the car they know, standing at the shop, out of their sight', () => {
    const shop = (phase, { x = 0, speed = 0, type = 'saloon', known = 7 } = {}) => {
      const s = station();
      let color = BODIES.saloon.colors[0];
      const painted = [];
      const vehicle = { type, speed, slot: { color: { getHex: () => color } } };
      const ctx = {
        events: s.events, police: s.police, locations: [{ type: 'garage', name: 'Shop', x: 0, z: 0 }], focus: { position: { x, y: 0, z: 0 } }, clock: { minutes: 11 },
        entities: { get: () => vehicle }, hud: { fade() {}, toast() {} }, vehicles: { drivenId: 7, visuals: { setHidden: (slot, hidden, hex) => painted.push((color = hex)) } },
      };
      const respray = createRespray(ctx);
      s.police.hear({ ...crime('person'), car: { id: known, type, color } }, phase === 'chase');
      const first = respray.prompt();
      for (let i = 0; i < 60 * 12; i++) {
        if (phase === 'chase') s.police.see({ x: 0, z: 0, car: { id: known, type, color } });
        respray.fixedUpdate(1 / 60);
        s.police.fixedUpdate(1 / 60);
      }
      return { painted, first, last: respray.prompt(), phase: s.police.phase };
    };
    const done = shop('search');
    assert(done.painted.length === 1 && done.painted[0] !== BODIES.saloon.colors[0], `painted ${done.painted}`);
    same(done.phase, 'cooling', 'they look no more');
    assert(done.first && !done.last, 'the prompt goes');
    for (const [name, one] of Object.entries({
      seen: shop('chase'), far: shop('search', { x: POLICE.respray.reach + 1 }), moving: shop('search', { speed: 3 }), patrol: shop('search', { type: 'patrol' }), unknown: shop('search', { known: 8 }),
    })) same(one.painted.length, 0, name);
  });

  await test('the badges show the level, and one word what the police do', () => {
    const box = document.createElement('div');
    const police = { level: 0, phase: 'clear' };
    const view = createWantedView({ police }, box);
    const look = (level, phase) => {
      Object.assign(police, { level, phase });
      view.update();
      return [box.querySelectorAll('.full').length, box.querySelector('b').textContent, box.classList.contains('on'), box.getAttribute('aria-label')];
    };
    same(box.querySelectorAll('svg').length, POLICE.levels.length, 'one badge for each level');
    for (const phase of Object.keys(PHASES)) if (phase !== 'clear') assert(WORDS[phase], `no word for ${phase}`);
    same(String(look(0, 'report')), '0,Call,true,Somebody is calling the police, level 0 of 5', 'on the phone');
    same(String(look(3, 'chase')), '3,Seen,true,Police chase, level 3 of 5', 'a chase');
    same(look(5, 'search')[0], 5, 'all of them');
    same(look(2, 'cooling')[1], 'Giving up', 'they give up');
    same(look(0, 'clear')[2], false, 'nothing to show');
  });
}
