/** The cheap way to seat things on the ground: dark edges and blobs painted where they meet it. */
import * as THREE from 'three';
import { PAVEMENT_HEIGHT } from '../../src/config.js';

const EDGE = { out: 0.55, up: 0.45, dark: 0.55 };
/** x, z, half sizes along x and z, height of the ground, darkness in the middle. */
const BLOBS = [
  [-6.4, 4.3, 2.7, 1.25, 0.008, 0.85],
  [0.9, 1.5, 0.38, 0.38, PAVEMENT_HEIGHT + 0.004, 0.6],
  [2, -7, 0.45, 0.45, PAVEMENT_HEIGHT + 0.004, 0.55],
  [2, -20, 0.45, 0.45, PAVEMENT_HEIGHT + 0.004, 0.55],
  [2.4, 2.4, 0.3, 0.3, PAVEMENT_HEIGHT + 0.004, 0.55],
  [-13.5, 2.4, 0.3, 0.3, PAVEMENT_HEIGHT + 0.004, 0.55],
  [2.4, -13, 0.3, 0.3, PAVEMENT_HEIGHT + 0.004, 0.55],
];
const SIDES = 24;

/** @returns {THREE.Mesh} */
export function createContactPaint() {
  const position = [], color = [];
  const triangle = (...corners) => {
    for (const [x, y, z, dark] of corners) {
      position.push(x, y, z);
      color.push(0, 0, 0, dark);
    }
  };
  const quad = (a, b, c, d) => triangle(a, b, c, a, c, d);
  const { out, up, dark } = EDGE;
  const y = PAVEMENT_HEIGHT;
  // Along the south walls and the east walls: on the pavement, then up the wall.
  quad([-38, y + 0.004, 0, dark], [-38, y + 0.004, out, 0], [out, y + 0.004, out, 0], [0, y + 0.004, 0, dark]);
  quad([0, y + 0.004, 0, dark], [out, y + 0.004, out, 0], [out, y + 0.004, -38, 0], [0, y + 0.004, -38, dark]);
  quad([-38, y, 0.012, dark], [0, y, 0.012, dark], [0, y + up, 0.012, 0], [-38, y + up, 0.012, 0]);
  quad([0.012, y, 0, dark], [0.012, y, -38, dark], [0.012, y + up, -38, 0], [0.012, y + up, 0, 0]);
  for (const [x, z, rx, rz, ground, middle] of BLOBS) {
    const at = (i, size, value) => {
      const a = (i / SIDES) * Math.PI * 2;
      return [x + Math.cos(a) * rx * size, ground, z - Math.sin(a) * rz * size, value];
    };
    for (let i = 0; i < SIDES; i++) {
      triangle([x, ground, z, middle], at(i, 0.5, middle * 0.8), at(i + 1, 0.5, middle * 0.8));
      quad(at(i, 0.5, middle * 0.8), at(i, 1, 0), at(i + 1, 1, 0), at(i + 1, 0.5, middle * 0.8));
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 4));
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5,
  }));
  mesh.renderOrder = -1;
  return mesh;
}
