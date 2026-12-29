import * as THREE from 'three';
import { createPhotoMode, pictureName } from '../src/camera/photo-mode.js';
import { PHOTO } from '../src/config.js';
import { COLLISION, createPhysics } from '../src/core/physics.js';
import { createGamepad } from '../src/input/gamepad.js';
import { createInput } from '../src/input/input.js';
import { assert } from './run.js';

const ACTIONS = ['forward', 'back', 'left', 'right', 'jump', 'lower'];

export default async function (test) {
  await test('a picture is named after the city and the moment', () => {
    assert(pictureName(new Date(2026, 0, 5, 9, 3, 7)) === 'port-calder-2026-01-05-090307.png', pictureName(new Date(2026, 0, 5, 9, 3, 7)));
  });

  const physics = await createPhysics();
  const { RAPIER, world } = physics;
  // A room of 6 by 6 metres, open above, with its walls 0.2 thick.
  for (const [x, z, hx, hz] of [[3.1, 0, 0.1, 3.2], [-3.1, 0, 0.1, 3.2], [0, 3.1, 3.2, 0.1], [0, -3.1, 3.2, 0.1]]) {
    world.createCollider(RAPIER.ColliderDesc.cuboid(hx, 20, hz).setTranslation(x, 20, z).setCollisionGroups(COLLISION.world));
  }
  world.step();
  const bar = document.createElement('div');
  bar.id = 'photo';
  const help = document.createElement('p');
  help.id = 'photo-help';
  document.body.append(...[bar, help].filter((part) => !document.getElementById(part.id)));
  const canvas = document.createElement('canvas');
  const input = createInput(canvas);
  input.enabled = true;
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
  const ctx = {
    camera, canvas, input, physics, plan: { terrain: { height: () => 0 } }, settings: { values: { sensitivity: 1, invertY: false, fov: 50 } },
    player: { state: { vehicleId: null }, collider: undefined }, vehicles: { setInteriorView() {} }, world: { fadePoles() {} },
    cameraRig: { yaw: 0.4, pitch: 0, hidesPlayer: true }, focus: { renderPosition: new THREE.Vector3(0, 0, 0) },
  };
  const photo = createPhotoMode(ctx);

  await test('the camera of photo mode never leaves through a wall or the ground, nor goes far from the player', () => {
    camera.position.set(0, 1.6, 0);
    photo.show();
    let moved = 0;
    for (const action of ACTIONS) {
      for (const turn of [0, 700, 1900]) {
        input.look(turn, 60);
        input.simulate(action, true);
        for (let i = 0; i < 240; i++) {
          const { x, y, z } = camera.position;
          photo.update(1 / 60);
          const p = camera.position;
          moved += Math.hypot(p.x - x, p.y - y, p.z - z);
          assert(Math.abs(p.x) < 3 - PHOTO.room + 0.01 && Math.abs(p.z) < 3 - PHOTO.room + 0.01, `through a wall at ${p.x}, ${p.z}`);
          assert(p.y >= PHOTO.room - 0.03, `in the ground at ${p.y}`);
          assert(p.distanceTo(new THREE.Vector3(0, 1, 0)) < PHOTO.reach + 0.05, 'too far');
        }
        input.simulate(action, false);
      }
    }
    assert(moved > 20, `it hardly moved: ${moved}`);
    photo.hide();
  });

  await test('a gamepad flies the camera, takes the picture and leaves', () => {
    const focused = document.hasFocus;
    document.hasFocus = () => true;
    try {
      const pad = { index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
      const said = [];
      const gamepad = createGamepad({ input, photo: { open: true }, cityMap: { open: false }, closePhoto: () => said.push('back') }, () => [pad]);
      input.onPress('photo', () => said.push('picture'));
      gamepad.poll(1 / 60);
      pad.axes[1] = -1;
      pad.buttons[7] = { pressed: true, value: 1 };
      gamepad.poll(1 / 60);
      assert(input.axis('back', 'forward') === 1 && input.axis('lower', 'jump') === 1, 'the camera does not move');
      for (const i of [0, 1]) {
        pad.buttons[i] = { pressed: true, value: 1 };
        gamepad.poll(1 / 60);
      }
      assert(said.join() === 'picture,back', said.join());
    } finally {
      document.hasFocus = focused;
    }
  });
}
