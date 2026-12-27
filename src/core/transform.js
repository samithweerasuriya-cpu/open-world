import { Quaternion, Vector3 } from 'three';

/**
 * Position and rotation at the last two physics steps, plus the interpolated pose that
 * everything on screen uses.
 */
export function createTransform() {
  return {
    previous: { position: new Vector3(), rotation: new Quaternion() },
    current: { position: new Vector3(), rotation: new Quaternion() },
    render: { position: new Vector3(), rotation: new Quaternion() },
  };
}

/** Call before each physics step. */
export function shiftTransform(t) {
  t.previous.position.copy(t.current.position);
  t.previous.rotation.copy(t.current.rotation);
}

/** Move without a visible sweep between the old and new pose. */
export function snapTransform(t) {
  shiftTransform(t);
  t.render.position.copy(t.current.position);
  t.render.rotation.copy(t.current.rotation);
}

export function interpolateTransform(t, alpha) {
  t.render.position.lerpVectors(t.previous.position, t.current.position, alpha);
  t.render.rotation.slerpQuaternions(t.previous.rotation, t.current.rotation, alpha);
}

/** Yaw that points -z along (dx, dz). */
export const yawOf = (dx, dz) => Math.atan2(-dx, -dz);

/** Frame-rate independent smoothing factor. */
export const damp = (rate, dt) => 1 - Math.exp(-rate * dt);
