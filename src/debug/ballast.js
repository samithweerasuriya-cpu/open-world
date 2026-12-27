/**
 * Fixed extra work after the timed picture. A graphics chip lowers its clock when it has little
 * to do, so a cheaper frame can take just as long; kept busy, it shows the real cost.
 */
import * as THREE from 'three';

export function createBallast(renderer, loops = 3500) {
  const target = new THREE.WebGLRenderTarget(1024, 1024);
  const material = new THREE.ShaderMaterial({
    uniforms: { loops: { value: loops } },
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `
      uniform int loops;
      void main() {
        float v = gl_FragCoord.x * 0.001;
        for (int i = 0; i < loops; i++) v = sin(v * 1.7 + gl_FragCoord.y * 0.01);
        gl_FragColor = vec4(v);
      }`,
  });
  const scene = new THREE.Scene();
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  scene.add(quad);
  const camera = new THREE.Camera();
  return {
    set loops(n) {
      material.uniforms.loops.value = n;
    },
    draw() {
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
    },
  };
}
