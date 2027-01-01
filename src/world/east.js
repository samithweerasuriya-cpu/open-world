import * as exact from '../core/exact-math.js';
import { createRng } from '../core/rng.js';

/** Road coordinates, scenery and stops are cloneable data. Each grove and field is a fallback slice. */
export function* east(seed, z) {
  const rng = createRng(seed, 'vale');
  // Separate tangent points let drivers take the bends without stopping. The fourth
  // item is a quadratic control point, only for the four rounded corners.
  const points = [[405, z], [620, z], [620, -680], [720, -780], [1260, -780], [1360, -680],
    [1360, z], [1360, 680], [1260, 780], [720, 780], [620, 680]];
  const links = [[0, 1], [1, 2, 2], [2, 3, 1, [620, -780]], [3, 4, 1], [4, 5, 1, [1360, -780]],
    [5, 6, 1], [6, 7, 1], [7, 8, 1, [1360, 780]], [8, 9, 3], [9, 10, 3, [620, 780]], [10, 1, 2], [1, 6]];
  const decals = [-1, 1].map((side) => ({
    tile: 'fuel', x: 635 + side * 0.71, y: 8, z: z + 12, sx: 5, sz: 2, yaw: side * Math.PI / 2, upright: true,
  }));
  const props = [], structures = [], markings = [], walks = [];
  const box = (x, y, z, sx, sy, sz, hex, more = {}) => structures.push({ shape: 'box', x, y, z, sx, sy, sz, hex, solid: true, ...more });
  const drum = (x, y, z, sx, sy, sz, hex, solid = true) => structures.push({ shape: 'cylinder', x, y, z, sx, sy, sz, sides: 12, hex, solid });
  const prop = (type, x, z, yaw = 0, scale = 1, y = -0.1) => props.push({ type, x, y, z, yaw, scale });
  const paint = (x, z, sx, sz, hex, y = 0.014) => markings.push({ x, z, sx, sz, hex, y, yaw: 0 });
  const light = 0xd2ccad, wood = 0x73513b, metal = 0x434945, red = 0x923c30;
  for (const link of links) {
    const [i, j, , bend] = link;
    const [x, y] = points[i], [a, b] = points[j];
    if (bend) {
      const line = Array.from({ length: 17 }, (_, k) => {
        const t = k / 16, u = 1 - t;
        return { x: u * u * x + 2 * u * t * bend[0] + t * t * a, z: u * u * y + 2 * u * t * bend[1] + t * t * b };
      });
      link[3] = line;
      for (let k = 1; k < line.length; k++) {
        const p = line[k - 1], q = line[k];
        const d = exact.hypot(q.x - p.x, q.z - p.z);
        const ux = (q.x - p.x) / d, uz = (q.z - p.z) / d;
        const px = (q.x + p.x) / 2, pz = (q.z + p.z) / 2;
        for (const side of [-4.6, 0, 4.6]) markings.push({ x: px - side * uz, z: pz + side * ux, sx: side ? d + 0.4 : 4, sz: 0.15, y: 0.014, hex: side ? light : 0xdca338, yaw: -exact.atan2(uz, ux) });
        const rx = px + uz * 6.6, rz = pz - ux * 6.6;
        box(rx, -0.1, rz, 0.22, 1.15, 0.22, metal, { solid: false });
        structures.push({ shape: 'beam', x: p.x + uz * 6.6, y: 0.78, z: p.z - ux * 6.6, to: [q.x + uz * 6.6, 0.78, q.z - ux * 6.6], sx: 0.24, hex: light, solid: false });
      }
      yield;
      continue;
    }
    const dx = Math.sign(a - x), dz = Math.sign(b - y), n = Math.abs(a - x) + Math.abs(b - y);
    for (let t = 10; t < n - 8; t += 10) {
      paint(x + t * dx, y + t * dz, dx ? 4 : 0.14, dz ? 4 : 0.14, 0xdca338);
      for (const s of [-4.6, 4.6]) paint(x + t * dx + s * dz, y + t * dz + s * dx, dx ? 10 : 0.14, dz ? 10 : 0.14, light);
      if (t % 50 === 10) {
        const px = x + t * dx + 6 * dz, pz = y + t * dz + 6 * dx;
        box(px, -0.1, pz, 0.16, 0.95, 0.16, light, { solid: false });
        box(px, 0.6, pz, 0.18, 0.13, 0.18, red, { solid: false });
      }
    }
    yield;
  }
  // Working yards, with a safe footpath and waiting places on the road side.
  function yard(x, y, w, d, side) {
    paint(x, y, w, d, 0x847965, -0.065);
    const edge = x + side * (w / 2 - 4);
    walks.push([{ x: edge, z: y - d / 2 }, { x: edge, z: y + d / 2 }]);
    for (const offset of [-26, 26]) {
      prop('bench', edge - side * 2, y + offset, -side * Math.PI / 2);
      prop('lamp', edge - side * 4, y + offset + 3);
    }
  }
  function shed(x, y, w, d, color) {
    box(x, -0.1, y, w, 7, d, color, { skin: 'shed' });
    box(x, 6.9, y, w + 1, 3, d + 1, metal, { topZ: 0.35, solid: false });
    for (const side of [-1, 1]) {
      box(x, 0, y + side * d / 2, 5, 4.3, 0.3, wood);
      for (let a = 4; a < w / 2; a += 4) for (const s of [-1, 1]) box(x + a * s, 2.5, y + side * d / 2, 2, 1.8, 0.2, 0x30444a);
    }
  }
  yard(577, -310, 76, 108, 1);
  shed(568, -343, 24, 14, light);
  for (const x of [549, 559]) {
    drum(x, -0.1, -320, 4, 17, 4, 0x939997);
    for (let y = 1; y < 17; y += 3) drum(x, y, -320, 4.1, 0.2, 4.1, metal, false);
    drum(x, 16.9, -320, 4.3, 3, 0.4, 0x65665f, false);
  }
  // Open east gable. A clear drive all the way through the doors to the racer.
  for (const s of [-1, 1]) {
    box(576, -0.1, -310 + s * 8, 24, 6, 0.4, red);
    box(588, -0.1, -310 + s * 5.5, 0.45, 6, 5, red);
    box(588.3, -0.1, -310 + s * 3, 0.4, 5.6, 0.32, light);
    for (let x = 565; x < 589; x += 4) box(x, 0, -310 + s * 8.2, 0.3, 6, 0.25, light);
  }
  box(564, -0.1, -310, 0.4, 6, 16, red);
  box(576, 5.9, -310, 25, 4, 17, metal, { topZ: 0.4, bottom: true });
  box(588.6, 5.35, -310, 0.26, 0.5, 16, light);
  for (let i = 0; i < 9; i++) box(567 + 2 * (i % 4), -0.1 + 1.1 * Math.floor(i / 4), -304, 1.9, 1.08, 1.5, 0xc19449);
  // Cross-braced sliding doors, a loft, rafters and a workbench.
  const beam = (x, y, z, to, sx, hex) => structures.push({ shape: 'beam', x, y, z, to, sx, hex, solid: false });
  for (const s of [-1, 1]) {
    for (const h of [0.2, 5.2]) beam(588.4, h, -310 + s * 3, [588.4, 5.4 - h, -310 + s * 7.8], 0.22, light);
    beam(588.6, 5.8, -310 + s * 8.5, [588.6, 9.9, -310], 0.3, light);
    for (let x = 565; x <= 587; x += 5) {
      box(x, 0, -310 + s * 7.6, 0.34, 6, 0.34, wood);
      beam(x, 3.8, -310 + s * 7.6, [x, 5.75, -310 + s * 5.5], 0.25, wood);
    }
  }
  for (let x = 565; x <= 587; x += 5) box(x, 5.5, -310, 0.3, 0.4, 16, wood);
  box(565.8, 0.8, -313, 2.3, 0.24, 6, wood);
  for (const y of [-315, -311]) {
    box(565.8, -0.1, y, 2, 1, 0.3, metal);
    drum(566, 1, y, 0.32, 0.56, 0.32, red);
  }
  for (let i = 0; i < 7; i++) {
    drum(580 - i * 3, -0.1, -296 + i % 2, 1.4, 1.65, 1.35, 0xb79246);
    if (i < 5) drum(578 - i * 3, 1.55, -295.6, 1.4, 1.6, 1.35, 0xc89f51);
  }
  for (const y of [-362, -263]) {
    for (let x = 540; x < 610; x += 5) box(x, -0.1, y, 0.3, 1.5, 0.3, wood);
    for (const h of [0.45, 1.1]) box(573, h, y, 66, 0.19, 0.17, wood, { solid: false });
  }
  yield;
  // Fuel canopy, two rows of pumps, workshop and striped roadside pylon.
  yard(681, z + 45, 112, 80, -1);
  shed(708, z + 52, 26, 13, 0x617a73);
  for (const x of [650, 668]) for (const y of [z + 22, z + 40]) {
    box(x, 0, y, 0.55, 5, 0.55, metal);
    box(x, -0.1, y, 1.6, 0.22, 5, light);
    for (const side of [-1, 1]) {
      box(x, 0.1, y + side * 1.3, 1, 1.6, 0.75, red);
      box(x, 1, y + side * 1.3, 1.05, 0.48, 0.8, 0x253130);
    }
  }
  box(659, 5, z + 31, 26, 0.7, 26, light, { bottom: true });
  box(659, 5.7, z + 31, 26, 0.6, 26, red);
  box(635, 0, z + 12, 0.6, 10, 0.6, metal);
  for (let i = 0; i < 4; i++) box(635, 6 + i, z + 12, 1.4, 1, 5, i % 2 ? red : light);
  yield;
  for (const x of [642, 676]) for (const offset of [18, 44]) prop('lamp', x, z + offset, offset > 30 ? 0 : Math.PI);
  prop('lamp', 638, z + 13, Math.PI / 2);
  prop('lamp', 705, z + 43);
  yard(1290, -385, 130, 130, 1);
  shed(1260, -408, 55, 24, 0x605743);
  shed(1280, -348, 32, 16, 0x79523e);
  drum(1230, 0, -426, 2, 29, 1.4, 0x815044);
  for (let i = 0; i < 6; i++) drum(1230, 26 + i * 0.5, -426, 1.55, 0.5, 1.55, i % 2 ? light : red, false);
  for (const x of [1250, 1270, 1290, 1310]) for (let row = 0; row < 2 + (x / 10) % 4; row++) for (let i = 0; i < 6 - row; i++) {
    const y = -380 + row * 0.65 + i * 1.3;
    box(x, row * 1.2 - 0.1, y, 13, 1.18, 1.25, wood, { topZ: 0.85 });
    box(x + 6.51, row * 1.2, y, 0.04, 0.92, 0.85, 0xc7955e, { solid: false });
  }
  yield;
  // Light the sawn ends from the aisles, keeping the loading lane clear.
  for (const x of [1260, 1280, 1300, 1320]) prop('lamp', x, -375, Math.PI / 2);
  for (const x of [1296, 1324]) {
    for (const y of [-386, -370]) prop('lamp', x, y, x < 1310 ? -Math.PI / 2 : Math.PI / 2, 2);
  }
  // Overhead timber hoist above the stack by the saw shed.
  for (const x of [1299, 1321]) {
    for (const y of [-387, -369]) {
      box(x, -0.1, y, 0.85, 11, 0.85, 0xb38232);
      beam(x, 7, y, [x, 10, y + (y < -380 ? 4 : -4)], 0.48, 0xb38232);
    }
    box(x, 10, -378, 1, 1, 22, 0xb38232);
  }
  box(1310, 11, -378, 25, 1, 1.5, metal);
  box(1317, 10, -378, 2.5, 1.6, 2.5, 0xce9123);
  drum(1317, 6, -378, 0.07, 4, 0.07, metal, false);
  box(1317, 5.7, -378, 1, 0.5, 1, metal, { solid: false });
  // The planks are level with the shore.
  for (let i = 0; i < 38; i++) {
    box(980, -0.34, 516 - i, 4, 0.28, 0.96, i % 3 ? wood : 0x876347);
    if (i % 6 === 0) for (const s of [-1, 1]) drum(980 + s * 1.94, -5, 516 - i, 0.14, 5.6, 0.14, metal);
  }
  walks.push([{ x: 949, z: 523 }, { x: 1014, z: 523 }]);
  for (const x of [969, 995]) prop('bench', x, 524);
  prop('lamp', 976, 518);
  paint(980, 646, 6, 260, 0x9c805d, -0.055);
  // Centre, cross-ploughed, taper at either headland and the gap in the hedge.
  const fields = [
    [740, -325, false, 18, -6, 3], [930, -325, true, -16, 8, 8],
    [740, -570, true, 12, 20, 5], [930, -570, false, -22, 14, 9],
    [532, 322, false, 8, 24, 7], [752, 338, true, 20, -16, 3],
    [750, 582, false, -10, -18, 5], [1160, 622, true, -12, 18, 8],
  ];
  for (const [x, y, across, left, right, gate] of fields) {
    const shade = rng.pick([0xc4a35b, 0xa57b41, 0x758449, 0x999644]);
    const height = y < -450 ? 1.15 : x > 800 ? 0.65 : 0.33;
    const width = across ? 204 : 156, depth = across ? 156 : 204;
    // Fit the same footprint with fewer rows. Turn the whole row, including
    // the soil, hedge and fence, by exchanging the two horizontal axes.
    const at = (u, v) => across ? [x + v, y + u] : [x + u, y + v];
    const span = (w, d) => across ? [d, w] : [w, d];
    const step = width / 12;
    const previous = new Map();
    for (let i = 0; i < 12; i++) {
      const u = (i - 5.5) * step;
      const cut = (slope) => Math.max(0, slope * (i - 5.5) / 6);
      const lo = -depth / 2 + cut(left), hi = depth / 2 - cut(right);
      const mid = (lo + hi) / 2, length = hi - lo;
      paint(...at(u, mid), ...span(step, length), shade, -0.075);
      paint(...at(u - step * 0.3, mid), ...span(1.2, length - 2), 0x796341, -0.055);
      const [cx, cz] = at(u, mid);
      const [cw, cd] = span(4, length - 6);
      box(cx, -0.1, cz, cw, height, cd,
        shade, { solid: false, ...(across ? { topZ: 1.9 } : { topX: 1.9 }) });
      for (const side of [-1, 1]) {
        const edge = side < 0 ? lo : hi;
        const [a, b] = at(u, edge);
        box(a, -0.1, b, 0.21, 1.3, 0.21, wood, { solid: false });
        if (i && i !== gate && i !== gate + 1) beam(a, 0.73, b, previous.get(side), 0.14, wood);
        previous.set(side, [a, 0.73, b]);
        if (i === gate || i === gate + 1 || (side > 0 && i === 0)) continue;
        const [hx, hz] = at(u, edge + side * 2);
        const [w, d] = span(step + 0.2, 2.4);
        box(hx, -0.1, hz, w, 1.15 + ((i + gate) % 5) * 0.16, d,
          i % 3 ? 0x556035 : 0x6a7038, { solid: false, ...(across ? { topX: 1.3 } : { topZ: 1.3 }) });
      }
    }
    for (let i = 0; i < 9; i++) drum(x + rng.range(-65, 65), -0.1, y + rng.range(-90, 90), 1.7, 1.6, 1.65, 0xc29f58);
    yield;
  }
  // Windbreaks with gaps for the headlands, and mailboxes at the turnoffs.
  for (const [x, start] of [[648, -660], [841, -420], [600, 240], [650, 480], [1064, 565]]) {
    for (let i = 0; i < 14; i++) {
      if (i === 5 || i === 6) continue;
      prop(i % 5 ? 'tree' : 'treeRust', x + i % 3, start + 12 * i, i, 1.1 + i % 4 * 0.18);
    }
  }
  for (const [x, y] of [[610, -269], [631, 218], [1350, -318], [969, 770]]) {
    box(x, -0.1, y, 0.15, 1.28, 0.15, wood, { solid: false });
    box(x, 1.18, y, 0.75, 0.4, 0.44, light, { solid: false });
    box(x, 1.52, y + 0.23, 0.1, 0.42, 0.06, red, { solid: false });
  }
  // A wooded bank, with breaks to see the water from the track.
  const grove = createRng(seed, 'shelter-belts');
  const trees = (x, y) => {
    prop(grove.chance(0.18) ? 'treeRust' : 'tree', x, y, grove.range(0, 6.28), grove.range(1.35, 2.55));
    if (grove.chance(0.45)) prop('scrub', x + 2, y + 1, 0, 2);
  };
  for (let i = 0; i < 180; i++) {
    const t = i * Math.PI / 90;
    const a = exact.cos(t), b = exact.sin(t);
    if (b > 0.75 && Math.abs(a) < 0.32) continue;
    trees(980 + a * grove.range(158, 185), 385 + b * grove.range(129, 158));
    if (i % 2 === 0) prop('stones', 980 + a * 152, 385 + b * 125, t, 2.2);
    if (i % 25 === 0) yield;
  }
  for (let i = 0; i < 38; i++) {
    const y = 535 + 6 * i;
    if (i % 4 === 0) trees(966, y);
    if (i % 3 === 0) prop('scrub', 985, y, i, 1.5);
  }
  for (let i = 0; i < 52; i++) {
    trees(525 + grove.range(-14, 10), -430 + i * 5);
    if (i % 2) trees(642 + grove.range(-5, 9), -524 + i * 7);
    if (i % 3 && Math.abs(545 + i * 4 - 620) > 15) trees(545 + i * 4, -232 + grove.range(-6, 5));
  }
  yield;
  for (let y = -660; y < 665; y += 48) {
    if (Math.abs(y - z) < 64) continue;
    for (let i = 0; i < 24; i++) {
      const x = grove.range(1373, 1450);
      const b = y + grove.range(-20, 25);
      trees(x, b);
      if (b > -310 || b < -475) trees(2720 - x, b);
    }
    yield;
  }
  for (let i = 0; i < 185; i++) {
    const x = rng.range(456, 1490), y = rng.range(-970, 970);
    if (x < 1040 && Math.abs(y) < 740 && y < 0) continue;
    if (x < 890 && y > 180 && y < 710) continue;
    for (let j = 0; j < 14; j++) {
      const a = x + rng.range(-38, 38), b = y + rng.range(-44, 44);
      if (Math.abs(b) > 657 && Math.abs(b) < 802 && (Math.abs(a - 620) < 113 || Math.abs(a - 1360) < 113)) continue;
      if (a < 428 || a > 1490 || Math.abs(b) > 985 || Math.abs(a - 620) < 12 || Math.abs(a - 1360) < 13 || Math.abs(b - z) < 15 || Math.abs(Math.abs(b) - 780) < 16) continue;
      if (Math.abs(a - 980) < 168 && Math.abs(b - 385) < 150 || Math.abs(a - 980) < 13 && b > 500 || Math.abs(a - 1290) < 85 && Math.abs(b + 385) < 90 || b > 490 && b < 740 && a < 1250 || a < 760 && b > z && b < z + 96) continue;
      prop(rng.chance(0.23) ? 'treeRust' : 'tree', a, b, rng.range(0, 6.28), rng.range(0.8, 1.85));
    }
    yield;
  }
  // Use the clear strip between the shoulder posts and the windbreaks.
  // Append after the groves so their random stream and prop order stay intact.
  paint(1351, -188, 7, 14, 0x968365, -0.065);
  prop('stall', 1349, -188, -Math.PI / 2);
  prop('crate', 1350, -190, 0.2);
  prop('crate', 1350.8, -190.2, -0.1);
  prop('aBoard', 1352, -186, 0.45);
  prop('lamp', 1349, -192, Math.PI);
  prop('bench', 1349, -184, -Math.PI / 2);

  paint(1369, 268, 7, 12, 0x958771, -0.065);
  prop('cafeTable', 1369, 267, 0.2);
  prop('bench', 1371, 270, Math.PI / 2);
  prop('bin', 1368, 272);
  prop('lamp', 1371, 265, Math.PI / 2);
  prop('planter', 1371, 268);

  paint(1350, -512, 6, 10, 0x847965, -0.065);
  prop('pallet', 1349, -510, 0.2);
  prop('cableDrum', 1350, -512);
  prop('cableDrum', 1349, -513, 0.6);
  prop('barrel', 1351, -514);
  prop('lamp', 1349, -516, Math.PI);
  return { points, links, structures, props, markings, decals, walks, z };
}

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  self.onmessage = ({ data }) => {
    const work = east(...data);
    let result;
    do result = work.next(); while (!result.done);
    self.postMessage(result.value);
  };
}
