import * as exact from '../core/exact-math.js';
import { linesNear } from '../roads/near-grid.js';
import { closestOn, lengthsOf, pointAlong } from '../roads/polyline.js';
import { distanceToEdge, insetPolygon, withoutRepeats } from '../world/polygon.js';
import { PROP_BEHAVIOUR } from '../world/prop-behaviour.js';

const MIDDLE = 2; // metres from the kerb to the middle of the pavement, which is 4 wide everywhere
const STRIPES = 1.6; // metres from the end of a street to the middle of its crossing, as in plan-streets.js
const CELL = 4;
const LEAST = 8; // metres of pavement worth walking
/** On the boardwalk: metres from its edge over the water, between the benches and the shops; metres left free at its ends; metres a way to it may be long, and keeps from houses. */
const BOARDS = { line: 4.7, end: 6, reach: 30, free: 0.9 };

/**
 * Where people walk: a line along the middle of every pavement and of the boardwalk, and the crossings between them. Plain data, nothing drawn.
 *   walks: { id, points, lengths, length, closed, nodes }, a ring round a block or an open strip; the kerb is on the left
 *   nodes: { id, walk, s, links: [{ to, length, crossing }] }; a link of length 0 leads from one walk straight into another
 *   crossings: { id, junction, arm, segment, half, line }, the line from pavement to pavement, `half` the width of the road
 */
export function createPavements(plan) {
  const { network } = plan;
  const walks = [];
  const nodes = [];
  const crossings = [];
  const addWalk = (points, closed) => {
    const all = closed ? [...points, points[0]] : points;
    const lengths = lengthsOf(all);
    const length = lengths[lengths.length - 1];
    if (length < LEAST) return;
    walks.push({ id: walks.length, points: all, lengths, length, closed, nodes: [] });
  };
  for (const block of network.blocks) {
    if (block.kind === 'island') continue;
    const line = insetPolygon(block.points, MIDDLE);
    const walkable = block.sides.map(({ type }) => type === 'road' || type === 'corner');
    if (walkable.every(Boolean)) {
      // At a tight corner the moved line makes a small loop: those points lie nearer to the kerb than they should.
      addWalk(withoutRepeats(line.filter(({ x, z }) => distanceToEdge(block.points, x, z) > MIDDLE - 0.08), 0.3), true);
      continue;
    }
    // Only along the street: from the first side after a gap to the last before one.
    const n = line.length;
    const first = walkable.findIndex((ok, i) => ok && !walkable[(i + n - 1) % n]);
    let strip = null;
    for (let k = 0; k <= n; k++) {
      const i = (first + k) % n;
      if (k < n && walkable[i]) (strip ??= [line[i]]).push(line[(i + 1) % n]);
      else if (strip) {
        addWalk(strip, false);
        strip = null;
      }
    }
  }

  // Along the boardwalk, and straight across to it from every pavement that ends beside it with no house between.
  const joins = [];
  const deck = plan.decks?.find((one) => one.boardwalk);
  if (deck) {
    const x = deck.x0 + BOARDS.line;
    const [z0, z1] = [deck.z0 + BOARDS.end, deck.z1 - BOARDS.end];
    const strips = walks.filter((walk) => !walk.closed);
    addWalk([{ x, z: z0 }, { x, z: z1 }], false);
    const boards = walks[walks.length - 1];
    const houses = [];
    for (const chunk of plan.chunks.values()) for (const { x: hx, z: hz, tiers } of chunk.buildings) {
      const r = exact.hypot(tiers[0].sx, tiers[0].sz) / 2 + BOARDS.free;
      if (hx - r < deck.x1 + BOARDS.reach) houses.push({ x: hx, z: hz, r });
    }
    for (const strip of strips) for (const s of [0, strip.length]) {
      const end = pointAlong(strip, s, 0);
      if (end.x - x > BOARDS.reach || end.z < z0 || end.z > z1) continue;
      if (houses.some((house) => house.x - house.r < end.x && house.x + house.r > x && Math.abs(house.z - end.z) < house.r)) continue;
      addWalk([{ x: end.x, z: end.z }, { x, z: end.z }], false);
      const way = walks[walks.length - 1];
      joins.push([strip, s, way, 0], [way, way.length, boards, end.z - z0]);
    }
  }

  const found = {};
  /** The pavement a point lies on. */
  const nearest = (x, z, most = 2.4) => {
    let best = null;
    for (const walk of linesNear(walks, x, z)) {
      closestOn(walk, x, z, found);
      if (found.distance < most && (!best || found.distance < best.distance)) best = { walk, s: found.along, across: found.across, distance: found.distance, x: found.x, z: found.z };
    }
    return best;
  };
  const addNode = (walk, s) => {
    const node = { id: nodes.length, walk, s, links: [] };
    nodes.push(node);
    walk.nodes.push(node);
    return node;
  };
  for (const path of [...(plan.region?.walks ?? []), ...(plan.island?.walks ?? [])]) addWalk(path, false);
  for (const segment of network.segments) {
    if (segment.kind === 'outer') continue;
    for (const [s, junction, atStart] of [[segment.startClear + STRIPES, segment.a, true], [segment.length - segment.endClear - STRIPES, segment.b, false]]) {
      const arms = network.junctions[junction].arms;
      if (arms.length < 2) continue;
      const ends = [-1, 1].map((side) => {
        const p = pointAlong(segment, s, side * (segment.half + MIDDLE));
        return nearest(p.x, p.z);
      });
      if (!ends[0] || !ends[1] || ends[0].walk === ends[1].walk) continue;
      const points = ends.map(({ x, z }) => ({ x, z }));
      const lengths = lengthsOf(points);
      const crossing = {
        id: crossings.length, junction, arm: arms.findIndex((arm) => arm.segment === segment.id && arm.atStart === atStart), segment: segment.id, half: segment.half,
        line: { points, lengths, length: lengths[1] },
      };
      crossings.push(crossing);
      const [a, b] = ends.map((end) => addNode(end.walk, end.s));
      a.links.push({ to: b, length: lengths[1] + 14, crossing, back: false }); // crossing costs time: only when it saves a detour
      b.links.push({ to: a, length: lengths[1] + 14, crossing, back: true });
    }
  }
  for (const [one, s, other, t] of joins) {
    const [a, b] = [addNode(one, s), addNode(other, t)];
    a.links.push({ to: b, length: 0, crossing: null, back: false });
    b.links.push({ to: a, length: 0, crossing: null, back: false });
  }
  for (const walk of walks) {
    walk.nodes.sort((a, b) => a.s - b.s);
    walk.nodes.forEach((node, i) => {
      const next = walk.nodes[i + 1] ?? (walk.closed ? walk.nodes[0] : null);
      if (!next || next === node) return;
      const length = next.s > node.s ? next.s - node.s : next.s - node.s + walk.length;
      node.links.push({ to: next, length, crossing: null, back: false });
      next.links.push({ to: node, length, crossing: null, back: true });
    });
  }

  // What stands about, in squares, so that people step round it.
  const cells = new Map();
  const keyOf = (x, z) => `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
  for (const chunk of plan.chunks.values()) {
    for (const prop of chunk.props) {
      const { shapes, kind } = PROP_BEHAVIOUR[prop.type] ?? {};
      if (!shapes || kind === 'none' || kind === 'attached') continue;
      const { cylinder, box, at } = shapes[0];
      if (at[1] > 2 && !cylinder) continue;
      const scale = prop.scale ?? 1;
      const [cos, sin] = [exact.cos(prop.yaw ?? 0), exact.sin(prop.yaw ?? 0)];
      // Long things are a row of round ones.
      const [long, thick] = cylinder ? [0, cylinder[1]] : [Math.max(box[0], box[2]), Math.min(box[0], box[2])];
      const alongX = !box || box[0] >= box[2];
      const count = Math.max(1, Math.ceil(long / Math.max(0.25, thick)));
      for (let i = 0; i < count; i++) {
        const t = count > 1 ? (i / (count - 1)) * 2 - 1 : 0;
        const off = t * Math.max(0, long - thick) * scale;
        const [lx, lz] = alongX ? [off + at[0], at[2]] : [at[0], off + at[2]];
        const item = { x: prop.x + lx * cos + lz * sin, z: prop.z - lx * sin + lz * cos, r: thick * scale, prop };
        const key = keyOf(item.x, item.z);
        if (!cells.has(key)) cells.set(key, []);
        cells.get(key).push(item);
      }
    }
  }

  const costs = new Float64Array(nodes.length);
  const before = new Array(nodes.length);
  const done = new Uint8Array(nodes.length);
  const between = (walk, from, to) => {
    const ahead = to >= from ? to - from : walk.closed ? to - from + walk.length : Infinity;
    const back = to <= from ? from - to : walk.closed ? from - to + walk.length : Infinity;
    return ahead <= back ? { length: ahead, back: false } : { length: back, back: true };
  };
  return {
    walks, nodes, crossings, nearest, between,
    /** Everything within a few metres. @param {{ x: number, z: number, r: number }[]} out */
    obstaclesNear(x, z, out) {
      out.length = 0;
      const [i, j] = [Math.floor(x / CELL), Math.floor(z / CELL)];
      for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) {
        const list = cells.get(`${a},${b}`);
        if (list) out.push(...list);
      }
      return out;
    },
    /** A piece of a pavement as a line of its own, in the direction walked. */
    cut(walk, from, length, back) {
      const points = [];
      const at = {};
      const wrap = (s) => (walk.closed ? ((s % walk.length) + walk.length) % walk.length : Math.max(0, Math.min(walk.length, s)));
      const put = (s) => {
        pointAlong(walk, wrap(s), 0, at);
        const last = points[points.length - 1];
        if (!last || exact.hypot(at.x - last.x, at.z - last.z) > 0.05) points.push({ x: at.x, z: at.z });
      };
      const sign = back ? -1 : 1;
      const corners = [];
      for (const s of walk.lengths) for (const turn of walk.closed ? [-walk.length, 0, walk.length] : [0]) {
        const d = (s + turn - from) * sign;
        if (d > 0.05 && d < length - 0.05) corners.push(d);
      }
      put(from);
      for (const d of corners.sort((a, b) => a - b)) put(from + d * sign);
      put(from + length * sign);
      if (points.length < 2) return null;
      const lengths = lengthsOf(points);
      return { points, lengths, length: lengths[lengths.length - 1] };
    },
    /**
     * The way from one place on a pavement to another.
     * @param {(crossing: object) => boolean} isOpen
     * @returns {{ kind: 'walk' | 'cross', walk?: object, from?: number, length?: number, back: boolean, crossing?: object }[] | null}
     */
    route(from, to, isOpen = () => true) {
      const direct = from.walk === to.walk ? between(from.walk, from.s, to.s) : null;
      costs.fill(Infinity);
      done.fill(0);
      const open = [];
      for (const node of from.walk.nodes) {
        costs[node.id] = between(from.walk, from.s, node.s).length;
        before[node.id] = null;
        open.push(node);
      }
      let best = direct && direct.length < Infinity ? direct.length : Infinity;
      let last = null;
      for (;;) {
        let node = null;
        for (const other of open) if (!done[other.id] && (!node || costs[other.id] < costs[node.id])) node = other;
        if (!node || costs[node.id] >= best) break;
        done[node.id] = 1;
        if (node.walk === to.walk) {
          const total = costs[node.id] + between(to.walk, node.s, to.s).length;
          if (total < best) {
            best = total;
            last = node;
          }
        }
        for (const link of node.links) {
          if (link.crossing && !isOpen(link.crossing)) continue;
          const cost = costs[node.id] + link.length;
          if (cost >= costs[link.to.id]) continue;
          if (costs[link.to.id] === Infinity) open.push(link.to);
          costs[link.to.id] = cost;
          before[link.to.id] = { node, link };
        }
      }
      if (best === Infinity) return null;
      const legs = [];
      const walkTo = (walk, a, b) => {
        const { length, back } = between(walk, a, b);
        if (length > 0.3) legs.unshift({ kind: 'walk', walk, from: a, length, back });
      };
      if (!last) {
        walkTo(from.walk, from.s, to.s);
        return legs;
      }
      walkTo(to.walk, last.s, to.s);
      let node = last;
      while (before[node.id]) {
        const { node: earlier, link } = before[node.id];
        if (link.crossing) legs.unshift({ kind: 'cross', crossing: link.crossing, back: link.back });
        else if (link.length > 0) legs.unshift({ kind: 'walk', walk: node.walk, from: earlier.s, length: link.length, back: link.back });
        node = earlier;
      }
      walkTo(from.walk, from.s, node.s);
      // One line instead of several from crossing to crossing.
      return legs.reduce((out, leg) => {
        const previous = out[out.length - 1];
        if (previous?.kind === 'walk' && leg.kind === 'walk' && previous.walk === leg.walk && previous.back === leg.back) previous.length += leg.length;
        else out.push({ ...leg });
        return out;
      }, []);
    },
  };
}
