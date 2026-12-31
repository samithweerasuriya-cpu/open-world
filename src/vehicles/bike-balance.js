import { FIXED_DT, GRAVITY } from '../config.js';

const spin = { x: 0, y: 0, z: 0 };
const limited = (v, most) => Math.max(-most, Math.min(most, v));

/**
 * Holds a motorbike: it leans into a bend as far as its speed and the bend ask, stands up again by itself, and lifts its front wheel at full
 * throttle while it is slow and goes straight. Every figure is in `lean` of handling.js. A parked one leans on its stand, and one that was knocked over stays down.
 * @param {object} car from createCarBody @param {{ x: number, y: number, z: number, w: number }} q @param {number} speed m/s @param {{ throttle: number, steer: number } | null} controls
 */
export function balance(car, q, speed, controls, grounded) {
  const { rigid } = car;
  const L = car.lean;
  // Its own forward (-z), right (x) and how upright it is.
  const [fx, fy, fz] = [-2 * (q.x * q.z + q.w * q.y), -2 * (q.y * q.z - q.w * q.x), -(1 - 2 * (q.x * q.x + q.y * q.y))];
  const [rx, ry, rz] = [1 - 2 * (q.y * q.y + q.z * q.z), 2 * (q.x * q.y + q.w * q.z), 2 * (q.x * q.z - q.w * q.y)];
  const up = 1 - 2 * (q.x * q.x + q.z * q.z);
  const angle = Math.atan2(-ry, up); // to the right
  car.leaning = angle;
  if (!controls && (up < 0.6 || Math.abs(speed) > 2)) return; // knocked over, or on its way there
  const w = rigid.angvel(spin);

  // As far as the front wheel asks for, but hardly further than it really turns: on a wet road that is less.
  const asked = Math.atan((-Math.tan(car.steer) * speed * speed) / (L.base * GRAVITY));
  const turns = Math.abs(Math.atan((w.y * speed) / GRAVITY)) + L.ahead;
  let wish = controls ? limited(asked, Math.min(L.most, turns)) : -L.stand;
  if (controls && Math.abs(speed) < 1.5 && grounded) wish = 0;
  const roll = w.x * fx + w.y * fy + w.z * fz;
  const more = limited(limited((wish - angle) * L.answer, L.fastest) - roll, (controls ? L.strong : L.weak) * FIXED_DT);
  w.x += fx * more;
  w.y += fy * more;
  w.z += fz * more;

  const { throttle = 0, steer = 0 } = controls ?? {};
  const slow = Math.max(0, Math.min(1, (L.wheelie.to - speed) / (L.wheelie.to - L.wheelie.from)));
  const wished = throttle > 0.95 && speed > 1 && grounded ? slow * Math.max(0, 1 - Math.abs(steer) * 2.5) : 0;
  car.wheelie += limited(wished - car.wheelie, FIXED_DT / L.wheelie.seconds);
  if (car.wheelie > 0.01) {
    const nose = w.x * rx + w.y * ry + w.z * rz;
    const lift = limited((car.wheelie * L.wheelie.angle - Math.asin(limited(fy, 1))) * 6 - nose, L.wheelie.strong * FIXED_DT);
    w.x += rx * lift;
    w.y += ry * lift;
    w.z += rz * lift;
  }
  rigid.setAngvel(w, Boolean(controls));
}
