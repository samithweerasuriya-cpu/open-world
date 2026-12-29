import { closestOn, pointAlong } from '../roads/polyline.js';

const LEFT_COST = 5; // seconds a left turn is worth
const AROUND_COST = 60;
const SPOT_BEFORE = 15; // metres of free kerb needed before and after a place to park
const SPOT_AFTER = 13;
export const KERB = 1.25; // metres from the kerb to the middle of a parked car

/**
 * Ways through the city as drivers think of them: street by street, each street in one direction ("way").
 * way = segment * 2, plus 1 against the direction of its points.
 */
export function createRoutes(network) {
  const { graph, segments } = network;
  const lanes = Array.from({ length: segments.length * 2 }, () => []); // lane edges of a way, by lane index
  const wayOf = (edge) => edge.segment * 2 + (edge.forward ? 0 : 1);
  for (const edge of graph.edges) if (edge.kind === 'lane') lanes[wayOf(edge)][edge.laneIndex] = edge;
  const next = lanes.map(() => new Map()); // way -> way -> { turns: turn edges by lane index, cost }
  for (const edge of graph.edges) {
    if (edge.kind !== 'turn') continue;
    const from = graph.edges[graph.nodes[edge.from].in[0]];
    const to = graph.edges[graph.nodes[edge.to].out[0]];
    const links = next[wayOf(from)];
    if (!links.has(wayOf(to))) links.set(wayOf(to), { turns: [], cost: 0 });
    const link = links.get(wayOf(to));
    (link.turns[from.laneIndex] ??= []).push(edge);
    link.cost = edge.length / edge.speed + (edge.turn === 'left' ? LEFT_COST : edge.turn === 'around' ? AROUND_COST : 0);
  }
  const cost = new Float64Array(lanes.length);
  const via = new Int32Array(lanes.length);
  const done = new Uint8Array(lanes.length);
  const seconds = lanes.map((list) => (list[0] ? list[0].length / list[0].speed : Infinity));

  return {
    lanes,
    next,
    wayOf,
    laneAfter: (turn) => graph.edges[graph.nodes[turn.to].out[0]],
    /**
     * Quickest list of ways from one to another, without the first.
     * @param {(way: number) => boolean} isOpen @param {(way: number) => number} [taste] times the seconds a way takes
     */
    find(start, goal, isOpen, taste = () => 1) {
      cost.fill(Infinity);
      done.fill(0);
      cost[start] = 0;
      for (;;) {
        let at = -1;
        for (let i = 0; i < cost.length; i++) if (!done[i] && cost[i] < Infinity && (at < 0 || cost[i] < cost[at])) at = i;
        if (at < 0) return null;
        if (at === goal) break;
        done[at] = 1;
        for (const [to, link] of next[at]) {
          if (done[to] || !isOpen(to)) continue;
          const sum = cost[at] + link.cost + seconds[to] * taste(to);
          if (sum < cost[to]) {
            cost[to] = sum;
            via[to] = at;
          }
        }
      }
      const list = [];
      for (let at = goal; at !== start; at = via[at]) list.push(at);
      return list.reverse();
    },
    /**
     * Free places along the kerbs, between the cars that stand there from the start.
     * @param {{ x: number, z: number }[]} parked
     */
    kerbPlaces(parked) {
      const spots = [];
      const found = {};
      for (const segment of segments) {
        if (!segment.parking) continue;
        for (const side of [1, -1]) {
          const way = segment.id * 2 + (side > 0 ? 0 : 1);
          const lane = lanes[way][0];
          const taken = [];
          for (const p of parked) {
            closestOn(lane, p.x, p.z, found);
            if (found.distance < 6 && found.across > 0) taken.push(found.along);
          }
          for (let s = 12 + SPOT_BEFORE; s < lane.length - 12 - SPOT_AFTER; s += 7) {
            if (taken.some((t) => t > s - SPOT_BEFORE && t < s + SPOT_AFTER)) continue;
            const across = segment.half - KERB - 1.75;
            const { x, z } = pointAlong(lane, s, across);
            spots.push({ way, lane, s, across, x, z, taken: false });
            s += 7;
          }
        }
      }
      return spots;
    },
  };
}
