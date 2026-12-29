import { HYDRANT } from '../config.js';

/** Water from hydrants that were knocked off, for a while. The newest few; an older one is shut. */
export function createWaterJets(ctx) {
  const jets = Array.from({ length: HYDRANT.most }, () => ({ x: 0, y: 0, z: 0, left: 0 }));
  let due = 0;
  const { particles } = ctx.world;
  const spread = () => (Math.random() - 0.5) * 2;
  const stops = [ctx.events.on('prop_hit', ({ type, position }) => {
    if (type !== 'hydrant') return;
    // Something else may hit the same hydrant again while it rolls away.
    if (jets.some((jet) => jet.left > 0 && Math.hypot(jet.x - position.x, jet.z - position.z) < 1)) return;
    const jet = jets.reduce((a, b) => (b.left < a.left ? b : a));
    Object.assign(jet, position, { left: HYDRANT.seconds });
  }), ctx.events.on('props_restored', ({ hydrants }) => {
    for (const jet of jets) if (hydrants.some((h) => Math.hypot(jet.x - h.x, jet.z - h.z) < 1)) jet.left = 0;
  })];
  let hiss = 0;
  return {
    jets,
    fixedUpdate(dt) {
      due += dt;
      hiss -= dt;
      const now = due >= HYDRANT.every;
      if (now) due = 0;
      for (const jet of jets) {
        if (jet.left <= 0) continue;
        jet.left -= dt;
        const { position } = ctx.camera;
        const far = Math.hypot(jet.x - position.x, jet.z - position.z);
        if (!now || far > HYDRANT.seen) continue;
        const strong = Math.min(1, jet.left / HYDRANT.fades);
        particles.emit('water', jet.x + spread() * 0.05, jet.y + 0.15, jet.z + spread() * 0.05,
          spread() * 0.9, HYDRANT.up * (0.45 + 0.55 * strong) * (0.85 + 0.25 * Math.random()), spread() * 0.9, 1, 1, jet.y);
        if (Math.random() < 0.4) particles.emit('spray', jet.x + spread() * 1.1, jet.y + 0.1, jet.z + spread() * 1.1, spread(), 0.5, spread(), 0.6 * strong, 0.8, jet.y);
        if (hiss <= 0 && far < 40) {
          hiss = HYDRANT.hiss;
          ctx.audio?.play('steam', 1, jet);
        }
      }
    },
    dispose: () => stops.forEach((stop) => stop()),
  };
}
