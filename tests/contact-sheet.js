/**
 * Several camera angles in one picture, for checking models by eye. Open ./?debug=1, then:
 *   (await import('./tests/contact-sheet.js')).cars()
 */
export function sheet(shots, { columns = 3, width = 500, height = 330, game = window.openWorld } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = width * columns;
  canvas.height = height * Math.ceil(shots.length / columns);
  const g = canvas.getContext('2d');
  const { camera, renderer, scene } = game;
  game.loop.paused = true;
  shots.forEach(({ from, at, before }, i) => {
    camera.position.set(...from);
    camera.lookAt(...at);
    camera.updateMatrixWorld();
    before?.();
    game.vehicles.visuals.flush(camera);
    renderer.render(scene, camera);
    const source = renderer.domElement;
    const w = Math.min(source.width, (source.height * width) / height);
    g.drawImage(source, (source.width - w) / 2, 0, w, source.height, (i % columns) * width, Math.floor(i / columns) * height, width, height);
  });
  canvas.style.cssText = 'position:fixed;left:0;top:0;z-index:99;max-width:100vw;max-height:100vh';
  document.getElementById('sheet')?.remove();
  canvas.id = 'sheet';
  document.body.append(canvas);
}

/** The three starter cars from behind, above and the front quarter. */
export function cars(game = window.openWorld) {
  const ids = [...game.entities.all('vehicle').keys()].slice(0, 3);
  const views = [[0, 1.5, 4.6], [0.8, 4.2, 3.2], [-2.6, 1.3, -3.8]];
  sheet(views.flatMap((v) => ids.map((id) => {
    const { x, y, z } = game.entities.get(id, 'transform').current.position;
    return { from: [x + v[0], y + v[1], z + v[2]], at: [x, y + 0.25, z] };
  })), { game });
}

/** Stand or park just past a pole so that it lies between the camera and the player. */
export function behindPole(type = 'signal', inCar = false, game = window.openWorld) {
  const near = game.player.transform.current.position;
  let best = null;
  for (const chunk of game.plan.chunks.values()) {
    for (const p of chunk.props) {
      const d = Math.hypot(p.x - near.x, p.z - near.z);
      if (p.type === type && (!best || d < best.d)) best = { ...p, d };
    }
  }
  game.world.preload(best.x, best.z);
  game.loop.paused = false;
  document.getElementById('overlay').hidden = true;
  if (inCar) {
    const id = [...game.entities.all('vehicle').keys()][1];
    if (game.player.state.vehicleId === null) game.player.enterCar(id);
    game.vehicles.placeCar(id, best.x, 1, best.z - 4, 0);
  } else game.player.teleport(best.x - 0.3, 0.2, best.z - 2);
  game.cameraRig.yaw = 0;
  game.cameraRig.pitch = -0.1;
  return best;
}
