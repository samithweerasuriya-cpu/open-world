import * as THREE from 'three';

const MOST = 24;
const FAR = 90;

/** ?debug=1 and F4: over every car nearby, and later every person, what they are doing and why. */
export function createCrowdView(ctx) {
  const box = document.createElement('div');
  box.id = 'crowd-view';
  box.hidden = true;
  box.style.cssText = 'position:fixed;inset:0;pointer-events:none;overflow:hidden;z-index:5;font:11px/1.25 monospace;color:#fff';
  const labels = Array.from({ length: MOST }, () => {
    const label = document.createElement('div');
    label.style.cssText = 'position:absolute;left:0;top:0;padding:2px 4px;background:rgba(0,0,0,.6);white-space:pre';
    box.append(label);
    return label;
  });
  document.body.append(box);
  const at = new THREE.Vector3();
  const near = [];
  const textOf = (car) => {
    const where = car.goal ? 'parks' : `${car.route.length} streets to go`;
    const doing = car.state !== 'drive' ? car.state : car.reverse > 0 ? 'backs up' : Math.abs(car.v) < 0.3 ? 'stands' : 'drives';
    const why = car.why || (car.gap < 25 ? `behind ${car.blocker?.id ?? '?'} at ${car.gap.toFixed(0)} m` : 'free');
    return `${car.id} ${car.kind} ${(car.v * 3.6).toFixed(0)}/${(car.limit * 3.6).toFixed(0)} km/h${car.body ? '' : ' (far)'}\n${doing}: ${why}\n${where}${car.stuck > 1 ? `, stuck ${car.stuck.toFixed(0)} s` : ''}`;
  };
  return {
    toggle() {
      box.hidden = !box.hidden;
    },
    update() {
      if (box.hidden) return;
      near.length = 0;
      const { camera } = ctx;
      for (const car of ctx.traffic.active) near.push({ p: car.transform.render.position, up: 1.9, text: () => textOf(car) });
      for (const person of ctx.walkers?.active ?? []) near.push({ p: person.position, up: 2.1, text: () => person.describe() });
      near.sort((a, b) => a.p.distanceToSquared(camera.position) - b.p.distanceToSquared(camera.position));
      labels.forEach((label, i) => {
        const item = near[i];
        label.hidden = true;
        if (!item || item.p.distanceTo(camera.position) > FAR) return;
        at.copy(item.p);
        at.y += item.up;
        at.project(camera);
        if (at.z > 1 || Math.abs(at.x) > 1.1 || Math.abs(at.y) > 1.1) return;
        label.hidden = false;
        label.textContent = item.text();
        label.style.transform = `translate(${((at.x + 1) / 2) * window.innerWidth}px, ${((1 - at.y) / 2) * window.innerHeight}px) translate(-50%, -100%)`;
      });
    },
  };
}
