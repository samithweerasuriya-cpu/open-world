import * as THREE from 'three';
import { TRAFFIC } from '../config.js';
import { BODIES } from '../vehicles/car-models.js';
import { GeoBuilder } from '../world/geo-builder.js';
import { extend, shared } from '../world/shader-kit.js';

const { figure, pool } = TRAFFIC;
const SKINS = [0xc39a7c, 0xa8785a, 0x7a4f38, 0x54382a, 0xd0ab8c];
const COATS = [0x3c4348, 0x5a3a35, 0x44513f, 0x6d6656, 0x2f3c50, 0x807a70, 0x4a3f52];

/** Somebody behind the wheel, plain enough for a pane of dark glass: coat in white for the instance colour, skin and hair apart. */
function buildFigure() {
  const body = new GeoBuilder();
  const head = new GeoBuilder();
  // Measured from the driver's eyes.
  body.box(0, -0.42, 0.13, 0.42, 0.5, 0.22, 0xffffff, { topX: 0.36, topZ: 0.16 });
  for (const side of [-1, 1]) body.box(side * 0.19, -0.34, -0.12, 0.1, 0.11, 0.42, 0xffffff);
  head.box(0, -0.1, 0.1, 0.1, 0.12, 0.1, 0xffffff);
  head.prism(0, -0.11, 0.09, 0.075, 0.095, 0.12, 8, 0xffffff);
  head.prism(0, 0.01, 0.09, 0.095, 0.07, 0.1, 8, 0x5a4a40);
  return [body.build(), head.build()];
}

/** What traffic needs beyond the cars themselves: people at the wheel, and at night the light of the headlamps on the road. */
export function createTrafficLooks(ctx, traffic) {
  const { scene, camera, entities } = ctx;
  const [bodyShape, headShape] = buildFigure();
  const cloth = extend(new THREE.MeshLambertMaterial({ vertexColors: true }), { key: 'traffic-figure' });
  const make = (geometry, material, order = 0, each = 1) => {
    const mesh = new THREE.InstancedMesh(geometry, material, TRAFFIC.most * each);
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    scene.add(mesh);
    return mesh;
  };
  const coats = make(bodyShape, cloth, 0, 2);
  const heads = make(headShape, cloth, 0, 2);
  for (const mesh of [coats, heads]) mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(TRAFFIC.most * 6), 3);

  const flat = new THREE.PlaneGeometry(pool.width, pool.length);
  flat.rotateX(-Math.PI / 2);
  flat.translate(0, 0, -pool.length / 2);
  const light = new THREE.ShaderMaterial({
    uniforms: { uNight: shared.uNight, uGrade: shared.uGrade, uHaze: { value: 300 } },
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    vertexShader: `
      varying vec2 vSpot;
      varying float vFar;
      void main() {
        vSpot = vec2(uv.x * 2.0 - 1.0, uv.y);
        vec4 view = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        vFar = length(view.xyz);
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: `
      uniform float uNight, uHaze;
      varying vec2 vSpot;
      varying float vFar;
      void main() {
        float wide = mix(0.45, 0.95, vSpot.y);
        float across = 1.0 - smoothstep(0.35, 1.0, abs(vSpot.x) / wide);
        float along = smoothstep(0.0, 0.16, vSpot.y) * pow(1.0 - vSpot.y, 1.7);
        gl_FragColor = vec4(vec3(${pool.light.join(', ')}) * across * along * min(1.0, uNight * 2.0) * smoothstep(1.0, 0.4, vFar / uHaze), 1.0);
      }`,
  });
  const pools = make(flat, light, 2);

  const colors = traffic.cars.map((car, i) => ({
    coat: new THREE.Color(COATS[(i * 5 + car.id) % COATS.length]), skin: new THREE.Color(SKINS[(i * 3 + car.id) % SKINS.length]),
  }));
  const local = new THREE.Matrix4();
  const matrix = new THREE.Matrix4();
  let phase = 0;
  return {
    meshes: [coats, heads, pools],
    /** Every frame, after the cars are in place. */
    update(dt) {
      let n = 0;
      let lit = 0;
      const dark = shared.uNight.value > 0.02;
      light.uniforms.uHaze.value = scene.fog.far;
      const { rain } = ctx.weather.now;
      phase = (phase + dt * (0.45 + 0.65 * rain)) % 1;
      traffic.cars.forEach((car, i) => {
        const { slot, occupied, type } = car.vehicle;
        if (car.state === 'away' || !occupied) return;
        const e = slot.matrix.elements;
        const far = Math.hypot(e[12] - camera.position.x, e[14] - camera.position.z);
        if (far < 60) {
          const now = (phase + car.id * 0.17) % 1;
          ctx.vehicles.visuals.setWipers(slot, rain < 0.05 ? 0 : 1.62 * (0.5 - 0.5 * Math.cos(now * Math.PI * 2)));
        }
        if (far < figure.reach && !slot.hideGlass) {
          const [x, y, z] = BODIES[type].eye;
          for (const side of car.vehicle.passenger ? [1, -1] : [1]) {
            const { coat, skin } = colors[side > 0 ? i : (i + 11) % colors.length];
            matrix.multiplyMatrices(slot.matrix, local.makeTranslation(x * side, y, z));
            coats.setMatrixAt(n, matrix);
            heads.setMatrixAt(n, matrix);
            coat.toArray(coats.instanceColor.array, n * 3);
            skin.toArray(heads.instanceColor.array, n * 3);
            n += 1;
          }
        }
        const damage = car.vehicle.damage;
        if (dark && far < pool.reach && (!damage || damage.lamps.front[0] || damage.lamps.front[1])) {
          const { length, hull, clearance } = BODIES[type];
          matrix.multiplyMatrices(slot.matrix, local.makeTranslation(0, -hull / 2 - clearance + 0.05, -length / 2 + 0.3));
          pools.setMatrixAt(lit++, matrix);
        }
      });
      coats.count = heads.count = n;
      pools.count = lit;
      for (const mesh of [coats, heads, pools]) {
        mesh.visible = mesh.count > 0;
        if (!mesh.count) continue;
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
    },
  };
}
