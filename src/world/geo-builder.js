import * as THREE from 'three';

const colorCache = new Map();
const toLinear = (hex) => {
  if (!colorCache.has(hex)) colorCache.set(hex, new THREE.Color(hex));
  return colorCache.get(hex);
};

const FACES = [
  [1, 0, 4, 5], // front, -z
  [3, 2, 6, 7], // back, +z
  [2, 1, 5, 6], // right, +x
  [0, 3, 7, 4], // left, -x
];

/** Growing list of floats; much cheaper than a plain array for large meshes. */
class Floats {
  constructor() {
    this.data = new Float32Array(384);
    this.length = 0;
  }

  /** Make room for more values and return where they start. */
  extend(count) {
    const start = this.length;
    this.length += count;
    if (this.length > this.data.length) {
      const larger = new Float32Array(Math.max(this.length, this.data.length * 2));
      larger.set(this.data);
      this.data = larger;
    }
    return start;
  }

  append(values) {
    const start = this.extend(values.length); // may replace this.data
    this.data.set(values, start);
  }

  view() {
    return this.data.subarray(0, this.length);
  }

  attribute(itemSize) {
    return new THREE.BufferAttribute(this.data.slice(0, this.length), itemSize);
  }
}

/** Builds flat-shaded, vertex-coloured geometry from quads and hexahedra. */
export class GeoBuilder {
  /**
   * @param {{ surface?: boolean, facade?: boolean, alpha?: boolean }} channels extra
   *   per-vertex data; set `.surface`, `.facade` or `.alpha` before adding faces.
   */
  constructor(channels = {}) {
    this.position = new Floats();
    this.normal = new Floats();
    this.color = new Floats();
    this.uv = new Floats();
    this.channels = channels;
    this.surface = 0;
    this.facade = [0, 0, 1, 1];
    this.alpha = 1;
    this.turn = null; // { x, z, cos, sin }: everything added is turned round that point
    this.surfaces = new Floats();
    this.facades = new Floats();
  }

  get isEmpty() {
    return this.position.length === 0;
  }

  /** Corners counter-clockwise seen from outside; a-b is the bottom edge. Pass c as d for a triangle. */
  quad(a, b, c, d, hex, uv = null) {
    if (this.turn) {
      const flat = c === d;
      [a, b, c] = [this.turned(a), this.turned(b), this.turned(c)];
      d = flat ? c : this.turned(d);
    }
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const length = Math.hypot(nx, ny, nz) || 1;
    nx /= length; ny /= length; nz /= length;
    const { r, g, b: blue } = toLinear(hex);
    const u0 = uv ? uv[0] : 0, v0 = uv ? uv[1] : 0, u1 = uv ? uv[2] : 0, v1 = uv ? uv[3] : 0;
    const triangle = d === c;
    const count = triangle ? 3 : 6;
    const { alpha, surface, facade } = this.channels;
    let p = this.position.extend(count * 3);
    let n = this.normal.extend(count * 3);
    let k = this.color.extend(count * (alpha ? 4 : 3));
    let t = this.uv.extend(count * 2);
    let f = facade ? this.facades.extend(count * 4) : 0;
    if (surface) {
      const at = this.surfaces.extend(count);
      this.surfaces.data.fill(this.surface, at, at + count);
    }
    const positions = this.position.data, normals = this.normal.data, colors = this.color.data, uvs = this.uv.data;
    for (let i = 0; i < count; i++) {
      // Corner order: a b c, a c d.
      const corner = i === 0 || i === 3 ? a : i === 1 ? b : i === 5 ? d : c;
      positions[p++] = corner[0]; positions[p++] = corner[1]; positions[p++] = corner[2];
      normals[n++] = nx; normals[n++] = ny; normals[n++] = nz;
      colors[k++] = r; colors[k++] = g; colors[k++] = blue;
      if (alpha) colors[k++] = this.alpha;
      uvs[t++] = i === 0 || i === 3 || i === 5 ? u0 : u1;
      uvs[t++] = i === 0 || i === 1 || i === 3 ? v0 : v1;
      if (facade) for (let q = 0; q < 4; q++) this.facades.data[f++] = this.facade[q];
    }
    return this;
  }

  turned([px, y, pz]) {
    const { x, z, cos, sin } = this.turn;
    return [x + (px - x) * cos - (pz - z) * sin, y, z + (px - x) * sin + (pz - z) * cos];
  }

  /** Any convex shape lying flat and facing up; its points turn right. */
  shape(points, y, hex) {
    const at = ({ x, z }) => [x, y, z];
    const first = at(points[0]);
    let i = points.length - 1;
    for (; i > 2; i -= 2) this.quad(first, at(points[i]), at(points[i - 1]), at(points[i - 2]), hex);
    if (i === 2) {
      const end = at(points[1]);
      this.quad(first, at(points[2]), end, end, hex);
    }
    return this;
  }

  /** Flat horizontal rectangle facing up. */
  flat(x0, z0, x1, z1, y, hex) {
    return this.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], hex);
  }

  /**
   * Eight corners: bottom then top, each (-x-z, +x-z, +x+z, -x+z).
   * @param {{ top?: number | null, bottom?: boolean, wallUv?: (width: number, y0: number, y1: number) => number[] }} style
   */
  hexa(p, hex, { top = hex, bottom = false, wallUv = null } = {}) {
    for (const [a, b, c, d] of FACES) {
      const width = Math.hypot(p[b][0] - p[a][0], p[b][2] - p[a][2]);
      this.quad(p[a], p[b], p[c], p[d], hex, wallUv ? wallUv(width, p[a][1], p[c][1]) : null);
    }
    if (top !== null) this.quad(p[7], p[6], p[5], p[4], top);
    if (bottom) this.quad(p[0], p[1], p[2], p[3], hex);
    return this;
  }

  /** Box standing on y, optionally tapered and with its top shifted. */
  box(cx, y, cz, sx, sy, sz, hex, { topX = sx, topZ = sz, shiftX = 0, shiftZ = 0, ...style } = {}) {
    const b = (kx, kz) => [cx + (kx * sx) / 2, y, cz + (kz * sz) / 2];
    const t = (kx, kz) => [cx + shiftX + (kx * topX) / 2, y + sy, cz + shiftZ + (kz * topZ) / 2];
    return this.hexa([b(-1, -1), b(1, -1), b(1, 1), b(-1, 1), t(-1, -1), t(1, -1), t(1, 1), t(-1, 1)], hex, style);
  }

  /** Upright prism or cone with `sides` sides. */
  prism(cx, y, cz, radius, topRadius, height, sides, hex, { top = hex, wallUv = null, spin = 0 } = {}) {
    const ring = (r, h, i) => {
      const angle = spin + (i / sides) * Math.PI * 2;
      return [cx + Math.cos(angle) * r, h, cz + Math.sin(angle) * r];
    };
    const width = 2 * radius * Math.sin(Math.PI / sides);
    for (let i = 0; i < sides; i++) {
      const a = ring(radius, y, i + 1), b = ring(radius, y, i);
      const c = ring(topRadius, y + height, i), d = ring(topRadius, y + height, i + 1);
      this.quad(a, b, c, d, hex, wallUv ? wallUv(width, y, y + height) : null);
      const centre = [cx, y + height, cz];
      if (top !== null && topRadius > 0) this.quad(d, c, centre, centre, top);
    }
    return this;
  }

  /** Rotate everything about y and move it. */
  transform(matrix) {
    const v = new THREE.Vector3();
    const normalMatrix = new THREE.Matrix3().getNormalMatrix(matrix);
    const { data: positions } = this.position;
    const { data: normals } = this.normal;
    for (let i = 0; i < this.position.length; i += 3) {
      v.fromArray(positions, i).applyMatrix4(matrix).toArray(positions, i);
      v.fromArray(normals, i).applyMatrix3(normalMatrix).normalize().toArray(normals, i);
    }
    return this;
  }

  /** Round off edges softer than the crease angle by averaging normals at shared points. */
  smooth(creaseDegrees = 40) {
    const limit = Math.cos((creaseDegrees * Math.PI) / 180);
    const shared = new Map();
    const p = this.position.view();
    const n = this.normal.view();
    for (let i = 0; i < p.length; i += 3) {
      const key = `${Math.round(p[i] * 2000)},${Math.round(p[i + 1] * 2000)},${Math.round(p[i + 2] * 2000)}`;
      if (!shared.has(key)) shared.set(key, []);
      shared.get(key).push(i);
    }
    const out = n.slice();
    for (const list of shared.values()) {
      for (const i of list) {
        let x = 0, y = 0, z = 0;
        for (const j of list) {
          if (n[i] * n[j] + n[i + 1] * n[j + 1] + n[i + 2] * n[j + 2] < limit) continue;
          x += n[j]; y += n[j + 1]; z += n[j + 2];
        }
        const length = Math.hypot(x, y, z) || 1;
        out[i] = x / length; out[i + 1] = y / length; out[i + 2] = z / length;
      }
    }
    n.set(out);
    return this;
  }

  /** Add everything from another builder with the same channels. */
  merge(other) {
    for (const key of ['position', 'normal', 'color', 'uv']) this[key].append(other[key].view());
    return this;
  }

  /** @param {{ uv?: boolean }} options */
  build({ uv = false } = {}) {
    const { surface, facade, alpha } = this.channels;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', this.position.attribute(3));
    geometry.setAttribute('normal', this.normal.attribute(3));
    geometry.setAttribute('color', this.color.attribute(alpha ? 4 : 3));
    if (surface) geometry.setAttribute('surface', this.surfaces.attribute(1));
    if (facade) {
      geometry.setAttribute('facade', this.facades.attribute(4));
      geometry.setAttribute('wallUv', this.uv.attribute(2));
    }
    if (uv) geometry.setAttribute('uv', this.uv.attribute(2));
    geometry.computeBoundingSphere();
    return geometry;
  }
}
