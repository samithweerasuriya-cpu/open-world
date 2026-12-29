import { closestOn, pointAlong } from './polyline.js';

/**
 * Who may go when at every junction: traffic lights, and which ways across get in each other's way.
 * Pure data, no Three.js. The lamps in the street show exactly what this says (world/plan-decor.js, SIGNALS in world/surfaces.js).
 */
export const SIGNAL_SECONDS = 36;
const GREEN = 0.4; // of the cycle, then amber, then red
const AMBER = 0.47;
const TOUCHING = 2.3; // metres between two lines at which cars on them would touch
const STEP = 1.2;

/** @param {number} phase 0 to 1 of the cycle, for one of the two groups @returns {'green' | 'amber' | 'red'} */
export const lampAt = (phase) => (phase < GREEN ? 'green' : phase < AMBER ? 'amber' : 'red');

/** Lights stand where three or more streets meet inside the city, and not at a roundabout. */
export const isLit = (junction, cityRect) => !junction.circle && junction.arms.length > 2 && junction.x <= cityRect.x1;

/**
 * Two groups of arms that have green in turn: the straightest pair, and the rest.
 * @returns {{ groups: number[], axis: number[] }} for each arm: 0 or 1, and the half of the cycle it starts in
 */
export function groupArms({ arms }) {
  let pair = [0, 0];
  let least = Infinity;
  for (let i = 0; i < arms.length; i++) {
    for (let j = i + 1; j < arms.length; j++) {
      const dot = arms[i].dirX * arms[j].dirX + arms[i].dirZ * arms[j].dirZ;
      if (dot < least) [least, pair] = [dot, [i, j]];
    }
  }
  const groups = arms.map((_, i) => (pair.includes(i) ? 0 : 1));
  const first = Math.abs(arms[pair[0]].dirX) >= 0.5 ? 1 : 0;
  return { groups, axis: groups.map((g) => (g === 0 ? first : 1 - first)) };
}

/**
 * @param {ReturnType<typeof import('./road-network.js').createRoadNetwork>} network
 */
export function createJunctionRules(network) {
  const { junctions, segments, graph, cityRect } = network;
  const lit = junctions.map((j) => isLit(j, cityRect));
  const sorted = junctions.map((j, i) => (lit[i] ? groupArms(j) : null));
  /** For each turn: where it happens, which arm it comes from, and what it has to look out for. */
  const turns = new Map();
  const inside = junctions.map(() => []);
  for (const edge of graph.edges) {
    if (edge.kind !== 'turn') continue;
    const from = graph.edges[graph.nodes[edge.from].in[0]];
    const segment = segments[from.segment];
    const junction = from.forward ? segment.b : segment.a;
    const arm = junctions[junction].arms.findIndex((m) => m.segment === segment.id && m.atStart !== from.forward);
    const turn = { edge, from, junction, arm, main: segment.lanes * 100 + segment.speed, axis: lit[junction] ? sorted[junction].axis[arm] : 0, meets: null };
    turns.set(edge.id, turn);
    inside[junction].push(turn);
  }

  /** Where two ways across come close: distances along each, or null. */
  const meeting = (a, b) => {
    let [a0, a1, b0, b1] = [Infinity, -Infinity, Infinity, -Infinity];
    const p = {};
    const q = {};
    for (let s = 0; s <= a.length; s += STEP) {
      pointAlong(a, s, 0, p);
      closestOn(b, p.x, p.z, q);
      if (q.distance > TOUCHING) continue;
      a0 = Math.min(a0, s);
      a1 = Math.max(a1, s);
      b0 = Math.min(b0, q.along);
      b1 = Math.max(b1, q.along);
    }
    return a1 < a0 ? null : { a0, a1, b0, b1 };
  };

  const rules = {
    lit,
    turns,
    axisOf: (junction, arm) => sorted[junction]?.axis[arm] ?? 0,
    /** Ways across that touch this one, worked out when first asked. @returns {{ turn: object, a0: number, a1: number, b0: number, b1: number }[]} */
    meets(turn) {
      turn.meets ??= inside[turn.junction].flatMap((other) => {
        if (other === turn || other.from === turn.from) return [];
        const met = meeting(turn.edge, other.edge);
        return met ? [{ turn: other, ...met }] : [];
      });
      return turn.meets;
    },
    /** @param {number} time seconds of the lights' own clock */
    lamp(turn, time) {
      if (!lit[turn.junction]) return 'green';
      return lampAt((time / SIGNAL_SECONDS + turn.axis * 0.5) % 1);
    },
    /** Seconds of red or green left for people who cross the arm: they go while its cars stand. */
    walkSeconds(junction, arm, time) {
      if (!lit[junction]) return 0;
      const phase = (time / SIGNAL_SECONDS + sorted[junction].axis[arm] * 0.5) % 1;
      return phase < AMBER + 0.03 ? 0 : (1 - phase) * SIGNAL_SECONDS;
    },
    /** Has the first to let the second go first? */
    yields(turn, other) {
      if (junctions[turn.junction].circle) return false; // whoever is in the circle is let through by the reservation
      const order = (t) => (t.edge.turn === 'left' || t.edge.turn === 'around' ? 0 : t.edge.turn === 'right' ? 1 : 2);
      if (!lit[turn.junction] && turn.main !== other.main) return turn.main < other.main;
      if (order(turn) !== order(other)) return order(turn) < order(other);
      return turn.edge.id > other.edge.id;
    },
  };
  return rules;
}

/** The clock of all traffic lights. It stands still while the game is paused. @param {{ value: number }} shown what the lamps read */
export function createSignalClock(shown) {
  return {
    time: 0,
    advance(dt) {
      this.time += dt;
      shown.value = (this.time / SIGNAL_SECONDS) % 1;
    },
  };
}
