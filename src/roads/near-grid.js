/**
 * Finds the few lines that can be nearest to a place without looking at all of them, however large the map is.
 * Each square of the ground remembers its candidates once somebody has asked there. They keep the order of the list, and all
 * that is up to SPARE further than the nearest is among them: so whoever goes through them finds the same as in the whole list, ties included.
 */
import { closestOn } from './polyline.js';

const CELL = 32; // metres
const SPARE = 1; // metres
const FEW = 12; // so short a list is quicker without
const grids = new WeakMap(); // list -> what is known of it
const found = {};

const gridOf = (list) => {
  let grid = grids.get(list);
  if (grid?.count === list.length) return grid;
  const boxes = list.map(({ points }) => {
    const box = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
    for (const { x, z } of points) {
      box.x0 = Math.min(box.x0, x);
      box.x1 = Math.max(box.x1, x);
      box.z0 = Math.min(box.z0, z);
      box.z1 = Math.max(box.z1, z);
    }
    return box;
  });
  grid = { count: list.length, boxes, columns: new Map() };
  grids.set(list, grid);
  return grid;
};

/** Metres between a box and a square, 0 where they touch. */
const gap = (box, x, z) => {
  const dx = Math.max(0, box.x0 - x - CELL, x - box.x1);
  const dz = Math.max(0, box.z0 - z - CELL, z - box.z1);
  return Math.sqrt(dx * dx + dz * dz);
};

function candidates(list, { boxes }, x, z, half) {
  const gaps = boxes.map((box, i) => gap(box, x, z) - half(list[i]));
  // The nearest to the middle of the square is at most half its diagonal further from any other point of it.
  let least = Infinity;
  for (let i = 0; i < list.length; i++) {
    if (gaps[i] >= least) continue;
    least = Math.min(least, closestOn(list[i], x + CELL / 2, z + CELL / 2, found).distance - half(list[i]));
  }
  const most = least + CELL * Math.SQRT1_2 + SPARE;
  return list.filter((_, i) => gaps[i] <= most);
}

/** The entry for the square a place lies in, made by `make(x, z)` from its corner the first time. */
function entry({ columns }, x, z, make) {
  const [i, j] = [Math.floor(x / CELL), Math.floor(z / CELL)];
  let column = columns.get(i);
  if (!column) columns.set(i, (column = new Map()));
  let near = column.get(j);
  if (!near) column.set(j, (near = make(i * CELL, j * CELL)));
  return near;
}

const none = () => 0;

/**
 * @template T
 * @param {T[]} list lines with points and lengths; it may grow, but a line in it must not change
 * @param {(line: T) => number} [half] what counts off the distance, as half the width of a road; always the same one for a list
 * @returns {T[]} those that can be nearest to the place, in the order of the list
 */
export function linesNear(list, x, z, half = none) {
  if (list.length <= FEW) return list;
  const grid = gridOf(list);
  return entry(grid, x, z, (cx, cz) => candidates(list, grid, cx, cz, half));
}

/**
 * The shapes a place can lie in: those whose own box (x0, x1, z0, z1) reaches into the same square, in the order of the list.
 * @template T
 * @param {T[]} list
 * @returns {T[]}
 */
export function shapesAt(list, x, z) {
  let grid = grids.get(list);
  if (grid?.count !== list.length) grids.set(list, (grid = { count: list.length, columns: new Map() }));
  return entry(grid, x, z, (cx, cz) => list.filter((box) => gap(box, cx, cz) === 0));
}
