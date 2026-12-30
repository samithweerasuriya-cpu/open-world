import * as exact from '../core/exact-math.js';

/**
 * The lane graph has no lane changes, so an inner lane could never turn right. This copy adds
 * them where a road begins; the shared graph stays as it is.
 */
export function createRouteGraph(graph) {
  const nodes = graph.nodes.map((n) => ({ ...n, out: [...n.out], in: [...n.in] }));
  const edges = [...graph.edges];
  const groups = new Map();
  for (const edge of graph.edges) {
    if (edge.kind !== 'lane') continue;
    const key = `${edge.segment},${edge.forward}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(edge);
  }
  for (const lanes of groups.values()) {
    for (const a of lanes) {
      for (const b of lanes) {
        if (Math.abs(a.laneIndex - b.laneIndex) !== 1) continue;
        const points = [a.points[0], b.points[0]];
        const length = exact.hypot(points[1].x - points[0].x, points[1].z - points[0].z); // race courses use this too
        const edge = { id: edges.length, from: a.from, to: b.from, kind: 'change', roadId: a.roadId, speed: 4, length, points };
        edges.push(edge);
        nodes[a.from].out.push(edge.id);
        nodes[b.from].in.push(edge.id);
      }
    }
  }
  return { nodes, edges };
}
