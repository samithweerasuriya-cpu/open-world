/** Where the markers of a map are drawn, so that none lies on top of another. The places themselves stay where they are. */
const ROUNDS = 24;

/**
 * Pushes markers apart until they are `gap` metres from each other, each at most one and a half times that from its place.
 * It works on the map and not on the screen, so nothing jumps while the map turns.
 * @returns {{ at: (places: { x: number, z: number }[], gap: number) => { x: number, z: number }[] }} `at` keeps its last answer
 */
export function createMarkerSpread() {
  let of = null;
  let count = 0;
  let last = 0;
  let shown = [];
  let sum = 0;
  return {
    at(places, gap) {
      let now = 0; // the motorboat is where it was left
      for (let i = 0; i < places.length; i++) now += places[i].x + places[i].z * 1.7;
      if (now === sum && places === of && places.length === count && Math.abs(gap - last) < last * 0.02) return shown;
      [of, count, last, sum] = [places, places.length, gap, now];
      shown = spreadMarkers(places, gap);
      return shown;
    },
  };
}

export function spreadMarkers(places, gap) {
  const shown = places.map(({ x, z }) => ({ x, z }));
  for (let round = 0; round < ROUNDS; round++) {
    let moved = false;
    for (let i = 0; i < shown.length; i++) {
      for (let k = i + 1; k < shown.length; k++) {
        const [a, b] = [shown[i], shown[k]];
        let [dx, dz] = [b.x - a.x, b.z - a.z];
        let far = Math.hypot(dx, dz);
        if (far >= gap * 0.999) continue;
        if (far < gap * 0.01) {
          // In the same spot: any direction will do, but always the same one.
          [dx, dz, far] = [Math.cos(k), Math.sin(k), 1];
          a.x -= dx * gap * 0.01;
        }
        const push = (gap - Math.min(far, gap * 0.99)) / 2 / far;
        a.x -= dx * push;
        a.z -= dz * push;
        b.x += dx * push;
        b.z += dz * push;
        moved = true;
      }
    }
    for (let i = 0; i < shown.length; i++) {
      const [dx, dz] = [shown[i].x - places[i].x, shown[i].z - places[i].z];
      const far = Math.hypot(dx, dz);
      if (far <= gap * 1.5) continue;
      shown[i].x = places[i].x + (dx / far) * gap * 1.5;
      shown[i].z = places[i].z + (dz / far) * gap * 1.5;
    }
    if (!moved) break;
  }
  return shown;
}
