import * as THREE from 'three';
import { extend, SKIN_GLSL } from '../../world/shader-kit.js';

const blank = () => {
  const texture = new THREE.DataArrayTexture(new Uint8Array([128, 128, 255, 255]), 1, 1, 1);
  texture.needsUpdate = true;
  return texture;
};
/** Three layers of colour for each person (body, head, hair), two of relief (body, head). */
const uniforms = { uPerson: { value: blank() }, uPersonRelief: { value: blank() }, uRelieved: { value: 0 } };

export function setPeoplePictures([color, relief]) {
  uniforms.uPerson.value = color;
  if (relief) uniforms.uPersonRelief.value = relief;
  uniforms.uRelieved.value = relief ? 1 : 0;
}

/**
 * One material for everybody: who it is stands in the vertices.
 * @param {THREE.Color | null} tint times the colour of the clothes; skin is left as it is
 */
export function createPeopleMaterial(tint = null) {
  return extend(new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), {
    key: 'people',
    uniforms: { ...uniforms, uCloth: { value: tint ?? new THREE.Color(1, 1, 1) } },
    vertexHead: 'attribute float layer;\nvarying float vLayer;\nvarying vec2 vPersonUv;\n',
    vertexBody: 'vLayer = layer; vPersonUv = vec2(uv.x, 1.0 - uv.y);',
    fragmentHead: `
      ${SKIN_GLSL}
      uniform mediump sampler2DArray uPerson, uPersonRelief;
      uniform float uRelieved;
      uniform vec3 uCloth;
      varying float vLayer;
      varying vec2 vPersonUv;
    `,
    color: `
      float layerNow = floor(vLayer + 0.5);
      float partNow = mod(layerNow, 3.0);
      vec4 cloth = texture(uPerson, vec3(vPersonUv, layerNow));
      if (partNow > 1.5 && cloth.a < 0.45) discard;
      if (partNow < 0.5) {
        // Hands and arms lie in the same picture as the clothes: reddish, neither grey nor very bright.
        float warm = (cloth.r - cloth.b) / max(cloth.r, 0.02);
        float skin = smoothstep(0.42, 0.55, warm) * step(cloth.b, cloth.g) * smoothstep(0.06, 0.14, cloth.r);
        cloth.rgb *= mix(uCloth, vec3(1.0), skin);
      }
      // The street gives less light than the sky: chins, arms and hems are darker underneath.
      diffuseColor.rgb = cloth.rgb * (0.86 + 0.2 * smoothstep(-0.7, 0.75, vWorldNormal.y));
    `,
    normal: `
      if (uSkinLight > 0.0 && mod(floor(vLayer + 0.5), 3.0) == 1.0) {
        totalEmissiveRadiance += skinRim(normalize(vViewPosition), normal, 0.0);
      }
      float layerHere = floor(vLayer + 0.5);
      float partHere = mod(layerHere, 3.0);
      float share = uRelieved * smoothstep(20.0, 10.0, length(vViewPosition));
      vec2 dxUv = dFdx(vPersonUv);
      vec2 dyUv = dFdy(vPersonUv);
      if (share > 0.0 && partHere < 1.5) {
        vec3 tilt = textureGrad(uPersonRelief, vec3(vPersonUv, (layerHere - partHere) / 3.0 * 2.0 + partHere), dxUv, dyUv).xyz * 2.0 - 1.0;
        vec3 dx = dFdx(vViewPosition);
        vec3 dy = dFdy(vViewPosition);
        vec3 r1 = cross(dy, normal);
        vec3 r2 = cross(normal, dx);
        vec3 along = -(r1 * dxUv.x + r2 * dyUv.x);
        vec3 up = r1 * dxUv.y + r2 * dyUv.y;
        float size = max(dot(along, along), dot(up, up));
        if (size > 0.0) normal = normalize(normal * max(tilt.z, 0.2) + (along * tilt.x + up * tilt.y) * inversesqrt(size) * share * 1.6);
      }
    `,
  });
}
