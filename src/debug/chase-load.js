/** For the benchmark, `&chase=1`: the police are after the player at the highest level all the time, and never catch them. */
export function createChaseLoad(ctx) {
  const { police, vehicles, entities } = ctx;
  let due = 0;
  return {
    fixedUpdate(dt) {
      due -= dt;
      if (due > 0 || vehicles.drivenId === null) return;
      due = 0.5;
      const { x, z } = ctx.focus.position;
      const { type, slot } = entities.get(vehicles.drivenId, 'vehicle');
      do police.hear({ crime: 'police', x, z, car: { id: vehicles.drivenId, type, color: slot.color.getHex() } }, true);
      while (police.level < 5);
    },
  };
}
