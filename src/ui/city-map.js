import { MAP } from '../config.js';
import { LOCATION_TYPES, streetName } from '../names.js';
import { pointAlong } from '../roads/polyline.js';
import { drawDot, drawPlayer, iconOf, MAP_COLORS, paintCity, strokeRoute } from './map-art.js';
import { headingOf, raceProgress } from './minimap.js';

const ICON = 24;
const FONT = '"Barlow", "Segoe UI", system-ui, sans-serif';
const CLICK_SLACK = 5; // pixels of movement that still count as a click

/** Full-screen map: drag to pan, wheel to zoom, click for a waypoint. Drawn only when it changes. */
export function createCityMap(ctx, city) {
  const root = document.getElementById('map');
  const canvas = document.getElementById('map-view');
  const legend = document.getElementById('map-legend');
  const g = canvas.getContext('2d');
  const view = { x: 0, z: 0, zoom: 1 };
  const pointer = { down: false, x: 0, y: 0, moved: 0 };
  let width = 0;
  let height = 0;
  const { network } = ctx.plan;

  for (const type of new Set(ctx.locations.map((l) => l.type))) {
    const item = document.createElement('li');
    const icon = document.createElement('canvas');
    icon.width = icon.height = 40;
    icon.getContext('2d').drawImage(iconOf(type, 20), 0, 0);
    item.append(icon, LOCATION_TYPES[type]);
    legend.append(item);
  }

  const screenX = (x) => width / 2 + (x - view.x) * view.zoom;
  const screenY = (z) => height / 2 + (z - view.z) * view.zoom;
  const worldX = (px) => view.x + (px - width / 2) / view.zoom;
  const worldZ = (py) => view.z + (py - height / 2) / view.zoom;

  const clampView = () => {
    view.zoom = Math.min(MAP.maxZoom, Math.max(MAP.minZoom, view.zoom));
    view.x = Math.min(MAP.extent, Math.max(-MAP.extent, view.x));
    view.z = Math.min(MAP.extent, Math.max(-MAP.extent, view.z));
  };

  /** Labels that would cover an earlier one are left out; zooming in brings them back. */
  const taken = [];
  const claim = (x0, y0, x1, y1) => {
    if (taken.some((r) => x0 < r[2] && x1 > r[0] && y0 < r[3] && y1 > r[1])) return false;
    taken.push([x0, y0, x1, y1]);
    return true;
  };
  const text = (label, x, y) => {
    g.strokeText(label, x, y);
    g.fillText(label, x, y);
  };

  const drawStreetNames = () => {
    g.font = `600 13px ${FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#f0eee6';
    g.strokeStyle = 'rgba(24, 27, 30, 0.85)';
    g.lineWidth = 3;
    for (const segment of network.segments) {
      const middle = pointAlong(segment, segment.length / 2, 0, spot);
      const x = screenX(middle.x);
      const y = screenY(middle.z);
      if (x < -60 || y < -60 || x > width + 60 || y > height + 60) continue;
      const label = streetName(network.roads[segment.roadId]);
      const half = g.measureText(label).width / 2 + 8;
      const length = (segment.length * view.zoom) / 2;
      if (half > length + 6) continue;
      let turn = Math.atan2(middle.dirZ, middle.dirX);
      if (turn > Math.PI / 2 - 0.2) turn -= Math.PI; // read left to right, or upwards
      else if (turn < -Math.PI / 2 - 0.2) turn += Math.PI;
      // Spread repeats of one name out along its street.
      const gap = 150;
      const others = lastLabel.get(segment.roadId) ?? [];
      if (others.some((p) => Math.hypot(p.x - x, p.y - y) < half * 2 + gap)) continue;
      const hx = Math.abs(Math.cos(turn)) * half + Math.abs(Math.sin(turn)) * 9;
      const hy = Math.abs(Math.sin(turn)) * half + Math.abs(Math.cos(turn)) * 9;
      if (!claim(x - hx, y - hy, x + hx, y + hy)) continue;
      lastLabel.set(segment.roadId, [...others, { x, y }]);
      g.save();
      g.translate(x, y);
      g.rotate(turn);
      text(label, 0, 0);
      g.restore();
    }
  };
  const lastLabel = new Map();
  const spot = {};

  const draw = () => {
    if (root.hidden) return;
    const { navigation, race, player, focus, entities, locations } = ctx;
    const ratio = Math.min(2, window.devicePixelRatio);
    width = root.clientWidth;
    height = root.clientHeight;
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.fillStyle = '#23292c';
    g.fillRect(0, 0, width, height);
    g.save();
    g.translate(width / 2, height / 2);
    g.scale(view.zoom, view.zoom);
    g.translate(-view.x, -view.z);
    paintCity(g, city);
    if (race.active) strokeRoute(g, race.course.points, raceProgress(race), MAP_COLORS.race, view.zoom);
    if (navigation.waypoint) strokeRoute(g, navigation.route, navigation.progress, MAP_COLORS.route, view.zoom, 5);
    g.restore();

    taken.length = 0;
    lastLabel.clear();
    for (const l of locations) {
      const x = screenX(l.x);
      const y = screenY(l.z);
      g.drawImage(iconOf(l.type, ICON), x - ICON / 2, y - ICON / 2, ICON, ICON);
      claim(x - ICON / 2, y - ICON / 2, x + ICON / 2, y + ICON / 2);
    }
    g.font = `600 14px ${FONT}`;
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    g.fillStyle = '#fff';
    g.strokeStyle = 'rgba(16, 18, 20, 0.9)';
    g.lineWidth = 4;
    for (const l of locations) {
      const w = g.measureText(l.name).width + 6;
      const y = screenY(l.z);
      const right = screenX(l.x) + ICON / 2 + 4;
      const left = screenX(l.x) - ICON / 2 - 4 - w;
      if (claim(right, y - 9, right + w, y + 9)) text(l.name, right, y);
      else if (claim(left, y - 9, left + w, y + 9)) text(l.name, left, y);
    }
    drawStreetNames();

    if (race.active) {
      race.course.checkpoints.forEach((c, i) => {
        if (i >= race.index) drawDot(g, screenX(c.x), screenY(c.z), MAP_COLORS.race, i === race.index ? 9 : 4);
      });
    }
    if (navigation.waypoint) drawDot(g, screenX(navigation.waypoint.x), screenY(navigation.waypoint.z), MAP_COLORS.route, 8);
    const { x, z } = focus.position;
    drawPlayer(g, screenX(x), screenY(z), -headingOf(ctx, entities, player.state.vehicleId), 12);
  };

  /** Keeps the point under the cursor where it is. */
  const zoomAt = (px, py, factor) => {
    const [x, z] = [worldX(px), worldZ(py)];
    view.zoom *= factor;
    clampView();
    view.x = x - (px - width / 2) / view.zoom;
    view.z = z - (py - height / 2) / view.zoom;
    clampView();
    draw();
  };
  const fingers = new Map(); // on a touch screen, two of them zoom
  const spread = () => {
    const [a, b] = fingers.values();
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  const follow = (event) => fingers.set(event.pointerId, { x: event.offsetX, y: event.offsetY });
  canvas.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    follow(event);
    Object.assign(pointer, { down: true, x: event.offsetX, y: event.offsetY, moved: fingers.size > 1 ? CLICK_SLACK + 1 : 0 }); // two fingers set no waypoint
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', (event) => {
    if (!pointer.down) return;
    if (fingers.size > 1) {
      const [a, b] = fingers.values();
      const before = spread();
      follow(event);
      zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, before > 0 ? spread() / before : 1);
      pointer.x = event.offsetX;
      pointer.y = event.offsetY;
      return;
    }
    const dx = event.offsetX - pointer.x;
    const dy = event.offsetY - pointer.y;
    pointer.moved += Math.abs(dx) + Math.abs(dy);
    if (pointer.moved <= CLICK_SLACK) return;
    pointer.x = event.offsetX;
    pointer.y = event.offsetY;
    view.x -= dx / view.zoom;
    view.z -= dy / view.zoom;
    clampView();
    draw();
  });
  const lift = (event) => {
    fingers.delete(event.pointerId);
    for (const { x, y } of fingers.values()) Object.assign(pointer, { x, y }); // the one that stays goes on moving the map
    return fingers.size === 0;
  };
  canvas.addEventListener('pointercancel', (event) => {
    if (lift(event)) pointer.down = false;
  });
  canvas.addEventListener('pointerup', (event) => {
    if (!lift(event) || !pointer.down) return;
    pointer.down = false;
    if (pointer.moved > CLICK_SLACK) return;
    const { navigation } = ctx;
    const { waypoint } = navigation;
    const [px, py] = [event.offsetX, event.offsetY];
    // Clicking the marker removes it; clicking an icon goes to exactly that place.
    if (waypoint && Math.hypot(screenX(waypoint.x) - px, screenY(waypoint.z) - py) < 14) navigation.clear();
    else {
      const icon = ctx.locations.find((l) => Math.hypot(screenX(l.x) - px, screenY(l.z) - py) < ICON / 2);
      navigation.set(icon?.x ?? worldX(px), icon?.z ?? worldZ(py));
    }
    draw();
  });
  canvas.addEventListener('wheel', (event) => {
    event.preventDefault();
    zoomAt(event.offsetX, event.offsetY, Math.exp(-event.deltaY * 0.0014));
  }, { passive: false });
  document.getElementById('map-clear').addEventListener('click', () => {
    ctx.navigation.clear();
    draw();
  });
  document.getElementById('map-close').addEventListener('click', () => ctx.closeMap());
  window.addEventListener('resize', draw);

  return {
    view,
    get open() {
      return !root.hidden;
    },
    show() {
      root.hidden = false;
      view.x = ctx.focus.position.x;
      view.z = ctx.focus.position.z;
      view.zoom = 1.5;
      clampView();
      draw();
    },
    hide() {
      root.hidden = true;
      pointer.down = false;
    },
    draw,
  };
}
