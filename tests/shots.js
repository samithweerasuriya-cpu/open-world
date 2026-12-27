/**
 * Fixed camera spots for before-and-after screenshots. Open ./?debug=1&quality=high, then:
 *   (await import('./tests/shots.js')).pose('downtown')
 */
export const SPOTS = {
  downtown: { x: -73, z: 32, yaw: 0, pitch: 0.16 },
  dock: { x: -184, z: -33.5, yaw: 1.25, pitch: 0.08 },
  boardwalk: { x: -262, z: -40, yaw: 0.75, pitch: 0.05 },
  wasteland: { x: 396, z: -120, yaw: 0.9, pitch: 0.02 },
};

export function pose(name, game = window.openWorld) {
  const spot = SPOTS[name];
  game.world.preload(spot.x, spot.z);
  game.player.teleport(spot.x, 0.2, spot.z);
  game.input.clear();
  for (let i = 0; i < 20; i++) game.fixedStep(1 / 60);
  game.cameraRig.yaw = spot.yaw;
  game.cameraRig.pitch = spot.pitch;
  game.loop.paused = false; // steam, water and clouds only move while playing
  document.getElementById('overlay').hidden = true;
}

/** Look at a point from a fixed place. @param {number[]} from @param {number[]} at */
export function lookFrom(from, at, game = window.openWorld) {
  game.cameraRig.update = () => {
    game.camera.position.set(...from);
    game.camera.lookAt(...at);
    game.camera.updateMatrixWorld();
    game.cameraRig.hidesPlayer = false;
  };
}

/** Hold the camera in front of the player's face, or further back for the whole figure. */
export function closeUp(distance = 1.5, height = 0.62, angle = 0.45, game = window.openWorld) {
  const yaw = game.player.state.yaw + angle;
  game.cameraRig.update = () => {
    const p = game.player.transform.render.position;
    game.camera.position.set(p.x - Math.sin(yaw) * distance, p.y + height, p.z - Math.cos(yaw) * distance);
    game.camera.lookAt(p.x, p.y + height - 0.04, p.z);
    game.camera.updateMatrixWorld();
    game.cameraRig.hidesPlayer = false;
  };
}

/**
 * A strip of animation frames, side on, for checking poses by eye.
 * @param {(frame: number) => object} state what `character.update` receives
 */
export function filmStrip(state, frames = 8, step = 0.07, game = window.openWorld) {
  const { character, transform } = game.player;
  const feet = transform.render.position.clone();
  feet.y -= 0.9;
  const size = [190, 330];
  const strip = document.createElement('canvas');
  strip.width = size[0] * frames;
  strip.height = size[1];
  const g = strip.getContext('2d');
  game.loop.paused = true;
  const { camera, renderer, scene } = game;
  for (let i = 0; i < 60; i++) character.update(1 / 60, state(0), 0);
  for (let i = 0; i < frames; i++) {
    character.update(step, state(i), 0);
    character.root.visible = true;
    character.root.position.copy(feet);
    character.root.rotation.set(0, 0, 0);
    camera.position.set(feet.x + 3.4, feet.y + 1.05, feet.z - 1.2);
    camera.lookAt(feet.x, feet.y + 0.95, feet.z);
    camera.updateMatrixWorld();
    scene.updateMatrixWorld();
    renderer.render(scene, camera);
    const { width, height } = renderer.domElement;
    const w = (height * size[0]) / size[1];
    g.drawImage(renderer.domElement, (width - w) / 2, 0, w, height, i * size[0], 0, ...size);
  }
  strip.style.cssText = 'position:fixed;left:0;top:0;z-index:99';
  document.body.append(strip);
  return strip;
}
