import * as THREE from 'three';
import { extend, SKIN_GLSL } from '../../world/shader-kit.js';
import { SLOT } from './body.js';

let faceTexture = null;

/** Eyes, brows, lips and stubble, painted over the sculpted head. Transparent elsewhere. */
function createFaceTexture() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d');
  const px = (x) => ((x + 0.08) / 0.16) * size; // metres from the middle of the head
  const py = (y) => (1 - (y + 0.12) / 0.16) * size;
  const mm = size / 160;
  const soft = (x, y, rx, ry, color, strength) => {
    g.save();
    g.translate(px(x), py(y));
    g.scale(rx * 1000 * mm, ry * 1000 * mm);
    const fade = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    fade.addColorStop(0, `rgba(${color},${strength})`);
    fade.addColorStop(1, `rgba(${color},0)`);
    g.fillStyle = fade;
    g.fillRect(-1, -1, 2, 2);
    g.restore();
  };
  // Jaw shadow and warmth in the cheeks, nose and ears.
  soft(0, -0.082, 0.05, 0.034, '40,34,32', 0.32);
  soft(0, -0.05, 0.026, 0.008, '40,34,32', 0.26);
  for (const s of [-1, 1]) {
    soft(s * 0.05, -0.062, 0.02, 0.04, '40,34,32', 0.22);
    soft(s * 0.04, -0.024, 0.02, 0.016, '150,60,45', 0.16);
    soft(s * 0.031, 0.008, 0.021, 0.0135, '45,24,20', 0.42);
    soft(s * 0.0075, -0.0405, 0.0045, 0.003, '30,12,10', 0.75);
    soft(s * 0.021, -0.036, 0.004, 0.012, '60,30,24', 0.3);
  }
  soft(0, -0.03, 0.013, 0.01, '150,60,45', 0.14);
  for (const s of [-1, 1]) {
    const x = s * 0.0305;
    const shape = (open) => {
      g.beginPath();
      g.moveTo(px(x - 0.0135), py(0.0078));
      g.quadraticCurveTo(px(x - s * 0.001), py(0.0078 + 0.0125 * open), px(x + 0.0135), py(0.0084));
      g.quadraticCurveTo(px(x + s * 0.001), py(0.0078 - 0.0088 * open), px(x - 0.0135), py(0.0078));
    };
    g.save();
    shape(0.92);
    g.fillStyle = '#cfc8bf';
    g.fill();
    g.clip();
    g.fillStyle = '#4b3a2a';
    g.beginPath();
    g.arc(px(x), py(0.0088), 5.6 * mm, 0, 7);
    g.fill();
    g.fillStyle = '#6d543b';
    g.beginPath();
    g.arc(px(x), py(0.0078), 3.8 * mm, 0, 7);
    g.fill();
    g.fillStyle = '#0c0a09';
    g.beginPath();
    g.arc(px(x), py(0.0088), 2.5 * mm, 0, 7);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.9)';
    g.beginPath();
    g.arc(px(x + 0.0016), py(0.0109), 0.9 * mm, 0, 7);
    g.fill();
    soft(x, 0.0158, 0.016, 0.0052, '20,12,10', 0.75);
    g.restore();
    g.lineCap = 'round';
    g.strokeStyle = 'rgba(24,14,11,0.9)';
    g.lineWidth = 1.7 * mm;
    g.beginPath();
    g.moveTo(px(x - 0.0138), py(0.0076));
    g.quadraticCurveTo(px(x - s * 0.001), py(0.0193), px(x + 0.0138), py(0.0082));
    g.stroke();
    g.strokeStyle = 'rgba(70,35,28,0.55)';
    g.lineWidth = 0.8 * mm;
    g.beginPath();
    g.moveTo(px(x - 0.013), py(0.0076));
    g.quadraticCurveTo(px(x), py(-0.0012), px(x + 0.013), py(0.0082));
    g.stroke();
    g.beginPath(); // lid crease
    g.moveTo(px(x - 0.013), py(0.0125));
    g.quadraticCurveTo(px(x), py(0.0225), px(x + 0.013), py(0.0128));
    g.stroke();
    // Brow, as many short hairs.
    g.lineWidth = 0.9 * mm;
    for (let i = 0; i < 46; i++) {
      const t = i / 45;
      const bx = s * (0.0125 + t * 0.034);
      const by = 0.0232 + Math.sin(t * 2.3) * 0.0058 - t * 0.002;
      const spread = (((i * 37) % 11) / 11 - 0.5) * 0.0045 * (1 - t * 0.55);
      g.strokeStyle = `rgba(34,24,19,${0.75 - t * 0.2})`;
      g.beginPath();
      g.moveTo(px(bx), py(by + spread));
      g.lineTo(px(bx + s * 0.0045), py(by + spread + 0.0022 * (1 - t * 1.7)));
      g.stroke();
    }
  }
  // Lips.
  g.fillStyle = 'rgba(122,58,48,0.5)';
  g.beginPath();
  g.moveTo(px(-0.0235), py(-0.0652));
  g.quadraticCurveTo(px(-0.008), py(-0.0565), px(0), py(-0.0592));
  g.quadraticCurveTo(px(0.008), py(-0.0565), px(0.0235), py(-0.0652));
  g.quadraticCurveTo(px(0), py(-0.0842), px(-0.0235), py(-0.0652));
  g.fill();
  g.strokeStyle = 'rgba(52,20,16,0.85)';
  g.lineWidth = 1.2 * mm;
  g.beginPath();
  g.moveTo(px(-0.0245), py(-0.0655));
  g.quadraticCurveTo(px(-0.01), py(-0.0642), px(0), py(-0.0662));
  g.quadraticCurveTo(px(0.01), py(-0.0642), px(0.0245), py(-0.0655));
  g.stroke();
  soft(0, -0.0755, 0.012, 0.003, '235,170,150', 0.25);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.premultiplyAlpha = true; // no dark fringe between hairs
  texture.anisotropy = 4;
  return texture;
}

/**
 * Cloth, skin and hair share one shader; a palette of eight colours tells people apart.
 * @param {Record<keyof typeof SLOT, number>} colors
 */
export function createCharacterMaterial(colors) {
  faceTexture ??= createFaceTexture();
  const palette = Object.keys(SLOT).map((name) => new THREE.Color(colors[name]));
  const material = extend(new THREE.MeshLambertMaterial(), {
    key: 'character',
    uniforms: { uPalette: { value: palette }, uFace: { value: faceTexture } },
    vertexHead: 'attribute vec3 rest;\nattribute vec2 look;\nvarying vec3 vRest;\nvarying vec2 vLook;\nvarying vec2 vFaceUv;\n',
    vertexBody: 'vRest = rest; vLook = look; vFaceUv = uv;',
    fragmentHead: `
      ${SKIN_GLSL}
      varying vec3 vRest;
      varying vec2 vLook;
      varying vec2 vFaceUv;
      uniform vec3 uPalette[8];
      uniform sampler2D uFace;
      float line(float d, float w) { return 1.0 - smoothstep(w * 0.5, w, abs(d)); }
      float folds(vec3 p, bool legs) {
        vec2 q = legs ? vec2(p.x * 3.0 + p.z * 4.0, p.y * 2.2) : vec2(p.x * 2.4 + p.y * 0.9, p.y * 2.7 + p.z * 1.4);
        return texture2D(uNoise, q).r * 0.65 + texture2D(uNoise, q * vec2(1.9, 3.1) + 0.4).g * 0.35;
      }
    `,
    color: `
      int slot = int(vLook.x + 0.5);
      vec3 c = uPalette[slot] * vLook.y;
      float near = smoothstep(9.0, 2.5, length(cameraPosition - vWorld));
      float front = step(vRest.z, 0.0);
      if (slot == 0) {
        vec4 face = texture2D(uFace, vFaceUv);
        c *= 0.96 + 0.08 * texture2D(uNoise, vRest.xy * 5.0).g;
        c = c * (1.0 - face.a) + face.rgb;
      } else if (slot == 1) {
        float strand = texture2D(uGrain, vec2(vRest.y * 1.1, atan(vRest.x, vRest.z) * 1.3)).a;
        c *= 0.62 + 0.8 * strand;
      } else if (slot == 2) {
        float open = 0.004 + 0.05 * smoothstep(1.36, 1.53, vRest.y);
        float body = step(abs(vRest.x), 0.16);
        if (front * body > 0.5 && vRest.y < 1.56) {
          float inside = 1.0 - smoothstep(open - 0.002, open + 0.002, abs(vRest.x));
          c = mix(c, uPalette[3] * 0.85, inside * step(1.37, vRest.y));
          c *= 1.0 - 0.55 * line(abs(vRest.x) - open, 0.004) * near;
          c = mix(c, vec3(0.32), line(vRest.x, 0.0032) * step(vRest.y, 1.37) * near);
          // Slanted side pockets and a chest pocket.
          float slant = abs(vRest.x) - 0.112 - (vRest.y - 1.02) * 0.35;
          c *= 1.0 - 0.5 * line(slant, 0.0045) * step(0.955, vRest.y) * step(vRest.y, 1.085) * near;
          c *= 1.0 - 0.4 * line(vRest.y - 1.335, 0.004) * step(0.045, -vRest.x) * step(-vRest.x, 0.125) * near;
        }
        // Yoke seam, hem and cuff ribbing.
        c *= 1.0 - 0.3 * line(vRest.y - 1.405, 0.004) * body * near;
        float rib = step(vRest.y, 0.915) * body + step(vRest.y, 0.972) * (1.0 - body);
        c *= 1.0 - rib * (0.12 + 0.16 * sin((abs(vRest.x) + vRest.z * 1.3) * 900.0) * near);
        c *= 0.9 + 0.2 * texture2D(uGrain, vRest.xy * 5.0 + vRest.z * 4.0).g;
      } else if (slot == 4) {
        // Denim: pale where it rubs, twill weave close up, seams down the sides.
        float worn = smoothstep(0.35, 0.8, texture2D(uNoise, vec2(vRest.x * 3.0, vRest.y * 0.9)).g) * front;
        c *= 0.86 + 0.5 * worn;
        c *= 0.93 + 0.16 * sin((vRest.x + vRest.y + vRest.z) * 1500.0) * near * 0.5 + 0.1 * texture2D(uGrain, vRest.xy * 6.0).a;
        c *= 1.0 - 0.35 * line(vRest.z - 0.006, 0.0045) * near;
        c *= 1.0 - 0.3 * line(vRest.y - 0.083, 0.0035) * near;
      } else {
        c *= 0.88 + 0.24 * texture2D(uGrain, vRest.xz * 4.0 + vRest.y).g;
      }
      diffuseColor.rgb = c;
    `,
    normal: `
      if (uSkinLight > 0.0 && int(vLook.x + 0.5) == 0) {
        totalEmissiveRadiance += skinRim(normalize(vViewPosition), normal, step(1.58, vRest.y) * smoothstep(0.07, 0.09, abs(vRest.x)));
      }
      int slot = int(vLook.x + 0.5);
      if (slot == 2 || slot == 4) {
        // Creases: tilt the normal by the slope of a stretched noise.
        float h = folds(vRest, slot == 4);
        vec3 dx = dFdx(vViewPosition);
        vec3 dy = dFdy(vViewPosition);
        float depth = slot == 4 ? 0.011 : 0.015;
        vec3 r1 = cross(dy, normal);
        vec3 r2 = cross(normal, dx);
        float det = dot(dx, r1);
        vec3 grad = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2) * depth;
        if (abs(det) > 1e-9) normal = normalize(abs(det) * normal + clamp(grad, -abs(det) * 0.7, abs(det) * 0.7));
      }
    `,
  });
  return material;
}
