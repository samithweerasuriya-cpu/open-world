import { MAP } from '../config.js';
import { damp } from '../core/transform.js';
import { drawDot, drawPlayer, drawSearch, iconOf, MAP_COLORS, paintCity, strokeRoute } from './map-art.js';
import { createMarkerSpread } from './map-markers.js';

const ICON = 18;

/** Round map in the corner, turned so that ahead is up. The city itself is never redrawn. */
export function createMinimap(ctx, city) {
  const canvas = document.getElementById('minimap');
  const g = canvas.getContext('2d');
  let [size, half, rim, ratio] = [0, 0, 0, 1];
  const measure = () => {
    const now = canvas.clientWidth || 208; // smaller in a small window, see styles.css
    ratio = Math.min(2, window.devicePixelRatio);
    if (now === size && canvas.width === Math.round(size * ratio)) return;
    [size, half, rim] = [now, now / 2, now / 2 - 11];
    canvas.width = canvas.height = Math.round(size * ratio);
  };
  measure();
  window.addEventListener('resize', measure);
  let scale = MAP.footScale;
  const spot = { x: 0, y: 0, pinned: false };
  const markers = createMarkerSpread();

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
      const { area } = ctx.police;
      if (area) {
        const [dx, dz] = [(area.x - centre.x) * scale, (area.z - centre.z) * scale];
        g.save();
        g.beginPath();
        g.arc(half, half, half - 2, 0, Math.PI * 2);
        g.clip();
        drawSearch(g, half + dx * Math.cos(yaw) - dz * Math.sin(yaw), half + dx * Math.sin(yaw) + dz * Math.cos(yaw), area.r * scale);
        g.restore();
      }

      const shown = markers.at(locations, ICON / (vehicleId === null ? MAP.footScale : MAP.carScale));
      for (let i = 0; i < locations.length; i++) {
        const location = locations[i];
        const isRace = location.type === 'race';
        if ((isRace && race.active) || !place(shown[i], centre, yaw, isRace)) continue;
        g.globalAlpha = spot.pinned ? 0.85 : 1;
        g.drawImage(iconOf(location.type, ICON), spot.x - ICON / 2, spot.y - ICON / 2, ICON, ICON);
        g.globalAlpha = 1;
      }
      if (navigation.waypoint && place(navigation.waypoint, centre, yaw, true)) drawDot(g, spot.x, spot.y, MAP_COLORS.route);
      const drop = ctx.runs.target;
      if (drop && place(drop, centre, yaw, true)) drawDot(g, spot.x, spot.y, MAP_COLORS.race, 7);
      for (const own of ctx.owned.places) if (place(own, centre, yaw, true)) g.drawImage(iconOf('ownCar', ICON), spot.x - ICON / 2, spot.y - ICON / 2, ICON, ICON);
      const car = ctx.leftCar.position;
      if (car && place(car, centre, yaw, true)) g.drawImage(iconOf('ownCar', ICON + 4), spot.x - ICON / 2 - 2, spot.y - ICON / 2 - 2, ICON + 4, ICON + 4);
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
