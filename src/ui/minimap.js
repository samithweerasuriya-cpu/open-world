import { MAP } from '../config.js';
import { damp } from '../core/transform.js';
import { drawDot, drawPlayer, iconOf, MAP_COLORS, paintCity, strokeRoute } from './map-art.js';

const ICON = 18;

/** Round map in the corner, turned so that ahead is up. The city itself is never redrawn. */
export function createMinimap(ctx, city) {
  const canvas = document.getElementById('minimap');
  const g = canvas.getContext('2d');
  const size = canvas.clientWidth || 208;
  const ratio = Math.min(2, window.devicePixelRatio);
  canvas.width = canvas.height = size * ratio;
  const half = size / 2;
  const rim = half - 11;
  let scale = MAP.footScale;
  const spot = { x: 0, y: 0, pinned: false };

  /** Map metres to minimap pixels; far places are pinned to the rim when asked. */
  const place = (at, centre, yaw, pin) => {
    const dx = (at.x - centre.x) * scale;
    const dz = (at.z - centre.z) * scale;
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    let x = dx * cos - dz * sin;
    let y = dx * sin + dz * cos;
    const distance = Math.hypot(x, y);
    spot.pinned = distance > rim;
    if (spot.pinned) {
      if (!pin) return false;
      x *= rim / distance;
      y *= rim / distance;
    }
    spot.x = half + x;
    spot.y = half + y;
    return true;
  };

  return {
    update(dt) {
      const { player, focus, cameraRig, navigation, race, entities, locations } = ctx;
      const { vehicleId } = player.state;
      const centre = focus.renderPosition;
      const { yaw } = cameraRig;
      scale += ((vehicleId === null ? MAP.footScale : MAP.carScale) - scale) * damp(3, dt);

      g.setTransform(ratio, 0, 0, ratio, 0, 0);
      g.save();
      g.beginPath();
      g.arc(half, half, half - 2, 0, Math.PI * 2);
      g.clip();
      g.fillStyle = MAP_COLORS.sea;
      g.fillRect(0, 0, size, size);
      g.translate(half, half);
      g.rotate(yaw);
      g.scale(scale, scale);
      g.translate(-centre.x, -centre.z);
      paintCity(g, city);
      if (race.active) strokeRoute(g, race.course.points, raceProgress(race), MAP_COLORS.race, scale, 3);
      if (navigation.waypoint) strokeRoute(g, navigation.route, navigation.progress, MAP_COLORS.route, scale, 3.5);
      g.restore();

      for (const location of locations) {
        const isRace = location.type === 'race';
        if ((isRace && race.active) || !place(location, centre, yaw, isRace)) continue;
        g.globalAlpha = spot.pinned ? 0.85 : 1;
        g.drawImage(iconOf(location.type, ICON), spot.x - ICON / 2, spot.y - ICON / 2, ICON, ICON);
        g.globalAlpha = 1;
      }
      if (navigation.waypoint && place(navigation.waypoint, centre, yaw, true)) drawDot(g, spot.x, spot.y, MAP_COLORS.route);
      const drop = ctx.runs.target;
      if (drop && place(drop, centre, yaw, true)) drawDot(g, spot.x, spot.y, MAP_COLORS.race, 7);
      if (race.target && place(race.target, centre, yaw, true)) drawDot(g, spot.x, spot.y, MAP_COLORS.race, 7);

      drawPlayer(g, half, half, yaw - headingOf(ctx, entities, vehicleId), 8);
      g.beginPath();
      g.arc(half, half, half - 2, 0, Math.PI * 2);
      g.lineWidth = 3;
      g.strokeStyle = 'rgba(20, 23, 26, 0.9)';
      g.stroke();
    },
  };
}

/** Yaw of the player or their car. */
export function headingOf(ctx, entities, vehicleId) {
  if (vehicleId === null) return ctx.player.state.yaw;
  const { x, y, z, w } = entities.get(vehicleId, 'transform').render.rotation;
  return Math.atan2(2 * (x * z + w * y), 1 - 2 * (x * x + y * y));
}

/** The race line is drawn from the last checkpoint passed. */
export function raceProgress({ course, index }) {
  passed.index = index ? course.checkpoints[index - 1].at : 0;
  passed.x = course.points[passed.index].x;
  passed.z = course.points[passed.index].z;
  return passed;
}
const passed = { index: 0, x: 0, z: 0 };
