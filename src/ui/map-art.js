import { MAP } from '../config.js';
import { ISLAND, ISLAND_YARDS } from '../world/island.js';
import { cornersOf } from '../world/footprint.js';

/** Colours shared by the minimap, the city map and its legend. */
export const MAP_COLORS = {
  sea: '#2f4049', land: '#4c4b42', sand: '#6d6656', road: '#a9a89f', block: '#5f615d', park: '#52603f',
  building: '#77776f', deck: '#7d7364', works: '#6a675e', route: '#6fb4ea', race: '#f0b04a', police: '90, 190, 235', player: '#ffffff',
};

const shapeOf = (g, points) => {
  g.beginPath();
  for (const p of points) g.lineTo(p.x, p.z);
  g.fill();
};
const rectOf = (g, r) => g.fillRect(r.x0, r.z0, r.x1 - r.x0, r.z1 - r.z0);

/**
 * The whole city, drawn once from the plan. North is up; the canvas centre is the map centre.
 * @returns {HTMLCanvasElement}
 */
export function drawCity(plan) {
  const { cityRect, outerRects, blocks } = plan.network;
  const canvas = document.createElement('canvas');
  canvas.width = (MAP.east - MAP.west) * MAP.pixelsPerMetre;
  canvas.height = MAP.extent * 2 * MAP.pixelsPerMetre;
  const g = canvas.getContext('2d');
  g.scale(MAP.pixelsPerMetre, MAP.pixelsPerMetre);
  g.translate(-MAP.west, MAP.extent);
  const fill = (color, x0, z0, x1, z1) => {
    g.fillStyle = color;
    rectOf(g, { x0, z0, x1, z1 });
  };
  const E = MAP.extent;
  const shore = cityRect.x0 - 14;
  fill(MAP_COLORS.sea, MAP.west, -E, MAP.east, E);
  fill(MAP_COLORS.sand, shore - 26, -E, shore + 20, E);
  fill(MAP_COLORS.land, shore, -E, MAP.east, E);
  if (plan.region) {
    g.fillStyle = MAP_COLORS.park;
    g.fillRect(420, -1000, 1080, 2000);
    for (const m of plan.region.markings) if (m.sx > 5 && m.sz > 5) {
      g.fillStyle = '#' + m.hex.toString(16).padStart(6, '0');
      g.fillRect(m.x - m.sx / 2, m.z - m.sz / 2, m.sx, m.sz);
    }
    g.fillStyle = MAP_COLORS.sea;
    g.beginPath();
    g.ellipse(980, 385, 151, 123, 0, 0, 2 * Math.PI);
    g.fill();
    g.fillStyle = MAP_COLORS.deck;
    g.fillRect(978, 479, 4, 37);
  }
  if (plan.island) {
    for (const [color, inset] of [[MAP_COLORS.sand, 2], [MAP_COLORS.land, 16]]) {
      g.fillStyle = color;
      g.beginPath();
      g.roundRect?.(ISLAND.x - ISLAND.halfX + inset, ISLAND.z - ISLAND.halfZ + inset, 2 * (ISLAND.halfX - inset), 2 * (ISLAND.halfZ - inset), ISLAND.round - inset);
      g.fill();
    }
    g.fillStyle = MAP_COLORS.block;
    for (const [x, z, hx, hz] of ISLAND_YARDS) g.fillRect(x - hx, z - hz, hx * 2, hz * 2);
  }
  g.fillStyle = MAP_COLORS.road;
  for (const r of [cityRect, ...outerRects, ...(plan.network.bridges ?? [])]) rectOf(g, r);
  for (const piece of plan.network.curves ?? []) shapeOf(g, piece.points);
  for (const b of blocks) {
    g.fillStyle = b.kind === 'verge' ? MAP_COLORS.land : MAP_COLORS.block;
    shapeOf(g, b.points);
    if (b.tarmac) {
      g.fillStyle = MAP_COLORS.road;
      shapeOf(g, b.tarmac.points);
    }
    if (!b.green || b.kind === 'verge') continue;
    g.fillStyle = MAP_COLORS.park;
    shapeOf(g, b.green.points);
  }
  g.fillStyle = MAP_COLORS.deck;
  for (const deck of plan.decks) rectOf(g, deck);
  for (const chunk of plan.chunks.values()) {
    g.fillStyle = MAP_COLORS.works;
    for (const s of chunk.structures) {
      if (!s.solid || s.hidden || s.road || (s.y < 6 && plan.terrain.road?.(s.x, s.z) != null) || Math.max(s.sx, s.sz) < 2) continue;
      if (s.shape === 'hexa') shapeOf(g, s.corners.slice(4).map(([x, , z]) => ({ x, z })));
      else if (s.shape === 'box') g.fillRect(s.x - s.sx / 2, s.z - s.sz / 2, s.sx, s.sz);
      else {
        g.beginPath();
        g.arc(s.x, s.z, s.sx, 0, Math.PI * 2);
        g.fill();
      }
    }
    g.fillStyle = MAP_COLORS.building;
    for (const b of chunk.buildings) shapeOf(g, cornersOf(b, b.tiers[0]));
  }
  return canvas;
}

/** Put the finished drawing into a context already scaled to metres. */
export const paintCity = (g, city) => g.drawImage(city, MAP.west, -MAP.extent, MAP.east - MAP.west, MAP.extent * 2);

// Icons: simple shapes on a 24 x 24 grid, white on a coloured disc.
const path = (g, ...points) => {
  g.beginPath();
  points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
};
const shape = (g, ...points) => {
  path(g, ...points);
  g.closePath();
  g.fill();
};
const line = (g, ...points) => {
  path(g, ...points);
  g.stroke();
};
const ring = (g, x, y, r, from = 0, to = Math.PI * 2) => {
  g.beginPath();
  g.arc(x, y, r, from, to);
  g.stroke();
};

const ICONS = {
  boat: ['#35718c', (g) => {
    g.beginPath();
    g.moveTo(5, 13);
    g.lineTo(19, 13);
    g.lineTo(16, 17.5);
    g.lineTo(7.5, 17.5);
    g.closePath();
    g.fill();
    g.beginPath();
    g.moveTo(9, 12.5);
    g.lineTo(11, 8);
    g.lineTo(14, 12.5);
    g.stroke();
  }],
  diner: ['#a8503f', (g) => {
    line(g, [9, 6], [9, 18]);
    line(g, [7, 6], [7, 10], [11, 10], [11, 6]);
    line(g, [15, 18], [15, 6]);
    shape(g, [15, 6], [17.4, 8], [17.4, 12], [15, 13]);
  }],
  bar: ['#8a5a8c', (g) => {
    shape(g, [7, 9], [14, 9], [13.4, 18], [7.6, 18]);
    ring(g, 14.6, 13, 2.3, -1.4, 1.4);
    line(g, [7, 7.6], [14, 7.6]);
  }],
  pharmacy: ['#3f8a63', (g) => {
    g.fillRect(10, 6, 4, 12);
    g.fillRect(6, 10, 12, 4);
  }],
  garage: ['#a07a35', (g) => {
    line(g, [8, 17], [14, 10]);
    ring(g, 15.2, 8.6, 2.6, -0.2, 4.6);
  }],
  pawn: ['#7c6aa8', (g) => {
    shape(g, [12, 18], [6, 10.6], [8.6, 7], [15.4, 7], [18, 10.6]);
    g.strokeStyle = '#7c6aa8';
    g.lineWidth = 1;
    line(g, [6, 10.6], [18, 10.6]);
  }],
  grocery: ['#5f8a3f', (g) => {
    shape(g, [6, 11], [18, 11], [16.4, 18], [7.6, 18]);
    line(g, [8.6, 11], [10.6, 6.6]);
    line(g, [15.4, 11], [13.4, 6.6]);
  }],
  clothes: ['#4f7fa0', (g) => shape(g, [9, 6.4], [10.6, 8], [13.4, 8], [15, 6.4], [19, 9.4], [17, 12], [15.6, 11], [15.6, 18], [8.4, 18], [8.4, 11], [7, 12], [5, 9.4])],
  coffee: ['#8f6a4a', (g) => {
    shape(g, [6.6, 10], [14.6, 10], [13.4, 17], [7.8, 17]);
    ring(g, 15, 12.6, 2, -1.4, 1.6);
    line(g, [9, 8.2], [9.8, 6]);
    line(g, [12, 8.2], [12.8, 6]);
  }],
  docks: ['#3f6f8a', (g) => {
    ring(g, 12, 7.2, 1.6);
    line(g, [12, 8.8], [12, 18]);
    line(g, [9, 11], [15, 11]);
    ring(g, 12, 12.4, 5.6, 0.3, Math.PI - 0.3);
  }],
  boardwalk: ['#5c9196', (g) => {
    for (const y of [8, 12, 16]) {
      g.beginPath();
      g.moveTo(5.6, y);
      g.quadraticCurveTo(8.8, y - 3.4, 12, y);
      g.quadraticCurveTo(15.2, y + 3.4, 18.4, y);
      g.stroke();
    }
  }],
  factory: ['#75706a', (g) => shape(g, [5.6, 18], [5.6, 12], [9, 14], [9, 12], [12.4, 14], [12.4, 6], [15, 6], [15, 12], [18.4, 12], [18.4, 18])],
  tower: ['#4d6170', (g) => {
    g.fillRect(8, 9, 3.6, 9);
    g.fillRect(12.6, 6, 3.6, 12);
    line(g, [14.4, 6], [14.4, 3.8]);
  }],
  clock: ['#8a5a4c', (g) => {
    ring(g, 12, 12, 5.8, 0, Math.PI * 2);
    line(g, [12, 8.4], [12, 12], [14.6, 13.6]);
  }],
  park: ['#4a7a45', (g) => {
    shape(g, [12, 5], [17, 14], [7, 14]);
    g.fillRect(11, 14, 2, 4);
  }],
  square: ['#a8654a', (g) => {
    shape(g, [5.6, 10.6], [7.4, 6.6], [16.6, 6.6], [18.4, 10.6]);
    g.fillRect(7.2, 10.6, 1.4, 7);
    g.fillRect(15.4, 10.6, 1.4, 7);
    g.fillRect(7.2, 13.6, 9.6, 1.6);
  }],
  carPark: ['#4a6b96', (g) => {
    g.fillRect(8.6, 6, 2.4, 12);
    ring(g, 11.6, 9.4, 2.6, -Math.PI / 2, Math.PI / 2);
  }],
  delivery: ['#3f8a7a', (g) => {
    g.fillRect(6.6, 7.4, 10.8, 9.4);
    g.fillStyle = '#3f8a7a';
    g.fillRect(11.2, 7.4, 1.6, 4.6);
    g.fillRect(6.6, 11, 10.8, 0.9);
  }],
  smash: ['#a3483c', (g) => {
    shape(g, [12, 4.6], [13.7, 9.4], [18.8, 8.6], [15.2, 12.4], [18, 17], [13, 15.2], [11, 19.4], [10, 14.8], [5, 15.4], [8.8, 12], [6, 7.8], [10.6, 9.4]);
  }],
  drift: ['#7a5b8f', (g) => {
    for (const r of [5, 8.6]) ring(g, 7, 18, r + 2, -1.5, 0);
    shape(g, [13.4, 5], [18.6, 7.4], [16.4, 12.4], [11.2, 10]);
  }],
  tow: ['#9a6a2e', (g) => {
    line(g, [12, 5], [12, 10.4]);
    ring(g, 12, 14, 3.6, -1.57, 2.7);
  }],
  taxi: ['#b7962c', (g) => {
    ring(g, 12, 7.6, 2.4, 0, Math.PI * 2);
    shape(g, [7.4, 18], [8.4, 12.4], [15.6, 12.4], [16.6, 18]);
  }],
  trap: ['#4f7f8c', (g) => {
    ring(g, 12, 14, 6, Math.PI, Math.PI * 2);
    line(g, [12, 14], [15.4, 10.2]);
    line(g, [6, 17], [18, 17]);
  }],
  ownCar: ['#e8e4da', (g) => {
    g.fillStyle = g.strokeStyle = '#1b1f23';
    shape(g, [5, 14.8], [5, 12], [7.4, 11.4], [9.2, 8], [15, 8], [17, 11.4], [19, 12], [19, 14.8]);
    for (const x of [8.4, 15.6]) {
      g.beginPath();
      g.arc(x, 15.2, 1.9, 0, Math.PI * 2);
      g.fill();
    }
  }],
  race: ['#c08a2c', (g) => {
    line(g, [7.4, 18.4], [7.4, 5.6]);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) if ((i + j) % 2 === 0) g.fillRect(8 + i * 2.5, 6 + j * 2.5, 2.5, 2.5);
  }],
};

const cache = new Map();

/** @returns {HTMLCanvasElement} an icon drawn at twice its size, for sharp screens */
export function iconOf(type, size) {
  const key = `${type}:${size}`;
  if (cache.has(key)) return cache.get(key);
  const [color, draw] = ICONS[type] ?? ICONS[({ farm: 'park', mill: 'factory', fuel: 'carPark', lake: 'boardwalk', light: 'tower', cargo: 'tow' })[type]];
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size * 2;
  const g = canvas.getContext('2d');
  g.scale((size * 2) / 24, (size * 2) / 24);
  g.fillStyle = 'rgba(16, 18, 20, 0.85)';
  g.beginPath();
  g.arc(12, 12, 12, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = color;
  g.beginPath();
  g.arc(12, 12, 10.8, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = g.strokeStyle = '#fff';
  g.lineWidth = 1.7;
  g.lineCap = g.lineJoin = 'round';
  draw(g);
  cache.set(key, canvas);
  return canvas;
}

/** Player arrow, pointing up before `turn` is applied. */
export function drawPlayer(g, x, y, turn, size = 9) {
  g.save();
  g.translate(x, y);
  g.rotate(turn);
  g.beginPath();
  g.moveTo(0, -size);
  g.lineTo(size * 0.72, size * 0.8);
  g.lineTo(0, size * 0.4);
  g.lineTo(-size * 0.72, size * 0.8);
  g.closePath();
  g.fillStyle = MAP_COLORS.player;
  g.strokeStyle = '#14171a';
  g.lineWidth = 2;
  g.stroke();
  g.fill();
  g.restore();
}

/** Where the police look for the player. In pixels of the picture. */
export function drawSearch(g, x, y, radius) {
  g.beginPath();
  g.arc(x, y, radius, 0, Math.PI * 2);
  g.fillStyle = `rgba(${MAP_COLORS.police}, 0.2)`;
  g.strokeStyle = `rgba(${MAP_COLORS.police}, 0.9)`;
  g.lineWidth = 2;
  g.fill();
  g.stroke();
}

/** Round marker for a checkpoint or waypoint. */
export function drawDot(g, x, y, color, radius = 6) {
  g.beginPath();
  g.arc(x, y, radius, 0, Math.PI * 2);
  g.fillStyle = color;
  g.strokeStyle = '#14171a';
  g.lineWidth = 2;
  g.fill();
  g.stroke();
}

/**
 * Stroke the way ahead in map metres: from the player's place on a route to its end.
 * @param {number} scale pixels per metre, to keep the line one width on screen
 */
export function strokeRoute(g, points, progress, color, scale, width = 4) {
  if (points.length < 2) return;
  g.beginPath();
  g.moveTo(progress.x, progress.z);
  for (let i = progress.index + 1; i < points.length; i++) g.lineTo(points[i].x, points[i].z);
  g.lineJoin = g.lineCap = 'round';
  g.strokeStyle = 'rgba(16, 20, 24, 0.75)';
  g.lineWidth = (width + 3) / scale;
  g.stroke();
  g.strokeStyle = color;
  g.lineWidth = width / scale;
  g.stroke();
}
